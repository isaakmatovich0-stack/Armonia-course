// ════════════════════════════════════════════════════════════════════════
//  /api/store/*  — the Armonia Connect merch store
// ════════════════════════════════════════════════════════════════════════
//
// One serverless function for the whole store, for the same reason the other
// API files are consolidated: Vercel's Hobby plan caps a project at 12
// functions and every file in /api counts as one. Like api/admin/[...slug].js,
// this catch-all is what routes /api/store/bag, /api/store/checkout, … into a
// single handler (a bare api/store.js would only match /api/store itself and
// let /api/[...slug].js swallow the rest); the route is read from the path.
//
//   GET    /api/store/catalog    public catalog + shipping rules + live flag
//   GET    /api/store/shipping   shipping rules on their own
//   GET    /api/store/bag        current bag (creates one lazily)
//   POST   /api/store/bag        { action: add|update|remove|clear|promo, … }
//   POST   /api/store/checkout   create a Stripe Checkout Session → { url }
//   GET    /api/store/order      ?session_id=… confirmation lookup
//   POST   /api/store/subscribe  newsletter signup
//   POST   /api/store/contact    store contact form
//   POST   /api/store/webhook    Stripe webhook (raw body, signature verified)
//
// Security model, in one line each:
//   • prices are read server-side from store/catalog.json — never from the
//     browser;
//   • the bag lives in Postgres keyed by an HttpOnly cookie, so the totals
//     Stripe charges come from a row we wrote, not from a request body;
//   • discounts only ever come from the store_promo_codes table;
//   • the webhook verifies the Stripe signature before trusting a word of it;
//   • order lookups are keyed by the Stripe session id, which is unguessable.

import Stripe from 'stripe';
import { supabase } from '../../lib/supabase.js';
import { recordStoreView } from '../../lib/store/views.js';
import {
  publicCatalog,
  publicShipping,
  priceBag,
  normalizeItems,
  loadCatalog,
  isCheckoutLive,
  refreshCatalog,
  refreshDecoration,
  productImageUrls,
} from '../../lib/store/catalog.js';
import { resolveBag, saveCart, loadPromo, cartCookie, isValidCartId } from '../../lib/store/cart.js';
import {
  getCart,
  clearCartIfUnchanged,
  recordCheckoutSession,
  reserveCheckoutAttempt,
  replaceCheckoutAttempt,
  finishLegacyCheckout,
  checkoutGuardActivatedAt,
  saveCheckoutAttempt,
  recordPaidOrder,
  markSessionExpired,
  incrementPromoUse,
  addSubscriber,
  logContactMessage,
  isLocalMode,
  findOrderByNumber,
  listOrders as listStoreOrders,
} from '../../lib/store/db.js';
import { orderFromStripeSession, upsertOrder, findOrderBySession, publicOrder, itemsForMetadata } from '../../lib/store/orders.js';
import {
  sendStoreShippingEmail,
  sendStoreOrderConfirmation,
  sendStoreOrderNotification,
  sendStoreContactNotification,
} from '../../lib/email.js';
import { submitToSupplier, applyShipment, syncPrintkkShipments } from '../../lib/store/fulfilment.js';
import { eventEffect, quoteShipping } from '../../lib/suppliers/printful.js';
import { shippingAddress, printfulRecipient, quoteFingerprint } from '../../lib/store/shipping.js';
import { withQuotedShipping } from '../../lib/store/quoted-order.js';
import { encodeCheckoutItems, decodeCheckoutItems } from '../../lib/store/checkout-items.js';
import { isAddableSupplierVariant } from '../../lib/store/supplier-variants.js';
import { rawBody } from '../../lib/store/raw-body.js';
import { guardedCheckout, CheckoutGuardError } from '../../lib/store/checkout-guard.js';
import { findLegacyCheckout } from '../../lib/store/legacy-checkout.js';
import { isStoreCheckout } from '../../lib/course-checkout.js';
import { deliveryWorker } from '../../lib/store/delivery-recovery.js';

/* ── Stripe webhooks need the untouched request body ───────────────────── */
export const config = {
  api: { bodyParser: false },
};

const SITE_URL = (process.env.SITE_URL || 'https://www.armoniaconnect.com').replace(/\/$/, '');
const STORE_URL = `${SITE_URL}/store/`;

let stripeClient = null;
function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  if (!stripeClient) stripeClient = new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-06-20' });
  return stripeClient;
}

/* ── helpers ──────────────────────────────────────────────────────────── */

function jsonBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  try {
    return JSON.parse(req.body.toString());
  } catch {
    return {};
  }
}

function origin(req) {
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return host ? `${proto}://${host}` : SITE_URL;
}

