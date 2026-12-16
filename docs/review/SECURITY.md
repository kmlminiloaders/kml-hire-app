# Backup access and repository controls • review only

No live token check, scheduling, merge, deployment or settings change is authorised by this plan.
Keep recovery key generation on the custodian's personal machine. Never copy it to a runner.

## Proposed read-only check

Review credential-check.yml here and scripts/backup_preflight.py together.
After separate approval put the YAML in .github/workflows on main via reviewed PR.
Verify both backup flags are absent or false and the main-only environment policy remains intact.
Dispatch **Check backup access without export** on main once, only after approval.
It uses the existing backup environment and no new credential. The tokens themselves still
have write capability. Review the exact revision before dispatch. Do not enable debug logging.

R2 HeadBucket checks endpoint access without listing objects. D1 GET checks database metadata
against wrangler.toml. A green run cannot prove upload, export, recovery, least privilege or
public-access settings. Separately verify the bucket has no custom domains or public development
URL, object access is scoped to this bucket alone, D1 Edit is confined to the intended account,
and confirm Time Travel coverage. On failure stop and review scopes and secret names privately.
Do not broaden permissions or use a production export to diagnose an error.

## Staged main protection proposal

1. Snapshot existing rules and the backup environment policy privately. Inspect actual latest
   Actions check names and eligible reviewers. Start with Evaluate mode where available.
2. Target refs/heads/main only. Require a PR, resolved conversations and successful GitHub Actions
   checks (validate and Run isolated Hire Manager tests). Block deletion and force pushes.
   Require one independent approval, dismiss stale approvals and require approval of the last
   change only when another eligible reviewer exists. For a sole maintainer retain PR and
   checks with zero mandatory peer reviews until a reviewer is available. Keep explicit owner
   release approval in either case. Review changes to workflows, dependencies, scripts and
   bindings as privileged changes. Do not require the manual deploy or skipped backup as checks.
3. Test a harmless PR including a failing check and a successful rerun before enforcement.
   Confirm main validation and existing manual deploy dispatch remain available without
   dispatching a deployment. Avoid mandatory up-to-date branches until CI runs on synchronization.
4. After owner approval remove routine admin ruleset exceptions, disable environment
   administrator bypass and retain main as the sole allowed branch, with no tags.
   Do not edit github-pages, deploy triggers, staff flags or environment secrets during rollout.
   Environment bypass controls configured protections, and cannot substitute for branch protection.
   A required human reviewer on every backup would stall unattended runs. Revisit this before
   any schedule approval. Keep recovery access with a second trusted administrator when available.
5. On lockout or required-check mismatch stop, use owner-authorised recovery to restore the
   recorded previous settings, document the reason and retest. Never push around a failed check.

## Rotation runbook

- Inventory scope, custodian, creation and expiry dates privately. Record no credential values.
  Review the D1 expiry shown as 16 March 2027 and rotate at least 14 days early.
  Review the non-expiring R2 pair every 90 days and replace on exposure or staff departure.
- Verify both backup gates are off and no job is active. If already in service, obtain maintenance
  approval before pausing. Create one replacement at a time in the same account. For R2 use
  Object Read & Write for kml-production-backups only. For D1 use D1 Edit only, limited to that
  account with a bounded lifetime. Do not reuse deployment credentials.
- In the main-only backup environment replace KML_BACKUP_R2_ACCESS_KEY_ID and
  KML_BACKUP_R2_SECRET_ACCESS_KEY together, or KML_BACKUP_D1_API_TOKEN separately.
  Verify account and bucket identifiers. Keep old credentials protected until validated.
  Use the approved metadata check after each change. Record run ID and expiry. Never paste
  secrets into issues, chats or logs. For a planned rotation restore the old values from an
  approved vault if validation fails, or issue a fresh replacement. GitHub cannot recover values.
- Revoke superseded credentials after verification. For suspected exposure revoke immediately,
  review provider audit logs and Actions history, contain the incident and never reuse that key.
  Leave activation flags off. Write-path testing and the first production backup need separate
  approval after isolated recovery succeeds. Rotation of the encryption key is independent.
  Retain every old decryption key until all snapshots it protects have expired.
