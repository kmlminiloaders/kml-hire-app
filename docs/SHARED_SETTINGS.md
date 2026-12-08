# Shared business settings rollout

Shared settings use an approved source device for the first cloud copy. The release adds one empty D1 table. The feature is disabled by default, so existing devices continue using their saved settings until activation.

## Owner publication

1. Review the saved hire rates, attachment rates, adjustable $1.50/km travel calculation, tax and GST settings and invoice payment details on the authoritative device. Save any intended changes on that device before rollout. Confirm the values privately.
2. Verify the owner identity and permission mapping in an isolated environment. Enable `KML_SHARED_SETTINGS_ENABLED` in the isolated Worker and check publication, read permissions, conflict recovery and encrypted restore using dummy values. Only an explicitly assigned owner can publish.
3. After activation approval, the owner opens Settings on the authoritative device, reviews the entries and confirms the first save. The first save takes the current section's entries and the last saved values from the other section. The cloud status shows the saved revision. An owner can then open Settings on another device to verify the approved values.
4. Later saves check the shared revision. If another device has changed it, the app keeps the unsaved entries and asks the user to review the latest copy before saving. A matching retry returns the same saved revision.

Booking staff receive the rate settings they need. Finance staff receive the approved tax and invoice payment settings. Full-access identities may read both groups. Authorized devices check for changes when the app is open and the connection is active. The app delays automatic refresh during an active quote, job, handover or invoice form, or while settings edits are unsaved. Use **Load shared settings** to review the current values explicitly.

Existing jobs, quotes, handover rates, invoices and receipts retain the values already saved on those documents. API keys and device connection settings are excluded from shared settings. Shared values are included in D1's encrypted snapshot coverage after the migration. The production backup schedule has a separate activation process. Disabling shared settings stops changes from propagating and leaves the last values received on each device. [Owner checklist](OWNER_CHECKLIST.md) · [Backup runbook](BACKUPS.md)
