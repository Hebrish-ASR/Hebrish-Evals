"""Build data/sentences.json from the medical test sheet (Typst).

Usage: uv run scripts/extract_sentences.py <path/to/medical-test.typ> > data/sentences.json
Source used on 2026-12-08: Hebrish-Private-Plugin/.work/medical-test.typ (private repo).
#sec("Section X")[Title] starts a section; #s[...] is a sentence; #b[..] marks a code-switched
term (brand/English), #bh[..] a romanized Hebrew term.
"""
import json, re, sys

src = open(sys.argv[1], encoding="utf-8").read().splitlines()
out, sec, title, n = [], None, None, 0
for line in src:
    m = re.match(r'#sec\("Section (\w)"\)\[(.*)\]\s*$', line)
    if m:
        sec, title, n = m.group(1), m.group(2), 0
        continue
    m = re.match(r'#s\[(.*)\]\s*$', line)
    if m and sec:
        body = m.group(1)
        terms = [{"term": t, "kind": "hebrew" if k == "bh" else "brand"}
                 for k, t in re.findall(r'#(bh|b)\[([^\]]*)\]', body)]
        text = re.sub(r'#(?:bh|b)\[([^\]]*)\]', r'\1', body)
        n += 1
        out.append({"id": f"{sec}{n}", "section": sec, "section_title": title, "text": text, "terms": terms})
json.dump({"source": "medical-test.typ (Hebrish-Private-Plugin/.work), extracted 2026-12-08",
           "sentences": out}, sys.stdout, ensure_ascii=False, indent=1)
print()
