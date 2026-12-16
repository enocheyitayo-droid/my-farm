# Kings Delights Farms

Responsive live-poultry order storefront deployed as static files and Vercel Functions, backed by PostgreSQL. Includes private order links, signed admin sessions, itemised quotes, Paystack checkout, manual bank-transfer verification, PDF invoices and visit reservations. The catalog includes Chicken, Noiler, Broiler, Old Layer, Local Turkey and Imported Turkey. Prices and stock are editable in the admin panel. Submitted orders remain requests until the farm confirms availability, total and date.

The UI uses temporary illustrated placeholders until the farm's product photographs are supplied. The initial catalog has the sizes and ages shared by the owner; unset product prices and delivery / home-processing fees need to be entered in Admin before customers can see an exact total. Paystack checkout is initialized server-side when `PAYSTACK_SECRET_KEY` and a customer email are available. Add `https://your-host/api/paystack/webhook` as the Paystack webhook URL so verified payments update orders automatically. Email remains optional; customers without one can use the bank-transfer fallback. n8n webhook events are prepared but are inactive until `N8N_WEBHOOK_URL` and `N8N_WEBHOOK_SECRET` are configured; an n8n workflow and WhatsApp provider credentials are also required.

Vercel deployment uses `api/[...path].mjs`, `lib/db.mjs`, `lib/auth.mjs`, `schema.sql` and `vercel.json`. The legacy `server.mjs` and SQLite `migration.sql` remain for reference and local compatibility; Vercel does not run them. Follow [VERCEL-DEPLOY.md](VERCEL-DEPLOY.md) before deployment.

## Run

Install Node.js 20 or later. Run `npm install`, connect a PostgreSQL database, set the variables in `.env.example`, and run `npm run dev` to use Vercel's local runtime. Visit http://localhost:3000/farms and /farms/admin. The old `node server.mjs` command is not the Vercel deployment path.

Apply `schema.sql` once to the new Postgres database before the first deployment. Monetary amounts are integer Nigerian naira. Public request totals are never trusted. Accepted quote values and bank instructions are snapshotted to invoices. This creates a fresh database; it does not import records from an existing SQLite database.

## Product catalog and admin

Open `/farms/live` to place a poultry order request and `/farms/admin` for the secure admin panel. Set `ADMIN_PASSWORD` in the host environment before launch. In Admin → Products, sizes and prices, update each product, set per-bird prices, and mark availability. The website calculates a bird subtotal only when every selected variant has a configured price; delivery and home processing are quoted separately. The team reviews each order, confirms stock and date, then issues an itemised quote. Customers accept it before payment instructions are sent.

Each submitted request is saved before the customer reaches the confirmation/WhatsApp step. The server snapshots the selected catalog option labels, unit prices, quantities, submitted customer details and submission time into the request record. A configured delivery zone fee is included only when its `name` matches the selected area; unconfigured delivery or home-service charges remain explicitly unquoted until the farm issues a final quote. Admin → Orders shows customer contact details, captured price breakdown, request status and a per-order WhatsApp link. Status changes are saved on the request record; existing quote, payment and visit scheduling states remain supported.

The n8n sender posts JSON events (`order_received`, `quote_ready`, `payment_requested`, `payment_confirmed`) to the configured HTTPS webhook. It includes an HMAC-SHA256 signature and a shared secret header for workflow validation. Live orders include an unchecked optional WhatsApp order-update consent flag; the workflow sends a customer message only when `customer.whatsappOptIn` is `true`. The payment request event includes the Paystack authorization URL when online checkout is available. Paystack's webhook endpoint is `/api/paystack/webhook`; the app verifies the signature, amount, currency and reference before marking a payment confirmed.

## Configure before launch

Admin → Business & service settings. Set phone (international digits), email, operating hours, areas, catering URL, bank instructions, approved terms/preparation text and site questions. Define teams as `[{"name":"Team A","capacity":50}]`, zones as `[{"name":"Approved area","fee":5000}]` and service rates as `[{"bird":"chicken","preparation":"clean","rate":1000}]`. These are syntax examples only, not business prices or availability. Admin-reviewed quotes explicitly itemise rates and location charges; no maps/distance integration is claimed. Packaging is hidden unless enabled. Deposit setting may be null (policy not supplied); each quote explicitly defines required payment.

