// GET /api/export: every result JSON from every tester, for analysis. Admins only (EVALS_ADMINS).
import { json, requireAccess, isAdmin } from "./_lib/auth.js";
import { getMany, list } from "./_lib/r2.js";

export async function GET(request) {
  const who = await requireAccess(request);
  if (who instanceof Response) return who;
  if (!isAdmin(who.email)) return json({ error: "forbidden" }, 403);
  const takes = await getMany(await list("results/"));
  takes.sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
  return json({ exported_at: new Date().toISOString(), count: takes.length, takes });
}
