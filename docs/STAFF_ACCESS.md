# KML staff access rollout

Cloudflare Access is the current sign-in boundary. The optional staff policy authorizes individual identities using the email and subject in a verified Access token. Enforcement stays off until explicitly approved.

| Role | Access when enforcement is enabled |
| --- | --- |
| `owner` | Full operational and financial access and the dashboard cleanup preview, archive and restore tools. |
| `staff` | Full operational and financial access. The owner cleanup tools are unavailable. |
| `booking` | Customers, quotes, dry-hire handovers and unpaid, uninvoiced job edits. Can see a booking's quoted charge and payment status for collection. Expenses, invoices, receipts, payment changes and record deletion are denied. |
| `finance` | Invoices, receipts, payment recording and expenses. Can read the job fields and saved hire times needed to bill. Cannot edit the booking, see customer profile notes or inspection documents, or reverse payment through the normal paid button. |
| Unlisted or invalid role | Private app and management API access are denied. Public customer quote links continue to work. |

Restricted roles have per-identity browser working copies. The API limits each view and checks writes against the saved ledger revision. Booking edits preserve existing financial information and cannot revise an invoice-linked or paid booking. Finance writes preserve booking details. Condition and identification photos still need their separate grants and activation. Any earlier full-access data in a browser profile still needs to be handled as private when sharing or retiring a device.

## Before enabling production enforcement

1. Confirm each role assignment, the owner account, the trusted-device session duration and how sessions are revoked. [Cloudflare Access sessions](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)
2. In an isolated environment, set Worker secret `KML_STAFF_ROLES` to a JSON object keyed by lowercase sign-in email. For example, `{"owner@example.invalid":"owner","operator@example.invalid":"booking","accounts@example.invalid":"finance"}` uses dummy identities. Keep real identities out of Git and chat. Set `KML_STAFF_PERMISSIONS_ENABLED` to `true` only in the isolated environment first. Verify the separate role journeys, public quotes and owner-only cleanup.
3. Rehearse access recovery in the isolated environment. An invalid or missing allowlist denies access when enforcement is active. Keep authorized Cloudflare admin access available to correct the mapping or turn the flag off if staff cannot sign in.
4. After separate activation approval, apply the approved grants and flag through the authorized Worker deployment configuration. Use approved identities and synthetic records for verification. Keep backup, photo and signing decisions separate.
