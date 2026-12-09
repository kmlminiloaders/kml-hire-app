# KML Hire Manager

Kendenup Mini Loaders uses this app for customers, wet and dry hire quotes, bookings, inspections, invoices, receipts and financial records.

- Staff sign in to the private management app through Cloudflare Access. Customer quote links open on a separate host. [Staff app](https://app.kmlminiloaders.com.au) · [Staff access](docs/STAFF_ACCESS.md)
- The `kml-hire-api` Cloudflare Worker serves the app and quote pages. The `kml-hire-db` D1 database stores operational records, and Resend delivers customer email. The app also keeps unfinished hire drafts on the device for recovery and sync.
- Development uses an isolated Worker, Playwright, dummy identities and simulated email. The GitHub Pages app remains available for older setups. [Tests](docs/TESTING.md) · [Legacy API reference](README-QUOTES-API.md)
- Production releases require owner approval and run through GitHub Actions from `main`. Enabling staff enforcement, backups, photos, shared settings, signing or a billing review workflow requires separate approval. Keep credentials, identification, photos, signatures and business exports out of Git and chat. [Development instructions](AGENTS.md) · [Deploy workflow](https://github.com/kmlminiloaders/kml-hire-app/actions/workflows/deploy-kml.yml)

Start with the [production readiness audit](docs/PROJECT_STATUS.md), [owner checklist](docs/OWNER_CHECKLIST.md) and [business rules](docs/BUSINESS_RULES.md).
