// Organizer checks. Run with: npm test  (uses temporary folders only; DAJ doesn't need to be running)
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const { createSample } = require("./sample");

async function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-test-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const config = o.normalizeConfig(await createSample(root));
  return { root, config };
}
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((rel) => {
  const st = fs.statSync(path.join(dir, rel));
  return st.isFile() ? `${rel}|${st.mtimeMs}|${fs.readFileSync(path.join(dir, rel), "utf8")}` : rel;
});
const byName = (scan, part) => scan.files.find((f) => f.path.includes(part));
const asItem = ({ path: p, course, kind, lecture, topic, date }) => ({ path: p, course, kind, lecture, topic, date });

test("naming rules fill in, and bracketed parts drop out when blank", () => {
  const rule = o.DEFAULT_CONFIG.templates.photo;
  const item = { course: "STG-242", lecture: "8", topic: "5", date: "2027-11-22" };
  assert.equal(o.buildName(rule, item, "IMG_1.JPG"), "STG-242L8T5-11-22.jpg");
  assert.equal(o.buildName(rule, { ...item, topic: "" }, "IMG_1.JPG"), "STG-242L8-11-22.jpg");
  assert.equal(o.buildName("{course}-{original}", item, "stg242 homework 3.docx"), "STG-242-homework 3.docx");
  assert.equal(o.buildName("../{original}", item, "a.txt").includes("/"), false);
  assert.throws(() => o.normalizeConfig({ templates: { photo: "{nope}" } }), /isn't a naming piece/);
});

test("class codes match common spellings but not other classes", () => {
  const re = o.courseRegex("STG-242");
  for (const s of ["STG-242", "stg242 notes", "my_STG_242_hw", "STG-242L8T5"]) assert.ok(re.test(s), s);
  for (const s of ["STG-2421", "XSTG-242", "STG-242L notes", "STG-243"]) assert.ok(!re.test(s), s);
  assert.ok(o.courseRegex("STG-242L").test("STG-242L notes"));
  assert.ok(!o.courseRegex("STG-242L").test("STG-242L8T5"));
});

test("dates, numbers and types are read from filenames", () => {
  assert.deepEqual(o.dateFromName("IMG_20270122_101500.jpg"), { date: "2027-01-22", minutes: 615, source: "filename" });
  assert.equal(o.dateFromName("notes 2027-02-30.txt"), null);
  assert.equal(o.dateFromName("order 9920270122555.txt"), null);
  assert.deepEqual(o.guessNumbers("STG-242L8T5-11-22.jpg"), { lecture: "8", topic: "5" });
  assert.deepEqual(o.guessNumbers("lecture 03 topic 2.md"), { lecture: "3", topic: "2" });
  assert.equal(o.guessKind("HW3.pdf"), "assignment");
  assert.equal(o.guessKind("board.heic"), "photo");
  assert.equal(o.guessKind("collaboration.pdf"), "other");
});

test("photo date taken is read from JPEG EXIF, and broken data is ignored", () => {
  const tiff = Buffer.alloc(80);
  tiff.write("II*\0", 0, "latin1"); tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8); tiff.writeUInt16LE(0x8769, 10); tiff.writeUInt16LE(4, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(26, 18);
  tiff.writeUInt16LE(1, 26); tiff.writeUInt16LE(0x9003, 28); tiff.writeUInt16LE(2, 30); tiff.writeUInt32LE(20, 32); tiff.writeUInt32LE(50, 36);
  tiff.write("2027:01:22 10:15:00\0", 50, "latin1");
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 88]);
  const jpeg = Buffer.concat([head, Buffer.from("Exif\0\0", "latin1"), tiff]);
  assert.deepEqual(o.exifDate(jpeg), { date: "2027-01-22", minutes: 615, source: "photo" });
  assert.equal(o.exifDate(jpeg.subarray(0, 40)), null);
  assert.equal(o.exifDate(Buffer.from("not a photo")), null);
});

test("schedules are read from pasted text", () => {
  const found = o.parseSchedule("STG-242 Statics  MWF 10:00-11:15 AM  Room 214\nBIO 181 General Biology\nTuesday and Thursday 11:30 - 12:45 PM\nMAT-261\tPre-Calculus\tTTh 1:00 PM - 2:15 PM");
  assert.deepEqual(found, [
    { code: "STG-242", name: "Statics", days: ["Mon", "Wed", "Fri"], start: "10:00", end: "11:15" },
    { code: "BIO-181", name: "General Biology", days: ["Tue", "Thu"], start: "11:30", end: "12:45" },
    { code: "MAT-261", name: "Pre-Calculus", days: ["Tue", "Thu"], start: "13:00", end: "14:15" },
  ]);
  assert.deepEqual(o.parseSchedule("nothing here"), []);
});

