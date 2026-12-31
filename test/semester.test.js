// The Semester screen: weeks, heavy weeks, start days and the calendar file, all with made-up classes.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { semesterMap, startFile, kindOf } = require("../semester");
const { createCalendars, parseIcs } = require("../calendar");

const NOW = new Date(2027, 1, 3, 9, 0); // Wednesday, February 3, 2027, in week 5
const config = { semester: "Spring 2027", semesterStart: "2027-01-04", semesterEnd: "2027-04-25", classes: [
  { code: "EEE-1", name: "Circuits" }, { code: "MAT-1", name: "Calculus" }, { code: "ENG-1", name: "Writing" }, { code: "OLD-9", name: "Last fall", semester: "Fall 2026" }, { code: "Robot", project: true }] };
const due = (code, title, date, more = {}) => ({ code, title, date, key: `${code}|${title}`.toLowerCase(), sourceKind: "halo", ...more });
/** A homework in every class every Sunday. */
const homework = Array.from({ length: 16 }, (_, i) => ["EEE-1", "MAT-1", "ENG-1"].map((c) => { const d = new Date(2027, 0, 10 + i * 7); return due(c, `Homework ${i + 1}`, `2027-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T23:59`); })).flat();
const big = [due("EEE-1", "EEE-1: Exam 1", "2027-02-16T10:00"), due("MAT-1", "Exam 1", "2027-02-18T11:00"), due("ENG-1", "Research Paper", "2027-02-19T23:59"), due("MAT-1", "Project 2", "2027-03-28T23:59"), due("EEE-1", "Final Exam", "2027-04-20T10:00"), due("MAT-1", "Final Exam", "2027-04-22T10:00")];

test("an assignment's name says what it is", () => {
  const names = {
    exam: ["Exam 1", "Midterm", "Final Exam: Signals", "Final", "MAT-1 Final", "Lab Practical 2", "Unit 3 Test", "Take-home exam"],
    project: ["Project 5", "Final Project", "Research Report", "CLC - Bridge Design", "Benchmark - Ethics Paper", "Midterm Paper", "Literature Review", "Short Essay", "Final Presentation"],
    work: ["Homework 6-1", "Topic 8 Homework and Short Essay", "Lab Report 3", "Quiz 4", "Exam 1 Review", "Practice Exam 2", "Discussion: ideas for the final project", "Week 15 Reflection", "Topic 3 DQ 1", "Project proposal", "Final project outline", "Peer Review of Research Paper", "Exam 2 corrections", "Final discussion post", "Syllabus quiz", "Problem Set 3", ""],
  };
  for (const [kind, titles] of Object.entries(names)) for (const t of titles) assert.equal(kindOf(t).kind, kind, t);
  assert.ok(kindOf("Final Project").lead > kindOf("Project 5").lead);
});

test("weeks run Monday to Sunday, the way due dates do, and the clock change doesn't move them", () => {
  const map = semesterMap({ now: NOW, config, items: homework });
  assert.equal(map.count, 16);
  assert.equal(map.current, 5);
  assert.deepEqual([map.weeks[0].from, map.weeks[0].to, map.weeks[15].to], ["2027-01-04", "2027-01-10", "2027-04-25"]);
  assert.ok(map.weeks.every((w) => w.items.length === 3 && w.level === "normal"), "a homework due Sunday night is in the week that ends, all semester");
  assert.deepEqual(map.classes.map((c) => c.code), ["EEE-1", "MAT-1", "ENG-1"]);
  assert.deepEqual(map.heavy, []);
  assert.equal(semesterMap({ now: NOW, config, items: [...homework, due("EEE-1", "Final Exam", "2027-04-28T10:00")] }).count, 17); // finals the week after the last class
});

