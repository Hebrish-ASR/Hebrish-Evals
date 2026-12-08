// GET /api/me: who the tester is (Access email), whether they are an admin, and their profile (null on first visit).
// PUT /api/me: save the profile (JSON body, see _lib/profile.js).
import { json, requireAccess, isAdmin } from "./_lib/auth.js";
import { loadProfile, saveProfile } from "./_lib/profile.js";
import { testerId } from "./_lib/r2.js";

export async function GET(request) {
  const who = await requireAccess(request);
  if (who instanceof Response) return who;
  return json({ email: who.email, tester_id: testerId(who.email), admin: isAdmin(who.email), profile: await loadProfile(who.email) });
}

export async function PUT(request) {
  const who = await requireAccess(request);
  if (who instanceof Response) return who;
  let body;
  try { body = await request.json(); } catch { return json({ error: "body must be JSON" }, 400); }
  const r = await saveProfile(who.email, body || {}, await loadProfile(who.email));
  return r.error ? json({ error: r.error }, 400) : json({ profile: r.profile });
}
