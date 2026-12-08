// GET /api/results: the signed-in tester's own takes (transcripts and scores, no audio), newest first.
import { json, requireAccess } from "./_lib/auth.js";
import { getMany, list, testerId } from "./_lib/r2.js";

export async function GET(request) {
  const who = await requireAccess(request);
  if (who instanceof Response) return who;
  const takes = await getMany(await list(`results/${testerId(who.email)}/`));
  takes.sort((a, b) => b.recorded_at.localeCompare(a.recorded_at));
  return json({ takes });
}
