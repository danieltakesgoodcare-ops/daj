// Older semesters, course pages, and finding a file by asking, in throwaway folders.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const { createCourses, readTitle } = require("../courses");

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-courses-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (...p) => path.join(root, ...p);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
  for (const d of ["inbox", "out", "ref"]) fs.mkdirSync(at(d));
  const s = { config: o.normalizeConfig({ inbox: at("inbox"), destination: at("out"), reference: at("ref"), semester: "Spring", semesterStart: "2027-01-11", semesterEnd: "2027-04-30", classes: [
    { code: "STG-242", name: "Statics", days: ["Fri"], start: "10:00", end: "11:15" },
    { code: "MAT-154", name: "Calculus", days: ["Fri"], start: "10:00", end: "11:15", semester: "Fall" },
    { code: "Shed", project: true }] }) };
  return { at, put, s, courses: createCourses({ getConfig: async () => s.config }) };
}

test("older classes keep their own semester folder and don't claim photos by time", async (t) => {
  const { put, s } = setup(t);
  put("inbox/MAT154 homework.txt", "x");
  put("inbox/IMG_20270122_101500.jpg", "x");
  const files = (await o.scan(s.config)).files;
  assert.equal(files.find((f) => f.path.startsWith("IMG")).course, "STG-242");
  assert.equal(files.find((f) => f.path.startsWith("MAT")).course, "MAT-154");
  const noNow = o.normalizeConfig({ semester: "" }, s.config);
  const plan = await o.makePlan(noNow, [{ path: "MAT154 homework.txt", course: "MAT-154", kind: "assignment", date: "2026-10-02" }]);
  assert.match(plan.entries[0].to, /^Fall.MAT-154.Assignments./);
  assert.equal(o.normalizeConfig({ semester: "Fall" }, s.config).classes[1].semester, undefined);
});

test("a course page shows your files and only that course's examples", async (t) => {
  const { at, put, s, courses } = setup(t);
  put("out/Spring/STG-242/Notes/beams.txt", "mine");
  put("out/Fall/MAT-154/Notes/limits.txt", "mine");
  put("ref/STG 242/Lab 2 truss example.txt", "Method of joints");
  put("ref/Statics extra/beam sheet.txt", "x");
  put("ref/Math stuff/limits sample.txt", "x");
  put("ref/STG-2420/other.txt", "x");
  let v = await courses.view("STG-242");
  assert.deepEqual(v.mine.map((f) => [f.path, f.group]), [["Spring/STG-242/Notes/beams.txt", "Notes"]]);
  assert.deepEqual(v.examples.map((f) => f.path).sort(), ["STG 242/Lab 2 truss example.txt", "Statics extra/beam sheet.txt"]);
  assert.equal((await courses.view("MAT-154")).examples.length, 0);
  s.config = o.normalizeConfig({ classes: await courses.withExamples("MAT-154", "Math stuff") }, s.config);
  v = await courses.view("MAT-154");
  assert.deepEqual([v.semester, v.older, v.examples.map((f) => f.name)], ["Fall", true, ["limits sample.txt"]]);
  // Saving the class list from the Classes step keeps the chosen folder; choosing "by name" clears it.
  s.config = o.normalizeConfig({ classes: s.config.classes.map(({ examples, ...c }) => c) }, s.config);
  assert.equal(s.config.classes[1].examples, "Math stuff");
  s.config = o.normalizeConfig({ classes: await courses.withExamples("MAT-154", "") }, s.config);
  assert.equal(s.config.classes[1].examples, undefined);
  for (const bad of ["..", "../out", ".", at("out"), "missing"]) await assert.rejects(courses.withExamples("MAT-154", bad), /inside your reference/);
  await assert.rejects(courses.view("NOPE"), /isn't in your list/);
});

test("asking for a file finds it by name, then by what's inside", async (t) => {
  const { put, courses } = setup(t);
  put("out/Spring/STG-242/Notes/STG-242L5-Notes.txt", "support reactions on a beam");
  put("out/Spring/STG-242/Assignments/truss homework.txt", "x");
  put("ref/STG-242/Lab 2 truss example.txt", "joints");
  put("ref/MAT-154/truss of numbers.txt", "x");
  const ask = async (q, c = "STG-242") => { const r = await courses.locate(q, c); return [r.sure, ...r.files.map((f) => `${f.place}:${f.name}`)]; };
  assert.deepEqual(await ask("open my example for the truss lab"), [true, "reference:Lab 2 truss example.txt"]);
  assert.deepEqual(await ask("Pull up my truss homework"), [true, "organized:truss homework.txt"]);
  assert.deepEqual(await ask("open my notes about support reactions"), [true, "organized:STG-242L5-Notes.txt"]);
  assert.deepEqual(await ask("open the STG 242 example", ""), [true, "reference:Lab 2 truss example.txt"]);
  assert.deepEqual(await ask("open my example about volcanoes"), [false]);
});

test("chat names are cleaned up", () => {
  assert.equal(readTitle('{"title":" \\"Truss Lab 2\\nReport.\\" "}'), "Truss Lab 2 Report");
  assert.equal(readTitle("nonsense"), "");
  assert.equal(readTitle('{"title":5}'), "");
});
