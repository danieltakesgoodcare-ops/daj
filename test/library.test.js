// Projects, dropped files, finding files, overlap checks, the Obsidian copy, and the shared library, in throwaway folders.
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
const { createVault } = require("../vault");

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-library-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (...p) => path.join(root, ...p);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
  for (const d of ["inbox", "out", "Vault", "Shared", "data"]) fs.mkdirSync(at(d));
  const s = { config: o.normalizeConfig({ inbox: at("inbox"), destination: at("out"), semester: "Spring", classes: [{ code: "BIO-181", name: "Biology" }, { project: true, code: "Garden Shed", name: "Building a shed" }, { project: true, code: "Art" }] }) };
  const vault = createVault({ dir: at("data"), getConfig: async () => s.config, obsidianList: at("data", "obsidian.json") });
  return { at, put, s, vault };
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

test("the Obsidian copy adds files and index notes without touching yours", async (t) => {
  const { at, put, vault } = setup(t);
  fs.writeFileSync(at("data", "obsidian.json"), JSON.stringify({ vaults: { a: { path: at("Vault") }, b: { path: at("missing") } } }));
  put("out/Spring/BIO-181/Notes/cells (1) #2.txt", "cells");
  put("out/Projects/Garden Shed/Other/plan.pdf", "plan");
  put("out/Spring/BIO-181/Lectures/talk.wav", "sound");
  put("Vault/My note.md", "mine");
  put("Vault/DAJ/Projects/Garden Shed/Other/plan.pdf", "my own different file");
  assert.deepEqual((await vault.view()).vaults, [at("Vault")]);
  await assert.rejects(vault.sync(), /Choose/);
  await vault.save({ folder: at("Vault") });
  const first = await vault.sync();
  assert.deepEqual([first.copied, first.audio, first.failed], [2, 1, []]);
  assert.equal(fs.readFileSync(at("Vault/DAJ/Projects/Garden Shed/Other/plan.pdf"), "utf8"), "my own different file");
  assert.equal(fs.readFileSync(at("Vault/DAJ/Projects/Garden Shed/Other/plan-2.pdf"), "utf8"), "plan");
  const index = at("Vault/DAJ/Spring/BIO-181/BIO-181 index.md");
  assert.match(fs.readFileSync(index, "utf8"), /\(Notes\/cells%20%281%29%20%232\.md\)/);
  assert.match(fs.readFileSync(at("Vault/DAJ/DAJ home.md"), "utf8"), /BIO-181/);

  fs.appendFileSync(index, "\nMy own thoughts");
  fs.unlinkSync(at("Vault/DAJ/Projects/Garden Shed/Other/plan-2.pdf")); // deleted on purpose, so it stays deleted
  put("out/Spring/BIO-181/Notes/more.txt", "more");
  assert.equal((await vault.sync()).copied, 1);
  assert.match(fs.readFileSync(index, "utf8"), /more\.md[^]*My own thoughts/);
  assert.ok(!fs.existsSync(at("Vault/DAJ/Projects/Garden Shed/Other/plan-2.pdf")));
  assert.equal(fs.readFileSync(at("Vault/My note.md"), "utf8"), "mine");
  fs.writeFileSync(index, "I rewrote this");
  await vault.sync();
  assert.equal(fs.readFileSync(index, "utf8"), "I rewrote this");
  for (const folder of [at("out"), at("out", "Spring"), at("inbox"), at("missing"), "relative"]) await assert.rejects(vault.save({ folder }));
});

test("only confirmed notes and cleaned photos go in the shared library", async (t) => {
  const { at, put, vault } = setup(t);
  put("out/Spring/BIO-181/Notes/cells.txt", "my notes");
  put("out/Spring/BIO-181/Class Photos/board.jpg", "GPS 33.4");
  put("out/Spring/BIO-181/Assignments/essay.txt", "graded");
  put("out/Spring/BIO-181/Slides/week1.pdf", "teacher's");
  await vault.save({ folder: at("Vault") });
  await assert.rejects(vault.save({ shared: at("Vault") }), /separate/);
  await vault.save({ shared: at("Shared"), by: "Dee" });
  const files = (await vault.view()).files.map((f) => f.path);
  assert.deepEqual(files.map((f) => path.basename(f)).sort(), ["board.jpg", "cells.txt"]);
  const notes = files.find((f) => f.endsWith("cells.txt"));
  const photo = files.find((f) => f.endsWith("board.jpg"));
  await assert.rejects(vault.share({ path: notes }), /permission/);
  await assert.rejects(vault.share({ path: path.join("Spring", "BIO-181", "Assignments", "essay.txt"), confirmed: true }), /can't be shared/);
  await assert.rejects(vault.share({ path: photo, confirmed: true }), /prepare/);
  await vault.share({ path: notes, title: "Cell [notes]", about: "Week 1", confirmed: true });
  await assert.rejects(vault.share({ path: notes, confirmed: true }), /already/);
  await vault.share({ path: photo, confirmed: true, image: `data:image/jpeg;base64,${Buffer.from("clean").toString("base64")}` });
  assert.equal(fs.readFileSync(at("Shared/BIO-181/board.jpg"), "utf8"), "clean");
  const all = fs.readFileSync(at("Shared/Start here.md"), "utf8") + fs.readFileSync(at("Shared/library.json"), "utf8");
  assert.match(all, /Week 1 \(shared by Dee\)/);
  assert.ok(!all.includes("Spring") && !all.includes(os.homedir()));

  const page = () => fs.readFileSync(at("Shared/index.html"), "utf8");
  assert.match(page(), /"title":"Cell \[notes\]".*"by":"Dee".*"text":"my notes"/);
  assert.ok(!page().includes("GPS") && !page().includes(os.homedir()));
  assert.ok(fs.existsSync(at("Shared/.nojekyll")));
  put("out/Spring/BIO-181/Notes/trick.txt", "</script><script>alert(1)</script>");
  const trick = path.join("Spring", "BIO-181", "Notes", "trick.txt");
  await vault.share({ path: trick, by: "<b>Sam</b>", confirmed: true });
  assert.equal(page().split("</script>").length, 3); // only DAJ's own two
  await vault.unshare("BIO-181/trick.md");
  assert.ok(!page().includes("alert(1)"));
  fs.writeFileSync(at("Shared/README.md"), "my own rules");
  await vault.save({ shared: at("Shared"), name: "Study <group>" });
  assert.match(page(), /<title>Study &lt;group&gt;<\/title>/);
  assert.equal(fs.readFileSync(at("Shared/README.md"), "utf8"), "my own rules");
  put("Site/index.html", "someone's site");
  await assert.rejects(vault.save({ shared: at("Site") }), /didn't make/);
  assert.equal(fs.readFileSync(at("Site/index.html"), "utf8"), "someone's site");
  assert.equal((await vault.view()).sharedFolder, at("Shared"));

  fs.writeFileSync(at("Shared/BIO-181/board.jpg"), "edited");
  await assert.rejects(vault.unshare("BIO-181/board.jpg"), /changed/);
  await vault.unshare("BIO-181/cells.md");
  assert.deepEqual(fs.readdirSync(at("Shared/BIO-181")), ["board.jpg"]);
  assert.ok(fs.existsSync(at("out", notes)));
  await assert.rejects(vault.unshare("../out/Spring/BIO-181/Notes/cells.txt"), /isn't in/);
});
