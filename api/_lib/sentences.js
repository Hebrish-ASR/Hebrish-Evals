// The 20 test sentences (data/sentences.json, built by scripts/extract_sentences.py). vercel.json includeFiles ships it.
import { readFileSync } from "node:fs";

let cache;
export function sentences() {
  cache ??= JSON.parse(readFileSync(new URL("../../data/sentences.json", import.meta.url), "utf8")).sentences;
  return cache;
}
export const sentenceById = (id) => sentences().find((s) => s.id === id);
