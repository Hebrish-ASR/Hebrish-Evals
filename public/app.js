// Hebrish Evals front end: profile, one-sentence-at-a-time recorder, results. No build step; hash routes
// #profile, #test[/<sentence id>], #results.
const $app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (v) => (v == null ? "–" : `${(v * 100).toFixed(1)}%`);
const state = { me: null, sentences: [], takes: [], lastResult: {} };

async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: "same-origin", ...opts });
  const type = r.headers.get("content-type") || "";
  if (!type.includes("application/json")) throw new Error(`request failed (${r.status})`);
  const d = await r.json();
  if (!r.ok) {
    const e = new Error(d.message || (r.status === 401 ? "Your session has ended. Reload the page to sign in again." : d.error || `request failed (${r.status})`));
    e.status = r.status; e.code = d.error;
    throw e;
  }
  return d;
}

const NOT_APPROVED = "You must be on the approved list to use this interface. To ask for access, email feedback@hebrish.app.";

/* ---------- sign-in (emailed 6-digit code) ---------- */
function signInView(notice) {
  document.querySelector("header nav").hidden = true;
  $app.innerHTML = `<section class="card">
    <h1>Sign in</h1>
    <p><b>You must be on the approved list to use this interface.</b> To ask for access, email <a href="mailto:feedback@hebrish.app">feedback@hebrish.app</a>.</p>
    ${notice ? err(notice) : ""}
    <form id="sf">
      <label for="email">Your email</label>
      <input type="text" id="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" required>
      <div id="codebox" hidden><label for="code">6-digit code from the email</label>
        <input type="text" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*"></div>
      <div id="sfmsg"></div>
      <div class="btns"><button class="btn" type="submit" id="sfbtn">Email me a code</button>
        <button class="btn ghost" type="button" id="again" hidden>Send a new code</button></div>
    </form></section>${document.getElementById("t-privacy").innerHTML}`;
  const f = document.getElementById("sf"), msg = document.getElementById("sfmsg"), btn = document.getElementById("sfbtn");
  let stage = "email";
  const send = async () => {
    msg.innerHTML = ""; btn.disabled = true;
    try {
      const d = await api("/api/auth/start", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: f.email.value }) });
      stage = "code"; f.email.readOnly = true;
      document.getElementById("codebox").hidden = false; document.getElementById("again").hidden = false;
      btn.textContent = "Sign in"; msg.innerHTML = `<p class="muted">${esc(d.message)}</p>`; f.code.focus();
    } catch (x) { msg.innerHTML = err(x.code === "not_approved" ? NOT_APPROVED : x.message); }
    btn.disabled = false;
  };
  document.getElementById("again").onclick = send;
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (stage === "email") return send();
    msg.innerHTML = ""; btn.disabled = true;
    try {
      await api("/api/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: f.email.value, code: f.code.value }) });
      location.hash = ""; location.reload();
    } catch (x) { msg.innerHTML = err(x.code === "not_approved" ? NOT_APPROVED : x.message); btn.disabled = false; }
  };
}

function err(msg) { return `<div class="err">${esc(msg)}</div>`; }

