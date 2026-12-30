"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { addText } = require("../searchable"), { createScanCopies } = require("../scancopy"), { createScans } = require("../scans"), { makePdf } = require("../phone/public/scan.js"), reader = require("../reader"), organizer = require("../organizer");
const JPEG = Buffer.from("/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AR//Z", "base64");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

test("a scan gets its text inside, page by page, and the pictures stay as they were", async () => {
  const pdf = Buffer.from(makePdf(Array.from({ length: 12 }, () => new Uint8Array(JPEG)))), out = addText(pdf, ["Thevenin (a) 5 Ω", "", ...Array.from({ length: 10 }, (_, i) => `Seite ${i + 3} ω = 2πf`)]);
  assert.ok(out.subarray(0, pdf.length).equals(pdf));
  const { text } = await reader.extractText(out, "scan.pdf");
  assert.match(text, /Thevenin \(a\) 5 ohm/); assert.match(text, /Seite 12 omega = 2pif/);
  assert.equal(addText(pdf, ["", ""]), null); assert.equal(addText(Buffer.from("%PDF-1.7 other"), ["x"]), null, "only DAJ's own scans");
});

test("a copy lands in Downloads with a scanner's name, and both files get the text, unless you changed one", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "daj-copy-")); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const down = path.join(root, "Downloads"), filed = path.join(root, "notes.pdf"); fs.mkdirSync(down);
  const pdf = Buffer.from(makePdf([new Uint8Array(JPEG)])), hash = sha(pdf); fs.writeFileSync(filed, pdf);
  const scans = createScans({ dir: path.join(root, "scans") }), c = createScanCopies({ folder: async () => down, fileOf: async () => filed, scans: () => scans });
  const a = await c.add({ filedAs: "notes.pdf", takenAt: "2026-12-29T10:00" }), b = await c.add({ filedAs: "notes.pdf", takenAt: "2026-12-29T10:05" });
  assert.deepEqual([a, b].map((x) => path.basename(x.copy)), ["DAJ Scan Dec 29, 2026.pdf", "DAJ Scan Dec 29, 2026 (1).pdf"]);
  await scans.save(hash, 1, 1, "Kirchhoff", "m"); fs.appendFileSync(b.copy, "mine");
  assert.deepEqual(await c.finish({ filedAs: "notes.pdf", copy: a.copy, sha256: hash }), { searchable: true });
  for (const f of [filed, a.copy]) assert.match((await reader.extractText(fs.readFileSync(f), "x.pdf")).text, /Kirchhoff/);
  assert.match(await scans.textFor(fs.readFileSync(filed)), /Kirchhoff/, "DAJ doesn't read it again");
  assert.deepEqual(await c.finish({ filedAs: "notes.pdf", copy: b.copy, sha256: hash }), {}, "already done"); assert.ok(fs.readFileSync(b.copy, "latin1").endsWith("mine"));
  assert.deepEqual(await createScanCopies({ folder: async () => "", fileOf: async () => filed, scans: () => scans }).add({ filedAs: "x" }), {}, "switched off");
});