test("scan suggests classes, spots duplicates and leaves unknown files alone", async (t) => {
  const { config } = await setup(t);
  const before = snapshot(config.inbox);
  const scan = await o.scan(config);
  assert.equal(scan.files.length, 13);
  assert.deepEqual([byName(scan, "scan0042").course, byName(scan, "scan0042").confidence], ["STG-242", "likely"]);
  assert.deepEqual([byName(scan, "Document1").course, byName(scan, "Document1").confidence], ["BIO-181", "likely"]);
  const photo = byName(scan, "101500");
  assert.deepEqual([photo.course, photo.confidence, photo.lecture, photo.lectureEstimated], ["STG-242", "likely", "6", true]);
  assert.equal(byName(scan, "20270123").course, "");
  assert.deepEqual(scan.files.filter((f) => f.duplicateOf).map((f) => [f.path, f.duplicateOf]), [["IMG_20270122_102000 (1).jpg", "IMG_20270122_102000.jpg"]]);
  assert.deepEqual([byName(scan, "homework").kind, byName(scan, "homework").topic, byName(scan, "homework").confidence], ["assignment", "2", "sure"]);
  assert.equal(byName(scan, "chapter 4").course, "BIO-181");
  assert.equal(byName(scan, "grocery").course, "");
  assert.deepEqual(snapshot(config.inbox), before);
  assert.equal(fs.existsSync(config.destination), false);
});

test("approved files are copied and logged, originals don't change, and a rescan knows they're done", async (t) => {
  const { config: typed } = await setup(t);
  const config = typed;
  const weekly = { ...typed, layout: "weeks" };
  const before = snapshot(config.inbox);
  const items = (await o.scan(config)).files.filter((f) => f.course && !f.duplicateOf).map(asItem);
  const byWeek = await o.makePlan(weekly, items);
  assert.ok(byWeek.entries.some((e) => e.to.split(path.sep).includes("Week 2")), "by week, files dated in the semester go in week folders");
  assert.equal(o.weekFolder({ ...weekly, semesterStart: "2027-01-11", semesterEnd: "2027-05-07" }, "STG-242", "2027-01-11"), "Week 1");
  assert.equal(o.weekFolder({ ...weekly, semesterStart: "2027-01-11", semesterEnd: "2027-05-07" }, "STG-242", "2027-01-24"), "Week 3");
  assert.equal(o.weekFolder({ ...weekly, semesterStart: "2027-01-11", semesterEnd: "2027-05-07" }, "STG-242", "2026-12-20"), "");
  const plan = await o.makePlan(config, items);
  assert.equal(fs.existsSync(config.destination), false, "planning writes nothing");
  const photos = plan.entries.filter((e) => e.to.includes("Class Photos")).map((e) => path.basename(e.to));
  assert.deepEqual(photos, ["STG-242L6-01-22.jpg", "STG-242L6-01-22-2.jpg"]);
  assert.deepEqual(await o.applyPlan(plan.id), { copied: items.length, failed: 0, notStarted: 0 });
  for (const e of plan.entries) assert.equal(fs.readFileSync(path.join(config.destination, e.to), "utf8"), fs.readFileSync(path.join(config.inbox, e.from), "utf8"));
  assert.equal(fs.readFileSync(path.join(config.destination, o.LOG_NAME), "utf8").trim().split("\r\n").length, items.length + 1);
  const logs = path.join(path.dirname(config.destination), "data");
  o.setLogDir(logs);
  t.after(() => o.setLogDir(""));
  const more = await o.makePlan(config, [asItem(byName(await o.scan(config, {}), "grocery list"))].map((i) => ({ ...i, course: "STG-242", kind: "other" })));
  await o.applyPlan(more.id);
  assert.ok(fs.existsSync(path.join(logs, o.LOG_NAME)), "with a log folder set, the log goes there");
  assert.deepEqual(snapshot(config.inbox), before);
  await assert.rejects(o.applyPlan(plan.id), /already used/);
  const again = await o.scan(config);
  for (const i of items) assert.equal(again.files.find((f) => f.path === i.path).alreadyOrganized, true, i.path);
});

test("nothing is overwritten, and changed originals aren't copied", async (t) => {
  const { config } = await setup(t);
  const items = (await o.scan(config)).files.filter((f) => f.confidence === "sure").map(asItem);
  const plan = await o.makePlan(config, items);
  const blocked = path.join(config.destination, plan.entries[0].to);
  fs.mkdirSync(path.dirname(blocked), { recursive: true });
  fs.writeFileSync(blocked, "mine");
  fs.appendFileSync(path.join(config.inbox, plan.entries[1].from), " edited");
  const results = [];
  const summary = await o.applyPlan(plan.id, (r) => results.push(r));
  assert.equal(summary.failed, 2);
  assert.equal(fs.readFileSync(blocked, "utf8"), "mine");
  assert.match(results[1].error, /changed after you reviewed/);
  assert.equal(fs.existsSync(path.join(config.destination, plan.entries[1].to)), false);
});

