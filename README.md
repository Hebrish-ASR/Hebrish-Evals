# Hebrish Evals

**https://evals.hebrish.app**: a private web app where approved testers read medical English/Hebrew code-switching
sentences aloud on their phone. Every take is transcribed by **Hebrish** (api.hebrish.app) and by **stock Whisper**,
and both transcripts are scored against the sentence. Built 2026-12-08 (plan approved by Daniel the same day).

The code is public. The tester allowlist (Cloudflare Access), profiles, results and audio are private and live in
Cloudflare (Access + R2 bucket `hebrish-evals`), never in this repo.

## Layout

| Path | What |
|---|---|
| `public/` | Static front end, no build step: `index.html`, `app.js` (hash routes `#profile`, `#test/<id>`, `#results`), `style.css` (hebrish.app palette, IBM Plex Sans) |
| `api/me.js` | `GET` who am I (Access email, admin flag, profile) / `PUT` save profile |
| `api/sentences.js` | `GET` the 20 sentences |
| `api/take.js` | `POST ?sentence=<id>` with raw audio body: store to R2, transcribe with both models in parallel, score, save, return the result |
| `api/results.js` | `GET` the caller's own results |
| `api/export.js` | `GET` all results from all testers as JSON; only emails/ids in `EVALS_ADMINS` (403 otherwise) |
| `api/_lib/` | `auth.js` (Access JWT check), `r2.js` (S3 API via aws4fetch), `models.js`, `score.js`, `profile.js`, `sentences.js` |
| `data/sentences.json` | 20 sentences, 4 sections (A drugs and doses, B tests and procedures, C documents, D clinics and staff), each with its target terms (`kind`: `brand` = `#b[..]`, `hebrew` = romanized Hebrew `#bh[..]`) |
| `scripts/extract_sentences.py` | Rebuilds `data/sentences.json` from `Hebrish-Private-Plugin/.work/medical-test.typ` (private) |
| `scripts/deploy_api.py` | Deploys git HEAD through the Vercel API (stopgap, see Deploys) |
| `scripts/ui_check.py` | Headless Chrome check of the live UI with a fake microphone (see Verification) |
| `test/score.test.mjs` | Scoring tests, plain `node test/score.test.mjs` (no dependencies) |

## Infrastructure (IDs as of 2026-12-08)

| Thing | ID / value |
|---|---|
| Vercel project | `hebrish-evals`, `prj_Jty8puuO60j5nUcPKkA3Jvf2rqPA`, team `team_HsIPpE8e9iBPBLdNxE9JVW46`, region `fra1`, Node 22 |
| Domain | `evals.hebrish.app`: Cloudflare zone `hebrish.app` (`5d321d6927843ff13a7b1659319b6fb7`), DNS record `2a3d6a4346851f1fc837affbf9d92bc3` = A `76.76.21.21`, proxied (same as dash.hebrish.app) |
| Access team | `https://residencejlm.cloudflareaccess.com` (Cloudflare account `81ee9810726226b99b56e4d84ffac020`) |
| Access app (testers) | `d08400bb-7814-48d1-aed3-c7d1d39cb693` "Hebrish Evals (testers)", domain `evals.hebrish.app`, AUD `ef1fdc9ecc14ee298dcce19a4adbdd9488181dc1ecddfb2d5e2e82b36a8b29c9`, login = **email one-time PIN only** (IdP `896a1246-b893-4bbb-9d55-a0a031397da4`), session 720h |
| Policy: testers | `2899d05d-6955-4039-9301-6a38c3f81579` "Testers (email allowlist)", allow, one `email` rule per tester. Initially only Daniel's own address (the allowlist is private: read it from the policy) |
| Policy: e2e service token | `140b17c9-b81a-4b9a-a5f7-c971bfb99f0a` "E2E service token", `non_identity`, service token `47670e12-6cd5-4149-85f9-86af89e7a5e8` (client id `bd52d82806998e14f833c22f339c95d4.access`, expires 2027-12-08). Secret in 1Password `va76bc3sd3v6vuwqxvh2ehotoe` (vault "API Keys & Programmatic") |
| Access app (ACME bypass) | `7dce86d0-38b3-4d73-81c3-dfaa14329a15`, `evals.hebrish.app/.well-known/acme-challenge`, policy `a5a6b4fa-59e3-4c2a-ac11-18ea405ef75c` bypass everyone. **Permanent**: without it Vercel cannot renew the certificate |
| R2 bucket | `hebrish-evals` (WEUR), private, no public domain |

