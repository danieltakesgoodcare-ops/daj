// Shared study packs: made from your own chats and notes, opened by someone else, read by their class chats.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const { createCourses } = require("../courses");
const { createShared } = require("../shared");

test("a pack is plain text, opens under a class, and that class's chats read it", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-shared-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const d of ["inbox", "out", "data"]) fs.mkdirSync(path.join(root, d));
  const config = o.normalizeConfig({ inbox: path.join(root, "inbox"), destination: path.join(root, "out"), semester: "Spring", semesterStart: "2027-01-11", semesterEnd: "2027-04-30", classes: [{ code: "STG-242", name: "Statics", days: ["Fri"], start: "10:00", end: "11:15" }, { code: "BIO-181", name: "Biology", days: ["Fri"], start: "12:00", end: "13:00" }] });
  const shared = createShared({ dir: path.join(root, "data", "shared") });
  const courses = createCourses({ getConfig: async () => config, shared });

  assert.throws(() => shared.make({ items: [] }), /empty/);
  const pack = shared.make({ title: "Statics exam 2", from: "Sam", course: { code: "STG-242", name: "Statics" }, items: [
    { kind: "chat", title: "Flashcards: trusses", text: "Q: What is a two-force member?\nA: A member loaded only at two pins, so the force runs along it." },
    { kind: "note", title: "../../evil name", text: "Method of joints: start at a joint with two unknowns." },
    { kind: "chat", title: "blank", text: "   " },
  ] });
  assert.equal(pack.format, "daj-pack");
  assert.equal(pack.items.length, 2, "empty items are dropped");
  await assert.rejects(shared.open("not json", "STG-242"), /isn't a DAJ shared pack/);
  await assert.rejects(shared.open({ format: "other" }, "STG-242"), /isn't a DAJ shared pack/);

  const list = await shared.open(JSON.stringify(pack), "STG-242");
  assert.equal(list.length, 1);
  assert.equal(list[0].from, "Sam");
  for (const f of list[0].files) assert.ok(!f.includes("/") && !f.includes(".."), "file names stay inside the pack's folder");
  assert.equal((await shared.open(JSON.stringify(pack), "STG-242")).length, 1, "opening it again doesn't make a second copy");

  const v = await courses.view("STG-242");
  assert.equal(v.shared.length, 1);
  assert.equal(v.shared[0].files.length, 2);
  assert.equal((await courses.view("BIO-181")).shared.length, 0, "only the class it was opened in");
  const ctx = await courses.context("two-force member truss", "STG-242");
  assert.ok(ctx.files.some((f) => f.place === "shared" && /two-force/.test(f.text)));
  assert.ok(ctx.list.some((l) => l.startsWith("Shared with you:")));

  assert.deepEqual(await shared.remove(list[0].id), []);
  await assert.rejects(shared.remove("../x"), /Unknown/);
});

test("take names out: given names, names on name lines, emails, phones and student numbers", () => {
  const { withoutNames } = require("../shared");
  const [a, b] = withoutNames(["Name: Amy Lopez\nLab partners: Bo Chen and Cy Dunn\namy.lopez@my.example.edu, 480-555-0100, Student ID: 20481234\nAmy found R1 = 470 ohm. Lopez used Kirchhoff's laws and Ohm's law. File name: Lab 3", "Sean's notes, by hand. Seanson stays. R = 12.345 678 9012"], ["Sean"]);
  assert.doesNotMatch(a, /Amy|Lopez|Chen|Dunn|\bBo\b|@|555|20481234/);
  assert.match(a, /R1 = 470 ohm/); assert.match(a, /Kirchhoff's laws and Ohm's law/); assert.match(a, /File name: Lab 3/);
  assert.equal(withoutNames(["Name: Amy Lopez is here. Come here."])[0], "Name: a student is here. Come here.", "ordinary words stay");
  assert.equal(withoutNames(["PREPARED BY: Amy B. Lopez"])[0], "PREPARED BY: a student");
  assert.equal(b, "a student's notes, by hand. Seanson stays. R = 12.345 678 9012");
  const shared = createShared({ dir: "x" }), items = [{ kind: "note", title: "Amy's sheet", text: "Written by Amy Lopez. Gain = 10." }];
  const p = shared.make({ title: "Amy's pack", from: "Dan Example", hideNames: true, items });
  assert.equal(p.from, "an anonymous student"); assert.doesNotMatch(JSON.stringify(p), /Amy|Lopez|Dan\b/); assert.match(p.items[0].text, /Gain = 10/);
  assert.equal(shared.make({ title: "T", from: "Dan Example", items }).from, "Dan Example", "only when asked");
});
