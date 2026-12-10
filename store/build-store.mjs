#!/usr/bin/env node
/**
 * ARMONIA CONNECT — storefront build
 * ---------------------------------------------------------------------------
 * The design for this store was authored in Armonia Studio, which exports a
 * single, completely self-contained HTML file (every image and font inlined as
 * base64, demo checkout included). That export is great as a design artefact
 * and terrible as a website: 7.4 MB on every page view, and no real commerce.
 *
 * This script turns the export into a normal, fast, version-controllable site:
 *
 *   public/store/index.html      the page (a few KB of markup)
 *   public/store/base.css        the exported stylesheet, fonts un-inlined
 *   public/store/fonts.css       @font-face rules pointing at the .ttf files
 *   public/store/fonts/*.ttf     Manrope + DM Sans, served with long cache
 *   public/store/images/*        43 product/hero images as real .webp files
 *   store/frontend.bundle.js     the exported app code + the live-store bridge
 *   public/store/frontend.js     the same bundle, served to browsers
 *   store/runtime.js             the live bag / checkout / policy runtime
 *   public/store/live.js         the same runtime, served to browsers
 *   store/catalog.json           the exported catalog (products, colours,
 *                                prices) — the server prices every order from
 *                                this file, so the browser cannot change a
 *                                price by editing the page
 *
 * The two store/ → public/store/ copies exist because everything under
 * public/ is what Vercel serves. Edit the file in store/, then run this
 * script (it is part of every build).
 *
 * Usage
 *   node store/build-store.mjs                     rebuild the page from the
 *                                                  committed bundle + catalog
 *   node store/build-store.mjs --export x.html     re-extract everything from
 *                                                  a fresh Studio export
 *
 * Run `node store/build-store.mjs` after editing store/catalog.json (prices,
 * colours, copy) so the page and the server agree.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = {
  page: path.join(ROOT, 'public/store/index.html'),
  shipping: path.join(ROOT, 'public/store/shipping.html'),
  care: path.join(ROOT, 'public/store/care.html'),
  contact: path.join(ROOT, 'public/store/contact.html'),
  css: path.join(ROOT, 'public/store/base.css'),
  fontsCss: path.join(ROOT, 'public/store/fonts.css'),
  fontsDir: path.join(ROOT, 'public/store/fonts'),
  imagesDir: path.join(ROOT, 'public/store/images'),
  bundle: path.join(ROOT, 'store/frontend.bundle.js'),
  runtime: path.join(ROOT, 'store/runtime.js'),
  runtimePublic: path.join(ROOT, 'public/store/live.js'),
  catalog: path.join(ROOT, 'store/catalog.json'),
};

/* ─────────────────────── photos from Printful's CDN ─────────────────────── */

/**
 * A synced mockup is a photograph of the garment on a light grey studio field.
 * Dropped into a card as-is it reads as a grey tile with a product in it —
 * "all of the mockups are on their own backgrounds", which is exactly how the
 * owner described it.
 *
 * Multiply blending composites the white/grey field away against the card's
 * cream background and leaves the garment, so the photo sits ON the page
 * instead of in a box. It only applies to `[data-photo-live]`, which the
 * runtime sets for absolute CDN URLs — our own artwork already has a
 * transparent or cream background and must not be darkened.
 *
 * The hover scale is kept on the card's own transform so blending cannot clip
 * it. */
const LIVE_PHOTO_CSS = `
.store-shipping-form { margin: 20px 0; }
.store-shipping-form label { font-size: 14px; font-weight: 600; }
.store-shipping-form input { display: block; width: 100%; min-height: 44px; margin-top: 5px; padding: 10px; border: 1px solid #9da5a1; border-radius: 4px; background: #fff; color: #17282c; font: inherit; }
.store-shipping-form input:focus { outline: 2px solid #a98243; outline-offset: 1px; }
img[data-photo-live="true"] {
  mix-blend-mode: multiply;
  object-fit: contain;
}
/* The card behind a live mockup must be the same cream the blend multiplies
   onto. Multiply-blending takes the white field of Printful's photo and tints it with
   whatever is underneath, so the garment sits on the page instead of inside a
   grey rectangle — but only if what is underneath is the page's cream. Flatten
   the wrap's own background too, or a darker panel shows through the photo. */
.product-image-wrap:has(img[data-photo-live="true"]),
.product-modal-image:has(img[data-photo-live="true"]),
.cart-item-image:has(img[data-photo-live="true"]),
.search-product-image:has(img[data-photo-live="true"]) {
  background: var(--cream, #f6f3eb) !important;
  box-shadow: none;
}
.floating-cap img[data-photo-live="true"],
img[data-edit-image="hero"][data-photo-live="true"] {
  mix-blend-mode: multiply;
  object-fit: contain;
  filter: drop-shadow(6px 16px 14px #1525291f);
}
`;

/* ──────────────────── more season, one switch ───────────────────────────── */

/**
 * The festive layer was one small garland of 18 flakes and two 46px trees, all
 * clipped inside a 656px hero — barely visible, and the owner's verdict was
 * "not festive enough". This adds, still behind the single admin switch:
 *
 *   • a scalloped garland with warm bulbs across the top of the hero
 *   • a row of glowing lights that pulse out of step
 *   • four corner snowflakes
 *   • a warm wash and a vignette over the hero so the season is felt in the
 *     colour temperature, not just in clip art
 *
 * Deliberately no red: the storefront is ink, cream and gold, and Santa-red
 * would look bolted on. It reads as a warm, gilded December instead.
 */
const SEASON_CSS = `
/* a warm wash over the whole hero while the season is on */
html.has-decorations .hero::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  background:
    radial-gradient(120% 90% at 50% -10%, #e5be7326 0%, #e5be730f 34%, transparent 62%),
    radial-gradient(70% 60% at 12% 100%, #b3cdda26 0%, transparent 60%),
    radial-gradient(70% 60% at 88% 100%, #e5be731f 0%, transparent 60%);
}

/* the garland across the top of the stage */
.armonia-decoration-layer .armonia-garland {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 46px;
  opacity: 0.8;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.16));
}

/* the string of lights, swaying */
.armonia-decoration-layer .armonia-lights {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 30px;
}
.armonia-decoration-layer .armonia-lights > span {
  position: absolute;
  top: 0;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #f7e7bd;
  box-shadow: 0 0 9px 3px #e5be7373;
  animation: armoniaTwinkle 2.9s ease-in-out infinite;
}
@keyframes armoniaTwinkle {
  0%, 100% { opacity: 0.32; transform: translateY(0) scale(0.85); }
  50%      { opacity: 1;    transform: translateY(5px) scale(1.12); }
}

/* four corner flakes, static so they survive reduced motion */
.armonia-decoration-layer .armonia-corner {
  position: absolute;
  opacity: 0.42;
}
.armonia-decoration-layer .armonia-corner.is-tl { top: 8px; left: 10px; }
.armonia-decoration-layer .armonia-corner.is-tr { top: 12px; right: 14px; }
.armonia-decoration-layer .armonia-corner.is-bl { bottom: 10px; left: 22px; }
.armonia-decoration-layer .armonia-corner.is-br { bottom: 14px; right: 26px; }

/* the four-stage treeline */
.armonia-decoration-layer .armonia-tree.is-left-inner { left: 84px; bottom: 3px; opacity: 0.4; }
.armonia-decoration-layer .armonia-tree.is-right-inner { right: 96px; bottom: 2px; opacity: 0.34; }

@media (prefers-reduced-motion: reduce) {
  .armonia-decoration-layer .armonia-lights > span { animation: none; opacity: 0.6; }
  html.has-decorations .hero::after { background: radial-gradient(120% 90% at 50% -10%, #e5be7322 0%, transparent 60%); }
}
`;

