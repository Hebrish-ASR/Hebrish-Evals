// R2 over the S3 API (aws4fetch). Bucket `hebrish-evals` (private, created 2026-12-08). Layout:
//
//   profiles/<tid>.json                 tester profile (tid = first 16 hex of sha256(lowercased email))
//   audio/<tid>/<sentence>/<take>.<ext>       take audio WITHOUT training consent: R2 lifecycle rule
//                                             "delete-audio-after-7-days" deletes it 7 days after upload
//   consented/<tid>/<sentence>/<take>.<ext>   take audio recorded WITH training consent: kept
//   results/<tid>/<take>.json           transcripts + scores (no audio), kept
//
// Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET (default hebrish-evals).
import { AwsClient } from "aws4fetch";
import { createHash } from "node:crypto";

const BUCKET = process.env.R2_BUCKET || "hebrish-evals";
let client;
const aws = () => (client ??= new AwsClient({
  accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY, service: "s3", region: "auto",
}));
const url = (key, qs = "") => `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}${qs}`;

export const testerId = (email) => createHash("sha256").update(email.toLowerCase()).digest("hex").slice(0, 16);

export async function put(key, body, contentType) {
  const r = await aws().fetch(url(key), { method: "PUT", body, headers: { "content-type": contentType } });
  if (!r.ok) throw new Error(`r2 put ${key}: ${r.status} ${await r.text()}`);
}

/** Short-lived signed GET URL, for a transcription service that fetches audio by URL (fal). */
export async function presignGet(key, seconds = 600) {
  const signed = await aws().sign(url(key, `?X-Amz-Expires=${seconds}`), { method: "GET", aws: { signQuery: true } });
  return signed.url;
}

export async function getJson(key) {
  const r = await aws().fetch(url(key));
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`r2 get ${key}: ${r.status}`);
  return r.json();
}

/** All keys under a prefix (pages through ListObjectsV2). */
export async function list(prefix) {
  const keys = [];
  let token = "";
  do {
    const qs = `?list-type=2&prefix=${encodeURIComponent(prefix)}${token ? `&continuation-token=${encodeURIComponent(token)}` : ""}`;
    const r = await aws().fetch(`https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${BUCKET}${qs}`);
    if (!r.ok) throw new Error(`r2 list ${prefix}: ${r.status}`);
    const xml = await r.text();
    for (const m of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) keys.push(m[1].replace(/&amp;/g, "&"));
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? (xml.match(/<NextContinuationToken>([^<]*)</) || [])[1] : "";
  } while (token);
  return keys;
}

/** Fetch many JSON objects, a few at a time. */
export async function getMany(keys, limit = 16) {
  const out = [];
  for (let i = 0; i < keys.length; i += limit) out.push(...(await Promise.all(keys.slice(i, i + limit).map(getJson))));
  return out.filter(Boolean);
}
