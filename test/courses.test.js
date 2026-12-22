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
  for (const bad of ["..", "../out", ".", at("out"), "missing"]) await assert.rejects(courses.withExamples("MAT-154", bad), /inside one of your reference/);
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

test("chats don't read the linked notes DAJ wrote itself", async (t) => {
  const { put, courses } = setup(t);
  put("out/Spring/STG-242/Notes/beams.txt", "A beam reaction balances the load on the beam.");
  put("out/Spring/STG-242/Study tools/Beams - linked notes/Beam reaction.md", "A beam reaction balances the load on the beam, says the AI.");
  const r = await courses.context("beam reaction load", "STG-242");
  assert.deepEqual([r.files.map((f) => f.name), r.total], [["beams.txt"], 1]);
});

test("chat names are cleaned up", () => {
  assert.equal(readTitle('{"title":" \\"Truss Lab 2\\nReport.\\" "}'), "Truss Lab 2 Report");
  assert.equal(readTitle("nonsense"), "");
  assert.equal(readTitle('{"title":5}'), "");
});

test("class and semester chats read the files that fit, from every reference folder, nicknames included", async (t) => {
  const { at, put, s, courses } = setup(t);
  put("out/Spring/STG-242/Week 3/STG-242-truss.txt", "Method of joints for a truss: sum the forces at each pin.");
  put("out/Spring/STG-242/Week 3/STG-242-truss copy.txt", "Method of joints for a truss: sum the forces at each pin.");
  put("ref/STG-242 Jay/beams.txt", "Shear and moment diagrams for beams.");
  put("ref/Other/cooking.txt", "How to make soup with joints of meat.");
  put("Junior/Statics stuff/Week 1/pins.txt", "Pins and joints carry forces in a truss.");
  put("Junior/DOE/Week 2/gage.txt", "A gage R&R study splits measurement error.");
  s.config = o.normalizeConfig({ references: [at("Junior"), at("Junior"), at("ref")], classes: [...s.config.classes, { code: "ESG-374", name: "Experiments", aka: "DOE" }] }, s.config);
  assert.deepEqual(s.config.references, [at("Junior")]);

  const view = await courses.view("STG-242");
  assert.deepEqual(view.examples.map((f) => [f.place, f.group]).sort(), [["reference", "STG-242 Jay"], ["reference-1", "Junior / Statics stuff / Week 1"]]);
  assert.deepEqual(view.mine.map((f) => f.group), ["Week 3", "Week 3"]);

  const r = await courses.context("how do I solve a truss with the method of joints?", "STG-242");
  assert.deepEqual(r.files.map((f) => f.name), ["STG-242-truss copy.txt", "pins.txt"], "the same text is only sent once, and unrelated classes aren't read");
  assert.equal(r.files[1].place, "reference-1");
  assert.equal(r.total, 4);
  assert.ok(r.list.includes("Examples: Statics stuff/Week 1/pins.txt"));

  const nick = await courses.context("what is a gage R&R", "ESG-374");
  assert.deepEqual(nick.files.map((f) => f.name), ["gage.txt"]);

  assert.equal((await courses.view("@Fall")).name, "All Fall classes", "an older semester has its own chat too");
  await assert.rejects(courses.view("@Winter"), /no classes/);
  const all = await courses.context("forces in a truss and gage studies", "@Spring");
  assert.deepEqual(all.files.map((f) => f.name).sort(), ["STG-242-truss copy.txt", "gage.txt", "pins.txt"]);
  assert.equal((await courses.view("@Spring")).name, "All Spring classes");
  const general = await courses.context("soup made with joints of meat", "@*");
  assert.ok(general.files.some((f) => f.name === "cooking.txt"), "General inquiries reads every file, even ones no class claims");
  assert.ok(general.classes.length >= 2, "and knows every class");
  assert.equal((await courses.view("@*")).name, "General inquiries");
  await assert.rejects(o.resolveRoots({ ...s.config, references: [at("inbox", "x")] }), /not found|protected/);
  await assert.rejects(o.resolveRoots({ ...s.config, references: [at("inbox")] }), /protected/);
});

