# KML owner checklist for when you return home

This list groups the steps that need the KML owner or an authorised account holder. Automated regression tests, private bucket preparation, configuration checks and isolated recovery drills can be done by the developer once access and decisions are available. Complete one item at a time. Use secure settings for credentials and keep them out of chat.

## 1. Restore access needed for the backup setup

- Open the existing GitHub environment **kml-production-backups**. Its deployment branch restriction is in place. The Cloudflare **Workers R2 Storage Edit** token you already created is for managing the private bucket. Enter it only in the approved secure provisioning environment if developer access requires it. Keep the existing Worker deployment credentials separate. [Backup environment settings](https://github.com/kmlminiloaders/kml-hire-app/settings/environments) · [Cloudflare dashboard](https://dash.cloudflare.com/)
- Confirm who will hold the offline recovery key. The backup workflow takes only the public `age` recipient. When the separate credentials are ready, the GitHub environment secrets are `CLOUDFLARE_ACCOUNT_ID`, `KML_BACKUP_D1_API_TOKEN`, `KML_BACKUP_R2_ACCESS_KEY_ID` and `KML_BACKUP_R2_SECRET_ACCESS_KEY`. Environment variables are `KML_BACKUP_BUCKET` and `KML_BACKUP_AGE_RECIPIENT`. Keep automated backups inactive until the bucket, permissions and recovery checks are complete. Then approve a first production snapshot and an isolated restore check. [Exact setup and restore steps](BACKUPS.md)

## 2. Confirm individual access and the shared settings source

- Confirm the individual Cloudflare sign-in accounts for you, Megan and Lucas through an approved channel. Choose **Owner**, **Booking**, **Finance**, or **Full staff** for each. The proposed booking role covers quotes, bookings and handovers. Finance covers invoices, receipts, payments and expenses. Full staff combines operational and financial access. Decide the trusted-device session duration before enabling enforcement. [Staff access and rollout](STAFF_ACCESS.md) · [Cloudflare dashboard](https://dash.cloudflare.com/)
- Identify the device whose current Settings are authoritative for the initial shared copy. Review hire and attachment rates, the adjustable $1.50/km return-distance formula, tax and GST settings, and invoice payment details there. When the isolated checks and release approval are complete, publish those saved values once from that device. [Shared settings rollout](SHARED_SETTINGS.md)

## 3. Approve photos, retention and production signing separately

- Decide which staff may handle machine photos and which may handle licence and vehicle photos, the reason for collecting each type, and how long to keep each type and recovery copy. Approve activation only after a private-bucket, access and isolated recovery check. [Photo readiness checklist](PRIVATE_PHOTOS.md)
- Supply the final approved wet- and dry-hire terms and the approved agreement and induction wording or source documents. Once the security and separate signature records are verified, give separate approval for real-customer signing. Keep the current restriction until then.

## 4. Confirm billing procedure and branding

- Confirm which assigned staff can approve or waive proposed excess hours and who may bill them. The review candidate records the decision against the original meter readings and rate. Approve activation separately and decide the billing treatment when the original invoice has already been issued or paid. [Billing review and corrections](BILLING_REVIEW.md)
- Confirm who may issue corrections, when invoice reissue versus credit is appropriate, and how to record any refund or receipt correction. Existing issued numbers and original records must remain available. Review the handling and labels with the bookkeeper if needed before production use.
- Provide the brighter **WET OR DRY HIRE** artwork as the original image file. The developer will use that artwork and visually verify every customer-facing document with dummy information before requesting release approval. [Branding visual checks](DOCUMENT_VISUAL_CHECKS.md)
- If you want hosted email delivery confirmed, nominate one KML-controlled test inbox and authorise a single synthetic email check. Email is the preferred customer channel. SMS is outside current priorities.

## 5. Approve production changes as they become ready

- Review the tested release against these decisions. Merge and deploy approvals are separate from turning staff enforcement, backups, photos or signing on. Any later cleanup needs an approved candidate list and a verified recovery plan.
