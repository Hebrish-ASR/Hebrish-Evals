// POST /api/auth/verify {email, code}: check the code and set the session cookie (api/_lib/auth.js).
import { json, verifySignIn } from "../_lib/auth.js";

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "body must be JSON" }, 400); }
  return verifySignIn(body);
}
