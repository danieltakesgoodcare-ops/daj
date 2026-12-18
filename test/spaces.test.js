// Shared spaces: two pretend classmates share one folder, each with their own DAJ data, in throwaway folders.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createShared } = require("../shared");
const { createSpaces } = require("../spaces");

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "daj-space-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = path.join(root, "Google Drive", "EEE-302 study group");
  fs.mkdirSync(folder, { recursive: true });
  const person = (name, chats) => {
    const data = path.join(root, name);
    fs.mkdirSync(data, { recursive: true });
    const shared = createShared({ dir: path.join(data, "shared") });
    const spaces = createSpaces({ file: path.join(data, "spaces.json"), shared, chats: async (code) => chats.filter((c) => c.course === code), studio: async () => [{ title: "RC filters flashcards", markdown: "Q: tau? A: RC" }], className: async () => "Circuits II" });
    return { shared, spaces, chats };
  };
  return { root, folder, person };
}
const chat = (title, q, a, course = "EEE-302") => ({ title, course, messages: [{ role: "user", content: q }, { role: "assistant", answers: [{ state: "done", content: a }] }] });

test("two classmates in one space each see the other's chats, read-only, and only their own file is written", async (t) => {
  const { folder, person } = setup(t);
  const ana = person("ana", [chat("Op amps", "What is the gain of an inverting amp?", "-Rf / Rin"), chat("Bio", "Cells?", "Yes", "BIO-181")]);
  const ben = person("ben", [chat("Bode plots", "How do I sketch one?", "Start with the poles and zeros.")]);

  await assert.rejects(ana.spaces.join({ code: "EEE-302", folder, me: "Ana" }), /Tick the box/);
  await assert.rejects(ana.spaces.join({ code: "EEE-302", folder: path.join(folder, "nope"), me: "Ana", promise: true }), /can't find that folder/);
  await ana.spaces.join({ code: "EEE-302", folder, me: "Ana", promise: true });
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "space.json"), "utf8")).course.code, "EEE-302");
  const anaFile = JSON.parse(fs.readFileSync(path.join(folder, "Ana.dajpack"), "utf8"));
  assert.deepEqual(anaFile.items.map((i) => i.title), ["Op amps", "RC filters flashcards"], "only this class's chats, plus Studio items");
  assert.match(anaFile.items[0].text, /\*\*Question:\*\* What is the gain[\s\S]*-Rf \/ Rin/);

  await assert.rejects(ben.spaces.join({ code: "BIO-181", folder, me: "Ben", promise: true }), /shared space for EEE-302/);
  await assert.rejects(ben.spaces.join({ code: "EEE-302", folder, me: "ana", promise: true }), /already uses the name/);
  const list = await ben.spaces.join({ code: "EEE-302", folder, me: "Ben", promise: true });
  assert.deepEqual(list[0].members.map((m) => m.name), ["Ana"]);
  const seen = (await ben.shared.list()).find((p) => p.from === "Ana");
  assert.equal(seen.code, "EEE-302");
  assert.ok(seen.space, "marked as from a shared space");
  assert.deepEqual(seen.files.map((f) => f.replace(/^\d+ /, "")), ["Op amps.md", "RC filters flashcards.md"]);

  await ana.spaces.sync();
  assert.deepEqual((await ana.spaces.list("EEE-302"))[0].members.map((m) => m.name), ["Ben"]);
  assert.deepEqual(fs.readdirSync(folder).sort(), ["Ana.dajpack", "Ben.dajpack", "space.json"], "each DAJ writes only its own file");

  // Ana asks something new: it goes out on the next check, and Ben sees it.
  ana.chats.push(chat("Filters", "What's a notch filter?", "It removes one frequency."));
  await ana.spaces.sync();
  const later = new Date(Date.now() + 5000); fs.utimesSync(path.join(folder, "Ana.dajpack"), later, later);
  await ben.spaces.sync();
  assert.ok((await ben.shared.list()).find((p) => p.from === "Ana").files.some((f) => f.includes("Filters")));

  // Ana's file is half-downloaded for a moment: Ben keeps what he had instead of losing her chats.
  const good = fs.readFileSync(path.join(folder, "Ana.dajpack"));
  fs.writeFileSync(path.join(folder, "Ana.dajpack"), "{\"format\": \"daj-pa");
  const later2 = new Date(Date.now() + 9000); fs.utimesSync(path.join(folder, "Ana.dajpack"), later2, later2);
  await ben.spaces.sync();
  assert.ok((await ben.shared.list()).find((p) => p.from === "Ana"), "still there");
  fs.writeFileSync(path.join(folder, "Ana.dajpack"), good);

  // Two checks at once run one after the other.
  await Promise.all([ben.spaces.sync(), ben.spaces.sync(), ana.spaces.sync()]);

  // A broken or foreign file in the folder is skipped, not fatal.
  fs.writeFileSync(path.join(folder, "Mallory.dajpack"), "not a pack");
  await ben.spaces.sync();
  assert.equal((await ben.spaces.list("EEE-302"))[0].problem, "");

  // Ben stops sharing: his file comes out, and he still sees Ana's.
  const benId = (await ben.spaces.list())[0].id;
  await ben.spaces.setSharing(benId, false);
  assert.ok(!fs.existsSync(path.join(folder, "Ben.dajpack")));
  await ana.spaces.sync();
  assert.deepEqual((await ana.spaces.list())[0].members, [], "Ben's chats leave Ana's DAJ");

  // Ana leaves: her file comes out; Ben's DAJ drops her chats. Nothing else in the folder is touched.
  await ana.spaces.leave((await ana.spaces.list())[0].id);
  assert.ok(!fs.existsSync(path.join(folder, "Ana.dajpack")));
  assert.ok(fs.existsSync(path.join(folder, "Mallory.dajpack")) && fs.existsSync(path.join(folder, "space.json")));
  await ben.spaces.sync();
  assert.equal((await ben.shared.list()).length, 0);
});

test("a folder with someone else's space.json, or that's missing, is explained in plain words", async (t) => {
  const { folder, person } = setup(t);
  fs.writeFileSync(path.join(folder, "space.json"), JSON.stringify({ hello: 1 }));
  const ana = person("ana", [chat("Op amps", "q", "a")]);
  await assert.rejects(ana.spaces.join({ code: "EEE-302", folder, me: "Ana", promise: true }), /isn't DAJ's/);
  fs.rmSync(path.join(folder, "space.json"));
  await ana.spaces.join({ code: "EEE-302", folder, me: "Ana", promise: true });
  await assert.rejects(ana.spaces.join({ code: "EEE-302", folder, me: "Ana", promise: true }), /already in the space/);
  fs.rmSync(folder, { recursive: true });
  await ana.spaces.sync();
  assert.match((await ana.spaces.list())[0].problem, /isn't on this computer/);
});