test("each class's examples are copied into its Examples folder once, and recordings are left out", async (t) => {
  const { at, put, s, courses } = setup(t);
  put("Junior/STG 242/CLC Projects/plan.txt", "the plan");
  put("Junior/STG 242/Week 2/lecture.m4a", "audio");
  put("Junior/DOE/hw.txt", "doe");
  put("out/Spring/STG-242/Examples/Junior/STG 242/CLC Projects/old.txt", "already mine");
  s.config = o.normalizeConfig({ references: [at("Junior")], classes: [...s.config.classes, { code: "ESG-374", aka: "DOE" }] }, s.config);
  const first = await courses.copyExamples();
  assert.deepEqual([first.copied, first.left, first.failed], [2, 1, []]);
  assert.equal(fs.readFileSync(at("out", "Spring", "STG-242", "Examples", "Junior", "STG 242", "CLC Projects", "plan.txt"), "utf8"), "the plan");
  assert.equal(fs.readFileSync(at("out", "Spring", "ESG-374", "Examples", "Junior", "DOE", "hw.txt"), "utf8"), "doe");
  assert.equal(fs.readFileSync(at("Junior", "STG 242", "CLC Projects", "plan.txt"), "utf8"), "the plan", "the original stays");
  const again = await courses.copyExamples();
  assert.deepEqual([again.copied, again.already], [0, 2]);
  const view = await courses.view("STG-242");
  assert.ok(!view.examples.some((f) => f.name === "plan.txt"), "a copied example is listed once, with your files");
  assert.ok(view.mine.some((f) => f.name === "plan.txt" && f.group === "Examples"));
  const asked = await courses.locate("open my example plan", "STG-242");
  assert.deepEqual(asked.files.map((f) => [f.place, f.name]), [["organized", "plan.txt"]], "a copied example is still found when you ask for it");
  s.config = o.normalizeConfig({ classes: s.config.classes.map((c) => (c.code === "STG-242" ? { ...c, examples: "Junior/STG 242/CLC Projects" } : c)) }, s.config);
  assert.equal((await courses.withExamples("STG-242", "Junior/STG 242/CLC Projects")).find((c) => c.code === "STG-242").examples, "Junior/STG 242/CLC Projects");
  await assert.rejects(courses.withExamples("STG-242", "Junior/../out"), /Pick a folder/);
});

test("a reference folder's own name counts, so a classmate's folder fits its class", async (t) => {
  const { at, put, s, courses } = setup(t);
  put("Alex Statics 2026/Topic 1 Homework.txt", "x");
  put("Sam MAT-154 notes/day 1.txt", "x");
  put("ref/Statics/pins.txt", "x");
  s.config = o.normalizeConfig({ references: [at("Alex Statics 2026"), at("Sam MAT-154 notes")] }, s.config);
  assert.deepEqual((await courses.view("STG-242")).examples.map((f) => f.name).sort(), ["Topic 1 Homework.txt", "pins.txt"]);
  assert.deepEqual((await courses.view("MAT-154")).examples.map((f) => f.name), ["day 1.txt"]);
});

