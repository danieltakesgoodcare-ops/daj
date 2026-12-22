// Flashcards due: brings each Studio flashcard back just before you'd forget it, and turns quiz questions you missed into cards.
// The timing is FSRS-5 (the free, open-source scheduler Anki also offers) with its standard settings, aiming for 90% remembered.
// Everything stays in data/review.json on this computer. No AI runs during a review, so it's quick on any laptop.
"use strict";
const fsp = require("fs/promises");
const path = require("path");
const { tidyNumber } = require("./public/grade");

// FSRS-5's standard weights (open-spaced-repetition). w[0..3]: first stability for Forgot, Hard, Got it, Easy.
const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
const DECAY = -0.5;
const FACTOR = 19 / 81; // with DECAY, the chance of remembering after S days is exactly 90%
const RETAIN = 0.9;
const DAY = 86400000;
const STEP = 10 * 60000; // a card you forgot comes back in 10 minutes
const ROLLOVER = 4; // a study day starts at 4 AM, so a late-night review still counts as that day
const MAX_DAYS = 36500;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const firstDifficulty = (g) => clamp(W[4] - Math.exp(W[5] * (g - 1)) + 1, 1, 10);
/** The chance of remembering a card with stability s after t days. */
const recall = (t, s) => Math.pow(1 + (FACTOR * t) / s, DECAY);
const daysFor = (s) => clamp(Math.round((s / FACTOR) * (Math.pow(RETAIN, 1 / DECAY) - 1)), 1, MAX_DAYS);

/** Which study day a moment falls on (days since 1970, local time, starting at 4 AM). */
function dayOf(ms) {
  const d = new Date(ms - ROLLOVER * 3600000);
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
}
/** 4 AM local time, `days` study days after the one `ms` is in. */
function dayStart(ms, days) {
  const d = new Date(ms - ROLLOVER * 3600000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, ROLLOVER).getTime();
}

/**
 * What each answer would do to a card: grades 1 Forgot, 2 Hard, 3 Got it, 4 Easy.
 * @param {{s:number,d:number,last:number,reps:number,lapses:number}|null} card null for a card never studied
 * @returns {Array<{grade:number,s:number,d:number,days:number,due:number}>} index 0 is Forgot
 */
