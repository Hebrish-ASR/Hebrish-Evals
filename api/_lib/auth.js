// App-level sign-in (replaced Cloudflare Access on 2026-12-08): a 6-digit code emailed from info@hebrish.app (Resend),
// then an HMAC-signed session cookie. Every API route calls requireUser() first; it re-checks the allowlist on each
// request, so removing a tester locks them out at once.
//
// Allowlist: R2 object config/allowlist.json {"emails": [...]} in bucket hebrish-evals (scripts/testers.py edits it).
// Env: SESSION_SECRET (HMAC key for codes and cookies), RESEND_API_KEY (send-only key for hebrish.app), MAIL_FROM,
// EVALS_ADMINS (comma list allowed to call /api/export).
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { getJson, put } from "./r2.js";

export const NOT_APPROVED = "You must be on the approved list to use this interface. To ask for access, email feedback@hebrish.app.";
const COOKIE = "evals_session";
const SESSION_DAYS = 30;
const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5; // wrong codes per issued code
const RESEND_GAP_S = 60; // at most one code a minute per email
const MAX_CODES_PER_HOUR = 5;

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
}

const secret = () => process.env.SESSION_SECRET || "";
const hmac = (s) => createHmac("sha256", secret()).update(s).digest("base64url");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const unb64 = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const normEmail = (e) => String(e || "").trim().toLowerCase();
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
const codeKey = (email) => `auth/codes/${hmac(`key|${email}`).slice(0, 32)}.json`;

let allow = { at: 0, emails: [] };
export async function allowlist() {
  if (Date.now() - allow.at > 30_000) {
    const d = await getJson("config/allowlist.json");
    allow = { at: Date.now(), emails: (d?.emails || []).map(normEmail) };
  }
  return allow.emails;
}
const ADMINS = () => (process.env.EVALS_ADMINS || "").split(",").map(normEmail).filter(Boolean);
export const isAdmin = (email) => ADMINS().includes(email);

function cookies(request) {
  return Object.fromEntries((request.headers.get("cookie") || "").split(/;\s*/).filter(Boolean).map((c) => {
    const i = c.indexOf("="); return [c.slice(0, i), c.slice(i + 1)];
  }));
}

export function sessionCookie(email) {
  const body = b64({ e: email, exp: Date.now() + SESSION_DAYS * 864e5 });
  return `${COOKIE}=${body}.${hmac(`session|${body}`)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

/** Returns {email} or a Response (401 no/bad session, 403 not on the allowlist) to return as-is. Fails closed. */
export async function requireUser(request) {
  if (secret().length < 32) return json({ error: "auth_not_configured" }, 500);
  const raw = cookies(request)[COOKIE];
  if (!raw) return json({ error: "unauthenticated" }, 401);
  const [body, sig] = raw.split(".");
  if (!body || !sig || !same(sig, hmac(`session|${body}`))) return json({ error: "unauthenticated" }, 401, { "set-cookie": clearCookie() });
  let s;
  try { s = unb64(body); } catch { return json({ error: "unauthenticated" }, 401); }
  if (!s.e || !(s.exp > Date.now())) return json({ error: "unauthenticated", detail: "session expired" }, 401, { "set-cookie": clearCookie() });
  if (!(await allowlist()).includes(s.e)) return json({ error: "not_approved", message: NOT_APPROVED }, 403, { "set-cookie": clearCookie() });
  return { email: s.e };
}

async function sendCode(email, code) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: process.env.MAIL_FROM || "Hebrish Evals <info@hebrish.app>",
      to: [email],
      subject: `${code} is your Hebrish Evals sign-in code`,
      text: `Your Hebrish Evals sign-in code is ${code}\n\nIt expires in ${CODE_MINUTES} minutes. If you did not ask for it, ignore this email.\n\nhttps://evals.hebrish.app`,
      html: `<p>Your Hebrish Evals sign-in code is</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p>It expires in ${CODE_MINUTES} minutes. If you did not ask for it, ignore this email.</p><p><a href="https://evals.hebrish.app">evals.hebrish.app</a></p>`,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`resend ${r.status} ${(await r.text()).slice(0, 200)}`);
}

/** POST /api/auth/start {email}: emails a code if the address is approved; otherwise the not-approved message. */
export async function startSignIn(body) {
  if (secret().length < 32) return json({ error: "auth_not_configured" }, 500);
  const email = normEmail(body?.email);
  if (!validEmail(email)) return json({ error: "bad_email", message: "Enter a valid email address." }, 400);
  if (!(await allowlist()).includes(email)) return json({ error: "not_approved", message: NOT_APPROVED }, 403);
  const key = codeKey(email);
  const prev = await getJson(key);
  const now = Date.now();
  const sent = (prev?.sent || []).filter((t) => now - t < 3600_000);
  if (sent.length && now - sent[sent.length - 1] < RESEND_GAP_S * 1000) return json({ error: "too_soon", message: "A code was just sent. Wait a minute before asking for another." }, 429);
  if (sent.length >= MAX_CODES_PER_HOUR) return json({ error: "too_many", message: "Too many codes requested. Try again in an hour." }, 429);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await put(key, JSON.stringify({ h: hmac(`code|${email}|${code}`), exp: now + CODE_MINUTES * 60_000, attempts: 0, sent: [...sent, now] }), "application/json");
  try { await sendCode(email, code); } catch (e) {
    console.error("auth: send failed", e.message);
    return json({ error: "send_failed", message: "Could not send the email. Try again in a minute." }, 502);
  }
  return json({ ok: true, message: `We emailed a 6-digit code to ${email}. It expires in ${CODE_MINUTES} minutes.` });
}

/** POST /api/auth/verify {email, code}: on success sets the session cookie. */
export async function verifySignIn(body) {
  if (secret().length < 32) return json({ error: "auth_not_configured" }, 500);
  const email = normEmail(body?.email);
  const code = String(body?.code || "").replace(/\D/g, "");
  if (!validEmail(email) || code.length !== 6) return json({ error: "bad_code", message: "Enter the 6-digit code from the email." }, 400);
  if (!(await allowlist()).includes(email)) return json({ error: "not_approved", message: NOT_APPROVED }, 403);
  const key = codeKey(email);
  const rec = await getJson(key);
  if (!rec?.h || !(rec.exp > Date.now())) return json({ error: "expired", message: "That code has expired. Ask for a new one." }, 400);
  if (rec.attempts >= MAX_ATTEMPTS) return json({ error: "too_many", message: "Too many wrong codes. Ask for a new one." }, 429);
  if (!same(rec.h, hmac(`code|${email}|${code}`))) {
    await put(key, JSON.stringify({ ...rec, attempts: rec.attempts + 1 }), "application/json");
    return json({ error: "wrong_code", message: "That code is not right. Check the email and try again." }, 400);
  }
  await put(key, JSON.stringify({ sent: rec.sent || [] }), "application/json"); // used: keep only the rate-limit history
  return json({ ok: true, email }, 200, { "set-cookie": sessionCookie(email) });
}
