// The Semester screen: every week with what's due, which weeks are heavy, and when to start the big things.
// Simple rules decide, not an AI, so it opens at once and always says why. It only reads: your due dates come from calendar.js.
"use strict";

const DAY = 86400000;
const MAX_WEEKS = 30;
const NEAR = 5; // big things due this many days before another one take time away from it

/**
 * What an assignment is, from its name. weight: how much work it is, when a normal homework is 2.
 * lead: how many days before it's due to start. big: worth planning for.
 */
const KINDS = {
  final: { kind: "exam", name: "A final exam", weight: 7, lead: 14, big: true },
  exam: { kind: "exam", name: "An exam", weight: 5, lead: 10, big: true },
  last: { kind: "project", name: "A final project", weight: 6, lead: 21, big: true },
  project: { kind: "project", name: "A project or paper", weight: 4, lead: 14, big: true },
  large: { kind: "project", weight: 4, lead: 10, big: true }, // told by its points, see below
  step: { kind: "work", weight: 2, lead: 5 }, // a proposal, outline or draft,
  lab: { kind: "work", weight: 2, lead: 3 },
  quiz: { kind: "work", weight: 2, lead: 3 },
  homework: { kind: "work", weight: 2, lead: 3 },
  small: { kind: "work", weight: 0.5, lead: 1 },
  other: { kind: "work", weight: 1.5, lead: 3 },
};
const MADE = "projects?|papers?|essays?|reports?|presentations?|portfolio|speech|drafts?"; // what a final or midterm can also be
const FINAL = new RegExp(`\\bfinal\\b(?!\\s+(?:${MADE}|version|submission|reflection|grades?)\\b)`, "i");
const EXAM = new RegExp(`\\b(?:exams?|midterms?|mid-terms?|tests?|practicum|lab practicals?)\\b(?!\\s+(?:${MADE}|plan|cases?|bench|results)\\b)`, "i");
const NOT_YET = /(?<!\b(?:literature|design|code)\s)\breview\b|\b(?:practice|study guide|corrections?|reflection|prep(?:aration)?|sign[- ]?up|survey)\b/i; // "Exam 1 review" isn't an exam
const LAB = /\b(?:pre-?labs?|labs?|laborator(?:y|ies))\b/i;
const WORK = /\b(?:projects?|clc|literature review|papers?|essays?|reports?|presentations?|speech|capstone|portfolio|thesis|benchmark|case study|poster|design review)\b/i;
const STEP = /\b(?:proposal|outline|drafts?|topics?|approval|bibliography|check-?point|milestone|status)\b/i;
const SMALL = /\b(?:discussions?|dqs?|posts?|repl(?:y|ies)|readings?|surveys?|syllabus|introductions?|attendance|participation|reflections?|check-?ins?|acknowledge?ments?)\b/i;
const HOMEWORK = /\b(?:problem sets?|psets?|assignments?|worksheets?|exercises?)\b/i;
function kindOf(title) {
  const t = String(title || "");
  const real = !NOT_YET.test(t);
  if (SMALL.exec(t)?.index < 2) return KINDS.small; // "Discussion: ideas for the final project" is a discussion
  if (real && EXAM.test(t)) return FINAL.test(t) ? KINDS.final : KINDS.exam;
  if (/\bquiz(?:zes)?\b/i.test(t)) return KINDS.quiz;
  if (/\b(?:homeworks?|hw)\b/i.test(t)) return KINDS.homework; // also "Homework and Short Essay"
  if (real && FINAL.test(t) && ![WORK, LAB, SMALL, HOMEWORK].some((x) => x.test(t))) return KINDS.final; // just "Final"
  if (LAB.test(t) && !/\bprojects?\b/i.test(t)) return KINDS.lab;
  if (real && WORK.test(t)) return STEP.test(t) ? KINDS.step : /\bfinal\b|\bcapstone\b/i.test(t) ? KINDS.last : KINDS.project;
  if (SMALL.test(t) || !real) return KINDS.small;
  return HOMEWORK.test(t) ? KINDS.homework : KINDS.other;
}

