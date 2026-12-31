// Due dates: your school calendars in DAJ. Paste the due dates from Halo, add a calendar link (such as Canvas's Calendar Feed), or add an .ics file.
// Everything is kept in DAJ's data folder on this computer. DAJ never asks for or keeps your school password.
"use strict";

const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const organizer = require("./organizer");
const { haloEvents, WEEKS: HALO_WEEKS } = require("./halo");

const SEMESTER = "@"; // "@Fall Semester - 2026" is every class in that semester, as in courses.js
const MAX_TEXT = 3 * 1024 * 1024; // a pasted page, a file, or one download
const MAX_EVENTS = 3000; // in one source
const MAX_SOURCES = 40;
const STALE_MS = 3 * 60 * 60 * 1000; // links are read again after 3 hours
const FAR_MS = 20 * 60 * 60 * 1000; // the rest of Halo's semester, once a day
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const MAX_DONE = 3000; // checked-off assignments kept; the oldest go first

/** What makes an assignment the same one when its date moves: its class and name. A Done check is kept by this. */
const keyOf = (e) => `${e.code || ""}|${e.title}`.toLowerCase().slice(0, 400);
/** Halo says it's handed in. */
const submitted = (e) => /submitted|completed|graded|turned in/i.test(e.status || "");
/** Weekly participation and attendance often need no hand-in, so they're one item for all classes instead of one per class. */
const participation = (e) => /\b(participation|attendance)\b/i.test(e.title || "");

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localKey = (d) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** "2026-12-14" or "2026-12-14T23:59" as a local Date. */
const toDate = (key) => { const [y, m, d, h = 0, mi = 0] = key.match(/\d+/g).map(Number); return new Date(y, m - 1, d, h, mi); };
const validDay = (y, m, d) => { const t = new Date(y, m, d); return t.getFullYear() === y && t.getMonth() === m && t.getDate() === d; };

// ---------- calendar files (.ics), such as Canvas's Calendar Feed ----------

const unescapeIcs = (s) => s.replace(/\\([\\;,nN])/g, (_, c) => (c === "n" || c === "N" ? "\n" : c));
/** An .ics date: all day ("20261214"), in UTC ("20261215T065900Z"), or local ("20261214T235900"). */
function icsDate(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (!validDay(+y, mo - 1, +d)) return null;
  if (h === undefined || /VALUE=DATE(?!-)/i.test(params)) return { date: `${y}-${mo}-${d}` };
  if (z) return { date: localKey(new Date(Date.UTC(+y, mo - 1, +d, +h, +mi))) }; // shown in this computer's time
  return { date: `${y}-${mo}-${d}T${h}:${mi}` };
}

