// Runs in a worker thread: turns one document or engineering file into plain text. Started by reader.js.
"use strict";
const { parentPort } = require("worker_threads");
const path = require("path");
const { pathToFileURL } = require("url");
const { readZip } = require("./zip");

const VENDOR = path.join(__dirname, "vendor", "pdfjs");
const friendly = (message) => Object.assign(new Error(message), { friendly: true });

// ---------- PDF ----------

let pdfjs;
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  // pdf.js expects these browser drawing classes to exist. DAJ only reads text and never draws.
  for (const name of ["DOMMatrix", "Path2D", "ImageData"]) globalThis[name] ??= class {};
  const warn = console.warn;
  console.warn = () => {}; // it warns that an optional drawing package is missing
  try {
    pdfjs = await import(pathToFileURL(path.join(VENDOR, "pdf.min.mjs")).href);
  } finally {
    console.warn = warn;
  }
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(VENDOR, "pdf.worker.min.mjs")).href;
  return pdfjs;
}

/** A big PDF, read from the disk only where pdf.js asks for it, so 5 GB doesn't have to fit in memory. */
function fromDisk(lib, file) {
  const fs = require("fs"), fd = fs.openSync(file, "r"), { size } = fs.fstatSync(fd);
  const piece = (from, to) => { const b = Buffer.alloc(Math.min(to, size) - from); fs.readSync(fd, b, 0, b.length, from); return new Uint8Array(b.buffer, b.byteOffset, b.length).slice(); };
  const range = new lib.PDFDataRangeTransport(size, piece(0, 65536));
  range.requestDataRange = (from, to) => setImmediate(() => { try { range.onDataRange(from, piece(from, to)); } catch {} });
  return { source: { range, rangeChunkSize: 1024 * 1024, disableAutoFetch: true, disableStream: true }, close: () => fs.closeSync(fd) };
}

async function readPdf(bytes, { file, maxPages, maxChars }) {
  const lib = await loadPdfjs();
  const disk = file ? fromDisk(lib, file) : null;
  const task = lib.getDocument({
    ...(disk ? disk.source : { data: new Uint8Array(bytes) }), verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
    cMapUrl: VENDOR.replaceAll("\\", "/") + "/cmaps/", cMapPacked: true,
  });
  try {
    const doc = await task.promise;
    let text = "";
    let page = 0;
    while (page < Math.min(doc.numPages, maxPages) && text.length <= maxChars) {
      const p = await doc.getPage(++page);
      const { items } = await p.getTextContent();
      text += items.map((i) => (i.str || "") + (i.hasEOL ? "\n" : "")).join("") + "\n\n";
      p.cleanup();
    }
    return { text, more: page < doc.numPages };
  } catch (err) {
    if (err.name === "PasswordException") throw friendly("This PDF needs a password, so DAJ can't read it.");
    throw friendly("This PDF is damaged or isn't a real PDF.");
  } finally {
    await task.destroy();
    disk?.close();
  }
}

// ---------- Word ----------

const unzip = (buf, wanted) => readZip(buf, wanted).map((f) => ({ name: f.name, xml: f.data.toString("utf8") }));

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
  if (name) return ENTITIES[name] ?? all;
  const code = hex ? parseInt(hex, 16) : Number(dec);
  return code <= 0x10ffff ? String.fromCodePoint(code) : "";
});

/** Keep visible text only. Table cells become tabs, and rows and paragraphs become lines. */
function wordText(xml) {
  const body = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "").replace(/<\/w:p>\s*<\/w:tc>/g, "</w:tc>");
  let out = "";
  for (const m of body.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(?:\s[^>]*)?\/>|<w:(noBreakHyphen)\/>|<\/w:(p|tc|tr)>/g)) {
    if (m[1] !== undefined) out += decode(m[1]);
    else if (m[2]) out += m[2] === "tab" ? "\t" : "\n";
    else if (m[3]) out += "-";
    else out += m[4] === "tc" ? "\t" : "\n";
  }
  return out;
}