test("heavy weeks say why, and name the quiet week before", () => {
  const quiet = homework.filter((e) => !(e.date.startsWith("2027-02-14") && e.code !== "EEE-1")); // week 6 has one homework
  const map = semesterMap({ now: NOW, config, items: [...quiet, ...big] });
  assert.deepEqual(map.heavy.map((w) => w.n), [7, 16]);
  assert.equal(map.heavy[0].reason, "2 exams, 1 project or paper, 3 smaller things. MAT-1 Exam 1 and ENG-1 Research Paper are 1 day apart");
  assert.equal(map.heavy[0].tip, "Week 6 before it is quiet, so get ahead then.");
  assert.equal(map.weeks[5].level, "light");
  assert.deepEqual(map.ahead, { exams: 4, projects: 2 });
  const done = semesterMap({ now: NOW, config, items: [...quiet, ...big].map((e) => (e.date < "2027-02-22" ? { ...e, done: true } : e)) });
  assert.deepEqual(done.heavy.map((w) => w.n), [16], "a week with everything handed in isn't ahead of you any more");
});

test("each big thing gets a start day, earlier when another one is due just before", () => {
  const map = semesterMap({ now: NOW, config, items: big });
  const at = Object.fromEntries(map.weeks.flatMap((w) => w.items).map((e) => [`${e.code} ${e.title}`, e]));
  assert.equal(at["EEE-1 Exam 1"].start, "2027-02-06"); // 10 days before
  assert.equal(at["EEE-1 Exam 1"].why, "An exam needs about 10 days");
  assert.equal(at["MAT-1 Exam 1"].start, "2027-02-04"); // 10 and 4 more
  assert.equal(at["MAT-1 Exam 1"].why, "An exam needs about 10 days, plus 4 because EEE-1 Exam 1 is due just before");
  assert.equal(at["ENG-1 Research Paper"].start, "2027-01-28"); // 14 and 8 more
  assert.equal(at["ENG-1 Research Paper"].why, "A project or paper needs about 14 days, plus 8 because 2 other big things are due just before");
  assert.deepEqual(map.startNow.map((e) => e.title), ["Research Paper"]);
  assert.deepEqual(map.startNext.map((e) => `${e.code} ${e.title}`), ["MAT-1 Exam 1", "EEE-1 Exam 1", "MAT-1 Project 2", "MAT-1 Final Exam"]); // it's the second final that week, so it starts before the first
  assert.equal(semesterMap({ now: NOW, config, items: [due("ENG-1", "Essay 1", "2027-01-08")] }).weeks[0].items[0].start, "2027-01-04", "never before the semester");
});

test("one with far more points than usual counts as big, whatever it's called", () => {
  const items = [...[1, 2, 3, 4, 5].map((n) => due("EEE-1", `Topic ${n}`, `2027-02-${String(n * 5).padStart(2, "0")}`, { points: 25 })), due("EEE-1", "Topic 6", "2027-03-05", { points: 150 })];
  const found = semesterMap({ now: NOW, config, items }).weeks.flatMap((w) => w.items).filter((e) => e.big);
  assert.deepEqual(found.map((e) => [e.title, e.why]), [["Topic 6", "Something worth 150 points, when most here are worth 25, needs about 10 days"]]);
});

test("your own calendar's class meetings, work and games stay out, and nothing shows twice", () => {
  const own = (code, title, date, end) => due(code, title, date, { sourceKind: "google", end });
  const map = semesterMap({ now: NOW, config, items: [
    due("EEE-1", "Exam 1", "2027-02-16T10:00"), own("EEE-1", "EEE-1: Exam 1", "2027-02-16", "2027-02-17"), // the same exam, also on Google
    own("EEE-1", "EEE-1 Circuits", "2027-02-09T09:00", "2027-02-09T10:30"), own("EEE-1", "EEE-1 Lab", "2027-02-10T13:00", "2027-02-10T15:00"), own("", "Work", "2027-02-11T08:00", "2027-02-11T14:00"), own("", "Final game", "2027-02-12", "2027-02-13"),
    own("MAT-1", "MAT-1 Midterm", "2027-02-17T09:00", "2027-02-17T10:30"), due("", "Group practice exam", "2027-02-20"), due("OLD-9", "Exam 1", "2027-02-16"), due("", "Week 6 participation in all classes", "2027-02-14", { group: "participation" }),
  ] });
  assert.deepEqual(map.weeks.flatMap((w) => w.items).map((e) => `${e.code}|${e.title}|${e.date}`), ["EEE-1|Exam 1|2027-02-16T10:00", "MAT-1|Midterm|2027-02-17T10:30", "|Group practice exam|2027-02-20"]);
  assert.equal(map.other, true);
});

