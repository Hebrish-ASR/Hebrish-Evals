// POST /api/take?sentence=<id>: body = the recorded audio (raw bytes; content-type audio/webm, audio/mp4, audio/ogg,
// audio/wav ...). Stores the audio in R2, sends it to Hebrish and Whisper in parallel, scores both, saves and returns
// the result. Audio goes under consented/ only if the tester's profile has training consent at this moment;
// otherwise under audio/, which the bucket's lifecycle rule deletes after 7 days.
import { randomBytes } from "node:crypto";
import { json, requireAccess } from "./_lib/auth.js";
import { presignGet, put, testerId } from "./_lib/r2.js";
import { loadProfile } from "./_lib/profile.js";
import { sentenceById } from "./_lib/sentences.js";
import { hebrish, whisper } from "./_lib/models.js";
import { score } from "./_lib/score.js";

const MAX_BYTES = 4 * 1024 * 1024; // Vercel function bodies are capped at 4.5 MB; ~1 min of phone audio is far less
const EXT = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/x-m4a": "m4a", "audio/aac": "m4a", "audio/ogg": "ogg",
  "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/mpeg": "mp3", "audio/flac": "flac" };
export const SCORING_VERSION = 1;

export async function POST(request) {
  const who = await requireAccess(request);
  if (who instanceof Response) return who;
  const sentence = sentenceById(new URL(request.url).searchParams.get("sentence") || "");
  if (!sentence) return json({ error: "unknown sentence" }, 400);
  const profile = await loadProfile(who.email);
  if (!profile) return json({ error: "fill in your profile first" }, 409);

  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const ext = EXT[type];
  if (!ext) return json({ error: `unsupported audio type: ${type || "none"}` }, 415);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength < 1000) return json({ error: "recording is empty or too short" }, 400);
  if (bytes.byteLength > MAX_BYTES) return json({ error: "recording is too long" }, 413);

  const tid = testerId(who.email);
  const now = new Date();
  const takeId = `${now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}-${sentence.id}-${randomBytes(3).toString("hex")}`;
  const consent = profile.consent === true;
  const audioKey = `${consent ? "consented" : "audio"}/${tid}/${sentence.id}/${takeId}.${ext}`;
  const audio = { bytes, type };
  const filename = `${takeId}.${ext}`;

  const stored = put(audioKey, bytes, type);
  stored.catch(() => {}); // awaited below; this only stops an unhandled-rejection crash meanwhile
  const [h, w] = await Promise.all([
    hebrish(audio, filename),
    whisper(audio, filename, async () => { await stored; return presignGet(audioKey); }),
  ]);
  try { await stored; } catch (e) { return json({ error: `could not store the recording: ${e.message}` }, 502); }
  const models = {
    hebrish: { ...h, score: h.ok ? score(sentence, h.text) : null },
    whisper: { ...w, score: w.ok ? score(sentence, w.text) : null },
  };

  const result = {
    take_id: takeId,
    tester_id: tid,
    email: who.email,
    sentence_id: sentence.id,
    section: sentence.section,
    reference: sentence.text,
    recorded_at: now.toISOString(),
    consent_at_recording: consent,
    audio: { key: audioKey, content_type: type, bytes: bytes.byteLength, retention: consent ? "kept (training consent)" : "deleted after 7 days" },
    profile_snapshot: {
      device: profile.device, mic: profile.mic, mic_description: profile.mic_description,
      first_language: profile.first_language, other_app: profile.other_app,
      user_agent: (request.headers.get("user-agent") || "").slice(0, 300),
    },
    models,
    scoring_version: SCORING_VERSION,
  };
  await put(`results/${tid}/${takeId}.json`, JSON.stringify(result, null, 1), "application/json");
  return json(result);
}