/* ────────────────────────── the photo manifest ──────────────────────────── */

const write = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  const kb = (Buffer.byteLength(data) / 1024).toFixed(1);
  console.log(`  ${path.relative(ROOT, file).padEnd(38)} ${kb} KB`);
};

/* ─────────────────────────────── extraction ─────────────────────────────── */

/* ───────────────────────────── image rebasing ───────────────────────────── */

/**
 * The Studio export addresses its images as `/images/x.webp` (its own hosting
 * root). This site publishes them under `/store/images/`, so every reference
 * has to be rebased — including the per-product `images` / `backImages` maps,
 * which are plain data and are therefore NOT covered by the bundle patch.
 *
 * This runs on both paths: when extracting from a fresh export, and every time
 * the catalogue is loaded from disk to render the page. Missing one of those
 * is how eight products ended up with 404s while the page looked fine.
 */
function rebaseImagesDeep(value) {
  if (typeof value === 'string') {
    return value.startsWith('/images/') ? `/store/images/${value.slice('/images/'.length)}` : value;
  }
  if (Array.isArray(value)) return value.map(rebaseImagesDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, inner] of Object.entries(value)) out[key] = rebaseImagesDeep(inner);
    return out;
  }
  return value;
}

/* ───────────────────────────── product overrides ────────────────────────── */

/**
 * Products that differ from the Studio export on purpose.
 *
 * The export is the design source, but the store sells physical goods and the
 * supplier catalogue decides what can actually be printed. The pick set is the
 * case in point: the export sells "upright contoured acrylic fingerpicks",
 * which no print-on-demand supplier makes. We sell a standard 6-pick set in the
 * same colours instead, and this keeps that decision from being silently undone
 * the next time someone runs `--export` with an older Studio file.
 *
 * Keyed by product id. Entries are merged over the export's record, so anything
 * not listed here keeps coming straight from Studio.
 */
const PRODUCT_OVERRIDES = {
  'connect-fingerpicks': {
    id: 'connect-picks',
    name: 'The Connect Pick Set',
    shortName: 'Connect Pick Set',
    price: 16,
    category: 'Accessories',
    type: 'picks',
    initialColor: 'ivory',
    badge: 'STAGE ESSENTIAL',
    subtitle: 'Six celluloid picks with the emblem',
    description:
      'The sound of the collection, in your pocket. Six premium celluloid picks in three gauges — two light for strumming, two medium for everything in between, two heavy for lead lines — each foil-stamped with the Armonia Connect emblem, in a slim pick wallet.',
    details: [
      'Six picks in three gauges: 2 × .46mm, 2 × .73mm, 2 × 1.0mm',
      'Foil-stamped Armonia Connect emblem on every pick',
      'Standard 351 shape with a smooth, bevelled edge',
      'Slim pick wallet included',
    ],
    fit: 'Standard 351 shape, the shape most players already know. The .46mm bends easily for strumming; the 1.0mm holds its attack for lead work.',
    colors: ['ivory', 'ink', 'sky', 'orange'],
    sizes: ['Set of 6'],
    images: {
      ivory: '/store/images/picks-ivory.webp',
      ink: '/store/images/picks-ink.webp',
      sky: '/store/images/picks-sky.webp',
      orange: '/store/images/picks-orange.webp',
    },
  },
};

/*
 * Build-time site copy. Only values that cannot change without a rebuild.
 *
 * `description` deliberately lives in store/catalog.json instead: it has to
 * list what is actually for sale, and the products change without a code
 * change — `node store/sync-catalog-file.mjs` derives it from the live rows.
 * A hardcoded description here is how the page came to advertise "signature
 * caps, everyday tees, hoodies, guitar pick sets" that no longer existed.
 */
const SITE_COPY = {
  title: 'Armonia Connect — Shop the Collection',
};

/*
 * Per-product state that is operational, not design: whether a product is on
 * sale and what it costs right now.
 *
 * WHY THIS EXISTS
 * store/catalog.json is the page's product list, and the page is generated.
 * A product switched on in the admin, or re-priced, is a database change — so
 * without a way to fold that back in, "in stock" would need a code edit or a
 * hand-edited JSON file. Both drift, and drift here means the page shows a
 * product the server refuses to sell, or the wrong number.
 *
 * `node store/sync-catalog-file.mjs` writes this map from the live rows, and
 * every build reads it. Hand edits are overwritten by that script — edit the
 * products in the admin, then run the script.
 *
 * A product whose row is in the map but no longer in the catalogue is dropped
 * rather than re-added: this map carries state, not products.
 */
const PRODUCT_STATE = {
  "unisex-classic-tee": { price: 30, inStock: true },
  "windbreaker-embroidered": { price: 45, inStock: true },
  "hat-embroidered": { price: 25, inStock: true },
  "hoodie-embroidered": { price: 45, inStock: true },
  "beanie-embroidered": { price: 20, inStock: true },
  "sticker": { price: 3.5, inStock: true },
};

function applyProductState(catalog) {
  if (!catalog || !Array.isArray(catalog.products)) return catalog;
  catalog.products = catalog.products.map((product) => {
    const state = PRODUCT_STATE[product.id];
    if (!state) return product;
    const next = { ...product };
    if (typeof state.price === 'number') next.price = state.price;
    if (state.inStock === false) next.inStock = false;
    else delete next.inStock;
    return next;
  });
  return catalog;
}

function applySiteCopy(catalog) {
  if (!catalog || typeof catalog !== 'object') return catalog;
  catalog.site = { ...(catalog.site || {}), ...SITE_COPY, noindex: false };
  return catalog;
}

function applyProductOverrides(catalog) {
  if (!catalog || !Array.isArray(catalog.products)) return catalog;
  const seen = new Set();
  catalog.products = catalog.products.map((product) => {
    const override = PRODUCT_OVERRIDES[product.id];
    if (!override) return product;
    seen.add(product.id);
    return { ...product, ...override };
  });
  // Deliberately no "add it if it is missing" branch. This map used to append
  // its entries, which meant that after the catalogue was replaced with the
  // real Printful products, the build quietly put a deleted product back on the
  // page — at a price the shop would never charge. An override renames what is
  // there; if the product is gone, so is the override.
  void seen;
  return catalog;
}

function rebaseCatalogImages(catalog) {
  if (!catalog || typeof catalog !== 'object') return catalog;
  if (Array.isArray(catalog.products)) catalog.products = rebaseImagesDeep(catalog.products);
  if (Array.isArray(catalog.elements)) catalog.elements = rebaseImagesDeep(catalog.elements);
  if (catalog.brand && typeof catalog.brand === 'object') catalog.brand = rebaseImagesDeep(catalog.brand);
  return catalog;
}