test("paths outside the inbox, links and unsafe folder choices are refused", async (t) => {
  const { root, config } = await setup(t);
  const good = asItem((await o.scan(config)).files.find((f) => f.confidence === "sure"));
  fs.writeFileSync(path.join(root, "secret.txt"), "STG-242 secret");
  await assert.rejects(o.makePlan(config, [{ ...good, path: path.join("..", "secret.txt") }]), /Outside/);
  await assert.rejects(o.makePlan(config, [{ ...good, path: path.join(root, "secret.txt") }]), /Outside/);
  await assert.rejects(o.makePlan(config, [{ ...good, course: "..\\.." }]), /Choose a class/);
  await assert.rejects(o.makePlan(config, [{ ...good, kind: "constructor" }]), /Choose a type/);

  const outside = path.join(root, "outside");
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "STG-242 private.txt"), "x");
  fs.symlinkSync(outside, path.join(config.inbox, "link"), "junction");
  assert.equal(byName(await o.scan(config), "private"), undefined);
  await assert.rejects(o.makePlan(config, [{ ...good, path: path.join("link", "STG-242 private.txt") }]), /links/);

  const roots = (patch) => o.resolveRoots({ ...config, ...patch });
  await assert.rejects(roots({ inbox: os.homedir() }), /whole drive/);
  await assert.rejects(roots({ inbox: path.parse(root).root }), /whole drive/);
  await assert.rejects(roots({ destination: config.inbox }), /destination can't be/);
  await assert.rejects(roots({ destination: root }), /destination can't be/);
  await assert.rejects(roots({ reference: outside, destination: path.join(outside, "x") }), /protected/);
  await assert.rejects(roots({ inbox: "Downloads" }), /full path/);
});

test("a destination folder swapped for a link is refused", async (t) => {
  const { root, config } = await setup(t);
  const plan = await o.makePlan(config, [asItem((await o.scan(config)).files.find((f) => f.confidence === "sure"))]);
  const elsewhere = path.join(root, "elsewhere");
  fs.mkdirSync(elsewhere);
  fs.mkdirSync(config.destination);
  fs.symlinkSync(elsewhere, path.join(config.destination, config.semester), "junction");
  assert.equal((await o.applyPlan(plan.id)).failed, 1);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
});

test("destination and reference folders inside the inbox are not scanned", async (t) => {
  const { config } = await setup(t);
  const reference = path.join(config.inbox, "From a friend");
  const destination = path.join(config.inbox, "DAJ");
  fs.mkdirSync(destination);
  fs.writeFileSync(path.join(destination, "STG-242 old.txt"), "old");
  const scan = await o.scan({ ...config, reference, destination });
  assert.equal(byName(scan, "chapter 4"), undefined);
  assert.equal(byName(scan, "old.txt"), undefined);
});

test("AI suggestions must name a real class", () => {
  const config = o.normalizeConfig({ classes: [{ code: "BIO-181" }] });
  assert.equal(o.readSuggestion(config, "a.txt", '{"course":"BIO-181","kind":"notes","reason":"cells"}').course, "BIO-181");
  for (const reply of ['{"course":"unknown","kind":"other","reason":""}', '{"course":"FAKE-1","kind":"notes"}', "sorry", ""]) {
    assert.equal(o.readSuggestion(config, "a.txt", reply).course, "", reply);
  }
});