**Every API route calls `requireAccess()` first**, because `*.vercel.app` URLs bypass Cloudflare Access. It verifies the
`Cf-Access-Jwt-Assertion` JWT against the team's JWKS and `CF_ACCESS_AUD`, and fails closed (no config, no token or a bad
token = 401/500). The tester's identity is the JWT `email`; a service token has no email, so its identity is its client
id (`common_name`). Vercel's own deployment protection (`ssoProtection: all_except_custom_domains`) additionally guards
`*.vercel.app`.

### Vercel env vars (production + preview)

| Name | Value / source |
|---|---|
| `CF_ACCESS_TEAM_DOMAIN` | `https://residencejlm.cloudflareaccess.com` |
| `CF_ACCESS_AUD` | AUD of the testers app (above) |
| `EVALS_ADMINS` | comma list allowed to call `/api/export`: Daniel's email plus `bd52d82806998e14f833c22f339c95d4.access` (the e2e service token); read the value in Vercel |
| `R2_ACCOUNT_ID` | `81ee9810726226b99b56e4d84ffac020` |
| `R2_BUCKET` | `hebrish-evals` |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | **Currently the account-wide R2 admin key** (Infisical `R2_ADMIN_ACCESS_KEY_ID` / `R2_ADMIN_SECRET_ACCESS_KEY`). A bucket-scoped key was preferred but could not be minted on 2026-12-08 (see "Open items") |
| `HEBRISH_API_KEY` | 1Password `drceazqs7tpezkxzhp42dhryuy` ("Hebrish API (api.hebrish.app)"), not in Infisical |
| `WHISPER_PROVIDER` | `fal` (see Models) |
| `FAL_KEY` | Infisical `FAL_KEY` |
| `OPENAI_API_KEY` | **not set**; only needed with `WHISPER_PROVIDER=openai` |
| `HEBRISH_API_URL` | optional override, default `https://api.hebrish.app/v1/audio/transcriptions` |

## Adding a tester

Testers are an explicit email allowlist on Access policy `2899d05d-6955-4039-9301-6a38c3f81579` of app
`d08400bb-7814-48d1-aed3-c7d1d39cb693`. Add an `email` rule (a PUT replaces the whole `include` list, so send all
existing emails plus the new one):

```bash
# list current rules
curl -s -H "Authorization: Bearer $CF_TOKEN" \
  https://api.cloudflare.com/client/v4/accounts/81ee9810726226b99b56e4d84ffac020/access/apps/d08400bb-7814-48d1-aed3-c7d1d39cb693/policies/2899d05d-6955-4039-9301-6a38c3f81579
# replace with the full list
curl -s -X PUT -H "Authorization: Bearer $CF_TOKEN" -H "content-type: application/json" \
  https://api.cloudflare.com/client/v4/accounts/81ee9810726226b99b56e4d84ffac020/access/apps/d08400bb-7814-48d1-aed3-c7d1d39cb693/policies/2899d05d-6955-4039-9301-6a38c3f81579 \
  -d '{"name":"Testers (email allowlist)","decision":"allow","precedence":1,
       "include":[{"email":{"email":"<every existing email>"}},{"email":{"email":"new.tester@example.com"}}]}'
```

`CF_TOKEN` = 1Password `yt2fksqe5r2wjnqn5fkw6aigzm` ("Cloudflare Admin Token (agents)", field `credential`). The same is
possible with the gateway tool `cloudflare__access_policy_update` (`app_id`, `policy_id`, same body). Then send the tester
the link https://evals.hebrish.app: they type their email, get a PIN by email, and land on the profile form. Removing a
tester = PUT without their email (their results stay in R2).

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

## End-to-end check with the service token

