"""Run with age and age-keygen on PATH. Cloud services are replaced by local files."""

import hashlib
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/d1_backup.py"

FAKE_CLOUD = """\
#!/usr/bin/env python3
import os
from pathlib import Path
import shutil
import sys

tool = Path(sys.argv[0]).name
args = sys.argv[1:]
assert os.environ['CLOUDFLARE_ACCOUNT_ID'] == '0'*32
with open(os.environ['MOCK_CALLS'], 'a') as trace:
    trace.write(tool + ' ' + ' '.join(args[:3]) + '\\n')
if tool == 'wrangler':
    assert args[:3] == ['d1','export','kml-hire-db'] and '--remote' in args
    assert os.environ['CLOUDFLARE_API_TOKEN'] == 'synthetic-d1-token'
    assert 'KML_BACKUP_R2_SECRET_ACCESS_KEY' not in os.environ
    shutil.copyfile(os.environ['MOCK_EXPORT'], args[args.index('--output')+1])
else:
    assert 'CLOUDFLARE_API_TOKEN' not in os.environ
    assert os.environ['AWS_SECRET_ACCESS_KEY'] == 'synthetic-r2-secret'
    assert args[args.index('--endpoint-url')+1] == 'https://'+'0'*32+'.r2.cloudflarestorage.com'
    if args[:2] == ['s3api','head-bucket']:
        assert args[args.index('--bucket')+1] == 'synthetic-backup-bucket'
        sys.exit(int(os.getenv('MOCK_BUCKET_UNAVAILABLE', '0')))
    assert args[:2] == ['s3','cp']
    source, target = args[-2:]
    stored = Path(os.environ['MOCK_STORAGE'])
    if target.startswith('s3://synthetic-backup-bucket/kml-hire-db/'):
        assert target.endswith('-19-2.sql.age')
        assert Path(source).read_bytes().startswith(b'age-encryption.org/v1')
        shutil.copyfile(source, stored)
    else:
        assert source.startswith('s3://synthetic-backup-bucket/kml-hire-db/')
        shutil.copyfile(stored, target)
        if os.getenv('MOCK_BAD_READBACK'):
            with open(target, 'ab') as file:
                file.write(b'corruption')
"""


class BackupTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory(prefix="kml-backup-test-")
        self.addCleanup(folder.cleanup)
        self.work = Path(folder.name)
        self.source = self.work / "dummy.sql"
        self.archive = self.work / "stored.age"
        self.trace = self.work / "calls.txt"
        self.identity = self.work / "recovery.key"
        subprocess.run(["age-keygen", "-o", self.identity], check=True, capture_output=True)
        recipient = subprocess.check_output(["age-keygen", "-y", self.identity], text=True).strip()
        for name in ("aws", "wrangler"):
            path = self.work / name
            path.write_text(FAKE_CLOUD)
            path.chmod(0o700)
        self.env = {
            **os.environ, "PATH": str(self.work) + os.pathsep + os.environ["PATH"],
            "CLOUDFLARE_ACCOUNT_ID": "0" * 32, "CLOUDFLARE_API_TOKEN": "synthetic-d1-token",
            "KML_BACKUP_BUCKET": "synthetic-backup-bucket", "KML_BACKUP_AGE_RECIPIENT": recipient,
            "GITHUB_RUN_ID": "19", "GITHUB_RUN_ATTEMPT": "2",
            "KML_BACKUP_R2_ACCESS_KEY_ID": "synthetic-r2-access", "KML_BACKUP_R2_SECRET_ACCESS_KEY": "synthetic-r2-secret",
            "MOCK_CALLS": str(self.trace), "MOCK_STORAGE": str(self.archive), "MOCK_EXPORT": str(self.source),
        }
        stamp = "2026-12-06"
        database = sqlite3.connect(":memory:")
        try:
            database.executescript((ROOT / "schema.sql").read_text())
            database.executescript(f"""
INSERT INTO quotes(id,quote_number,token,customer,hire_type,items_json,subtotal,total,created_at)
 VALUES ('synthetic-quote','KML-0001','synthetic-link','Synthetic hirer','dry','[]',300,300,'{stamp}');
INSERT INTO kml_ledger VALUES(1,'{{"jobs":[]}}',7,'{stamp}');
INSERT INTO invoices VALUES(8,'synthetic-job','{{"total":300}}','{stamp}',NULL);
UPDATE sqlite_sequence SET seq=10 WHERE name='invoices';
INSERT INTO handover_drafts VALUES('return:synthetic-job','{{}}',2,'{stamp}');
INSERT INTO signed_handovers VALUES('synthetic-job','{{}}','{stamp}');
INSERT INTO hire_returns VALUES('synthetic-job','{{}}','{stamp}');
INSERT INTO receipts VALUES(8,'{{}}','{stamp}',NULL);
INSERT INTO kml_cleanup_archives VALUES('synthetic-archive','{stamp}',NULL,'{{}}','[]');
INSERT INTO customers(id,name,email,updated_at) VALUES('00000000-0000-4000-8000-000000000001','Synthetic customer','backup@example.invalid','{stamp}');
INSERT INTO quote_customer_details VALUES('synthetic-quote','00000000-0000-4000-8000-000000000001','Synthetic customer address');
INSERT INTO kml_business_settings VALUES(1,'{{"travelRate":1.5}}',1,'{stamp}');
INSERT INTO kml_excess_reviews VALUES('synthetic-job','approved','','synthetic-operator','operator@example.invalid','{stamp}','{{"amountCents":10000}}','{stamp}');
INSERT INTO kml_correction_requests VALUES('receipt',8,'Synthetic review','{{"number":"RCT-0008"}}','synthetic-finance','finance@example.invalid','{stamp}');
""")
            self.expected = self.read_tables(database)
            self.source.write_text("\n".join(database.iterdump()), encoding="utf-8")
        finally:
            database.close()

    @staticmethod
    def read_tables(db):
        tables = db.execute("""
            SELECT name FROM sqlite_schema
            WHERE type = 'table' AND (name NOT LIKE 'sqlite_%' OR name = 'sqlite_sequence')
        """)
        return {table: db.execute('SELECT * FROM "' + table.replace('"', '""') + '"').fetchall()
                for (table,) in tables}

    def invoke(self, *args, **overrides):
        return subprocess.run([sys.executable, SCRIPT, *args], cwd=ROOT, capture_output=True, text=True,
                              env={**self.env, **overrides}, timeout=30)

    def test_encrypt_upload_download_and_restore_all_original_records(self):
        saved = self.invoke("backup")
        self.assertEqual(saved.returncode, 0, saved.stderr)
        self.assertIn(hashlib.sha256(self.archive.read_bytes()).hexdigest(), saved.stdout)
        self.assertNotIn("Synthetic hirer", saved.stdout)
        self.assertNotIn(b"Synthetic hirer", self.archive.read_bytes())

        target = self.work / "verified.sqlite3"
        result = self.invoke("restore-local", self.archive, self.identity, target)
        self.assertEqual(result.returncode, 0, result.stderr)
        connection = sqlite3.connect(target)
        self.addCleanup(connection.close)
        self.assertEqual(self.read_tables(connection), self.expected)
        next_invoice = connection.execute("INSERT INTO invoices(job_id,payload,created_at) VALUES('second-job','{}','2026-12-06') RETURNING number").fetchone()
        self.assertEqual(next_invoice, (11,))
        self.assertNotEqual(self.invoke("restore-local", self.archive, self.identity, target).returncode, 0)

    def test_invalid_key_or_unavailable_bucket_stops_before_export(self):
        bad_key = self.invoke("backup", KML_BACKUP_AGE_RECIPIENT="age1" + "1" * 58)
        self.assertNotEqual(bad_key.returncode, 0)
        self.assertIn("recipient is invalid", bad_key.stderr)
        self.assertFalse(self.trace.exists())
        bad_bucket = self.invoke("backup", MOCK_BUCKET_UNAVAILABLE="1")
        self.assertNotEqual(bad_bucket.returncode, 0)
        self.assertNotIn("wrangler", self.trace.read_text())
        self.assertFalse(self.archive.exists())

    def test_missing_table_is_rejected_before_upload(self):
        self.source.write_text("CREATE TABLE invoices (number INTEGER PRIMARY KEY AUTOINCREMENT);")
        result = self.invoke("backup")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("missing an expected KML table or column", result.stderr)
        self.assertFalse(self.archive.exists())

    def test_corrupted_readback_and_wrong_restore_key_are_detected(self):
        result = self.invoke("backup", MOCK_BAD_READBACK="1")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("does not match", result.stderr)
        other_key = self.work / "other.key"
        subprocess.run(["age-keygen", "-o", other_key], check=True, capture_output=True)
        target = self.work / "wrong-key.sqlite3"
        self.assertNotEqual(self.invoke("restore-local", self.archive, other_key, target).returncode, 0)
        self.assertFalse(target.exists())
