// node test/score.test.mjs  (plain node, no deps)
import assert from "node:assert/strict";
import { normalise, score } from "../api/_lib/score.js";
const S = JSON.parse((await import("node:fs")).readFileSync(new URL("../data/sentences.json", import.meta.url))).sentences;
const by = Object.fromEntries(S.map((s) => [s.id, s]));
assert.equal(normalise("500mg").join(" "), "500 mg");
assert.equal(normalise("five hundred milligrams").join(" "), "500 mg");
assert.equal(normalise("thirty-eight point five").join(" "), "38.5");
assert.equal(normalise("two hundred and fifty mg per five ml").join(" "), "250 mg per 5 ml");
assert.equal(normalise("Seventy five MG.").join(" "), "75 mg");
assert.equal(normalise("Fifty mcg").join(" "), "50 micrograms");
for (const s of S) assert.equal(score(s, s.text).wer, 0, s.id);       // reference scores perfectly
for (const s of S) assert.equal(score(s, s.text).term_hits, s.terms.length, s.id);
let r = score(by.A4, "Take Nurofen four hundred milligrams with food, and Dexamol if the fever goes above thirty eight point five.");
assert.equal(r.wer, 0); assert.equal(r.term_hits, 2);
r = score(by.A1, "I need to go and buy a camel at the beitmerkachat");
assert.deepEqual(r.terms.map((t) => t.hit), [false, true]);
assert.ok(r.wer > 0);
r = score(by.D4, "My son needs Moxypen syrup 250mg per 5ml, we got it at Super Pharm");
assert.deepEqual(r.terms.map((t) => t.hit), [true, false, true]);
r = score(by.C3, "The hospital needs a tofes seventeen before they can book the tzilum.");
assert.equal(r.wer, 0); assert.equal(r.term_hits, 2);
console.log("score tests ok", r);
