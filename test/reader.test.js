// PDF and Word reading checks. Run with: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { extractText } = require("../reader");
const { tinyPdf, tinyDocx, tinyZip, wordLines } = require("./sample");
const o = require("../organizer");

test("slides with speaker notes, spreadsheets, and MATLAB live scripts are read", async () => {
  const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
  const slides = await extractText(tinyZip({
    "ppt/slides/slide2.xml": `<p:sld ${A}><a:p><a:r><a:t>Gage R&amp;R</a:t></a:r></a:p></p:sld>`,
    "ppt/slides/slide10.xml": `<p:sld ${A}><a:p><a:r><a:t>Last</a:t></a:r></a:p></p:sld>`,
    "ppt/slides/slide1.xml": `<p:sld ${A}><a:p><a:r><a:t>Design of</a:t></a:r><a:r><a:t> Experiments</a:t></a:r></a:p><a:p><a:r><a:t>Week 1</a:t></a:r></a:p></p:sld>`,
    "ppt/notesSlides/notesSlide1.xml": `<p:notes ${A}><a:p><a:r><a:t>Say hello</a:t></a:r></a:p><a:p><a:r><a:t>1</a:t></a:r></a:p></p:notes>`,
  }), "deck.pptx");
  assert.equal(slides.text, "Slide 1\nDesign of Experiments\nWeek 1\nNotes: Say hello\n\nSlide 2\nGage R&R\n\nSlide 10\nLast");
  const sheet = await extractText(tinyZip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Runs" sheetId="1"/></sheets></workbook>',
    "xl/sharedStrings.xml": "<sst><si><t>Run</t></si><si><r><t>Res</t></r><r><t>ponse</t></r></si></sst>",
    "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>552.11</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>mean</t></is></c></row></sheetData></worksheet>',
  }), "data.xlsx");
  assert.equal(sheet.text, "Sheet: Runs\nRun\tResponse\n1\t552.11\nmean");
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const live = await extractText(tinyZip({ "matlab/document.xml": `<w:document ${W}><w:body><w:p><w:r><w:t>Plot it</w:t></w:r></w:p><w:p><w:r><w:t><![CDATA[x = a < b & c;]]></w:t></w:r></w:p></w:body></w:document>` }), "code.mlx");
  assert.equal(live.text, "Plot it\nx = a < b & c;");
  await assert.rejects(extractText(Buffer.from("nope"), "a.pptx"), /damaged/);
});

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
  await assert.rejects(extractText(pdf, "a.doc"), /PDF, Word, PowerPoint/);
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
