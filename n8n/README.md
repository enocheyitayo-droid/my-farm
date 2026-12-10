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

This project copy still uses SQLite and a long-running Node server. The Vercel/Postgres migration described in the deployment summary is not present here yet.
