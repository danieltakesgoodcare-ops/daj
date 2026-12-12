// Due dates from Halo (pasted), Canvas (a calendar link) and .ics files, matched to classes, in a throwaway folder.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const { createCalendars, parseIcs, parsePasted, classFor, feedUrl } = require("../calendar");

const NOW = new Date(2026, 11, 10, 9, 0); // Thursday, December 10, 2026

const config = o.normalizeConfig({ semester: "Fall 2026", classes: [
  { code: "PSY-102", name: "General Psychology", aka: "psych" },
  { code: "BIO-181", name: "General Biology I", aka: "bio" },
  { code: "ENG-106", name: "English Composition II", semester: "Spring 2026" },
  { code: "Shed", project: true }] });

const HALO = `PSY-102 General Psychology
Calendar
Topic 3 Discussion Question 1
Due: Fri, Dec 11, 2026 11:59 PM (MST)
Topic 3 Quiz
Due Date: Sunday, December 13, 2026 at 11:59 pm
Benchmark - Research Paper	12/16/2026	100 points
Topic 4: Dec 14 - Dec 20
Decision 2 essay draft notes
Completed`;

const ICS = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Instructure//Canvas//EN",
  "BEGIN:VEVENT", "DTSTART:20261212T065900Z", "DTEND:20261212T065900Z",
  "SUMMARY:Lab 5: Cell Respiration [BIO-181-O500 General Biology I]", "URL:https://school.instructure.com/courses/1/assignments/2", "END:VEVENT",
  "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20261215", "DTEND;VALUE=DATE:20261216",
  "SUMMARY:Bio study group\\, room 4", "DESCRIPTION:Bring the lab\\nnotebook", "END:VEVENT",
  "BEGIN:VEVENT", "DTSTART:20261218T120000", "SUMMARY:Final exam review for ps", "END:VEVENT",
  "END:VCALENDAR", ""].join("\r\n");

test("reads Halo's copied page: names, dates, times and weeks", () => {
  const events = parsePasted(HALO, NOW);
  assert.deepEqual(events.map((e) => [e.title, e.date]), [
    ["Topic 3 Discussion Question 1", "2026-12-11T23:59"],
    ["Topic 3 Quiz", "2026-12-13T23:59"],
    ["Benchmark - Research Paper 100 points", "2026-12-16"],
    ["Topic 4", "2026-12-20"],
  ]);
  assert.equal(events[3].from, "2026-12-14");
});

test("a date without a year is the nearest one, and words like Decision aren't dates", () => {
  assert.deepEqual(parsePasted("Final paper\nJan 3", NOW), [{ title: "Final paper", date: "2027-01-03" }]);
  assert.deepEqual(parsePasted("Essay due Nov 30", NOW), [{ title: "Essay", date: "2026-11-30" }]);
  assert.deepEqual(parsePasted("Decision 2 notes\nMarketing 101 plan", NOW), []);
  assert.deepEqual(parsePasted("Quiz 2 due 2/30/2027", NOW), []); // no such day
});

test("reads an .ics calendar such as Canvas's Calendar Feed", () => {
  const events = parseIcs(ICS);
  assert.equal(events.length, 3);
  const utc = new Date(Date.UTC(2026, 11, 12, 6, 59));
  const local = `${utc.getFullYear()}-${String(utc.getMonth() + 1).padStart(2, "0")}-${String(utc.getDate()).padStart(2, "0")}T${String(utc.getHours()).padStart(2, "0")}:${String(utc.getMinutes()).padStart(2, "0")}`;
  assert.equal(events[0].date, local);
  assert.equal(events[0].link, "https://school.instructure.com/courses/1/assignments/2");
  assert.deepEqual([events[1].title, events[1].date, events[1].end, events[1].note], ["Bio study group, room 4", "2026-12-15", undefined, "Bring the lab notebook"]);
  assert.equal(events[2].date, "2026-12-18T12:00");
});

test("matches items to classes by code or nickname, not projects", () => {
  assert.equal(classFor({ title: "Lab 5 [BIO-181-O500 General Biology I]" }, config.classes), "BIO-181");
  assert.equal(classFor({ title: "psy102 reading" }, config.classes), "PSY-102");
  assert.equal(classFor({ title: "Psych quiz" }, config.classes), "PSY-102");
  assert.equal(classFor({ title: "English Composition II essay" }, config.classes), "ENG-106");
  assert.equal(classFor({ title: "Shed plans" }, config.classes), "");
  assert.equal(classFor({ title: "Biography reading" }, config.classes), "");
});

test("only https and webcal links count as calendar links", () => {
  assert.equal(feedUrl("webcal://school.instructure.com/feeds/calendars/user_abc.ics"), "https://school.instructure.com/feeds/calendars/user_abc.ics");
  assert.equal(feedUrl(" https://school.instructure.com/feeds/x.ics "), "https://school.instructure.com/feeds/x.ics");
  assert.equal(feedUrl("http://school.instructure.com/feeds/x.ics"), "");
  assert.equal(feedUrl("file:///C:/x.ics"), "");
  assert.equal(feedUrl("Topic 3 Quiz due Dec 13"), "");
});

function setup(t, fetchText, google = null, icloud = null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-calendar-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "data", "calendars.json");
  return { file, cal: createCalendars({ file, getConfig: async () => config, fetchText, now: () => NOW, google, icloud }) };
}

