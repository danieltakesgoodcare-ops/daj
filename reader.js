// Reads text out of PDF, Word, PowerPoint, Excel, MATLAB live scripts and apps, Simulink models and Mathcad Prime files on this computer. Files are only ever read.
// The work happens in one worker thread with time and memory limits, so a bad file can't freeze DAJ.
"use strict";
const path = require("path");
const fsp = require("fs/promises");
const { Worker } = require("worker_threads");

const DOC_EXT = new Set([".pdf", ".docx", ".pptx", ".xlsx", ".mlx", ".slx", ".mlapp", ".mcdx"]);
const MAX_BYTES = 50 * 1024 * 1024;
const TIMEOUT_MS = 20000;
const bad = (message) => Object.assign(new Error(message), { status: 415 });

let worker = null;
let nextId = 1;
let queue = Promise.resolve();

function runOne(job) {
  return new Promise((resolve, reject) => {
    if (!worker) {
      worker = new Worker(path.join(__dirname, "reader-worker.js"), { resourceLimits: { maxOldGenerationSizeMb: 512 } });
      worker.unref();
    }
    const w = worker;
    const finish = (settle, value) => {
      clearTimeout(timer);
      w.off("message", onMessage).off("error", onFail).off("exit", onFail);
      settle(value);
    };
    const drop = (message) => {
      if (worker === w) worker = null;
      finish(reject, bad(message));
      w.on("error", () => {}); // a late failure from a dropped worker is already reported
      w.terminate();
    };
    const timer = setTimeout(() => drop("This file took too long to read."), job.timeoutMs);
    const onFail = () => drop("This file is too large or too complex to read.");
    const onMessage = (m) => {
      if (m.id !== job.id) return;
      if (m.error) finish(reject, bad(m.error));
      else finish(resolve, { text: m.text, totalChars: m.totalChars, truncated: m.truncated });
    };
    w.on("message", onMessage).on("error", onFail).on("exit", onFail);
    w.postMessage(job);
  });
}

/** Returns { text, totalChars, truncated }. Throws a plain-language error when there is no text to read. */
async function extractText(bytes, name, { maxPages = 300, maxChars = 60000, timeoutMs = TIMEOUT_MS } = {}) {
  const ext = path.extname(name).toLowerCase();
  if (!DOC_EXT.has(ext)) throw bad("DAJ can read PDF, Word, PowerPoint, and Excel files here.");
  if (bytes.length > MAX_BYTES) throw bad("This file is over the 50 MB reading limit.");
  const job = { id: nextId++, bytes, ext, maxPages, maxChars, timeoutMs };
  const turn = queue.then(() => runOne(job)); // one file at a time
  queue = turn.catch(() => {});
  const result = await turn;
  if (!result.text) throw Object.assign(bad(ext === ".pdf" ? "No text found. This PDF is probably a scan, a photo, or handwriting." : "No text found in this file."), { scanned: ext === ".pdf" });
  return result;
}

async function extractFile(file, options) {
  if ((await fsp.stat(file)).size > MAX_BYTES) throw bad("This file is over the 50 MB reading limit.");
  return extractText(await fsp.readFile(file), file, options);
}

/** Files that are already plain text, including code. */
const TEXT_EXT = new Set([
  ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".log", ".xml", ".yaml", ".yml",
  ".ini", ".cfg", ".toml", ".html", ".htm", ".css", ".js", ".ts", ".tsx", ".jsx", ".py",
  ".m", ".c", ".h", ".cpp", ".hpp", ".ino", ".java", ".cs", ".rs", ".go", ".sh", ".bat",
  ".ps1", ".sql", ".tex", ".bib", ".rtf", ".r", ".jl", ".ipynb", ".asc", ".cir", ".sp", ".v", ".vhd",
  // engineering files that are text inside: LabVIEW projects, KiCad, LTspice netlists, FPGA settings, ANSYS input, AutoCAD DXF
  ".lvproj", ".lvlib", ".lvclass", ".kicad_pro", ".kicad_sch", ".kicad_pcb", ".net", ".sv", ".xdc", ".qsf", ".qpf", ".ucf", ".s", ".asm", ".inp", ".dxf", ".mw", ".nb", ".mdl",
]);

module.exports = { TEXT_EXT, DOC_EXT, MAX_BYTES, extractText, extractFile };
