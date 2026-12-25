// A photo added in a general chat: DAJ suggests the class it's from, and files a copy by the day the photo was taken.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const o = require("../organizer");
const { groupByClass, question } = require("../public/keep.js");

/** A tiny JPEG that says when it was taken, like a phone's. */
function photo(taken, mark = "") {
  const tiff = Buffer.alloc(80);
  tiff.write("II*\0", 0, "latin1"); tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8); tiff.writeUInt16LE(0x8769, 10); tiff.writeUInt16LE(4, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(26, 18);
  tiff.writeUInt16LE(1, 26); tiff.writeUInt16LE(0x9003, 28); tiff.writeUInt16LE(2, 30); tiff.writeUInt32LE(20, 32); tiff.writeUInt32LE(50, 36);
  tiff.write(`${taken}\0`, 50, "latin1");
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 88]), Buffer.from("Exif\0\0", "latin1"), tiff, Buffer.from(mark)]);
}
const CLASSES = [
  { code: "EEE-302", name: "Electromagnetics", days: ["Mon", "Wed"], start: "14:00", end: "15:15" },
  { code: "MAT-343", name: "Linear Algebra", days: ["Tue", "Thu"], start: "09:00", end: "10:15" },
];
function folders(t, more = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-keep-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const d of ["in", "out"]) fs.mkdirSync(path.join(root, d));
  return { root, config: o.normalizeConfig({ inbox: path.join(root, "in"), destination: path.join(root, "out"), semester: "Spring Semester - 2027", semesterStart: "2027-01-04", semesterEnd: "2027-04-25", classes: CLASSES, ...more }) };
}
const into = (config, name, bytes, ...rest) => o.fileInto(config, "EEE-302", name, Readable.from([bytes]), ...rest).then((r) => ({ ...r, path: r.path.split(path.sep).join("/") }));

test("a photo goes into the week it was taken in, not the week it was added to a chat", async (t) => {
  const { root, config } = folders(t);
  for (const d of ["Week 2", "Week 5", "Prof Notes"]) fs.mkdirSync(path.join(root, "out/EEE-302 Electromagnetics", d), { recursive: true }); // folders the student made
  const day = "2027-02-03"; // added in week 5
  assert.equal((await into(config, "IMG_2041.jpg", photo("2027:01:13 14:30:00"), day)).path, "EEE-302 Electromagnetics/Week 2/EEE-302-01-13.jpg");
  assert.equal((await into(config, "IMG_20270113_143100.png", "a screenshot", day)).path, "EEE-302 Electromagnetics/Week 2/EEE-302-01-13.png", "the date in its name");
  assert.equal((await into(config, "scan.pdf", "made on a phone", day, { date: "2027-01-13" })).path, "EEE-302 Electromagnetics/Week 2/EEE-302-scan.pdf", "the page that made it knows the day");
  assert.equal((await into(config, "IMG_9.jpg", "no date inside", day)).path, "EEE-302 Electromagnetics/EEE-302-02-03.jpg", "today says little about its week");
  assert.equal((await into(config, "odd.pdf", "x", day, { date: "2027-99-13" })).path, "EEE-302 Electromagnetics/EEE-302-odd.pdf", "a date that isn't one counts for nothing");
  const again = await into(config, "copy of it.jpg", photo("2027:01:13 14:30:00"), "2027-03-01");
  assert.deepEqual([again.already, again.path], [true, "EEE-302 Electromagnetics/Week 2/EEE-302-01-13.jpg"], "sent twice, filed once");
  assert.equal((await into(config, "another.jpg", photo("2027:01:13 14:31:00", "other"), day)).path, "EEE-302 Electromagnetics/Week 2/EEE-302-01-13-2.jpg", "never overwritten");
  const left = [];
  const look = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? look(path.join(d, e.name)) : left.push(e.name); };
  look(path.join(root, "out"));
  assert.ok(!left.some((n) => n.endsWith(".part")), "no unfinished files are left");
});

