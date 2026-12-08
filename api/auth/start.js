// POST /api/auth/start {email}: email a sign-in code to an approved address (api/_lib/auth.js).
import { json, startSignIn } from "../_lib/auth.js";

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: "body must be JSON" }, 400); }
  return startSignIn(body);
}
