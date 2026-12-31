// Due dates read from Halo by DAJ itself, with a pretend Halo, in a throwaway folder.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const { haloDate, haloEvents, readCalendarPage } = require("../halo");
const { createCalendars } = require("../calendar");

const NOW = new Date(2026, 11, 10, 19, 52); // Thursday, December 10, 2026, as Halo showed it

const config = o.normalizeConfig({ semester: "Fall Semester - 2026", classes: [
  { code: "ESG-374", name: "Design of Experiments and Quality Analysis", aka: "DOE" },
  { code: "STG-242", name: "Science of Solid Materials" },
  { code: "STG-242L", name: "Science of Solid Materials Lab" },
  { code: "UNV-115", name: "University Chapel Service" },
  { code: "EEE-302", name: "Advanced Circuits & Lab", semester: "Spring Semester - 2027" }] });

// What DAJ reads from Halo's "Calendar (All Classes)" page: each item's label, and the details box it opens.
const READ = { signedIn: true, now: "Dec 10, 7:52 PM", items: [
  { id: "a", label: "Final Exam | Due in 10 Days | (150 pts) | ESG-374-WF700A | Upcoming", course: "ESG-374-WF700A", title: "Final Exam", start: "Dec 14, 2026, 12:00 AM", due: "Dec 20, 2026, 11:59 PM", status: "Upcoming" },
  { id: "b", label: "Week 14 Participation | Due in 3 Days | (10 pts) | ESG-374-WF700A | Active", course: "ESG-374-WF700A", title: "Week 14 Participation", start: "Dec 7, 2026, 12:00 AM", due: "Dec 13, 2026, 11:59 PM", status: "Active" },
  { id: "c", label: "CLC - Ferromagnetic Domains | Due in 10 Days | (45 pts) | STG-242-TR1145A | Active", course: "STG-242-TR1145A", title: "CLC - Ferromagnetic Domains", start: "Nov 30, 2026, 12:00 AM", due: "Dec 20, 2026, 11:59 PM", status: "Active" },
  { id: "d", label: "AFM - Magnetic Properties PreLab | (20 pts) | STG-242L-M200A | Submitted", course: "STG-242L-M200A", title: "AFM - Magnetic Properties PreLab", start: "Dec 7, 2026, 12:00 AM", due: "Dec 9, 2026, 11:59 PM", status: "Submitted" },
  { id: "e", label: "Week 14 Participation | STG-242-TR1145A | Published" }, // no details box: no due date
  { id: "f", label: "Week 15 Reflection | Due in 10 Days | (0 pts) | UNV-115-M1115A", course: "UNV-115-M1115A", title: "Week 15 Reflection", start: "Dec 14, 2026, 12:00 AM", due: "Dec 20, 2026, 11:59 PM", status: "Upcoming" },
] };

test("reads Halo's dates and times", () => {
  assert.equal(haloDate("Dec 20, 2026, 11:59 PM"), "2026-12-20T23:59");
  assert.equal(haloDate("Dec 14, 2026, 12:00 AM"), "2026-12-14T00:00");
  assert.equal(haloDate("Jan 5, 2027, 12:30 PM"), "2027-01-05T12:30");
  assert.equal(haloDate("Sep 8, 2026"), "2026-09-08");
  assert.equal(haloDate("Due in 3 Days"), "");
});

test("turns what was read into due dates, leaving out items with no due date", () => {
  const events = haloEvents(READ);
  assert.equal(events.length, 5);
  assert.deepEqual(events[0], { title: "Final Exam", date: "2026-12-20T23:59", course: "ESG-374-WF700A", opens: "2026-12-14T00:00", points: 150, status: "Upcoming" });
  assert.equal(events.find((e) => e.title.startsWith("AFM")).status, "Submitted");
  assert.deepEqual(haloEvents(null), []);
  const named = haloEvents({ items: [
    { id: "x", label: "Final Exam: Stochastic | (0 pts) | ESG-384-M1200A | Upcoming", course: "ESG-384-M1200A", title: "0pts", due: "Dec 20, 2026, 11:59 PM" },
    { id: "y", label: "(0 pts) | ESG-384-M1200A", course: "ESG-384-M1200A", title: "0pts", due: "Dec 20, 2026, 11:59 PM" },
  ] });
  assert.deepEqual(named.map((e) => e.title), ["Final Exam: Stochastic"], "a name that shows only as points comes from the label, or the item is left out");
  const runTogether = haloEvents({ items: [
    { id: "z", label: "0ptsDue in 23 Days(0 pts)ESG-384-M1200A", course: "ESG-384-M1200A", title: "0pts", due: "Dec 20, 2026, 11:59 PM" },
    { id: "w", label: "Lab 3 writeup (20 pts)ESG-384-M1200A", course: "ESG-384-M1200A", title: "0pts", due: "Dec 20, 2026, 11:59 PM" },
  ] });
  assert.deepEqual(runTogether.map((e) => e.title), ["Lab 3 writeup"], "a label with no name in it is left out instead of shown as \"0ptsDue in 23 Days…\"");
});

function setup(t, halo) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-halo-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return createCalendars({ file: path.join(dir, "calendars.json"), getConfig: async () => config, now: () => NOW, halo });
}