function bagResponse(bag) {
  return {
    bag,
    lines: bag ? bag.lines : [],
    count: bag ? bag.count : 0,
    subtotalCents: bag ? bag.subtotalCents : 0,
    discountCents: bag ? bag.discountCents : 0,
    shippingCents: bag ? bag.shippingCents : 0,
    totalCents: bag ? bag.totalCents : 0,
    freeShippingThresholdCents: bag ? bag.freeShippingThresholdCents : publicShipping().freeShippingThresholdCents,
    shipping: bag ? bag.shipping : null,
    promo: bag ? bag.promo : null,
    currency: 'USD',
    live: isCheckoutLive(),
  };
}

/** Echo the cart id so cookie-blocked browsers can still keep their bag. */
function tagCart(res, cart) {
  if (cart && cart.id) {
    res.setHeader('X-Cart-Id', cart.id);
    res.setHeader('Access-Control-Expose-Headers', 'X-Cart-Id');
  }
}

function devOrderNumber() {
  const alphabet = 'ACDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'AC-';
  for (let index = 0; index < 6; index += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

function clientError(res, status, message, extra = {}) {
  return res.status(status).json({ error: message, ...extra });
}

/* ══════════════════════════════════════════════════════════════════════
   HANDLER
   ══════════════════════════════════════════════════════════════════════ */

export default async function handler(req, res) {
  const parts = String(req.url || '').split('?')[0].split('/').filter(Boolean); // ['api','store','bag']
  const route = parts[2] || '';
  const method = req.method || 'GET';

  res.setHeader('Cache-Control', 'no-store');

  try {
    // Vercel's body parser is disabled for the signed Stripe webhook, so read
    // the other POST bodies ourselves. Local development already supplies bytes.
    if (method === 'POST' && route !== 'webhook' && req.body == null) req.body = await rawBody(req);
    if (route === 'view') {
      if (method !== 'POST') return clientError(res, 405, 'Method not allowed.');
      const outcome = await recordStoreView({ req, db: supabase });
      if (outcome.rejected) return clientError(res, 403, 'Not allowed.');
      return res.status(200).json({ ok: true });
    }
    /* ── catalog ─────────────────────────────────────────────────────── */
    if (route === 'catalog') {
      if (method !== 'GET') return clientError(res, 405, 'Method not allowed.');
      // Prices are editable from the admin now, so this can no longer be cached
      // for minutes: a stale CDN entry means a customer pays last week's price.
      await refreshCatalog();
      await refreshDecoration();
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json(publicCatalog());
    }

    /* Same-origin access to the current product photo for the browser's
       conservative background cutout. Never accept a URL from the caller:
       only an exact product/colour in the public catalog may be fetched. */
    if (route === 'photo') {
      if (method !== 'GET') return clientError(res, 405, 'Method not allowed.');
      const query = new URL(req.url, 'https://store.invalid').searchParams;
      const id = query.get('product'), colour = query.get('colour');
      await refreshCatalog();
      const product = publicCatalog().products.find((item) => item.id === id);
      const side = query.get('side') || 'front';
      if (!['front', 'back', 'side'].includes(side)) return clientError(res, 400, 'Invalid photo side.');
      const source = product && product.colors.includes(colour) && (side === 'side' ? product.sideImages : side === 'back' ? product.backImages : product.images)?.[colour];
      if (!source) return clientError(res, 404, 'Photo not found.');
      let url;
      try { url = new URL(source); } catch { return clientError(res, 404, 'Photo not available.'); }
      const allowed = new Set(['files.cdn.printful.com', 'printful-upload.s3-accelerate.amazonaws.com', 'printful-mockups.s3.amazonaws.com']);
      try { if (process.env.SUPABASE_URL) allowed.add(new URL(process.env.SUPABASE_URL).hostname); } catch { /* unavailable */ }
      if (url.protocol !== 'https:' || !allowed.has(url.hostname) || url.username || url.password || url.port) return clientError(res, 404, 'Photo not available.');
      const response = await fetch(url.href, { redirect: 'error', signal: AbortSignal.timeout(12000) });
      const type = (response.headers.get('content-type') || '').split(';')[0].toLowerCase();
      if (!response.ok || !response.body || !['image/png', 'image/jpeg', 'image/webp'].includes(type)) return clientError(res, 502, 'Photo unavailable.');
      const limit = 5 * 1024 * 1024;
      if (Number(response.headers.get('content-length') || 0) > limit) return clientError(res, 502, 'Photo too large.');
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > limit) { await reader.cancel(); return clientError(res, 502, 'Photo too large.'); }
          chunks.push(Buffer.from(value));
        }
      } finally { reader.releaseLock(); }
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=60');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(Buffer.concat(chunks));
    }

    /* ── shipping rules ──────────────────────────────────────────────── */
    if (route === 'shipping') {
      if (method !== 'GET') return clientError(res, 405, 'Method not allowed.');
      return res.status(200).json({ ...publicShipping(), live: isCheckoutLive() });
    }

    /* ── bag ─────────────────────────────────────────────────────────── */
    if (route === 'bag') {
      await refreshCatalog();
      if (method === 'GET') {
        const { cart, bag } = await resolveBag(req, { create: false });
        if (!cart) return res.status(200).json({ ...bagResponse(priceBag([])), live: isCheckoutLive() });
        tagCart(res, cart);
        return res.status(200).json(bagResponse(bag));
      }

      if (method === 'POST') {
        const body = jsonBody(req);
        const action = String(body.action || '');
        const { cart } = await resolveBag(req, { create: true });
        tagCart(res, cart);
        const current = normalizeItems(cart.items || []).items;

        if (action === 'add') {
          const catalog = loadCatalog();
          const product = catalog.byId.get(String(body.productId || ''));
          if (!product) return clientError(res, 400, 'That product is no longer available.');
          // The catalogue is cached, so this check matters: a product switched
          // out of stock in the admin must not be addable from a stale page.
          if (product.inStock === false) return clientError(res, 400, 'That product is currently out of stock.');
          const color = String(body.color || product.colors[0]);
          const size = String(body.size || product.sizes[0]);
          if (!product.colors.includes(color)) return clientError(res, 400, 'That colour is not available.');
          if (!product.sizes.includes(size)) return clientError(res, 400, 'That size is not available.');
          // Never offer a combination that cannot be sent to Printful. Local
          // development uses a file catalog without supplier mappings.
          if (!isAddableSupplierVariant(product, color, size, { local: isLocalMode() })) {
            return clientError(res, 400, 'That colour and size combination is currently unavailable. Please choose another.');
          }
          const quantity = Math.max(1, Math.min(20, Math.floor(Number(body.quantity) || 1)));
          current.push({ productId: product.id, color, size, quantity });
        } else if (action === 'update') {
          const key = String(body.key || '');
          const quantity = Math.max(0, Math.min(20, Math.floor(Number(body.quantity) || 0)));
          const [productId, color, size] = key.split('|');
          const index = current.findIndex((item) => item.productId === productId && item.color === color && item.size === size);
          if (index === -1) return clientError(res, 404, 'That item is no longer in your bag.');
          if (quantity === 0) current.splice(index, 1);
          else current[index].quantity = quantity;
        } else if (action === 'remove') {
          const [productId, color, size] = String(body.key || '').split('|');
          const index = current.findIndex((item) => item.productId === productId && item.color === color && item.size === size);
          if (index !== -1) current.splice(index, 1);
        } else if (action === 'clear') {
          current.length = 0;
        } else if (action === 'promo') {
          const code = String(body.code || '').trim().toUpperCase();
          if (!code) {
            await saveCart(cart.id, { promoCode: null, items: current });
            res.setHeader('Set-Cookie', cartCookie(cart.id));
            return res.status(200).json(bagResponse(priceBag(normalizeItems(current).items)));
          }
          const row = await loadPromo(code);
          const priced = priceBag(normalizeItems(current).items, { promoCode: code, promoRow: row });
          if (!priced.promo || !priced.promo.valid) {
            return clientError(res, 400, (priced.promo && priced.promo.message) || 'That code isn’t recognised.', { promo: priced.promo });
          }
          await saveCart(cart.id, { promoCode: code, items: current });
          res.setHeader('Set-Cookie', cartCookie(cart.id));
          return res.status(200).json(bagResponse(priced));
        } else {
          return clientError(res, 400, 'Unknown bag action.');
        }

        const { items } = normalizeItems(current);
        const updated = await saveCart(cart.id, { items });
        const promoRow = updated.promo_code ? await loadPromo(updated.promo_code) : null;
        const bag = priceBag(items, { promoCode: updated.promo_code, promoRow });
        res.setHeader('Set-Cookie', cartCookie(cart.id));
        return res.status(200).json(bagResponse(bag));
      }

      return clientError(res, 405, 'Method not allowed.');
    }

    /* A quote is bound to the complete address, cart, and current prices. */
    if (route === 'shipping-quote') {
      if (method !== 'POST') return clientError(res, 405, 'Method not allowed.');
      await refreshCatalog({ force: true });
      const { cart, bag } = await resolveBag(req, { create: false });
      if (cart) tagCart(res, cart);
      if (!bag?.lines.length) return clientError(res, 400, 'Your bag is empty.');
      let address;
      try { address = shippingAddress(jsonBody(req).address); }
      catch (err) { return clientError(res, 400, err.message); }
      try {
        const quote = await quoteShipping(printfulRecipient(address), bag.lines, loadCatalog());
        return res.status(200).json({ amountCents: quote.amountCents, fingerprint: quoteFingerprint(address, bag.lines, quote.amountCents, bag.discountCents) });
      } catch (err) {
        console.error('[store] shipping quote failed:', err.message);
        return clientError(res, 503, 'Shipping could not be calculated for this address and bag. Please try again.');
      }
    }

    /* ── checkout ────────────────────────────────────────────────────── */
    if (route === 'checkout') {
      if (method !== 'POST') return clientError(res, 405, 'Method not allowed.');
      // During cutover, stop new sessions until earlier server requests have
      // drained and legacy sessions can be discovered without a race.
      let activatedAt;
      try { activatedAt = await checkoutGuardActivatedAt(); }
      catch { return clientError(res, 503, 'Checkout is temporarily unavailable. Please contact us if you have already paid.'); }
      if (!activatedAt || !Number.isFinite(Date.parse(activatedAt)) || Date.parse(activatedAt) > Date.now()) {
        return clientError(res, 503, 'Checkout is temporarily unavailable. Please contact us if you have already paid.');
      }

      const stripeApi = stripe();
      await refreshCatalog({ force: true });
      const { cart, items, bag } = await resolveBag(req, { create: false });
      if (cart) tagCart(res, cart);
      if (!bag || bag.lines.length === 0) {
        return clientError(res, 400, 'Your bag is empty — add something good first.');
      }
      if (!stripeApi) {
        return clientError(res, 503, 'Checkout isn’t switched on yet. Add STRIPE_SECRET_KEY in Vercel to start taking orders.', {
          mode: 'not_configured',
        });
      }

      const catalog = loadCatalog();
      const shipping = publicShipping();
      const body = jsonBody(req);
      let address, quote;
      try { address = shippingAddress(body.address); }
      catch (err) { return clientError(res, 400, err.message); }
      try { quote = await quoteShipping(printfulRecipient(address), bag.lines, catalog); }
      catch (err) {
        console.error('[store] shipping quote failed:', err.message);
        return clientError(res, 503, 'Shipping could not be calculated. Please try again.');
      }
      if (body.fingerprint !== quoteFingerprint(address, bag.lines, quote.amountCents, bag.discountCents)) {
        return clientError(res, 409, 'The bag, address, or shipping rate changed. Please calculate shipping again.');
      }
      let itemMetadata;
      try { itemMetadata = encodeCheckoutItems(itemsForMetadata(bag)); }
      catch (err) { return clientError(res, 400, 'Your bag has too many distinct items for one checkout. Please split it into separate orders.'); }
      const sessionItems = bag.lines.map((line) => ({
        productId: line.productId,
        name: line.shortName,
        color: line.colorName,
        size: line.size,
        quantity: line.quantity,
        unitPriceCents: line.unitPriceCents,
      }));

      const lineItems = bag.lines.map((line) => {
        const product = catalog.byId.get(line.productId);
        const images = product ? productImageUrls(product, origin(req), line.color) : [];
        return {
          quantity: line.quantity,
          price_data: {
            currency: shipping.currency,
            unit_amount: line.unitPriceCents,
            product_data: {
              name: line.name,
              description: [line.colorName, line.size].filter(Boolean).join(' / '),
              images,
              metadata: { productId: line.productId },
            },
          },
        };
      });

      // Shipping is a Stripe line item so Checkout cannot replace the destination
      // with a different address after the quote. It is recorded separately on
      // the order from the trusted session metadata.
      if (quote.amountCents > 0) lineItems.push({
        quantity: 1,
        price_data: { currency: 'usd', unit_amount: quote.amountCents, product_data: { name: 'Standard shipping' } },
      });

      // A free-shipping code with a free-shipping order has nothing left to
      // discount, but it is still "applied": handing the customer an open promo
      // field at that point would let them stack a second code on top of it.
      const promoApplied = Boolean(bag.promo && bag.promo.valid);

      let discounts;
      const promoDiscountsSomething = promoApplied && bag.promo.amountCents > 0;
      if (promoDiscountsSomething) {
        try {
          const coupon = await ensureStripeCoupon(stripeApi, bag.promo);
          discounts = [{ coupon: coupon.id }];
        } catch (err) {
          console.error('[store] coupon create failed, refusing checkout', err.message);
          return clientError(res, 409, 'We couldn’t apply that discount. Remove the code and try again.');
        }
      }

      const sessionParams = {
        mode: 'payment',
        payment_method_types: ['card'],
        line_items: lineItems,
        // Discounts are validated on the site; Stripe codes cannot bypass the shipping policy.
        allow_promotion_codes: false,
        billing_address_collection: 'auto',
        success_url: `${STORE_URL}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${STORE_URL}?checkout=cancelled`,
        customer_creation: 'always',
        metadata: {
          cart_id: cart.id,
          cart_version: cart.updated_at,
          promo_code: bag.promo && bag.promo.valid ? bag.promo.code : '',
          ...itemMetadata,
          source: 'armonia-store',
          quoted_shipping_cents: String(quote.amountCents),
          fixed_shipping_address: 'payment_intent',
        },
        payment_intent_data: { shipping: { name: address.name, address: { line1: address.line1, line2: address.line2 || undefined, city: address.city, state: address.state, postal_code: address.postal_code, country: address.country } } },
        phone_number_collection: { enabled: false },
        custom_text: {
          submit: { message: '30-day returns at our US fulfilment partner · Ships in 2–4 business days.' },
          after_submit: { message: 'Thank you. If your order confirmation does not appear, please contact us before trying again.' },
        },
        invoice_creation: { enabled: true },
      };

      if (discounts) sessionParams.discounts = discounts;

      let session;
      try {
        const restartAfterPaid = body.restartAfterPaid || null;
        if (restartAfterPaid && !/^cs_[A-Za-z0-9_]+$/.test(restartAfterPaid)) return clientError(res, 400, 'Invalid previous checkout.');
        session = await guardedCheckout({
          stripe: stripeApi, cartId: cart.id, params: sessionParams,
          reserve: reserveCheckoutAttempt, save: saveCheckoutAttempt, replace: replaceCheckoutAttempt,
          paidOrderRecorded: async (id) => Boolean(await findOrderBySession(id)), restartAfterPaid,
          findLegacy: async () => {
            const cartCreatedAt = Date.parse(cart.created_at);
            if (!Number.isFinite(cartCreatedAt)) throw new Error('Cart creation time unavailable');
            return cartCreatedAt > Date.parse(activatedAt) ? null : findLegacyCheckout(stripeApi, cart.id, cart.created_at);
          },
          finishLegacy: finishLegacyCheckout,
        });
      } catch (err) {
        if (err instanceof CheckoutGuardError) return clientError(res, 409, err.message, { code: err.code, ...(err.sessionId ? { previousSessionId: err.sessionId } : {}) });
        // Never create a second session as a fallback after an ambiguous error.
        console.error('[store] guarded checkout unavailable:', err.message);
        return clientError(res, 503, 'We couldn’t safely open checkout. Please contact us before trying again.');
      }

      // Remember what we asked Stripe for, so a session that is paid but whose
      // webhook goes missing can still be reconciled from Stripe later.
      try {
        await recordCheckoutSession({
          stripe_session_id: session.id,
          cart_id: cart.id,
          items: sessionItems,
          amount_total: bag.totalCents + quote.amountCents,
          promo_code: bag.promo && bag.promo.valid ? bag.promo.code : null,
        });
      } catch (err) {
        console.error('[store] could not record checkout session', err.message);
        return clientError(res, 503, 'We could not safely open checkout. Please contact us before trying again.');
      }

      return res.status(200).json({ url: session.url, id: session.id });
    }

    /* ── order lookup (confirmation screen) ──────────────────────────── */
    if (route === 'order') {
      if (method !== 'GET') return clientError(res, 405, 'Method not allowed.');
      const url = new URL(req.url, origin(req));
      const sessionId = url.searchParams.get('session_id');
      if (!sessionId || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return clientError(res, 400, 'Missing order reference.');

      let row = await findOrderBySession(sessionId);
      if (row) {
        // PrintKK tracking is pulled, not pushed, and a nightly cron would mean
        // a customer learning about their parcel up to a day late. Checking the
        // order is exactly the moment to look, and syncPrintkkShipments
        // throttles so this cannot become a poll loop.
        if (String(row.supplier_order_id || '').includes('printkk:')) {
          try {
            const synced = await syncPrintkkShipments([row]);
            row = (synced.updated && synced.updated[0]) || row;
          } catch (err) {
            console.warn('[store] printkk sync on order view failed', err.message);
          }
        }
        return res.status(200).json({ ...publicOrder(row), pending: false });
      }

      // Only the signed payment webhook may create and fulfil an order. If a
      // lookup creates it first, the webhook sees an existing row and skips
      // fulfilment; it could also record the billing address instead of the
      // fixed shipping destination. Wait for the webhook instead.
      return res.status(200).json({ pending: true });
    }

    /* ── dev only: fabricate a paid order ────────────────────────────────
       Lets the confirmation screen and the admin order book be exercised
       locally without Stripe keys. Refuses to run unless STORE_LOCAL_DB=1 and
       the app is not in production. */
    if (route === 'dev-seed-order') {
      if (!isLocalMode() || process.env.NODE_ENV === 'production') return clientError(res, 404, 'Not found.');
      if (method !== 'POST') return clientError(res, 405, 'Method not allowed.');
      const { bag } = await resolveBag(req, { create: true });
      if (!bag || !bag.lines.length) return clientError(res, 400, 'Add something to the bag first.');
      const sessionId = `cs_test_dev_${Date.now().toString(36)}`;
      const items = bag.lines.map((line) => ({
        productId: line.productId,
        name: line.shortName,
        color: line.colorName,
        size: line.size,
        quantity: line.quantity,
        unitPriceCents: line.unitPriceCents,
      }));
      const { order } = await recordPaidOrder({
        stripe_session_id: sessionId,
        stripe_payment_intent_id: null,
        number: devOrderNumber(),
        email: 'tester@example.com',
        name: 'Test Checkout',
        phone: null,
        amount_subtotal: bag.subtotalCents,
        amount_shipping: bag.shippingCents,
        amount_tax: 0,
        amount_discount: bag.discountCents,
        amount_total: bag.totalCents,
        currency: 'usd',
        items,
        shipping_address: { line1: '123 Connection Lane', city: 'Spring', state: 'TX', postal_code: '77373', country: 'US' },
        cart_id: null,
        promo_code: bag.promo && bag.promo.valid ? bag.promo.code : null,
        status: 'paid',
        paid_at: new Date().toISOString(),
      });
      return res.status(200).json({ ok: true, sessionId, number: order.number, url: `/store/?checkout=success&session_id=${sessionId}` });
    }

    /* ── newsletter ──────────────────────────────────────────────────── */
    if (route === 'subscribe') {
      if (method !== 'POST') return clientError(res, 405, 'Method not allowed.');
      const { email, source } = jsonBody(req);
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
        return clientError(res, 400, 'Please enter a valid email address.');
      }
      try {
        await addSubscriber({ email: String(email), source: String(source || 'store').slice(0, 60) });
      } catch (err) {
        console.error('[store] subscribe failed', err);
        return clientError(res, 500, 'Could not add you to the list. Please try again.');
      }
      return res.status(200).json({ ok: true });
    }

    /* ── contact form ────────────────────────────────────────────────── */
    if (route === 'contact') {
      if (method !== 'POST') return clientError(res, 405, 'Method not allowed.');
      const body = jsonBody(req);
      const name = String(body.name || '').trim().slice(0, 120);
      const email = String(body.email || '').trim();
      const subject = String(body.subject || '').trim().slice(0, 140) || 'Store enquiry';
      const message = String(body.message || '').trim().slice(0, 4000);

      if (!name || !message) return clientError(res, 400, 'Please add your name and a message.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return clientError(res, 400, 'Please enter a valid email address.');

      const [firstName, ...rest] = name.split(/\s+/);
      let logged = true;
      try {
        await logContactMessage({ firstName, lastName: rest.join(' ') || '—', email, subject: `Store: ${subject}`, message });
      } catch (err) {
        logged = false;
        console.error('[store] contact insert failed', err.message);
      }

      let mailed = false;
      try {
        const result = await sendStoreContactNotification({ name, email, subject, message });
        mailed = !(result && result.skipped);
      } catch (mailError) {
        console.error('[store] contact email failed', mailError);
      }

      if (!logged && !mailed) {
        return clientError(res, 500, 'Could not send your message. Please email us at maestro.armoniaconnect@gmail.com.');
      }
      return res.status(200).json({ ok: true });
    }

    /* ── Supplier sync (PrintKK) ─────────────────────────────────────
       PrintKK has no webhooks, so this is polled by Vercel Cron instead:
       it asks for tracking on orders sitting at PrintKK and writes back
       anything that has shipped. Guarded by CRON_SECRET, because Vercel
       also lets anyone hit the path directly. */
    if (route === 'supplier-sync') {
      if (method !== 'GET' && method !== 'POST') return clientError(res, 405, 'Method not allowed.');

      const expected = process.env.CRON_SECRET || '';
      const header = req.headers.authorization || '';
      const provided = header.startsWith('Bearer ') ? header.slice(7) : String(req.query.secret || '');
      // Vercel signs cron invocations with CRON_SECRET in the Authorization
      // header. If no secret is configured we refuse rather than leave an open
      // endpoint that anyone could use to hammer the supplier API.
      if (!expected || provided !== expected) {
        return res.status(401).json({ error: 'Not authorized.' });
      }

      try {
        const delivery = {done:0, review:0, pending:0};
        for (let i=0; i<20; i++) {
          const job = await deliveryWorker.runOne();
          if (!job) break;
          if (Object.hasOwn(delivery,job.state)) delivery[job.state]++;
        }
        const orders = await listStoreOrders({ limit: 200 });
        const result = await syncPrintkkShipments(orders, { ignoreThrottle: true });
        for (const order of result.updated || []) {
          await sendStoreShippingEmail({
            to: order.email,
            name: order.name,
            orderNumber: order.number,
            carrier: order.carrier,
            trackingNumber: order.tracking_number,
            trackingUrl: order.tracking_url,
            items: order.items || [],
          }).catch((err) => console.error('[store] shipping email failed', err));
        }
        return res.status(200).json({ ok: true, checked: result.checked, shipped: (result.updated || []).length, delivery });
      } catch (err) {
        console.error('[store] supplier sync failed', err);
        return res.status(500).json({ error: 'Sync failed.' });
      }
    }

    /* ── Supplier webhook (Printful) ──────────────────────────────────
       Printful has no signing secret, so the URL carries a shared token
       (PRINTFUL_WEBHOOK_TOKEN). Without that a stranger could POST a fake
       "shipped" event and mark orders complete — the token is the only thing
       standing between the public internet and our order book. */
    if (route === 'supplier-webhook') {
      if (method !== 'POST') return clientError(res, 405, 'Method not allowed.');

      const expected = process.env.PRINTFUL_WEBHOOK_TOKEN || '';
      const provided = String(req.query.token || req.query.t || '');
      if (!expected) {
        console.error('[store] supplier webhook hit but PRINTFUL_WEBHOOK_TOKEN is not set');
        return res.status(503).json({ error: 'Supplier webhook is not configured.' });
      }
      if (provided !== expected) {
        console.warn('[store] supplier webhook rejected: bad token');
        return res.status(401).json({ error: 'Not authorized.' });
      }

      const body = jsonBody(req);
      const type = String(body.type || '');
      const effect = eventEffect(type);
      if (!effect) return res.status(200).json({ received: true, ignored: type || 'unknown' });

      const shipment = body.data && body.data.shipment ? body.data.shipment : {};
      const externalId = (body.data && body.data.order && body.data.order.external_id) || null;
      if (!externalId) {
        console.warn('[store] supplier webhook had no external_id', type);
        return res.status(200).json({ received: true, ignored: 'no external_id' });
      }

      let order;
      try {
        order = await findOrderByNumber(externalId);
      } catch (err) {
        console.error('[store] supplier webhook lookup failed', err);
        return res.status(500).json({ error: 'Could not look up that order.' });
      }
      if (!order) {
        // Not ours, or a stale event. 200 so Printful stops retrying.
        console.warn('[store] supplier webhook for unknown order', externalId);
        return res.status(200).json({ received: true, ignored: 'unknown order' });
      }

      try {
        const updated = await applyShipment(order, body, effect);
        if (effect.notify && updated) {
          await sendStoreShippingEmail({
            to: updated.email,
            name: updated.name,
            orderNumber: updated.number,
            carrier: updated.carrier,
            trackingNumber: updated.tracking_number,
            trackingUrl: updated.tracking_url,
            items: updated.items || [],
          }).catch((err) => console.error('[store] shipping email failed', err));
        }
        return res.status(200).json({ received: true, order: order.number, status: effect.fulfilment });
      } catch (err) {
        console.error('[store] supplier webhook apply failed', err);
        return res.status(500).json({ error: 'Could not update that order.' });
      }
    }

    /* ── Stripe webhook ──────────────────────────────────────────────── */
    if (route === 'webhook') {
      if (method !== 'POST') return clientError(res, 405, 'Method not allowed.');
      const stripeApi = stripe();
      if (!stripeApi) {
        console.error('[store] webhook hit but Stripe is not configured');
        return res.status(503).json({ error: 'Stripe is not configured.' });
      }

      // The store and the course are two separate Stripe endpoints, so each get
      // their own signing secret. Prefer the store-specific one and fall back to
      // the shared name for single-endpoint setups. Every candidate is tried so
      // rotating a secret (or pointing one endpoint at both URLs) keeps working.
      const secrets = [process.env.STRIPE_WEBHOOK_SECRET_STORE, process.env.STRIPE_WEBHOOK_SECRET]
        .filter(Boolean)
        .filter((value, index, all) => all.indexOf(value) === index);
      if (!secrets.length) {
        console.error('[store] webhook hit but no signing secret is configured');
        return res.status(503).json({ error: 'Stripe is not configured.' });
      }

      let payload;
      try {
        payload = await rawBody(req);
      } catch (err) {
        console.error('[store] webhook body unavailable:', err.message);
        return res.status(400).send(`Webhook Error: ${err.message}`);
      }

      let event = null;
      let lastError = null;
      for (const secret of secrets) {
        try {
          event = stripeApi.webhooks.constructEvent(payload, req.headers['stripe-signature'], secret);
          break;
        } catch (err) {
          lastError = err;
        }
      }
      if (!event) {
        console.error('[store] webhook signature rejected:', lastError && lastError.message);
        return res.status(400).send(`Webhook Error: ${lastError ? lastError.message : 'invalid signature'}`);
      }

      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        const session = event.data.object;
        // Checkout events are broadcast account-wide, including course payments.
        if (!isStoreCheckout(session)) return res.status(200).json({ received: true, ignored: 'not a store checkout' });
        // `complete` alone is not enough: delayed payment methods can complete
        // a session before the money lands. Only record orders that are paid.
        if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') {
          try {
            const { order, created } = await completeOrder(session, stripeApi);
            if (created && order && order.email) {
              // This shop alert remains best-effort; the customer receipt is
              // tracked separately in the durable outbox below.
              await sendStoreOrderNotification({orderNumber:order.number,name:order.name,email:order.email,
                items:order.items || [],totalCents:order.amount_total,shippingAddress:order.shipping_address})
                .catch((err) => console.error('[store] shop alert failed', err));
            }
            if (order?.recovery_managed) {
              const jobs = await deliveryWorker.runOrder(order.id);
              // Stripe's retries complement the daily sweep. Review is a durable
              // terminal state, not a license to repeat an uncertain supplier call.
              if (jobs.some(job => job.state === 'pending' || job.state === 'running')) {
                return res.status(500).json({error:'Order recorded; delivery retry pending.'});
              }
            } else if (created && order && isLocalMode()) {
              // Development has no shared PostgreSQL outbox.
              if (order.email) await sendStoreOrderConfirmation({to:order.email,name:order.name,orderNumber:order.number,
                items:order.items || [],totalCents:order.amount_total,shippingAddress:order.shipping_address});
              await submitToSupplier(order);
            }
            return res.status(200).json({ received: true, order: order ? order.number : null });
          } catch (err) {
            console.error('[store] order completion failed', err);
            // 500 → Stripe retries; the handler is idempotent.
            return res.status(500).json({ error: 'Order could not be recorded.' });
          }
        }
      }

      if (event.type === 'checkout.session.expired') {
        try {
          await markSessionExpired(event.data.object.id);
        } catch (err) {
          console.warn('[store] could not mark session expired', err.message);
        }
      }

      return res.status(200).json({ received: true });
    }

    return clientError(res, 404, 'Unknown store endpoint.');
  } catch (err) {
    console.error('[store] unhandled error', route, err);
    return clientError(res, 500, 'Something went wrong on our side. Please try again.');
  }
}

