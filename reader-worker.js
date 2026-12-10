// Runs in a worker thread: turns one PDF or Word (.docx) file into plain text. Started by reader.js.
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

parentPort.on("message", async ({ id, bytes, ext, maxPages, maxChars }) => {
  try {
    const r = ext === ".pdf" ? await readPdf(bytes, { maxPages, maxChars }) : readDocx(bytes);
    const text = r.text.replace(/\0/g, "").replace(/[^\S\n]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    parentPort.postMessage({ id, text: text.slice(0, maxChars), totalChars: text.length, truncated: r.more || text.length > maxChars });
  } catch (err) {
    parentPort.postMessage({ id, error: err.friendly ? err.message : "DAJ couldn't read this file." });
  }
});
