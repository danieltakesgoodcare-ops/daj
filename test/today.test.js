// The Today screen: the right things come first, and one broken part never empties it.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createToday, planFor, weakSpots, classTimes, streakOf } = require("../today");

const NOW = new Date(2027, 1, 3, 9, 0); // Wednesday, February 3, 2027
test("urgent work comes first, tests get practice, and one class can't fill the list", () => {
  const due = [
    { title: "EEE 1: Homework 3", code: "EEE-1", date: "2027-02-04T23:59" }, { title: "Lab 2", code: "EEE-1", date: "2027-02-05" }, { title: "Reading", code: "EEE-1", date: "2027-02-05" },
    { title: "Midterm exam", code: "MAT-1", date: "2027-02-08" }, { title: "Final draft", code: "ENG-1", date: "2027-02-03" }, { title: "Homework 9", code: "MAT-1", date: "2027-02-20" }, { title: "Done", code: "MAT-1", date: "2027-02-03", done: true },
  ];
  const plan = planFor({ now: NOW, due, cardsDue: { "EEE-1": 9 }, weak: [{ course: "MAT-1", topic: "Eigenvalues", percent: 30 }], classes: [{ code: "EEE-1", start: new Date(2027, 1, 3, 10).getTime() }] });
  assert.equal(plan.length, 5);
  assert.equal(plan[0].title, "Final draft"); // due today, and a final draft isn't a test
  assert.equal(plan[1].title, "Homework 3");
  assert.deepEqual(plan.find((t) => t.act.do === "exam").act, { do: "exam", course: "MAT-1" });
  assert.equal(plan.filter((t) => t.act.do === "work" && t.act.course === "EEE-1").length, 2);
  assert.ok(!plan.some((t) => t.title === "Done" || t.title === "Homework 9"));
  assert.deepEqual(planFor({ now: NOW }), []);
});
test("weak spots come from the newest try and from cards you keep forgetting", () => {
  const weak = weakSpots({
    exams: [{ course: "E", attempts: [{ at: 1, topics: [{ topic: "Filters", got: 0, max: 2 }] }, { at: 2, topics: [{ topic: "Filters", got: 2, max: 2 }, { topic: "Op amps", got: 1, max: 3 }] }] }, { course: "E" }],
    cards: [{ course: "E", title: "Units", from: "cards", reps: 6, lapses: 3 }, { course: "E", title: "Easy ones", from: "cards", reps: 6, lapses: 0 }],
  });
  assert.deepEqual(weak.map((w) => [w.topic, w.percent]), [["Units", 0], ["Op amps", 33]]);
});
test("class times follow the semester and skip classes that are over", () => {
  const config = { semesterStart: "2027-01-11", semesterEnd: "2027-02-03", classes: [{ code: "A", days: ["Wed", "Thu"], start: "10:00", end: "11:00" }, { code: "B", days: ["Wed"], start: "07:00", end: "08:00" }, { code: "Old", days: ["Wed"], start: "10:00", semester: "Fall" }] };
  assert.deepEqual(classTimes(config, NOW).map((c) => c.code), ["A"]); // Thursday is after the semester ends
});
test("a streak survives a morning before you've started", () => {
  assert.equal(streakOf({ 10: 1, 9: 1, 8: 2, 6: 1 }, 10), 3);
  assert.equal(streakOf({ 9: 1, 8: 2 }, 10), 2);
  assert.equal(streakOf({ 8: 2 }, 10), 0);
});
test("the screen still shows when a part of it is broken, and studying is counted", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-today-"));
  try {
    const t = createToday({ file: path.join(dir, "activity.json"), now: () => NOW, getConfig: async () => ({ classes: [{ code: "A" }] }), calendars: { view: async () => { throw new Error("offline"); } }, spaced: { due: async () => ({ byCourse: { A: 4 }, total: 9, next: 0 }), cards: async () => [] }, studio: { all: async () => [] }, inbox: async () => 2 });
    await Promise.all([t.studied(3), t.studied(1)]);
    const v = await t.view();
    assert.deepEqual([v.cards.due, v.streak, v.heat.at(-1), v.hasDates, v.setUp], [4, 1, 4, false, true]);
    assert.deepEqual(v.plan.map((p) => p.act.do), ["cards", "sort"]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "activity.json"), "utf8")).version, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
