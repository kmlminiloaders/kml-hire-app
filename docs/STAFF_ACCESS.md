# KML staff access rollout

Cloudflare Access is the current sign-in boundary. The audit change adds a second, optional check for approved individual identities using the email and subject in a verified Access token. The change is off by default.

| Role | Access when enforcement is enabled |
| --- | --- |
| `owner` | Existing operational access and the dashboard cleanup preview, archive and restore tools. |
| `staff` | Existing operational bookings, customer register, settings and finance access. The cleanup preview, archive and restore tools are unavailable. |
| Unlisted or invalid role | Private app and management API access are denied. Public customer quote links continue to work. |

Photo permissions remain separately assigned. The app's ordinary ledger functions and stored browser copies contain booking and financial information, so assign `staff` only to people approved for that information. A narrower operator role needs separate server-side booking and financial access controls. This rollout does not change the authority to edit or remove individual operational records.

## Before enabling production enforcement

1. Confirm who may use full operational access and which account is the owner. Use individual Cloudflare Access accounts and confirm the approved session duration and revocation process. [Cloudflare Access sessions](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/)
2. In an isolated environment, set Worker secret `KML_STAFF_ROLES` to a JSON object keyed by lowercase sign-in email. For example, `{"owner@example.invalid":"owner","operator@example.invalid":"staff"}` uses dummy identities. Keep real identities out of Git commits and chat. Verify that individual accounts, public quotes, normal work and owner-only cleanup behave as intended with `KML_STAFF_PERMISSIONS_ENABLED` set to `true`.
3. Confirm the owner account is present and rehearse recovery in the same isolated environment. An invalid or missing allowlist denies access when enforcement is active. Keep authorized Cloudflare admin access available to correct the mapping or turn the flag off if staff cannot sign in.
4. After activation approval, apply the approved grants and flag through the authorized deployment configuration. Verify with approved identities and synthetic records. Leave production backup, photo and signature activation decisions separate. Keep access to trusted browser profiles controlled when staff use shared devices.
