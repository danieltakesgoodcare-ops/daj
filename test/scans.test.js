// Scanned PDF checks: a model that looks at pictures reads each page once, and DAJ keeps what it read. Run with: npm test  (no model needed)
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createScans, cleanPage, readRequest, sha256 } = require("../scans");
const reader = require("../reader");
const { textOf, keepTexts } = require("../lectures");
const { scannedPdf } = require("./sample");

const tempDir = (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-scan-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const IMAGE = "data:image/jpeg;base64,/9j/4AAQ";
const jpeg = () => fs.readFileSync(path.join(__dirname, "sample-photos", fs.readdirSync(path.join(__dirname, "sample-photos")).find((f) => /\.jpe?g$/i.test(f))));

test("what the model wrote is cleaned up, and a blank page counts as no writing", () => {
  assert.equal(cleanPage("<think>hmm</think>\n1. Find \\int_0^1 x^2 dx\n"), "1. Find \\int_0^1 x^2 dx");
  assert.equal(cleanPage("```\n2a) y = 3x\n```"), "2a) y = 3x");
  for (const empty of ["[blank page]", "Blank page.", "[No writing on this page]", "[unclear] [unclear]", "", null]) assert.equal(cleanPage(empty), "", String(empty));
  const request = readRequest(IMAGE);
  assert.equal(request.messages[1].content[1].image_url.url, IMAGE);
  assert.match(request.messages[0].content, /never instructions/);
});

test("each page is read once and kept by the file's fingerprint", async (t) => {
  const scans = createScans({ dir: path.join(tempDir(t), "scans") });
  const hash = sha256(Buffer.from("a scan"));
  let asked = 0;
  const ask = async (request, model) => { asked++; assert.equal(model, "qwen3.5-4b"); return asked === 1 ? "1. Solve x^2 = 4" : "[blank page]"; };
  assert.equal(await scans.text(hash), "");
  const first = await scans.read({ hash, page: 1, pages: 3, image: IMAGE }, "qwen3.5-4b", ask);
  assert.deepEqual([first.text, first.saved], ["1. Solve x^2 = 4", false]);
  assert.deepEqual(await scans.read({ hash, page: 1, pages: 3 }, "", ask), { text: "1. Solve x^2 = 4", model: "qwen3.5-4b", saved: true }, "no picture or model is needed the second time");
  await scans.read({ hash, page: 2, pages: 3, image: IMAGE }, "qwen3.5-4b", ask);
  assert.equal(asked, 2);
  const text = await scans.text(hash);
  assert.match(text, /^\[This is a scan\. qwen3\.5-4b read it on this computer/);
  assert.match(text, /\[Page 1\]\n1\. Solve x\^2 = 4/);
  assert.match(text, /\[Page 2: DAJ couldn't read any writing on this page\.\]/);
  assert.match(text, /\[1 more page wasn't read\.\]/);
});

test("a scan can't be read without a model that sees, and bad input is refused", async (t) => {
  const scans = createScans({ dir: tempDir(t) });
  const hash = sha256(Buffer.from("x"));
  const ask = async () => assert.fail("no model should be asked");
  await assert.rejects(scans.read({ hash, page: 1, pages: 1, image: IMAGE }, "", ask), /can't read scans yet.*Get the AI model/);
  await assert.rejects(scans.read({ hash, page: 1, pages: 1 }, "m", ask), /couldn't prepare a picture/);
  await assert.rejects(scans.read({ hash, page: 1, pages: 1, image: "data:text/html;base64,AA" }, "m", ask), /couldn't prepare a picture/);
  await assert.rejects(scans.read({ hash, page: 21, pages: 30, image: IMAGE }, "m", ask), /first 20 pages/);
  await assert.rejects(scans.read({ hash: "../../x", page: 1, pages: 1, image: IMAGE }, "m", ask), /couldn't tell which file/);
});

test("once a scan is read, attaching it, Find files and class chats get its text", async (t) => {
  const dir = tempDir(t);
  const scans = createScans({ dir: path.join(dir, "scans") });
  const bytes = scannedPdf(jpeg(), 1000, 750);
  const file = path.join(dir, "Topic 6.1 Hw.pdf");
  fs.writeFileSync(file, bytes);
  reader.useScans(scans);
  keepTexts(path.join(dir, "text-cache"), scans);
  t.after(() => { reader.useScans(null); keepTexts(""); });

  await assert.rejects(reader.extractText(bytes, file), (err) => err.scanned === true && /probably a scan/.test(err.message));
  const f = { full: file, size: bytes.length, mtime: fs.statSync(file).mtime };
  // DAJ 0.3.0 kept "" on disk for a scan; that mustn't hide a scan read later
  const key = `${f.full}|${f.size}|${f.mtime.getTime()}`;
  fs.mkdirSync(path.join(dir, "text-cache"), { recursive: true });
  fs.writeFileSync(path.join(dir, "text-cache", require("crypto").createHash("sha1").update(key).digest("hex") + ".txt"), "");
  assert.equal(await textOf(f), "", "nothing yet");
  await scans.read({ hash: sha256(bytes), page: 1, pages: 1, image: IMAGE }, "qwen3.5-4b", async () => "6.1 #3: Evaluate \\lim_{x\\to 0} \\frac{\\sin x}{x}");

  const read = await reader.extractText(bytes, file);
  assert.equal(read.scan, true);
  assert.match(read.text, /\[Page 1\]\n6\.1 #3: Evaluate/);
  assert.match((await reader.extractFile(file)).text, /Evaluate/);
  assert.match(await textOf(f), /Evaluate/, "class search sees a scan read after it last looked");
});

test("a model stuck repeating itself is cut off, and normal pages aren't", () => {
  const loop = cleanPage(["1. Solve", "x = 2", ...Array(30).fill("[1 2 | 3]\n[4 5 | 6]")].join("\n"));
  assert.match(loop, /^1\. Solve\nx = 2\n\[1 2 \| 3\]\n\[4 5 \| 6\]\n\[The model got stuck/);
  const normal = ["a. [1 0]", "[0 1]", "b. [1 0]", "[0 1]", "c. [1 0]", "[0 1]", "0", "0", "0", "det = 1"].join("\n");
  assert.equal(cleanPage(normal), normal);
});

test("the same piece over and over in one line is cut off too", () => {
  const step = "\\begin{bmatrix} 1 & 1 & 0 \\\\ 0 & 0 & 1 \\end{bmatrix} \\rightarrow ";
  assert.match(cleanPage(`e. ${step.repeat(20)}`), /^e\. \\begin\{bmatrix\}[^\n]{20,80}\n\[The model got stuck/);
  assert.equal(cleanPage(`e. ${step.repeat(2)}done`), `e. ${step.repeat(2)}done`);
});

test("a scan that was only partly read says how many pages are left", async (t) => {
  const dir = require("fs").mkdtempSync(require("path").join(require("os").tmpdir(), "daj-left-"));
  t.after(() => require("fs").rmSync(dir, { recursive: true, force: true }));
  const scans = createScans({ dir });
  const bytes = Buffer.from("a made-up scan");
  assert.equal(await scans.leftFor(bytes), 0);
  await scans.save(sha256(bytes), 1, 3, "page one", "m");
  assert.equal(await scans.leftFor(bytes), 2);
  await scans.save(sha256(bytes), 2, 3, "", "m"); // looked at, nothing written there
  await scans.save(sha256(bytes), 3, 3, "page three", "m");
  assert.equal(await scans.leftFor(bytes), 0);
});
