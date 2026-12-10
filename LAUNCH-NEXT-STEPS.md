# Launch next steps

## 1. Confirm the catalog

- Confirm the Chicken and Broiler size list: 2.5 kg, 3.5 kg, 4.5 kg, 5 kg, and 5.5 kg.
- Confirm Noiler sizes/ages: 6 months and 12 months (1 year).
- Confirm Old Layer and Local Turkey sizes; these currently say “Available size — confirm with farm.”
- Confirm Imported Turkey sizes: 10 kg, 11 kg, and 15 kg.
- Send real product photos and the per-bird prices.

## 2. Set service prices and policies

- Farm dressing and cleaning fee.
- Home-processing fee and service areas.
- Delivery fee or zone rules; pickup location and instructions.
- Opening hours, preferred service windows, cancellation/payment terms, and business contact details.

## 3. Connect payments and WhatsApp

- Set `PAYSTACK_SECRET_KEY` in the host environment. The key stays on the server.
- In Paystack, set the webhook URL to `https://<your-host>/api/paystack/webhook`.
- Set `N8N_WEBHOOK_URL` and `N8N_WEBHOOK_SECRET` in the host environment.
- Connect the n8n workflow to your WhatsApp Business provider. The app sends signed order, quote, payment-request, and payment-confirmed events to n8n.
- Email is optional. Orders without an email use the bank-transfer instructions and manual verification path.

## 4. Choose and connect hosting

- The saved Namecheap Stellar hosting subscription is expired. Renew it if using Namecheap; this app needs a persistent Node.js server and SQLite storage.
- Namecheap shared hosting supports Node.js 24 and up to three websites on Stellar. Check the active plan in cPanel before deployment.
- Vercel requires a separate serverless/database migration before this app can run there.
- After hosting is active, map `farms.enocheyitayo.xyz` to the app without replacing the main portfolio's DNS records.

## 5. Test before sharing

- Submit a live bird order and confirm it appears in Admin.
- Issue and accept a quote, then try the Paystack test flow and manual bank-transfer fallback.
- Confirm n8n receives each event and WhatsApp messages use the farm-approved wording.
- Confirm the app stays online after restart and the SQLite database remains present.
