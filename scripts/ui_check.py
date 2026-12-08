# /// script
# dependencies = ["playwright==1.49.1"]
# ///
"""Drive the live app in headless Chrome with a fake microphone fed from a wav (mono, 48 kHz): profile page renders,
record sentence A4 through the real MediaRecorder path, wait for the take, open My results. Screenshots go to <outdir>.

Usage: EVALS_COOKIE='evals_session=...' uv run scripts/ui_check.py speech-48k.wav /tmp/shots
EVALS_COOKIE is a session cookie for an allowlisted address: sign in once (README, "Testing sign-in") and copy the
Set-Cookie value. Without a session the script only screenshots the sign-in page.
"""
import os, sys, time
from playwright.sync_api import sync_playwright
wav, out = sys.argv[1], sys.argv[2]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True, args=[
        "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-audio-capture={wav}%noloop"])
    ctx = b.new_context(viewport={"width": 390, "height": 844})
    signin = ctx.new_page(); signin.goto("https://evals.hebrish.app/"); signin.wait_for_selector("#sf")
    signin.fill("#email", "not-on-the-list@example.com"); signin.click("#sfbtn"); signin.wait_for_selector("#sfmsg .err")
    print("not approved:", signin.inner_text("#sfmsg")); signin.screenshot(path=f"{out}/0-signin.png", full_page=True); signin.close()
    name, _, value = os.environ["EVALS_COOKIE"].partition("=")
    ctx.add_cookies([{"name": name, "value": value, "domain": "evals.hebrish.app", "path": "/", "secure": True, "httpOnly": True}])
    ctx.grant_permissions(["microphone"])
    pg = ctx.new_page()
    logs = []
    pg.on("console", lambda m: logs.append(m.text))
    pg.on("requestfailed", lambda r: logs.append("FAILED " + r.url[:120]))
    pg.on("response", lambda r: logs.append(f"{r.status} {r.url[:100]}") if "/api/take" in r.url else None)
    pg.goto("https://evals.hebrish.app/#profile")
    pg.wait_for_selector("#pf")
    pg.screenshot(path=f"{out}/1-profile.png", full_page=True)
    pg.goto("https://evals.hebrish.app/#test/A4"); pg.wait_for_selector("#rec")
    pg.screenshot(path=f"{out}/2-card.png")
    pg.click("#rec"); time.sleep(8.5)
    with pg.expect_response(lambda r: "/api/take" in r.url, timeout=120_000) as resp:
        pg.click("#rec")
    print("take response:", resp.value.status, resp.value.headers.get("content-type"))
    pg.wait_for_selector(".pair", timeout=10_000)
    pg.screenshot(path=f"{out}/3-result.png", full_page=True)
    print("result text:", pg.inner_text("#out")[:600])
    pg.goto("https://evals.hebrish.app/#results"); pg.wait_for_selector("table")
    pg.screenshot(path=f"{out}/4-results.png", full_page=True)
    print("console:", logs[-5:])
    b.close()
