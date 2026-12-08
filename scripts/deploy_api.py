"""Deploy the committed tree (git HEAD) to Vercel project hebrish-evals through the REST API.

Stopgap while the Vercel GitHub app is not installed on the Hebrish-ASR org (see README, "Deploys"). Nothing is
built locally: the files are uploaded and Vercel installs dependencies and builds the functions remotely, exactly as
a git-triggered deployment would.

Usage (token from 1Password item hvdmffm5cf5ffmpeddn7hqoxrq, "Vercel API For Daniel Desktop", field password):
  VERCEL_TOKEN=... uv run --no-project scripts/deploy_api.py
Prints the deployment id and url, then polls until READY or ERROR.
"""
import base64, json, os, subprocess, sys, time, urllib.request

TEAM = "team_HsIPpE8e9iBPBLdNxE9JVW46"
PROJECT = "prj_Jty8puuO60j5nUcPKkA3Jvf2rqPA"
TOKEN = os.environ["VERCEL_TOKEN"]
root = subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip()
sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True, cwd=root).strip()
msg = subprocess.check_output(["git", "log", "-1", "--format=%s"], text=True, cwd=root).strip()
files = []
for path in subprocess.check_output(["git", "ls-files"], text=True, cwd=root).split():
    data = subprocess.check_output(["git", "show", f"HEAD:{path}"], cwd=root)
    files.append({"file": path, "data": base64.b64encode(data).decode(), "encoding": "base64"})


def call(method, url, body=None):
    req = urllib.request.Request(url, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"Authorization": f"Bearer {TOKEN}", "content-type": "application/json"})
    with urllib.request.urlopen(req) as r:
        return json.load(r)


d = call("POST", f"https://api.vercel.com/v13/deployments?teamId={TEAM}&skipAutoDetectionConfirmation=1", {
    "name": "hebrish-evals", "project": PROJECT, "target": "production", "files": files,
    "meta": {"githubCommitSha": sha, "githubCommitMessage": msg, "source": "scripts/deploy_api.py"},
})
print(d["id"], d["url"], file=sys.stderr)
while True:
    time.sleep(5)
    s = call("GET", f"https://api.vercel.com/v13/deployments/{d['id']}?teamId={TEAM}")
    if s["readyState"] in ("READY", "ERROR", "CANCELED"):
        print(json.dumps({"id": d["id"], "url": s["url"], "state": s["readyState"], "sha": sha, "alias": s.get("alias")}))
        break
