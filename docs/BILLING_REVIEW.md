# Excess-hour approval and financial corrections

The saved return report already calculates the proposed excess from the original collection meter, return meter, booked days, machine-hour allowance and agreed excess rate. The current invoice register issues one invoice per job. An issued invoice is retained, and payment receipt creation checks that the invoice and paid job totals agree.

## Excess machine hours

PR #51 deployed the review with activation off. When enabled, the review shows the saved meter readings, agreed rate and proposed amount under the completed return. A reviewer can approve the proposal or waive it with a reason. The app records one decision with the verified staff identity, time and proposal snapshot. A matching retry or another device retrieves that decision. The return, bond settlement, invoices, receipts and outbox are unchanged by a review. [Production deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/48015619953)

The feature is inactive by default. `KML_EXCESS_REVIEW_ENABLED` makes it available only to explicitly assigned `owner`, `staff` and `booking` identities in the existing staff policy. Confirm the role assignments and verify the workflow with synthetic returns before any production activation.

Billing requires explicit approval for the charge. The future billing action must reference that booking's saved review and use the approved amount. The procedure for a booking with an issued or paid invoice remains a separate business decision. Test retries against duplicate charges and incorrect receipt links once that procedure is approved.

## Corrections and voids

PR #53 deployed the correction request workflow with activation off. Once enabled, assigned Owner and Finance users can review the original amount, date, email and payment evidence for an invoice or receipt and record a reason. The request saves the verified account, timestamp and evidence for later review. A second device can retrieve the pending request. The workflow preserves the original document, invoice numbering, payment and email history. [Production deployment](https://github.com/kmlminiloaders/kml-hire-app/actions/runs/48251590170)

Voids, credits, refunds and replacements require owner approval until the financial permissions are agreed. The procedures below still need owner confirmation.

1. Open the issued invoice or receipt and check its saved number, delivery and payment status. Record the reason for correction and the approved action. Preserve the original record, issue time, payment history, delivery state and amounts.
2. For an issued unpaid invoice, use the agreed cancellation and replacement process, linking both document numbers. For paid invoices and receipts, require a documented refund, credit or replacement decision appropriate to the actual transaction. Preserve existing cash and bank payment history. Send replacement documents only after a deliberate email action.
3. Keep corrections append-only. Assign a new number where a new document is issued, use the latest revision to prevent parallel changes, and return the same result on a matching retry. Calculate reports from the original entries plus approved adjustments. Test paid, unpaid, older, archived and partially delivered documents using synthetic transactions.

Confirm the authorised roles and which documents to issue in each payment state before implementing billing or activating either review workflow. [Owner checklist](OWNER_CHECKLIST.md)
