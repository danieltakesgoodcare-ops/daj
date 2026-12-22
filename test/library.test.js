// Projects, dropped files, finding files, and overlap checks, in throwaway folders.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { Readable } = require("stream");
const o = require("../organizer");
const { find, rank } = require("../search");
const { compare } = require("../overlap");

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-library-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (...p) => path.join(root, ...p);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
  for (const d of ["inbox", "out", "Vault", "Shared", "data"]) fs.mkdirSync(at(d));
  const s = { config: o.normalizeConfig({ inbox: at("inbox"), destination: at("out"), semester: "Spring", classes: [{ code: "BIO-181", name: "Biology" }, { project: true, code: "Garden Shed", name: "Building a shed" }, { project: true, code: "Art" }] }) };
  return { at, put, s };
}

test("projects are organized beside classes, without needing a semester", async (t) => {
  const { at, put, s } = setup(t);
  put("inbox/garden-shed roof.txt", "x");
  put("inbox/BIO-181 art of cells notes.txt", "x");
  put("inbox/story.txt", "the art of the garden");
  const files = (await o.scan(s.config)).files;
  const of = (name) => files.find((f) => f.path.includes(name));
  assert.equal(of("roof").course, "Garden Shed");
  assert.equal(of("cells").course, "BIO-181");
  assert.equal(of("story").course, "");
  const config = o.normalizeConfig({ semester: "" }, s.config);
  const item = (course, p) => ({ path: p, course, kind: "photo", date: "2027-01-22" });
  const plan = await o.makePlan(config, [item("Garden Shed", "garden-shed roof.txt")]);
  assert.match(plan.entries[0].to, /^Projects.Garden Shed.Photos.Garden Shed-01-22\.txt$/);
  await assert.rejects(o.makePlan(config, [item("BIO-181", "story.txt")]), /semester/);
  assert.throws(() => o.normalizeConfig({ classes: [{ code: "ART" }, { project: true, code: "Art" }] }), /listed twice/);
  assert.ok(!fs.existsSync(at("out", "Projects")));
});

test("dropped files are added without overwriting, and bad names can't escape", async (t) => {
  const { at, put, s } = setup(t);
  put("inbox/a.txt", "first");
  const add = (name, text) => o.addFile(s.config, name, Readable.from([Buffer.from(text)]));
  assert.equal(await add("a.txt", "second"), "a (2).txt");
  assert.equal(fs.readFileSync(at("inbox", "a.txt"), "utf8"), "first");
  assert.equal(await add("..\\..\\evil.txt", "x"), "evil.txt");
  await assert.rejects(add("setup.exe", "x"), /\.exe/);
  const broken = new Readable({ read() { this.destroy(new Error("stopped")); } });
  await assert.rejects(o.addFile(s.config, "half.pdf", broken));
  assert.deepEqual(fs.readdirSync(at("inbox")).sort(), ["a (2).txt", "a.txt", "evil.txt"]);
});

test("finding files ranks the right passages first", async (t) => {
  const { at, put } = setup(t);
  put("out/Spring/BIO-181/Notes/cells.txt", `${"Intro text about nothing much. ".repeat(60)}\nThe cell membrane controls osmosis and diffusion of water.\n${"Closing words for padding. ".repeat(60)}`);
  put("out/Spring/BIO-181/Notes/plants.txt", "Plants use sunlight. Water matters.");
  put("out/private/secret.txt", "osmosis membrane secret");
  const places = [{ label: "Organized files", root: at("out"), exclude: [at("out", "private")] }];
  const r = await find("How does osmosis work across a cell membrane?", places);
  assert.equal(r.searched, 2);
  assert.match(r.results[0].path, /cells/);
  assert.match(r.results[0].best, /osmosis/);
  assert.match(r.results[0].excerpt, /osmosis/);
  assert.ok(!JSON.stringify(r).includes("secret"));
  assert.deepEqual(rank("zebra", [{ path: "a", text: "nothing here" }]), []);
  assert.deepEqual(rank("", [{ path: "a", text: "nothing here" }]), []);
  assert.equal(rank("DNA", [{ path: "a", text: "DNA is copied" }, { path: "b", text: "other" }]).length, 1);
});

test("overlap finds shared wording and leaves out quotations", () => {
  const sample = "The mitochondria is the main source of energy for almost every cell in the body. Plants also have chloroplasts.";
  const draft = "My view is different. The Mitochondria is the main source of energy, for almost every cell we know. I also agree that plants matter.";
  const r = compare(draft, sample);
  assert.equal(r.passages.length, 1);
  assert.equal(r.passages[0].text, "The Mitochondria is the main source of energy, for almost every cell");
  assert.equal(r.matched, 12);
  assert.equal(r.percent, Math.round(12 / r.words * 100));
  const q = compare(`As one writer says, "the mitochondria is the main source of energy" (Lee, 2020).`, sample);
  assert.deepEqual([q.percent, q.passages[0].quoted], [0, true]);
  assert.equal(compare(sample, sample).percent, 100);
  assert.equal(compare("", sample).percent, 0);
  const started = Date.now();
  compare("a b c d e f ".repeat(5000), "a b c d e f ".repeat(5000));
  assert.ok(Date.now() - started < 5000);
});

test("a whole-class overview reads a little of every file, notes first", async (t) => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const search = require("../search");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-survey-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "Notes"));
  fs.writeFileSync(path.join(dir, "Notes", "trusses.txt"), "Trusses: two-force members, method of joints and method of sections.");
  fs.writeFileSync(path.join(dir, "Notes", "friction.txt"), "Dry friction: static friction is at most mu_s times the normal force.");
  fs.writeFileSync(path.join(dir, "syllabus.txt"), "Course syllabus with grading and office hours, a longer file than the notes are.");
  const { results } = await search.find("", [{ label: "organized", root: dir }], { overview: true });
  require("node:assert/strict").deepEqual(results.map((r) => r.path.replace(/\\/g, "/")).slice(0, 2).sort(), ["Notes/friction.txt", "Notes/trusses.txt"]);
  require("node:assert/strict").equal(results.length, 3);
});

test("a question about lab 3 finds lab 3, however its number is written", () => {
  const { rank } = require("../search");
  const { equal, ok } = require("node:assert/strict");
  const docs = (...paths) => paths.map((path) => ({ path, text: "Lab handout: build the circuit and write a report." }));
  equal(rank("what does lab 3 ask me to build", docs("Lab 1 handout.pdf", "Lab 2 handout.pdf", "Lab_03 handout.pdf", "Lab 13 handout.pdf"))[0].path, "Lab_03 handout.pdf");
  equal(rank("hw7 help", docs("Homework 1.pdf", "Homework 7.pdf"))[0].path, "Homework 7.pdf");
  equal(rank("week 6 notes", docs("Week 5/notes.pdf", "Week 6/notes.pdf"))[0].path, "Week 6/notes.pdf");
  ok(rank("lab handout", docs("Lab 1 handout.pdf")).length); // no number asked for
});