function extractExport(exportPath) {
  const html = fs.readFileSync(exportPath, 'utf8');
  const pick = (regex, what) => {
    const match = html.match(regex);
    if (!match) throw new Error(`Could not find ${what} in the export.`);
    return match;
  };

  const baseCss = pick(/<style id="armonia-base-css">([\s\S]*?)<\/style>/, 'the base stylesheet')[1];
  const appCode = pick(/<script type="module" id="armonia-app-code">([\s\S]*?)<\/script>/, 'the app code')[1];
  const config = JSON.parse(pick(/<script type="application\/json" id="armonia-config">([\s\S]*?)<\/script>/, 'the store config')[1]);
  const runtimeAssets = JSON.parse(
    pick(/<script id="armonia-assets">globalThis\.__ARMONIA_ASSETS__=(\{[\s\S]*?\})<\/script>/, 'the inlined asset map')[1],
  );
  const licenses = (html.match(/<script type="application\/json" id="open-source-licenses">([\s\S]*?)<\/script>/) || [])[1] || null;

  /* — images — */
  const assetMap = { ...runtimeAssets, ...(config.assets || {}) };
  fs.mkdirSync(OUT.imagesDir, { recursive: true });
  let imageBytes = 0;
  for (const [assetPath, value] of Object.entries(assetMap)) {
    if (typeof value !== 'string' || !value.startsWith('data:')) continue;
    const [, base64] = value.split(',');
    const name = path.basename(assetPath);
    if (!name) continue;
    const buf = Buffer.from(base64, 'base64');
    imageBytes += buf.length;
    fs.writeFileSync(path.join(OUT.imagesDir, name), buf);
  }
  // Brand marks travel in the config rather than the asset map.
  for (const [key, value] of [['logo', config.brand && config.brand.logo], ['favicon', config.brand && config.brand.favicon]]) {
    if (typeof value !== 'string' || !value.startsWith('data:')) continue;
    const [, base64] = value.split(',');
    const ext = value.startsWith('data:image/png') ? 'png' : 'webp';
    const name = key === 'logo' ? 'brand-logo.webp' : `favicon-store.${ext}`;
    fs.writeFileSync(path.join(OUT.imagesDir, name), Buffer.from(base64, 'base64'));
  }
  console.log(`  images: ${Object.keys(assetMap).length} files, ${(imageBytes / 1024 / 1024).toFixed(2)} MB`);

  /* — fonts: 5 Manrope weights + 2 DM Sans weights, inlined in the CSS — */
  fs.mkdirSync(OUT.fontsDir, { recursive: true });
  const faces = [];
  const faceRegex = /@font-face\{([^}]*)\}/g;
  let face;
  while ((face = faceRegex.exec(baseCss))) {
    const body = face[1];
    if (!/src:url\(data:font/.test(body)) continue;
    const family = (body.match(/font-family:([^;]+);/) || [])[1];
    const weight = (body.match(/font-weight:([^;]+);/) || [])[1] || '400';
    const src = (body.match(/src:url\(([^)]+)\)/) || [])[1];
    if (!family || !src) continue;
    const subtype = (src.match(/^data:(font\/[a-z0-9]+);base64,/) || [])[1] || 'font/ttf';
    const ext = subtype.includes('woff2') ? 'woff2' : subtype.includes('woff') ? 'woff' : 'ttf';
    const slug = `${family.replace(/\s+/g, '')}-${weight}.${ext}`;
    fs.writeFileSync(path.join(OUT.fontsDir, slug), Buffer.from(src.split(',')[1], 'base64'));
    faces.push({ family, weight, slug, format: ext === 'woff2' ? 'woff2' : ext === 'woff' ? 'woff' : 'truetype' });
  }
  const fontsCss = []; // rebuilt below
  write(
    OUT.fontsCss,
    [
      '/* Self-hosted so the store never waits on Google Fonts. */',
      ...faces.map(
        (f) => `@font-face{font-family:${f.family};font-style:normal;font-weight:${f.weight};font-display:swap;src:url(/store/fonts/${f.slug}) format("${f.format}");}`,
      ),
      '',
    ].join('\n'),
  );
  console.log(`  fonts: ${faces.length} files`);

  /* — stylesheet: drop the inlined font data, keep everything else intact — */
  const css = baseCss
    .replace(/@font-face\{[^}]*data:font[^}]*\}/g, '')
    .replace(/url\(data:font[^)]*\)/g, 'none');
  write(OUT.css, `/* Generated by store/build-store.mjs — edit the Studio export, not this file. */\n${css}`);

  /* — catalog: config minus the inlined binaries — */
  const catalog = JSON.parse(JSON.stringify(config));
  delete catalog.assets;
  catalog.brand = { ...(catalog.brand || {}), logo: '/store/images/brand-logo.webp', favicon: '/store/images/favicon-store.png' };
  applySiteCopy(catalog);
  applyProductOverrides(catalog);
  rebaseCatalogImages(catalog);
  write(OUT.catalog, `${JSON.stringify(catalog, null, 2)}\n`);

  /* — app bundle: the pristine export; main() applies the hooks when publishing — */
  write(OUT.bundle, appCode);
  return { config: catalog, licenses };
}

/* ───────────────────────── panel/src/app.js hooks ───────────────────────── */

/**
 * The Studio export is a finished app: its bag lives in React state and every
 * "Add to bag" writes there. We keep that (the header counter, the drawer, the
 * toasts all keep working) but need two seams so the same actions can hit the
 * server as well:
 *
 *   1. `dt(...)` — the add-to-bag handler. We prepend a delegate that the live
 *      runtime installs; when present it performs the add against
 *      /api/store/bag and then writes the result back into React state.
 *   2. the line that derives the bag count from that state. We prepend a
 *      binding step so the runtime receives the component's setState calls.
 *
 * Both replacements are anchored on exact source text and throw if the export
 * ever changes shape, so a future Studio export can never silently ship a
 * store whose bag only pretends to be real.
 */
