# Kings Delights Farms n8n workflow

Import `Kings-Delights-Farms-n8n-workflow.json` into n8n. It starts inactive. It validates a shared secret header, accepts the four signed app event types, sends a farm WhatsApp alert, and sends the customer an update only when `customer.whatsappOptIn` is true.

## Set up the connection

1. In n8n, open **Validate and format event** and replace `REPLACE_WITH_N8N_WEBHOOK_SECRET` with a long random secret.
2. Set the same secret as `N8N_WEBHOOK_SECRET` in the website host. Set `N8N_WEBHOOK_URL` to the workflow's HTTPS Production URL. The site also sends an HMAC-SHA256 signature in `X-KDF-Signature`; the workflow checks the shared secret header before processing.
3. In both WhatsApp HTTP nodes, replace `PHONE_NUMBER_ID` and `WHATSAPP_CLOUD_API_TOKEN` with your Meta WhatsApp Business Cloud values.
4. Create and get approval for the English utility templates. Keep four placeholders in this order:
   - `kdf_farm_alert`: `Kings Delights Farms alert: {{1}} for booking {{2}}. Customer {{3}}. Details: {{4}}`
   - `kdf_customer_update`: `Good day {{1}}. Update for order {{2}}: {{3}}. View details or payment options: {{4}}`
5. Confirm the farm recipient number in **Validate and format event** (`2349033361617`), activate the workflow, then copy its Production URL into the website environment.

The flow's order received message describes a request, not an accepted booking. Prices, stock, delivery, and processing fees still need farm confirmation. The customer opt-in is optional; an unchecked box prevents the workflow from sending customer messages.

## Site environment variables

- `N8N_WEBHOOK_URL`: active Production URL from n8n.
- `N8N_WEBHOOK_SECRET`: same secret entered in the validation node.
- `PUBLIC_URL`: public HTTPS site URL, used to build the customer's secure order link.

## Daily order workflow

1. Neon stores the order first. For live orders, the farm alert includes the reference, items and admin address. Open the dashboard and search for the reference.
2. Use **Continue on WhatsApp** to review the draft and confirm changes. Mark the request Contacted. Automated customer updates require opt-in.
3. Check prices and delivery. For confirmed orders choose **Generate invoice**, then download the PDF or copy the private customer link. Direct generation sends no message. Otherwise issue a quote. Acceptance generates the invoice and triggers the payment request event.
4. **Edit invoice details** updates the same invoice and revision number. Amounts lock after payment submission or checkout creation. Re-download the PDF after changes. Share the private link only with the verified customer.
5. Confirm bank transfers independently. Automated messages link to the private order page with the invoice and available payment options.

The Vercel API uses PostgreSQL. n8n needs no Neon password. Keep execution data private because it may contain personal details and private links. Test with your own number before activation. A webhook acknowledgement only confirms receipt by n8n. Check the HTTP nodes for delivery errors.