```bash
ID=bd52d82806998e14f833c22f339c95d4.access
SECRET=$(op item get va76bc3sd3v6vuwqxvh2ehotoe --vault "API Keys & Programmatic" --fields credential --reveal)
H=(-H "CF-Access-Client-Id: $ID" -H "CF-Access-Client-Secret: $SECRET")
curl -s "${H[@]}" -X PUT https://evals.hebrish.app/api/me -H 'content-type: application/json' \
  -d '{"name":"E2E bot","device":"linux","mic":"internal"}'
curl -s "${H[@]}" -X POST 'https://evals.hebrish.app/api/take?sentence=A4' -H 'content-type: audio/webm' --data-binary @a4.webm
curl -s "${H[@]}" https://evals.hebrish.app/api/export | head -c 500
```

The service token's takes are real results under its own `tid`; filter them out of analysis by
`email == "bd52d82806998e14f833c22f339c95d4.access"`.

## Verification, 2026-12-08 (deployment `dpl_34juwC46WBjYHmqkRdAg6mE8tHaR`, commit d8c853b)

Confirmed against the live service:

- `GET https://evals.hebrish.app/` and `/api/export` without credentials: **302** to
  `https://residencejlm.cloudflareaccess.com/cdn-cgi/access/login/evals.hebrish.app?...`.
- `GET https://hebrish-evals.vercel.app/api/me` (Access bypassed): **401** `{"error":"unauthenticated"}` from
  `requireAccess()`; with a forged `cf-access-jwt-assertion`: **401** `invalid_access_token`. Per-deployment URLs
  (`hebrish-evals-<hash>-danielrosehil.vercel.app`) answer "Protected by Vercel Authentication".
- `/.well-known/acme-challenge/x`: 404 from Vercel (not an Access redirect), so certificate renewal can reach Vercel.
- Service-token e2e: profile save, take `A4` as webm/opus (TTS clip of the sentence, Gemini TTS voice Charon) ->
  Hebrish `Take Nurofen for 400 mg with food, and Dexamol if the fever goes above 38.5.` (Sabich v6.2, WER 7.1%, terms
  2/2, ~2 s); Whisper large-v3 (fal) `Take Neurofin 400 mg with food and Dexamol ...` (WER 7.1%, terms 1/2, ~1.4 s).
  Fragmented MP4/AAC (what iOS Safari's MediaRecorder produces) also transcribed by both. Consent on -> audio under
  `consented/`; consent off again -> next take under `audio/`, `credit_as` cleared, `consent_log` has 3 entries.
  `/api/results`, `/api/export` (admin) and unknown sentence (400) behave as documented.
- Real browser path: headless Chrome with a fake microphone (`scripts/ui_check.py`) recorded A4 through MediaRecorder,
  got 200 from `/api/take` and rendered both transcripts with hit/miss chips; My results rendered per section.
- R2 lifecycle rule read back from both APIs (see Storage).

Not verified: recording on a real iPhone (Safari) or Android phone; a human Access login with an email PIN; R2
actually deleting a 7-day-old object (first test objects under `audio/` were written 2026-12-08 ~11:28 UTC and should be
gone by about 2026-12-16).

## Open items

- Bucket-scoped R2 key: on 2026-12-08 every route to mint one failed: account-token creation (`POST /accounts/<acct>/tokens`)
  returned 9109 Unauthorized with the agents admin token, the gateway `cloudflare-mcp` tokens (`CLOUDFLARE_API_TOKEN`,
  `R2_API_TOKEN`) and "Cloudflare API Token Mgmt"; user-token creation with the latter returned 12144 "no more than 50
  tokens". Freeing a user-token slot (or granting "Account API Tokens Write") allows minting one with permission groups
  `2efd5506f9c8494dacb1fa10a3e7d5b6` + `6a018a9f2fc74eb6b293b0c548f38b39` on
  `com.cloudflare.edge.r2.bucket.81ee9810726226b99b56e4d84ffac020_default_hebrish-evals` (S3 key id = token id,
  secret = sha256(token value)); then replace the two `R2_*_KEY*` env vars.
- OpenAI credit, if Whisper should be `whisper-1` as planned.
- Recording on a real iPhone (Safari, `audio/mp4`) and a real Android phone is untested.
- No dashboard yet; `/api/export` is the data feed.