test("a school schedule with several semesters keeps each one's classes, names, times and dates", () => {
  const terms = o.parseTerms(`Sam Student 1234567
Last Term Attended: 2026 Fall Semester School Status: Active
2026 Fall Semester - Class Schedule
Course Description Instructor Credits Grade Start Date End Date Status
ABC-101 Intro to Maps Reed, Ana 4.00 A- 9/8/2026 12/20/2026 Completed
ABC-102 Dropped Topics Reed, Ana 4.00 W 9/8/2026 12/20/2026 Dropped
ABC-120L History of Design and Stone,
Lee 1.00 9/8/2026 12/20/2026 Current

Making Lab
2027 Spring Semester - Class Schedule
Course Description Section Instructor Meeting Day Meeting Time Start Date End date Building Room #
XYZ-302 Advanced Kites
& Lab WF700A Reed,
Ana Wed/Fri 7:00 AM - 9:30 AM 1/4/2027 4/25/2027 Hall 1-337
XYZ-441
Wind Systems
TR1000A Staff, Faculty Tue/Thu 10:00 AM - 11:20
AM 1/4/2027 4/25/2027 Hall 1-235
XYZ-474 Kite Design
Project I TEMP Staff, Faculty Mon 7:00 AM - 7:05 AM 1/4/2027 4/25/2027 Campus 1`);
  const none = { days: [], start: "", end: "" };
  assert.deepEqual(terms, [
    { semester: "Fall Semester - 2026", start: "2026-09-08", end: "2026-12-20", classes: [{ code: "ABC-101", name: "Intro to Maps", ...none }, { code: "ABC-120L", name: "History of Design and Making Lab", ...none }] },
    { semester: "Spring Semester - 2027", start: "2027-01-04", end: "2027-04-25", classes: [
      { code: "XYZ-302", name: "Advanced Kites & Lab", days: ["Wed", "Fri"], start: "07:00", end: "09:30" },
      { code: "XYZ-441", name: "Wind Systems", days: ["Tue", "Thu"], start: "10:00", end: "11:20" },
      { code: "XYZ-474", name: "Kite Design Project I", ...none },
    ] },
  ]);
  assert.deepEqual(o.parseTerms("STG-242 Statics\nFall 2026\nMWF 10:00-11:15 AM"), [], "a syllabus isn't a schedule");
  assert.deepEqual(o.parseSchedule("XYZ-302 Kites WF700A Wed/Fri 7:00 AM - 9:30 AM").map((c) => c.code), ["XYZ-302"]);
});

test("app and code folders are skipped, unless one is the folder being organized", async (t) => {
  const { config } = await setup(t);
  const repo = path.join(config.inbox, "My app", "code");
  fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
  fs.writeFileSync(path.join(repo, "STG-242.test.js"), "STG-242");
  const scan = await o.scan(config);
  assert.equal(scan.files.length, 13);
  assert.deepEqual(scan.skipped.software, [path.join("My app", "code")]);
  assert.deepEqual((await o.scan({ ...config, inbox: repo })).files.map((f) => f.path), ["STG-242.test.js"]);
});

