# Accepted quote amendments and acceptance alerts

These test modules have no production entry point. Run `node --test tests/amendments-alerts.test.mjs`. Neither module registers a service worker or sends messages. Only in-memory fixture storage is supported.

## Schedule proposal

The rehearsal accepts an explicitly assigned owner, a linked unpaid job, a date, a location and a reason. Each proposal expires in 24 hours and has a single-use random token stored as a digest. It retains the original quote and a separate decision history. A second acceptance requires a fresh operator declaration for Dry Hire. The original agreement, full induction, charges, attachments, bond and signatures remain unchanged. A new payment, invoice, handover, changed quote or ledger revision blocks application. A stale revision may require starting again even for an unrelated ledger edit. No changes are made on decline.

Before integration use authenticated server identity, validate booking availability and accepted job consistency including any offline evidence, display old and proposed details with the exact terms, and require explicit consent. Implement a D1-safe conditional batch, stale proposal cancellation, an additive audit migration, and version-aware rendering and sync for existing jobs, documents, operator declaration and later proposals. Exercise race, archive, offline return and stale link tests before requesting deployment. Keep financial changes locked.

## Acceptance alerts

The simulation only accepts a sent-to-accepted event. The conservative initial audience is opted-in owners. Recheck current role, subscription ownership and opt-in before each attempt. The click destination is the same-origin root behind Access. No booking details go on the lock screen.

Live delivery still needs an authenticated opt-in and removal UI, validated push provider endpoints, a durable transactional outbox with a unique event/device key, expiring retries with backoff and subscription removal on 404/410. Use a supported Web Push implementation, protected VAPID credentials and the existing private origin. Fail closed on missing identity. Do not cache authenticated pages or drafts. Retain in-app sound as a fallback and avoid double alerts. Device OS and browser control notification sounds. Test denial, sign-out, revocation, offline delivery and closed-app behaviour with test profiles only. No credentials needed for this review.
