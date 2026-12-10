# Deploy Kings Delights Farms on Vercel

This project serves the storefront from `public/`, handles `/api/*` with one Vercel Function, and stores application records in PostgreSQL. `server.mjs` and `migration.sql` are the old SQLite implementation and are not used by Vercel.

## 1. Put the project on GitHub

Extract the ZIP, create or open your `my-farm` repository, copy the project contents into the repository root, commit, and push to the `main` branch. Ensure `package.json`, `vercel.json`, `schema.sql`, `lib/`, `api/`, and `public/` are at the repository root.

## 2. Create and initialize PostgreSQL

Create a PostgreSQL database with a provider such as Neon. Copy its pooled or serverless connection string. In the provider's SQL editor, paste and run the complete `schema.sql` file once. This initializes a new empty database. It does not import historical data from the old SQLite database.

## 3. Import into Vercel

In Vercel, import the GitHub repository. Use the repository root, framework preset **Other**, no build command, and output directory **public**. Vercel installs the dependencies from `package.json` and creates the Function from `api/[...path].mjs`.

## 4. Add environment variables

In Vercel → Project → Settings → Environment Variables, set these for Production (and Preview if needed):

| Variable | Required value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Random secret, at least 32 characters |
| `ADMIN_PASSWORD` | Unique admin password, at least 8 characters |
| `PUBLIC_URL` | Your deployed HTTPS URL, e.g. `https://my-farm.vercel.app` |

Generate a JWT secret locally with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Never commit `.env` or paste secrets into chat.

Optional integrations:

| Variable | Used for |
| --- | --- |
| `PAYSTACK_SECRET_KEY` | Initialize checkout and verify Paystack webhooks |
| `RESEND_API_KEY`, `EMAIL_FROM` | Email notifications |
| `EMAIL_MODE` | Keep `test` until customer email is ready; use `live` when ready |
| `EMAIL_TEST_TO` | Test inbox when `EMAIL_MODE=test` |
| `ADMIN_NOTIFICATION_EMAIL` | Farm email alert recipient |
| `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET` | Signed order and payment events to n8n |

Save the variables and redeploy. The admin page is `/farms/admin`; log in with `ADMIN_PASSWORD` and configure real prices, bank instructions, delivery areas, working hours, and team capacity before accepting orders.

## 5. Connect Paystack and n8n when ready

Set the Paystack webhook URL to `https://YOUR-DOMAIN/api/paystack/webhook`. For n8n, import `n8n/Kings-Delights-Farms-n8n-workflow.json`, replace the webhook secret and WhatsApp Cloud placeholders, activate the workflow, and set the n8n Production URL in Vercel. Customer WhatsApp sends are gated on the optional order-form opt-in.

## Existing SQLite data

The prior server stored data in `data/farms.sqlite`. No SQLite database was included in the project ZIP, and `schema.sql` only initializes a fresh PostgreSQL database. If the old site has real customer bookings that must be retained, export and migrate them before switching the live domain.

