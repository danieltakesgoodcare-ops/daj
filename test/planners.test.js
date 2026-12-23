// Google sign-in, the Google Drive copy, and due dates to Google Calendar, Google Tasks and iCloud, against pretend servers.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { createGoogle } = require("../google");
const { createDrive } = require("../gdrive");
const { saveJson } = require("../save");
const { createCalSync, icsEvent, idOf } = require("../calsync");

const lock = { lock: (t) => `locked:${t}`, unlock: (t) => t.replace(/^locked:/, "") };

function pretend(t) {
  const seen = { dead: new Set(), failPut: false, calendars: [], events: new Map(), lists: [], tasks: new Map(), folders: [], uploads: [], ical: new Map(), token: [], reads: [], reports: [] };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => {
      const u = new URL(req.url, "http://x");
      const json = (code, v, headers = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(v)); };
      if (u.pathname === "/token") {
        const q = new URLSearchParams(body);
        seen.token.push(q.get("grant_type"));
        return json(200, { access_token: "A1", expires_in: 3600, refresh_token: q.get("grant_type") === "authorization_code" ? "R1" : undefined, scope: "openid email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/tasks" });
      }
      if (u.pathname === "/user") return json(200, { email: "student@example.com" });
      if (req.headers.authorization?.startsWith("Bearer") && req.headers.authorization !== "Bearer A1") return json(401, {});
      // Google Drive
      if (u.pathname === "/drive/files" && req.method === "POST") { const b = JSON.parse(body); seen.folders.push(b); return json(200, { id: `F${seen.folders.length}` }); }
      if (u.pathname === "/upload/files" && req.method === "POST") { const b = JSON.parse(body); return json(200, {}, { Location: `http://127.0.0.1:${server.address().port}/put/${encodeURIComponent(b.name)}?parent=${b.parents[0]}` }); }
      if (u.pathname.startsWith("/put/")) { seen.uploads.push({ name: decodeURIComponent(u.pathname.slice(5)), parent: u.searchParams.get("parent"), body }); return json(200, { id: `U${seen.uploads.length}` }); }
      // Google Calendar and Tasks
      if (req.method === "GET" && u.pathname === "/cal/calendars/primary/events") {
        seen.reads.push({ kind: "events", query: Object.fromEntries(u.searchParams) });
        return json(200, { items: [
          { summary: "Primary calendar event", start: { date: "2026-12-15" }, end: { date: "2026-12-16" }, status: "confirmed" },
          { summary: "Cancelled event", start: { date: "2026-12-16" }, status: "cancelled" },
          { summary: "Outside window", start: { date: "2027-02-01" } },
        ] });
      }
      if (req.method === "GET" && u.pathname === "/tasks/users/@me/lists") return json(200, { items: [{ id: "personal", title: "Personal" }, { id: "daj", title: "DAJ assignments" }] });
      if (req.method === "GET" && u.pathname === "/tasks/lists/personal/tasks") {
        seen.reads.push({ kind: "tasks", list: "personal", query: Object.fromEntries(u.searchParams) });
        return json(200, { items: [{ id: "open", title: "Dated open task", due: "2026-12-20T00:00:00.000Z", status: "needsAction" }, { id: "no-date", title: "No due date", status: "needsAction" }, { id: "done", title: "Completed", due: "2026-12-21T00:00:00.000Z", status: "completed" }] });
      }
      if (req.method === "GET" && u.pathname === "/tasks/lists/daj/tasks") {
        seen.reads.push({ kind: "tasks", list: "daj" });
        return json(200, { items: [{ id: "echo", title: "Echo: DAJ assignment", due: "2026-12-20T00:00:00.000Z", status: "needsAction" }] });
      }
      if (u.pathname === "/cal/calendars") { seen.calendars.push(JSON.parse(body)); return json(200, { id: `cal${seen.calendars.length}` }); }
      let m = /^\/cal\/calendars\/(\w+)(\/events(?:\/(\w+))?)?$/.exec(u.pathname);
      if (m && (seen.dead.has(m[1]) || +m[1].slice(3) > seen.calendars.length)) return json(404, { error: { message: "Not Found" } });
      if (m && !m[2]) return json(200, { id: m[1] });
      if (m && req.method === "DELETE") { if (!seen.events.delete(m[3])) return json(404, { error: { message: "Not Found" } }); res.writeHead(204); return res.end(); }
      if (m) { const b = JSON.parse(body); const id = m[3] || b.id; if (req.method === "POST" && seen.events.has(id)) return json(409, { error: { message: "exists" } }); seen.events.set(id, b); return json(200, b); }
      if (u.pathname === "/tasks/users/@me/lists") { seen.lists.push(JSON.parse(body)); return json(200, { id: `list${seen.lists.length}` }); }
      m = /^\/tasks\/(?:users\/@me\/)?lists\/(\w+)(\/tasks(?:\/(\w+))?)?$/.exec(u.pathname);
      if (m && seen.dead.has(m[1])) return json(404, { error: { message: "Not Found" } });
      if (m && !m[2]) return json(200, { id: m[1] });
      if (m) m[1] = m[3];
      if (m && req.method === "DELETE") { seen.tasks.delete(m[1]); res.writeHead(204); return res.end(); }
      if (m) { const id = m[1] || `T${seen.tasks.size + 1}`; seen.tasks.set(id, req.method === "PATCH" ? { ...seen.tasks.get(id), ...JSON.parse(body) } : JSON.parse(body)); return json(200, { id }); }
      // iCloud (CalDAV)
      if (u.pathname.startsWith("/ical")) {
        if (req.headers.authorization !== `Basic ${Buffer.from("me@icloud.com:abcd-efgh-ijkl-mnop").toString("base64")}`) { res.writeHead(401); return res.end(); }
        if (req.method === "MKCALENDAR") seen.dead.delete("ical");
        else if (seen.dead.has("ical") && u.pathname.includes("/daj-due-dates/")) { res.writeHead(404); return res.end(); }
        if (req.method === "REPORT") {
          seen.reports.push({ path: u.pathname, body });
          if (u.pathname.endsWith("/gone/")) { res.writeHead(404); return res.end(); }
        }
        if (req.method === "GET") {
          const value = seen.ical.get(u.pathname);
          if (!value) { res.writeHead(404); return res.end(); }
          res.writeHead(200, { "Content-Type": "text/calendar" });
          return res.end(value);
        }
        if (req.method === "DELETE") {
          if (!seen.ical.has(u.pathname)) { res.writeHead(404); return res.end(); }
          seen.ical.delete(u.pathname);
          res.writeHead(204); return res.end();
        }
        if (req.method === "PUT" && seen.failPut) { res.writeHead(500); return res.end(); }
        res.writeHead(req.method === "MKCALENDAR" ? 201 : req.method === "PUT" ? 201 : 207, { "Content-Type": "application/xml" });
        if (req.method === "PROPFIND" && u.pathname === "/ical/") return res.end(`<d:multistatus xmlns:d="DAV:"><d:response><d:propstat><d:prop><d:current-user-principal><d:href>/ical/123/principal/</d:href></d:current-user-principal></d:prop></d:propstat></d:response></d:multistatus>`);
        if (req.method === "PROPFIND" && u.pathname === "/ical/123/calendars/" && req.headers.depth === "1") return res.end(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/ical/123/calendars/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype><d:displayname>Calendars</d:displayname></d:prop></d:propstat></d:response><d:response><d:href>/ical/123/calendars/personal/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Personal</d:displayname></d:prop></d:propstat></d:response><d:response><d:href>/ical/123/calendars/daj-due-dates/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>DAJ due dates</d:displayname></d:prop></d:propstat></d:response><d:response><d:href>/ical/123/calendars/gone/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/><c:calendar/></d:resourcetype><d:displayname>Removed calendar</d:displayname></d:prop></d:propstat></d:response></d:multistatus>`);
        if (req.method === "REPORT") {
          if (u.pathname.endsWith("/personal/")) {
            const component = /name="(VEVENT|VTODO)"/.exec(body)?.[1];
            const content = component === "VEVENT"
              ? "BEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261215\r\nSUMMARY:Apple calendar event\r\nEND:VEVENT"
              : "BEGIN:VTODO\r\nDTSTART;VALUE=DATE:20261218\r\nDUE;VALUE=DATE:20261220\r\nSUMMARY:Apple reminder\r\nEND:VTODO";
            return res.end(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:propstat><d:prop><c:calendar-data>BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${content}\r\nEND:VCALENDAR</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`);
          }
          if (u.pathname.endsWith("/daj-due-dates/")) return res.end(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:propstat><d:prop><c:calendar-data>BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20261215\r\nSUMMARY:DAJ echo\r\nEND:VEVENT\r\nEND:VCALENDAR</c:calendar-data></d:prop></d:propstat></d:response></d:multistatus>`);
        }
        if (req.method === "PROPFIND") return res.end(`<d:multistatus xmlns:d="DAV:" xmlns:cal="urn:ietf:params:xml:ns:caldav"><d:response><d:propstat><d:prop><cal:calendar-home-set><d:href>/ical/123/calendars/</d:href></cal:calendar-home-set></d:prop></d:propstat></d:response></d:multistatus>`);
        if (req.method === "PUT") seen.ical.set(u.pathname, body);
        return res.end();
      }
      json(404, {});
    });
  });
  t.after(() => server.close());
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => {
    const base = `http://127.0.0.1:${server.address().port}`;
    ok({ base, seen });
  }));
}

