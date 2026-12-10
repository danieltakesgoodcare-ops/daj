// Watched inbox checks, in throwaway folders.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const { createInbox } = require("../inbox");

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-inböx-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const at = (...p) => path.join(root, ...p);
  for (const d of ["inbox", "inbox/DAJ", "other", "data"]) fs.mkdirSync(at(d));
  fs.writeFileSync(at("inbox", "old.txt"), "already here");
  const s = { config: o.normalizeConfig({ inbox: at("inbox"), destination: at("inbox", "DAJ"), semester: "Spring", classes: [{ code: "STG-242" }] }), told: [] };
  const open = () => createInbox({ dir: at("data"), getConfig: async () => s.config, onNew: (n) => s.told.push(n), every: 0 });
  const add = (name, text = name) => { fs.mkdirSync(path.dirname(at("inbox", name)), { recursive: true }); fs.writeFileSync(at("inbox", name), text); };
  return { s, at, open, add };
}
const twice = async (box) => { await box.check(); await box.check(); return (await box.view()).files.sort(); };

test("only files that arrive later are new, once they stop changing", async (t) => {
  const { s, at, open, add } = setup(t);
  const box = open();
  assert.deepEqual(await twice(box), []);

  add("STG-242 notes.txt", "half");
  await box.check();
  add("STG-242 notes.txt", "half and the rest"); // still downloading
  await box.check();
  assert.deepEqual((await box.view()).files, []);
  await box.check();
  assert.deepEqual((await box.view()).files, ["STG-242 notes.txt"]);
  assert.deepEqual(s.told, [1]);

  add("Phone Link/photo.jpg");
  add("movie.mp4.crdownload");
  add("empty.txt", "");
  add("DAJ/copy.txt"); // DAJ's own copies
  fs.writeFileSync(at("inbox", "old.txt"), "edited, but not new");
  assert.deepEqual(await twice(box), ["STG-242 notes.txt", path.join("Phone Link", "photo.jpg")].sort());
});

test("new files are remembered, dismissed, and dropped when deleted", async (t) => {
  const { at, open, add } = setup(t);
  const first = open();
  await first.check();
  first.close();
  add("a.txt"); // arrives while DAJ is closed
  add("b.txt");
  add("c.txt");
  const box = open();
  assert.deepEqual(await twice(box), ["a.txt", "b.txt", "c.txt"]);
  await box.seen(["a.txt", "nope", "../x"]);
  await box.seen("not a list");
  fs.unlinkSync(at("inbox", "b.txt"));
  assert.deepEqual(await twice(box), ["c.txt"]);
  assert.deepEqual(await twice(open()), ["c.txt"]);
});

test("changing folders, turning it off, and a missing folder never flood the list", async (t) => {
  const { s, at, open, add } = setup(t);
  fs.writeFileSync(at("other", "theirs.txt"), "x");
  const box = open();
  await box.check();
  const normal = s.config;
  s.config = o.normalizeConfig({ inbox: at("other") }, normal);
  assert.deepEqual(await twice(box), []);
  s.config = o.normalizeConfig({ watch: false }, normal);
  assert.equal(s.config.watch, false);
  await box.check();
  assert.deepEqual(await box.view(), { watching: false, problem: "", files: [] });
  add("while off.txt");
  s.config = normal;
  assert.deepEqual(await twice(box), []);
  fs.renameSync(at("inbox"), at("gone"));
  await box.check();
  assert.match((await box.view()).problem, /not found/);
  fs.renameSync(at("gone"), at("inbox"));
  assert.deepEqual(await twice(box), []);
  assert.equal((await box.view()).problem, "");
  fs.writeFileSync(at("data", "inbox.json"), "{damaged");
  assert.deepEqual(await twice(open()), []);
});

test("scanning only new files still spots duplicates of older ones", async (t) => {
  const { s, open, add } = setup(t);
  const box = open();
  await box.check();
  add("STG-242 again (1).txt", "already here");
  add("STG-242 lab.txt");
  const scan = await o.scan(s.config, { only: await twice(box) });
  assert.deepEqual(scan.files.map((f) => [f.path, f.duplicateOf]).sort(), [["STG-242 again (1).txt", "old.txt"], ["STG-242 lab.txt", ""]]);
  assert.equal((await o.scan(s.config)).files.length, 3);
  assert.equal((await o.scan(s.config, { only: [] })).files.length, 0);
});