test("Apple Calendar source reuses its connection and keeps its last good events after a read error", async (t) => {
  let failRead = false;
  const icloud = {
    view: async () => ({ icloud: { connected: true } }),
    readIcloudCalendarEvents: async () => {
      if (failRead) throw new Error("Apple didn't accept that Apple ID and app-specific password.");
      return [{ title: "Apple calendar event", date: "2026-12-12", source: "Apple Calendar" }];
    },
  };
  const { cal } = setup(t, undefined, null, icloud);
  await cal.connectIcloud();
  assert.equal((await cal.itemsFor("@*"))[0].title, "Apple calendar event");
  assert.equal((await cal.itemsFor("@*"))[0].sourceKind, "icloud");
  failRead = true;
  await cal.refresh(true);
  assert.equal((await cal.itemsFor("@*"))[0].title, "Apple calendar event");
  assert.match((await cal.view("@*")).sources[0].error, /app-specific password/);
  await cal.disableIcloud();
  assert.deepEqual(await cal.itemsFor("@*"), []);
});

test("Google calendar source is opt-in and keeps its last good events after a read error", async (t) => {
  let failRead = false;
  const google = {
    view: async () => ({ available: true, connected: true, calendarRead: true }),
    has: async () => true,
    readCalendarAndTasks: async () => {
      if (failRead) throw new Error("Google signed DAJ out. Connect Google again.");
      return [{ title: "Primary calendar event", date: "2026-12-12", source: "Google Calendar" }];
    },
  };
  const { cal } = setup(t, undefined, google);
  assert.equal((await cal.googleState()).enabled, false, "the source starts off");
  await cal.connectGoogle();
  assert.equal((await cal.itemsFor("@*"))[0].title, "Primary calendar event");
  assert.equal((await cal.itemsFor("@*"))[0].sourceKind, "google");
  failRead = true;
  await cal.refresh(true);
  assert.equal((await cal.itemsFor("@*"))[0].title, "Primary calendar event");
  assert.match((await cal.view("@*" )).sources[0].error, /Connect Google again/);
  await cal.disableGoogle();
  assert.deepEqual(await cal.itemsFor("@*"), []);
});

test("pasted dates for a class page, a link, and the All classes chat", async (t) => {
  const asked = [];
  const { file, cal } = setup(t, async (url) => { asked.push(url); return ICS; });
  await cal.add({ text: HALO, code: "PSY-102" });
  await cal.add({ text: "Topic 2 Quiz\nNov 20, 2026", code: "PSY-102" }); // weeks ago, nothing else names the class
  await cal.add({ text: "webcal://school.instructure.com/feeds/calendars/user_secret.ics" });
  assert.deepEqual(asked, ["https://school.instructure.com/feeds/calendars/user_secret.ics"]);
  await assert.rejects(cal.add({ text: "https://school.instructure.com/feeds/calendars/user_secret.ics" }), /already added/);

  const psy = await cal.view("PSY-102");
  assert.deepEqual(psy.upcoming.map((e) => e.title), ["Topic 3 Discussion Question 1", "Topic 3 Quiz", "Benchmark - Research Paper 100 points", "Topic 4"]);
  assert.equal(psy.sources.find((s) => s.kind === "link").host, "school.instructure.com");
  assert.ok(!JSON.stringify(psy).includes("user_secret"), "the private link isn't shown on the page");

  const bio = await cal.itemsFor("BIO-181");
  assert.deepEqual(bio.map((e) => e.title), ["Lab 5: Cell Respiration [BIO-181-O500 General Biology I]", "Bio study group, room 4"]);

  const chat = await cal.forChat("PSY-102");
  assert.match(chat, /^Today is Thursday, December 10, 2026\./);
  assert.match(chat, /This week \(Mon Dec 7 to Sun Dec 13\):\n- Fri Dec 11, 11:59 PM: Topic 3 Discussion Question 1\n- Sun Dec 13, 11:59 PM: Topic 3 Quiz/);
  assert.match(chat, /Next week \(Mon Dec 14 to Sun Dec 20\):\n- Wed Dec 16: Benchmark - Research Paper 100 points\n- Mon Dec 14 to Sun Dec 20: Topic 4/);
  assert.doesNotMatch(chat, /Topic 2 Quiz/); // more than a week ago

  const all = await cal.forChat("@Fall 2026");
  assert.match(all, /PSY-102: Topic 3 Quiz/);
  assert.match(all, /BIO-181: Lab 5/);
  assert.match(all, /No class matched: Final exam review for ps/);
  assert.equal(await cal.forChat("@Spring 2026"), "");
  assert.equal(await cal.forChat("Shed"), "");

  // Kept on this computer, in DAJ's data folder, and read back after a restart.
  const again = createCalendars({ file, getConfig: async () => config, fetchText: async () => { throw new Error("offline"); }, now: () => NOW });
  assert.equal((await again.itemsFor("PSY-102")).length, 5);
  const id = (await again.view("PSY-102")).sources[0].id;
  await again.remove(id);
  assert.equal((await again.itemsFor("PSY-102")).length, 1);
});

test("explains what went wrong in plain words", async (t) => {
  const { cal } = setup(t, async () => "<html>Sign in</html>");
  await assert.rejects(cal.add({ text: "" }), /Paste the due dates/);
  await assert.rejects(cal.add({ text: "nothing with a date here" }), /found no dates/);
  await assert.rejects(cal.add({ text: "http://school.instructure.com/feeds/x.ics" }), /full https calendar link/);
  await assert.rejects(cal.add({ text: "https://school.instructure.com/feeds/x.ics" }), /didn't give a calendar/);
  assert.deepEqual((await cal.view("PSY-102")).sources, []);
});
