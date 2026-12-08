# Excess-hour approval and financial corrections

The saved return report already calculates the proposed excess from the original collection meter, return meter, booked days, machine-hour allowance and agreed excess rate. The current invoice register issues one invoice per job. An issued invoice is retained, and payment receipt creation checks that the invoice and paid job totals agree.

## Excess machine hours

The review candidate shows the saved meter readings, agreed rate and proposed amount under the completed return. A reviewer can approve the proposal or waive it with a reason. The app records one decision with the verified staff identity, time and proposal snapshot. A matching retry or another device retrieves that decision. The return, bond settlement, invoices, receipts and outbox are unchanged by a review.

The feature is inactive by default. `KML_EXCESS_REVIEW_ENABLED` makes it available only to explicitly assigned `owner`, `staff` and `booking` identities in the existing staff policy. Confirm the role assignments and verify the workflow with synthetic returns before any production activation.

The future billing step must reference the saved approval for the correct booking and use exactly the approved amount. The procedure for a booking with an issued or paid invoice remains a separate business decision. Once approved, verify that billing retries cannot issue two charges or create a receipt against the wrong document.

## Corrections and voids

1. Open the issued invoice or receipt and check its saved number, delivery and payment status. Record the reason for correction and the approved action. Preserve the original record, issue time, payment history, delivery state and amounts.
2. For an issued unpaid invoice, use the agreed cancellation and replacement process, linking both document numbers. For paid invoices and receipts, require a documented refund, credit or replacement decision appropriate to the actual transaction. Preserve existing cash and bank payment history. Send replacement documents only after a deliberate email action.
3. Keep corrections append-only. Assign a new number where a new document is issued, use the latest revision to prevent parallel changes, and return the same result on a matching retry. Calculate reports from the original entries plus approved adjustments. Test paid, unpaid, older, archived and partially delivered documents using synthetic transactions.

Before activating review or implementing billing, confirm who can approve, bill, correct or waive charges and which documents should be issued in each payment state. Continue using the existing return preview and issued originals while these decisions are pending. [Owner checklist](OWNER_CHECKLIST.md)