/* ---------- profile ---------- */
function profileView(first) {
  const p = state.me.profile || {};
  const opt = (list, v) => list.map(([k, l]) => `<option value="${k}"${v === k ? " selected" : ""}>${l}</option>`).join("");
  $app.innerHTML = `${document.getElementById("t-privacy").innerHTML}
  <form class="card" id="pf">
    <h2 style="margin-top:0">${first ? "About you" : "Your profile"}</h2>
    <p class="muted small">Signed in as ${esc(state.me.email)}. This helps us read the results by accent and device.</p>
    <label for="name">Name</label><input type="text" id="name" required value="${esc(p.name)}" autocomplete="name">
    <div class="row">
      <div><label for="gender">Gender</label><input type="text" id="gender" value="${esc(p.gender)}" placeholder="optional"></div>
      <div><label for="time_in_israel">Time in Israel</label><input type="text" id="time_in_israel" value="${esc(p.time_in_israel)}" placeholder="e.g. 8 years, born here"></div>
    </div>
    <div class="row">
      <div><label for="first_language">First language</label><input type="text" id="first_language" value="${esc(p.first_language)}" placeholder="e.g. English"></div>
      <div><label for="grew_up">Where you grew up</label><input type="text" id="grew_up" value="${esc(p.grew_up)}" placeholder="e.g. Cork, Ireland"></div>
    </div>
    <div class="row">
      <div><label for="device">Device you are recording on</label><select id="device" required><option value="">Choose…</option>${opt([["android", "Android"], ["ios", "iPhone / iPad (iOS)"], ["windows", "Windows"], ["linux", "Linux"]], p.device)}</select></div>
      <div><label for="mic">Microphone</label><select id="mic" required>${opt([["internal", "Internal (the device's own)"], ["other", "Other"]], p.mic || "internal")}</select></div>
    </div>
    <div id="micd"${p.mic === "other" ? "" : " hidden"}><label for="mic_description">Which microphone?</label><input type="text" id="mic_description" value="${esc(p.mic_description)}" placeholder="e.g. AirPods Pro, Jabra Evolve2 headset"></div>
    <label for="other_app">Other voice typing app you use <span class="muted">(optional)</span></label><input type="text" id="other_app" value="${esc(p.other_app)}" placeholder="e.g. Gboard voice typing, Wispr Flow">
    <label class="check" style="margin-top:18px"><input type="checkbox" id="consent"${p.consent ? " checked" : ""}><span><b>Training consent.</b> I agree that my recordings may be kept and used for incremental training to improve Hebrish. Off by default; without it, recordings are deleted after 7 days.</span></label>
    <div id="credit"${p.consent ? "" : " hidden"}><label for="credit_as">How would you like to be credited as a contributor?</label><input type="text" id="credit_as" value="${esc(p.credit_as)}" placeholder="e.g. your name, a handle, or anonymous"></div>
    <div id="pferr"></div>
    <div class="btns"><button class="btn" type="submit">${first ? "Save and start" : "Save"}</button></div>
  </form>`;
  const f = document.getElementById("pf");
  f.mic.onchange = () => { document.getElementById("micd").hidden = f.mic.value !== "other"; };
  f.consent.onchange = () => { document.getElementById("credit").hidden = !f.consent.checked; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(["name", "gender", "first_language", "grew_up", "time_in_israel", "device", "mic", "mic_description", "other_app", "credit_as"].map((k) => [k, f[k].value]));
    body.consent = f.consent.checked;
    const btn = f.querySelector("button"); btn.disabled = true;
    try {
      const d = await api("/api/me", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      state.me.profile = d.profile;
      location.hash = "#test";
    } catch (x) { document.getElementById("pferr").innerHTML = err(x.message); btn.disabled = false; }
  };
}

/* ---------- test ---------- */
function sentenceHtml(s) {
  let html = esc(s.text);
  for (const t of [...s.terms].sort((a, b) => b.term.length - a.term.length)) {
    const re = new RegExp(`(^|[^\\w>])(${esc(t.term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\w<])`);
    html = html.replace(re, `$1<b class="${t.kind === "hebrew" ? "he" : ""}">$2</b>`);
  }
  return html;
}

function highlight(text, terms) {
  // Mark the target terms the model got (case-insensitive, hyphen/space tolerant) in its raw transcript.
  let html = esc(text);
  for (const t of terms.filter((x) => x.hit)) {
    const pat = esc(t.term).split(/[\s-]+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s-]*");
    html = html.replace(new RegExp(`(${pat})`, "i"), '<mark class="hit">$1</mark>');
  }
  return html;
}

function modelCard(label, m) {
  if (!m) return "";
  if (!m.ok) return `<div class="model"><h3>${label}</h3>${err(`No transcript: ${m.error}`)}</div>`;
  const s = m.score;
  const which = m.detail?.server_model || m.model;
  return `<div class="model"><h3><span>${label} <span class="muted small">${esc(which)}</span></span> <span class="wer">WER ${pct(s.wer)} · ${(m.ms / 1000).toFixed(1)} s</span></h3>
    <div class="tx">${highlight(m.text, s.terms) || '<span class="muted">(empty)</span>'}</div>
    <div class="chips">${s.terms.map((t) => `<span class="chip ${t.hit ? "hit" : "miss"}" title="${t.hit ? "got it" : "missed"}">${esc(t.term)}</span>`).join("")}</div>
    <p class="muted small" style="margin:8px 0 0">Terms ${s.term_hits}/${s.term_total}</p></div>`;
}

function resultHtml(r) {
  return `<div class="pair">${modelCard("Hebrish", r.models.hebrish)}${modelCard("Whisper", r.models.whisper)}</div>
    <p class="muted small">Recorded ${new Date(r.recorded_at).toLocaleString()} · audio ${r.consent_at_recording ? "kept (you opted in to training)" : "deleted after 7 days"}.</p>`;
}

let rec = null; // {mr, stream, chunks, t0, timer}

function pickMime() {
  if (!window.MediaRecorder) return null;
  for (const t of ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus", "audio/aac"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return ""; // let the browser choose
}

function testView(id) {
  const S = state.sentences;
  const i = Math.max(0, S.findIndex((s) => s.id === id));
  const s = S[i];
  const done = new Set(state.takes.map((t) => t.sentence_id));
  const last = state.lastResult[s.id] || state.takes.find((t) => t.sentence_id === s.id);
  $app.innerHTML = `
  <div class="dots">${S.map((x) => `<a href="#test/${x.id}" class="${x.id === s.id ? "cur" : done.has(x.id) ? "done" : ""}">${x.id}</a>`).join("")}</div>
  <section class="card">
    <div class="kicker">Section ${esc(s.section)} · ${esc(s.section_title)} · ${i + 1} of ${S.length}</div>
    <div class="say">Read aloud</div>
    <p class="sentence">${sentenceHtml(s)}</p>
    <div class="recbox">
      <button class="rec" id="rec">Record</button>
      <div class="timer" id="status">${last ? "Recorded. Tap to record again." : "Tap to record, tap again to stop."}</div>
    </div>
  </section>
  <div id="out">${last ? resultHtml(last) : ""}</div>
  <div class="btns">${i > 0 ? `<a class="btn ghost" href="#test/${S[i - 1].id}">Back</a>` : ""}${i < S.length - 1 ? `<a class="btn${last ? "" : " ghost"}" href="#test/${S[i + 1].id}">Next sentence</a>` : `<a class="btn" href="#results">See my results</a>`}</div>`;
  if (pickMime() === null) {
    document.getElementById("status").innerHTML = err("This browser cannot record audio. Try Chrome, Firefox or Safari (iOS 14.3 or later).");
    document.getElementById("rec").disabled = true;
    return;
  }
  document.getElementById("rec").onclick = () => (rec ? stop() : start(s));
}

async function start(s) {
  const btn = document.getElementById("rec"), st = document.getElementById("status");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) { st.innerHTML = err(`Microphone blocked: ${e.message}. Allow microphone access for this site and try again.`); return; }
  const mime = pickMime();
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  rec = { mr, stream, chunks: [], t0: Date.now(), sentence: s };
  mr.ondataavailable = (e) => e.data.size && rec.chunks.push(e.data);
  mr.onstop = () => upload(rec);
  mr.start(1000);
  btn.textContent = "Stop"; btn.classList.add("on");
  rec.timer = setInterval(() => { st.textContent = `Recording ${((Date.now() - rec.t0) / 1000).toFixed(0)} s`; }, 250);
  rec.limit = setTimeout(() => rec && stop(), 60_000); // a sentence takes seconds; never upload minutes
}

function stop() {
  clearInterval(rec.timer); clearTimeout(rec.limit);
  rec.mr.stop();
  rec.stream.getTracks().forEach((t) => t.stop());
}

async function upload(r) {
  rec = null;
  if (r.cancelled) return;
  const btn = document.getElementById("rec"), st = document.getElementById("status");
  btn.textContent = "Record"; btn.classList.remove("on"); btn.disabled = true;
  const type = (r.mr.mimeType || r.chunks[0]?.type || "audio/webm").split(";")[0];
  const blob = new Blob(r.chunks, { type });
  if (Date.now() - r.t0 < 800) { st.textContent = "That was very short. Tap Record and read the sentence."; btn.disabled = false; return; }
  document.getElementById("out").innerHTML = ""; // the previous take's result would read as this one's
  st.innerHTML = `<span class="spin"></span> Transcribing with Hebrish and Whisper… this can take up to 30 seconds.`;
  try {
    const res = await api(`/api/take?sentence=${encodeURIComponent(r.sentence.id)}`, { method: "POST", headers: { "content-type": type }, body: blob });
    state.lastResult[r.sentence.id] = res;
    state.takes.unshift(res);
    if (location.hash.replace("#test/", "") === r.sentence.id || location.hash === "#test") testView(r.sentence.id);
  } catch (x) {
    st.innerHTML = err(`${x.message} Your recording was not saved; try again.`);
    btn.disabled = false;
  }
}

/* ---------- results ---------- */
function resultsView() {
  const latest = {};
  for (const t of state.takes) latest[t.sentence_id] ??= t; // takes are newest first
  const rows = Object.values(latest);
  if (!rows.length) { $app.innerHTML = `<section class="card"><h1>My results</h1><p>No recordings yet. <a href="#test">Start the test</a>.</p></section>`; return; }
  const agg = (list, model) => {
    const ok = list.map((t) => t.models[model]).filter((m) => m?.ok);
    if (!ok.length) return { wer: null, terms: "–" };
    const errs = ok.reduce((a, m) => a + m.score.sub + m.score.del + m.score.ins, 0), words = ok.reduce((a, m) => a + m.score.ref_words, 0);
    const hits = ok.reduce((a, m) => a + m.score.term_hits, 0), tot = ok.reduce((a, m) => a + m.score.term_total, 0);
    return { wer: words ? errs / words : null, terms: `${hits}/${tot}` };
  };
  const secs = [...new Set(state.sentences.map((s) => s.section))];
  const title = Object.fromEntries(state.sentences.map((s) => [s.section, s.section_title]));
  const line = (label, list) => { const h = agg(list, "hebrish"), w = agg(list, "whisper");
    return `<tr><td>${label}<br><span class="muted small">${list.length} sentence${list.length === 1 ? "" : "s"}</span></td><td class="n">${pct(h.wer)}<br><span class="muted small">terms ${h.terms}</span></td><td class="n">${pct(w.wer)}<br><span class="muted small">terms ${w.terms}</span></td></tr>`; };
  $app.innerHTML = `<section class="card"><h1>My results</h1>
    <p class="muted small">Your latest take of each sentence. WER = word error rate against the sentence (lower is better); terms = target words each model got right.</p>
    <table><tr><th>Section</th><th>Hebrish</th><th>Whisper</th></tr>
    ${secs.map((k) => { const l = rows.filter((t) => t.section === k); return l.length ? line(`${k} · ${esc(title[k])}`, l) : ""; }).join("")}
    ${line("<b>All</b>", rows)}</table></section>
    <section class="card"><h2 style="margin-top:0">Sentences</h2><table><tr><th></th><th>Hebrish</th><th>Whisper</th></tr>
    ${state.sentences.filter((s) => latest[s.id]).map((s) => { const t = latest[s.id], h = t.models.hebrish, w = t.models.whisper;
      const c = (m) => (m?.ok ? `${pct(m.score.wer)} · ${m.score.term_hits}/${m.score.term_total}` : "failed");
      return `<tr><td><a href="#test/${s.id}">${s.id}</a></td><td class="n">${c(h)}</td><td class="n">${c(w)}</td></tr>`; }).join("")}
    </table></section>`;
}

/* ---------- routing ---------- */
async function route() {
  const h = location.hash.slice(1) || "test";
  const [page, arg] = h.split("/");
  document.querySelectorAll("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === page));
  if (rec) { rec.cancelled = true; stop(); } // leaving the page mid-recording discards it
  if (!state.me.profile) return profileView(true);
  if (page === "profile") return profileView(false);
  if (page === "results") return resultsView();
  return testView(arg || (state.sentences.find((s) => !state.takes.some((t) => t.sentence_id === s.id)) || state.sentences[0]).id);
}

(async () => {
  try {
    let me;
    try { me = await api("/api/me"); } catch (x) {
      if (x.status === 401) return signInView();
      if (x.code === "not_approved") return signInView(NOT_APPROVED);
      throw x;
    }
    document.getElementById("signout").onclick = async (e) => {
      e.preventDefault(); await fetch("/api/auth/logout", { method: "POST" }); location.hash = ""; location.reload();
    };
    const [s, r] = await Promise.all([api("/api/sentences"), api("/api/results")]);
    Object.assign(state, { me, sentences: s.sentences, takes: r.takes });
    addEventListener("hashchange", route);
    route();
  } catch (x) { $app.innerHTML = err(x.message); }
})();
