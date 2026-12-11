"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const o = require("../organizer");

test("every organized file is copied to the mirror folder once, recordings left out, nothing overwritten", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-mirror-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (...p) => path.join(dir, ...p);
  const put = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
  put("out/Fall/STG-242/Notes/notes.txt", "truss");
  put("out/Fall/STG-242/Lectures/Audio/lecture.wav", "sound");
  put("out/Fall/STG-242/Lectures/Transcripts/lecture.txt", "what was said");
  put("drive/DAJ/Fall/STG-242/Notes/notes.txt", "changed in Drive");
  fs.mkdirSync(at("in"));
  const config = o.normalizeConfig({ inbox: at("in"), destination: at("out"), mirror: at("drive", "DAJ") });
  assert.throws(() => o.normalizeConfig({ mirror: at("out", "x") }, config), /separate/);
  assert.throws(() => o.normalizeConfig({ mirror: "relative\\folder" }, config), /full path/);

  const r = await o.mirror(config);
  assert.deepEqual({ copied: r.copied, already: r.already, left: r.left, failed: r.failed.length }, { copied: 1, already: 1, left: 1, failed: 0 });
  assert.equal(fs.readFileSync(at("drive/DAJ/Fall/STG-242/Lectures/Transcripts/lecture.txt"), "utf8"), "what was said");
  assert.equal(fs.readFileSync(at("drive/DAJ/Fall/STG-242/Notes/notes.txt"), "utf8"), "changed in Drive", "a file already there is never overwritten");
  assert.ok(!fs.existsSync(at("drive/DAJ/Fall/STG-242/Lectures/Audio/lecture.wav")));
  assert.equal((await o.mirror(config)).copied, 0, "the second run has nothing new to copy");
  assert.equal((await o.mirror({ ...config, mirror: "" })).copied, 0);
});
