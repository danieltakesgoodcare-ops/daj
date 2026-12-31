// The Today screen: what's worth doing now, from your due dates, flashcards, class times and how your practice exams went.
// Simple rules decide, not an AI, so it opens at once and always says why. Everything stays in DAJ's data folder.
"use strict";
const fsp = require("fs/promises");
const path = require("path");
const { dayOf } = require("./spaced");
const { semesterMap, bare } = require("./semester");

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TEST = /\b(exam|midterm|mid-term|final(?!\s+(draft|paper|project|report|essay))|quiz|test)\b/i;
const HEAT_DAYS = 84;

const toDate = (key) => { const [y, m, d, h = 23, mi = 59] = String(key).match(/\d+/g).map(Number); return new Date(y, m - 1, d, h, mi); };
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAway = (from, to) => Math.round((new Date(to.getFullYear(), to.getMonth(), to.getDate()) - new Date(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000);
const inDays = (n) => (n < 0 ? "Overdue" : n === 0 ? "Due today" : n === 1 ? "Due tomorrow" : `Due in ${n} days`);

/** Topics you've had trouble with, weakest first: from the newest try of each practice exam, and cards you keep forgetting. */
function weakSpots({ exams = [], cards = [] }, limit = 6) {
  const all = new Map();
  const add = (course, topic, got, max, at) => {
    const key = `${course}|${topic.toLowerCase()}`;
    const t = all.get(key) || { course, topic, got: 0, max: 0, at: 0 };
    t.got += got; t.max += max; t.at = Math.max(t.at, at);
    all.set(key, t);
  };
  for (const e of exams) { const last = e.attempts?.at(-1); for (const t of last?.topics || []) add(e.course, t.topic, t.got, t.max, last.at); }
  const sets = new Map();
  for (const c of cards) if (c.from === "cards" && c.reps > 0) { const k = `${c.course}|${c.title}`; const s = sets.get(k) || { course: c.course, title: c.title, reps: 0, lapses: 0, last: 0 }; s.reps += c.reps; s.lapses += c.lapses; s.last = Math.max(s.last, c.last || 0); sets.set(k, s); }
  for (const s of sets.values()) if (s.lapses >= 2) add(s.course, s.title, Math.max(0, s.reps - s.lapses * 2), s.reps, s.last);
  return [...all.values()].map((t) => ({ ...t, percent: Math.round((100 * t.got) / (t.max || 1)) })).filter((t) => t.max >= 1 && t.percent < 75).sort((a, b) => a.percent - b.percent || b.at - a.at).slice(0, limit);
}

/** Today's and tomorrow's classes in this semester, soonest first. */
function classTimes(config, now) {
  const out = [];
  for (const add of [0, 1]) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + add);
    const key = dayKey(d);
    if ((config.semesterStart && key < config.semesterStart) || (config.semesterEnd && key > config.semesterEnd)) continue;
    for (const c of config.classes || []) {
      if (c.project || c.semester || !c.start || !(c.days || []).includes(DAYS[d.getDay()])) continue;
      const at = (t) => { const [h, m] = t.split(":").map(Number); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m); };
      if (at(c.end || c.start) > now) out.push({ code: c.code, name: c.name || "", start: at(c.start).getTime(), end: at(c.end || c.start).getTime(), tomorrow: !!add });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * Up to five things to do now, most useful first. Each says why, about how long it takes, and what its button does.
 * due: calendar items ahead ({ title, code, date, end, done }), cardsDue: { course: count }, starts: exams and projects whose start day has come (semester.js)
 */
function planFor({ now, due = [], cardsDue = {}, weak = [], classes = [], fresh = 0, starts = [] }) {
  const list = [];
  const put = (score, icon, title, why, minutes, act) => list.push({ score, icon, title, why, minutes, act });
  const tested = new Set();
  for (const raw of due) {
    const e = { ...raw, title: bare(raw.title, raw.code) };
    if (e.done || e.codes) continue;
    const n = daysAway(now, toDate(e.end || e.date));
    if (TEST.test(e.title)) {
      if (n > 10 || n < 0 || tested.has(e.code)) continue;
      tested.add(e.code);
      if (e.code) put(99 - n * 4, "🎯", `Practice for ${e.title}`, `${e.code} · ${n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`}`, 25, { do: "exam", course: e.code });
    } else if (n <= 5) put(n <= 0 ? 100 : 92 - n * 9, n <= 1 ? "🔥" : "📝", e.title, `${e.code ? `${e.code} · ` : ""}${inDays(n)}`, 0, { do: "work", course: e.code || "", title: e.title });
  }
  // Big things that are still a while away. Closer ones are in the list above already.
  for (const e of starts.filter((x) => x.days > (x.kind === "exam" ? 10 : 5) && !(x.kind === "exam" && tested.has(x.code))).slice(0, 2)) {
    put(64 - e.days / 2, "🧭", e.kind === "exam" ? `Start studying for ${e.title}` : `Start ${e.title}`, `${e.code ? `${e.code} · ` : ""}due in ${e.days} days, and it's a big one`, 0, e.kind === "exam" && e.code ? { do: "exam", course: e.code } : { do: "work", course: e.code, title: e.title });
  }
  const count = Object.values(cardsDue).reduce((a, b) => a + b, 0);
  if (count) put(70 + Math.min(15, count / 2), "🃏", `Study ${count} flashcard${count === 1 ? "" : "s"}`, "They're due now, just before you'd forget them", Math.max(1, Math.round(count / 3)), { do: "cards" });
  for (const w of weak.slice(0, 2)) put(62 - w.percent / 4, "💪", `Work on ${w.topic}`, `${w.course.startsWith("@") ? "" : `${w.course} · `}you got ${w.percent}% on it last time`, 15, { do: "weak", course: w.course, topic: w.topic });
  const next = classes[0];
  if (next && !next.tomorrow && next.start - now.getTime() < 4 * 3600000 && next.start > now.getTime()) put(74, "⏰", `Warm up for ${next.code}`, `Class starts at ${new Date(next.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`, 5, { do: "warmup", course: next.code });
  if (fresh) put(45, "📥", `Sort ${fresh} new file${fresh === 1 ? "" : "s"}`, "They arrived in your folders", 2, { do: "sort" });
  const seen = new Map(); // at most two assignments from one class, so one class can't fill the list
  return list.sort((a, b) => b.score - a.score).filter((t) => { if (t.act.do !== "work") return true; const n = (seen.get(t.act.course) || 0) + 1; seen.set(t.act.course, n); return n <= 2; }).slice(0, 5).map(({ score, ...t }) => t);
}

/** Days in a row with some studying. Today only counts once you've done something, but not having started yet doesn't end it. */
function streakOf(days, today) {
  let n = 0;
  for (let d = days[today] ? today : today - 1; days[d]; d--) n++;
  return n;
}

/** @param {object} o file: data/activity.json */
function createToday({ file, getConfig, calendars, spaced, studio, inbox, now = () => new Date() }) {
  let cache = null;
  let queue = Promise.resolve();
  const load = async () => {
    if (cache) return cache;
    let v = null;
    try { v = JSON.parse(await fsp.readFile(file, "utf8")); } catch (err) { if (err.code !== "ENOENT" && !(err instanceof SyntaxError)) throw err; }
    return (cache = v && v.days && typeof v.days === "object" && !Array.isArray(v.days) ? v : { version: 1, days: {} });
  };
  /** Count something you studied: a card, an exam question, a tutor step. */
  const studied = (n = 1) => {
    const run = queue.then(async () => {
      const a = await load();
      const today = dayOf(now().getTime());
      a.days[today] = (a.days[today] || 0) + n;
      for (const d of Object.keys(a.days)) if (Number(d) < today - 800) delete a.days[d];
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(`${file}.tmp`, JSON.stringify(a));
      await fsp.rename(`${file}.tmp`, file);
    });
    queue = run.catch(() => {});
    return run;
  };
  async function view() {
    const at = now();
    const safe = (p, other) => Promise.resolve(p).catch(() => other); // one broken part never empties the whole screen
    const config = await safe(getConfig(), { classes: [] });
    const [due, cards, all, exams, fresh, activity, term] = await Promise.all([
      safe(calendars.view("@*"), { upcoming: [], sources: [] }), safe(spaced.due(), { byCourse: {}, total: 0, next: 0 }), safe(spaced.cards(), []), safe(studio.all("exam"), []), safe(inbox(), 0), safe(load(), { days: {} }), safe(calendars.termItems?.(), []),
    ]);
    const map = semesterMap({ now: at, config, items: term || [] });
    const weak = weakSpots({ exams, cards: all });
    const classes = classTimes(config, at);
    const today = dayOf(at.getTime());
    return {
      now: at.getTime(),
      plan: planFor({ now: at, due: due.upcoming, cardsDue: cards.byCourse, weak, classes, fresh, starts: map.startNow }),
      due: due.upcoming.filter((e) => daysAway(at, toDate(e.end || e.date)) <= 14).slice(0, 7).map((e) => ({ key: e.key, title: bare(e.title, e.code), code: e.code || "", date: e.end || e.date, days: daysAway(at, toDate(e.end || e.date)), test: TEST.test(e.title), can: !!e.key && !e.doneBy })),
      hasDates: due.sources.length > 0,
      cards: { due: Object.values(cards.byCourse).reduce((a, b) => a + b, 0), total: cards.total, next: cards.next },
      weak, classes: classes.slice(0, 5),
      exams: exams.filter((e) => e.attempts?.length).map((e) => ({ id: e.id, course: e.course, title: e.title, percent: e.attempts.at(-1).percent, at: e.attempts.at(-1).at })).sort((a, b) => b.at - a.at).slice(0, 5),
      streak: streakOf(activity.days, today),
      heat: Array.from({ length: HEAT_DAYS }, (_, i) => activity.days[today - HEAT_DAYS + 1 + i] || 0),
      weekday: at.getDay(),
      semester: map.hasDates && !map.over && map.weeks.some((w) => w.load) ? { current: map.current, begins: map.begins, count: map.count, most: map.most, weeks: map.weeks.map(({ n, load, level }) => ({ n, load, level })), heavy: map.heavy[0] || null } : null,
      setUp: !!(config.classes || []).length,
    };
  }
  return { view, studied };
}

module.exports = { createToday, planFor, weakSpots, classTimes, streakOf };