test("Google sign-in: the browser page comes back to DAJ, and the key is saved locked", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-google-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let asked = "";
  // The "browser": follows Google's page straight back to DAJ with a code, like a person clicking Allow.
  const openBrowser = async (url) => { asked = url; const u = new URL(url); const back = new URL(u.searchParams.get("redirect_uri")); back.searchParams.set("code", "C1"); back.searchParams.set("state", u.searchParams.get("state")); await fetch(back); };
  const google = createGoogle({ file: path.join(dir, "google.json"), lock, client: { id: "client1", secret: "s" }, openBrowser, urls: { auth: `${base}/auth`, token: `${base}/token`, user: `${base}/user`, revoke: `${base}/revoke` } });
  assert.equal((await google.view()).connected, false);
  const v = await google.connect("drive");
  assert.equal(v.connected, true);
  assert.equal(v.email, "student@example.com");
  assert.match(asked, /code_challenge_method=S256/);
  assert.match(asked, /drive\.file/);
  assert.doesNotMatch(asked, /auth%2Fdrive(?!\.file)/, "never asks for the whole Drive");
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "google.json"), "utf8")).refresh, "locked:R1");
  assert.ok(await google.has("drive"));

  // The Drive copy: folders are made once, each file goes up once.
  const out = path.join(dir, "out");
  fs.mkdirSync(path.join(out, "Fall", "STG-242"), { recursive: true });
  fs.writeFileSync(path.join(out, "Fall", "STG-242", "notes.txt"), "truss");
  fs.writeFileSync(path.join(out, "Fall", "STG-242", "lab.txt"), "lab");
  const drive = createDrive({ google, file: path.join(dir, "drive.json"), urls: { api: `${base}/drive`, upload: `${base}/upload` } });
  const files = ["notes.txt", "lab.txt"].map((n) => ({ full: path.join(out, "Fall", "STG-242", n), rel: `Fall/STG-242/${n}`, size: fs.statSync(path.join(out, "Fall", "STG-242", n)).size }));
  assert.deepEqual(await drive.sync(files), { copied: 2, already: 0, failed: [] });
  assert.deepEqual(seen.folders.map((f) => f.name), ["DAJ School Folders", "Fall", "STG-242"]);
  assert.deepEqual(seen.uploads.map((u) => [u.name, u.parent, u.body]).sort(), [["lab.txt", "F3", "lab"], ["notes.txt", "F3", "truss"]]);
  assert.deepEqual(await drive.sync(files), { copied: 0, already: 2, failed: [] }, "nothing goes up twice");
  // A save that stops partway leaves the old record whole, so DAJ still knows what it uploaded.
  fs.mkdirSync(path.join(dir, `drive.json.${process.pid}.tmp`));
  await assert.rejects(drive.forget());
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(path.join(dir, "drive.json"), "utf8")).files).length, 2);
});

