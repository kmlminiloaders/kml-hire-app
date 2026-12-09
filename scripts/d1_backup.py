"""Export and encrypt the production D1 database, or restore an archive locally."""

import argparse
from contextlib import closing
from datetime import UTC, datetime
import hashlib
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
DATABASE = "kml-hire-db"
JSON_FIELDS = {
    "quotes": ("items_json",),
    "kml_ledger": ("payload",),
    "invoices": ("payload",),
    "handover_drafts": ("payload",),
    "signed_handovers": ("payload",),
    "hire_returns": ("payload",),
    "receipts": ("payload",),
    "kml_cleanup_archives": ("backup", "invoice_numbers"),
    "kml_correction_requests": ("snapshot",),
}


class BackupError(Exception):
    """An error that can safely be printed in the workflow log."""


def run(command, error, *, env=None):
    # Export logs can contain signed URLs. Recovery errors can contain SQL values.
    try:
        subprocess.run(command, env=env, check=True, stdin=subprocess.DEVNULL,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.CalledProcessError):
        raise BackupError(error) from None


def tables(database):
    names = database.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    return {name: {column for (column,) in database.execute("SELECT name FROM pragma_table_info(?)", (name,))}
            for (name,) in names}


def verify(database):
    with closing(sqlite3.connect(":memory:")) as baseline:
        baseline.executescript((ROOT / "schema.sql").read_text(encoding="utf-8"))
        required = tables(baseline)
    restored = tables(database)
    if any(not fields <= restored.get(name, set()) for name, fields in required.items()):
        raise BackupError("The restored database is missing an expected KML table or column.")
    if database.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise BackupError("The restored database failed SQLite integrity checking.")
    if database.execute("PRAGMA foreign_key_check").fetchone():
        raise BackupError("The restored database contains a broken foreign key.")
    for table, fields in JSON_FIELDS.items():
        for field in fields:
            if database.execute(f"SELECT 1 FROM {table} WHERE NOT json_valid({field}) LIMIT 1").fetchone():
                raise BackupError(f"The backup contains invalid JSON in {table}.{field}.")
    highest = database.execute("SELECT COALESCE(MAX(number),0) FROM invoices").fetchone()[0]
    sequence = database.execute("SELECT seq FROM sqlite_sequence WHERE name='invoices'").fetchone()
    if (sequence[0] if sequence else 0) < highest:
        raise BackupError("The restored database did not preserve invoice numbering.")


def restore_sql(source, output):
    try:
        output.touch(mode=0o600, exist_ok=False)
    except FileExistsError:
        raise BackupError("Choose a new filename for the local recovery database.") from None
    try:
        with closing(sqlite3.connect(output)) as database:
            # D1 exports may contain PRAGMAs; the import must never open an attached file.
            database.set_authorizer(lambda action, *_: sqlite3.SQLITE_DENY
                                    if action in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH) else sqlite3.SQLITE_OK)
            database.executescript(source.read_text(encoding="utf-8"))
            database.set_authorizer(None)
            verify(database)
            database.commit()
    except (BackupError, OSError, UnicodeError, sqlite3.Error) as error:
        output.unlink(missing_ok=True)
        if isinstance(error, BackupError):
            raise
        raise BackupError("The SQL export could not be imported into an isolated local database.") from None


