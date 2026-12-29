// Big files: a PDF over 50 MB is read piece by piece from the disk.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
const reader = require("../reader");
test("a PDF over 50 MB is read, and other kinds that are too big get a clear answer", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-big-")); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = path.join(dir, "big.pdf"), at = [], out = [Buffer.from("%PDF-1.4\n")]; let pos = 9;
  const obj = (n, b) => { at[n] = pos; const x = Buffer.concat([Buffer.from(`${n} 0 obj\n`), Buffer.isBuffer(b) ? b : Buffer.from(b), Buffer.from("\nendobj\n")]); out.push(x); pos += x.length; };
  const junk = Buffer.alloc(55 * 1024 * 1024, 7), text = "BT /F1 14 Tf 72 700 Td (The cutoff frequency is 40 kHz) Tj ET";
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>"); obj(2, "<< /Type /Pages /Count 1 /Kids [5 0 R] >>"); obj(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  obj(4, Buffer.concat([Buffer.from(`<< /Length ${junk.length} >>\nstream\n`), junk, Buffer.from("\nendstream")]));
  obj(5, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 3 0 R >> >> >>"); obj(6, `<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  out.push(Buffer.from(`xref\n0 7\n0000000000 65535 f \n${at.slice(1).map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF`));
  fs.writeFileSync(f, Buffer.concat(out));
  assert.match((await reader.extractFile(f)).text, /cutoff frequency is 40 kHz/);
  const s = path.join(dir, "big.sldprt"); fs.writeFileSync(s, junk); await assert.rejects(reader.extractFile(s), /50 MB/);
});
