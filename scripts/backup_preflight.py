"""Review-only diagnostic for a trusted runner. No exports, SQL, uploads or mail."""

import os, re, subprocess, tomllib, json, urllib.request, sys
from pathlib import Path


def value(name, pattern=r"\S+"):
    s = os.environ.get(name, "")
    if not re.fullmatch(pattern, s):
        raise ValueError(name)
    return s


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise ValueError("redirect")


def check():
    if (
        value("GITHUB_REF") != "refs/heads/main"
        or value("GITHUB_EVENT_NAME") != "workflow_dispatch"
    ):
        raise ValueError("manual main only")
    if any(
        os.getenv(k, "").lower() not in ("", "false")
        for k in ("KML_BACKUPS_ENABLED", "KML_BACKUPS_MANUAL_ENABLED")
    ):
        raise ValueError("activation")
    account = value("CLOUDFLARE_ACCOUNT_ID", "[a-fA-F0-9]{32}")
    bucket = value("KML_BACKUP_BUCKET", "kml-production-backups")
    token = value("KML_BACKUP_D1_API_TOKEN")
    env = dict(
        AWS_ACCESS_KEY_ID=value("KML_BACKUP_R2_ACCESS_KEY_ID"),
        AWS_SECRET_ACCESS_KEY=value("KML_BACKUP_R2_SECRET_ACCESS_KEY"),
        AWS_DEFAULT_REGION="auto",
        AWS_CONFIG_FILE=os.devnull,
        AWS_SHARED_CREDENTIALS_FILE=os.devnull,
        AWS_EC2_METADATA_DISABLED="true",
        PATH="/usr/local/bin:/usr/bin:/bin",
    )
    (db,) = tomllib.loads(Path("wrangler.toml").read_text())["d1_databases"]
    ident = db["database_id"]
    if db["database_name"] != "kml-hire-db" or not re.fullmatch(
        "[a-fA-F0-9-]{36}", ident
    ):
        raise ValueError("database")
    subprocess.run(
        [
            "aws",
            "s3api",
            "head-bucket",
            "--bucket",
            bucket,
            "--endpoint-url",
            f"https://{account}.r2.cloudflarestorage.com",
        ],
        env=env,
        check=True,
        timeout=30,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    print("R2 HeadBucket passed")
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{ident}",
        headers={"Authorization": "Bearer " + token},
    )
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=20) as response:
        data = json.load(response)
    if (
        not data["success"]
        or data["result"]["name"] != db["database_name"]
        or data["result"]["uuid"] != ident
    ):
        raise ValueError("identity")
    print("D1 metadata matched. Write and export rights untested.")


if __name__ == "__main__":
    try:
        check()
    except Exception:
        sys.exit("Preflight failed. Check gates, configuration and access privately.")