const PATCHES = [
  {
    name: 'add-to-bag delegate',
    find: 'dt=(_,W,_e,re=1,g=!1)=>{',
    replace: 'dt=(_,W,_e,re=1,g=!1)=>{if(globalThis.__armoniaAddLive&&globalThis.__armoniaAddLive(_,W,_e,re,g))return;',
  },
  {
    name: 'bag-state binding',
    find: ',$=y.reduce((_,W)=>_+W.quantity,0),',
    replace: ',$=(globalThis.__armoniaBindBag&&globalThis.__armoniaBindBag(h,A),y.reduce((_,W)=>_+W.quantity,0)),',
  },
  {
    // The export's product accordion still talks about a "launch plan" and a
    // "preview collection". Shipping and returns are real now, so the copy is
    // rewritten to describe what actually happens. Fe(Gc) and Fe(ba) are the
    // bundle's own money formatters, so live prices keep flowing through.
    name: 'shipping accordion copy',
    find: `children:["Launch plan: ",Fe(Gc)," standard US shipping, free for orders"," ",Fe(ba),"+. A 30-day return window is planned for unworn goods. This is a preview collection; fulfillment and final policies will be connected before launch."]`,
    replace: `children:["Shipping is calculated at checkout based on your items and delivery address. You have 30 days to return unworn goods, handled at our US fulfilment partner — and if anything arrives damaged or wrong, send a photo and we replace it free."]`,
  },
  {
    name: 'product shipping message',
    find: 'children:["Free US shipping on orders ",Fe(ba),"+"]',
    replace: 'children:"Shipping calculated at checkout"',
  },
  {
    name: 'announcement shipping message',
    find: 'children:["FREE US SHIPPING ON ORDERS ",Fe(ba),"+"]',
    replace: 'children:"SHIPPING CALCULATED AT CHECKOUT"',
  },
  {
    // Footer's "STORE PREVIEW" badge is a leftover from the demo export. The
    // runtime also relabels it, but fixing it at the source means the badge is
    // correct on the very first paint (and for anyone without JS timing luck).
    name: 'footer preview badge',
    find: 'className:"preview-label",children:[u.jsx("span",{})," STORE PREVIEW"]',
    replace: 'className:"preview-label",children:[u.jsx("span",{})," SECURE CHECKOUT"]',
  },
  {
    // The storefront renders product photographs only for the types in this
    // list; anything else falls back to the "add your product photo"
    // placeholder. A beanie has no type of its own, so it would show cap photos
    // (wrong silhouette) or the placeholder (worse). Extending the list is
    // harmless for the products already using it.
    name: 'extra product types',
    find: 'const mg=["cap","tee","hoodie","windbreaker","picks"]',
    replace: 'const mg=["cap","tee","hoodie","windbreaker","picks","beanie","stickers"]',
    every: true,
  },
  {
    // Pin the centerpiece to the hat, regardless of the Studio featured setting.
    // If the hat is removed from configuration, keep the illustration but send
    // shoppers to the collection rather than a non-existent product.
    name: 'always feature the hat',
    find: 'At=ul.find(y=>y.id===s.featuredId)||ul[0]',
    replace: 'At=ul.find(y=>y.id==="hat-embroidered")||{id:"hat-embroidered",name:"Armonia Connect Hat",type:"cap",price:0,colors:["Black"],initialColor:"Black",images:{}}',
  },
  {
    name: 'ensure the frozen hero has a black swatch definition',
    find: 'ul=s.products,Jt=s.colors,ba=s.site.shippingThreshold',
    replace: 'ul=s.products,Jt={...s.colors,Black:s.colors.Black||{name:"Black",hex:"#212729"}},ba=s.site.shippingThreshold',
  },
  {
    name: 'hide hero price if the hat is absent',
    find: 'className:"hero-price",children:Fe(At.price)',
    replace: 'className:"hero-price",children:ul.some(p=>p.id==="hat-embroidered")?Fe(At.price):""',
  },
  {
    name: 'open the hat only when it exists',
    find: 'hero:u.jsx(gg,{onShop:()=>He(),onProduct:_=>Pe(At,_)})',
    replace: 'hero:u.jsx(gg,{onShop:()=>He(),onProduct:_=>ul.some(p=>p.id==="hat-embroidered")?Pe(At,_):He()})',
  },
  {
    name: 'cycle available hat colours on reload',
    find: 'function gg({onShop:s,onProduct:y}){const[h,f]=B.useState(At.initialColor)',
    replace: 'function gg({onShop:s,onProduct:y}){const[h,f]=B.useState(()=>globalThis.__armoniaNextHatColour?globalThis.__armoniaNextHatColour(At.colors):"Black")',
  },
  {
    name: 'hero offers only the available illustrated hat colours',
    find: 'className:"hero-swatch-row",children:At.colors.map(',
    replace: 'className:"hero-swatch-row",children:At.colors.filter(K=>["Black","Navy Blue","Burgundy Maroon"].includes(K)&&Jt[K]).map(',
  },
  {
    name: 'identify the approximate hat colour illustrations',
    find: 'className:"hero-color-name",children:Jt[h].name',
    replace: 'className:"hero-color-name",children:Jt[h].name+(h==="Black"?"":" · Colour illustration")',
  },
  {
    name: 'only show the existing black hat detail view',
    find: 'de==="detail"&&s.type==="cap"?u.jsx("img",{key:`${s.id}-${A}-detail`,className:"product-photo product-photo-cap detail-view",src:Ka(`/images/cap-hero-${A}.webp`)',
    replace: 'de==="detail"&&s.type==="cap"&&A==="Black"?u.jsx("img",{key:`${s.id}-${A}-detail`,className:"product-photo product-photo-cap detail-view",src:"/images/cap-hero-ink.webp"',
  },
  {
    name: 'only offer the existing black hat detail thumbnail',
    find: 's.type==="cap"&&u.jsx("button",{"aria-label":"Angled product view",onClick:()=>xe("detail"),className:de==="detail"?"active":"",children:u.jsx("img",{src:Ka(`/images/cap-hero-${A}.webp`),alt:""})})',
    replace: 's.type==="cap"&&A==="Black"&&u.jsx("button",{"aria-label":"Angled product view",onClick:()=>xe("detail"),className:de==="detail"?"active":"",children:u.jsx("img",{src:"/images/cap-hero-ink.webp",alt:""})})',
  },
  {
    name: 'replace decorative star component with brand logo',
    find: 'function Bt({className:s="",...y}){return u.jsx("svg",{className:s,viewBox:"0 0 100 100",fill:"none","aria-hidden":"true",...y,children:u.jsx("path",{d:"M50 0C50 33 67 50 100 50C67 50 50 67 50 100C50 67 33 50 0 50C33 50 50 33 50 0Z",fill:"currentColor"})})}',
    replace: 'function Bt({className:s="",...y}){return u.jsx(Yc,{className:s,...y})}',
  },
  {
    name: 'replace announcement star with brand logo',
    find: 'className:"announcement-separator",children:"✦"',
    replace: 'className:"announcement-separator",children:u.jsx(Bt,{})',
  },
  {
    // The hero preloads four product photographs, one per colour. After the
    // catalogue was replaced with the real Printful products, those files
    // (cap-hero-sky/ink/ivory/orange.webp) describe a cap that no longer
    // exists — four 404s on every page load, and a hero that starts blank
    // while it waits for them. The previews now come from the live catalogue,
    // so the preload is pointed at the featured product's own photo instead.
    name: 'hero preload follows the featured product',
    find: '["sky","ink","ivory","orange"].forEach(_=>{const W=new Image;W.src=Ka(`/images/cap-hero-${_}.webp`)})',
    replace:
      '(()=>{const W=new Image;W.src=Ka("/images/cap-hero-ink.webp")})()',
    every: true, // the path patch below runs first and rewrites the literal
  },
  {
    // The seasonal layer used to be fourteen autumn leaves with their own
    // palette baked in. The season now comes from the server (see
    // store/runtime.js), so this array only has to exist: the layer it fed is
    // replaced by the runtime's own snowflakes and trees.
    name: 'retire the autumn leaf palette',
    // `const Uf=[` is an unfinished expression; prefixing an empty array before
    // it leaves `const Uf=[];const _retiredLeafSpecs=[{...}]`, which is valid
    // only because the bundle closes those brackets. The leaf component patch
    // above is the one that must be careful, and it is.
    find: 'const Uf=[',
    replace: 'const Uf=[];const _retiredLeafSpecs=[',
    every: false,
  },
  {
    // ...and the leaf component with it. Kept as a function so any reference
    // the minifier left behind still resolves, but it renders nothing: leaving
    // an autumn maple drawn anywhere would be the bug this change fixes.
    name: 'retire the leaf component',
    // The replacement has to be a VALID head for whatever the bundle had after
    // the hook. An earlier version swapped in `return null;const _unused=[`,
    // which turned the function into `function Ff(){ return null; const
    // _unused=[const sh=[...` — a syntax error that made the whole bundle fail
    // to parse, and the storefront rendered a blank page.
    find: 'function Ff({leaf:_}){',
    replace: 'function Ff({leaf:_}){return null}function _retiredLeaf({leaf:_}){',
  },
  {
    // The pill was a per-browser preference (localStorage) that could only
    // ever turn the season *off* for one visitor — invisible to the shop
    // owner and unable to turn anything on. The admin switch replaces it, so
    // the pill's state starts off and its toggle is inert.
    name: 'retire the per-browser flare pill',
    find: 'armonia-fall-flares',
    replace: 'armonia-season-retired',
    every: true, // getItem + setItem in the same component
  },
  {
    // Nothing is drawn from the bundle's own idea of the season any more; the
    // runtime draws it from the server setting. Flipping these three reads to
    // false means the built page never renders autumn content, whatever a
    // stale catalogue says.
    name: 'season is drawn by the runtime, not the bundle',
    find: 'site.fallFlares!==!1',
    replace: 'site.fallFlares===!0&&!1',
    every: true,
  },
  {
    // "Autumn Orange" named a colour after a season the shop no longer has a
    // season for, and the same string was also the fall banner's headline.
    // Renaming the colour is honest; the banner below is never rendered, so
    // its copy only has to stop claiming a fall drop to anyone reading the JS.
    name: 'retire the autumn colour name',
    find: 'Autumn Orange',
    replace: 'Rust Orange',
    every: true,
  },
  {
    // The Studio editor's colour-panel label, and a note in its (unreachable on
    // this site) save dialog. Both name a season the shop does not have.
    name: 'retire the autumn accent label',
    find: 'Autumn orange accent',
    replace: 'Rust accent',
    every: true,
  },
  {
    name: 'retire the autumn editor note',
    find: 'All changes, autumn assets, styles, and shopping functionality are preserved in',
    replace: 'All changes, styles, and shopping functionality are preserved in',
    every: true,
  },
  {
    name: 'retire the fall drop banner copy',
    find: '🍁 LIMITED FALL DROP',
    replace: 'SEASONAL',
    every: true,
  },
  {
    name: 'retire the fall drop banner line',
    find: 'The Rust Orange Collection is here for the season • Cozy essentials made to connect',
    replace: 'Seasonal decorations are drawn by the storefront when they are switched on.',
    every: true,
  },
  {
    // The compiled export addresses its images as /images/x.webp (its own
    // hosting root). This site publishes them under /store/images/, so every
    // reference — string literals and template literals alike — is rebased.
    // Without this the store renders with 404s for all 43 product images.
    name: 'image base path',
    find: '/images/',
    replace: '/store/images/',
    every: true,
  },
  {
    // THE "ALL THE MOCKUPS ARE WRONG" BUG.
    //
    // The original resolver was:
    //
    //   (s,y)=>{ if(s.images?.[y]) return Ka(s.images[y]);
    //            if(s.type==="stickers") return Ka(`/store/images/stickers-${y}.webp`);
    //            const h=["sky","ink","ivory","orange"].includes(y)?y:"sky";
    //            return Ka(`/store/images/${s.type}-${h}.webp`) }
    //
    // Three ways it lied:
    //   • the filename used the colour KEY ("burgundy-maroon"), so it asked for
    //     /store/images/cap-burgundy-maroon.webp — a file that has never
    //     existed. Every colour except the ones with a matching file fell
    //     through to the branch below.
    //   • that branch's list is the autumn palette. "navy", "maroon",
    //     "forest-green" and "charcoal" are not in it, so every one of them
    //     became `sky` — a sky blue cap captioned "Navy".
    //   • nothing checked the file existed, so the browser got a 404 and the
    //     card showed a broken image or the wrong colour with no warning.
    //
    // The replacement asks the served catalogue for the right file per colour
    // (window.__armoniaPhotoFor, built by the runtime), falls back to the
    // colour SLUG — what the files are actually named — and only then to the
    // neutral placeholder, which does not pretend to be a colour.
    // The LIVE photo is consulted first, not last. The page's baked-in
    // `s.images` map is the stale one this rule exists to replace: it still
    // holds the old local stand-ins (a hoodie "Black" pointing at
    // hoodie-ink.webp). Checking it first meant every re-render — and a swatch
    // click is a re-render — snapped straight back to the stand-in, so choosing
    // a colour looked like it did nothing. Printful's own mockup wins.
    name: 'product photo resolution',
    find: 'Or=(s,y)=>{var f;if((f=s.images)!=null&&f[y])return Ka(s.images[y]);if(s.type==="stickers")return Ka(`/store/images/stickers-${y}.webp`);if(!mg.includes(s.type))return _y;const h=["sky","ink","ivory","orange"].includes(y)?y:"sky";return Ka(`/store/images/${s.type}-${h}.webp`)}',
    replace: 'Or=(s,y)=>{var f,m,e;const live=(m=globalThis.__armoniaPhotoFor)==null?void 0:m.call(globalThis,s,y);if(live)return Ka(live);if(globalThis.__armoniaLiveHasProduct&&globalThis.__armoniaLiveHasProduct(s.id))return _y;if((f=s.images)!=null&&f[y])return Ka(s.images[y]);const slug=(e=globalThis.__armoniaColourSlug)==null?void 0:e.call(globalThis,y);if(slug){const stem=`${s.type}-${slug}`;const front=s.type==="windbreaker"?`windbreaker-front-${slug}`:stem;if(globalThis.__armoniaPhotoExists&&globalThis.__armoniaPhotoExists(front))return Ka(`/store/images/${front}.webp`);if(globalThis.__armoniaPhotoExists&&globalThis.__armoniaPhotoExists(stem))return Ka(`/store/images/${stem}.webp`)}return _y}',
  },
  {
    // The hero photo had the same disease, plus one more lie: its alt text
    // says "Sky-inspired Armonia Connect Signature Cap", and "Signature Cap" is
    // a product that no longer exists. Screen readers and search engines were
    // being told about a deleted product in the wrong colour.
    //
    // Runs AFTER 'image base path': these replacement strings contain
    // "/store/images/", and that patch rewrites every "/images/". Reordering
    // them would produce "/store/store/images/".
    name: 'hero photo resolution',
    find: 'yg=s=>{var h,f,m;const y=`/store/images/cap-hero-${s}.webp`;return((f=(h=globalThis.__ARMONIA_CONFIG__)==null?void 0:h.assets)==null?void 0:f[y])||(["sky","ink","ivory","orange"].includes(s)?Ka(y):((m=At==null?void 0:At.images)==null?void 0:m[s])||Ka("/store/images/cap-hero-sky.webp"))}',
    replace: 'yg=s=>({"Black":"/store/images/cap-hero-ink.webp","Navy Blue":"/store/images/cap-hero-navy-illustration.png","Burgundy Maroon":"/store/images/cap-hero-maroon-illustration.png"})[s]||"/store/images/cap-hero-ink.webp"',
  },
  {
    name: 'keep the frozen hero asset independent of live mockups',
    find: '"data-edit-image":"hero","data-edit-color":h,"data-asset-path":',
    replace: '"data-edit-image":"hero","data-edit-color":h,"data-asset-path":',
  },
  {
    name: 'hero swatch labels name the featured product',
    find: 'Show cap in ${Jt[K].name}',
    replace: 'Show ${At.name} in ${Jt[K].name}',
  },
  {
    name: 'hero alt text names the real product',
    find: 'Sky-inspired Armonia Connect Signature Cap in ${Jt[h].name} with gold embroidery',
    replace: '${At.name} in ${Jt[h].name}',
  },
  {
    name: 'apparel gallery supports matching back views',
    find: 'de==="back"&&s.type==="windbreaker"?u.jsx("img",{key:`${s.id}-${A}-back`,className:"product-photo product-photo-windbreaker",src:Ka(s.backImages?s.backImages[A]:`/store/images/windbreaker-back-${A}.webp`),alt:`${s.name} back view`,width:"850",height:"850"})',
    replace: '["back","side"].includes(de)&&["tee","hoodie","windbreaker"].includes(s.type)?u.jsx("img",{key:`${s.id}-${A}-${de}`,className:`product-photo product-photo-${s.type}`,"data-photo-product":s.id,"data-photo-colour":A,"data-photo-side":de,"data-photo-live":/^https?:/i.test(globalThis.__armoniaPhotoFor?.(s,A,de)||"")?"true":void 0,src:Ka(globalThis.__armoniaPhotoFor?.(s,A,de)||globalThis.__armoniaPhotoPlaceholder),alt:`${s.name} in ${Jt[A].name}, ${de} view`,width:"850",height:"850"})',
  },
  {
    name: 'apparel back thumbnail',
    find: 's.type==="windbreaker"&&u.jsx("button",{"aria-label":"Back product view",onClick:()=>xe("back"),className:de==="back"?"active":"",children:u.jsx("img",{src:Ka(s.backImages?s.backImages[A]:`/store/images/windbreaker-back-${A}.webp`),alt:"Back view"})})',
    replace: '["tee","hoodie","windbreaker"].includes(s.type)&&(s.type==="windbreaker"?["back"]:["back","side"]).map(view=>u.jsx("button",{"aria-label":`${view==="back"?"Back":"Side"} product view`,onClick:()=>xe(view),className:de===view?"active":"",children:u.jsx("img",{"data-photo-product":s.id,"data-photo-colour":A,"data-photo-side":view,"data-photo-live":/^https?:/i.test(globalThis.__armoniaPhotoFor?.(s,A,view)||"")?"true":void 0,src:Ka(globalThis.__armoniaPhotoFor?.(s,A,view)||globalThis.__armoniaPhotoPlaceholder),alt:`${view} view`})},view))',
  },
  {
    name: 'format cents consistently',
    find: 'Fe=s=>new Intl.NumberFormat("en-US",{style:"currency",currency:Zn,minimumFractionDigits:0,maximumFractionDigits:2}).format(s)',
    replace: 'Fe=s=>new Intl.NumberFormat("en-US",{style:"currency",currency:Zn,minimumFractionDigits:Number.isInteger(s)?0:2,maximumFractionDigits:2}).format(s)',
  },
  {
    name: 'show starting price for variants',
    find: 'className:"product-price",children:Fe(s.price)',
    replace: 'className:"product-price",children:(globalThis.__armoniaHasVariantPrices?.(s)?"From ":"")+Fe(s.price)',
  },
  {
    name: 'show selected size price in product modal',
    find: 'className:"modal-price",children:[Fe(s.price)," ",u.jsx("span",{children:Zn})]',
    replace: 'className:"modal-price",children:[Fe((globalThis.__armoniaVariantPrice?.(s,A,w)??Math.round(s.price*100))/100)," ",u.jsx("span",{children:Zn})]',
  },
  {
    name: 'apparel gallery label',
    find: 's.type==="windbreaker"?"TWO-SIDED VIEW · FRONT & BACK":"THE LITTLE DETAILS MAKE IT."',
    replace: '["tee","hoodie","windbreaker"].includes(s.type)?!globalThis.__armoniaPhotoFor?.(s,A,["back","side"].includes(de)?de:"front")?`${de.toUpperCase()} VIEW NOT AVAILABLE`:"PRODUCT VIEW":"THE LITTLE DETAILS MAKE IT."',
  },
  {
    // Let the runtime correct a stale mockup.
    //
    // The page is built from store/catalog.json, which is generated. Once a
    // Printful sync has run, a product's real mockups live in the database —
    // and those are the pictures of the thing the owner actually designed. They
    // are CDN URLs minted by Printful, so a build can never contain them. The
    // <img> now says which product and colour it is showing, so the runtime can
    // swap in the server's photo when it differs instead of guessing from the
    // src attribute.
    name: 'product photos are identifiable to the runtime',
    find: '"data-editor-product":s.id,"data-edit-color":y,src:Or(s,y)',
    replace: '"data-editor-product":s.id,"data-edit-color":y,"data-photo-product":s.id,"data-photo-colour":y,"data-photo-live":/^https?:/i.test(Or(s,y))?"true":void 0,src:Or(s,y)',
  },
];

