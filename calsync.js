// Due dates out to your planners: Google Calendar, Google Tasks and Apple's iCloud Calendar (which shows on an iPhone).
// Every assignment from Halo, Canvas or a pasted list becomes one event with an alert 1 week before and 1 day before.
// By default it goes in DAJ's own "DAJ due dates" calendar; on iCloud, the user can choose another calendar. DAJ only
// updates or removes its own events. Google stays in DAJ's calendar; Google Tasks go in "DAJ assignments".
// iCloud has no sign-in button for apps: you make an app-specific password at account.apple.com and type it into DAJ once.
"use strict";
const crypto = require("crypto");
const fsp = require("fs/promises");
const { parseIcs } = require("./calendar");
const { saveJson } = require("./save");

const NAME = "DAJ due dates";
const TASKS = "DAJ assignments";
const WEEK = 7 * 24 * 60, DAY = 24 * 60; // alert times, in minutes before
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const gone = (what) => Object.assign(new Error(`${what} is gone`), { gone: what }); // the person deleted DAJ's calendar or list: make it again
const idOf = (e) => crypto.createHash("sha1").update((e.key || `${e.code}|${e.title}`).toLowerCase()).digest("hex"); // the same assignment keeps its id when its date moves; e.key is the same text, or one per day for "participation in all classes"
const versionOf = (e) => crypto.createHash("sha1").update(`${e.code}|${e.title}|${e.date}|${e.end || ""}`).digest("hex").slice(0, 16);
const titleOf = (e) => `${e.code ? `${e.code}: ` : ""}${e.title}`.slice(0, 250);
const pad = (n) => String(n).padStart(2, "0");
const addDays = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMinutes = (local, n) => { const [y, m, d, h, mi] = local.match(/\d+/g).map(Number); const t = new Date(Date.UTC(y, m - 1, d, h, mi + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`; };
const icsEscape = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (local) => local.replace(/[-:]/g, "") + "00";
const xmlText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const xmlUnescape = (s) => String(s || "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&");

/** One assignment as an iCalendar event with the two alerts. Times are "floating", so they show at the same clock time on the phone. */
function icsEvent(e, uid) {
  const timed = e.date.length > 10;
  const start = timed ? `DTSTART:${icsTime(e.date)}` : `DTSTART;VALUE=DATE:${e.date.replace(/-/g, "")}`;
  const end = timed ? `DTEND:${icsTime(addMinutes(e.date, 30))}` : `DTEND;VALUE=DATE:${addDays(e.date, 1).replace(/-/g, "")}`;
  const alarm = (before) => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEscape(titleOf(e))}`, `TRIGGER:-P${before}`, "END:VALARM"];
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DAJ//Due dates//EN", "BEGIN:VEVENT", `UID:${uid}@daj`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    start, end, `SUMMARY:${icsEscape(titleOf(e))}`, `DESCRIPTION:${icsEscape(`Due ${e.date.replace("T", " ")}. From ${e.source || "your school calendar"}, sent by DAJ.`)}`,
    ...alarm("7D"), ...alarm("1D"), "END:VEVENT", "END:VCALENDAR"].join("\r\n") + "\r\n";
}

/**
 * google: from google.js. lock: { lock, unlock } for the iCloud password. items(): upcoming assignments [{ title, date, end?, code, source }].
 * fetch and urls only change in tests.
 */