Configure workingDays (Sunday=0), blockedDates (`YYYY-MM-DD`), openHour/closeHour, minutesPerBird, travelBufferMinutes and holdMinutes. Reservation intervals include processing duration and travel buffer. Capacity is maximum overlapping bird workload per team. The admin assigns a team and reserves capacity before verifying the required payment. Expired unpaid holds cannot secure confirmation; late payment remains verified but needs capacity review. Requested time windows are preferences.

## End-to-end workflow

1. Customer submits /farms/processing or /farms/live, saves the private access link.
2. Admin reviews customer/location/date, supplies itemised quote, required payment, expiry, due date and approved terms.
3. Customer accepts through the private link; immutable invoice generated with PDF download.
4. Admin creates a capacity hold for the reviewed date/team. Customer submits private transfer reference/details.
5. Admin verifies actual bank receipt. Once required payment and a valid hold exist, the booking is Confirmed.
6. Admin progresses Team En Route → Processing → Completed. Payment and booking states remain separate. Customer change/cancellation requests await admin review.

Reference numbers alone cannot retrieve records. Tokens remain in URL fragments and travel in request headers, not server URL logs. WhatsApp messages include the private customer link: share only with intended recipients. Click-to-chat does not send automatically or attach a PDF. Download PDFs for attachment.

## Deployment and catering integration

Deploy from GitHub to Vercel using the repository root and the settings in `VERCEL-DEPLOY.md`. Set `PUBLIC_URL` to the deployed HTTPS URL and configure the matching Paystack webhook URL if Paystack is enabled. The original simulated catering form cannot be patched without its source; remove its fake success and show backend-unavailable messaging until it has real submission.

Bind is localhost by default; use a reverse proxy on the same host. Preserve Host and set X-Forwarded-Proto appropriately. Do not expose SQLite or .env through the web server. Use one server instance: sessions and abuse limits are memory-based. A restart signs admins out. Configure trusted ingress and distributed rate limiting before scaling. This MVP uses one shared administrator credential; audit identifies customer/admin role, not distinct staff identities. Multi-staff deployments need individual identities.

## Explicit remaining boundaries

No source/branding assets for the original catering website were provided. Product photos remain placeholders until the farm supplies real photos. No automatic WhatsApp delivery until n8n and a WhatsApp Business provider are configured, proof uploads, automated reminder scheduler, live-offer checkout, additional-invoice revision workflow or staff-specific availability calendar is implemented. Accepted quotes are locked: changed services require an agreed external revision until an additional-invoice workflow is implemented. Live poultry orders require farm review before checkout; payment links are issued after quote acceptance. Working days, blocked dates and team capacity are configured globally; finer team/zone calendars need expansion. No business readiness is claimed while policies, contacts, teams and bank details remain unconfigured.

Notifications are logged independently from requests. Without an email provider they show Unavailable and PDF/manual sharing remains usable. Request/quote/invoice/payment/booking events are recorded, but automatic delivery and visit reminders are not scheduled. Admin email action supports a configured Resend provider; development sends stay disabled unless EMAIL_TEST_TO is set. An accepted API response means provider acceptance, not delivery to inbox.

## Automatic request emails
Customer acknowledgement and administrator alerts are connected to request submission. Set ADMIN_NOTIFICATION_EMAIL for alerts. EMAIL_MODE defaults to test and routes every automatic message to EMAIL_TEST_TO. EMAIL_MODE=live uses the customer email and administrator inbox; enable only for public use. Without a valid HTTPS PUBLIC_URL, emails omit tracking links. Notifications log Accepted/Failed/Unavailable; Accepted means provider acceptance, not confirmed inbox delivery. Test with node --test email-test.mjs. Current manual invoice-email action still requires PUBLIC_URL.

