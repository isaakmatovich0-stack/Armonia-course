# Transcription sales: manual email fulfillment

Checkout remains **off by default**. The owner has confirmed the five current pieces are ready and has chosen email delivery within one business day. This code has mock tests, not a verified production payment flow; do not activate live sales until the checks below have succeeded. Never test using existing customer orders.

## How it works

Under **Admin → Transcription Suite → Manage sales & orders**, set the price and enable each saved, non-example product. The product is fulfilled manually; no PDF upload is required. Stripe Checkout collects the payment and customer email. The server snapshots the piece, price and delivery mode in the order. Only a verified paid Stripe session with matching order, session ID, USD amount and currency is recorded as **Paid — awaiting manual delivery**. A success redirect is not proof of payment.

Check the admin queue regularly, verify payment and refund/dispute status in Stripe, email the correct file to the buyer within one business day, then use **Mark as sent**. That button only records an admin action; it does not send or verify an email. The mail link opens the admin's email app and does not attach a file. The admin lists the 100 oldest unresolved orders, the 100 oldest awaiting payment, and the 50 most recent orders; check for backlog and reconcile Stripe independently. No instant admin alert is guaranteed.

Existing orders retain their original PDF path and automatic-delivery behavior. Existing `sending` or `review` orders for automatic delivery can have uncertain send outcomes: check Stripe and the email provider before any manual resend. Do not delete old private files or blindly replay previous events.

## Before production activation

1. Confirm the sales schema, rate-limit RPC and RLS are in place and private. The `manual` delivery marker uses the existing non-null `asset_path` and `review` state; no database migration is required. Confirm that an admin-only order queue works in an isolated environment.
2. Independently verify the Stripe account and webhook destination `/api/webhook`, signing secret, and `checkout.session.completed` and `checkout.session.async_payment_succeeded` events. Confirm current course and store webhooks remain unaffected. The existence of an environment variable does not verify that Stripe is configured correctly.
3. Test an isolated Stripe test-mode checkout with a separate test database and test webhook. Verify paid versus unpaid, buyer email, item and price, duplicate events, races, refunded/disputed payments, reconciliation, and admin authentication/mark-sent, without submitting a real purchase or replaying live events. Check that a delayed/missing webhook is recovered and that the correct customer email appears.
4. Configure and independently verify `TRANSCRIPTION_RECONCILE_ENABLED=true`, `CRON_SECRET`, Resend alerts, external cron monitoring, and a separate high-entropy `TRANSCRIPTION_RATE_LIMIT_SECRET`. The current daily cron is not immediate and cannot recover a session that was never recorded; monitor Stripe directly as well. Confirm the operator can meet the one-business-day commitment and review taxes, refund policy, and rights to distribute each arrangement.
5. Set prices in **Manage sales & orders** and enable the five authorized pieces only after the flow is ready. Set `TRANSCRIPTION_CHECKOUT_ENABLED=true` only after all prerequisites and tests pass, then deploy and verify without creating a real purchase. Checkouts are intentionally blocked without all safety flags and required environment variables.

## Release status

Checkout is not yet activated. Production webhook delivery, test-mode payment, reconciliation and monitoring have not been independently verified. Do not represent live purchase or delivery as working until they have been checked.