test("optional Google calendar reader uses read-only access, skips DAJ task echoes, and asks to reconnect on 401", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-google-read-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "google.json");
  fs.writeFileSync(file, JSON.stringify({ refresh: "locked:R1", scopes: ["https://www.googleapis.com/auth/calendar.events.readonly", "https://www.googleapis.com/auth/tasks"], email: "s@example.com" }));
  const google = createGoogle({ file, lock, client: { id: "client1" }, openBrowser: () => {}, urls: { token: `${base}/token`, calendar: `${base}/cal`, tasks: `${base}/tasks` } });
  const items = await google.readCalendarAndTasks({ now: new Date("2026-12-12T12:00:00") });
  assert.deepEqual(items.map((e) => [e.title, e.source]), [["Primary calendar event", "Google Calendar"], ["Dated open task", "Google Tasks"]]);
  assert.equal((await google.view()).calendarRead, true);
  const query = seen.reads.find((r) => r.kind === "events").query;
  assert.equal(query.singleEvents, "true");
  assert.equal(query.orderBy, "startTime");
  assert.equal(query.timeMin, "2026-12-12T07:00:00.000Z");
  assert.equal(query.timeMax, "2027-01-23T07:00:00.000Z");
  assert.ok(!seen.reads.some((r) => r.list === "daj"), "DAJ's own task list is not read back into the calendar");
  const bad = createGoogle({ file, lock, client: { id: "client1" }, openBrowser: () => {}, fetch: async () => ({ ok: false, status: 400, json: async () => ({ error: "invalid_grant" }) }), urls: { token: `${base}/token` } });
  await assert.rejects(bad.readCalendarAndTasks(), /Google signed DAJ out.*Connect Google again/);
});

