// The two models every take is sent to, in parallel. Each returns {model, ok, text, ms, detail?, error?}; one failing
// does not stop the other.
//
// Hebrish: https://api.hebrish.app (Hebrish-ASR/Server, OpenAI-compatible, CPU on a VPS; bearer HEBRISH_API_KEY).
//   cleanup=false so the raw ASR output is scored, not the optional LLM clean-up.
// Whisper, stock, language "en", no prompt. WHISPER_PROVIDER picks where it runs:
//   "openai" (default): OpenAI whisper-1 (= Whisper large-v2), bearer OPENAI_API_KEY.
//   "fal": fal.ai fal-ai/whisper (Whisper large-v3), header "Authorization: Key FAL_KEY"; fal fetches the audio
//          from a short-lived presigned R2 URL (it rejects data: URLs).
// Production ran on "fal" from 2026-12-08 because every OpenAI key available then was out of credit (README).

const HEBRISH_URL = process.env.HEBRISH_API_URL || "https://api.hebrish.app/v1/audio/transcriptions";

async function call(model, fn, timeoutMs) {
  const t0 = Date.now();
  try {
    const { text, detail } = await fn(AbortSignal.timeout(timeoutMs));
    return { model, ok: true, text: String(text || "").trim(), ms: Date.now() - t0, ...(detail ? { detail } : {}) };
  } catch (e) {
    return { model, ok: false, text: "", ms: Date.now() - t0, error: String(e.message || e).slice(0, 300) };
  }
}

function form(audio, filename, fields) {
  const f = new FormData();
  f.append("file", new Blob([audio.bytes], { type: audio.type }), filename);
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
}

async function post(url, key, body, signal) {
  const r = await fetch(url, { method: "POST", headers: { authorization: `Bearer ${key}` }, body, signal });
  const raw = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${raw.slice(0, 200)}`);
  return JSON.parse(raw);
}

export function hebrish(audio, filename) {
  return call("hebrish", async (signal) => {
    const d = await post(HEBRISH_URL, process.env.HEBRISH_API_KEY, form(audio, filename, { response_format: "verbose_json", cleanup: "false" }), signal);
    return { text: d.text, detail: { server_model: d.model ?? null, duration: d.duration ?? null, processing_s: d.processing_s ?? null } };
  }, 90_000);
}

export function whisper(audio, filename, audioUrl) {
  if ((process.env.WHISPER_PROVIDER || "openai") === "fal") {
    return call("whisper-large-v3 (fal)", async (signal) => {
      const r = await fetch("https://fal.run/fal-ai/whisper", {
        method: "POST", signal,
        headers: { authorization: `Key ${process.env.FAL_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({ audio_url: await audioUrl(), task: "transcribe", language: "en", chunk_level: "none", version: "3" }),
      });
      const raw = await r.text();
      if (!r.ok) throw new Error(`${r.status} ${raw.slice(0, 200)}`);
      return { text: JSON.parse(raw).text };
    }, 90_000);
  }
  return call("whisper-1", async (signal) => {
    const d = await post("https://api.openai.com/v1/audio/transcriptions", process.env.OPENAI_API_KEY,
      form(audio, filename, { model: "whisper-1", language: "en", response_format: "json" }), signal);
    return { text: d.text };
  }, 60_000);
}