const parts = (key) => String(key).match(/\d+/g).map(Number);
const dayOf = (key) => { const [y, m, d] = parts(key); return new Date(y, m - 1, d); };
const clock = (key) => { const [y, m, d, h = 0, mi = 0] = parts(key); return new Date(y, m - 1, d, h, mi).getTime(); };
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const plus = (d, days) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days);
const apart = (a, b) => Math.round((plus(b, 0) - plus(a, 0)) / DAY); // whole days, also across a clock change
const monday = (d) => plus(d, -((d.getDay() + 6) % 7));
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const middle = (list) => { const s = list.filter(Boolean).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** A title without the class code it starts with, because the code is shown beside it. */
const bare = (title, code) => { const t = String(title).trim(); const c = String(code || "").replace(/[^a-z0-9]+/gi, "[^a-z0-9]*"); return (c && t.replace(new RegExp(`^${c}[\\s:–-]+`, "i"), "")) || t; };

/** The same assignment can come from Halo and from your own calendar. One is enough: same class, same day, same name. */
function once(items) {
  const seen = new Map();
  for (const e of items) {
    const key = `${e.code}|${e.date.slice(0, 10)}|${e.title.toLowerCase().replace(/\b(?:due|deadline)\b/g, "").replace(/[^a-z0-9]+/g, "")}`;
    const had = seen.get(key);
    if (!had) seen.set(key, e);
    else if (e.done && !had.done) seen.set(key, { ...had, done: true });
  }
  return [...seen.values()];
}

/** Every assignment with its kind, work and the day to start. Items: { title, code, date, points, done, key } */
function planned(items, from) {
  const usual = new Map(); // what a normal assignment in each class is worth
  for (const e of items) if (e.points > 0) usual.set(e.code, [...(usual.get(e.code) || []), e.points]);
  const list = items.map((e) => {
    let kind = kindOf(e.title);
    let name = kind.name;
    const normal = middle(usual.get(e.code) || []);
    if (!kind.big && kind !== KINDS.step && (usual.get(e.code) || []).length >= 4 && e.points >= 50 && e.points >= normal * 2.5) { kind = KINDS.large; name = `Something worth ${e.points} points, when most here are worth ${normal},`; }
    return { ...e, due: dayOf(e.date), kind: kind.kind, weight: kind.weight, big: !!kind.big, lead: kind.lead, name };
  }).sort((a, b) => a.due - b.due || b.weight - a.weight || a.title.localeCompare(b.title));
  const big = list.filter((e) => e.big);
  for (const [i, e] of big.entries()) {
    const before = [];
    for (let j = i - 1; j >= 0 && apart(big[j].due, e.due) <= NEAR; j--) if (!big[j].done) before.unshift(big[j]);
    const more = Math.min(8, before.length * 4);
    const start = plus(e.due, -(e.lead + more));
    e.start = start < from ? from : start;
    const last = before.at(-1);
    e.why = `${e.name} needs about ${e.lead} days${last ? `, plus ${more} because ${before.length > 1 ? `${before.length} other big things are` : `${last.code ? `${last.code} ` : ""}${last.title} is`} due just before` : ""}`;
  }
  return list;
}

/** "2 exams, 1 project, 4 smaller things", and the two that are closest together. */
function reasonFor(items) {
  const big = items.filter((e) => e.big);
  const n = (kind) => big.filter((e) => e.kind === kind).length;
  const out = [n("exam") && count(n("exam"), "exam"), n("project") && count(n("project"), "project or paper", "projects or papers"), items.length - big.length && count(items.length - big.length, "smaller thing")].filter(Boolean).join(", ");
  let close = null;
  for (let i = 1; i < big.length; i++) { const days = apart(big[i - 1].due, big[i].due); if (!close || days < close.days) close = { days, a: big[i - 1], b: big[i] }; }
  const name = (e) => `${e.code ? `${e.code} ` : ""}${e.title}`;
  return close && close.days <= 3 ? `${out}. ${name(close.a)} and ${name(close.b)} are ${close.days ? `${count(close.days, "day")} apart` : "on the same day"}` : out;
}

/**
 * Is this something to hand in or a test, in one of your classes? Everything from a school calendar is. Your own Google or Apple
 * calendar also has the class meetings, work and games in it, so there it needs the class's name and a word like exam or homework.
 */
function forSchool(e, mine) {
  if (!e || !e.date || e.group === "participation") return false;
  const own = /^(?:google|icloud)$/.test(e.sourceKind || "");
  if (e.code ? !mine.has(e.code) : own) return false;
  if (!own) return true;
  const kind = kindOf(e.title);
  const minutes = e.end && e.end.length > 10 && e.date.length > 10 ? (clock(e.end) - clock(e.date)) / 60000 : 0;
  return kind.big || (kind !== KINDS.other && minutes <= 30);
}
/** When it's due. An all-day event in your own calendar ends the next day, so its first day counts. */
const dueOf = (e) => (e.end && !(e.date.length === 10 && /^(?:google|icloud)$/.test(e.sourceKind || "")) ? e.end : e.date);

/**
 * The whole semester. config: the organizer's settings (semester, semesterStart, semesterEnd, classes).
 * items: from calendar.js, for every class in it.
 */
function semesterMap({ now, config = {}, items = [] }) {
  const today = plus(now, 0);
  const classes = (config.classes || []).filter((c) => !c.project && (!c.semester || c.semester === config.semester)).map((c) => ({ code: c.code, name: c.name || "" }));
  const mine = new Set(classes.map((c) => c.code));
  const first = config.semesterStart ? dayOf(config.semesterStart) : null;
  const last = config.semesterEnd ? dayOf(config.semesterEnd) : null;
  let list = items.filter((e) => forSchool(e, mine)).map((e) => ({ key: e.key || "", title: bare(e.title, e.code), code: e.code || "", date: dueOf(e), points: Number(e.points) || 0, done: !!e.done, doneBy: e.doneBy || "" }));
  list = once(list).filter((e) => dayOf(e.date) >= (first ? monday(first) : plus(monday(today), -35)) && (!last || dayOf(e.date) <= plus(monday(last), 13))); // finals can be the week after
  const dates = list.map((e) => dayOf(e.date)).sort((a, b) => a - b);
  const from = monday(first || (dates[0] && dates[0] < today ? dates[0] : today));
  const until = last && !dates.some((d) => d > plus(monday(last), 6)) ? last : dates.at(-1) || today;
  const total = Math.max(1, Math.min(MAX_WEEKS, Math.floor(apart(from, until) / 7) + 1));
  const plan = planned(list, first && first > from ? first : from);

  const weeks = Array.from({ length: total }, (_, i) => {
    const start = plus(from, i * 7);
    const mineNow = plan.filter((e) => { const n = apart(start, e.due); return n >= 0 && n < 7; });
    return { n: i + 1, start, items: mineNow, load: mineNow.reduce((a, e) => a + e.weight, 0), left: mineNow.filter((e) => !e.done) };
  });
  const usual = middle(weeks.map((w) => w.load));
  const crowded = (w) => { const large = w.items.filter((e) => e.big); return large.length > 1 || large.some((e) => e.weight >= KINDS.last.weight); }; // one normal exam isn't a heavy week
  for (const w of weeks) w.level = !w.load ? "free" : w.load < usual * 0.7 ? "light" : w.load >= Math.max(usual * 1.6, usual + 4) && crowded(w) ? "heavy" : w.load >= usual * 1.25 ? "busy" : "normal";
  const thin = !dates.length || (!!last && apart(dates.at(-1), last) > 21); // Halo only shows the next weeks at first
  if (thin) for (const w of weeks) if (!w.load && !(dates.length && w.start <= dates.at(-1))) w.level = "unknown";
  for (const w of weeks.filter((x) => x.level === "heavy").sort((a, b) => b.load - a.load).slice(5)) w.level = "busy"; // when everything is heavy, nothing is

  const at = apart(from, today);
  const current = at < 0 ? 0 : Math.floor(at / 7) + 1; // 0: it hasn't started
  const heavy = weeks.filter((w) => w.level === "heavy" && w.n >= current && w.left.length).map((w) => {
    const quiet = weeks.filter((o) => o.n < w.n && o.n >= w.n - 3 && o.n >= current && o.load <= usual * 0.8).sort((a, b) => a.load - b.load || b.n - a.n)[0];
    return { n: w.n, from: dayKey(w.start), to: dayKey(plus(w.start, 6)), reason: reasonFor(w.left), tip: quiet ? `Week ${quiet.n} before it is quiet, so get ahead then.` : "" };
  });
  const show = (e) => ({ key: e.key, title: e.title, code: e.code, date: e.date, kind: e.kind, big: e.big, done: e.done, can: !!e.key && !/^(?:halo|classes)$/.test(e.doneBy), days: apart(today, e.due), ...(e.big ? { start: dayKey(e.start), why: e.why } : {}) });
  const open = plan.filter((e) => e.big && !e.done && e.due >= today);
  return {
    now: now.getTime(), today: dayKey(today), semester: config.semester || "", hasDates: !!(first && last),
    begins: first ? Math.max(0, apart(today, first)) : 0, over: !!last && today > plus(monday(last), 13), current: current > total ? 0 : current, count: total,
    classes, other: list.some((e) => !e.code),
    weeks: weeks.map((w) => ({ n: w.n, from: dayKey(w.start), to: dayKey(plus(w.start, 6)), load: Math.round(w.load * 10) / 10, level: w.level, items: w.items.map(show) })),
    most: Math.max(1, ...weeks.map((w) => w.load)),
    heavy, startNow: open.filter((e) => e.start <= today).slice(0, 6).map(show), startNext: open.filter((e) => e.start > today).sort((a, b) => a.start - b.start).slice(0, 4).map(show),
    ahead: { exams: open.filter((e) => e.kind === "exam").length, projects: open.filter((e) => e.kind === "project").length },
    knownTo: dates.length ? dayKey(dates.at(-1)) : "", thin,
  };
}

/** The start days as a calendar file (.ics) for any calendar app: one all-day event for each exam and project, with an alert at 9 AM. */
function startFile(map, now = new Date()) {
  const text = (s) => String(s).replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  /** Lines longer than 75 bytes go on in the next line after a space, without cutting a letter in half. */
  const fold = (line) => {
    const out = [];
    let part = "", size = 0;
    for (const ch of line) { const n = Buffer.byteLength(ch); if (size + n > 74) { out.push(part); part = " "; size = 1; } part += ch; size += n; }
    return [...out, part].join("\r\n");
  };
  const flat = (key) => key.slice(0, 10).replace(/-/g, "");
  const stamp = `${now.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`;
  const day = (key) => dayOf(key).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const events = map.weeks.flatMap((w) => w.items).filter((e) => e.big && !e.done && e.start >= map.today).map((e) => [
    "BEGIN:VEVENT", `UID:start-${require("crypto").createHash("sha256").update(`${e.code}|${e.title}|${e.date.slice(0, 10)}`.toLowerCase()).digest("hex").slice(0, 24)}@daj`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${flat(e.start)}`, `DTEND;VALUE=DATE:${flat(dayKey(plus(dayOf(e.start), 1)))}`,
    `SUMMARY:${text(`Start: ${e.code ? `${e.code} ` : ""}${e.title}`)}`, `DESCRIPTION:${text(`Due ${day(e.date)}. ${e.why}. From DAJ.`)}`, "TRANSP:TRANSPARENT",
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Start today", "TRIGGER:PT9H", "END:VALARM", "END:VEVENT"]);
  return { events: events.length, text: `${["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DAJ//Semester//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:DAJ start days", ...events.flat(), "END:VCALENDAR"].map(fold).join("\r\n")}\r\n` };
}

function createSemester({ getConfig, calendars, now = () => new Date() }) {
  async function view() {
    const config = await getConfig();
    calendars.refresh().catch(() => {}); // in the background; the next look shows anything new
    const at = now();
    return { ...semesterMap({ now: at, config, items: await calendars.termItems() }), from: await calendars.from() };
  }
  const file = async () => startFile(await view(), now());
  return { view, file };
}

module.exports = { createSemester, semesterMap, startFile, kindOf, bare };
