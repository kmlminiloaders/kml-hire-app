# KML owner checklist for when you return home

PR #56 is live. Work through this order, starting with backups. Each production activation requires separate approval. Use the secure settings pages for credentials and keep private keys, customer information and exports out of Git and chat. [Current production status](PROJECT_STATUS.md)

## 1. Set up production backups and verify recovery

1. Choose the person who will hold the private `age` recovery key. Generate and securely store the key and its recovery copy. Give GitHub only the public recipient. Use the existing Cloudflare **Workers R2 Storage Edit** token only in the approved provisioning environment if needed to create the dedicated private bucket. Confirm its public development URL and custom domains are disabled. [Cloudflare dashboard](https://dash.cloudflare.com/) · [Backup runbook](BACKUPS.md)
2. Open **kml-production-backups** in GitHub. The environment is restricted to `main`. Set environment secrets `CLOUDFLARE_ACCOUNT_ID`, `KML_BACKUP_D1_API_TOKEN`, `KML_BACKUP_R2_ACCESS_KEY_ID` and `KML_BACKUP_R2_SECRET_ACCESS_KEY`. Set environment variables `KML_BACKUP_BUCKET` and `KML_BACKUP_AGE_RECIPIENT`. Use a D1 export token scoped to the KML account and R2 credentials scoped to the backup bucket. The GitHub integration can verify the branch policy. It requires an authorised account holder to check credential configuration. [Backup environment settings](https://github.com/kmlminiloaders/kml-hire-app/settings/environments)
3. After validating permissions and confirming the D1 Time Travel window, approve one manual production snapshot in a quiet period. The developer can run it with the manual gate. Keep the automatic schedule off. Retrieve and verify the encrypted snapshot, then restore it into a new isolated local database. Compare integrity, key records, all application tables and the next invoice number. Clear the manual gate after the approved run. [Backup workflow](https://github.com/kmlminiloaders/kml-hire-app/actions/workflows/backup-kml.yml) · [Recovery procedure](BACKUPS.md#local-recovery-drill)
4. Once recovery passes, agree the retention period and approve the automatic schedule separately. Verify the first scheduled run and record the snapshot timestamp and checksum. Any production restore requires separate approval. [Backup runbook](BACKUPS.md)

## 2. Confirm individual access and shared settings

1. Confirm the individual Cloudflare sign-ins for you, Megan and Lucas through an approved channel. Assign **Owner**, **Booking**, **Finance** or **Full staff**. Agree the trusted-device session duration and who handles revocation. The developer can validate the approved roles with dummy data before you approve enforcement. [Staff access and rollout](STAFF_ACCESS.md) · [Cloudflare dashboard](https://dash.cloudflare.com/)
2. Identify the device whose Settings are authoritative. Verify saved hire and attachment rates, the adjustable $1.50/km return-distance calculation, GST status, tax settings and invoice payment details. Approve shared settings separately and publish once from that device after verification. [Shared settings rollout](SHARED_SETTINGS.md)

## 3. Verify hosted email and physical devices

- One KML-controlled inbox is already authorised for a single controlled live email using dummy customer details. The send remains pending because this workspace has no Resend credential or connected Resend session. Provide secure sending access when available. Send directly from an authorised test environment, then confirm provider delivery and inbox receipt. Use synthetic content and keep the production ledger untouched. [Testing runbook](TESTING.md#activation-readiness-rehearsal)
- Check the installed app, date input and draft recovery in an isolated session on Android and an Apple device or tablet as available. The browser suite already covers layouts and recovery with dummy data. [Physical-device check](TESTING.md#activation-readiness-rehearsal) · [Home-screen artwork](BRANDING.md)

## 4. Approve photo policy and final signing documents

- Approve which staff may handle machine photos and which may handle licence and vehicle photos. Confirm collection purpose, retention for each category and its recovery copies, and who can authorise deletion or a hold. Provision separate private buckets. Verify hosted access and isolated recovery before approving each photo category. [Photo readiness checklist](PRIVATE_PHOTOS.md)
- Supply the final approved wet- and dry-hire terms, hire agreement and induction wording. Confirm the distinct evidence and signature records after testing. Approve real-customer signing separately after agreement and security validation. [Release readiness audit](PROJECT_STATUS.md)

## 5. Confirm financial permissions and remaining approvals

- Authorise the roles for excess-hour review and agree who can explicitly approve billing. Decide how to handle a charge when the original invoice has already been issued or paid. Operator approval records the review decision. Billing requires its own approval. [Billing review](BILLING_REVIEW.md)
- Decide who can approve and carry out voids, credits, refunds and replacements. Agree how to handle unpaid versus paid documents, how to record adjustments and which documents to email. Approve the internal correction intake separately. Preserve the original invoices, receipts, payment history and numbers. [Billing corrections](BILLING_REVIEW.md#corrections-and-voids)
- Review any later cleanup using a verified recovery plan and an exact approved candidate list. Approve future code releases and each production activation separately. [Development instructions](../AGENTS.md)

The isolated rehearsal already covered role changes and revocation, phone and tablet layouts, draft recovery, wet and dry workflows, 13-table D1 recovery, invoice numbering and all four photo categories. [Verification record](TESTING.md#activation-readiness-rehearsal)

## Review branch • pending owner decision and release

- [ ] Review the [metadata-only credential check](review/credential-check.yml) and
  [protection and rotation procedure](review/SECURITY.md). This template is outside
  the workflows directory and cannot run from this location. No production check was run.
- [ ] At home only, generate and protect the recovery key on the custodian's device.
  With age 1.4 use `age-keygen -pq=false -o recovery.agekey` in a new private folder
  on an encrypted, non-synced drive. Back up the file on a separate encrypted device.
  Run `age-keygen -y recovery.agekey` to obtain the public recipient. Rehearse encryption
  of synthetic data and decryption with the recovery copy before configuring the recipient.
  Keep the export and schedule gates closed through this rehearsal.
- [ ] Review the Dry Hire form on the private staff app. The proposed payment entry is a
  single amount already received before invoicing. Example: $300 less $100 leaves $200 due.
  A separate $500 refundable bond requirement changes neither hire revenue nor total due.
  Record actual security received, refunded and retained at handover. Existing drafts take
  priority. Confirm this interpretation, who may collect payments, and whether dated
  part-payment receipts or multiple instalments are needed before release. The current
  proposal preserves the single final receipt and existing job-based reporting periods.
  A deposit locks the original payment and price. Corrections require separate review.
  It cannot be added retroactively to an issued invoice. Reconcile existing bookings
  privately. Do not re-enter or duplicate an earlier payment.
- [ ] Try **Quotes → Enable quote sound**. It plays a test tone on the current tab until reload.
  Existing accepted quotes stay quiet. Background tabs can be throttled. Test one tab first.
  Legacy Pages and customer links have no new controls.
- [ ] Approve closed-app alerts separately. Use a dummy staging owner and a test device first.
  Verify registration, a single acceptance with the tab closed, sound, notification privacy,
  role removal and device replacement. The OS controls sound. On iOS use a supported
  Home Screen installation. Mail remains independent. Review push and browser permissions
  before authorising any production enrolment.

### Closed-app pilot configuration for the operator

Default off. No push bindings, keys, provider messages or devices provisioned.
After separate approval, use an isolated KV binding KML_PUSH_STORE and a dedicated
P-256 VAPID pair unrelated to recovery. Set the private JWK as a Worker secret
KML_VAPID_JWK, the uncompressed base64url public point as KML_VAPID_PUBLIC,
and a mailto contact as KML_PUSH_CONTACT. Configure KML_PUSH_OWNER_EMAIL (lowercase)
and KML_PUSH_OWNER_SUB privately to match the designated verified Access identity.
Require its existing explicit owner assignment in KML_STAFF_ROLES. Never widen permissions
to enable notifications. Set KML_QUOTE_PUSH to true only after pilot approval.
The registration button replaces the single subscription for 90 days. The app supports
FCM, Mozilla and Apple push origins. Restrict KV access as the endpoint is sensitive.
No customer fields leave the app in the ping. Delivery is best effort. Alerts can duplicate
the in-tab tone if both are enabled. Re-register after expiry or a device change.
On revocation disable the gate and delete the quote-device entry, then remove browser
permission. Allow for KV propagation and already queued notifications (10 minute TTL).
A disabled push pilot leaves quote acceptance and email intact.

### Verification scope

Changes implemented on a review branch only. Test commands use local synthetic fixtures.
Run `npm run test:worker`, `KML_CHROMIUM_PATH=/usr/bin/chromium npm run test:browser`
and `python3 -B -m unittest discover -s tests/backup -p test_preflight.py`.
No live credential, actual device delivery, production release or recovery is attested by these tests.

### Dry Hire review in PR #58

The original job form (96a693c, 22 November 2026) stored a paid flag. The handover
register (9ed1fec, 27 November) added bond controls. The private interface (4cd4533)
also lacked a job deposit input. Inspection of the 145 commits through a64dd37 and
other available branch history found deposit references in notes and customer text.
No removal commit for a dedicated numeric input was found. The field first appears
in this draft. The deployed form will remain unchanged until release approval.

Review **+ New Job → Dry Hire → Deposit received towards hire ($)**. Leave blank
for no payment. Enter only money already received. The balance excludes the refundable
bond. Use the existing handover for actual bond collection and settlement.
A fully prepaid hire has zero due and can use the invoice register to create a receipt.
The receipt stores the deposit and balance paid in cents. Earlier receipts retain their
original format. No migration or backfill is required.

Verified with synthetic data using the isolated Worker, with email intercepted.
- `KML_CHROMIUM_PATH=/usr/bin/chromium python3 -B -m unittest discover -s tests -p '*.py' -k deposit -v`
  passed five cases. Emulated Chromium widths of 390, 820 and 1440 checked visibility,
  save, reload, invoice and final receipt. The tablet case used a full advance.
- `node --test tests/billing-reliability.test.mjs` passed five cases including PDF amounts,
  preserving earlier jobs, invoice and receipt payloads and document sequences.
- Physical-device testing and release remain pending. Keep production data unchanged.