function patchAppCode(code) {
  let patched = code;
  for (const patch of PATCHES) {
    const count = patched.split(patch.find).length - 1;
    if (patch.every) {
      if (count < 1) {
        throw new Error(`The exported app code no longer contains \"${patch.find}\" (\"${patch.name}\" patch).`);
      }
      patched = patched.split(patch.find).join(patch.replace);
      continue;
    }
    if (count !== 1) {
      throw new Error(
        `The exported app code no longer matches the "${patch.name}" hook (found ${count}× "${patch.find}").\n` +
          'Fix PATCHES in store/build-store.mjs before deploying — without it the bag would not reach /api/store.',
      );
    }
    patched = patched.replace(patch.find, patch.replace);
  }
  return patched;
}

/* ─────────────────────────────── the bridge ─────────────────────────────── */

/**
 * Appended to the exported app code. The bundle is a minified IIFE universe:
 * `B` is React, `u` is the jsx factory, `bg` renders the bag (with the demo
 * checkout), `Eg` renders the info/contact modal, and the last statement
 * mounts the app. We expose exactly those four things so
 * /store/live.js can replace the two demo components with real ones,
 * then start it. Nothing else about the bundle is touched.
 */
const BRIDGE_HOOK = `
/* ── Armonia live-store bridge (injected by store/build-store.mjs) ───────── */
globalThis.__armoniaPhotoPlaceholder = _y;
globalThis.ArmoniaBridge = {
  React: B,
  jsx: u.jsx,
  get config() { return globalThis.__ARMONIA_CONFIG__ || {}; },
  /** Swap the two demo components for the live ones. */
  swap(parts) {
    if (parts && typeof parts.bag === 'function') bg = parts.bag;
    if (parts && typeof parts.info === 'function') Eg = parts.info;
    return true;
  },
};
try {
  if (globalThis.ArmoniaLive) globalThis.ArmoniaLive.start(globalThis.ArmoniaBridge);
  else console.error('[store] store/live.js did not load; the bag falls back to browser storage.');
} catch (err) {
  console.error('[store] live runtime failed to start', err);
}
`;

