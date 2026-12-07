# KML development checklist

PR #46 deployed saved customer documents on 7 December 2026. All 39 tests passed on `main` and live document routes required sign-in. PR #45 deployed the private customer register and repeat-customer autofill. PR #43 deployed return inspection reports. PR #42 deployed draft sync and wet-hire document protection. Workflow tests use synthetic records and emulated devices. The owner confirmed the approved nine-record cleanup from PR #41. [PR #46 Worker deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/47793816590) · [Test results](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/47793735792)

## 1. Reliability and security

- **Completed and tested.** The private Worker validates Cloudflare Access tokens. The tests cover expired sessions, refresh after sign-in, revision checks on shared jobs and expenses, and protection against deleting jobs with signed collections. Device-level draft saving is available for collection and return. The original suite verifies return recovery after a failed submission and a refresh.
- **Deployed and tested in isolation.** Collection and return drafts sync automatically between authorised devices. Draft editing is revisioned, local work is retained while the app is offline or signed out, and conflicting copies require an explicit choice. The private API excludes in-progress signatures, acceptance and photos. Playwright covers phone and tablet edits, desktop return recovery, losing connectivity, refresh and session expiry. Unsaved signatures stay in the open form and need recapture after a reload.
- **Photo permissions tested in isolation. Other permissions and settings outstanding.** The Worker checks separate, per-person grants for condition photos and customer identification photos. Existing finance, booking, document and cleanup routes still use the current shared Cloudflare Access policy. Assign staff identities and approve per-person permissions before changing access to those routes. Trusted-device login duration belongs in the Cloudflare application and policy configuration. The production access policies and current duration require authorised Cloudflare access. [Cloudflare session management](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)
- **Implemented and tested in isolation, production activation pending.** The scheduled D1 workflow verifies the SQL, encrypts it, and checks the copy stored in private R2. A local encrypted restore verified all eight application tables, database integrity and invoice numbering. Approve the workflow and provision the private backup bucket, credentials and recovery key recipient before enabling it. Verify the first real snapshot locally with the custodian. Confirm the production D1 Time Travel window through authorised infrastructure access. [Backup and recovery runbook](BACKUPS.md)

## 2. Dry hire

- **Completed and tested.** Direct booking through **+ New job**, automatic attachment totals for multi-day hires, a manually adjustable return time, the $50 default excess rate and per-booking override, the locked rate on recorded collections, attachment demonstrations, single-tap inspection choices and server-calculated excess hours and proposed charges. The standard six-hour daily allowance accumulates across the booked hire period. The app saves and retrieves signed pilot data and can generate a collection PDF from the saved record.
- **Implemented and tested in isolation.** Direct bookings can now save an email address, which the signed collection report uses. Tests cover the collection PDF email attachment through the mock provider, pickup and expected return in dry-hire invoice data and email, and a return with both a partial bond refund and deduction. Add negative cases for incorrect bond settlements and verify delivery in an authorised environment.
- **Confirmed business rule.** Power head hire is $60 per day. This matches the app’s built-in rate. Settings remains editable for business-approved overrides. Existing saved prices and bookings are retained.
- **Deployed and tested in isolation.** Staff can download the saved dry-hire return inspection PDF or email it to the saved customer address. The report shows the recorded checks, condition, dates, meter values, bond settlement and proposed excess charge. The live endpoint requires sign-in.
- **Outstanding.** Review the operator’s approval and billing workflow for excess charges. Verify coverage of every supported attachment against approved induction material.
- **Blocked on approval.** Integrate final approved terms and retain their version and acceptance. The current collection agreement is a pilot. Leave the production signature gate in place until the agreement and security are approved.

## 3. Customer register

- **Deployed and tested in isolation.** The private Customers view saves contact details and private notes. Search from a job or quote to autofill name, phone, email and customer address. The job location remains a separate field. Profiles link to job and quote history through an explicit selection. Editing a profile preserves the contact snapshot on earlier records. Staff can link an existing job through its edit form. Existing records remain in place without automatic matching or import. The two customer tables are covered by the full D1 backup workflow.
- **Deployed and tested in isolation.** Customer history can print linked quotes and download saved invoices, receipts, signed collection reports and return inspection reports. Documents are rendered from their saved records. The history retains existing archive and deleted-quote handling.
- **Implemented and tested in isolation, activation blocked.** Staff can upload and open driver licence and vehicle registration photos from saved profiles, and before and after condition photos from individual dry hires. Two private R2 bindings, explicit per-person grants, approved retention and a verified recovery process are required before real uploads. Final approved hire agreements and separate agreement signatures remain pending. [Private photo runbook](PRIVATE_PHOTOS.md)

## 4. Quotes, invoices and receipts

- **Completed and tested.** The existing isolated suite covers quote email, customer acceptance and notification, invoice delivery retry, and a PDF receipt for cash payment. Mocked provider acceptance is verified, with live Resend delivery still to be checked through an approved process.
- **Deployed and tested in isolation.** Both app versions create fixed-price wet-hire documents. Customer quote pages, print and email use the agreed total and may list delivery separately. Invoice and receipt PDFs omit internal wet-hire pricing details, including when generated from older records. Source records, terms and invoice numbers are retained. Review use of the genuine logo across document types. Quotes store the terms supplied when issued, including the current draft or proposed terms.
- **Implemented and tested in isolation.** The private invoice register fits a phone-width screen and has separate buttons for saving invoice and receipt PDFs without sending email. Production release approval is pending.
- **Outstanding.** Auditable invoice and receipt correction or voiding that preserves issued document numbers and history. Agree on the production procedure before implementation.

## 5. Production housekeeping

- **Completed and tested.** A read-only preview and recoverable archive are available. Tests cover stale previews, selected records with linked documents and restoration alongside later work. The owner confirmed the approved archive of two jobs, six invoices and one expense. The production operation was confirmed in the live app by the owner.
- **Outstanding.** A broader inventory of suspected dummy quotes, receipts and other records still needs owner classification and a reviewed backup plan before any additional production cleanup. The current archive should only be applied to a verified list.

## Development order

1. Provision and activate encrypted production backups, then verify the first real restore in isolation.
2. Confirm the production Access policy and configure individual staff permissions and trusted-device sessions.
3. Release the phone-friendly invoice register and disabled-by-default photo controls once approved.
4. Confirm photo permissions and retention, provision private buckets and verify photo recovery before activation.
5. Integrate the final approved Terms of Hire. Keep real signatures behind approval.
6. Implement approved invoice and receipt corrections and complete the branding review. Prepare any further cleanup as a read-only review and obtain approval before applying it.
