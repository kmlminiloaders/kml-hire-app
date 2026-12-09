# KML owner checklist for when you return home

This list groups the steps that need the KML owner or an authorised account holder. Automated regression tests, private bucket preparation, configuration checks and isolated recovery drills can be done by the developer once access and decisions are available. Complete one item at a time. Use secure settings for credentials and keep them out of chat.

## 1. Restore access needed for the backup setup

- Open the existing GitHub environment **kml-production-backups**. The audit confirmed that it permits only `main`. The GitHub integration cannot read its secret or variable metadata. The Cloudflare **Workers R2 Storage Edit** token you already created is for managing the private bucket. Enter it only in the approved secure provisioning environment if developer access requires it. Keep the existing Worker deployment credentials separate. [Backup environment settings](https://github.com/kmlminiloaders/kml-hire-app/settings/environments) · [Cloudflare dashboard](https://dash.cloudflare.com/)
- Confirm who will hold the offline recovery key. The backup workflow takes only the public `age` recipient. When the separate credentials are ready, the GitHub environment secrets are `CLOUDFLARE_ACCOUNT_ID`, `KML_BACKUP_D1_API_TOKEN`, `KML_BACKUP_R2_ACCESS_KEY_ID` and `KML_BACKUP_R2_SECRET_ACCESS_KEY`. Environment variables are `KML_BACKUP_BUCKET` and `KML_BACKUP_AGE_RECIPIENT`. Keep automated backups inactive until the bucket, permissions and recovery checks are complete. Then approve a first production snapshot and an isolated restore check. [Exact setup and restore steps](BACKUPS.md)

## 2. Confirm individual access and the shared settings source

- Confirm the individual Cloudflare sign-in accounts for you, Megan and Lucas through an approved channel. Choose **Owner**, **Booking**, **Finance**, or **Full staff** for each. The proposed booking role covers quotes, bookings and handovers. Finance covers invoices, receipts, payments and expenses. Full staff combines operational and financial access. Decide the trusted-device session duration before enabling enforcement. [Staff access and rollout](STAFF_ACCESS.md) · [Cloudflare dashboard](https://dash.cloudflare.com/)
- Identify the device whose current Settings are authoritative for the initial shared copy. Review hire and attachment rates, the adjustable $1.50/km return-distance formula, tax and GST settings, and invoice payment details there. When the isolated checks and release approval are complete, publish those saved values once from that device. [Shared settings rollout](SHARED_SETTINGS.md)

## 3. Approve photos, retention and production signing separately

- Decide which staff may handle machine photos and which may handle licence and vehicle photos, the reason for collecting each type, and how long to keep each type and recovery copy. Approve activation only after a private-bucket, access and isolated recovery check. [Photo readiness checklist](PRIVATE_PHOTOS.md)
- Supply the final approved wet- and dry-hire terms and the approved agreement and induction wording or source documents. Once the security and separate signature records are verified, give separate approval for real-customer signing. Keep the current restriction until then.

## 4. Confirm billing procedure and branding

- Set the staff assignments and approve activation of the deployed excess-hour review. Confirm who can authorise billing explicitly and how to bill if the original invoice has already been issued or paid. Operator approval records the review decision only. Billing requires its own explicit approval. [Billing review and corrections](BILLING_REVIEW.md)
- PR #53 deployed the internal correction request workflow with activation off. Approve activation separately. Void, credit, refund and replacement decisions stay with the owner until financial permissions are agreed. Confirm how to handle unpaid versus paid documents, how to record adjustments in the ledger and which documents to email. The original documents, payment history and invoice numbers are retained. [Billing review and corrections](BILLING_REVIEW.md)
- The genuine KML artwork is live. Confirm the home-screen icon on a physical Android or Apple device when convenient. [Android refresh steps and artwork checks](BRANDING.md)
- If you want hosted email delivery confirmed, nominate one KML-controlled test inbox and authorise a single synthetic email check. Email is the preferred customer channel. SMS is outside current priorities.

## 5. Approve production changes as they become ready

- PR #55 deployed the invoice retry and quote email fixes. Review the final readiness candidate covering concurrent quote saves, legacy wet-hire PDFs and a separate manual backup gate. Merge and deploy approvals are separate from enabling staff enforcement, shared settings, backups, photos, signing, excess-hour review or correction requests. A first production backup and automatic scheduling each require approval. Any later cleanup needs an approved candidate list and a verified recovery plan. [Reliability verification](TESTING.md#activation-readiness-rehearsal)

## Isolation checks completed before activation

- Tested Booking and Finance role changes and access removal using the same synthetic session, and a change of sign-in on one browser profile. Production Cloudflare assignments and session duration still need confirmation.
- Tested management screens across phone and tablet widths, a collection draft after app closure and reconnection, and a return draft after session expiry. Physical devices and any unfinished signature remain separate verification items.
- Recovered all 13 application tables and verified the next invoice number, then recovered separate synthetic condition and identification photos. The hosted credential, bucket and recovery checks still apply before activation.