function readDocx(bytes) {
  let parts;
  try {
    parts = unzip(Buffer.from(bytes), /^word\/(document|header\d*)\.xml$/);
  } catch {
    parts = [];
  }
  if (!parts.some((p) => p.name === "word/document.xml")) throw friendly("This Word file is damaged, password-protected, or isn't a real .docx file.");
  parts.sort((a, b) => b.name.localeCompare(a.name)); // headers first: they often hold the class code
  return { text: parts.map((p) => wordText(p.xml)).join("\n"), more: false };
}

// ---------- PowerPoint, Excel, MATLAB live scripts ----------

const zipParts = (bytes, wanted, what) => {
  let parts = [];
  try { parts = unzip(Buffer.from(bytes), wanted); } catch { /* not a zip */ }
  if (!parts.length) throw friendly(`This ${what} file is damaged, password-protected, or has no text.`);
  return parts.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
};

function readPptx(bytes) {
  const parts = zipParts(bytes, /^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml$/, "PowerPoint");
  const slides = parts.filter((p) => p.name.includes("/slides/"));
  const textOf = (xml) => [...xml.replace(/<\/a:p>/g, "\n").matchAll(/<a:t>([^<]*)<\/a:t>|\n/g)].map((m) => (m[1] !== undefined ? decode(m[1]) : "\n")).join("");
  const text = slides.map((s) => {
    const n = s.name.match(/(\d+)\.xml$/)[1];
    const notes = parts.find((p) => p.name.endsWith(`/notesSlide${n}.xml`));
    const said = notes ? textOf(notes.xml).replace(/^\s*\d+\s*$/gm, "").trim() : "";
    return `Slide ${n}\n${textOf(s.xml).trim()}${said ? `\nNotes: ${said}` : ""}`;
  }).join("\n\n");
  return { text, more: false };
}

