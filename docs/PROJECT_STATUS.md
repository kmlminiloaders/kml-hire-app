# KML development checklist

PR #42 deployed the draft sync and wet-hire document changes on 6 December 2026. The [Worker deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/47617585285) and [Pages build](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/47617557311) succeeded. Production smoke checks verified the published files, quote Worker responses and the private app’s authentication boundary. Workflow tests use synthetic records and emulated devices. The owner previously confirmed the approved nine-record cleanup from PR #41.

## 1. Reliability and security

- **Completed and tested.** The private Worker validates Cloudflare Access tokens. The tests cover expired sessions, refresh after sign-in, revision checks on shared jobs and expenses, and protection against deleting jobs with signed collections. Device-level draft saving is available for collection and return. The original suite verifies return recovery after a failed submission and a refresh.
- **Deployed and tested in isolation.** Collection and return drafts sync automatically between authorised devices. Draft editing is revisioned, local work is retained while the app is offline or signed out, and conflicting copies require an explicit choice. The private API excludes in-progress signatures, acceptance and photos. Playwright covers phone and tablet edits, desktop return recovery, losing connectivity, refresh and session expiry. Unsaved signatures stay in the open form and need recapture after a reload.
- **Outstanding.** Confirm production Cloudflare Access application and policy session durations. Add individual staff permissions and an access review. The current app grants the same application access to staff admitted by the Cloudflare policy. The Worker code cannot establish which people are on that policy or the configured session duration.
- **Local restore tested, production configuration outstanding.** The local Wrangler D1 export and restore drill verified all eight application tables, database integrity and the next invoice number. The app’s JSON export is a device backup. The cleanup archive restores a selected subset of records. Confirm production D1 Time Travel settings and approved secure backup storage through authorised infrastructure access. Never restore a test backup into production.
- **Blocked on decisions and access.** Confirm what the owner, Megan and Lucas may view and change before enforcing roles. Verify production Access and backup settings using authorised Cloudflare access. No credentials belong in GitHub or chat.

## 2. Dry hire

- **Completed and tested.** Direct booking through **+ New job**, automatic attachment totals for multi-day hires, a manually adjustable return time, the $50 default excess rate and per-booking override, the locked rate on recorded collections, attachment demonstrations, single-tap inspection choices and server-calculated excess hours and proposed charges. The standard six-hour daily allowance accumulates across the booked hire period. The app saves and retrieves signed pilot data and can generate a collection PDF from the saved record.
- **Implemented and tested in isolation.** Direct bookings can now save an email address, which the signed collection report uses. Tests cover the collection PDF email attachment through the mock provider, pickup and expected return in dry-hire invoice data and email, and a return with both a partial bond refund and deduction. Add negative cases for incorrect bond settlements and verify delivery in an authorised environment.
- **Confirmed business rule.** Power head hire is $60 per day. This matches the app’s built-in rate. Settings remains editable for business-approved overrides. Existing saved prices and bookings are retained.
- **Implemented and tested in isolation.** Staff can download the saved dry-hire return inspection PDF or email it to the saved customer address. The report shows the recorded checks, condition, dates, meter values, bond settlement and proposed excess charge. Live release approval is pending.
- **Outstanding.** Review the operator’s approval and billing workflow for excess charges. Verify coverage of every supported attachment against approved induction material.
- **Blocked on approval.** Integrate final approved terms and retain their version and acceptance. The current collection agreement is a pilot. Leave the production signature gate in place until the agreement and security are approved.

## 3. Customer register

- **Outstanding.** Jobs and quotes carry customer details, but there is no shared authoritative customer register. Design the register and related history using synthetic records. Establish access controls, private document storage and retention before collecting identification or vehicle photos. Keep those documents out of source control and public storage.

## 4. Quotes, invoices and receipts

- **Completed and tested.** The existing isolated suite covers quote email, customer acceptance and notification, invoice delivery retry, and a PDF receipt for cash payment. Mocked provider acceptance is verified, with live Resend delivery still to be checked through an approved process.
- **Deployed and tested in isolation.** Both app versions create fixed-price wet-hire documents. Customer quote pages, print and email use the agreed total and may list delivery separately. Invoice and receipt PDFs omit internal wet-hire pricing details, including when generated from older records. Source records, terms and invoice numbers are retained. Review use of the genuine logo across document types. Quotes store the terms supplied when issued, including the current draft or proposed terms.
- **Outstanding.** Auditable invoice and receipt correction or voiding that preserves issued document numbers and history. Agree on the production procedure before implementation.

## 5. Production housekeeping

- **Completed and tested.** A read-only preview and recoverable archive are available. Tests cover stale previews, selected records with linked documents and restoration alongside later work. The owner confirmed the approved archive of two jobs, six invoices and one expense. The production operation was confirmed in the live app by the owner.
- **Outstanding.** A broader inventory of suspected dummy quotes, receipts and other records still needs owner classification and a reviewed backup plan before any additional production cleanup. The current archive should only be applied to a verified list.

## Development order

1. Confirm Access policy and production backup settings with authorised access. Review the return report for release.
2. Automate the remaining dry-hire workflow checks. Keep real signing behind approval.
3. Build the shared customer register with the agreed staff access and document retention rules.
4. Verify public document content, then implement approved correction and voiding procedures.
5. Prepare any further cleanup as a read-only review, with backup and approval before applying it.
