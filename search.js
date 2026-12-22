// Finds passages in your own files that fit a question or project. Files are only read, and nothing leaves this computer.
"use strict";

const path = require("path");
const organizer = require("./organizer");
const { COMMON, textOf } = require("./lectures");
const { ENGINEERING } = require("./reader");

const SHORT = new Set("an and are as at be but by can did do for from get had has he her him his how if in is it its me my no nor not of off on or our out she so than the them they to too up us was we who why you about find file files help write writing show tell".split(" "));
const PASSAGE = 900;
const EXCERPT = 6000;
const MAX_FILES = 3000;

const fold = (w) => w.replace(/^(.{2,}[^aeiouy])ies$/, "$1y").replace(/(ss|sh|ch|x)es$/, "$1").replace(/([^s]{3})s$/, "$1");
// "Lab 3", "lab3" and "Lab_03" are one term, so a question about lab 3 finds lab 3 and not lab 4.
const NUMBERED = /(?<!\p{L})(topic|lab|week|homework|hw|chapter|ch|assignment|project|module|unit|lecture|quiz|exam|test|worksheet|problem|section)[\s_#-]*0*(\d{1,3})(?!\d)/gu;
const FULL = { hw: "homework", ch: "chapter" };
const terms = (text) => {
  const low = String(text).toLowerCase();
  return [...(low.match(/[\p{L}\p{N}]{2,}/gu) || []).map(fold), ...[...low.matchAll(NUMBERED)].map((m) => `${FULL[m[1]] || m[1]} ${m[2]}`)];
};
const queryTerms = (query) => {
  const all = [...new Set(terms(query))];
  const useful = all.filter((w) => !SHORT.has(w) && !COMMON.has(w));
  return useful.length ? useful : all;
};

/** Cut text into passages of about 900 characters, at line or sentence ends where possible. */
function passages(text) {
  const out = [];
  let current = "";
  for (const piece of text.split(/(?<=\n)|(?<=[.!?]\s)/)) {
    for (let i = 0; i < piece.length; i += PASSAGE) {
      const part = piece.slice(i, i + PASSAGE);
      if (current && current.length + part.length > PASSAGE) { out.push(current); current = ""; }
      current += part;
    }
  }
  if (current.trim()) out.push(current);
  return out;
}

/** Rank files by their best passages (BM25), with a boost for words in the name. docs: [{ path, text }] */
function rank(query, docs, limit = 12) {
  const wanted = queryTerms(query);
  if (!wanted.length) return [];
  const all = [];
  for (const doc of docs) {
    doc.parts = passages(doc.text).map((text, at) => {
      const list = terms(text);
      const counts = new Map();
      for (const w of list) if (wanted.includes(w)) counts.set(w, (counts.get(w) || 0) + 1);
      return { text, at, length: list.length, counts };
    });
    all.push(...doc.parts);
  }
  const average = all.reduce((n, p) => n + p.length, 0) / (all.length || 1) || 1;
  const rarity = new Map(wanted.map((w) => { const n = all.filter((p) => p.counts.has(w)).length; return [w, Math.log(1 + (all.length - n + 0.5) / (n + 0.5))]; }));
  const found = [];
  for (const doc of docs) {
    for (const p of doc.parts) {
      p.score = 0;
      for (const [w, n] of p.counts) p.score += rarity.get(w) * (n * 2.2) / (n + 1.2 * (0.25 + 0.75 * p.length / average));
    }
    const named = new Set(terms(doc.path));
    const inName = wanted.filter((w) => named.has(w));
    const best = doc.parts.filter((p) => p.score > 0).sort((a, b) => b.score - a.score);
    const matched = wanted.filter((w) => inName.includes(w) || doc.parts.some((p) => p.counts.has(w)));
    // One shared word out of many is usually a coincidence.
    if (!matched.length || (wanted.length >= 4 && matched.length < 2)) continue;
    const score = (best[0]?.score || 0) + 0.3 * (best[1]?.score || 0) + 1.5 * inName.length + matched.length / wanted.length;
    const kept = [];
    let size = 0;
    for (const p of best.length ? best : doc.parts) {
      if (size + p.text.length > EXCERPT) break;
      kept.push(p);
      size += p.text.length;
    }
    kept.sort((a, b) => a.at - b.at);
    const { parts, text, ...rest } = doc;
    if (ENGINEERING.has(path.extname(doc.path).toLowerCase())) {
      // Half a circuit is no use, so these come whole, or as their start and their end (a circuit's calculated numbers).
      const whole = text.length <= EXCERPT;
      found.push({ ...rest, score, matched, best: (best[0] || parts[0])?.text.trim().slice(0, 400) || "", excerpt: whole ? text : `${text.slice(0, 3400)}\n[…]\n${text.slice(-2400)}`, whole, totalChars: text.length });
      continue;
    }
    const excerpt = kept.map((p, i) => (i && kept[i - 1].at !== p.at - 1 ? "[…]\n" : "") + p.text).join("").trim();
    found.push({ ...rest, score, matched, best: (best[0] || doc.parts[0])?.text.trim().slice(0, 400) || "", excerpt, whole: kept.length === parts.length, totalChars: text.length });
  }
  return found.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, limit);
}

/** No question, just "the whole class" (study tools): the start of each file, notes, slides and lecture transcripts first. */
const FIRST = /(^|[\\/])(notes?|slides?|lectures?|transcripts?|study guides?)([\\/]|$)|notes|slides|lecture|chapter/i;
function survey(docs) {
  return docs
    .filter((d) => d.text.trim().length > 40)
    .sort((a, b) => Number(FIRST.test(b.path)) - Number(FIRST.test(a.path)) || b.text.length - a.text.length || a.path.localeCompare(b.path))
    .slice(0, 12)
    .map(({ text, ...d }) => ({ ...d, score: 1, matched: [], best: text.slice(0, 400), excerpt: text.slice(0, EXCERPT).trim(), whole: text.length <= EXCERPT, totalChars: text.length }));
}

/** Search places: [{ label, root, exclude }], or { label, root, files } when the files are already listed. Folders that don't exist are skipped. */
async function find(query, places, { onProgress = () => {}, shouldStop = () => false, overview = false } = {}) {
  const files = new Map();
  let truncated = false;
  for (const place of places) {
    const walked = place.files ? { files: place.files, truncated: false } : await organizer.walk(place.root, { exclude: place.exclude, maxFiles: MAX_FILES, maxDepth: 10, skipBuild: true });
    truncated ||= walked.truncated;
    for (const f of walked.files) if (!files.has(f.full) && path.basename(f.full) !== organizer.LOG_NAME) files.set(f.full, { ...f, label: place.label, path: path.relative(place.root, f.full) });
  }
  const docs = [];
  let done = 0;
  for (const f of files.values()) {
    if (shouldStop()) break;
    const text = await textOf(f);
    if (text) docs.push({ path: f.path, place: f.label, text });
    if (++done % 10 === 0) onProgress(done, files.size);
  }
  if (overview) return { results: survey(docs), searched: docs.length, skipped: files.size - docs.length, truncated };
  return { results: rank(query, docs), searched: docs.length, skipped: files.size - docs.length, truncated };
}

module.exports = { find, rank, passages };