function schedule(card, now = Date.now()) {
  const out = [1, 2, 3, 4].map((g) => {
    let s, d;
    if (!card) {
      s = W[g - 1];
      d = firstDifficulty(g);
    } else {
      const t = Math.max(0, dayOf(now) - dayOf(card.last));
      const r = recall(t, card.s);
      if (t === 0) s = card.s * Math.exp(W[17] * (g - 3 + W[18])); // again the same day
      else if (g === 1) s = Math.min(card.s, W[11] * Math.pow(card.d, -W[12]) * (Math.pow(card.s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r)));
      else s = card.s * (1 + Math.exp(W[8]) * (11 - card.d) * Math.pow(card.s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
      const moved = card.d - W[6] * (g - 3) * ((10 - card.d) / 9);
      d = clamp(W[7] * firstDifficulty(4) + (1 - W[7]) * moved, 1, 10);
    }
    s = clamp(s, 0.01, MAX_DAYS);
    return { grade: g, s, d, days: g === 1 ? 0 : daysFor(s) };
  });
  // Easier answers always wait longer: Hard < Got it < Easy.
  out[1].days = Math.min(out[1].days, out[2].days);
  out[2].days = Math.max(out[2].days, out[1].days + 1);
  out[3].days = Math.max(out[3].days, out[2].days + 1);
  for (const o of out) o.due = o.days ? dayStart(now, o.days) : now + STEP;
  return out;
}

/** The card after one answer. */
function answer(card, grade, now = Date.now()) {
  const o = schedule(card, now)[grade - 1];
  return { s: o.s, d: o.d, due: o.due, last: now, reps: (card?.reps || 0) + 1, lapses: (card?.lapses || 0) + (card && grade === 1 ? 1 : 0) };
}

const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const keyOf = (item, n) => `${item}:${n}`;

/**
 * @param {object} o
 * @param {string} o.file where the cards' timing is kept (data/review.json)
 * @param {(id:string) => Promise<object>} o.item a Studio item by id (studio.js get)
 * @param {() => number} [o.now]
 */
function createSpaced({ file, item, now = Date.now }) {
  let cache = null;
  let loading = null;
  let queue = Promise.resolve();
  const fresh = () => ({ version: 1, cards: {} });
  function load() {
    if (cache) return Promise.resolve(cache);
    loading ??= (async () => {
      let raw;
      try { raw = await fsp.readFile(file, "utf8"); } catch (err) {
        if (err.code === "ENOENT") return (cache = fresh());
        throw err; // busy for a moment (antivirus, a sync app): try again next time, and never start over
      }
      let v = null;
      try { v = JSON.parse(raw); } catch { /* broken */ }
      if (v && v.cards && typeof v.cards === "object" && !Array.isArray(v.cards)) return (cache = v);
      await fsp.rename(file, `${file}.unreadable-${Date.now()}`); // keep the broken one; if this fails, nothing is written over it
      return (cache = fresh());
    })().finally(() => { loading = null; });
    return loading;
  }
  async function store() {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.tmp`;
    await fsp.writeFile(temp, JSON.stringify(cache));
    await fsp.rename(temp, file);
  }
  /** One change at a time, so two quick answers can't undo each other. */
  const change = (fn) => { const run = queue.then(async () => { await load(); const out = await fn(cache.cards); await store(); return out; }); queue = run.catch(() => {}); return run; };
  const view = (id, c, at) => ({ id, item: c.item, n: c.n, from: c.from, course: c.course, title: c.title, front: c.front, back: c.back, due: c.due, reps: c.reps, next: schedule(c, at).map((o) => ({ days: o.days, minutes: o.days ? 0 : STEP / 60000 })) });

  /** Cards whose flashcard set or quiz was deleted some other way go, so they can't block a review. */
  async function prune() {
    const { cards } = await load();
    const gone = [];
    for (const id of new Set(Object.values(cards).map((c) => c.item))) {
      try { await item(id); } catch (err) { if (err.status === 404) gone.push(id); }
    }
    if (gone.length) await change((all) => { for (const k of Object.keys(all)) if (gone.includes(all[k].item)) delete all[k]; });
  }

  /** The front and back of card n of a Studio flashcard deck or quiz, read from the item itself. */
  async function content(id, n) {
    const it = await item(id);
    if (it.kind === "cards" && it.data.cards[n]) { const c = it.data.cards[n]; return { from: "cards", course: it.course, title: it.title, front: c.front, back: c.back }; }
    if (it.kind === "exam" && it.data.questions[n]) { const q = it.data.questions[n]; return { from: "exam", course: it.course, title: it.title, topic: q.topic, front: q.question, back: `${q.type === "choice" ? q.choices[q.answer] : q.type === "number" ? `${tidyNumber(q.value)}${q.unit ? ` ${q.unit}` : ""}` : q.points.join("\n")}${q.why ? `\n\n${q.why}` : ""}` }; }
    if (it.kind === "quiz" && it.data.questions[n]) { const q = it.data.questions[n]; return { from: "quiz", course: it.course, title: it.title, front: q.question, back: `${q.choices[q.answer]}${q.why ? `\n\n${q.why}` : ""}` }; }
    throw bad("That card isn't there anymore.", 404);
  }

  return {
    /** Cards due now (optionally in one class), soonest first, and how many are due in each class. */
    async due(course = "") {
      await prune();
      const at = now();
      const { cards } = await load();
      const list = [];
      const byCourse = {};
      let next = 0;
      for (const [id, c] of Object.entries(cards)) {
        if (c.due > at) { if (!next || c.due < next) next = c.due; continue; }
        byCourse[c.course] = (byCourse[c.course] || 0) + 1;
        if (!course || c.course === course) list.push(view(id, c, at));
      }
      list.sort((a, b) => a.due - b.due);
      return { cards: list, total: Object.keys(cards).length, byCourse, next };
    },
    /** Where each card of one Studio item stands, for the buttons under a flipped card. */
    async forItem(id) {
      const at = now();
      const it = await item(id);
      const { cards } = await load();
      const count = it.kind === "cards" ? it.data.cards.length : it.kind === "quiz" || it.kind === "exam" ? it.data.questions.length : 0;
      return Array.from({ length: count }, (_, n) => { const c = cards[keyOf(id, n)]; return c ? view(keyOf(id, n), c, at) : { id: keyOf(id, n), item: id, n, reps: 0, next: schedule(null, at).map((o) => ({ days: o.days, minutes: o.days ? 0 : STEP / 60000 })) }; });
    },
    /**
     * Record one answer. A quiz question you got right only counts if it's already a card;
     * one you missed becomes a card that comes back tomorrow (you just read why).
     */
    async rate({ item: id, n, grade }) {
      n = Number(n);
      grade = Number(grade);
      if (!/^[0-9a-f-]{36}$/.test(String(id)) || !Number.isInteger(n) || n < 0 || ![1, 2, 3, 4].includes(grade)) throw bad("That answer couldn't be saved.");
      let info;
      try { info = await content(id, n); } catch (err) {
        if (err.status === 404) await change((cards) => { delete cards[keyOf(id, n)]; });
        throw err;
      }
      return change((cards) => {
        const key = keyOf(id, n);
        const old = cards[key];
        if (info.from !== "cards" && !old && grade !== 1) return null;
        const at = now();
        const next = answer(old || null, grade, at);
        if (info.from !== "cards" && !old) next.due = dayStart(at, 1);
        cards[key] = { item: id, n, ...info, ...next };
        return view(key, cards[key], at);
      });
    },
    /** Every card, for progress (today.js). */
    async cards() { return Object.values((await load()).cards); },
    /** A Studio item was deleted: its cards go too. */
    async forget(id) {
      return change((cards) => { let gone = 0; for (const k of Object.keys(cards)) if (cards[k].item === id) { delete cards[k]; gone++; } return gone; });
    },
  };
}

module.exports = { createSpaced, schedule, answer, dayOf, dayStart, recall, W };
