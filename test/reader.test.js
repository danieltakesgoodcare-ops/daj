// PDF and Word reading checks. Run with: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { extractText } = require("../reader");
const { tinyPdf, tinyDocx, wordLines } = require("../sample");
const o = require("../organizer");

test("PDF text is read line by line", async () => {
  const r = await extractText(tinyPdf(["STG-242 Statics (Spring)", "MWF 10:00-11:15 AM"]), "Syllabus.PDF");
  assert.equal(r.text, "STG-242 Statics (Spring)\nMWF 10:00-11:15 AM");
  assert.equal(r.truncated, false);
});

test("Word text keeps tables on one line and skips deleted and hidden-fallback text", async () => {
  const cell = (t) => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const body = `${wordLines(["Fish & chips <3"])}<w:tbl><w:tr>${cell("STG-242")}${cell("Statics")}${cell("MWF 10:00-11:15 AM")}</w:tr></w:tbl>` +
    `<w:p><w:r><w:t xml:space="preserve">kept </w:t></w:r><w:del><w:r><w:delText>deleted</w:delText></w:r></w:del><mc:Fallback><w:r><w:t>twice</w:t></w:r></mc:Fallback><w:r><w:t>&#233;</w:t></w:r></w:p>`;
  const { text } = await extractText(tinyDocx(body), "a.docx");
  assert.equal(text, "Fish & chips <3\nSTG-242\tStatics\tMWF 10:00-11:15 AM\nkept é");
  assert.deepEqual(o.parseSchedule(text)[0], { code: "STG-242", name: "Statics", days: ["Mon", "Wed", "Fri"], start: "10:00", end: "11:15" });
});

test("long files are cut and marked", async () => {
  const r = await extractText(tinyDocx(wordLines(["x".repeat(500)])), "a.docx", { maxChars: 100 });
  assert.deepEqual([r.text.length, r.totalChars, r.truncated], [100, 500, true]);
});

test("bad, empty and unsupported files give plain errors, and the next file still works", async () => {
  const pdf = tinyPdf(["fine"]);
  await assert.rejects(extractText(Buffer.from("nope"), "a.pdf"), /damaged/);
  await assert.rejects(extractText(Buffer.alloc(0), "a.pdf"), /damaged/);
  await assert.rejects(extractText(Buffer.from("nope"), "a.docx"), /damaged/);
  await assert.rejects(extractText(tinyPdf([]), "a.pdf"), /probably a scan/);
  await assert.rejects(extractText(pdf, "a.doc"), /PDF and Word/);
  await assert.rejects(extractText(tinyDocx("<w:p></w:p>".repeat(3e6)), "slow.docx", { timeoutMs: 5 }), /too long/);
  assert.equal((await extractText(pdf, "a.pdf")).text, "fine");
});

test("a Word file that unpacks to a huge size is refused", async () => {
  await assert.rejects(extractText(tinyDocx(`<w:p>${" ".repeat(61 * 1024 * 1024)}</w:p>`), "bomb.docx"), /damaged/);
});

test("a syllabus adds its own class, not the others it mentions; a schedule adds them all", () => {
  const syllabus = "STG-242 Statics\nPrerequisites: MAT-262 and PHY-121\nSTG-242 covers forces. It leads to STG-330.\nMWF 10:00-11:15 AM";
  assert.deepEqual(o.classesFromDocument(syllabus).map((c) => c.code), ["STG-242"]);
  const meets = { code: "STG-242", name: "Statics", days: ["Mon", "Wed"], start: "10:00", end: "11:15" };
  for (const text of [
    "STG-242: Statics\nOffice hours: Tuesday 2:00 PM - 3:00 PM\nMeets Monday, Wednesday 10:00 AM – 11:15 AM\nHomework is due Sunday",
    "STG-242: Statics\nOffice hours\nTuesday 2:00 PM - 3:00 PM\nMonday/Wednesday\n10:00-11:15 AM",
    "STG-242: Statics\n" + "About this class. ".repeat(60) + "\nClass time: Mon & Wed 10:00-11:15 AM",
  ]) assert.deepEqual(o.classesFromDocument(text), [meets]);
  const schedule = "STG-242 Statics MWF 10:00-11:15 AM\nBIO-181 Biology TTh 1:00-2:15 PM";
  assert.deepEqual(o.classesFromDocument(schedule).map((c) => c.code), ["STG-242", "BIO-181"]);
  assert.deepEqual(o.classesFromDocument("STG-242 Statics\nBIO-181 Biology").map((c) => c.code), ["STG-242", "BIO-181"]);
});

test("an unreadable PDF stays in the scan with a reason", async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-test-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "in"));
  fs.writeFileSync(path.join(root, "in", "broken.pdf"), "nope");
  const { files } = await o.scan(o.normalizeConfig({ inbox: path.join(root, "in"), destination: path.join(root, "out"), classes: [{ code: "STG-242" }] }));
  assert.equal(files.length, 1);
  assert.match(files[0].reason, /No class found\. This PDF is damaged/);
});
