// Creates a small set of made-up class files so the organizer can be tried without touching real ones.
"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const zlib = require("zlib");

/** Put PDF objects together. Object 1 must be the catalog. */
function buildPdf(objects) {
  let out = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  const size = objects.length + 1;
  out += `xref\n0 ${size}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** A one-page PDF that holds only a picture, like a scanner makes. */
function scannedPdf(jpeg, width, height) {
  const draw = "q 720 0 0 540 0 0 cm /Im1 Do Q";
  return buildPdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 720 540] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>",
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n${jpeg.toString("latin1")}\nendstream`,
  ]);
}

/** A minimal one-page PDF with one line of text per array entry. */
function tinyPdf(lines) {
  const draw = lines.map((l) => `(${l.replace(/[\\()]/g, "\\$&")}) Tj T*`).join("\n");
  const stream = `BT /F1 12 Tf 16 TL 72 720 Td\n${draw}\nET`;
  return buildPdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ]);
}

/** A minimal Word file. `body` is WordprocessingML; plain lines can use wordLines(). */
function tinyDocx(body) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const entries = {
    "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/document.xml": `<?xml version="1.0"?><w:document ${W}><w:body>${body}</w:body></w:document>`,
  };
  return tinyZip(entries);
}

/** A zip file holding these { name: text } entries. */
function tinyZip(entries) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const raw = Buffer.from(text, "utf8");
    const data = zlib.deflateRawSync(raw);
    const info = Buffer.alloc(26); // fields shared by the local and central headers
    info.writeUInt16LE(20, 0); info.writeUInt16LE(8, 4); info.writeUInt16LE(0x21, 8);
    info.writeUInt32LE(zlib.crc32(raw), 10); info.writeUInt32LE(data.length, 14); info.writeUInt32LE(raw.length, 18); info.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), info, Buffer.from(name), data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from("PK\x01\x02\x14\x00", "latin1"), info, tail.subarray(0, 14), Buffer.from(name)]));
    locals.push(local);
    offset += local.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1"); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const wordLines = (lines) => lines.map((l) => `<w:p><w:r><w:t>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</w:t></w:r></w:p>`).join("");

const at = (iso) => new Date(iso); // local time
const picture = (name) => fs.readFileSync(path.join(__dirname, "sample-photos", name)); // drawn for DAJ, not real photos
const FILES = [
  ["IMG_20270122_101500.jpg", picture("board1.jpg"), "2027-01-22T10:15:00"],
  ["IMG_20270122_102000.jpg", picture("board2.jpg"), "2027-01-22T10:20:00"],
  ["IMG_20270122_102000 (1).jpg", picture("board2.jpg"), "2027-01-22T10:20:00"],
  ["IMG_20270123_190000.jpg", picture("beach.jpg"), "2027-01-23T19:00:00"],
  ["STG-242 homework topic 2.txt", "Sample homework for statics.", "2027-01-25T20:00:00"],
  ["stg242 lecture 3 notes.md", "Sample notes about moments and couples.", "2027-01-15T11:30:00"],
  ["BIO-181 Syllabus.txt", "Sample syllabus.", "2027-01-11T09:00:00"],
  ["cells.txt", "Mitochondria make ATP. Compare prokaryotic and eukaryotic cells, then label the organelles.", "2027-01-26T15:00:00"],
  ["scan0042.pdf", tinyPdf(["STG-242 Statics", "Practice problems: equilibrium of rigid bodies"]), "2027-01-20T16:00:00"],
  ["Scan_0007.pdf", scannedPdf(picture("notes.jpg"), 1000, 750), "2027-01-26T16:00:00"],
  ["Document1.docx", tinyDocx(wordLines(["BIO-181 General Biology", "Sample reading questions about cell membranes"])), "2027-01-21T16:00:00"],
  ["grocery list.txt", "eggs, rice, coffee", "2027-01-26T18:00:00"],
  [path.join("From a friend", "BIO-181", "chapter 4 slides.txt"), "Sample slides text.", "2027-01-27T12:00:00"],
];

const CLASSES = [
  { code: "STG-242", name: "Statics", days: ["Mon", "Wed", "Fri"], start: "10:00", end: "11:15" },
  { code: "BIO-181", name: "General Biology", days: ["Tue", "Thu"], start: "13:00", end: "14:15" },
];

/** Write the sample inbox below `root` (files that already exist are left alone) and return a matching setup. */
async function createSample(root) {
  const inbox = path.join(root, "Sample inbox");
  for (const [rel, text, when] of FILES) {
    const file = path.join(inbox, rel);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    try {
      await fsp.writeFile(file, text, { flag: "wx" });
      await fsp.utimes(file, at(when), at(when));
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
  return {
    inbox, destination: path.join(root, "Sample DAJ"), reference: "",
    semester: "Spring Semester - 2027", semesterStart: "2027-01-11", semesterEnd: "2027-04-30", classes: CLASSES,
  };
}

module.exports = { createSample, scannedPdf, tinyPdf, tinyDocx, tinyZip, wordLines };
