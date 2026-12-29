// Reads text out of documents (PDF, Word, PowerPoint, Excel) and engineering files (Multisim, SolidWorks, MATLAB, Simulink, MPLAB X, LabVIEW,
// Mathcad Prime) on this computer. Files are only ever read.
// The work happens in one worker thread with time and memory limits, so a bad file can't freeze DAJ.
"use strict";
const path = require("path");
const fsp = require("fs/promises");
const { Worker } = require("worker_threads");
const { circuitText, simulateText, simulate, netlistFor, run, graphs } = require("./simulate");
const { projectLine, plain } = require("./mplab");

/** Engineering files. Their text is a full description, so it's best read whole (see search.js). */
const ENGINEERING = new Set([".ms14", ".ms13", ".ms12", ".ms11", ".ms10", ".sldprt", ".sldasm", ".slddrw", ".mat", ".fig", ".stl", ".vi", ".vit", ".slx", ".zip", ".mc3", ".hex"]);
const DOC_EXT = new Set([".pdf", ".docx", ".pptx", ".xlsx", ".mlx", ".mlapp", ".mcdx", ...ENGINEERING]);
const MAX_BYTES = 50 * 1024 * 1024; // up to here a file is read into memory whole
const MAX_FILE = 5 * 1024 * 1024 * 1024; // a big PDF is read piece by piece, straight from the disk
const MAX_OFFICE = 1024 * 1024 * 1024; // big Word, PowerPoint and Excel files: the pictures inside are skipped
const OFFICE = new Set([".docx", ".pptx", ".xlsx"]);
const PRINT = 4 * 1024 * 1024;
/** The start, the end and the size of a big file, which stand for the whole of it. DAJ's page makes the same (app.js, printOf). */
async function bigPrint(file, size) {
  const h = await fsp.open(file, "r");
  try {
    const out = Buffer.alloc(PRINT * 2);
    await h.read(out, 0, PRINT, 0);
    await h.read(out, PRINT, PRINT, size - PRINT);
    return Buffer.concat([Buffer.from(`big|${size}|`), out]);
  } finally { await h.close(); }
}
const TIMEOUT_MS = 20000;
const bad = (message) => Object.assign(new Error(message), { status: 415 });

let worker = null;
let nextId = 1;
let queue = Promise.resolve();
let scans = null; // scans.js: text DAJ already read from scanned PDFs with a model that looks at pictures
/** Use the text kept for scans that were read before. */
const useScans = (s) => { scans = s; };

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
      else finish(resolve, { text: m.text, totalChars: m.totalChars, truncated: m.truncated, circuit: m.circuit });
    };
    w.on("message", onMessage).on("error", onFail).on("exit", onFail);
    w.postMessage(job);
  });
}

/** Returns { text, totalChars, truncated }. Throws a plain-language error when there is no text to read. */
async function extractText(bytes, name, { maxPages = 300, maxChars = 60000, timeoutMs = TIMEOUT_MS } = {}) {
  const ext = path.extname(name).toLowerCase();
  if (NETLIST.has(ext)) {
    const text = await withSimulation(plain(bytes));
    return { text: text.slice(0, maxChars), totalChars: text.length, truncated: text.length > maxChars };
  }
  if (!DOC_EXT.has(ext)) throw bad(`DAJ can't read ${ext || "this kind of"} files yet.`);
  if (bytes.length > MAX_BYTES) throw bad("This file is over the 50 MB reading limit.");
  return run1({ bytes, ext, maxPages, maxChars, timeoutMs }, async () => bytes);
}

/** print(): the bytes a scan is known by. */
async function run1(rest, print) {
  const { ext, maxChars } = rest;
  const job = { id: nextId++, ...rest };
  const turn = queue.then(() => runOne(job)); // one file at a time
  queue = turn.catch(() => {});
  const { circuit, ...result } = await turn;
  if (circuit) { // a Multisim file: simulate it too, so the numbers come with it
    const text = await circuitText(circuit, { timeoutMs: 12000 });
    Object.assign(result, { text: text.slice(0, maxChars), totalChars: text.length, truncated: text.length > maxChars });
  }
  if (!result.text && ext === ".pdf" && scans) { // a scan DAJ already read
    const text = await scans.textFor(await print());
    if (text) return { text: text.slice(0, maxChars), totalChars: text.length, truncated: text.length > maxChars, scan: true, left: await scans.leftFor(await print()) };
  }
  if (!result.text) throw Object.assign(bad(ext === ".pdf" ? "No text found. This PDF is probably a scan, a photo, or handwriting." : "No text found in this file."), { scanned: ext === ".pdf" });
  return result;
}