test("before, after and without a semester it still makes sense", () => {
  const before = semesterMap({ now: new Date(2026, 11, 31), config, items: big });
  assert.deepEqual([before.current, before.begins, before.over, before.startNow.length], [0, 4, false, 0]);
  const after = semesterMap({ now: new Date(2027, 5, 1), config, items: big });
  assert.deepEqual([after.current, after.over, after.heavy.length, after.startNow.length], [0, true, 0, 0]);
  const none = semesterMap({ now: NOW, config: { classes: [{ code: "EEE-1" }] }, items: [due("EEE-1", "Exam 1", "2027-02-16"), due("EEE-1", "Old", "2026-09-01")] });
  assert.deepEqual([none.hasDates, none.current, none.count, none.weeks[0].from], [false, 1, 3, "2027-02-01"]);
  const empty = semesterMap({ now: NOW });
  assert.deepEqual([empty.count, empty.thin, empty.weeks[0].level], [1, true, "unknown"]);
  const thin = semesterMap({ now: NOW, config, items: homework.filter((e) => e.date < "2027-03-01") });
  assert.deepEqual([thin.thin, thin.knownTo, thin.weeks[7].level, thin.weeks[8].level], [true, "2027-02-28", "normal", "unknown"], "weeks nobody told DAJ about aren't called free");
});

test("the start days open in any calendar app", () => {
  const map = semesterMap({ now: NOW, config, items: [...big, due("ENG-1", "Paper; \"Über, allem\" – a very long name for one single research paper about bridges and rivers in Arizona", "2027-03-20")] });
  const { events, text } = startFile(map, NOW);
  assert.equal(events, 6); // the research paper's start day has passed
  for (const line of text.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  const read = parseIcs(text);
  assert.equal(read.length, 6);
  assert.deepEqual(read[0], { title: "Start: EEE-1 Exam 1", date: "2027-02-06", note: "Due Tue, Feb 16. An exam needs about 10 days. From DAJ." });
  assert.ok(read.some((e) => e.title.includes("Paper; \"Über, allem\" – a very long name for one single research paper about bridges and rivers in Arizona")));
  assert.equal(new Set(text.match(/^UID:.*$/gm)).size, 6);
  assert.equal(startFile(semesterMap({ now: NOW })).events, 0);
});

test("DAJ reads the rest of Halo's semester once a day, and keeps it when the near weeks are read again", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-semester-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const item = (title, dueText) => ({ id: title, label: title, course: "EEE-1-MW900A", title, due: dueText });
  let near = [item("Homework 5", "Feb 7, 2027, 11:59 PM"), item("Exam 1", "Feb 16, 2027, 10:00 AM"), item("Term project", "Apr 11, 2027, 11:59 PM")]; // the project's bar already shows
  let far = [item("Term project", "Apr 11, 2027, 11:59 PM"), item("Exam 2", "Mar 24, 2027, 10:00 AM")];
  const asked = [];
  let at = NOW;
  const halo = { connect: async () => true, disconnect: async () => {}, read: async (o) => { asked.push(o || "near"); if (o && !far) throw new Error("slow"); return { signedIn: true, items: o ? far : near }; } };
  const file = path.join(dir, "calendars.json");
  const cal = createCalendars({ file, getConfig: async () => config, now: () => at, halo });
  const titles = async () => (await cal.termItems()).map((e) => `${e.title} ${e.date.slice(5, 10)}`);
  const settle = () => new Promise((r) => setTimeout(r, 60));
  await cal.connectHalo();
  await settle();
  assert.deepEqual(asked, ["near", { skip: 6, weeks: 7 }]);
  assert.deepEqual(await titles(), ["Homework 5 02-07", "Exam 1 02-16", "Exam 2 03-24", "Term project 04-11"]);
  assert.deepEqual((await cal.itemsFor("EEE-1")).map((e) => e.title), ["Homework 5", "Exam 1", "Term project"], "the class page and your planners get the same list as before");

  near = [item("Homework 5", "Feb 7, 2027, 11:59 PM"), item("Exam 1", "Feb 18, 2027, 10:00 AM"), item("Term project", "Apr 11, 2027, 11:59 PM")]; // the exam moved
  await cal.refresh(true);
  await settle();
  assert.equal(asked.length, 3, "the far weeks wait for tomorrow");
  assert.deepEqual(await titles(), ["Homework 5 02-07", "Exam 1 02-18", "Exam 2 03-24", "Term project 04-11"]);

  at = new Date(2027, 1, 10, 9); // a week later Halo's list starts at the new week, and the far weeks can't be read
  far = null;
  near = [item("Exam 1", "Feb 18, 2027, 10:00 AM")];
  await cal.refresh(true);
  await settle();
  assert.deepEqual(asked.at(-1), { skip: 6, weeks: 6 });
  assert.deepEqual(await titles(), ["Homework 5 02-07", "Exam 1 02-18", "Exam 2 03-24", "Term project 04-11"]);
  assert.equal((await cal.view("EEE-1")).sources[0].error, "", "that isn't worth a warning");
  const again = createCalendars({ file, getConfig: async () => config, now: () => at, halo });
  assert.equal((await again.termItems()).length, 4);
  assert.deepEqual(await again.from(), { count: 1, halo: { available: true, connected: true } });
});

