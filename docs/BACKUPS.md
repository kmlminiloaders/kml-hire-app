# KML database backups and recovery

Cloudflare D1 Time Travel provides point-in-time recovery inside Cloudflare. The available window depends on the Cloudflare plan. Check the current plan and earliest usable bookmark for `kml-hire-db` in the authorised account. The encrypted SQL workflow below produces a separate recoverable copy. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

## Production setup

The workflow uses the existing production D1 database. Cloudflare blocks database access while the export runs, so the daily schedule is 3:15 am Perth time. The workflow imports the export to a temporary SQLite database and checks its schema, integrity, JSON and invoice sequence. It then encrypts the SQL with `age`, uploads it to R2, downloads the encrypted copy and compares its SHA-256 digest. Cloudflare requires D1 Write permission for the export operation. The workflow uses that token only for export. [D1 export permissions](https://developers.cloudflare.com/d1/observability/debug-d1/) · [D1 import and export](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

1. Provision a dedicated private R2 bucket with public development access and public custom domains disabled. Provision an R2 Object Read & Write credential scoped to that bucket for upload and read-back. Use a separate D1 export token scoped to the KML Cloudflare account. [Cloudflare R2 credentials](https://developers.cloudflare.com/r2/get-started/s3/)
2. The recovery key custodian generates an `age` key. Store the private identity file in approved secure storage and keep a protected recovery copy. Give the runner only the corresponding public recipient. Test decryption before relying on the key. [age documentation](https://github.com/FiloSottile/age)
3. Open the existing `kml-production-backups` GitHub Actions environment. GitHub confirms it permits only `main`. Set `KML_BACKUP_BUCKET` and `KML_BACKUP_AGE_RECIPIENT` as environment variables. Set `CLOUDFLARE_ACCOUNT_ID`, `KML_BACKUP_D1_API_TOKEN`, `KML_BACKUP_R2_ACCESS_KEY_ID` and `KML_BACKUP_R2_SECRET_ACCESS_KEY` as Actions secrets for that environment. Keep the private age identity outside GitHub and chat. [Backup environment](https://github.com/kmlminiloaders/kml-hire-app/settings/environments)
4. The readiness candidate adds a separate manual backup gate. Once that change is released, and after bucket and credential validation and approval of the first snapshot, set the repository variable `KML_BACKUPS_MANUAL_ENABLED` to `true`. Leave `KML_BACKUPS_ENABLED` off. Dispatch **Back up KML production D1** during a quiet period. A successful run reports the encrypted object path and checksum. Clear the manual variable after the approved run. [Repository Actions variables](https://github.com/kmlminiloaders/kml-hire-app/settings/variables/actions) · [Backup workflow](https://github.com/kmlminiloaders/kml-hire-app/actions/workflows/backup-kml.yml)
5. Retrieve the first encrypted snapshot with authorised R2 access. Compare its SHA-256 digest to the workflow run and complete the local recovery procedure below. Record the snapshot timestamp and result. Agree snapshot retention and approve the schedule separately. Only then set the repository variable `KML_BACKUPS_ENABLED` to `true` and verify the first scheduled run.

The archive includes the D1 tables for quotes, jobs and expenses, draft and signed handovers, returns, invoices, receipts and cleanup history. It does not include device-only settings or drafts, account configuration, API credentials, or future files stored outside D1. Preserve access to the separate Cloudflare configuration and review backup coverage when photo storage is added.

## Local recovery drill

Work on a trusted machine in a private directory outside the repository. Use the selected encrypted snapshot and the matching private identity file. A restore target must be a new local file. The recovery command opens no Cloudflare connection and cannot replace an existing database.

```sh
python3 scripts/d1_backup.py restore-local ./snapshot.sql.age /private/path/kml-recovery.agekey ./kml-recovered.sqlite3
```

The command checks the full KML schema, SQLite integrity, foreign keys, JSON fields and the invoice sequence. Compare the restored record counts and latest available records against the agreed recovery point without copying customer details into logs. To rehearse with the app, decrypt the same verified snapshot into a private temporary directory and load its original SQL into a freshly created local Wrangler D1 project. Use a dummy database binding in `drill.toml` and keep external mail disabled.

```sh
age --decrypt --identity /private/path/kml-recovery.agekey --output ./kml-recovered.sql ./snapshot.sql.age
npx wrangler d1 execute kml-restore-drill --config ./drill.toml --local --file ./kml-recovered.sql
```

Remove the temporary plaintext when the drill finishes. Keep production intact while assessing the recovery and any transactions made after the snapshot. A production cutover or Time Travel restore requires separate owner approval. [Cloudflare import and restore guidance](https://developers.cloudflare.com/d1/best-practices/import-export-data/)

Use the workflow logs to distinguish export, local import, encryption, upload and checksum failures. A failed run leaves earlier R2 objects available. If the recipient key changes, retain the old private identity until all backups encrypted to it have passed their approved retention period.

Check the timestamp of the latest verified snapshot as part of operations. A missing run is different from a failed run. GitHub can delay or drop scheduled runs and disables schedules on public repositories after 60 days without repository activity. If the schedule stops, use the manual workflow during a quiet period and re-enable the schedule. Keep Cloudflare Time Travel available as the independent short-window recovery option. [GitHub scheduled workflow behaviour](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)
