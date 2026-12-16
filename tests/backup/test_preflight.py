import io
import json
import unittest
from unittest.mock import patch
from scripts import backup_preflight as check


class Preflight(unittest.TestCase):
    def setUp(self):
        env = dict(
            GITHUB_REF="refs/heads/main",
            GITHUB_EVENT_NAME="workflow_dispatch",
            CLOUDFLARE_ACCOUNT_ID="a" * 32,
            KML_BACKUP_BUCKET="kml-production-backups",
            KML_BACKUP_D1_API_TOKEN="dummy-d1",
            KML_BACKUP_R2_ACCESS_KEY_ID="dummy-id",
            KML_BACKUP_R2_SECRET_ACCESS_KEY="dummy-secret",
        )
        self.enterContext(patch.dict(check.os.environ, env, clear=True))
        self.aws = self.enterContext(patch.object(check.subprocess, "run"))
        self.http = self.enterContext(
            patch.object(check.urllib.request, "build_opener")
        ).return_value.open
        self.enterContext(
            patch.object(
                check.Path,
                "read_text",
                return_value='''[[d1_databases]]
database_name="kml-hire-db"
database_id="12345678-1234-1234-1234-123456789012"''',
            )
        )

    def test_guards(self):
        for key, value in dict(
            GITHUB_EVENT_NAME="schedule",
            GITHUB_REF="refs/heads/test",
            KML_BACKUPS_ENABLED="true",
            KML_BACKUPS_MANUAL_ENABLED="true",
            KML_BACKUP_BUCKET="other",
            KML_BACKUP_D1_API_TOKEN="",
            CLOUDFLARE_ACCOUNT_ID="wrong",
        ).items():
            with self.subTest(key=key), patch.dict(
                check.os.environ, {key: value}
            ), self.assertRaises(ValueError):
                check.check()
        self.http.assert_not_called()
        self.aws.assert_not_called()

    def test_only_metadata(self):
        self.http.return_value = io.StringIO(
            json.dumps(
                dict(
                    success=True,
                    result=dict(
                        name="kml-hire-db", uuid="12345678-1234-1234-1234-123456789012"
                    ),
                )
            )
        )
        check.check()
        self.aws.assert_called_once()
        self.assertEqual(
            self.aws.call_args.args[0][:3], ["aws", "s3api", "head-bucket"]
        )
        self.assertNotIn("dummy-d1", self.aws.call_args.kwargs["env"].values())
        self.http.assert_called_once()
        request = self.http.call_args.args[0]
        self.assertEqual(request.get_method(), "GET")
        self.assertTrue(
            request.full_url.endswith(
                "/d1/database/12345678-1234-1234-1234-123456789012"
            )
        )

    def test_mismatch(self):
        self.http.return_value = io.StringIO(
            '{"success":true,"result":{"name":"wrong"}}'
        )
        with self.assertRaises(ValueError):
            check.check()
