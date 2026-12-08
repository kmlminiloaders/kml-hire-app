# Excess-hour approval and financial corrections

The saved return report already calculates the proposed excess from the original collection meter, return meter, booked days, machine-hour allowance and agreed excess rate. The current invoice register issues one invoice per job. An issued invoice is retained, and payment receipt creation checks that the invoice and paid job totals agree.

## Excess machine hours

1. After recording the return, show the saved meter readings, allowed hours, excess hours, agreed rate and proposed amount to the authorised operator. The operator should be able to approve or waive the proposal, with a recorded reason for a waiver.
2. Store the decision alongside the return, with the verified staff identity, time and original calculation. Billing should require that saved approval and the correct booking. Reload or retry should recover the same decision from the cloud. An operator decision should leave the original return, bond settlement and invoice intact.
3. Use the approved amount only in the separately authorised bill action. An already issued, paid or receipted invoice needs an agreed adjustment or supplemental document procedure before this can be automated. Test that retrying cannot bill twice and that facilities for payment or receipt remain based on the intended affected document.

## Corrections and voids

1. Open the issued invoice or receipt and check its saved number, delivery and payment status. Record the reason for correction and the approved action. Preserve the original record, issue time, payment history, delivery state and amounts.
2. For an issued unpaid invoice, use the agreed cancellation and replacement process, linking both document numbers. For paid invoices and receipts, require a documented refund, credit or replacement decision appropriate to the actual transaction. Preserve existing cash and bank payment history. Send replacement documents only after a deliberate email action.
3. Keep corrections append-only. Assign a new number where a new document is issued, use the latest revision to prevent parallel changes, and return the same result on a matching retry. Calculate reports from the original entries plus approved adjustments. Test paid, unpaid, older, archived and partially delivered documents using synthetic transactions.

Before implementation, confirm who can approve, bill, correct or waive charges and which documents should be issued in each payment state. Continue using the existing return preview and issued originals while these decisions are pending. [Owner checklist](OWNER_CHECKLIST.md)
