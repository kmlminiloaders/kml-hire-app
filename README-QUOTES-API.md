# KML Hire Manager — Quotes API

The production management app uses Cloudflare Access at [app.kmlminiloaders.com.au](https://app.kmlminiloaders.com.au). Its Cloudflare Worker serves the private app and customer quote links, and D1 stores the business ledger, customer profiles and issued documents. Release using the approved GitHub Actions workflow from `main`. See the [release readiness audit](docs/PROJECT_STATUS.md) and [test runbook](docs/TESTING.md).

The GitHub Pages frontend is a legacy compatibility app. The manual setup below documents the older quote API and is for an isolated instance or recovery reference.

## What the quote backend does

- Stores quotes in Cloudflare D1.
- Creates unguessable customer quote links.
- Sends quotes by email through Resend and provides a customer link for manual sharing.
- Records the customer's name and acceptance timestamp.
- Emails the business when a quote is accepted.
- Exposes an authenticated API for the KML app to refresh statuses and convert accepted quotes into jobs.

The app keeps its existing local records in the browser. Quote records are also saved locally so the app can associate the secure service status with the matching job. Back up app data regularly.

## Deploy the Worker

You need a Cloudflare account with Workers and D1 enabled.

1. Install Node.js and Wrangler on a computer:
   `npm install` then `npx wrangler login`.
2. Create the database:
   `npx wrangler d1 create kml-hire-db`
3. Copy the database ID returned by Cloudflare into `wrangler.toml`, replacing `REPLACE_WITH_D1_DATABASE_ID`.
4. Create the table:
   `npx wrangler d1 execute kml-hire-db --remote --file=./schema.sql`
5. Set the private admin key (make a long random value and keep it private):
   `npx wrangler secret put KML_ADMIN_KEY`
6. Configure email:
   - Verify a sending domain/address with Resend.
   - `npx wrangler secret put RESEND_API_KEY`
   - `npx wrangler secret put OWNER_EMAIL` (the email address that receives quote acceptance notifications).
   - Set `EMAIL_FROM` as a Worker secret to a sender verified in Resend, e.g. `KML Mini Loaders <quotes@your-verified-domain>`.
7. Check `APP_ORIGIN` in `wrangler.toml` matches the origin of the live GitHub Pages app. It must be the origin only, with no page path.
8. Deploy:
   `npx wrangler deploy`

Cloudflare will show a Worker URL such as `https://kml-hire-api.<your-account>.workers.dev`.

## Connect the app

Open KML Hire Manager → Settings → Quote delivery connection.

- Quote API URL: paste the Worker URL.
- KML API key: enter the exact value used for `KML_ADMIN_KEY`.
- Save, then press **Test connection**.

To email a quote, fill in the customer email, save the quote, then press **Send quote**. To deliver the quote yourself, copy its acceptance link and share it privately.

## Important before going live

- Resend requires verified sending details and may have separate usage charges.
- Run the [isolated test suite](docs/TESTING.md) before changing quote delivery.
- Check the accepted quote page and the owner acceptance notification.
- Review and add KML's actual Terms of Hire before sending quotes to customers. The terms field is editable per quote.
- The API key is stored in the browser's local app settings. Keep the app and device private; do not share the key.
- Customer acceptance is recorded by the Worker. The app refreshes quote status while the Quotes screen is open and adds accepted quotes to Jobs. Keep the Quotes screen open or press Refresh to sync promptly.
- This is an operational record, not legal advice or an accounting system. Confirm your quote terms, deposit rules, GST treatment and recordkeeping with your adviser.
