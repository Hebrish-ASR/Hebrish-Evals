// Scoring for one take: normalise reference and hypothesis the same way, word error rate, and per-term hit/miss.
// Deliberately simple; limitations are listed in README.md ("Scoring").

const ONES = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
  nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const UNITS = { // spoken or abbreviated unit -> one canonical token
  mg: "mg", milligram: "mg", milligrams: "mg", milligramme: "mg", milligrammes: "mg",
  ml: "ml", milliliter: "ml", milliliters: "ml", millilitre: "ml", millilitres: "ml", mls: "ml",
  mcg: "micrograms", µg: "micrograms", ug: "micrograms", microgram: "micrograms", micrograms: "micrograms",
};

/** Number words to digits: "five hundred" -> 500, "seventy five" -> 75, "thirty eight point five" -> 38.5. */
function wordsToDigits(tokens) {
  const out = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (!(t in ONES) && !(t in TENS) && t !== "hundred") { out.push(t); i++; continue; }
    // "oh" only counts inside a number, never alone
    if (t === "oh") { out.push(t); i++; continue; }
    let total = 0, cur = 0, j = i;
    for (; j < tokens.length; j++) {
      const w = tokens[j];
      if (w in TENS) cur += TENS[w];
      else if (w in ONES && w !== "oh") cur += ONES[w];
      else if (w === "hundred") cur = (cur || 1) * 100;
      else if (w === "thousand") { total += (cur || 1) * 1000; cur = 0; }
      else if (w === "and" && j > i && (tokens[j - 1] === "hundred" || tokens[j - 1] === "thousand") && tokens[j + 1] in { ...ONES, ...TENS }) continue;
      else break;
    }
    let num = String(total + cur);
    if (tokens[j] === "point" && tokens[j + 1] in ONES) { // decimals: digit by digit
      j++; let dec = "";
      while (j < tokens.length && tokens[j] in ONES && ONES[tokens[j]] < 10) dec += ONES[tokens[j++]];
      num += "." + dec;
    }
    out.push(num);
    i = j;
  }
  return out;
}

/** Lowercase, strip punctuation (keeping decimal points), split "500mg", unify units and number words. */
export function normalise(text) {
  let s = String(text || "").normalize("NFKC").toLowerCase();
  s = s.replace(/[’‘`´]/g, "'").replace(/(\d),(\d{3})\b/g, "$1$2"); // 1,000 -> 1000
  s = s.replace(/(\d)\.(\d)/g, "$1\u0000$2"); // protect decimal points
  s = s.replace(/[^\p{L}\p{N}\u0000'\s]/gu, " ").replace(/\u0000/g, ".");
  s = s.replace(/'/g, ""); // don't -> dont, both sides
  s = s.replace(/(\d)([\p{L}µ]+)/gu, "$1 $2").replace(/([\p{L}µ]+)(\d)/gu, "$1 $2"); // 500mg -> 500 mg
  let tokens = s.split(/\s+/).filter(Boolean);
  tokens = wordsToDigits(tokens);
  return tokens.map((t) => UNITS[t] || t);
}

/** Word-level Levenshtein: {wer, sub, del, ins, ref_words}. */
export function wer(refTokens, hypTokens) {
  const n = refTokens.length, m = hypTokens.length;
  let prev = Array.from({ length: m + 1 }, (_, j) => ({ c: j, s: 0, d: 0, i: j }));
  for (let a = 1; a <= n; a++) {
    const row = [{ c: a, s: 0, d: a, i: 0 }];
    for (let b = 1; b <= m; b++) {
      const same = refTokens[a - 1] === hypTokens[b - 1];
      const diag = prev[b - 1], up = prev[b], left = row[b - 1];
      const opts = [
        { c: diag.c + (same ? 0 : 1), s: diag.s + (same ? 0 : 1), d: diag.d, i: diag.i },
        { c: up.c + 1, s: up.s, d: up.d + 1, i: up.i },
        { c: left.c + 1, s: left.s, d: left.d, i: left.i + 1 },
      ];
      row.push(opts.reduce((x, y) => (y.c < x.c ? y : x)));
    }
    prev = row;
  }
  const r = prev[m];
  return { wer: n ? r.c / n : (m ? 1 : 0), sub: r.s, del: r.d, ins: r.i, ref_words: n };
}

/** A term is hit when its normalised tokens appear contiguously in the hypothesis. Multi-word terms also
 * count when written joined or hyphenated ("beit merkachat" vs "beitmerkachat"). */
export function termHit(term, hypTokens) {
  const t = normalise(term);
  if (!t.length) return false;
  for (let i = 0; i + t.length <= hypTokens.length; i++) {
    if (t.every((w, k) => hypTokens[i + k] === w)) return true;
  }
  if (t.length > 1) {
    const joined = t.join("");
    return hypTokens.some((w, i) => w === joined || (i + 1 < hypTokens.length && w + hypTokens[i + 1] === joined));
  }
  return false;
}

export function score(sentence, transcript) {
  const ref = normalise(sentence.text);
  const hyp = normalise(transcript);
  const w = wer(ref, hyp);
  const terms = sentence.terms.map((t) => ({ term: t.term, kind: t.kind, hit: termHit(t.term, hyp) }));
  return {
    ...w,
    terms,
    term_hits: terms.filter((t) => t.hit).length,
    term_total: terms.length,
    normalised_ref: ref.join(" "),
    normalised_hyp: hyp.join(" "),
  };
}