function readXlsx(bytes) {
  const parts = zipParts(bytes, /^xl\/(sharedStrings|workbook|worksheets\/sheet\d+)\.xml$/, "Excel");
  const shared = [...(parts.find((p) => p.name === "xl/sharedStrings.xml")?.xml || "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => decode(t[1])).join(""));
  const names = [...(parts.find((p) => p.name === "xl/workbook.xml")?.xml || "").matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => decode(m[1]));
  let rows = 0;
  const text = parts.filter((p) => p.name.startsWith("xl/worksheets/")).map((sheet, i) => {
    const lines = [];
    for (const row of sheet.xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      if (++rows > 5000) break;
      const cells = [...row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)].map((c) => {
        const type = (c[1].match(/\bt="(\w+)"/) || [])[1];
        const inline = (c[2] || "").match(/<t(?:\s[^>]*)?>([^<]*)<\/t>/);
        const value = ((c[2] || "").match(/<v>([^<]*)<\/v>/) || [])[1];
        return type === "s" ? shared[Number(value)] ?? "" : inline ? decode(inline[1]) : value !== undefined ? decode(value) : "";
      });
      if (cells.some((c) => c.trim())) lines.push(cells.join("\t"));
    }
    return `Sheet: ${names[i] || i + 1}\n${lines.join("\n")}`;
  }).join("\n\n");
  return { text, more: rows > 5000 };
}

function readMlx(bytes) {
  const parts = zipParts(bytes, /^matlab\/document\.xml$/, "MATLAB live script");
  const xml = parts[0].xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (all, t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;")); // code is kept as CDATA
  return { text: wordText(xml), more: false };
}

// Simulink models, MATLAB apps and Mathcad Prime worksheets are zips of XML too. DAJ keeps the names and text in them.
const xmlWords = (xml) => decode(xml.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, " $1 ").replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
function readSlx(bytes) {
  const parts = zipParts(bytes, /^simulink\/(blockdiagram|systems\/system_[^/]+)\.xml$/, "Simulink model");
  const lines = [];
  for (const p of parts) {
    for (const b of p.xml.matchAll(/<Block\b[^>]*\bBlockType="([^"]*)"[^>]*\bName="([^"]*)"/g)) lines.push(`Block: ${decode(b[2])} (${decode(b[1])})`);
    for (const t of p.xml.matchAll(/<P Name="(?:Text|Description|Gain|Numerator|Denominator|Value|Expression)"[^>]*>([^<]*)<\/P>/g)) lines.push(decode(t[1]));
  }
  return { text: lines.join("\n"), more: false };
}
function readMlapp(bytes) {
  const parts = zipParts(bytes, /^matlab\/document\.xml$/, "MATLAB app");
  return { text: xmlWords(parts[0].xml), more: false };
}
function readMcdx(bytes) {
  const parts = zipParts(bytes, /^mathcad\/(worksheet|regions\/[^/]+)\.xml$/, "Mathcad worksheet");
  return { text: parts.map((p) => xmlWords(p.xml)).join("\n"), more: false };
}

// Engineering files that other AI tools can't open. Each reader is loaded the first time it's needed.
const engineering = (name, ext) => (bytes) => ({ text: require("./engineering")[name](Buffer.from(bytes), ext).text, more: false });
const solidworks = (ext) => engineering("readSolidworks", ext);
function readMultisim(bytes) {
  const { head, sheets } = require("./circuit").report(require("./multisim").readCircuit(Buffer.from(bytes)));
  return { text: head, circuit: { head, sheets }, more: false }; // reader.js adds the simulation
}
const readMplabZip = (bytes) => {
  let text = "";
  try { text = require("./mplab").readProjectZip(Buffer.from(bytes)); } catch { throw friendly("This zip is damaged, password-protected, or too big to read."); }
  if (!text) throw friendly("DAJ reads a .zip when it holds an MPLAB X project, and this one doesn't. Unzip it, then attach the files inside.");
  return { text, more: false };
};
const readMc3 = (bytes) => ({ text: require("./mplab").readMc3(Buffer.from(bytes).toString("utf8")), more: false });
const readHex = (bytes) => {
  const size = require("./mplab").hexBytes(Buffer.from(bytes).toString("latin1"));
  if (!size) throw friendly("This isn't a program file DAJ knows.");
  return { text: `A finished program for a microcontroller: ${size.toLocaleString("en-US")} bytes. It holds machine code only, not the source, so attach the .asm or .c file it was built from.`, more: false };
};

const READERS = {
  ".docx": readDocx, ".pptx": readPptx, ".xlsx": readXlsx, ".mlx": readMlx, ".slx": readSlx, ".mlapp": readMlapp, ".mcdx": readMcdx,
  ".ms14": readMultisim, ".ms13": readMultisim, ".ms12": readMultisim, ".ms11": readMultisim, ".ms10": readMultisim,
  ".sldprt": solidworks(".sldprt"), ".sldasm": solidworks(".sldasm"), ".slddrw": solidworks(".slddrw"),
  ".mat": engineering("readMat"), ".fig": engineering("readFig"), ".stl": engineering("readStl"), ".vi": engineering("readVi"), ".vit": engineering("readVi"),
  ".zip": readMplabZip, ".mc3": readMc3, ".hex": readHex,
};

parentPort.on("message", async ({ id, bytes, file, ext, maxPages, maxChars }) => {
  try {
    const r = ext === ".pdf" ? await readPdf(bytes, { file, maxPages, maxChars }) : READERS[ext](file ? require("fs").readFileSync(file) : bytes);
    const text = r.text.replace(/\0/g, "").replace(/[^\S\n]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    parentPort.postMessage({ id, circuit: r.circuit, text: text.slice(0, maxChars), totalChars: text.length, truncated: r.more || text.length > maxChars });
  } catch (err) {
    parentPort.postMessage({ id, error: err.friendly ? err.message : "DAJ couldn't read this file." });
  }
});