test("Connect Halo: sign in once, then DAJ reads every class's due dates", async (t) => {
  let reads = 0;
  let forgot = false;
  const halo = { connect: async () => true, read: async () => { reads++; return READ; }, disconnect: async () => { forgot = true; } };
  const cal = setup(t, halo);
  await cal.connectHalo();
  assert.equal(reads, 1);

  assert.deepEqual((await cal.itemsFor("ESG-374")).map((e) => e.title), ["Week 14 Participation", "Final Exam"]);
  assert.deepEqual((await cal.itemsFor("STG-242")).map((e) => e.title), ["CLC - Ferromagnetic Domains"]); // not the lab's items
  assert.deepEqual((await cal.itemsFor("STG-242L")).map((e) => e.title), ["AFM - Magnetic Properties PreLab"]);

  const view = await cal.view("ESG-374");
  assert.deepEqual(view.halo, { available: true, connected: true });
  assert.equal(view.sources[0].kind, "halo");

  const chat = await cal.forChat("ESG-374");
  assert.match(chat, /This week \(Mon Dec 7 to Sun Dec 13\):\n- Sun Dec 13, 11:59 PM: Week 14 Participation \(10 pts\)/);
  assert.match(chat, /Next week \(Mon Dec 14 to Sun Dec 20\):\n- Sun Dec 20, 11:59 PM: Final Exam \(150 pts\)/);
  const all = await cal.forChat("@Fall Semester - 2026");
  assert.match(all, /STG-242L: AFM - Magnetic Properties PreLab \(20 pts\) \[submitted\]/);
  assert.match(all, /UNV-115: Week 15 Reflection/);
  assert.equal(await cal.forChat("@Spring Semester - 2027"), "");

  await cal.refresh(); // read a moment ago, so not again
  assert.equal(reads, 1);
  await cal.refresh(true);
  assert.equal(reads, 2);

  await cal.remove("halo");
  assert.ok(forgot, "removing Halo forgets its sign-in");
  assert.deepEqual(await cal.itemsFor("ESG-374"), []);
});

test("when Halo signs you out, DAJ keeps the last dates and says so", async (t) => {
  let signedIn = true;
  const cal = setup(t, { connect: async () => true, read: async () => (signedIn ? READ : { signedIn: false, items: [] }), disconnect: async () => {} });
  await cal.connectHalo();
  signedIn = false;
  await cal.refresh(true);
  const view = await cal.view("ESG-374");
  assert.equal(view.upcoming.length, 2);
  assert.match(view.sources[0].error, /signed you out/);
  assert.equal(view.halo.connected, false);
});

test("explains when Halo can't be connected", async (t) => {
  await assert.rejects(setup(t, null).connectHalo(), /works in the DAJ app/);
  await assert.rejects(setup(t, { connect: async () => false, read: async () => READ, disconnect: async () => {} }).connectHalo(), /wasn't connected/);
});

test("the page reader is plain code that can run inside Halo's page", () => {
  const text = readCalendarPage.toString();
  assert.match(text, /^async function readCalendarPage\(weeks, skip = 0\)/);
  assert.doesNotMatch(text, /require\(|process\.|submit/i, "it only reads; it never presses Submit");
});

test("Done: check an assignment off and it leaves the list; Halo's Submitted checks it by itself; participation is one item for all classes", async (t) => {
  const halo = { connect: async () => true, read: async () => READ, disconnect: async () => {} };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-done-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "calendars.json");
  const two = { ...READ, items: [...READ.items, { id: "g", label: "Week 14 Participation | (10 pts) | STG-242-TR1145A | Active", course: "STG-242-TR1145A", title: "Week 14 Participation", start: "Dec 7, 2026, 12:00 AM", due: "Dec 13, 2026, 11:59 PM", status: "Active" }] };
  const cal = createCalendars({ file, getConfig: async () => config, now: () => NOW, halo: { ...halo, read: async () => two } });
  await cal.connectHalo();

  // One class: its own participation shows, as before.
  let v = await cal.view("ESG-374");
  assert.deepEqual(v.upcoming.map((e) => e.title), ["Week 14 Participation", "Final Exam"]);
  // All classes: the two "Week 14 Participation" items are one, listing both classes.
  const all = await cal.itemsFor("@*");
  const group = all.filter((e) => /participation/i.test(e.title));
  assert.equal(group.length, 1);
  assert.equal(group[0].title, "Week 14 participation in all classes");
  assert.deepEqual(group[0].codes.sort(), ["ESG-374", "STG-242"]);
  assert.equal(group[0].code, "");
  // Halo says the prelab was submitted: done by itself.
  const prelab = all.find((e) => e.title.startsWith("AFM"));
  assert.equal(prelab.done, true);
  assert.equal(prelab.doneBy, "halo");

  // Check the final off: gone from upcoming, in the done list, and kept after DAJ restarts.
  const final = v.upcoming.find((e) => e.title === "Final Exam");
  await cal.setDone(final.key, true);
  v = await cal.view("ESG-374");
  assert.deepEqual(v.upcoming.map((e) => e.title), ["Week 14 Participation"]);
  assert.deepEqual(v.done.map((e) => e.title), ["Final Exam"]);
  const again = createCalendars({ file, getConfig: async () => config, now: () => NOW, halo });
  assert.equal((await again.itemsFor("ESG-374")).find((e) => e.title === "Final Exam").done, true);
  assert.match(await again.forChat("ESG-374"), /Final Exam \(150 pts\) \[done\]/);
  // Un-check it: back on the list.
  await again.setDone(final.key, false);
  assert.deepEqual((await again.view("ESG-374")).upcoming.map((e) => e.title), ["Week 14 Participation", "Final Exam"]);

  // Checking the group off checks off participation for all classes at once.
  await again.setDone(group[0].key, true);
  assert.equal((await again.itemsFor("@*")).find((e) => e.group).done, true);
  await assert.rejects(again.setDone("nonsense", true), /Which assignment/);
});