function createCalSync({ file, google, lock, items, fetch = globalThis.fetch, urls = {} }) {
  const CAL = urls.calendar || "https://www.googleapis.com/calendar/v3";
  const TASK = urls.tasks || "https://tasks.googleapis.com/tasks/v1";
  const ICLOUD = urls.icloud || "https://caldav.icloud.com";
  let saved = null;
  let running = null;
  const load = async () => (saved ||= await fsp.readFile(file, "utf8").then(JSON.parse).catch(() => ({})));
  const save = () => saveJson(file, () => saved);

  async function view() {
    const s = await load();
    const g = await google?.view().catch(() => null);
    return {
      google: { available: !!g?.available, connected: !!g?.calendar, email: g?.email || "", on: !!s.google?.on, last: s.google?.last || "", problem: s.google?.problem || "", count: Object.keys(s.google?.events || {}).length },
      icloud: { available: !!lock, connected: !!s.icloud?.password, appleId: s.icloud?.appleId || "", last: s.icloud?.last || "", problem: s.icloud?.problem || "", count: Object.keys(s.icloud?.events || {}).length, targetCalendar: s.icloud?.targetCalendar || "", targetCalendarName: s.icloud?.targetCalendarName || NAME },
      running: !!running,
    };
  }

  // ---------- Google Calendar and Google Tasks ----------
  async function googleSync(list) {
    const s = await load();
    const g = (s.google ||= { on: true, events: {}, tasks: {} });
    // Still there? Someone may have deleted DAJ's calendar or task list since the last send.
    const missing = (err) => { if (err.upstream === 404 || err.upstream === 410) return true; throw err; };
    if (g.calendarId && await google.json(`${CAL}/calendars/${encodeURIComponent(g.calendarId)}`).then(() => false, missing)) throw gone("calendar");
    if (g.listId && await google.json(`${TASK}/users/@me/lists/${encodeURIComponent(g.listId)}`).then(() => false, missing)) throw gone("list");
    if (!g.calendarId) {
      const made = await google.json(`${CAL}/calendars`, { method: "POST", body: JSON.stringify({ summary: NAME, description: "Due dates from Halo and your other school calendars. Made and kept up to date by DAJ." }) });
      g.calendarId = made.id;
      await save();
    }
    if (!g.listId) {
      const made = await google.json(`${TASK}/users/@me/lists`, { method: "POST", body: JSON.stringify({ title: TASKS }) });
      g.listId = made.id;
      await save();
    }
    let sent = 0;
    g.dates ||= {};
    const active = new Set(), finished = new Set();
    const events = `${CAL}/calendars/${encodeURIComponent(g.calendarId)}/events`;
    const tasks = `${TASK}/lists/${encodeURIComponent(g.listId)}/tasks`;
    const gone404 = (err) => { if (err.upstream !== 404 && err.upstream !== 410) throw err; }; // already deleted by hand: fine
    for (const e of list) {
      const id = idOf(e), v = versionOf(e);
      if (e.done) {
        // Checked off in DAJ, or handed in on Halo: off the calendar, and ticked in Google Tasks.
        finished.add(id);
        if (!g.events[id] && (!g.tasks[id] || g.tasks[id].done)) continue;
        if (g.events[id]) { await google.json(`${events}/daj${id}`, { method: "DELETE" }).catch(gone404); delete g.events[id]; }
        if (g.tasks[id] && !g.tasks[id].done) { await google.json(`${tasks}/${encodeURIComponent(g.tasks[id].id)}`, { method: "PATCH", body: JSON.stringify({ status: "completed" }) }).catch(gone404); g.tasks[id].done = true; }
        sent++;
        await save();
        continue;
      }
      active.add(id);
      g.dates[id] = e.date;
      if (g.events[id] === v && g.tasks[id]?.v === v && !g.tasks[id].done) continue;
      const timed = e.date.length > 10;
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const body = {
        id: `daj${id}`, status: "confirmed", summary: titleOf(e), description: `Due ${e.date.replace("T", " ")}. From ${e.source || "your school calendar"}, sent by DAJ.`,
        start: timed ? { dateTime: `${e.date}:00`, timeZone: zone } : { date: e.date },
        end: timed ? { dateTime: `${addMinutes(e.date, 30)}:00`, timeZone: zone } : { date: addDays(e.date, 1) },
        reminders: { useDefault: false, overrides: [{ method: "popup", minutes: WEEK }, { method: "popup", minutes: DAY }] },
      };
      if (g.events[id] !== v) {
        const at = `${CAL}/calendars/${encodeURIComponent(g.calendarId)}/events`;
        try {
          if (g.events[id]) await google.json(`${at}/daj${id}`, { method: "PUT", body: JSON.stringify(body) });
          else {
            try { await google.json(at, { method: "POST", body: JSON.stringify(body) }); } catch (err) {
              if (err.upstream !== 409) throw err;
              await google.json(`${at}/daj${id}`, { method: "PUT", body: JSON.stringify(body) }); // it's there already
            }
          }
        } catch (err) {
          if (err.upstream === 404 || err.upstream === 410) throw gone("calendar");
          throw err;
        }
        g.events[id] = v;
      }
      if (g.tasks[id]?.v !== v || g.tasks[id].done) {
        // Google Tasks keep only the day, not the time. A task you un-check in DAJ opens again.
        const task = { title: titleOf(e), notes: body.description, due: `${e.date.slice(0, 10)}T00:00:00.000Z`, status: "needsAction" };
        const at = `${TASK}/lists/${encodeURIComponent(g.listId)}/tasks`;
        const old = g.tasks[id]?.id;
        const post = () => google.json(at, { method: "POST", body: JSON.stringify(task) }).catch((err) => { throw err.upstream === 404 || err.upstream === 410 ? gone("list") : err; });
        const made = old ? await google.json(`${at}/${encodeURIComponent(old)}`, { method: "PATCH", body: JSON.stringify(task) }).catch((err) => { if (err.upstream === 404) return post(); throw err; })
          : await post();
        g.tasks[id] = { id: made.id, v };
      }
      sent++;
      await save();
    }
    // Assignments no longer on the list (removed, renamed, or now part of one "participation in all classes" item) come off too.
    // As with iCloud: never on an empty list, and never for past ones or ones whose date DAJ didn't keep.
    const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("en-CA");
    for (const id of Object.keys(g.events)) {
      if (!list.length || active.has(id) || finished.has(id) || !g.dates[id] || g.dates[id].slice(0, 10) < yesterday) continue;
      await google.json(`${events}/daj${id}`, { method: "DELETE" }).catch(gone404);
      delete g.events[id];
      if (g.tasks[id]) { await google.json(`${tasks}/${encodeURIComponent(g.tasks[id].id)}`, { method: "DELETE" }).catch(gone404); delete g.tasks[id]; }
      delete g.dates[id];
      await save();
    }
    return sent;
  }

  // ---------- iCloud Calendar (CalDAV) ----------
  const auth = (c) => `Basic ${Buffer.from(`${c.appleId}:${lock.unlock(c.password)}`).toString("base64")}`;
  async function dav(c, url, method, body, headers = {}) {
    const r = await fetch(url, { method, headers: { Authorization: auth(c), "Content-Type": body?.startsWith("BEGIN:") ? "text/calendar; charset=utf-8" : "application/xml; charset=utf-8", ...headers }, body, redirect: "follow" });
    if (r.status === 401) throw fail("Apple didn't accept that Apple ID and app-specific password. Make a new app-specific password at account.apple.com and connect again.", 401);
    return r;
  }
  const hrefIn = (xml, tag) => {
    const m = new RegExp(`<(?:\\w+:)?${tag}[^>]*>\\s*<(?:\\w+:)?href[^>]*>([^<]+)<`, "i").exec(xml);
    return m ? m[1].trim() : "";
  };
  /** Find (or make) the "DAJ due dates" calendar in iCloud. */
  async function icloudCalendar(c) {
    if (c.calendar) return c.calendar;
    const find = (tag) => `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><${tag}/></d:prop></d:propfind>`;
    let r = await dav(c, `${ICLOUD}/`, "PROPFIND", find("d:current-user-principal"), { Depth: "0" });
    const principal = hrefIn(await r.text(), "current-user-principal");
    if (!principal) throw fail("iCloud didn't say where your calendars are.", 502);
    const base = new URL(principal, r.url || `${ICLOUD}/`);
    r = await dav(c, base.href, "PROPFIND", find("c:calendar-home-set"), { Depth: "0" });
    const home = hrefIn(await r.text(), "calendar-home-set");
    if (!home) throw fail("iCloud didn't say where your calendars are.", 502);
    const url = new URL(`${new URL(home, base).href.replace(/\/?$/, "/")}daj-due-dates/`);
    const made = await dav(c, url.href, "MKCALENDAR", `<?xml version="1.0"?><c:mkcalendar xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:set><d:prop><d:displayname>${xmlText(NAME)}</d:displayname><c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set></d:prop></d:set></c:mkcalendar>`);
    if (!made.ok && made.status !== 405) throw fail(`iCloud wouldn't make the "${NAME}" calendar (${made.status}).`, 502); // 405: it's there already
    c.calendar = url.href;
    await save();
    return c.calendar;
  }
  async function listIcloudCalendars(c) {
    if (!c?.password) throw fail("Connect iCloud Calendar in DAJ first.");
    const find = (tag) => `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><${tag}/></d:prop></d:propfind>`;
    let r = await dav(c, `${ICLOUD}/`, "PROPFIND", find("d:current-user-principal"), { Depth: "0" });
    let principal = hrefIn(await r.text(), "current-user-principal");
    if (!principal) throw fail("iCloud didn't say where your calendars are.", 502);
    const principalUrl = new URL(principal, `${ICLOUD}/`);
    r = await dav(c, principalUrl.href, "PROPFIND", find("c:calendar-home-set"), { Depth: "0" });
    const homePath = hrefIn(await r.text(), "calendar-home-set");
    if (!homePath) throw fail("iCloud didn't say where your calendars are.", 502);
    const home = new URL(homePath, principalUrl);
    const props = `<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:resourcetype/><d:displayname/></d:prop></d:propfind>`;
    r = await dav(c, home.href, "PROPFIND", props, { Depth: "1" });
    if (!r.ok && r.status !== 207) throw fail(`iCloud couldn't list your calendars (${r.status}).`, 502);
    const listing = await r.text();
    const responses = [...listing.matchAll(/<(?:\w+:)?response\b[^>]*>([\s\S]*?)<\/(?:\w+:)?response>/gi)].map((m) => m[1]);
    return responses.map((block) => {
      const href = /<(?:\w+:)?href\b[^>]*>([^<]+)<\//i.exec(block)?.[1];
      const displayname = /<(?:\w+:)?displayname\b[^>]*>([\s\S]*?)<\//i.exec(block)?.[1];
      return href ? { url: new URL(xmlUnescape(href), home).href, name: xmlUnescape(displayname || "Apple Calendar"), isCalendar: /<(?:\w+:)?calendar\b/i.test(block) } : null;
    }).filter((x) => x?.isCalendar && x.url !== home.href).map(({ url, name }) => ({ url, name }));
  }
  async function readIcloudCalendarEvents({ now = new Date() } = {}) {
    const c = (await load()).icloud;
    if (!c?.password) throw fail("Connect iCloud Calendar in DAJ first.");
    const calendars = await listIcloudCalendars(c);
    const start = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    const end = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 42));
    const stamp = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const query = (component) => `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="${component}">${component === "VEVENT" ? `<c:expand start="${stamp(start)}" end="${stamp(end)}"/>` : ""}<c:time-range start="${stamp(start)}" end="${stamp(end)}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
    const out = [];
    for (const calendar of calendars) {
      if (calendar.name.trim().toLowerCase() === NAME.toLowerCase() || /daj-due-dates\/?$/i.test(new URL(calendar.url).pathname)) continue;
      for (const component of ["VEVENT", "VTODO"]) {
        const result = await dav(c, calendar.url, "REPORT", query(component), { Depth: "1" });
        if (result.status === 404 || result.status === 410) break;
        if (!result.ok && result.status !== 207) throw fail(`iCloud couldn't read ${calendar.name} (${result.status}).`, 502);
        const xml = await result.text();
        const data = [...xml.matchAll(/<(?:\w+:)?calendar-data\b[^>]*>([\s\S]*?)<\/(?:\w+:)?calendar-data>/gi)].map((m) => xmlUnescape(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")));
        for (const source of data) {
          const text = source.replace(/BEGIN:VEVENT[\s\S]*?END:VEVENT/gi, (event) => /^UID:daj-[^@\r\n]+@daj$/im.test(event) ? "" : event);
          for (const event of parseIcs(text)) out.push({ ...event, source: "Apple Calendar" });
        }
      }
    }
    return out.slice(0, 3000);
  }
  async function availableIcloudCalendars() {
    const c = (await load()).icloud;
    if (!c?.password) throw fail("Connect iCloud Calendar in DAJ first.");
    return (await listIcloudCalendars(c)).filter((calendar) => calendar.name.trim().toLowerCase() !== NAME.toLowerCase() && !/daj-due-dates\/?$/i.test(new URL(calendar.url).pathname));
  }
  async function setIcloudCalendar(url) {
    const s = await load();
    const c = s.icloud;
    if (!c?.password) throw fail("Connect iCloud Calendar in DAJ first.");
    url = String(url || "").trim();
    if (url) {
      const calendars = await availableIcloudCalendars();
      const choice = calendars.find((calendar) => calendar.url === url);
      if (!choice) throw fail("That iCloud calendar isn't in your account. Refresh the list and choose again.");
      c.targetCalendar = choice.url;
      c.targetCalendarName = choice.name;
    } else {
      delete c.targetCalendar;
      delete c.targetCalendarName;
    }
    c.events ||= {};
    await save();
    await run();
    const result = await view();
    if (result.icloud?.problem) throw fail(result.icloud.problem, 502);
    return result;
  }
  const uidIn = (ics) => /^UID:([^\r\n]+)/im.exec(ics)?.[1]?.trim() || "";
  async function deleteOwnedIcloudEvent(c, record) {
    if (!record?.href || !record.uid) return;
    const current = await dav(c, record.href, "GET");
    if (current.status === 404 || current.status === 410) return;
    if (!current.ok) throw fail(`iCloud couldn't check a DAJ event (${current.status}).`, 502);
    if (uidIn(await current.text()) !== record.uid) return; // never change an event whose UID is not DAJ's
    const removed = await dav(c, record.href, "DELETE");
    if (removed.status === 404 || removed.status === 410) return;
    if (!removed.ok) throw fail(`iCloud couldn't remove a DAJ event (${removed.status}).`, 502);
  }
  async function putCustomIcloudEvent(c, calendar, id, event, uid, previous) {
    let href = previous?.href || `${calendar}daj-${id}.ics`;
    const check = async (candidate) => {
      const r = await dav(c, candidate, "GET");
      if (r.status === 404 || r.status === 410) return "free";
      if (!r.ok) throw fail(`iCloud couldn't check a calendar event (${r.status}).`, 502);
      return uidIn(await r.text()) === uid ? "owned" : "occupied";
    };
    let state = await check(href);
    if (state === "occupied") {
      for (let attempt = 0; attempt < 8 && state === "occupied"; attempt++) {
        href = `${calendar}daj-${id}-${crypto.randomUUID()}.ics`;
        state = await check(href);
      }
      if (state === "occupied") throw fail("iCloud couldn't find a free place for a DAJ event.", 502);
    }
    const r = await dav(c, href, "PUT", icsEvent(event, `daj-${id}`));
    if (!r.ok) throw fail(`iCloud said ${r.status} for ${titleOf(event)}.`, 502);
    return href;
  }
  async function icloudSync(list, all = list) {
    const s = await load();
    const c = s.icloud;
    c.events ||= {};
    // Keep one target mode for the entire run. A settings change queues a new run.
    const selectedCalendar = c.targetCalendar || "";
    let target, defaultCalendar = c.calendar || "";
    if (selectedCalendar) {
      target = selectedCalendar;
      const r = await dav(c, target, "PROPFIND", `<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>`, { Depth: "0" });
      if (r.status === 404 || r.status === 410) throw fail("The selected iCloud calendar is no longer available. Choose another calendar.");
      if (!r.ok && r.status !== 207) throw fail(`iCloud couldn't check the selected calendar (${r.status}).`, 502);
    } else {
      const fresh = !c.calendar;
      target = await icloudCalendar(c);
      defaultCalendar = target;
      if (!fresh) {
        const r = await dav(c, target, "PROPFIND", `<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>`, { Depth: "0" });
        if (r.status === 404 || r.status === 410) throw gone("icloud");
      }
    }
    let sent = 0;
    const active = new Set();
    for (const e of list) {
      const id = idOf(e), v = versionOf(e);
      active.add(id);
      const raw = c.events[id];
      const previous = typeof raw === "string" ? { v: raw, calendar: defaultCalendar, href: `${defaultCalendar}${id}.ics`, uid: `${id}@daj` } : raw;
      const uid = selectedCalendar ? `daj-${id}@daj` : `${id}@daj`;
      const href = selectedCalendar ? (previous?.calendar === target ? previous.href : `${target}daj-${id}.ics`) : `${target}${id}.ics`;
      if (previous?.v === v && previous.calendar === target && previous.href === href && previous.uid === uid) continue;
      if (selectedCalendar) {
        const actualHref = await putCustomIcloudEvent(c, target, id, e, uid, previous?.calendar === target ? previous : null);
        // Write the replacement before removing the old copy, so a failed move
        // never leaves the assignment without a calendar event.
        if (previous && (previous.calendar !== target || previous.href !== actualHref)) await deleteOwnedIcloudEvent(c, previous);
        c.events[id] = { v, calendar: target, href: actualHref, uid, date: e.date };
      } else {
        const r = await dav(c, href, "PUT", icsEvent(e, id));
        if (r.status === 404 || r.status === 409 || r.status === 410) throw gone("icloud");
        if (!r.ok) throw fail(`iCloud said ${r.status} for ${titleOf(e)}.`, 502);
        if (previous && (previous.calendar !== target || previous.href !== href)) await deleteOwnedIcloudEvent(c, previous);
        c.events[id] = { v, calendar: target, href, uid, date: e.date };
      }
      sent++;
      await save();
    }
    for (const [id, raw] of Object.entries(c.events)) {
      if (active.has(id)) continue;
      const previous = typeof raw === "string" ? { v: raw, calendar: defaultCalendar, href: `${defaultCalendar}${id}.ics`, uid: `${id}@daj` } : raw;
      const yesterday = new Date(Date.now() - 86400000).toLocaleDateString("en-CA");
      // Empty/partial imports, past-due records, and legacy records without a
      // stored date are not evidence that a DAJ event should be deleted.
      if (!all.length || !previous.date || previous.date.slice(0, 10) < yesterday) continue;
      await deleteOwnedIcloudEvent(c, previous);
      delete c.events[id];
      await save();
    }
    return sent;
  }

  /** Check an Apple ID and app-specific password by finding the calendar, then keep them (locked). */
  async function connectIcloud(appleId, password) {
    if (!lock) throw fail("This computer can't lock passwords, so DAJ won't keep one.");
    appleId = String(appleId || "").trim();
    password = String(password || "").replace(/\s/g, "");
    if (!/^\S+@\S+\.\S+$/.test(appleId)) throw fail("Type the email address of your Apple ID.");
    if (!/^[a-z]{4}-?[a-z]{4}-?[a-z]{4}-?[a-z]{4}$/i.test(password)) throw fail("Use an app-specific password (it looks like abcd-efgh-ijkl-mnop), not your Apple ID password. Make one at account.apple.com, under Sign-In and Security.");
    const s = await load();
    const prior = s.icloud;
    const sameAccount = prior?.appleId?.toLowerCase() === appleId.toLowerCase();
    const c = { ...(sameAccount ? prior : {}), appleId, password: lock.lock(password.toLowerCase().replace(/^(\w{4})-?(\w{4})-?(\w{4})-?(\w{4})$/, "$1-$2-$3-$4")), events: sameAccount ? (prior.events || {}) : {} };
    await icloudCalendar(c);
    s.icloud = c;
    await save();
    run().catch(() => {});
    return view();
  }
  async function disconnect(which) {
    const s = await load();
    if (which === "icloud") delete s.icloud;
    if (which === "google") delete s.google;
    await save();
    return view();
  }
  async function setGoogle(on) {
    const s = await load();
    s.google = { events: {}, tasks: {}, ...s.google, on: !!on };
    await save();
    if (on) run().catch(() => {});
    return view();
  }

  /** Run a send; if DAJ's calendar or list was deleted, forget it and send everything again (twice at most, calendar then list). */
  async function again(send, reset) {
    for (let tries = 0; ; tries++) {
      try { return await send(); } catch (err) {
        if (!err.gone || tries >= 2) throw err.gone ? fail("DAJ's calendar or list keeps disappearing. Try Send now in a minute.", 502) : err;
        reset(err.gone);
        await save();
      }
    }
  }

  /** Send new and changed due dates everywhere that's connected. Assignments due more than a day ago are left alone. */
  let next = null; // a send asked for while one is running goes again right after it, so new settings are never missed
  async function run() {
    if (running) return (next ||= running.catch(() => {}).then(() => { next = null; return run(); }));
    running = (async () => {
      const s = await load();
      const today = new Date(Date.now() - 86400000).toLocaleDateString("en-CA");
      const list = (await items()).filter((e) => !["google", "icloud"].includes(e.sourceKind) && (e.end || e.date).slice(0, 10) >= today && e.title);
      const out = {};
      if (s.google?.on && (await google?.has("calendar").catch(() => false))) {
        try { out.google = await again(() => googleSync(list), (what) => { if (what === "calendar") { delete s.google.calendarId; s.google.events = {}; } else { delete s.google.listId; s.google.tasks = {}; } }); s.google.problem = ""; s.google.last = new Date().toISOString(); } catch (err) { s.google.problem = err.message; }
      }
      if (s.icloud?.password) {
        try { out.icloud = await again(() => icloudSync(list.filter((e) => !e.done), list), () => { delete s.icloud.calendar; s.icloud.events = {}; }); s.icloud.problem = ""; s.icloud.last = new Date().toISOString(); } catch (err) { s.icloud.problem = err.message; }
      }
      await save();
      return out;
    })().finally(() => { running = null; });
    return running;
  }

  return { view, run, connectIcloud, readIcloudCalendarEvents, listIcloudCalendars: availableIcloudCalendars, setIcloudCalendar, disconnect, setGoogle };
}

module.exports = { createCalSync, icsEvent, idOf };
