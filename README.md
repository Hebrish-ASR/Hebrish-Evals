# Hebrish Evals

**https://evals.hebrish.app**: a private web app where approved testers read medical English/Hebrew code-switching
sentences aloud on their phone. Every take is transcribed by **Hebrish** (api.hebrish.app) and by **stock Whisper**,
and both transcripts are scored against the sentence. Built 2026-12-08 (plan approved by Daniel the same day).

The code is public. The tester allowlist, profiles, results and audio are private and live in the R2 bucket
`hebrish-evals`, never in this repo.

## Layout

| Path | What |
|---|---|
| `public/` | Static front end, no build step: `index.html`, `app.js` (hash routes `#profile`, `#test/<id>`, `#results`), `style.css` (hebrish.app palette, IBM Plex Sans) |
| `api/auth/start.js`, `verify.js`, `logout.js` | Sign-in: email a 6-digit code to an approved address, check it and set the session cookie, sign out |
| `api/me.js` | `GET` who am I (email, admin flag, profile) / `PUT` save profile |
| `api/sentences.js` | `GET` the 20 sentences |
| `api/take.js` | `POST ?sentence=<id>` with raw audio body: store to R2, transcribe with both models in parallel, score, save, return the result |
| `api/results.js` | `GET` the caller's own results |
| `api/export.js` | `GET` all results from all testers as JSON; only emails/ids in `EVALS_ADMINS` (403 otherwise) |
| `api/_lib/` | `auth.js` (codes, session cookie, allowlist, `requireUser()`), `r2.js` (S3 API via aws4fetch), `models.js`, `score.js`, `profile.js`, `sentences.js` |
| `data/sentences.json` | 20 sentences, 4 sections (A drugs and doses, B tests and procedures, C documents, D clinics and staff), each with its target terms (`kind`: `brand` = `#b[..]`, `hebrew` = romanized Hebrew `#bh[..]`) |
| `scripts/extract_sentences.py` | Rebuilds `data/sentences.json` from `Hebrish-Private-Plugin/.work/medical-test.typ` (private) |
| `scripts/testers.py` | Add/remove/list testers (the allowlist) |
| `scripts/deploy_api.py` | Deploys git HEAD through the Vercel API (stopgap, see Deploys) |
| `scripts/ui_check.py` | Headless Chrome check of the live UI with a fake microphone (see Verification) |
| `test/score.test.mjs` | Scoring tests, plain `node test/score.test.mjs` (no dependencies) |

## Infrastructure (IDs as of 2026-12-08)

| Thing | ID / value |
|---|---|
| Vercel project | `hebrish-evals`, `prj_Jty8puuO60j5nUcPKkA3Jvf2rqPA`, team `team_HsIPpE8e9iBPBLdNxE9JVW46`, region `fra1`, Node 22 |
| Domain | `evals.hebrish.app`: Cloudflare zone `hebrish.app` (`5d321d6927843ff13a7b1659319b6fb7`), DNS record `2a3d6a4346851f1fc837affbf9d92bc3` = A `76.76.21.21`, proxied (same as dash.hebrish.app). No Cloudflare Access app any more |
| R2 bucket | `hebrish-evals` (WEUR, account `81ee9810726226b99b56e4d84ffac020`), private, no public domain |
| R2 key (app) | bucket-scoped: Cloudflare user token `278f4aba02114add29aee12958dd35fa` "R2 hebrish-evals (Vercel evals.hebrish.app)", Bucket Item Read + Write on `hebrish-evals` only (listing other buckets is denied). 1Password `jfoktd7husfo7v32n6sl45i354` (vault "API Keys & Programmatic"): Access Key ID, Secret Access Key, token value |
| Session secret | 1Password `wdezsng4ihyixwujgbkqqwchmu` "Hebrish Evals SESSION_SECRET". Rotating it signs everyone out |
| Sign-in mail | Resend account of hebrish.app (send-only key; 1Password `xducvireme4o4lu26b77lbyyzu`, vault "Daniel - Personal", field `API Key`; same key as gateway `resend-hebrish`), from `Hebrish Evals <info@hebrish.app>` |

## Sign-in (since 2026-12-08)