test("a class folder you made in the destination is read and used, next to DAJ's semester folder", async (t) => {
  const { at, put, s, courses } = setup(t);
  put("out/Spring/STG-242/Notes/old.txt", "sorted before");
  put("out/Spring/MAT-999/Notes/stray.txt", "x");
  assert.deepEqual(o.folderFor(s.config, "STG-242"), ["Spring", "STG-242"]);
  put("out/STG-242/My week/mine.txt", "saved by hand");
  put("out/STG-242/loose.txt", "x");
  put("inbox/STG-242 hw.txt", "x");
  const groups = async (code) => Object.fromEntries((await courses.view(code)).mine.map((f) => [f.path, f.group]));
  assert.deepEqual(await groups("STG-242"), { "Spring/STG-242/Notes/old.txt": "Notes", "STG-242/My week/mine.txt": "My week", "STG-242/loose.txt": "Other" });
  assert.deepEqual(await groups("@Spring"), { "Spring/MAT-999/Notes/stray.txt": "MAT-999 / Notes", "Spring/STG-242/Notes/old.txt": "STG-242 / Notes", "STG-242/My week/mine.txt": "STG-242 / My week", "STG-242/loose.txt": "STG-242" });
  const plan = await o.makePlan(s.config, [{ path: "STG-242 hw.txt", course: "STG-242", kind: "assignment", date: "2026-10-02" }]);
  assert.equal(plan.entries[0].to, path.join("STG-242", "STG-242-hw.txt"), "no new Assignments folder next to the ones you made");
  // Classes without a folder of yours, and projects, keep DAJ's layout.
  fs.mkdirSync(at("out/Shed"));
  assert.deepEqual([o.folderFor(s.config, "MAT-154"), o.folderFor(s.config, "Shed")], [["Fall", "MAT-154"], ["Projects", "Shed"]]);
  // A file isn't a folder.
  put("out/MAT-154", "x");
  assert.deepEqual(o.foldersFor(s.config, "MAT-154"), [["Fall", "MAT-154"]]);
});

test("a class can also use folders that aren't named after it", async (t) => {
  const { at, put, s, courses } = setup(t);
  put("tools/MATLAB/General/plot.m", "x");
  put("tools/MATLAB/Linear/eig.m", "x");
  put("ref/STG 242/lab.txt", "x");
  put("ref/CAD/part.txt", "x");
  s.config = o.normalizeConfig({ references: [at("tools", "MATLAB")] }, s.config);
  const names = async (code) => (await courses.view(code)).examples.map((f) => f.name).sort();
  const set = async (code, change) => { s.config = o.normalizeConfig({ classes: await courses.withExamples(code, change) }, s.config); };
  assert.deepEqual(await names("STG-242"), ["lab.txt"]);
  assert.ok((await courses.view("STG-242")).folders.includes("MATLAB")); // a whole reference folder can be picked
  await set("STG-242", { also: ["MATLAB", "CAD"] });
  assert.deepEqual(await names("STG-242"), ["eig.m", "lab.txt", "part.txt", "plot.m"]);
  assert.deepEqual(await names("MAT-154"), []);
  await set("MAT-154", { also: ["MATLAB/Linear"] });
  assert.deepEqual(await names("MAT-154"), ["eig.m"]);
  // Saving the class list elsewhere keeps them, and so does setting the main folder. An empty list clears them.
  s.config = o.normalizeConfig({ classes: s.config.classes.map(({ also, ...c }) => c) }, s.config);
  await set("STG-242", { folder: "STG 242" });
  assert.deepEqual((await courses.view("STG-242")).also, ["MATLAB", "CAD"]);
  await set("STG-242", { also: [] });
  assert.deepEqual(await names("STG-242"), ["lab.txt"]);
  for (const bad of ["..", "../out", ".", "MATLAB/../../out", "missing"]) await assert.rejects(courses.withExamples("MAT-154", { also: [bad] }), /inside one of your reference/, bad);
});

test("a class kept in the list stays kept when classes are saved or the semester changes", (t) => {
  const { s } = setup(t);
  const pin = (config, on) => o.normalizeConfig({ classes: config.classes.map((c) => (c.code === "MAT-154" ? { ...c, pinned: on } : c)) }, config);
  let config = pin(s.config, true);
  assert.deepEqual(config.classes.map((c) => !!c.pinned), [false, true, false]);
  assert.equal(config.classes[1].semester, "Fall");
  config = o.normalizeConfig({ semester: "Summer", classes: config.classes.map(({ pinned, ...c }) => c) }, config);
  assert.equal(config.classes[1].pinned, true);
  assert.equal(pin(config, false).classes[1].pinned, undefined);
});
