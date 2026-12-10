// Points out wording in a draft that matches a sample, so it can be quoted and cited or written from the writer's own ideas.
// This is plain word matching, not AI, so the same two texts always give the same answer.
"use strict";

const RUN = 6; // fewer shared words in a row than this is usually ordinary phrasing
const MAX_PLACES = 40;

function split(text) {
  const words = [];
  for (const m of text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)) words.push({ w: m[0].toLowerCase().replace(/’/g, "'"), start: m.index, end: m.index + m[0].length });
  return words;
}

/** Returns { words, matched, percent, quoted, passages: [{ text, sample, words, quoted }] }. Quoted words aren't counted in percent. */
function compare(draft, sample) {
  const a = split(draft);
  const b = split(sample);
  const runs = new Map();
  for (let i = 0; i + RUN <= b.length; i++) {
    const key = b.slice(i, i + RUN).map((x) => x.w).join(" ");
    const places = runs.get(key);
    if (!places) runs.set(key, [i]);
    else if (places.length < MAX_PLACES) places.push(i);
  }
  const quotes = [...draft.matchAll(/"[^"]{10,1500}"|“[^”]{10,1500}”/g)].map((m) => [m.index, m.index + m[0].length]);
  const passages = [];
  let matched = 0;
  let quoted = 0;
  for (let i = 0; i + RUN <= a.length;) {
    const places = runs.get(a.slice(i, i + RUN).map((x) => x.w).join(" "));
    if (!places) { i++; continue; }
    let length = 0;
    let from = 0;
    for (const p of places) {
      let n = RUN;
      while (i + n < a.length && p + n < b.length && a[i + n].w === b[p + n].w) n++;
      if (n > length) { length = n; from = p; }
    }
    const start = a[i].start;
    const end = a[i + length - 1].end;
    const isQuoted = quotes.some(([x, y]) => start >= x && end <= y);
    if (isQuoted) quoted += length; else matched += length;
    passages.push({ text: draft.slice(start, end), sample: sample.slice(b[from].start, b[from + length - 1].end), words: length, quoted: isQuoted });
    i += length;
  }
  return { words: a.length, matched, quoted, percent: a.length ? Math.round(matched / a.length * 100) : 0, passages };
}

module.exports = { compare };