test("a file attached in a class goes into that class's folder once, and zipped apps are skipped", async (t) => {
  const { Readable } = require("stream");
  const { root, config } = await setup(t);
  const code = config.classes.find((c) => !c.project).code;
  const first = await o.fileInto(config, code, "lab 3 report.docx", Readable.from([Buffer.from("my lab")]), "2027-02-10");
  const full = path.join(config.destination, first.path);
  assert.equal(first.already, false);
  assert.equal(fs.readFileSync(full, "utf8"), "my lab");
  assert.ok(first.path.includes(code));
  const again = await o.fileInto(config, code, "lab 3 report.docx", Readable.from([Buffer.from("my lab")]), "2027-02-10");
  assert.deepEqual([again.already, again.path], [true, first.path]);
  const changed = await o.fileInto(config, code, "lab 3 report.docx", Readable.from([Buffer.from("my lab, fixed")]), "2027-02-10");
  assert.notEqual(changed.path, first.path);
  assert.ok(!fs.readdirSync(path.dirname(full)).some((n) => n.endsWith(".part")), "no unfinished files are left");
  await assert.rejects(o.fileInto(config, "NOPE-101", "a.txt", Readable.from([Buffer.from("x")])), /Choose a class/);
  await assert.rejects(o.fileInto(config, code, "setup.exe", Readable.from([Buffer.from("x")])), /doesn't organize/);
  for (const name of ["DAJ-0.2.1-windows.zip", "tool-setup-x64.zip", "app.msix"]) fs.writeFileSync(path.join(config.inbox, name), "x");
  fs.writeFileSync(path.join(config.inbox, `${code} project files.zip`), "x");
  const scan = await o.scan(config, {});
  assert.ok(!scan.files.some((f) => /windows|setup|msix/.test(f.path)), "apps and installers are left alone");
  assert.ok(scan.files.some((f) => f.path.endsWith("project files.zip")), "a class zip is still organized");
  assert.ok(root);
});

test("a folder made a reference folder stops being a folder to organize", async (t) => {
  const { root, config } = await setup(t);
  const extra = path.join(root, "Old classes");
  fs.mkdirSync(extra);
  const both = o.normalizeConfig({ sources: [extra] }, config);
  assert.deepEqual(both.sources, [extra]);
  const after = o.normalizeConfig({ references: [extra] }, both);
  assert.deepEqual([after.sources, after.references], [[], [extra]]);
  await o.resolveRoots(after);
});

test("engineering files go to Engineering Files with their names unchanged", () => {
  const o = require("../organizer");
  for (const f of ["truss_solver.m", "Lab3 bracket.SLDPRT", "amp.ms14", "Main.vi", "plate.dwg", "motor.slx", "blink.ino"]) assert.equal(o.guessKind(f), "software", f);
  assert.equal(o.buildName("{name}", { course: "STG-242" }, "STG242 truss_solver.m"), "STG242 truss_solver.m");
  assert.equal(o.normalizeConfig({}).templates.software, "{name}");
  assert.equal(o.KINDS.software, "Engineering Files");
});

/** A destination laid out by hand: folders named the way people say them, with weeks and topics inside. */
async function byHand(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-test-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (rel, text = rel) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  const dirs = (...list) => list.forEach((d) => fs.mkdirSync(path.join(root, d), { recursive: true }));
  dirs("in", "out/DOE/Week 5", "out/DOE/Week 6", "out/DOE/Samples", "out/DOE/CLC", "out/Linear Alebra/Prof Notes", "out/Linear Alebra/Week 1", "out/STG 242/Labs", "out/STG 242/Random class assignments", "out/STOCASTIC/Exam 1", "out/STOCASTIC/Samples");
  put("out/DOE/Week 6/Ethics Paper.docx", "draft");
  put("out/DOE/Samples/DOE HW1.pdf", "blank homework");
  put("out/Linear Alebra/Course Text book.pdf", "book");
  put("out/STOCASTIC/Exam 1/esg384 hw 2.pdf", "blank homework");
  const config = o.normalizeConfig({
    inbox: path.join(root, "in"), destination: path.join(root, "out"), semester: "Fall Semester - 2026", layout: "types", semesterStart: "2026-09-08", semesterEnd: "2026-12-20",
    classes: [
      { code: "ESG-374", name: "Design of Experiments", aka: "DOE" },
      { code: "MAT-345", name: "Applied Linear Algebra I", aka: "Linear Algebra, Linear Alebra" },
      { code: "STG-242", name: "Science of Solid Materials", aka: "Solid Materials" },
      { code: "STG-242L", name: "Science of Solid Materials Lab", aka: "Solid Materials Lab" },
      { code: "ESG-384", name: "Stochastic Processes", aka: "Stocastic" },
      { code: "UNV-115", name: "Chapel" },
    ],
  });
  const plan = async (files) => {
    for (const f of files) put(`in/${f.path}`);
    return o.makePlan(config, files.map((f) => ({ kind: o.guessKind(f.path), date: "2026-12-14", dateSource: "modified", ...f })));
  };
  const where = async (files) => (await plan(files)).entries.map((e) => path.posix.dirname(e.to.split(path.sep).join("/")));
  return { root, config, put, plan, where };
}

test("class folders named by nickname or spelling are used instead of a new set", async (t) => {
  const { config, root } = await byHand(t);
  assert.deepEqual(["ESG-374", "MAT-345", "STG-242", "ESG-384"].map((c) => o.folderFor(config, c)), [["DOE"], ["Linear Alebra"], ["STG 242"], ["STOCASTIC"]]);
  assert.deepEqual(o.folderFor(config, "STG-242L"), ["STG 242", "Labs"], "a lab goes in its class's Labs folder");
  assert.deepEqual(o.folderFor(config, "UNV-115"), ["Fall Semester - 2026", "UNV-115"], "no folder yet, so DAJ's own");
  fs.mkdirSync(path.join(root, "out/ESG-374"));
  assert.deepEqual(o.folderFor(config, "ESG-374"), ["ESG-374"], "the class code beats a nickname");
  fs.mkdirSync(path.join(root, "out/Fall Semester - 2026/Chapel"), { recursive: true });
  assert.deepEqual(o.folderFor(config, "UNV-115"), ["Fall Semester - 2026", "Chapel"], "also inside the semester folder");
});

test("files go into the folders already inside a class folder, and no new ones are made", async (t) => {
  const { root, where } = await byHand(t);
  assert.deepEqual(await where([
    { path: "Ethics Paper.pdf", course: "ESG-374" }, // beside the file with the same name
    { path: "DOE HW1 (1).pdf", course: "ESG-374" },
    { path: "WK5D2 practice problems.pdf", course: "ESG-374" },
    { path: "sample Midterm.pdf", course: "ESG-374" },
    { path: "CLCPressureNotebook.pdf", course: "ESG-374" },
    { path: "Homework 3.pdf", course: "STG-242" }, // homework fits an assignments folder
    { path: "Topic 7 notes.pdf", course: "MAT-345" },
    { path: "Course Text book.pdf", course: "MAT-345" },
    { path: "Exam1 review.pdf", course: "ESG-384" },
    { path: "Exam3_Sample_Problems.pdf", course: "ESG-384" }, // not Exam 1
    { path: "ESG384 HW2.pdf", course: "ESG-384" },
    { path: "formula sheet.pdf", course: "ESG-384" }, // nothing fits, so loose in the class folder
  ]), ["DOE/Week 6", "DOE/Samples", "DOE/Week 5", "DOE/Samples", "DOE/CLC", "STG 242/Random class assignments", "Linear Alebra/Prof Notes", "Linear Alebra", "STOCASTIC/Exam 1", "STOCASTIC/Samples", "STOCASTIC/Exam 1", "STOCASTIC"]);
  assert.equal(fs.existsSync(path.join(root, "out/Fall Semester - 2026")), false);
});

test("notes exported from Squid go in the class's Squid notes folder with their own names, and nothing else does", async (t) => {
  const { root, config, plan, where } = await byHand(t);
  const to = async (files) => (await plan(files)).entries.map((e) => e.to.split(path.sep).join("/"));
  const note = [{ path: "Squid/PDFs/DOE/ESG374 Topic 3 Notes.pdf", course: "ESG-374" }];
  assert.ok(!(await where(note))[0].includes("Squid"), "no such folder, so none is made");
  fs.mkdirSync(path.join(root, "out/DOE/My Squid notes"), { recursive: true });
  fs.mkdirSync(path.join(root, "out/UNV-115/Squid Notes"), { recursive: true });
  fs.writeFileSync(path.join(root, "out/DOE/My Squid notes/Formulas.pdf"), "x");
  assert.deepEqual(await to(note), ["DOE/My Squid notes/ESG374 Topic 3 Notes.pdf"]);
  assert.deepEqual(await where([
    { path: "Squid/PDFs/DOE/WK5D2 practice.pdf", course: "ESG-374" },
    { path: "Topic 4 notes.pdf", course: "ESG-374" }, // notes, but not from Squid
    { path: "Formulas.pdf", course: "ESG-374" }, // the same name as a Squid note
  ]), ["DOE/My Squid notes", "DOE", "DOE"]);
  const weeks = { ...config, layout: "weeks" };
  const items = [{ path: "Squid/PDFs/DOE/WK5D2 practice.pdf", course: "UNV-115", kind: "other", date: "2026-10-14", dateSource: "photo" }, { path: "Topic 4 notes.pdf", course: "UNV-115", kind: "notes", date: "2026-10-14", dateSource: "photo" }];
  assert.deepEqual((await o.makePlan(weeks, items)).entries.map((e) => path.posix.dirname(e.to.split(path.sep).join("/"))), ["UNV-115/Squid Notes", "UNV-115/Week 6"], "week folders still work for the rest");
});

test("notes from Strike Notes go in the class's Strike Notes folder too", async (t) => {
  const { root, where } = await byHand(t);
  fs.mkdirSync(path.join(root, "out/DOE/My Strike Notes"), { recursive: true });
  assert.deepEqual(await where([{ path: "Strike Notes/PDFs/DOE/HW 3.pdf", course: "ESG-374" }, { path: "HW 3 notes.pdf", course: "ESG-374" }]), ["DOE/My Strike Notes", "DOE"]);
});

test("a date written in the file picks the week, but the day a file was last saved doesn't", async (t) => {
  const { where } = await byHand(t);
  assert.deepEqual(await where([
    { path: "board.jpg", course: "ESG-374", date: "2026-10-14", dateSource: "photo" },
    { path: "board 2.jpg", course: "ESG-374", date: "2026-10-28", dateSource: "filename" },
    { path: "board 3.jpg", course: "ESG-374", date: "2026-10-14" },
  ]), ["DOE/Week 6", "DOE/Week 8", "DOE"]);
});

test("the review lists a class's folders, and only those can be picked", async (t) => {
  const { plan, put, config, root } = await byHand(t);
  const first = await plan([{ path: "formula sheet.pdf", course: "ESG-374" }]);
  assert.deepEqual(first.folders["ESG-374"], ["", "CLC", "Samples", "Week 5", "Week 6"]);
  assert.equal(first.entries[0].folder, "");
  assert.ok(first.entries[0].why);
  const item = { path: "formula sheet.pdf", course: "ESG-374", kind: "other", date: "2026-12-14" };
  const picked = await o.makePlan(config, [{ ...item, folder: "Week 5" }]);
  assert.equal(picked.entries[0].to, path.join("DOE", "Week 5", "ESG-374-formula sheet.pdf"));
  const typed = async (newFolder) => (await o.makePlan(config, [{ ...item, newFolder }])).entries[0].folder;
  assert.equal(await typed("Lab Reports"), "Lab Reports");
  assert.equal(await typed("week 5"), "Week 5", "a folder that's there is used as it is");
  assert.equal(await typed("Labs\\Lab 3"), "Labs/Lab 3");
  assert.equal(await typed("../../out"), "out", "it can't leave the class folder");
  assert.equal(await typed("C:\\Windows"), "C-/Windows");
  for (const none of ["", "  ", "..", "../..", 7]) await assert.rejects(typed(none), /Type a folder name/, String(none));
  for (const folder of ["../STG 242", "Week 99", "C:\\Windows", "Week 5/..", 7]) await assert.rejects(o.makePlan(config, [{ ...item, folder }]), /folder/, String(folder));
  await o.applyPlan(picked.id);
  assert.ok(fs.existsSync(path.join(root, "out/DOE/Week 5/ESG-374-formula sheet.pdf")));
  put("in/x.txt");
});

test("a file attached in a class chat also goes into the folders already there", async (t) => {
  const { config } = await byHand(t);
  const { Readable } = require("stream");
  const add = (name) => o.fileInto(config, "ESG-374", name, Readable.from([name]), "2026-12-14").then((r) => r.path.split(path.sep).join("/"));
  assert.equal(await add("Ethics Paper.pdf"), "DOE/Week 6/ESG-374-Ethics Paper.pdf");
  assert.equal(await add("formula sheet.pdf"), "DOE/ESG-374-formula sheet.pdf");
});

test("in week folders, a week written in the filename beats the date", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-test-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const d of ["in", "out/EEE-302", "out/EEE-315/Classmates"]) fs.mkdirSync(path.join(root, d), { recursive: true });
  const config = o.normalizeConfig({ inbox: path.join(root, "in"), destination: path.join(root, "out"), semester: "Spring Semester - 2027", layout: "weeks", semesterStart: "2027-01-04", semesterEnd: "2027-04-25", classes: [{ code: "EEE-302", name: "Advanced Circuits" }, { code: "EEE-315", name: "Digital Circuits" }] });
  const files = [["Week 4 notes.pdf", "EEE-302"], ["homework.pdf", "EEE-302"], ["WK5D2 problems.pdf", "EEE-315"], ["homework 2.pdf", "EEE-315"]];
  for (const [f] of files) fs.writeFileSync(path.join(root, "in", f), f);
  const plan = await o.makePlan(config, files.map(([path, course]) => ({ path, course, kind: o.guessKind(path), date: "2027-01-06", dateSource: "modified" })));
  assert.deepEqual(plan.entries.map((e) => path.posix.dirname(e.to.split(path.sep).join("/"))), ["EEE-302/Week 4", "EEE-302/Week 1", "EEE-315/Week 5", "EEE-315/Week 1"]);
});

