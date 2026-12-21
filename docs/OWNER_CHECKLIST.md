# KML owner checklist for when you return home

## Two-phone Dry Hire verification — paused until owner and Lucas are together at home

**Resume at Step 3, full refund.** Both phones should open https://app.kmlminiloaders.com.au/collection-test/full/ with individual sign-ins. Confirm TEST ONLY, full refund, synthetic hirer and simulated $500 before entering anything. This has not yet been confirmed. Do not repeat access setup, the $0 exercise or payment checks. After the full case use https://app.kmlminiloaders.com.au/collection-test/partial/. Preserve any existing progress. Never use a live booking or genuine signature.

- [x] Owner confirmed owner-only rehearsal and normal app access. An unassigned sign-in received the app denial. Staff member confirmed individual sign-in and restricted navigation.
- [x] The staff phone saved the synthetic signature, closed, reopened, restored all three acknowledgements and recorded collection. The owner phone opened the watermarked signed PDF. Preserve this original $0 booking.
- [x] PR #70 verified earlier binding metadata before staff enforcement changed. Its pinned workflow expects the old deployment and enforcement off. Do not revert current settings to rerun it.
- [x] [PR 71 deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50775372642) and [main checks](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50775359307) passed. Unassigned account denied after release. [PR 72 read-only comparison](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50786113537) passed after release 73.
- [ ] Complete both [return cases](TESTING.md#consolidated-dry-hire-testing-register). Staff records each return once after review. Owner refreshes only after confirmation. Compare both downloaded reports and the original signed PDF.
- [x] Live staff screen showed booking · Can record payment · Customer signing enabled. No transaction attempted. Owner-only rehearsal denial tested in automation. No change to finance restrictions.
- [ ] Stop on a missing watermark, mismatch or draft conflict. Preserve evidence and report the screen and scenario without customer details.

## [Hire usability PR 73](https://github.com/kmlminiloaders/kml-hire-app/pull/73) — deployed

- [x] Implemented Dry Hire invoice return reminders and itemised acceptance confirmations. Mandatory acceptance, operator declaration, unchanged terms and full induction remain in force.
- [x] Implemented small-screen Quotes and Jobs layouts, large experience answers, live field highlighting, button-driven stage scrolling and WA calendar display. Date inputs, signed evidence and stored timestamps keep their formats.
- [x] [First complete regression run](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50781804893) passed.
- [x] Owner approved PR 73. [Deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50785083522) and [post-merge tests](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50785067468) passed. Staff enforcement confirmed by metadata.
- [ ] When convenient, check the mobile layouts, both email formats and stage transitions using synthetic fixtures only. No live email test authorised here.
- [ ] Keep accepted quotes locked and Web Push inactive pending separate review. Preserve protected access, signed documents, payment limits, photos and backup settings.
- [x] [Separate PR 74](https://github.com/kmlminiloaders/kml-hire-app/pull/74) has five passing prototype tests for schedule amendments and private acceptance alerts. No live integration. See the [prototype review notes](https://github.com/kmlminiloaders/kml-hire-app/blob/prototype/accepted-changes-alerts/prototypes/README.md).
- [x] Synthetic checks passed locally with `node --test tests/hire-display.test.mjs tests/billing-reliability.test.mjs` and `python3 -B -m unittest discover -s tests -p test_hire_flows.py -k quote_first_revision -k cashier_quote_to_return`.
- [ ] After separate integration approval, verify renewed acceptance and duplicate-job prevention on synthetic records. Review notification opt-in, revocation and lock-screen privacy before any physical notification test.

## Earlier release notes and deferred tasks

Use the current status above for completed work. Earlier steps below are retained for reference. Backup activation, photo collection and shorter induction remain on hold. Each production activation requires separate approval. Keep private keys, customer information and exports out of Git and chat.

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

## Dry Hire bond review

- Set the default required refundable bond in Settings. The starting value is $500, matching the previous handover default.
- For an individual Dry Hire job or quote, enter the agreed amount in the bond field. Enter zero if no bond is required. The bond appears separately on Dry Hire quotes and does not change the hire total.
- Review quote acceptance and handover using synthetic data. Confirm that changing the setting affects future entries and that the existing handover fields still track collection and refunds.

### PR #59 verification

- The private staff app stores the required bond separately in cents. A quote snapshots
  it on the first Dry Hire line, outside the line amount. The accepted job carries that
  value. Existing handovers retain their saved required, held, refunded and retained
  amounts. No migration, backfill or new access permissions are required.
- Settings apply locally unless the existing shared-settings feature has separately
  been authorised. Use the handover to record actual collection and refunds.
- Synthetic checks passed with `npm run test:worker` and
  `KML_CHROMIUM_PATH=/usr/bin/chromium python3 -B -m unittest discover -s tests -p '*.py' -k required_bond -v`.
  The isolated flow covered $500 initial settings, a saved job default of $650.50,
  individual overrides and zero. Accepted quotes retained $610, $275.25 or $0
  after a change to $750. The $300 hire balance and zero income remained unchanged.
- Review the latest PR checks before release. Real-device confirmation, owner approval,
  merge and deployment are pending. Do not combine with PR #58.

## Dry Hire operations review • separate from quote-first

- [x] Traced the signing gate on deployed 77a93dc. The pilot blocks ordinary customers across roles. An electronic return needs the stored collection. Verified the existing 47 Worker and 26 browser tests locally.
- [x] Prepared a restricted payment route for review. With role enforcement on, an assigned Booking user also listed in the private KML_DRY_PAYMENT_STAFF JSON email array may confirm a full Dry Hire payment. Missing or invalid grants deny access. An existing matching invoice gets one receipt. Without an invoice the ledger records payment only. No refund transfer or email is initiated.
- [ ] Before any change verify actual sign-in identities and role mapping including the owner. Without role enforcement admitted staff receive owner access. Check the effective role and signing indicator in Dry hire handover after an approved deployment. Confirm who may record payments, hold bonds, approve deductions and make refunds.
- [ ] Confirm the final agreement including the hire schedule, machine and attachment induction, competent instructor and electronic consent requirements with the owner and insurer. The existing single signature covers two acknowledgements in a draft pilot. Reconcile the approved wording and signature requirements in code and reports, verify with dummy data, then seek explicit release and activation approval. Do not enable the draft pilot for real customers.
- [ ] No production access, grants, activation or deployment from this branch. Leave backup jobs, photos and quote-first unchanged.
## Weekend handover and quote changes for review

- [x] PR #59 merged at 77a93dc. [Worker deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/49917350482) and [77 checks](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/49917327205) passed. Public health and private sign-in redirect checked. The signed-in UI was rehearsed with synthetic records only.
- [ ] Confirm Lucas can use his own approved account. If Booking permissions apply, arrange payment recording by Finance or an authorised full-access user. Confirm hire paid and synced and record only funds actually held for the separate bond.
- [ ] Real customer signing remains restricted. Use an approved agreement, induction and paper return process or defer release. Never use the internal test identity for a customer. Confirm authority, operator competency, machine and attachment demonstrations, condition, fuel, hours, due time, acceptance and signatures before release. Keep approved documents securely. On return reconcile condition, hours, deductions, actual refunds and any outstanding bond. An in-app return requires a signed collection.
- [ ] Review quote-first mode in isolation with KML_QUOTE_FIRST=true. Enabled in wrangler.toml for the approved release. Resolve offline changes before switching. New jobs need an accepted quote. Staff must send the draft or share its secure link. Acceptance does not certify payment, competency or authority to release machinery.
- [ ] Resend unchanged sent quotes using the same link. Revising drafts or sent quotes immediately retires the old link, keeps the original and creates a separately numbered draft. Send that draft for fresh acceptance. Review scope, date, prices, bond and email. Changing hire type, duration or equipment requires a new quote. Accepted quotes stay locked pending an agreed amendment procedure for linked jobs and invoices.
- [ ] Operator experience is a self-declaration. Keep full induction for everyone. Before shortening anything obtain written insurer requirements, define competency evidence, ensure essential checks and signatures remain mandatory, and approve the exact versioned checklist. Unknown, changed or inexperienced operators need full induction.
- [ ] Test acceptance sound on the actual device. Enable per open tab. Background suspension, silent mode and browser permissions can suppress audio. For closed-app delivery, review opt-in Web Push with authenticated staff registration, private VAPID key storage, revocation on role loss, generic notification text, deduplication and installed iPhone app testing. No push subscriptions or keys created.

## Quote-first release review after PR #61

- [x] Integrated the [deployed operations changes](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50026673069) from main f2cb2ca. The [post-merge checks](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50026646921) passed. The combined checkout passed 50 Worker, 29 browser and 4 isolated recovery tests before the extra signing-lock test.
- [x] Tested quote-first with signing disabled and a synthetic Booking user with Dry Hire payment permission. One accepted quote still produces one job after reload and refresh. The hire payment leaves the bond received at zero. Collection signing stays disabled.
- [ ] After owner release approval, merge and deploy the reviewed build. Verify health and the private access redirect. Confirm staff have synced pending bookings before switching to quote-first. Verify KML_QUOTE_FIRST=true on the private Worker for the new creation route. Keep existing grants, signing, photo and backup settings unchanged. Refresh staff devices. Check the New quote entry and the signing lock without opening customer records.
- [ ] To revert creation mode, set KML_QUOTE_FIRST=false in wrangler.toml, redeploy and refresh devices. Retain the version-aware build and all quote history. Do not roll back to a build unaware of replaced links. No database migration is required for this change.

- [ ] Quote-first release check: run the packaged Worker mobile tests in Validate KML quote app. Confirm one + New Quote above the tabs on the private app. Keep legacy Pages device data intact.

## Owner decision for 19 December

- Owner authorises signing with unchanged integrated wording. Insurer comparison and coverage for electronic signing and trainer conditions remain unresolved. No insurer verification claimed. Retain all 34 practical and original checks and attachment demonstrations.
- Verify individual staff role and competence before release. Keep financial, photo and backup restrictions. Disable KML_SIGNED_PILOT and redeploy to stop new customer signatures without changing saved documents.

## Collection evidence correction · approval pending

- Check View saved signed collection from a separate authorised device first. A server timestamp and original evidence distinguish a completed collection from a draft. A connection error is inconclusive. Do not alter the incident booking or backdate any subsequent acknowledgement.
- Existing releases omitted signatory, signature and acceptances from progress. This update cannot recover omitted data. Keep old forms open if evidence is still visible. Coordinate rollout outside active signing. Older pages cannot submit without the new confirmation.
- New signing progress is AES-GCM encrypted on the same device and browser profile. Each Access subject requires a private server key stored in the additive signing_device_keys table. Keep the keys intact. No pending signature is put into general cloud drafts. Internet is needed to unlock a booking. Wait for device confirmation before closing, and cloud confirmation before treating the collection as recorded.
- Test the packaged app with dummy data. Check an offline save, expired session, closed page, restored signature, altered details, damaged encrypted data, final cloud confirmation and bond reconciliation. No deployment or production edits until approved.

## Owner signature rehearsal

- Verify the owner's exact Access identity has the explicit owner assignment in the private KML_STAFF_ROLES map. The default owner display alone is insufficient. Do not change general role enforcement for a rehearsal.
- Dashboard → Signature rehearsal · TEST ONLY. Use only a zigzag. Wait for secure device confirmation and reopen on the same device, browser profile and owner account. This screen shares the pad, encryption and restore code. It has a separate key and storage slot and cannot finalise a collection or issue a PDF.
- For a genuine collection wait for server confirmation and retrieve the signed PDF. A rehearsal or pending draft is never evidence of a customer signature.

### Genuine collection verification — pending owner review

- Use a simulated booking in an isolated test environment. Complete the full induction and sign with test ink. Save progress and wait for explicit signature confirmation. Changing stage, checklist sync and the rehearsal do not confirm a signed collection.
- Close and reopen with the same login, browser profile and phone. Verify the original ink, signer and all acknowledgements. If saving fails, keep the form open. If drafts conflict, preserve both and review before choosing a copy. Never clear storage to resolve a conflict.
- Record collection once. If confirmation is uncertain, retrieve the saved record before retrying. Confirm the signed PDF opens from another authorised device and matches the booking, signer, signature and terms. Keep any previously missing evidence unverified.
