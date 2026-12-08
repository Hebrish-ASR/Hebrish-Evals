// Tester profile, keyed by the Access email: profiles/<tid>.json.
import { getJson, put, testerId } from "./r2.js";

export const DEVICES = ["android", "ios", "windows", "linux"];
export const MICS = ["internal", "other"];
const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);

export const loadProfile = (email) => getJson(`profiles/${testerId(email)}.json`);

/** Validates and saves; returns {profile} or {error}. Consent defaults to off and is only on when sent as true. */
export async function saveProfile(email, body, previous) {
  const p = {
    name: str(body.name, 120),
    gender: str(body.gender, 40),
    first_language: str(body.first_language, 80),
    grew_up: str(body.grew_up, 120),
    time_in_israel: str(body.time_in_israel, 80),
    device: str(body.device, 20).toLowerCase(),
    mic: str(body.mic, 20).toLowerCase(),
    mic_description: str(body.mic_description, 160),
    other_app: str(body.other_app, 120),
    consent: body.consent === true,
    credit_as: "",
  };
  if (p.consent) p.credit_as = str(body.credit_as, 160);
  if (p.mic !== "other") p.mic_description = "";
  if (!p.name) return { error: "name is required" };
  if (!DEVICES.includes(p.device)) return { error: `device must be one of ${DEVICES.join(", ")}` };
  if (!MICS.includes(p.mic)) return { error: `mic must be one of ${MICS.join(", ")}` };
  const now = new Date().toISOString();
  const profile = {
    ...p,
    email,
    tester_id: testerId(email),
    created_at: previous?.created_at || now,
    updated_at: now,
    // consent history, so a take can be checked against what the tester had chosen at the time
    consent_log: [...(previous?.consent_log || []), ...(previous?.consent === p.consent ? [] : [{ consent: p.consent, at: now }])],
  };
  await put(`profiles/${profile.tester_id}.json`, JSON.stringify(profile, null, 1), "application/json");
  return { profile };
}
