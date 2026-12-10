// Photo and scan checks. Run with: npm test  (no model needed)
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const { openPicture } = require("../photo");
const { createSample } = require("../sample");

const tempDir = (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-test-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const isJpeg = (b) => b.readUInt16BE(0) === 0xffd8;

test("scan marks photos and scanned PDFs as something the AI can look at", async (t) => {
  const { files } = await o.scan(o.normalizeConfig(await createSample(tempDir(t))));
  const get = (part) => files.find((f) => f.path.includes(part));
  assert.deepEqual([get("101500").canLook, get("101500").byTime], [true, true]);
  assert.equal(get("Scan_0007").canLook, true);
  assert.match(get("Scan_0007").reason, /probably a scan/);
  assert.equal(get("scan0042").canLook, false, "a PDF with text doesn't need looking at");
  assert.equal(get("cells").canLook, false);
});

test("what the AI saw is combined with class time", () => {
  const config = o.normalizeConfig({
    semesterStart: "2027-01-11", semesterEnd: "2027-04-30",
    classes: [{ code: "STG-242", days: ["Mon", "Wed", "Fri"] }, { code: "BIO-181", days: ["Tue", "Thu"] }],
  });
  const look = (answer, context = {}) => o.readLook(config, { date: "2027-01-22", ...context },
    typeof answer === "string" ? answer : JSON.stringify({ saw: "beam diagram.", class_material: true, course: "unknown", looks_like: "whiteboard or blackboard", lecture: "", topic: "", ...answer }));

  assert.deepEqual(look({ course: "STG-242" }), { course: "STG-242", kind: "photo", confidence: "ai", reason: "AI saw: beam diagram", lecture: "6", lectureEstimated: true });
  assert.deepEqual([look({ course: "STG-242", lecture: "08", topic: "5" })].map((r) => [r.lecture, r.topic, r.lectureEstimated]), [["8", "5", undefined]]);
  assert.equal(look({}).course, "", "unknown stays unknown");
  assert.equal(look({}, { timeCourse: "STG-242" }).course, "STG-242", "class time settles it");
  const clash = look({ course: "BIO-181" }, { timeCourse: "STG-242" });
  assert.equal(clash.course, "");
  assert.match(clash.reason, /Looks like BIO-181, but taken during STG-242/);
  assert.equal(look({ class_material: false, course: "STG-242" }, { timeCourse: "STG-242" }).course, "", "personal photos are never matched");
  assert.equal(look({ course: "FAKE-1" }).course, "");
  const kind = (looks_like, file) => look({ course: "BIO-181", looks_like }, { path: file }).kind;
  assert.equal(kind("constructor", "a.jpg"), "photo");
  assert.equal(kind("projected slide or screen", "a.jpg"), "photo");
  assert.equal(kind("projected slide or screen", "a.PDF"), "slides");
  assert.equal(kind("handwritten notes on paper", "a.pdf"), "notes");
  assert.equal(kind("worksheet, homework or quiz", "a.heic"), "assignment");
  assert.equal(kind("textbook or printed page", "a.pdf"), "other");
  assert.equal(look("sorry").course, "");
  assert.equal(look("sorry", { timeCourse: "STG-242" }).course, "STG-242");
});

test("only prepared JPEGs of files inside the chosen folder are sent to the model", async (t) => {
  const root = tempDir(t);
  const config = o.normalizeConfig(await createSample(root));
  const ok = "data:image/jpeg;base64,/9j/4AAQ";
  const request = await o.lookRequest(config, "IMG_20270122_101500.jpg", ok);
  assert.equal(request.messages[1].content[1].image_url.url, ok);
  for (const image of ["https://example.com/a.jpg", "data:text/html;base64,AAAA", "", null]) {
    await assert.rejects(o.lookRequest(config, "IMG_20270122_101500.jpg", image), /couldn't prepare/);
  }
  fs.writeFileSync(path.join(root, "private.jpg"), "x");
  await assert.rejects(o.lookRequest(config, path.join("..", "private.jpg"), ok), /Outside/);
});

test("photos open as they are; other files are refused", async (t) => {
  const dir = tempDir(t);
  const jpg = path.join(__dirname, "..", "sample-photos", "board1.jpg");
  assert.deepEqual(await openPicture(jpg), { bytes: fs.readFileSync(jpg), type: "image/jpeg" });
  const txt = path.join(dir, "a.txt");
  fs.writeFileSync(txt, "x");
  await assert.rejects(openPicture(txt), /can't look at/);
});

test("iPhone HEIC photos are converted, even with an awkward filename", { skip: !["win32", "darwin"].includes(process.platform) }, async (t) => {
  const dir = tempDir(t);
  const heic = path.join(dir, "it's $(1) & 'two'; `x`.heic");
  fs.copyFileSync(path.join(__dirname, "fixtures", "photo.heic"), heic);
  let result;
  try {
    result = await openPicture(heic);
  } catch (err) {
    return t.skip(err.message); // this computer has no HEIC support
  }
  assert.equal(result.type, "image/jpeg");
  assert.ok(isJpeg(result.bytes));
  assert.deepEqual(fs.readdirSync(dir).length, 1);
});

test("a damaged HEIC photo gives a plain error", { skip: !["win32", "darwin"].includes(process.platform) }, async (t) => {
  const file = path.join(tempDir(t), "bad.heic");
  fs.writeFileSync(file, "nope");
  await assert.rejects(openPicture(file), /couldn't open this photo/);
});