Cloudflare Access was in front for the first few hours of 2026-12-08; Daniel asked for app-level sign-in instead. Options
were Clerk (the hebrish.app instance used by train/admin/label.hebrish.app) or an emailed code. **Chosen: our own emailed
one-time code** (Resend from info@hebrish.app + HMAC-signed cookie), because the Clerk instance's sign-up mode is
`restricted` (every tester would also need a Clerk user created in a shared production instance), and Clerk's own
screens would answer an unknown address with "couldn't find your account" instead of our approved-list message. The
emailed code needs no third-party account, keeps the allowlist entirely in the app, and the not-approved message is ours.

- `POST /api/auth/start {email}`: address not on the allowlist -> 403 with exactly "You must be on the approved list to
  use this interface. To ask for access, email feedback@hebrish.app." (the sign-in page shows the same line up front;
  nothing else is revealed, no email is sent). On the list -> a 6-digit code (crypto `randomInt`) is emailed; only its
  HMAC is stored, at `auth/codes/<hmac(email)>.json` in R2. Rate limits: one code per minute and 5 per hour per address.
- `POST /api/auth/verify {email, code}`: code valid 10 minutes, 5 wrong tries per code, single use. Success sets cookie
  `evals_session` = base64url `{"e": email, "exp": ms}` + `.` + HMAC-SHA256(SESSION_SECRET, `session|<body>`);
  `HttpOnly; Secure; SameSite=Lax`, 30 days.
- **Every API route calls `requireUser()` first** (also needed because `*.vercel.app` serves the same functions): no or
  bad cookie -> 401, expired -> 401, email no longer on the allowlist -> 403 (so removing a tester takes effect within
  the 30 s allowlist cache, even mid-session). `/api/export` additionally requires `EVALS_ADMINS` (Daniel only) -> 403.
- Allowlist: R2 object `config/allowlist.json` `{"emails": [...], "updated_at": ...}`.

### Vercel env vars (production + preview)

| Name | Value / source |
|---|---|
| `SESSION_SECRET` | 1Password `wdezsng4ihyixwujgbkqqwchmu` (64 chars) |
| `RESEND_API_KEY` | hebrish.app Resend send-only key (above) |
| `MAIL_FROM` | `Hebrish Evals <info@hebrish.app>` |
| `EVALS_ADMINS` | Daniel's email only (read the value in Vercel); allowed to call `/api/export` |
| `R2_ACCOUNT_ID` | `81ee9810726226b99b56e4d84ffac020` |
| `R2_BUCKET` | `hebrish-evals` |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | bucket-scoped key, 1Password `jfoktd7husfo7v32n6sl45i354` (since 2026-12-08 ~11:40 UTC; before that the account-wide `R2_ADMIN_*` key) |
| `HEBRISH_API_KEY` | 1Password `drceazqs7tpezkxzhp42dhryuy` ("Hebrish API (api.hebrish.app)"), not in Infisical |
| `WHISPER_PROVIDER` | `fal` (see Models) |
| `FAL_KEY` | Infisical `FAL_KEY` |
| `OPENAI_API_KEY` | **not set**; only needed with `WHISPER_PROVIDER=openai` |
| `HEBRISH_API_URL` | optional override, default `https://api.hebrish.app/v1/audio/transcriptions` |

## Adding a tester

One command (from this repo; `with-secrets` supplies the 1Password service account the script reads the R2 key with):

```bash
with-secrets uv run scripts/testers.py add new.tester@example.com
```

`remove <email>` and `list` work the same way. No email is sent by this: tell the tester to open
https://evals.hebrish.app, enter that address and type the 6-digit code they receive from info@hebrish.app.
Removing a tester locks them out within 30 s; their results stay in R2.

## Tester flow

1. **Profile** (first visit, editable under Profile): name, gender, first language, where they grew up, time in Israel,
   device (Android / iOS / Windows / Linux), microphone (Internal / Other + description), optional other voice typing
   app, **training consent** (checkbox, off by default) and, only if ticked, how they want to be credited. Saved to
   `profiles/<tid>.json` with a `consent_log` of every change.
2. **Test**: one sentence card at a time, target terms in bold (romanized Hebrew also italic). Tap Record, tap Stop; the
   take uploads and both transcripts come back side by side with WER, time taken, and each target term as a hit/miss chip
   (hits are also highlighted in the transcript). Re-take any time; the sentence strip at the top jumps anywhere.
   Recording uses MediaRecorder: `audio/webm;codecs=opus` where supported (Chrome, Firefox, Android), else `audio/mp4`
   (iOS Safari), else the browser default. Takes stop automatically at 60 s.