test("a Squid note that is already filed is never copied again as a -2 duplicate", async (t) => {
  const { root, config, put, plan } = await byHand(t);
  const stamped = (date, id) => `%PDF-1.4\n1 0 obj << /Title (Topic 3) /ModDate (D:${date}) >> endobj\ntrailer << /ID [<${id}> <${id}>] >>\nthe same notes\n%%EOF`;
  put("out/DOE/My Squid notes/ESG374 Topic 3 Notes.pdf", stamped("20261216090000", "AAAA1111"));
  put("in/Squid/PDFs/DOE/ESG374 Topic 3 Notes.pdf", stamped("20261216134300", "BBBB2222")); // exported again: new date and ID, same notes
  const scan = await o.scan(config);
  const again = scan.files.find((f) => f.shown.endsWith("ESG374 Topic 3 Notes.pdf"));
  assert.ok(again.alreadyOrganized, "the export stamps are ignored, so it counts as already organized");
  const picked = { path: "Squid/PDFs/DOE/ESG374 Topic 3 Notes.pdf", course: "ESG-374", kind: "notes", date: "2026-12-16", dateSource: "modified" };
  assert.deepEqual((await o.makePlan(config, [picked])).entries, [], "and even if picked, no -2 copy is planned");
  put("in/Squid/PDFs/DOE/ESG374 Topic 3 Notes.pdf", stamped("20261217100000", "CCCC3333").replace("same notes", "same notes and a new page"));
  assert.deepEqual((await o.makePlan(config, [picked])).entries.map((e) => path.basename(e.to)), ["ESG374 Topic 3 Notes-2.pdf"], "one you wrote more in is saved beside it");
  const other = await plan([{ path: "Topic 3 Notes.pdf", course: "ESG-374" }]); // not from Squid: the usual -2 rule still applies elsewhere
  assert.equal(other.entries.length, 1);
});

