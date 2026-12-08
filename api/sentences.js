// GET /api/sentences: the 20 test sentences with their target terms.
import { json, requireUser } from "./_lib/auth.js";
import { sentences } from "./_lib/sentences.js";

export async function GET(request) {
  const who = await requireUser(request);
  if (who instanceof Response) return who;
  return json({ sentences: sentences() });
}