3. **My results**: latest take per sentence, per section and overall, per model: pooled WER and terms hit.

## Storage and the privacy promise

The start page promises: recordings used for internal testing and benchmarking; deleted automatically after 7 days;
not used for training unless the tester opts in (off by default); opted-in testers can say how to be credited; don't
dictate real patient details. This is enforced, not just stated:

| Prefix | Contents | Retention |
|---|---|---|
| `audio/<tid>/<sentence>/<take>.<ext>` | audio of takes recorded **without** consent | R2 lifecycle rule `delete-audio-after-7-days` (prefix `audio/`, Age 604800 s) deletes it |
| `consented/<tid>/<sentence>/<take>.<ext>` | audio of takes recorded **with** consent | kept |
| `results/<tid>/<take>.json` | transcripts, scores, consent flag, device/mic snapshot, audio key; no audio | kept |
| `profiles/<tid>.json` | profile | kept |

`tid` = first 16 hex chars of sha256(lowercased email). The prefix is decided per take from the profile **at that
moment**, so withdrawing consent sends every later take to `audio/`. Audio already under `consented/` stays (the UI
says so). A second rule, `abort-incomplete-multipart`, clears unfinished multipart uploads after 1 day.

Verified 2026-12-08 by reading the configuration back from both the Cloudflare API
(`GET /accounts/<acct>/r2/buckets/hebrish-evals/lifecycle`) and the S3 API (`get-bucket-lifecycle-configuration`:
`Expiration.Days = 7`, `Filter.Prefix = audio/`, `Status = Enabled`). Not yet observed: an object actually disappearing
(R2 applies lifecycle rules asynchronously, typically within 24 h of expiry).

## Models

- **Hebrish**: `POST https://api.hebrish.app/v1/audio/transcriptions` (Hebrish-ASR/Server on residencevps, CPU),
  `response_format=verbose_json`, `cleanup=false` (raw ASR, not the optional LLM clean-up). The answering model name
  (e.g. `Sabich v6.2`) is stored in `models.hebrish.detail.server_model`. Accepts webm/opus and m4a (ffmpeg).
