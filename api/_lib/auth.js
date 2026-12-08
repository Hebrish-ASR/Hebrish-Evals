// Cloudflare Access JWT check, copied from Hebrish-Training-Dashboard api/_lib/auth.js. *.vercel.app bypasses Access, so every
// API route calls requireAccess() first and fails closed: no config, no token or a bad token all mean no access.
import { createRemoteJWKSet, jwtVerify } from "jose";

const TEAM = (process.env.CF_ACCESS_TEAM_DOMAIN || "").replace(/\/+$/, "");
const AUD = (process.env.CF_ACCESS_AUD || "").split(",").map((s) => s.trim()).filter(Boolean);
let jwks;

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}

/** Returns {email} on success, or a Response to return as-is on failure. */
export async function requireAccess(request) {
  if (!TEAM || !AUD.length) return json({ error: "auth_not_configured" }, 500);
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return json({ error: "unauthenticated" }, 401);
  jwks ??= createRemoteJWKSet(new URL(`${TEAM}/cdn-cgi/access/certs`));
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: TEAM, audience: AUD });
    // Testers sign in with an email one-time PIN (payload.email). A service token has no email; its identity is
    // its client id (payload.common_name, "<id>.access"), used only for end-to-end tests.
    const email = String(payload.email || payload.common_name || "").toLowerCase();
    if (!email) return json({ error: "no_identity" }, 401);
    return { email, service: !payload.email };
  } catch (e) {
    return json({ error: "invalid_access_token", detail: String(e.code || e.message) }, 401);
  }
}

const ADMINS = (process.env.EVALS_ADMINS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
export const isAdmin = (email) => ADMINS.includes(email);