test("Notability's auto-backup: each subject folder names the class, and its PDFs go in a Notability notes folder with their own names", async (t) => {
  const { root, config, put } = await byHand(t);
  put("in/Notability/Linear Algebra/Topic 6.1 Hw.pdf", "%PDF-1.4\nhandwriting only\n%%EOF");
  put("in/Notability/Design of Experiments/Lecture 12.rtf", "{\\rtf1 typed notes}");
  const scan = await o.scan(config);
  const course = (end) => scan.files.find((f) => f.shown.endsWith(end));
  assert.equal(course("Topic 6.1 Hw.pdf").course, "MAT-345");
  assert.equal(course("Topic 6.1 Hw.pdf").confidence, "sure", "the subject's folder name is enough");
  assert.equal(course("Lecture 12.rtf").course, "ESG-374");
  const item = { path: "Notability/Linear Algebra/Topic 6.1 Hw.pdf", course: "MAT-345", kind: "notes", date: "2026-12-14", dateSource: "modified" };
  const to = async () => (await o.makePlan(config, [item])).entries.map((e) => e.to.split(path.sep).join("/"));
  assert.ok(!(await to())[0].includes("Notability"), "no such folder, so none is made");
  fs.mkdirSync(path.join(root, "out/Linear Alebra/My Notability notes"), { recursive: true });
  assert.deepEqual(await to(), ["Linear Alebra/My Notability notes/Topic 6.1 Hw.pdf"]);
  const plan = await o.makePlan(config, [item]);
  assert.equal(plan.entries[0].why, "It's from Notability");
  const other = (await o.makePlan(config, [{ ...item, folder: "Prof Notes" }])).entries[0].to;
  assert.equal(path.dirname(other), path.join("Linear Alebra", "Prof Notes"));
  assert.notEqual(path.basename(other), "Topic 6.1 Hw.pdf", "a folder you pick uses your naming rule");
});