/* ── internals ────────────────────────────────────────────────────────── */

/**
 * Create (or reuse) a Stripe coupon for a promo code. Stripe coupons are
 * limited to 500 per account, so the code is stable per promo and reused.
 */
async function ensureStripeCoupon(stripeApi, promo) {
  const couponId = `ac_${String(promo.code).replace(/[^A-Za-z0-9]/g, '').slice(0, 30).toUpperCase()}_${promo.amountCents}`;
  try {
    return await stripeApi.coupons.retrieve(couponId);
  } catch {
    const params = { id: couponId, duration: 'once', name: `${promo.code} — ${promo.description || 'Discount'}` };
    if (promo.amountCents && promo.amountCents > 0) {
      return stripeApi.coupons.create({ ...params, amount_off: promo.amountCents, currency: 'usd' });
    }
    throw new Error('Promo has no discount value.');
  }
}

/** Record an order from a paid Checkout Session and tidy up the bag. */
async function completeOrder(session, stripeApi) {
  let items = [];
  try {
    items = decodeCheckoutItems(session.metadata || {});
  } catch {
    if (session.metadata?.fixed_shipping_address === 'payment_intent') throw new Error('Quoted checkout item metadata is invalid.');
    items = [];
  }
  if (session.metadata?.fixed_shipping_address === 'payment_intent' && (!Array.isArray(items) || !items.length)) throw new Error('Quoted checkout has no order items.');

  // Fall back to the stored cart when metadata is missing/truncated.
  const cartId = session.metadata?.cart_id;
  if ((!items || items.length === 0) && isValidCartId(cartId)) {
    const cart = await getCart(cartId);
    if (cart) items = normalizeItems(cart.items || []).items;
  }

  // Prefer Stripe's line items when we have nothing else (e.g. a session
  // created from the Stripe dashboard).
  if (!items.length && stripeApi) {
    try {
      const lineItems = await stripeApi.checkout.sessions.listLineItems(session.id, { expand: ['data.price.product'], limit: 100 });
      items = lineItems.data.map((line) => ({
        productId: line.price?.product?.metadata?.productId || null,
        name: line.description || line.price?.product?.name || 'Item',
        quantity: line.quantity || 1,
        unitPriceCents: line.amount_subtotal && line.quantity ? Math.round(line.amount_subtotal / line.quantity) : line.amount_total || 0,
      }));
    } catch (err) {
      console.warn('[store] could not read line items', err.message);
    }
  }

  // For quoted checkouts the shipping destination is fixed on the payment
  // intent, never the editable billing address. Fail/retry rather than fulfil
  // to an unverified address if Stripe is temporarily unavailable.
  session = await withQuotedShipping(session, stripeApi);
  const record = orderFromStripeSession(session, { cartId, items });
  if (!isLocalMode()) record.recovery_managed = true;
  const { order, created } = await upsertOrder(record);

  // Increment promo usage once, and empty the bag.
  if (created && session.metadata?.promo_code) {
    try {
      await incrementPromoUse(session.metadata.promo_code);
    } catch (err) {
      console.warn('[store] could not count promo use', err.message);
    }
  }

  // Older sessions without a version leave the bag alone rather than risk
  // erasing a newer bag. Duplicate deliveries must never clear it again.
  if (created && isValidCartId(cartId) && session.metadata?.cart_version) {
    try {
      await clearCartIfUnchanged(cartId, session.metadata.cart_version);
    } catch (err) {
      console.warn('[store] could not empty the cart', err.message);
    }
  }

  return { order, created };
}