def setting(name, pattern):
    value = os.environ.get(name, "")
    if not re.fullmatch(pattern, value):
        raise BackupError(f"Configure {name} before running the production backup.")
    return value


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def backup():
    account = setting("CLOUDFLARE_ACCOUNT_ID", r"[0-9a-fA-F]{32}")
    export_token = setting("CLOUDFLARE_API_TOKEN", r"\S+")
    bucket = setting("KML_BACKUP_BUCKET", r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]")
    recipient = setting("KML_BACKUP_AGE_RECIPIENT", r"age1[0-9a-z]{58}")
    run_id = setting("GITHUB_RUN_ID", r"\d+")
    attempt = setting("GITHUB_RUN_ATTEMPT", r"\d+")
    access = setting("KML_BACKUP_R2_ACCESS_KEY_ID", r"\S+")
    secret = setting("KML_BACKUP_R2_SECRET_ACCESS_KEY", r"\S+")
    credentials = ("CLOUDFLARE_API_TOKEN", "KML_BACKUP_R2_ACCESS_KEY_ID", "KML_BACKUP_R2_SECRET_ACCESS_KEY",
                   "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE", "AWS_DEFAULT_PROFILE")
    process_env = {name: value for name, value in os.environ.items() if name not in credentials}
    s3_env = {
        **process_env,
        "AWS_ACCESS_KEY_ID": access, "AWS_SECRET_ACCESS_KEY": secret,
        "AWS_DEFAULT_REGION": "auto", "AWS_EC2_METADATA_DISABLED": "true",
        "AWS_CONFIG_FILE": os.devnull, "AWS_SHARED_CREDENTIALS_FILE": os.devnull,
    }
    export_env = {**process_env, "CLOUDFLARE_API_TOKEN": export_token}
    endpoint = ["--endpoint-url", f"https://{account}.r2.cloudflarestorage.com"]

    with TemporaryDirectory(prefix="kml-backup-") as folder:
        work = Path(folder)
        sql, encrypted, readback = (work / name for name in ("backup.sql", "backup.sql.age", "readback.sql.age"))
        run(["age", "--encrypt", "--recipient", recipient, "--output", str(work / "key-check.age"), os.devnull],
            "The backup encryption recipient is invalid or age is unavailable.", env=process_env)
        run(["aws", "s3api", "head-bucket", "--bucket", bucket, *endpoint],
            "The backup runner could not access the configured R2 bucket.", env=s3_env)
        run(["wrangler", "d1", "export", DATABASE, "--config", str(ROOT / "wrangler.toml"), "--remote",
             "--skip-confirmation", "--output", str(sql)], "Cloudflare D1 export failed.", env=export_env)
        restore_sql(sql, work / "verification.sqlite3")
        run(["age", "--encrypt", "--recipient", recipient, "--output", str(encrypted), str(sql)],
            "Backup encryption failed.", env=process_env)
        stamp = datetime.now(UTC)
        key = f"{DATABASE}/{stamp:%Y/%m/%Y%m%dT%H%M%SZ}-{run_id}-{attempt}.sql.age"
        uri = f"s3://{bucket}/{key}"
        transfer = ["aws", "s3", "cp", "--only-show-errors", *endpoint]
        run(transfer + [str(encrypted), uri], "Encrypted backup upload failed.", env=s3_env)
        run(transfer + [uri, str(readback)], "The runner could not read the uploaded backup back from R2.", env=s3_env)
        expected = digest(encrypted)
        if digest(readback) != expected:
            raise BackupError("The stored encrypted backup does not match the file that was uploaded.")
        print(f"Verified SQL import and matching encrypted R2 copy {key}")
        print(f"Ciphertext SHA-256 {expected}")


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("backup", help="Export D1, verify the SQL and upload an encrypted copy to R2")
    restore = commands.add_parser("restore-local", help="Restore an encrypted backup to a new local SQLite file")
    restore.add_argument("archive", type=Path)
    restore.add_argument("identity", type=Path, help="Path to a local age recovery key file")
    restore.add_argument("output", type=Path, help="Path for the new local SQLite recovery database")
    args = parser.parse_args()
    try:
        if args.command == "backup":
            backup()
        else:
            if args.output.exists():
                raise BackupError("Choose a new filename for the local recovery database.")
            with TemporaryDirectory(prefix="kml-recovery-") as folder:
                dump = Path(folder) / "recovered.sql"
                run(["age", "--decrypt", "--identity", str(args.identity), "--output", str(dump), "--", str(args.archive)],
                    "The backup could not be decrypted with this recovery key.")
                restore_sql(dump, args.output)
            print("Recovery file verified against the KML schema and invoice sequence.")
    except BackupError as error:
        print(error, file=sys.stderr)
        return 1
    except OSError:
        print("Backup or restore stopped because a required file could not be read or written.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