async function extractFile(file, options) {
  if (path.basename(file).startsWith("~$")) throw bad("This is a small lock file another program makes while the real file is open. Pick the one without ~$ in its name.");
  const { size } = await fsp.stat(file), ext = path.extname(options?.name || file).toLowerCase();
  if (size > MAX_BYTES) {
    const most = ext === ".pdf" ? MAX_FILE : OFFICE.has(ext) ? MAX_OFFICE : MAX_BYTES;
    if (size > most) throw bad(`This file is over the ${most === MAX_FILE ? "5 GB" : most === MAX_OFFICE ? "1 GB" : "50 MB"} reading limit.`);
    return run1({ file, ext, maxPages: options?.maxPages || 300, maxChars: options?.maxChars || 60000, timeoutMs: Math.max(120000, options?.timeoutMs || 0) }, () => bigPrint(file, size));
  }
  return extractText(await fsp.readFile(file), options?.name || file, options);
}

/** Files that are already plain text, including code. */
const TEXT_EXT = new Set([
  ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".log", ".xml", ".yaml", ".yml",
  ".ini", ".cfg", ".toml", ".html", ".htm", ".css", ".js", ".ts", ".tsx", ".jsx", ".py",
  ".m", ".c", ".h", ".cpp", ".hpp", ".ino", ".java", ".cs", ".rs", ".go", ".sh", ".bat",
  ".ps1", ".sql", ".tex", ".bib", ".rtf", ".r", ".jl", ".ipynb", ".asc", ".cir", ".sp", ".v", ".vhd",
  // engineering files that are text inside: LabVIEW projects, KiCad, LTspice netlists, FPGA settings, ANSYS input, AutoCAD DXF
  ".lvproj", ".lvlib", ".lvclass", ".kicad_pro", ".kicad_sch", ".kicad_pcb", ".net", ".sv", ".xdc", ".qsf", ".qpf", ".ucf", ".s", ".asm", ".inp", ".dxf", ".mw", ".nb", ".mdl",
  // MPLAB X: assembler includes, listings, maps and linker scripts
  ".inc", ".lss", ".lst", ".map", ".ld", ".as", ".x",
]);

/** SPICE circuits written as text. DAJ runs them, so the calculated numbers come with the file. */
const NETLIST = new Set([".cir", ".sp", ".net"]);
async function withSimulation(text) {
  if (text.length > 200000) return text;
  const r = await simulateText(text, { timeoutMs: 10000 }).catch(() => ({ ok: false }));
  return r.ok ? `${text.trim()}\n\n${r.text}` : text;
}
/** A Multisim or SPICE file's circuit, run again for its graphs. Returns { text, graphs }. */
async function graphFile(file) {
  const bytes = await fsp.readFile(file);
  if (NETLIST.has(path.extname(file).toLowerCase())) {
    const r = await simulateText(plain(bytes));
    return { text: r.text, graphs: graphs(r.result) };
  }
  if (bytes.length > MAX_BYTES) throw bad("This file is over the 50 MB reading limit.");
  const job = { id: nextId++, bytes, ext: path.extname(file).toLowerCase(), maxPages: 1, maxChars: 1000, timeoutMs: TIMEOUT_MS };
  const turn = queue.then(() => runOne(job));
  queue = turn.catch(() => {});
  const { circuit } = await turn;
  if (!circuit) throw bad("DAJ can only graph circuits.");
  const out = { text: "", graphs: [] };
  for (const { deck } of circuit.sheets.slice(0, 4)) {
    const said = await simulate(deck);
    if (!said) continue;
    out.text += `${out.text ? "\n\n" : ""}${said}`;
    out.graphs.push(...graphs(await run(netlistFor(deck).text), deck.nets, deck.input));
  }
  if (!out.text) throw bad("There's nothing to simulate in this circuit. If it's digital, its logic is in the text.");
  return out;
}

/** The text of a plain-text file. Source code that belongs to an MPLAB X project starts with the chip and compiler it's for. */
async function readPlain(file) {
  const text = plain(await fsp.readFile(file));
  return NETLIST.has(path.extname(file).toLowerCase()) ? withSimulation(text) : (await projectLine(file)) + text;
}

module.exports = { useScans, TEXT_EXT, DOC_EXT, ENGINEERING, NETLIST, readPlain, graphFile, MAX_BYTES, MAX_FILE, extractText, extractFile };