test("a file that breaks off on its way leaves nothing behind", async (t) => {
  const { root, config } = folders(t);
  const broken = Readable.from((async function* () { yield Buffer.from("half a photo"); throw new Error("the window was closed"); })());
  await assert.rejects(o.fileInto(config, "EEE-302", "IMG_1.jpg", broken, "2027-01-13"), /the window was closed/);
  const all = fs.readdirSync(path.join(root, "out"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
  assert.deepEqual(all, []);
});

test("DAJ suggests a class from the name, the text, or the time a photo was taken, and says which it was", (t) => {
  const { config } = folders(t);
  const guess = (file) => { const r = o.guessCourse(config, file); return [r.course, r.reason]; };
  const during = { date: "2027-01-13", minutes: 14 * 60 + 30 }; // a Wednesday
  assert.deepEqual(guess({ name: "eee302 board.jpg", picture: true }), ["EEE-302", "EEE-302 is in the filename"]);
  assert.deepEqual(guess({ name: "reading.pdf", text: "Welcome to MAT-343" }), ["MAT-343", "MAT-343 is in the text inside the file"]);
  assert.deepEqual(guess({ name: "IMG_2041.jpg", picture: true, taken: during }), ["EEE-302", "Taken during EEE-302 class time"]);
  assert.deepEqual(guess({ name: "IMG_20270114_093000.jpg", picture: true }), ["MAT-343", "Taken during MAT-343 class time"]);
  assert.deepEqual(guess({ name: "Screenshot.png", picture: true, modified: new Date(2027, 0, 13, 14, 30).getTime() }), ["EEE-302", "Saved during EEE-302 class time"]);
  assert.deepEqual(guess({ name: "IMG_1.jpg", picture: true, taken: { date: "2027-01-16", minutes: 600 }, modified: new Date(2027, 0, 13, 14, 30).getTime() }), ["", "No class found"], "the photo's own time counts, not when it was saved");
  assert.equal(guess({ name: "essay.docx", taken: during })[0], "", "a document isn't taken during a class");
  for (const odd of [undefined, {}, { name: 7, text: null, taken: "x", modified: "soon", picture: 1 }, { taken: { date: "2027-01-13" }, picture: true }]) assert.equal(o.guessCourse(config, odd).course, "", JSON.stringify(odd));
});

test("photos of the same class are asked about together, and the question says which files it means", () => {
  const item = (name, picture = true) => ({ name, picture });
  const groups = groupByClass([
    { course: "EEE-302", reason: "Taken during EEE-302 class time", item: item("a.jpg") },
    { reason: "No class found", item: item("b.jpg") },
    { course: "EEE-302", reason: "Taken during EEE-302 class time", item: item("c.jpg") },
    { course: "EEE-302", reason: "EEE-302 is in the filename", item: item("eee302.pdf", false) },
  ]);
  assert.deepEqual(groups.map((g) => [g.course, g.items.length, g.reasons]), [["EEE-302", 3, ["Taken during EEE-302 class time", "EEE-302 is in the filename"]], ["", 1, []]]);
  assert.equal(question(groups[1]), "Save b.jpg in");
  assert.equal(question(groups[0]), "Save a.jpg and 2 more files in");
  assert.equal(question({ items: [item("a.jpg"), item("b.jpg")] }), "Save a.jpg and b.jpg in");
  assert.equal(question({ items: ["a.jpg", "b.jpg", "c.jpg", "d.jpg"].map((n) => item(n)) }), "Save a.jpg and 3 more photos in");
});

test("the page only gets a suggestion, and the AI looks at a photo only when nothing else tells its class", async (t) => {
  const { root, config } = folders(t);
  const asked = [];
  let answer = {};
  const ai = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => { raw += d; }).on("end", () => {
      if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "eyes", size: 1, capabilities: ["vision"] }] }));
      if (req.method !== "POST") return res.writeHead(404).end("{}");
      asked.push(JSON.parse(raw));
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
    });
  });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  process.env.DAJ_DATA = path.join(root, "data");
  fs.mkdirSync(process.env.DAJ_DATA);
  fs.writeFileSync(path.join(process.env.DAJ_DATA, "settings.json"), JSON.stringify({ serverUrl: `http://127.0.0.1:${ai.address().port}` }));
  fs.writeFileSync(path.join(process.env.DAJ_DATA, "organizer.json"), JSON.stringify(config));
  const { startServer, stopHelpers } = require("../server");
  const base = `http://127.0.0.1:${await startServer({ port: 0 })}`;
  t.after(() => { ai.close(); stopHelpers(); setTimeout(() => process.exit(), 100).unref(); });
  const post = (route, body, headers = {}) => fetch(base + route, { method: "POST", headers, body }).then((r) => r.json());
  const guess = (body) => post("/api/course/guess", JSON.stringify(body), { "Content-Type": "application/json" });
  const image = "data:image/jpeg;base64,/9j/4AAQ";
  const files = () => fs.readdirSync(path.join(root, "out"), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);

  const taken = await post("/api/picture/taken", photo("2027:01:13 14:30:00"), { "X-File-Name": "IMG_2041.JPG" });
  assert.deepEqual(taken, { date: "2027-01-13", minutes: 870, source: "photo" });
  assert.deepEqual(await post("/api/picture/taken", Buffer.from("nothing"), { "X-File-Name": "a.png" }), {});

  assert.deepEqual(await guess({ name: "IMG_2041.jpg", picture: true, taken, image }), { course: "EEE-302", reason: "Taken during EEE-302 class time", filed: false });
  assert.equal(asked.length, 0, "the time was enough, so the AI isn't bothered");

  answer = { saw: "a matrix on a whiteboard", class_material: true, course: "MAT-343", looks_like: "whiteboard or blackboard", lecture: "", topic: "" };
  const seen = await guess({ name: "IMG_7.jpg", picture: true, image });
  assert.deepEqual([seen.course, seen.reason], ["MAT-343", "AI saw: a matrix on a whiteboard"]);
  assert.deepEqual([asked.length, asked[0].model, asked[0].messages[1].content[1].image_url.url], [1, "eyes", image]);
  assert.equal((await guess({ name: "IMG_7.jpg", picture: true })).course, "", "without the picture it's only the name and the time");
  assert.equal(asked.length, 1);

  answer = { saw: "personal photo", class_material: false, course: "unknown", looks_like: "other", lecture: "", topic: "" };
  assert.deepEqual(await guess({ name: "IMG_8.jpg", picture: true, image }), { course: "", reason: "AI: doesn't look like class material", filed: false });
  assert.deepEqual(files(), [], "a suggestion never saves anything");

  const kept = await post("/api/course/keep", photo("2027:01:13 14:30:00"), { "X-File-Name": "IMG_2041.jpg", "X-Course": "EEE-302" });
  assert.equal(path.basename(kept.path), "EEE-302-01-13.jpg");
  const size = photo("2027:01:13 14:30:00").length;
  assert.equal((await guess({ name: "EEE-302-01-13.jpg", picture: true, size })).filed, true, "picked from the class folder itself, so there's nothing to ask");
  assert.equal((await guess({ name: "EEE-302-01-13.jpg", picture: true, size: size + 1 })).filed, false);
});