test("due dates go to Google Calendar, Google Tasks and iCloud with 1-week and 1-day alerts, and moved dates are updated", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-plan-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "google.json"), JSON.stringify({ refresh: "locked:R1", scopes: ["https://www.googleapis.com/auth/calendar.app.created", "https://www.googleapis.com/auth/tasks"], email: "s@example.com" }));
  const google = createGoogle({ file: path.join(dir, "google.json"), lock, client: { id: "client1" }, openBrowser: () => {}, urls: { token: `${base}/token` } });
  const soon = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-CA");
  let items = [
    { title: "Lab 2: Truss analysis", date: `${soon(10)}T23:59`, code: "STG-242", source: "Halo" },
    { title: "Quiz 2", date: soon(4), code: "BIO-181", source: "Halo" },
    { title: "Old homework", date: soon(-5), code: "STG-242", source: "Halo" },
    { title: "Private Google event", date: soon(8), code: "BIO-181", source: "Google Calendar", sourceKind: "google" },
    { title: "Private Apple reminder", date: soon(9), code: "BIO-181", source: "Apple Calendar", sourceKind: "icloud" },
  ];
  const plan = createCalSync({ file: path.join(dir, "planners.json"), google, lock, items: async () => items, urls: { calendar: `${base}/cal`, tasks: `${base}/tasks`, icloud: `${base}/ical` } });
  await assert.rejects(plan.connectIcloud("me@icloud.com", "MyRealPassword1"), /app-specific password/);
  await assert.rejects(plan.connectIcloud("me@icloud.com", "zzzz-zzzz-zzzz-zzzz"), /didn't accept/);
  await plan.connectIcloud("me@icloud.com", "abcd efgh ijkl mnop");
  await plan.setGoogle(true);
  await plan.run();
  assert.equal(seen.calendars[0].summary, "DAJ due dates");
  assert.equal(seen.lists[0].title, "DAJ assignments");
  assert.equal(seen.events.size, 2, "past assignments are left alone");
  const lab = [...seen.events.values()].find((e) => e.summary === "STG-242: Lab 2: Truss analysis");
  assert.deepEqual(lab.reminders.overrides.map((r) => r.minutes), [10080, 1440]);
  assert.match(lab.start.dateTime, /T23:59:00$/);
  assert.equal([...seen.events.values()].find((e) => e.summary === "BIO-181: Quiz 2").start.date, soon(4));
  assert.equal(seen.tasks.size, 2);
  assert.equal(seen.ical.size, 2);
  const ics = [...seen.ical.values()].find((x) => x.includes("Truss"));
  assert.match(ics, /TRIGGER:-P7D/);
  assert.match(ics, /TRIGGER:-P1D/);
  const before = { events: seen.events.size, ical: seen.ical.size };
  await plan.run();
  assert.deepEqual({ events: seen.events.size, ical: seen.ical.size }, before);

  // The lab moves: the same event, task and iCloud entry change instead of new ones appearing.
  items = items.map((e) => (e.title.startsWith("Lab") ? { ...e, date: `${soon(12)}T23:59` } : e));
  await plan.run();
  assert.equal(seen.events.size, 2);
  assert.equal(seen.tasks.size, 2);
  assert.equal(seen.ical.size, 2);
  assert.match([...seen.events.values()].find((e) => e.summary.includes("Truss")).start.dateTime, new RegExp(soon(12)));
  // Someone deletes the DAJ calendar, the task list and the iCloud calendar: the next send makes them again, with everything in them.
  seen.dead.add("cal1"); seen.dead.add("list1"); seen.dead.add("ical");
  seen.events.clear(); seen.tasks.clear(); seen.ical.clear();
  await plan.run();
  assert.equal(seen.calendars.length, 2);
  assert.equal(seen.lists.length, 2);
  assert.equal(seen.events.size, 2);
  assert.equal(seen.tasks.size, 2);
  assert.equal(seen.ical.size, 2);
  const v = await plan.view();
  assert.equal(v.google.problem, "");
  assert.equal(v.icloud.problem, "");
  assert.equal(v.icloud.connected, true);
});

