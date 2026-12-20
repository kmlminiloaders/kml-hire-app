# KML testing

## Physical testing register

### Cloudflare two-phone test · deployed, physical verification pending

[PR #69](https://github.com/kmlminiloaders/kml-hire-app/pull/69) passed [CI](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50603728455). [Release c9ebcf3](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50605035443) reported Worker 137b8d3f-f02a-4d75-b334-7dd6c58c63ca, CollectionLab binding and zero production rows read or written by schema setup. API healthy, Access redirects intact, direct Worker test route denied. No live staff map audit or authenticated device pass claimed.

Two simulated identities verified save, close, restore, record and PDF retrieval. Additional packaged checks denied 12 out-of-scope writes and confirmed distinct browser keys, unchanged synthetic business ledger and empty outbox. Shared host and Worker, separate test SQLite storage. This replaces the owner-only test site for physical verification. Follow the [owner checklist](OWNER_CHECKLIST.md#collection-verification).

### Genuine collection · physical verification pending

- Earlier staff phone attempt failed. The checklist remained after reopening but signature recovery and final recording were unconfirmed. A different device showed a conflict. Preserve existing evidence and leave missing signatures unverified.
- [PR #67](https://github.com/kmlminiloaders/kml-hire-app/pull/67) merged at f1992d5. [Automated verification](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50593772780) passed. Synthetic tests covered failed storage, offline save and reopen, delayed key with competing revision, expiry, tamper rejection, false confirmation, authenticated readback and PDF download on a second authorised browser.
- [PR #68](https://github.com/kmlminiloaders/kml-hire-app/pull/68) preserved dashboard variables via keep_vars. [Main checks](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50601412214) and [deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50601418690) passed at 4a787bf. Worker c7a230ef-8bc4-4a76-85b8-ecf1d2c8ff90. Schema setup read and wrote zero rows. Health passed. Private app, ledger and signing key redirected unauthenticated requests. Individual assignments and dashboard values have not been audited.
- Isolated owner-private Site build ac091cb uses its own D1, synthetic Booking role, $0 fixture and TEST ONLY report. Local packaged Worker checks passed for signed readback and PDF generation. Ledger writes, document issuance, email and a different booking returned 403. No hosted browser or physical-device pass claimed.
- Pending physical verification of Lucas’s access, signature recovery, recorded collection and signed PDF. Follow the [owner checklist](OWNER_CHECKLIST.md#collection-verification). No customer identifiers or images in this register.

### 20 December 2026 AWST · Owner rehearsal · PASS

The owner confirmed access to the owner-only rehearsal on a Samsung phone in Samsung Internet. After saving encrypted progress, fully closing Samsung Internet and reopening the rehearsal on the same phone, the owner saw the original test signature and all three acknowledgements restored.

This result covers same-browser recovery only. The genuine collection and signed PDF checks remain open in the [owner checklist](OWNER_CHECKLIST.md#collection-verification). Keep unrelated development paused until both pass. Record only the outcome here, without customer information or signature images.

[PR #65 deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50484475722) · [Automated checks](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/50484465110)

## Automated testing

GitHub Actions runs the Worker and Playwright suites on pull requests targeting `main` and on pushes to `main`. The test workflow needs repository read access and has no deployment step.

## Run locally

Use Node.js 22 or later and Python 3.12. From the repository root:

```sh
npm install --omit=dev --ignore-scripts
python3 -m pip install -r tests/requirements.txt
python3 -m playwright install chromium
npm test
```

On Linux, use `python3 -m playwright install --with-deps chromium` if Chromium system libraries are missing. To use a compatible preinstalled Chromium, set `KML_CHROMIUM_PATH` to its executable path. Use `npm run test:browser` or `npm run test:worker` to run one suite.

## Isolation and coverage

The browser request handler intercepts every request. The private app and customer quote site run through the real Worker code in a local Node process. Each workflow test starts with an empty in-memory SQLite database. Test signing keys and empty dummy ledgers are generated locally. The Worker rejects other outbound requests and accepts only synthetic email recipients in the mock outbox. The browser also blocks DNS resolution as a second layer against external navigation. The tests require no Cloudflare, Resend, or Twilio credentials.

The workflow tests exercise sign-in state, session expiry, job and expense synchronisation, dashboard totals, quote email and acceptance, dry-hire duration and attachments, collection signatures, return-draft recovery, invoice and receipt PDFs, and the dashboard cleanup preview, archive and restore. The existing browser regressions also exercise the legacy Pages app and the deletion safeguards.

Cleanup tests verify that the preview leaves records intact, archiving preserves linked documents, changed snapshots block an archive, and restoration keeps records created afterward. To recover an active cleanup, use **Restore archived records** in the private app before rolling back to an older Worker that lacks archive support.

Wet-hire document tests use legacy synthetic quotes and invoices with hours, hourly rates and margins. They check the customer quote page, print layout, email bodies, and text inside generated PDF attachments. They also check that the agreed totals, delivery amount and underlying legacy records are retained.

The browser runs in Chromium with emulated desktop, phone, and tablet sizes. Cloudflare Access token verification runs with synthetic signed tokens. Resend delivery, live D1 behaviour, and physical device behaviour require their own verification.

## Handover sync and D1 recovery

The multi-device cases use separate Playwright contexts. They cover an offline edit surviving refresh, an intentional choice between conflicting copies, restoring a return on a different device, and a draft that survives an expired session. Worker tests cover access, draft redaction, retried writes, stale revisions and the production signing gate.

For a restore drill, use two temporary Wrangler projects configured with a dummy D1 binding. Seed the first with `wrangler d1 execute --local --file`, using `schema.sql` and synthetic rows. Export with `wrangler d1 export --local --output` and import the SQL into the second project with `wrangler d1 execute --local --file`. Compare all thirteen app tables and verify SQLite integrity and the next invoice number. The SQL export can contain private records when run against a business database. Keep production dumps in approved private backup storage and use a separate authorised restore target.

With `age` and `age-keygen` available, run `python3 -B -m unittest discover -s tests/backup -v` to check the encrypted archive and local recovery. These tests replace D1 and R2 calls with local fixtures. Encryption and recovery use real `age` and SQLite, including detection of a mismatched read-back, a wrong recovery key, unavailable storage and a missing table. [Production backup and recovery](BACKUPS.md)

Customer register tests use separate browser sessions to create a synthetic profile, look it up from a job and quote, verify contact autofill and view linked history. Worker tests cover access restrictions, duplicate names, stale edits and the privacy of contact snapshots on customer-facing quotes. The migration adds empty tables and leaves older records in place.

Customer document coverage opens a saved quote and downloads invoices, receipts, signed collection and return PDFs from the register. Worker tests check private access, saved document values, archive filtering and that opening a document leaves email delivery and stored records untouched.

Photo tests use two in-memory buckets and dummy images. They cover disabled storage, separate staff permissions, saved-record association, invalid uploads, metadata stripping, idempotent retry and signed-out requests. Playwright checks photo selection, an expired session and retry, viewing a saved photo from another device, and the distinction between customer and operator access. The phone-width invoice check downloads both invoice and receipt PDFs without sending additional email. Hosted R2 and physical camera checks are pending. [Private photo runbook](PRIVATE_PHOTOS.md)

Staff policy tests cover assigned owner and staff identities, denied unassigned and expired identities, an invalid allowlist, owner-only cleanup, and uninterrupted public quote links. Customer tests verify equivalent Australian phone formats. Browser tests verify the existing quote mark in a saved print view.

Scoped staff tests cover the booking-to-invoice handoff, blocked access to financial and inspection records, payment safeguards, expense preservation, and the minimum dry-hire dates passed to finance. The quote email regression verifies the standard $1.50/km travel calculation and a temporary Settings override using dummy data.

Shared settings tests check explicit owner publication, role-specific fields, the disabled default, idempotent retry, stale revisions, and applying changes on another device without updating a quote in progress. The encrypted recovery test includes the new D1 settings table.

Branding tests verify the versioned artwork, icon dimensions and manifest parity between the private Worker and legacy Pages. They check that the actual artwork is embedded in invoices, receipts and reports. Browser checks load the artwork on the dashboard and customer quote. [Visual verification](BRANDING.md)

Excess-hour review tests cover disabled access, scoped identities, saved proposal and waiver validation, two competing decisions, matching retries, retrieval on another device and preservation of invoices, ledger values, returned records and the simulated email outbox. The encrypted recovery fixture includes a saved review.

Billing correction tests cover the disabled default, access for assigned finance and owners, missing and archived documents, stale details, competing requests and idempotent retries. Playwright saves invoice and receipt correction requests at 320 pixels and reopens them in a second browser context. The tests verify that requests leave issued documents, payments, invoice numbering and the outbox intact. The encrypted recovery fixture compares request records alongside the existing financial records.

## Activation readiness rehearsal

The December 2026 test pass used synthetic identities, in-memory records, local Cloudflare emulators and a mock email outbox.

| Area | Verified with dummy data |
| --- | --- |
| Phone and tablet | Chromium checked ten management screens at 320, 360, 390, 768, 820 and 1280 pixels. Touch tests cover draft controls and the excess-hour rate field. |
| Draft recovery | On a phone, an offline collection edit survived closing the tab. Reopening after reconnect restored the last edit, preserved the tablet's conflicting copy and synced the selected version. A dry hire return kept its meter, notes and checks across an expired session. Unsigned signatures and acceptance must be captured again after reopening. |
| Staff access | An existing session followed its current Booking or Finance assignment on the next request. Removing the assignment blocked access to the app and private routes for that same session. Expired and signed-out sessions were rejected. Production Access session revocation and trusted-device duration still require hosted validation. |
| Encrypted D1 recovery | Real `age` encryption and a simulated storage provider detected missing data, a wrong key and a corrupted download. A separate local Wrangler D1 round trip reproduced all 13 application tables and preserved invoice numbering even with a gap above the highest issued number. |
| Customer and hire photos | Four dummy before, after, licence and vehicle JPEGs were copied to separate local R2 restore bindings. Restored bytes and metadata matched. Reading through the app preserved category permissions, session expiry, private caching and the public route boundary. Hosted bucket configuration and physical camera checks remain pending. |
| Wet and dry hire | Wet hire ran through quote, acceptance, job conversion, invoice, cash payment and receipt at the agreed total. Dry hire ran through collection, interrupted return, saved reports and mock delivery. Tests compared PDF content, saved details and email recipient, totals and dates while checking that internal wet hire costs stay private. |

Retrying an issued invoice, including after an email failure, could advance the numbering sequence. The regression now proves that the next new invoice gets the next available number and the existing invoice keeps its payload, number and send history. Accepting a quote from two devices could email the owner and customer twice. Only the request that records acceptance now sends confirmation, and the plain-text customer message includes the accepted total. Accepted quotes can have an unset job date. The invoice form now prompts for the agreed date and uses that date in both the invoice and receipt PDFs.

Production payment records, live Resend delivery, physical devices, real-customer signatures and hosted backup restore remain outside this isolated rehearsal. Keep the approval gates listed in the [owner checklist](OWNER_CHECKLIST.md).

The final readiness pass reproduced two further issues with dummy data. A quote number could collide when another device saved before the original insert. Older invoice descriptions with a wrong hire label could bypass wet-hire costing redaction on a generated PDF. The candidate allocates a quote number as part of the insert and applies the linked hire type consistently to the invoice download, email attachment and receipt. It preserves existing document numbers, original invoice payloads and totals. Additional cases verify a staff sign-in change on one browser profile and the rejection of invalid return details.

The manual backup gate can permit one approved snapshot while the schedule stays off. Both gates default off, and a non-main branch remains denied. The GitHub backup environment restriction was verified from its branch policy. Hosted credential and bucket verification remain prerequisites. [Backup setup and recovery](BACKUPS.md)

For a physical-device check, use the approved isolated environment and a dummy booking. On Android and iOS or a tablet, open the installed app and check the header, sign-in and date inputs. Enter a collection meter reading, briefly disconnect, then close and reopen the app after reconnecting. Confirm the last draft and cloud-saved status. If photos have been enabled in isolation, attach a dummy image and verify that the intended role can reopen it on the second device.