/* ───────────────────────────── policy pages ───────────────────────────── */

async function renderPages() {
  const { page } = await import(pathToFileURL(path.join(ROOT, 'store/pages/shell.mjs')).href);

  write(
    OUT.shipping,
    page({
      title: 'Shipping & returns',
      description: 'Shipping times, costs and the 30-day return policy for Armonia Connect orders. Returns are handled at our US fulfilment partner.',
      eyebrow: 'The good-to-know details',
      heading: 'Shipping & returns.',
      current: 'shipping',
      body: `
      <div class="grid">
        <div class="card"><h3 style="margin-top:0">Ships from the US</h3><p style="margin:0">Packed in 2–4 business days, with tracking by email the moment it leaves.</p></div>
        <div class="card"><h3 style="margin-top:0">Calculated shipping</h3><p style="margin:0">Shipping is calculated at checkout based on your items and address.</p></div>
        <div class="card"><h3 style="margin-top:0">30-day returns</h3><p style="margin:0">Returns land at our US fulfilment partner, never overseas. Refunded within 5 business days of arrival.</p></div>
      </div>

      <div class="rule">${'<svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true"><path d="M50 0C50 33 67 50 100 50C67 50 50 67 50 100C50 67 33 50 0 50C33 50 50 33 50 0Z"/></svg>'}<i></i></div>

      <h2>Shipping</h2>
      <p>Shipping within the United States is calculated at checkout using the items in your order and your delivery address.</p>
      <p>You’ll get a confirmation as soon as you order and a tracking link as soon as your parcel is on its way. We ship within the United States only for now.</p>

      <h2 id="returns">Returns &amp; exchanges</h2>
      <p>You have <strong>30 days from delivery</strong>. Returns are handled at our fulfilment partner’s US facility, so wherever you are, nothing goes back overseas.</p>

      <h3>Damaged, misprinted or the wrong item</h3>
      <p>Send a photo within 30 days and we’ll replace it free or refund you — your choice. Don’t post it back; there’s no point paying return shipping on something we got wrong.</p>

      <h3>Changed your mind, or the size is off</h3>
      <ul>
        <li>Items must be unworn, unused and in their original packaging.</li>
        <li>Email the address on your receipt (or <a class="link" href="/store/contact">use this form</a>) with your order number and we’ll send return instructions.</li>
        <li>Return postage is yours to cover.</li>
        <li>Once it reaches our fulfilment partner we refund the item to your original payment method within 5 business days.</li>
      </ul>

      <h3>Exchanges</h3>
      <p>Tell us the size or colour you’d like and we’ll reserve it while your return travels back. If you’d rather not wait, order the new size and return the original — the refund lands as soon as it’s received.</p>

      <h3>What we can’t take back</h3>
      <ul>
        <li>Opened sticker sets, and caps that have been worn or lost their tags.</li>
        <li>Pick sets are covered for defects and errors only. They ship from our overseas print partner, so posting a $16 set back costs more than the set — we’ll reprint it instead.</li>
      </ul>

      <p>Anything unclear? <a class="link" href="/store/contact">Send us a note</a> and a real person will answer.</p>

      <p style="margin-top:30px"><a class="cta" href="/store/">Back to the collection</a></p>
      `,
    }),
  );

  write(
    OUT.care,
    page({
      title: 'Product care',
      description: 'How to wash, dry and store your Armonia Connect pieces so they stay good as new.',
      eyebrow: 'A little care goes a long way',
      heading: 'Keep your good things good.',
      current: 'care',
      body: `
      <div class="card">
        <h2 style="margin-top:0">Tees &amp; hoodies</h2>
        <p>Turn inside out, wash cold with similar colours, and air dry. Heat is the only thing that ages cotton and embroidery — keep it out of the dryer and off the iron.</p>
        <ul><li>Machine wash cold, gentle cycle</li><li>Do not iron directly over the emblem</li><li>Air dry flat or line dry</li></ul>
      </div>
      <div class="card">
        <h2 style="margin-top:0">Windbreakers</h2>
        <p>Zip everything closed, wash cold on a gentle cycle, hang to dry. The water-resistant finish does not like heat or fabric softener.</p>
        <ul><li>No tumble drying, no dry cleaning</li><li>Refresh the water resistance with a cool iron through a cloth — never directly</li></ul>
      </div>
      <div class="card">
        <h2 style="margin-top:0">Caps &amp; totes</h2>
        <p>Spot clean with mild soap and cold water, reshape the cap while damp, and let it air dry. No bleach, no washing machine.</p>
      </div>
      <div class="card">
        <h2 style="margin-top:0">Stickers, picks &amp; bottles</h2>
        <p>Apply stickers to a clean, dry, smooth surface and press from the middle out. Wipe picks with a soft cloth after playing — foil stamping stays crisp when it isn't left in a case with keys. Hand wash bottles; the foil emblem prefers it.</p>
      </div>
      <p style="margin-top:30px"><a class="cta" href="/store/">Back to the collection</a></p>
      `,
    }),
  );

  write(
    OUT.contact,
    page({
      title: 'Contact',
      description: 'Questions about an Armonia Connect order, sizing or a return? Send us a note — a real person replies.',
      eyebrow: 'Let’s make a connection',
      heading: 'Hey, good company.',
      current: 'contact',
      body: `
      <p>Questions about an order, sizing, or a return? Send a note and a real person will reply — usually within one business day.</p>
      <form data-contact novalidate>
        <label>Your name<input name="name" required maxlength="100" autocomplete="name" placeholder="Alex Garcia"></label>
        <label>Email address<input name="email" type="email" required maxlength="150" autocomplete="email" placeholder="you@example.com"></label>
        <label>Subject<input name="subject" maxlength="140" placeholder="Question about the Connection Hoodie"></label>
        <label>Your message<textarea name="message" required maxlength="2000" placeholder="Tell us what’s on your mind…"></textarea></label>
        <div><button class="cta" type="submit">Send message</button></div>
        <p class="note">Prefer email? Write to <a class="link" href="mailto:maestro.armoniaconnect@gmail.com">maestro.armoniaconnect@gmail.com</a>. See our <a class="link" href="/privacy.html">privacy policy</a>.</p>
        <p class="status" data-status role="status"></p>
      </form>
      <div class="rule"><svg viewBox="0 0 100 100" fill="currentColor" aria-hidden="true"><path d="M50 0C50 33 67 50 100 50C67 50 50 67 50 100C50 67 33 50 0 50C33 50 50 33 50 0Z"/></svg><i></i></div>
      <h2>Before you write</h2>
      <ul>
        <li><strong>Where’s my order?</strong> Tracking is emailed at dispatch — check your spam folder, then send us the order number (AC-XXXXXX).</li>
        <li><strong>Sizing:</strong> the tees and hoodies are a relaxed unisex fit. Garment chest widths (laid flat) are in the size guide on each product page.</li>
        <li><strong>Returns &amp; exchanges:</strong> you have 30 days. Everything you need is on the <a class="link" href="/store/shipping#returns">shipping &amp; returns</a> page.</li>
      </ul>
      `,
    }),
  );
}