test("a checked-off assignment leaves Google Calendar and iCloud and is ticked in Google Tasks; un-checking brings it back", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-plan-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "google.json"), JSON.stringify({ refresh: "locked:R1", scopes: ["https://www.googleapis.com/auth/calendar.app.created", "https://www.googleapis.com/auth/tasks"], email: "s@example.com" }));
  const google = createGoogle({ file: path.join(dir, "google.json"), lock, client: { id: "client1" }, openBrowser: () => {}, urls: { token: `${base}/token` } });
  const soon = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-CA");
  let items = [
    { title: "Lab 2", date: `${soon(5)}T23:59`, code: "STG-242", source: "Halo" },
    { title: "Quiz 2", date: soon(4), code: "BIO-181", source: "Halo" },
    { title: "Week 14 Participation", date: soon(3), code: "BIO-181", source: "Halo" },
  ];
  const plan = createCalSync({ file: path.join(dir, "planners.json"), google, lock, items: async () => items, urls: { calendar: `${base}/cal`, tasks: `${base}/tasks`, icloud: `${base}/ical` } });
  await plan.connectIcloud("me@icloud.com", "abcd efgh ijkl mnop");
  await plan.setGoogle(true);
  await plan.run();
  assert.equal(seen.events.size, 3);
  assert.equal(seen.ical.size, 3);
  const lab = idOf(items[0]);
  const labTask = () => [...seen.tasks.values()].find((x) => x.title === "STG-242: Lab 2");

  // Checked off in DAJ (or submitted on Halo).
  items = items.map((e) => (e.title === "Lab 2" ? { ...e, done: true } : e));
  await plan.run();
  assert.ok(!seen.events.has(`daj${lab}`), "off Google Calendar");
  assert.equal(labTask().status, "completed", "ticked in Google Tasks");
  assert.equal(seen.ical.size, 2, "off iCloud");
  await plan.run(); // nothing more to do
  assert.equal(seen.events.size, 2);

  // The per-class participation item becomes one for all classes: the old one comes off.
  items = items.filter((e) => !/participation/i.test(e.title)).concat({ title: "Week 14 participation in all classes", date: soon(3), code: "", source: "Halo" });
  await plan.run();
  assert.deepEqual([...seen.events.values()].map((e) => e.summary).sort(), ["BIO-181: Quiz 2", "Week 14 participation in all classes"]);
  assert.ok(![...seen.tasks.values()].some((x) => x.title === "BIO-181: Week 14 Participation"));

  // Two days of "Participation in all classes" are two events, not one overwriting the other.
  items = items.concat({ title: "Participation in all classes", date: soon(6), code: "", key: `participation|${soon(6)}`, source: "Halo" }, { title: "Participation in all classes", date: soon(13), code: "", key: `participation|${soon(13)}`, source: "Halo" });
  await plan.run();
  assert.equal([...seen.events.values()].filter((e) => e.summary === "Participation in all classes").length, 2);
  items = items.filter((e) => e.title !== "Participation in all classes");
  await plan.run();

  // Un-checked: back on the calendar, and the task opens again.
  items = items.map((e) => (e.title === "Lab 2" ? { ...e, done: false } : e));
  await plan.run();
  assert.equal(seen.events.get(`daj${lab}`).status, "confirmed");
  assert.equal(labTask().status, "needsAction");
  assert.equal(seen.ical.size, 3);
  assert.equal((await plan.view()).google.problem, "");
});