test("a Notability note backed up again unchanged isn't copied twice, and one you wrote more in is saved beside the old one", async (t) => {
  const { root, config, put } = await byHand(t);
  const pdf = (created, id, body) => `%PDF-1.4\n1 0 obj << /Producer (iOS Quartz PDFContext) /CreationDate (D:${created}) /ModDate (D:${created}) >> endobj\n<x:xmpmeta><xmp:CreateDate>${created}</xmp:CreateDate><xmpMM:InstanceID>uuid:${id}</xmpMM:InstanceID></x:xmpmeta>\ntrailer << /ID [<${id}> <${id}>] >>\n${body}\n%%EOF`;
  fs.mkdirSync(path.join(root, "out/DOE/Notability"), { recursive: true });
  put("out/DOE/Notability/Lecture 12.pdf", pdf("20261216090000", "AAAA1111", "page one"));
  put("in/Notability/Design of Experiments/Lecture 12.pdf", pdf("20261218213000", "BBBB2222", "page one")); // backed up again: new dates and IDs
  const scan = await o.scan(config);
  assert.ok(scan.files.find((f) => f.shown.endsWith("Lecture 12.pdf")).alreadyOrganized, "the backup stamps are ignored");
  const item = { path: "Notability/Design of Experiments/Lecture 12.pdf", course: "ESG-374", kind: "notes", date: "2026-12-18", dateSource: "modified" };
  assert.deepEqual((await o.makePlan(config, [item])).entries, [], "even if picked, no -2 copy is planned");
  put("in/Notability/Design of Experiments/Lecture 12.pdf", pdf("20261219080000", "CCCC3333", "page one, page two"));
  const newer = await o.makePlan(config, [item]);
  assert.equal(newer.entries[0].to, path.join("DOE", "Notability", "Lecture 12-2.pdf"), "nothing is overwritten");
  await o.applyPlan(newer.id);
  assert.match(fs.readFileSync(path.join(root, "out/DOE/Notability/Lecture 12.pdf"), "utf8"), /page one\n/);
  put("in/Notability/Design of Experiments/Lecture 12.pdf", pdf("20261219120000", "DDDD4444", "page one, page two")); // the newer version, backed up again
  assert.deepEqual((await o.makePlan(config, [item])).entries, [], "the -2 version counts too, so no -3 copy");
});

test("notes in Notability's own .note format are skipped and counted, so DAJ can say to back up as PDF", async (t) => {
  const { config, put } = await byHand(t);
  put("in/Notability/Linear Algebra/Topic 6.1 Hw.note", "PK\x03\x04 a zip inside");
  put("in/Linear Algebra notes.note", "not a zip, so some other app's note");
  const scan = await o.scan(config);
  assert.equal(scan.skipped.notability, 1);
  assert.deepEqual(scan.files.map((f) => f.shown), ["Linear Algebra notes.note"]);
});