test("the server gives the Semester screen, the calendar file, and Today's small version", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "daj-semester-server-"));
  const key = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  process.env.DAJ_DATA = root;
  fs.writeFileSync(path.join(root, "organizer.json"), JSON.stringify({ semester: "Spring 2027", semesterStart: key(-20), semesterEnd: key(80), classes: config.classes.slice(0, 2) }));
  const { startServer, stopHelpers } = require("../server");
  const base = `http://127.0.0.1:${await startServer({ port: 0 })}`;
  t.after(() => { stopHelpers(); setTimeout(() => process.exit(), 100).unref(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const get = async (route, headers = {}) => { const r = await fetch(base + route, { headers }); return { status: r.status, body: await r.json() }; };

  assert.equal((await get("/api/semester")).body.thin, true);
  assert.equal((await get("/api/today")).body.semester, null, "nothing known yet, so Today leaves it out");
  const ics = ["BEGIN:VCALENDAR", ...[["Research Paper EEE-1", 12], ["Exam 2 MAT-1", 60]].flatMap(([s, d]) => ["BEGIN:VEVENT", `SUMMARY:${s}`, `DTSTART;VALUE=DATE:${key(d).replace(/-/g, "")}`, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
  const added = await fetch(`${base}/api/calendar`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: ics }) });
  assert.equal(added.status, 200);
  const map = (await get("/api/semester")).body;
  assert.deepEqual([map.startNow.map((e) => e.title), map.startNext.map((e) => e.title), map.ahead, map.from.count], [["Research Paper EEE-1"], ["Exam 2 MAT-1"], { exams: 1, projects: 1 }, 1]);
  const today = (await get("/api/today")).body;
  assert.equal(today.semester.current, map.current);
  assert.deepEqual(today.plan.map((p) => [p.title, p.why]), [["Start Research Paper EEE-1", "EEE-1 · due in 12 days, and it's a big one"]]);
  const file = (await get("/api/semester/start-days")).body;
  assert.equal(file.events, 1);
  assert.match(file.text, /SUMMARY:Start: MAT-1 Exam 2 MAT-1\r\n/);
  assert.equal((await get("/api/semester", { Origin: "https://evil.example" })).status, 403, "other websites can't read it");
});