test("iCloud reading discovers calendars, skips DAJ's calendar, ignores a missing calendar, and reads VTODOs", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-icloud-read-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "planners.json");
  fs.writeFileSync(file, JSON.stringify({ icloud: { appleId: "me@icloud.com", password: lock.lock("abcd-efgh-ijkl-mnop"), events: {} } }));
  const plan = createCalSync({ file, lock, items: async () => [], urls: { icloud: `${base}/ical` } });
  const items = await plan.readIcloudCalendarEvents({ now: new Date("2026-12-12T12:00:00Z") });
  assert.deepEqual(items.map((e) => [e.title, e.source]), [["Apple calendar event", "Apple Calendar"], ["Apple reminder", "Apple Calendar"]]);
  assert.ok(seen.reports.some((r) => r.path.endsWith("/personal/")));
  assert.ok(seen.reports.some((r) => r.path.endsWith("/gone/")), "a vanished calendar is skipped");
  assert.ok(!seen.reports.some((r) => r.path.endsWith("/daj-due-dates/")), "DAJ's own calendar is not read back");
  assert.match(seen.reports.find((r) => r.path.endsWith("/personal/")).body, /start="20261212T000000Z" end="20270123T000000Z"/);
  assert.equal(seen.reports.filter((r) => r.path.endsWith("/personal/")).length, 2, "VEVENT and VTODO use separate CalDAV reports");
  assert.ok(seen.reports.some((r) => r.path.endsWith("/personal/") && /<c:expand start=/.test(r.body)), "recurring events request expanded occurrences");
  assert.equal(items.find((e) => e.title === "Apple reminder").date, "2026-12-20", "VTODO due date takes precedence over DTSTART");

  const badFile = path.join(dir, "wrong-password.json");
  fs.writeFileSync(badFile, JSON.stringify({ icloud: { appleId: "me@icloud.com", password: lock.lock("wrong"), events: {} } }));
  const bad = createCalSync({ file: badFile, lock, items: async () => [], urls: { icloud: `${base}/ical` } });
  await assert.rejects(bad.readIcloudCalendarEvents(), /Apple didn't accept that Apple ID/);
});

test("iCloud calendar selection moves due dates and only edits or deletes DAJ-owned events", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-icloud-target-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "planners.json");
  const date = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-CA");
  let items = [{ title: "Personal calendar test", date: date(10), code: "BIO-181", source: "DAJ" }];
  const id = idOf(items[0]);
  const foreignPath = `/ical/123/calendars/personal/daj-${id}.ics`;
  const foreign = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:someone-else@example.com\r\nSUMMARY:Existing personal event\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  seen.ical.set(foreignPath, foreign);
  fs.writeFileSync(file, JSON.stringify({ icloud: { appleId: "me@icloud.com", password: lock.lock("abcd-efgh-ijkl-mnop"), calendar: `${base}/ical/123/calendars/daj-due-dates/`, events: {} } }));
  const plan = createCalSync({ file, lock, items: async () => items, urls: { icloud: `${base}/ical` } });
  const calendars = await plan.listIcloudCalendars();
  assert.ok(calendars.some((calendar) => calendar.name === "Personal"));
  assert.ok(!calendars.some((calendar) => calendar.name === "DAJ due dates"));
  const selected = `${base}/ical/123/calendars/personal/`;
  await plan.setIcloudCalendar(selected);
  assert.equal((await plan.view()).icloud.targetCalendar, selected);
  assert.equal(seen.ical.get(foreignPath), foreign, "a calendar event without DAJ's UID is never overwritten");
  const ownPath = [...seen.ical.keys()].find((p) => p.startsWith(`/ical/123/calendars/personal/daj-${id}-`));
  assert.ok(ownPath, "the UID collision gets a separate resource");
  assert.match(seen.ical.get(ownPath), new RegExp(`UID:daj-${id}@daj`));

  items = [{ ...items[0], date: date(12) }];
  await plan.run();
  assert.match(seen.ical.get(ownPath), new RegExp(`DTSTART;VALUE=DATE:${date(12).replace(/-/g, "")}`));
  const remaining = { title: "Another future due date", date: date(20), code: "BIO-181", source: "DAJ" };
  items = [{ ...items[0], date: date(12) }, remaining];
  await plan.run();
  items = [remaining];
  await plan.run();
  assert.ok(!seen.ical.has(ownPath), "removing a DAJ due date deletes its own event");
  assert.equal(seen.ical.get(foreignPath), foreign, "deleting a DAJ due date leaves the unrelated event alone");
});

