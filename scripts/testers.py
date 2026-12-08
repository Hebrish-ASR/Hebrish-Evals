# /// script
# dependencies = ["boto3==1.35.99"]
# ///
"""Manage the Hebrish Evals tester allowlist: R2 object config/allowlist.json in bucket hebrish-evals.

  with-secrets uv run scripts/testers.py add someone@example.com [more@example.com ...]
  with-secrets uv run scripts/testers.py remove someone@example.com
  with-secrets uv run scripts/testers.py list

Takes effect within 30 s (the API caches the list that long); removal also ends that person's session. No email is
sent: tell the tester to open https://evals.hebrish.app and sign in with that address (they get a 6-digit code from
info@hebrish.app). The R2 key comes from 1Password item jfoktd7husfo7v32n6sl45i354 (vault "API Keys & Programmatic",
bucket-scoped), read with `op`, which needs OP_SERVICE_ACCOUNT_TOKEN (with-secrets provides it).
"""
import datetime, json, subprocess, sys
import boto3

ACCOUNT = "81ee9810726226b99b56e4d84ffac020"
BUCKET, KEY = "hebrish-evals", "config/allowlist.json"


def op_field(field):
    return subprocess.check_output(["op", "item", "get", "jfoktd7husfo7v32n6sl45i354", "--vault", "API Keys & Programmatic",
                                    "--fields", field, "--reveal"], text=True).strip()


s3 = boto3.client("s3", endpoint_url=f"https://{ACCOUNT}.r2.cloudflarestorage.com", region_name="auto",
                  aws_access_key_id=op_field("username"), aws_secret_access_key=op_field("credential"))
try:
    data = json.loads(s3.get_object(Bucket=BUCKET, Key=KEY)["Body"].read())
except s3.exceptions.NoSuchKey:
    data = {"emails": []}
emails = [e.lower() for e in data.get("emails", [])]
cmd, args = (sys.argv[1] if len(sys.argv) > 1 else "list"), [a.strip().lower() for a in sys.argv[2:]]
if cmd == "add":
    emails += [a for a in args if a not in emails]
elif cmd == "remove":
    emails = [e for e in emails if e not in args]
elif cmd != "list":
    sys.exit(__doc__)
if cmd != "list":
    data = {"emails": sorted(set(emails)), "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")}
    s3.put_object(Bucket=BUCKET, Key=KEY, Body=json.dumps(data, indent=1).encode(), ContentType="application/json")
print(json.dumps(data, indent=1))