- **Whisper**, stock (no prompt), `language=en`. `WHISPER_PROVIDER`:
  - `openai`: OpenAI `whisper-1` (Whisper large-v2 behind OpenAI's API), `OPENAI_API_KEY`. The plan's choice.
  - `fal` (**live since 2026-12-08**): fal.ai `fal-ai/whisper`, version 3 (Whisper large-v3), `FAL_KEY`. fal fetches the
    audio from a 10-minute presigned R2 URL. Used because on 2026-12-08 every OpenAI key at hand failed: Infisical
    `OPENAI_API_KEY` returned 401, and the two 1Password keys that authenticate (`ywlawuopno546tsyoxrbd2hahq`,
    `3vl6debsozfgtvjjnxuj7dxmce`) returned `insufficient_quota` / `credit_balance_exhausted`.
    The answering model is recorded per take in `models.whisper.model`, so results from the two providers can be told
    apart. To switch: set `OPENAI_API_KEY` and `WHISPER_PROVIDER=openai` in Vercel and redeploy.

## Scoring (`api/_lib/score.js`, `scoring_version: 1`)

Reference and transcript are normalised identically: NFKC, lowercase, punctuation stripped (decimal points kept,
apostrophes dropped, hyphens become spaces), digits split from letters (`500mg` -> `500 mg`), units unified
(`milligrams` -> `mg`, `millilitres` -> `ml`, `mcg`/`µg` -> `micrograms`), number words converted to digits
(`five hundred` -> `500`, `thirty eight point five` -> `38.5`, `two hundred and fifty` -> `250`).

- **WER** = word-level Levenshtein (sub + del + ins) / reference words. The results page pools errors over words.
- **Term hit** = the term's normalised tokens appear contiguously in the normalised transcript; multi-word terms also
  count when joined (`beitmerkachat`).

Limitations (known, accepted for v1): no spelling-variant tolerance for romanized Hebrew (`chisun` vs `hisun`,
`kupa` vs `kupah`, `tzilum` vs `tsilum` are misses), so term scores are strict; Hebrew script in a transcript is never a
hit; number handling covers cardinals and "point" decimals only (no ordinals, no "half"); a term that appears twice in
a sentence only needs one match; WER counts brand-name misspellings as full substitutions.

## Deploys

Vercel builds remotely; nothing is built on the laptop (Daniel's rule). **The Vercel GitHub app is not installed on
the Hebrish-ASR org** (as of 2026-12-08; only on Daniel's personal account), so the project could not be git-linked and a
push does **not** deploy yet. Until it is: commit, push, then

```bash
VERCEL_TOKEN=$(op item get hvdmffm5cf5ffmpeddn7hqoxrq --vault "API Keys & Programmatic" --fields password --reveal) \
  uv run --no-project scripts/deploy_api.py
```

To switch to deploy-on-push: install https://github.com/apps/vercel on the Hebrish-ASR org (this repo at least), then
`POST https://api.vercel.com/v9/projects/prj_Jty8puuO60j5nUcPKkA3Jvf2rqPA/link?teamId=team_HsIPpE8e9iBPBLdNxE9JVW46`
with `{"type":"github","repo":"Hebrish-ASR/Hebrish-Evals","productionBranch":"main"}`, and delete `scripts/deploy_api.py`.

## Verification, 2026-12-08

First version (Cloudflare Access, deployment `dpl_34juwC46WBjYHmqkRdAg6mE8tHaR`): Access login redirect, JWT check on
`*.vercel.app`, and end-to-end takes all confirmed; superseded the same day.

Current version (emailed code, deployment `dpl_CVTG5VZHqSRgsvP4KSxJUtzUZZbX` and later), confirmed against
https://evals.hebrish.app:

- No cookie: `/api/me`, `/api/sentences`, `/api/results`, `/api/export`, `POST /api/take` -> 401
  `{"error":"unauthenticated"}`; same on `https://hebrish-evals.vercel.app/api/export`. Forged cookie -> 401.
- A correctly signed session for an address not on the allowlist -> 403 `not_approved` with the approved-list message;
  `POST /api/auth/start` for such an address -> the same 403 message (and the sign-in page shows it, headless Chrome).
- Full sign-in for an allowlisted address (Resend's test sink `delivered@resend.dev`, added and then removed):
  `/api/auth/start` -> 200 and Resend accepted the email; a second request at once -> 429 `too_soon`; 5 wrong codes ->
  400, the 6th -> 429 `too_many`. With a fresh code (recovered from its stored HMAC with SESSION_SECRET, since the sink
  inbox can't be read) `/api/auth/verify` -> 200 + `Set-Cookie: evals_session=...; HttpOnly; Secure; SameSite=Lax;
  Max-Age=2592000`; reusing the code -> 400. The cookie then worked on `/api/me`; `/api/export` -> 403 (not admin).
- End-to-end take with that session (A4, webm/opus): audio at `audio/44d56cbf87c619a0/A4/...webm` written with the
  bucket-scoped key; Hebrish (Sabich v6.2) WER 7.1%, terms 2/2; Whisper large-v3 (fal) WER 7.1%, terms 1/2. Also through
  the real MediaRecorder path in headless Chrome with a fake microphone (`scripts/ui_check.py`).
- After `testers.py remove`, the same cookie -> 403 `not_approved` within 30 s.
- R2 lifecycle rule read back from both APIs (see Storage).

Testing sign-in yourself without a real inbox: add `delivered@resend.dev`, request a code, recover it from the HMAC in
`auth/codes/` (needs SESSION_SECRET), verify, then remove the address again.

Not verified: a real tester receiving the code email in their inbox (Resend accepted the send; deliverability to e.g.
Gmail not observed); recording on a real iPhone (Safari) or Android phone; R2 actually deleting a 7-day-old object
(first test objects under `audio/` were written 2026-12-08 ~11:28 UTC and should be gone by about 2026-12-16).

## Open items

- OpenAI credit, if Whisper should be `whisper-1` as planned.
- Recording on a real iPhone (Safari, `audio/mp4`) and a real Android phone is untested.
- Test results from the build day are in R2 under testers `60047558d84afb46` (old Access service token
  `bd52d82806998e14f833c22f339c95d4.access`, revoked) and `44d56cbf87c619a0` (`delivered@resend.dev`); filter them out of
  analysis by those `tester_id`s.
- No dashboard yet; `/api/export` is the data feed.