/* ────────────────────────────────── page ────────────────────────────────── */

function renderPage(config, { licenses } = {}) {
  const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  const catalogAttrs = {
    'data-commerce': 'live',
    'data-colors': json(config.colors || {}),
    'data-products': json(
      (config.products || []).map((p) => ({
        id: p.id,
        name: p.name,
        type: p.type,
        price: p.price,
        colors: p.colors,
        sizes: p.sizes,
      })),
    ),
  };
  const attrString = Object.entries(catalogAttrs)
    .map(([key, value]) => `${key}="${String(value).replace(/"/g, '&quot;')}"`)
    .join(' ');

  const title = config.site.title;
  const description = config.site.description;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="#142225">
<meta name="robots" content="index, follow">
<link rel="canonical" href="https://www.armoniaconnect.com/store/">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Armonia Connect">
<meta property="og:url" content="https://www.armoniaconnect.com/store/">
<meta property="og:image" content="https://www.armoniaconnect.com/store/images/community.webp">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="/store/images/favicon-store.png">
<link rel="apple-touch-icon" href="/store/images/favicon-store.png">
<link rel="preconnect" href="https://checkout.stripe.com">
<link rel="preload" as="font" type="font/ttf" href="/store/fonts/Manrope-500.ttf" crossorigin>
<link rel="stylesheet" href="/store/fonts.css">
<link rel="stylesheet" href="/store/base.css">
<link rel="stylesheet" href="/store/visuals.css">
<script>globalThis.__ARMONIA_SELF_CONTAINED__=true;globalThis.__ARMONIA_FRAME__=false;globalThis.__ARMONIA_SELECT__=false;globalThis.__ARMONIA_DISABLE_EDITOR__=true;</script>
<script type="application/json" id="armonia-config">${json(config)}</script>
</head>
<body ${attrString}>
<nav class="suite-ribbon" aria-label="Explore Armonia Connect"><span>Explore Armonia Connect</span><a href="/transcription/">Transcriptions <span aria-hidden="true">↗</span></a><a href="/course/">Course login <span aria-hidden="true">↗</span></a><a href="/">Home <span aria-hidden="true">↗</span></a></nav>
<div id="root"></div>
<noscript>
  <div style="padding:48px 24px;font-family:Georgia,serif;background:#f6f3eb;color:#142529;text-align:center">
    <h1 style="font-size:28px">Armonia Connect</h1>
    <p>This store needs JavaScript to show the collection, bag and checkout.</p>
    <p>Prefer email? Write to <a href="mailto:maestro.armoniaconnect@gmail.com">maestro.armoniaconnect@gmail.com</a> and we will sort you out.</p>
  </div>
</noscript>
<script defer src="/store/views.js"></script>
<script defer src="/analytics.js"></script>
<script defer src="/store/photo-cutout.js"></script>
<script type="module" src="/store/live.js"></script>
<script type="module" src="/store/frontend.js"></script>
${licenses ? `<script type="application/json" id="open-source-licenses">${licenses}</script>` : ''}
</body>
</html>
`;
}

/**
 * Append `window.__ARMONIA_PHOTOS` to the runtime.
 *
 * The product-photo resolver in the bundle (see the 'product photo resolution'
 * patch) asks this list before returning a path. Without it the resolver can
 * only guess, and guessing is exactly how a sky-blue cap ended up captioned
 * "Navy Blue": a missing file plus a fallback that had to return *something*.
 *
 * Listing the real filenames lets a missing photo be missing — the card then
 * shows the neutral placeholder and the product page says so, rather than
 * showing a different colour and letting the shopper find out at delivery.
 */
function withPhotoManifest(runtimeCode) {
  const stems = fs
    .readdirSync(OUT.imagesDir)
    .filter((name) => name.endsWith('.webp'))
    .map((name) => name.replace(/\.webp$/, ''))
    .sort();
  const manifest = JSON.stringify(stems);
  const note = [
    '/* Built by store/build-store.mjs: every product photo that exists on disk.',
    '   The photo resolver consults this so a missing colour shows an honest',
    '   placeholder instead of another colour\'s product. */',
    `globalThis.__ARMONIA_PHOTOS = new Set(${manifest});`,
    'globalThis.__armoniaPhotoExists = function (stem) {',
    '  return Boolean(stem) && globalThis.__ARMONIA_PHOTOS.has(String(stem));',
    '};',
    '',
  ].join('\n');
  return runtimeCode + '\n' + note;
}

/* ─────────────────────────────────── run ─────────────────────────────────── */

async function main() {
  const args = process.argv.slice(2);
  const exportIndex = args.indexOf('--export');
  console.log('Armonia store build');

  let config;
  let licenses = null;

  if (exportIndex !== -1) {
    const exportPath = args[exportIndex + 1];
    if (!exportPath || !fs.existsSync(exportPath)) {
      console.error(`\nUsage: node store/build-store.mjs --export path/to/studio-export.html\n(hint: pass the exported "index.html" from Armonia Studio)`);
      process.exit(1);
    }
    console.log(`  extracting from ${path.basename(exportPath)}`);
    ({ config, licenses } = extractExport(exportPath));
  } else {
    for (const file of [OUT.catalog, OUT.bundle, OUT.css]) {
      if (!fs.existsSync(file)) {
        console.error(`\n  missing ${path.relative(ROOT, file)} — run with --export <studio-export.html> once.\n`);
        process.exit(1);
      }
    }
    config = rebaseCatalogImages(applyProductState(applyProductOverrides(applySiteCopy(JSON.parse(fs.readFileSync(OUT.catalog, 'utf8'))))));
    const licensesMatch = fs.readFileSync(OUT.page, 'utf8').match(/<script type="application\/json" id="open-source-licenses">([\s\S]*?)<\/script>/);
    licenses = licensesMatch ? licensesMatch[1] : null;
  }

  // Publish the browser assets. store/frontend.bundle.js is the pristine
  // export; the hooks and the bridge are applied here, on the way out, so the
  // patch can never be applied twice.
  if (!fs.existsSync(OUT.bundle)) {
    console.error(`\n  missing ${path.relative(ROOT, OUT.bundle)} — run with --export <studio-export.html> once.\n`);
    process.exit(1);
  }
  const appCode = patchAppCode(fs.readFileSync(OUT.bundle, 'utf8'));
  write(path.join(ROOT, 'public/store/frontend.js'), `${appCode}\n${BRIDGE_HOOK}`);
  if (fs.existsSync(OUT.runtime)) {
    // Hand the runtime the list of photos that actually exist on disk, so the
    // storefront can say "there is no photo of a forest green hoodie" instead
    // of silently painting a hoodie of another colour. Built here, at build
    // time, because the browser cannot list a directory.
    write(OUT.runtimePublic, withPhotoManifest(fs.readFileSync(OUT.runtime, 'utf8')));
  }

  /* Keep the on-disk catalogue in step with the page. lib/store/catalog.js
     prices every order from OUT.catalog, so if the build can rewrite the page
     but not the catalogue, the storefront shows one product and Stripe is
     asked to charge for another. Rewriting it here makes that impossible. */
  write(
    OUT.catalog,
    `${JSON.stringify(rebaseCatalogImages(applyProductState(applyProductOverrides(applySiteCopy(JSON.parse(fs.readFileSync(OUT.catalog, 'utf8')))))), null, 2)}\n`,
  );

  /* Live-photo styling. Appended here rather than in extractExport() because
     that only runs with --export: the CSS was being generated on a code path a
     normal build never takes, so the rule silently never reached the browser.
     Appending (not replacing) keeps the Studio export's own rules intact. */
  // Strip any previously appended block first, so a changed block actually
  // replaces the old one. The first version only appended when nothing was
  // there, which made the rule idempotent and therefore impossible to update —
  // adding "armonia-lights" to it silently did nothing.
  const APPENDED_START = '\n\n/* ══════════ appended by build-store.mjs ══════════ */';
  const stylesheet = fs.readFileSync(OUT.css, 'utf8').split(APPENDED_START)[0];
  write(OUT.css, stylesheet + APPENDED_START + '\n' + LIVE_PHOTO_CSS + '\n' + SEASON_CSS);

  write(OUT.page, renderPage(config, { licenses }));
  await renderPages();
  console.log('  done — the store is at /store/');
}

main().catch((err) => {
  console.error(`\n  build failed: ${err.message}\n`);
  process.exit(1);
});
