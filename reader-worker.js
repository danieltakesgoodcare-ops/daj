// Runs in a worker thread: turns one PDF, Word, PowerPoint, Excel, or MATLAB live script into plain text. Started by reader.js.
"use strict";
const { parentPort } = require("worker_threads");
const path = require("path");
const zlib = require("zlib");
const { pathToFileURL } = require("url");

const VENDOR = path.join(__dirname, "vendor", "pdfjs");
const MAX_XML = 60 * 1024 * 1024;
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

async function readPdf(bytes, { maxPages, maxChars }) {
  const lib = await loadPdfjs();
  const task = lib.getDocument({
    data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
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
  }
}

// ---------- Word ----------

/** Read chosen entries from a zip file, using its central directory. */
function unzip(buf, wanted) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  const found = [];
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && buf.readUInt32LE(p) === 0x02014b50; n--) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLength);
    if (wanted.test(name)) {
      const local = buf.readUInt32LE(p + 42);
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      found.push({ name, xml: (method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: MAX_XML })).toString("utf8") });
    }
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return found;
}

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

const READERS = { ".docx": readDocx, ".pptx": readPptx, ".xlsx": readXlsx, ".mlx": readMlx, ".slx": readSlx, ".mlapp": readMlapp, ".mcdx": readMcdx };

parentPort.on("message", async ({ id, bytes, ext, maxPages, maxChars }) => {
  try {
    const r = ext === ".pdf" ? await readPdf(bytes, { maxPages, maxChars }) : READERS[ext](bytes);
    const text = r.text.replace(/\0/g, "").replace(/[^\S\n]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    parentPort.postMessage({ id, text: text.slice(0, maxChars), totalChars: text.length, truncated: r.more || text.length > maxChars });
  } catch (err) {
    parentPort.postMessage({ id, error: err.friendly ? err.message : "DAJ couldn't read this file." });
  }
});
