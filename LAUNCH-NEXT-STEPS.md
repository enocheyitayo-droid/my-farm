# Launch checklist

The project now includes Vercel Functions backed by PostgreSQL. Follow [VERCEL-DEPLOY.md](VERCEL-DEPLOY.md) for database, GitHub import, Vercel settings, and environment variables.

## Before accepting real orders

- Set catalog prices and availability in Admin → Products. Confirm Old Layer and Local Turkey sizes with the farm.
- Configure service fees, delivery zones, pickup instructions, service areas, operating hours, booking terms, and team capacity in Admin.
- Add Paystack keys and the `/api/paystack/webhook` URL if using online checkout. Customers without email can use bank transfer and manual receipt verification.
- Import and configure `n8n/Kings-Delights-Farms-n8n-workflow.json`; WhatsApp customer messages only send when the customer checks the optional consent box.
- Confirm the contact number and WhatsApp Business sender are correct.
- Replace illustrative poultry art with farm photos when available.

The Postgres schema creates a fresh database and does not import old SQLite orders. Migrate any real records before switching a live site.