/** Read the events in an .ics calendar. Returns [{ title, date, end?, where?, note?, link? }]. */
function parseIcs(text) {
  const lines = String(text).replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
  const events = [];
  let cur = null;
  for (const line of lines) {
    if (/^BEGIN:(VEVENT|VTODO)\b/i.test(line)) { cur = { component: line.split(":")[1].toUpperCase() }; continue; }
    if (/^END:(VEVENT|VTODO)\b/i.test(line)) {
      const due = cur && (cur.component === "VTODO" ? (cur.DUE || cur.DTSTART) : (cur.DTSTART || cur.DUE));
      const start = due && icsDate(due.value, due.params);
      if (start && cur.SUMMARY && !(cur.component === "VTODO" && /^COMPLETED$/i.test(cur.STATUS?.value || ""))) {
        const end = cur.DTEND && icsDate(cur.DTEND.value, cur.DTEND.params);
        const e = { title: tidyTitle(unescapeIcs(cur.SUMMARY.value)), date: start.date };
        // An all-day event's end is the next day, so it only counts when it spans several days.
        if (end && end.date !== start.date && !(start.date.length === 10 && toDate(end.date) - toDate(start.date) <= 86400000)) e.end = end.date;
        if (cur.LOCATION) e.where = unescapeIcs(cur.LOCATION.value).slice(0, 200);
        if (cur.DESCRIPTION) e.note = unescapeIcs(cur.DESCRIPTION.value).replace(/\s+/g, " ").trim().slice(0, 300);
        if (cur.URL && /^https:\/\//i.test(cur.URL.value)) e.link = cur.URL.value.slice(0, 500);
        if (e.title) events.push(e);
        if (events.length >= MAX_EVENTS) break;
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const m = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/i.exec(line);
    if (m && !cur[m[1].toUpperCase()]) cur[m[1].toUpperCase()] = { params: m[2], value: m[3] };
  }
  return events;
}

// ---------- pasted text, such as Halo's calendar or assignments page ----------

// Whole month and day names only, so "Decision 2" isn't December 2.
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?";
const WEEKDAY = "(?:(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\\b\\.?,?\\s+)?";
const DATE_RE = new RegExp([
  `\\b${WEEKDAY}${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`, // Sun, Dec 14, 2026
  `\\b${WEEKDAY}(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}(?:,?\\s+(\\d{4})\\b)?`, // 14 Dec 2026
  "\\b(\\d{4})-(\\d{2})-(\\d{2})\\b", // 2026-12-14
  `\\b${WEEKDAY}(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?\\b`, // 12/14/2026 or 12/14
].join("|"), "gi");
const TIME_RE = /\b(?:at\s+|@\s*)?(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\b|\b(?:at\s+|@\s*)?([01]?\d|2[0-3]):([0-5]\d)\b|\b(noon|midnight)\b/gi;
const ZONE_RE = /\(?\b(?:MST|MDT|PST|PDT|CST|CDT|EST|EDT|AZ|Arizona|Mountain|Pacific|Central|Eastern)(?:\s+(?:standard\s+)?time)?\b\)?/gi;

/** The year of a date written without one: the one nearest to today. */
function nearestYear(m, d, now) {
  let best = null;
  for (const y of [now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1]) {
    if (!validDay(y, m, d)) continue;
    const gap = Math.abs(new Date(y, m, d) - now);
    if (!best || gap < best.gap) best = { y, gap };
  }
  return best && best.y;
}

function datesIn(line, now) {
  const found = [];
  for (const m of line.matchAll(DATE_RE)) {
    let y, mo, d;
    if (m[1]) { mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); d = +m[2]; y = m[3] && +m[3]; }
    else if (m[5]) { mo = MONTHS.indexOf(m[5].slice(0, 3).toLowerCase()); d = +m[4]; y = m[6] && +m[6]; }
    else if (m[7]) { y = +m[7]; mo = +m[8] - 1; d = +m[9]; }
    else { mo = +m[10] - 1; d = +m[11]; y = m[12] && (m[12].length === 2 ? 2000 + +m[12] : +m[12]); }
    if (!y) y = mo >= 0 && mo < 12 && nearestYear(mo, d, now);
    if (!y || !validDay(y, mo, d)) continue;
    found.push({ index: m.index, length: m[0].length, date: `${y}-${pad(mo + 1)}-${pad(d)}` });
  }
  return found;
}
function timesIn(line) {
  const found = [];
  for (const m of line.matchAll(TIME_RE)) {
    let h, mi;
    if (m[6]) { h = m[6].toLowerCase() === "noon" ? 12 : 23; mi = m[6].toLowerCase() === "noon" ? 0 : 59; }
    else if (m[3]) { h = +m[1] % 12 + (m[3].toLowerCase() === "p" ? 12 : 0); mi = m[2] ? +m[2] : 0; if (+m[1] > 12 || +m[1] === 0) continue; }
    else { h = +m[4]; mi = +m[5]; }
    found.push({ index: m.index, length: m[0].length, time: `${pad(h)}:${pad(mi)}` });
  }
  return found;
}

const LABELS = /^(?:due(?:\s+date)?|deadline|date|due by|starts?|ends?|opens?|closes?|available(?:\s+until)?|until|by|on|at|from|to|and|through|thru|[-–—:|,•·*()\[\]]+)$/i;
function tidyTitle(s) {
  return String(s).replace(/[​ ]/g, " ").replace(/\s+/g, " ")
    .replace(/^[\s\-–—:|,•·*>#]+|[\s\-–—:|,•·*]+$/g, "")
    .replace(/^(?:\d+\.\s+)/, "").slice(0, 160).trim();
}
/** What is left of a line once its dates, times and words like "Due" are taken out. */
function titleOf(line, spans) {
  let s = line;
  for (const sp of [...spans].sort((a, b) => b.index - a.index)) s = `${s.slice(0, sp.index)} ${s.slice(sp.index + sp.length)}`;
  s = s.replace(ZONE_RE, " ").replace(/\b(?:due(?:\s+date)?|deadline|available until|due by)\b\s*:?/gi, " ");
  const kept = s.split(/\s+/).filter(Boolean);
  while (kept.length && LABELS.test(kept[kept.length - 1])) kept.pop();
  while (kept.length && LABELS.test(kept[0])) kept.shift();
  return tidyTitle(kept.join(" "));
}
const meaningful = (t) => /[a-z]{3,}/i.test(t) && !/^(?:today|tomorrow|yesterday|this week|next week|upcoming|overdue|past due|completed|submitted|not submitted|calendar|assignments?|points?|\d+\s*(?:pts?|points))$/i.test(t);

/**
 * Read due dates in text copied from a page, such as Halo's calendar or a class's assignments.
 * A line with a date is one item. Its name is the rest of the line or, if that's only a date, the line just above.
 * Returns [{ title, date, end? }].
 */
function parsePasted(text, now = new Date()) {
  const lines = String(text).slice(0, MAX_TEXT).split(/\r?\n/).map((l) => l.replace(/\t/g, " ").trim());
  const events = [];
  const seen = new Set();
  let lastTitle = { text: "", at: -10 };
  for (const [i, line] of lines.entries()) {
    if (!line) continue;
    const dates = line.length <= 600 ? datesIn(line, now) : [];
    if (!dates.length) {
      const t = tidyTitle(line);
      if (meaningful(t) && t.length <= 160) lastTitle = { text: t, at: i };
      continue;
    }
    const times = timesIn(line).filter((t) => !dates.some((d) => t.index < d.index + d.length && d.index < t.index + t.length));
    let title = titleOf(line, [...dates, ...times]);
    if (!meaningful(title)) title = i - lastTitle.at <= 3 ? lastTitle.text : "";
    if (!title) continue;
    // "Topic 3: Dec 8 – Dec 14" is a week; anything else with two dates is due on the last one.
    const last = dates[dates.length - 1];
    const time = times.length ? times[times.length - 1].time : "";
    const e = { title, date: time ? `${last.date}T${time}` : last.date };
    if (dates.length > 1 && dates[0].date !== last.date) { e.from = dates[0].date; }
    const key = `${e.title.toLowerCase()}|${e.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    events.push(e);
    if (events.length >= MAX_EVENTS) break;
  }
  return events;
}

// ---------- which class an item belongs to ----------

/** The class an item is about, by its code (BIO-101, bio101), a nickname you added, or the class's full name. Returns the code or "". */
function classFor(event, classes) {
  const real = classes.filter((c) => !c.project);
  if (event.course) { // Halo says which class section each item is in, such as ESG-374-WF700A
    const section = real.find((c) => organizer.courseRegex(c.code)?.test(event.course));
    if (section) return section.code;
  }
  const text = [event.title, event.where, event.note, event.course].filter(Boolean).join(" ");
  const byCode = real.find((c) => organizer.courseRegex(c.code)?.test(text));
  if (byCode) return byCode.code;
  const w = organizer.words(text);
  const named = real.find((c) => [...String(c.aka || "").split(","), c.name].map((n) => organizer.words(n || "")).some((n, i, all) => n.trim().length >= (i === all.length - 1 ? 5 : 2) && w.includes(n)));
  return named ? named.code : "";
}

/**
 * Everything Halo has shown this semester, for the Semester screen: Halo's own list only has the next weeks in it.
 * A reading of the weeks `skip` to `skip + weeks` from now replaces what was known for those days, so an assignment that moved or went away leaves.
 * Days that have passed stay, and so does the Sunday between two readings, because schools start their weeks on Sunday or Monday.
 */
function joinTerm(had, read, now, skip, weeks) {
  const at = (days) => dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
  const sunday = -now.getDay();
  const from = skip ? at(sunday + skip * 7 + 1) : at(0), to = at(sunday + (skip + weeks) * 7), old = at(-200);
  const same = (e) => `${e.course || ""}|${e.title}|${e.date}`.toLowerCase();
  const listed = new Set(read.map(same));
  const kept = (Array.isArray(had) ? had : []).filter((e) => { const d = e.date.slice(0, 10); return d >= old && (d < from || d >= to) && !listed.has(same(e)); });
  return [...kept, ...read].sort((a, b) => a.date.localeCompare(b.date)).slice(-MAX_EVENTS);
}

// ---------- links ----------

/** A calendar link someone pasted: https, or webcal (which is https for calendars). Returns the https link or "". */
function feedUrl(text) {
  const s = String(text || "").trim();
  if (/\s/.test(s) || s.length > 2000) return "";
  const url = s.replace(/^webcals?:\/\//i, "https://");
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.includes(".") ? u.href : "";
  } catch { return ""; }
}
const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ""; } };

// ---------- the list you keep ----------

function createCalendars({ file, getConfig, fetchText = defaultFetch, now = () => new Date(), halo = null, google = null, icloud = null }) {
  let cache = null;
  let refreshing = null;
  let haloReader = halo; // { connect, read, disconnect } in the desktop app; null when DAJ runs without it
  let googleReader = google; // { has, readCalendarAndTasks } in the desktop app
  let icloudReader = icloud; // { view, readIcloudCalendarEvents } in the desktop app
  const load = async () => {
    if (cache) return cache;
    try {
      const v = JSON.parse(await fsp.readFile(file, "utf8"));
      cache = { sources: Array.isArray(v.sources) ? v.sources : [], done: v.done && typeof v.done === "object" && !Array.isArray(v.done) ? v.done : {} };
    } catch { cache = { sources: [], done: {} }; }
    return cache;
  };
  let saving = Promise.resolve();
  const save = () => (saving = saving.catch(() => {}).then(async () => { // one after another: Halo's far weeks can come in while you check something off
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(cache, null, 2));
    await fsp.rename(tmp, file);
  }));
  const readText = (text, when) => (/BEGIN:VCALENDAR/i.test(text) ? parseIcs(text) : parsePasted(text, when));

  async function readFeed(src) {
    try {
      const text = await fetchText(src.url);
      if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("That link didn't give a calendar. Copy the whole Calendar Feed link again.");
      src.events = parseIcs(text);
      src.read = now().toISOString();
      src.error = "";
    } catch (e) {
      src.error = String(e.message || e).slice(0, 200);
      src.tried = now().toISOString();
    }
  }
  /** Read Halo's calendar again, with the sign-in you gave in DAJ's Halo window. */
  async function readHalo(src) {
    try {
      const result = await haloReader.read();
      if (!result || !result.signedIn) {
        src.signedOut = true;
        src.error = "Halo signed you out. Click Connect Halo to sign in again.";
      } else {
        src.events = haloEvents(result).slice(0, MAX_EVENTS);
        src.term = joinTerm(src.term, src.events, now(), 0, HALO_WEEKS);
        src.read = now().toISOString();
        src.signedOut = false;
        src.error = "";
      }
    } catch (e) {
      src.error = `DAJ couldn't read Halo: ${String(e.message || e).slice(0, 160)}`;
    }
    src.tried = now().toISOString();
  }
  /** Read the weeks after those, up to the end of the semester. It takes a few minutes, so once a day and behind everything else. Without it only the Semester screen knows less. */
  async function readHaloFar(src) {
    const end = (await getConfig()).semesterEnd;
    const weeks = end ? Math.ceil((toDate(end) - now()) / (7 * 86400000)) + 1 - HALO_WEEKS : 0;
    if (weeks < 1 || src.signedOut || src.error || now() - new Date(src.farTried || 0) < FAR_MS) return;
    src.farTried = now().toISOString();
    const far = { skip: HALO_WEEKS, weeks: Math.min(weeks, 14) };
    const result = await haloReader.read(far).catch(() => null);
    if (result?.signedIn && result.items?.length) src.term = joinTerm(src.term, haloEvents(result), now(), far.skip, far.weeks);
    await save();
  }
  const readFar = async () => { const src = (await load()).sources.find((s) => s.kind === "halo"); if (src && haloReader) await readHaloFar(src); };
  /** Read only the user's own Google events and dated, open tasks. Failed reads keep the last good copy. */
  async function readGoogle(src) {
    try {
      src.events = (await googleReader.readCalendarAndTasks({ now: now() })).slice(0, MAX_EVENTS);
      src.read = now().toISOString();
      src.error = "";
    } catch (e) {
      src.error = String(e.message || e).slice(0, 200);
    }
    src.tried = now().toISOString();
  }
  /** Read Apple Calendar events and server-exposed VTODOs; failed reads keep the last good copy. */
  async function readIcloud(src) {
    try {
      src.events = (await icloudReader.readIcloudCalendarEvents({ now: now() })).slice(0, MAX_EVENTS);
      src.read = now().toISOString();
      src.error = "";
    } catch (e) {
      src.error = String(e.message || e).slice(0, 200);
    }
    src.tried = now().toISOString();
  }
  /** Read links and Halo again when they haven't been read for a while. */
  async function refresh(force = false) {
    if (refreshing) return refreshing;
    refreshing = (async () => {
      const data = await load();
      const stale = (s) => force || !s.read || now() - new Date(s.tried || s.read) > STALE_MS;
      const due = data.sources.filter((s) => (s.kind === "link" || (s.kind === "halo" && haloReader && !s.signedOut) || (s.kind === "google" && googleReader) || (s.kind === "icloud" && icloudReader)) && stale(s));
      if (!due.length) return;
      await Promise.all(due.map((s) => s.kind === "halo" ? readHalo(s) : s.kind === "google" ? readGoogle(s) : s.kind === "icloud" ? readIcloud(s) : readFeed(s)));
      await save();
      if (due.some((s) => s.kind === "halo")) readFar().catch(() => {});
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  /** Show Halo so you can sign in, then read your due dates from it. */
  async function connectHalo() {
    if (!haloReader) throw fail("Connecting Halo works in the DAJ app. Open DAJ from its desktop shortcut.");
    const signedIn = await haloReader.connect();
    if (!signedIn) throw fail("Halo wasn't connected. Click Connect Halo and sign in, then wait for your calendar to show.");
    const data = await load();
    let src = data.sources.find((s) => s.kind === "halo");
    if (!src) { src = { id: "halo", kind: "halo", name: "Halo", code: "", added: now().toISOString(), events: [] }; data.sources.unshift(src); }
    src.signedOut = false;
    await readHalo(src);
    await save();
    if (src.error) throw fail(src.error);
    readFar().catch(() => {});
    return src;
  }

  /** Turn the optional Google read source on after the user grants its incremental scope. */
  async function connectGoogle() {
    if (!googleReader) throw fail("Google Calendar and Tasks reading works in the DAJ app.");
    if (!(await googleReader.has("calendarRead"))) throw fail("Google hasn't granted the Calendar read access DAJ needs.");
    const data = await load();
    let src = data.sources.find((s) => s.kind === "google");
    if (!src) { src = { id: "google", kind: "google", name: "Google Calendar and Tasks", code: "", added: now().toISOString(), events: [] }; data.sources.unshift(src); }
    await readGoogle(src);
    await save();
    if (src.error) throw fail(src.error);
    return src;
  }
  async function disableGoogle() {
    const data = await load();
    data.sources = data.sources.filter((s) => s.kind !== "google");
    await save();
  }
  async function googleState() {
    const data = await load();
    const src = data.sources.find((s) => s.kind === "google");
    const g = await googleReader?.view().catch(() => null);
    return { available: !!g?.available, connected: !!g?.connected, granted: !!g?.calendarRead, enabled: !!src, last: src?.read || "", error: src?.error || "", count: src?.events?.length || 0 };
  }
  async function connectIcloud() {
    if (!icloudReader) throw fail("iCloud Calendar reading works in the DAJ app.");
    if (!(await icloudReader.view()).icloud?.connected) throw fail("Connect iCloud Calendar in DAJ first.");
    const data = await load();
    let src = data.sources.find((s) => s.kind === "icloud");
    if (!src) { src = { id: "icloud", kind: "icloud", name: "Apple Calendar", code: "", added: now().toISOString(), events: [] }; data.sources.unshift(src); }
    await readIcloud(src);
    await save();
    if (src.error) throw fail(src.error);
    return src;
  }
  async function disableIcloud() {
    const data = await load();
    data.sources = data.sources.filter((s) => s.kind !== "icloud");
    await save();
  }
  async function icloudState() {
    const data = await load();
    const src = data.sources.find((s) => s.kind === "icloud");
    const v = await icloudReader?.view().catch(() => null);
    return { available: !!v?.icloud?.available, connected: !!v?.icloud?.connected, enabled: !!src, last: src?.read || "", error: src?.error || "", count: src?.events?.length || 0 };
  }

  /** Add a calendar link, or pasted text or an .ics file. Items with no class in them go to `code`, the class you added them for. */
  async function add({ text, code = "", name = "" }) {
    const data = await load();
    const raw = String(text || "");
    if (!raw.trim()) throw fail("Paste the due dates or a calendar link first.");
    if (raw.length > MAX_TEXT) throw fail("That's too much text. Paste one page at a time.");
    if (data.sources.length >= MAX_SOURCES) throw fail("You have a lot of calendars added. Remove some you don't need, then try again.");
    const config = await getConfig();
    const forClass = config.classes.some((c) => c.code === code && !c.project) ? code : "";
    const url = feedUrl(raw);
    const src = { id: crypto.randomUUID(), added: now().toISOString(), code: forClass, name: String(name || "").slice(0, 80) };
    if (url) {
      if (data.sources.some((s) => s.url === url)) throw fail("That calendar link is already added.");
      Object.assign(src, { kind: "link", url, name: src.name || hostOf(url), events: [] });
      await readFeed(src);
      if (!src.read) throw fail(`DAJ couldn't read that calendar link: ${src.error}`);
    } else {
      if (/^\s*(https?|webcals?):\/\//i.test(raw) && !/\n/.test(raw.trim())) throw fail("Use the full https calendar link, such as Canvas's Calendar Feed link.");
      const events = readText(raw, now());
      if (!events.length) throw fail("DAJ found no dates in that. Copy the page that lists the due dates, with the dates showing, and paste it again.");
      Object.assign(src, { kind: /BEGIN:VCALENDAR/i.test(raw) ? "file" : "pasted", events, name: src.name || (/BEGIN:VCALENDAR/i.test(raw) ? "Calendar file" : "Pasted due dates") });
    }
    data.sources.push(src);
    await save();
    return src;
  }
  async function remove(id) {
    const data = await load();
    if (id === "halo" && haloReader) await haloReader.disconnect().catch(() => {}); // DAJ forgets Halo's sign-in too
    data.sources = data.sources.filter((s) => s.id !== id);
    await save();
  }

  /** The classes a class page or chat covers: one class, or every class in a semester. */
  const groupCodes = (config, code) => {
    if (code === "@*") return { codes: config.classes.filter((c) => !c.project).map((c) => c.code), whole: true, current: true }; // General inquiries
    if (typeof code === "string" && code.startsWith(SEMESTER)) {
      const semester = code.slice(1);
      return { codes: config.classes.filter((c) => !c.project && (c.semester || config.semester) === semester).map((c) => c.code), whole: true, current: semester === config.semester };
    }
    return { codes: config.classes.some((c) => c.code === code && !c.project) ? [code] : [], whole: false };
  };

  /** Items for a class or a semester, oldest first. Each has { title, date, end?, from?, code, source }. term: also the weeks Halo's list leaves out. */
  async function itemsFor(code, { term = false } = {}) {
    const config = await getConfig();
    const data = await load();
    const { codes, whole, current } = groupCodes(config, code);
    if (!codes.length) return [];
    const items = [];
    for (const s of data.sources) {
      for (const e of term && s.term ? s.term : s.events || []) {
        if (s.kind === "halo" && /^\(?\d+(?:\.\d+)?\s*pts?\)?\s*due\s+in\b/i.test(e.title)) continue; // a nameless item saved before 0.3.4
        const cls = classFor(e, config.classes) || s.code;
        if (codes.includes(cls) || (whole && current && !cls)) items.push({ ...e, code: cls, source: s.name, sourceKind: s.kind });
      }
    }
    const done = data.done || {};
    const mark = (e) => {
      const key = keyOf(e);
      return { ...e, key, done: !!done[key] || submitted(e), ...(submitted(e) ? { doneBy: "halo" } : done[key] ? { doneBy: "you" } : {}) };
    };
    let out = items.map(mark);
    if (whole) {
      // One "participation in all classes" item a day, in place of one per class. It's done once every class's is.
      const groups = new Map();
      out = out.filter((e) => {
        if (!participation(e) || !e.code) return true;
        const day = e.date.slice(0, 10);
        if (!groups.has(day)) groups.set(day, []);
        groups.get(day).push(e);
        return false;
      });
      for (const [day, list] of groups) {
        const weeks = new Set(list.map((e) => (/\bweek\s*(\d+)/i.exec(e.title) || [])[1] || ""));
        const title = weeks.size === 1 && [...weeks][0] ? `Week ${[...weeks][0]} participation in all classes` : "Participation in all classes";
        const g = { title, date: list.map((e) => e.date).sort().pop(), code: "", codes: [...new Set(list.map((e) => e.code))], parts: list.map((e) => `${e.code}: ${e.title}`), source: list[0].source, sourceKind: list[0].sourceKind, group: "participation" };
        const key = `participation|${day}`;
        out.push({ ...g, key, done: !!done[key] || list.every((e) => e.done), ...(done[key] ? { doneBy: "you" } : list.every((e) => e.done) ? { doneBy: list.every((e) => e.doneBy === "halo") ? "halo" : "classes" } : {}) });
      }
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Check an assignment off, or back on. It leaves the due-date lists, and DAJ takes it off your planners (calsync.js). */
  async function setDone(key, on = true) {
    key = String(key || "").toLowerCase().slice(0, 400);
    if (!key.includes("|")) throw fail("Which assignment? Click its checkbox again.");
    const data = await load();
    data.done ||= {};
    if (on) data.done[key] = now().toISOString();
    else delete data.done[key];
    const keys = Object.keys(data.done);
    if (keys.length > MAX_DONE) for (const k of keys.sort((a, b) => data.done[a].localeCompare(data.done[b])).slice(0, keys.length - MAX_DONE)) delete data.done[k];
    await save();
  }

  /** What a class page shows: what's coming up, what was due lately, and where the dates came from. */
  async function view(code) {
    refresh().catch(() => {}); // in the background; the next look shows anything new
    const data = await load();
    const items = await itemsFor(code);
    const today = dayKey(now());
    const lately = dayKey(new Date(now().getTime() - 7 * 86400000));
    const ahead = items.filter((e) => (e.end || e.date).slice(0, 10) >= today);
    return {
      code,
      upcoming: ahead.filter((e) => !e.done).slice(0, 200),
      done: items.filter((e) => e.done && e.date.slice(0, 10) >= lately).slice(-50),
      recent: items.filter((e) => !e.done && (e.end || e.date).slice(0, 10) < today && e.date.slice(0, 10) >= lately).slice(-20),
      sources: data.sources.map((s) => ({ id: s.id, kind: s.kind, name: s.name, code: s.code, count: (s.events || []).length, read: s.read || s.added, error: s.error || "", host: s.url ? hostOf(s.url) : "" })),
      halo: { available: !!haloReader, connected: data.sources.some((s) => s.kind === "halo" && !s.signedOut) },
      google: await googleState(),
      icloud: await icloudState(),
    };
  }

  /** Due dates for the AI to read with a question in a class or "All classes" chat, grouped by week so "what's due this week" is easy. */
  async function forChat(code) {
    const items = await itemsFor(code);
    if (!items.length) return "";
    const t = now();
    const today = new Date(t.getFullYear(), t.getMonth(), t.getDate());
    const monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
    const at = (days) => { const d = new Date(monday); d.setDate(monday.getDate() + days); return d; };
    const short = (d) => `${DAY_NAMES[d.getDay()].slice(0, 3)} ${MONTH_NAMES[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
    const when = (key) => {
      const d = toDate(key);
      const time = key.length > 10 ? `, ${(d.getHours() % 12) || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}` : "";
      return `${short(d)}${time}`;
    };
    const many = new Set(items.map((e) => e.code)).size > 1 || code.startsWith(SEMESTER);
    const line = (e) => `- ${e.from ? `${when(e.from)} to ` : ""}${e.end ? `${when(e.date)} to ${when(e.end)}` : when(e.date)}: ${many ? `${e.code || "No class matched"}: ` : ""}${e.title}${e.points ? ` (${e.points} pts)` : ""}${e.done ? (e.doneBy === "halo" && e.status ? ` [${e.status.toLowerCase()}]` : " [done]") : ""}`;
    const weeks = [
      { name: "Last week", from: at(-7), to: at(0) },
      { name: `This week (${short(at(0))} to ${short(at(6))})`, from: at(0), to: at(7) },
      { name: `Next week (${short(at(7))} to ${short(at(13))})`, from: at(7), to: at(14) },
      { name: "Later", from: at(14), to: at(120) },
    ];
    const parts = [];
    let count = 0;
    for (const w of weeks) {
      const inWeek = items.filter((e) => { const d = toDate(e.end || e.date); return d >= w.from && d < w.to; });
      const room = Math.max(0, 80 - count);
      if (!inWeek.length || !room) continue;
      count += Math.min(room, inWeek.length);
      parts.push(`${w.name}:\n${inWeek.slice(0, room).map(line).join("\n")}${inWeek.length > room ? `\n…and ${inWeek.length - room} more` : ""}`);
    }
    if (!parts.length) return "";
    return `Today is ${DAY_NAMES[today.getDay()]}, ${MONTH_NAMES[today.getMonth()]} ${today.getDate()}, ${today.getFullYear()}. Due dates and events from my school calendars:\n\n${parts.join("\n\n")}`;
  }

  /** Every due date of this semester, and where they came from (semester.js). */
  const termItems = async () => itemsFor(SEMESTER + ((await getConfig()).semester || ""), { term: true });
  const from = async () => { const list = (await load()).sources; return { count: list.length, halo: { available: !!haloReader, connected: list.some((s) => s.kind === "halo" && !s.signedOut) } }; };

  return { add, remove, refresh, view, itemsFor, termItems, from, setDone, forChat, connectHalo, connectGoogle, disableGoogle, googleState, connectIcloud, disableIcloud, icloudState, setHalo: (h) => { haloReader = h || null; }, setGoogle: (g) => { googleReader = g || null; }, setIcloud: (p) => { icloudReader = p || null; } };
}

/** Download a calendar link: https only, at most 3 MB, given up after 20 seconds. */
async function defaultFetch(url) {
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(20000), headers: { Accept: "text/calendar, text/plain;q=0.5" } });
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 || res.status === 404 ? "the school says that link isn't valid any more. Copy a fresh one." : `the school's server answered ${res.status}.`);
  if (!res.url.startsWith("https://")) throw new Error("the link moved to a page that isn't secure.");
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_TEXT) { reader.cancel(); throw new Error("the calendar is too big."); }
    parts.push(value);
  }
  return Buffer.concat(parts).toString("utf8");
}

module.exports = { createCalendars, parseIcs, parsePasted, classFor, feedUrl, keyOf };