test("iCloud cleanup preserves legacy DAJ events whose due dates are unknown", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-icloud-legacy-cleanup-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "planners.json");
  const oldId = "old-assignment";
  const calendar = `${base}/ical/123/calendars/daj-due-dates/`;
  const oldPath = `/ical/123/calendars/daj-due-dates/${oldId}.ics`;
  seen.ical.set(oldPath, `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:${oldId}@daj\r\nSUMMARY:Legacy DAJ due date\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`);
  fs.writeFileSync(file, JSON.stringify({ icloud: { appleId: "me@icloud.com", password: lock.lock("abcd-efgh-ijkl-mnop"), calendar, events: { [oldId]: "old-version" } } }));
  const items = [{ title: "Still active", date: new Date(Date.now() + 10 * 86400000).toLocaleDateString("en-CA"), code: "BIO-181", source: "DAJ" }];
  const plan = createCalSync({ file, lock, items: async () => items, urls: { icloud: `${base}/ical` } });
  await plan.run();
  assert.ok(seen.ical.has(oldPath), "without a stored date DAJ cannot know whether the legacy event is past due");
});

test("a failed iCloud calendar move keeps the old DAJ event", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-icloud-move-failure-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "planners.json");
  const date = new Date(Date.now() + 10 * 86400000).toLocaleDateString("en-CA");
  const item = { title: "A future assignment", date, code: "BIO-181", source: "DAJ" };
  const id = idOf(item);
  const oldPath = `/ical/123/calendars/daj-due-dates/${id}.ics`;
  seen.ical.set(oldPath, icsEvent(item, id));
  fs.writeFileSync(file, JSON.stringify({ icloud: { appleId: "me@icloud.com", password: lock.lock("abcd-efgh-ijkl-mnop"), calendar: `${base}/ical/123/calendars/daj-due-dates/`, events: { [id]: { v: "old", calendar: `${base}/ical/123/calendars/daj-due-dates/`, href: oldPath, uid: `${id}@daj`, date } } } }));
  const plan = createCalSync({ file, lock, items: async () => [item], urls: { icloud: `${base}/ical` } });
  seen.failPut = true;
  await assert.rejects(plan.setIcloudCalendar(`${base}/ical/123/calendars/personal/`), /iCloud said 500/);
  assert.ok(seen.ical.has(oldPath), "the previous copy remains if writing the new one fails");
});

test("iCloud calendar selection reports a failed move instead of success", async (t) => {
  const { base, seen } = await pretend(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-icloud-target-failure-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "planners.json");
  const date = new Date(Date.now() + 10 * 86400000).toLocaleDateString("en-CA");
  const items = [{ title: "A future assignment", date, code: "BIO-181", source: "DAJ" }];
  fs.writeFileSync(file, JSON.stringify({ icloud: { appleId: "me@icloud.com", password: lock.lock("abcd-efgh-ijkl-mnop"), calendar: `${base}/ical/123/calendars/daj-due-dates/`, events: {} } }));
  const plan = createCalSync({ file, lock, items: async () => items, urls: { icloud: `${base}/ical` } });
  seen.failPut = true;
  await assert.rejects(plan.setIcloudCalendar(`${base}/ical/123/calendars/personal/`), /iCloud said 500/);
  assert.match((await plan.view()).icloud.problem, /iCloud said 500/);
});

test("an all-day due date makes a one-day iCalendar event", () => {
  const ics = icsEvent({ title: "Essay, part 1; draft", date: "2027-02-03", code: "ENG-105" }, "abc");
  assert.match(ics, /DTSTART;VALUE=DATE:20270203/);
  assert.match(ics, /DTEND;VALUE=DATE:20270204/);
  assert.match(ics, /SUMMARY:ENG-105: Essay\\, part 1\\; draft/);
});

test("two saves of the same file at once both work, and the last one wins", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-save-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "chat.json");
  await Promise.all(Array.from({ length: 30 }, (_, n) => saveJson(file, { n, text: "x".repeat(20000) })));
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).n, 29);
  assert.deepEqual(fs.readdirSync(dir), ["chat.json"]);
});
