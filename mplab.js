// Reads MPLAB X projects: the chip, the compiler, the settings, the last build's result, and every source file. Files are only read.
// A project is a folder (usually "Name.X") with nbproject/configurations.xml in it, or a .zip of one.
"use strict";
const fsp = require("fs/promises");
const path = require("path");
const { readZip } = require("./zip");

const SETTINGS = "nbproject/configurations.xml";
const SOURCE = /\.(c|h|s|asm|inc|cpp|hpp|as|x|ld|gld|lkr)$/i;
const READ = /\.(c|h|s|asm|inc|cpp|hpp|as|mc3|lss|map|hex)$|(^|\/)nbproject\/(configurations|project)\.xml$/i;
const MADE = /(^|\/)(build|dist|debug|nbproject|\.generated_files)\//i; // made by MPLAB X, not by you
const MAX_FILE = 2 * 1024 * 1024;
const MAX_FILES = 400;

const TOOLS = { mEdbgTool: "Xplained Mini or Curiosity board (mEDBG)", nEdbgTool: "Curiosity Nano board", EDBGTool: "Xplained Pro board (EDBG)", Simulator: "the MPLAB X simulator", PICkit3PlatformTool: "PICkit 3", pk4hybrid: "PICkit 4", pk5hybrid: "PICkit 5", snap: "MPLAB Snap", ICD4Tool: "ICD 4" };
const COMPILERS = { AVRASM: "AVRASM2, the AVR assembler (Atmel syntax)", "pic-as": "pic-as, the PIC assembler", "AVR-Toolchain": "avr-gcc", AVR: "avr-gcc", MPASMWIN: "MPASM, the older PIC assembler", "ARM-GCC": "arm-gcc" };

/** Older source files are saved in Windows' own alphabet, not UTF-8. */
const plain = (buf) => { let t; try { t = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { t = new TextDecoder("windows-1252").decode(buf); } return t.replace(/\r\n/g, "\n"); };
const decode = (s) => s.replace(/&(lt|gt|quot|apos|amp);/g, (all, n) => ({ lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" })[n]);
const tag = (xml, name) => decode((new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml) || [])[1] || "").trim();

/** What one build setup says: { name, device, tool, compiler, version, pack }. */
function setups(xml) {
  return [...xml.matchAll(/<conf name="([^"]*)"[^>]*>([\s\S]*?)<\/conf>/g)].map(([, name, body]) => {
    const pack = /<pack name="([^"]*)"[^>]*\bversion="([^"]*)"/.exec(body);
    const compiler = tag(body, "languageToolchain");
    return { name: decode(name), device: tag(body, "targetDevice"), tool: tag(body, "platformTool"), compiler, version: tag(body, "languageToolchainVersion"), pack: pack ? `${pack[1]} ${pack[2]}` : "", assembler: /^(AVRASM|pic-as|MPASMWIN)$/i.test(compiler) };
  });
}
const described = (s) => `chip ${s.device || "not set"}, compiler ${COMPILERS[s.compiler] || s.compiler || "not set"}${s.version ? ` ${s.version}` : ""}`;

/** The size and errors of the last build, from the listing or map file it leaves. */
function lastBuild(files) {
  const made = files.filter((f) => /(^|\/)dist\/[^/]+\/production\/[^/]+\.(lss|map|hex)$/i.test(f.path));
  const listing = made.find((f) => /\.lss$/i.test(f.path)) || made.find((f) => /\.map$/i.test(f.path));
  const out = [];
  if (listing) {
    const memory = /memory use summary \[bytes\]:[\s\S]*?(?=\n\s*\n)/i.exec(listing.text);
    if (memory) out.push(memory[0].trim());
    const result = /^.*(?:assembly|build|link\w*) complete.*$/im.exec(listing.text);
    if (result) out.push(result[0].trim());
  }
  const hex = made.find((f) => /\.hex$/i.test(f.path));
  if (hex) out.push(`The finished program (.hex) is ${hexBytes(hex.text).toLocaleString("en-US")} bytes.`);
  return out;
}
/** How many bytes of program an Intel .hex file holds. */
const hexBytes = (text) => [...text.matchAll(/^:([0-9a-f]{2})[0-9a-f]{4}00/gim)].reduce((n, m) => n + parseInt(m[1], 16), 0);

/** MPLAB Code Configurator's settings file, without its thousands of internal lines. */
function readMc3(xml) {
  const head = /<config\b[^>]*>/.exec(xml)?.[0] || "";
  const get = (name) => decode((new RegExp(`\\b${name}="([^"]*)"`).exec(head) || [])[1] || "");
  const packages = [...xml.matchAll(/<package packageName="([^"]*)" version="([^"]*)"/g)].map((m) => `${decode(m[1]).replace(/^@mchp-mcc\//, "")} ${m[2]}`);
  const pins = [...xml.matchAll(/<(?:pin|pinName|customName)[^>]*>([^<]{1,60})</g)].map((m) => decode(m[1]).trim()).filter(Boolean);
  return [`MPLAB Code Configurator (MCC) settings for ${get("projectName") || "a project"}`, get("device") && `Chip: ${get("device")}`, packages.length && `Drivers and modules: ${[...new Set(packages)].join(", ")}`, pins.length && `Pins named: ${[...new Set(pins)].slice(0, 40).join(", ")}`].filter(Boolean).join("\n");
}

/** A whole project as text. files: [{ path, text }] with paths from the project's own folder. */
function projectText(folder, files) {
  const get = (p) => files.find((f) => f.path.toLowerCase() === p)?.text || "";
  const xml = get(SETTINGS);
  const confs = setups(xml);
  const name = tag(get("nbproject/project.xml"), "name") || folder;
  const listed = [...xml.matchAll(/<itemPath>([^<]*)<\/itemPath>/g)].map((m) => decode(m[1])).filter((p) => SOURCE.test(p));
  const sources = files.filter((f) => SOURCE.test(f.path) && !MADE.test(f.path));
  const missing = listed.filter((p) => !p.startsWith("..") && !sources.some((f) => f.path.toLowerCase() === p.toLowerCase()));
  const extra = sources.filter((f) => !listed.some((p) => p.toLowerCase() === f.path.toLowerCase()));
  const out = [`MPLAB X project: ${name}`];
  for (const c of confs.slice(0, 4)) out.push(`${confs.length > 1 ? `Build setup "${c.name}"` : "Set up for"}: ${described(c)}${c.pack ? `, device pack ${c.pack}` : ""}, runs on ${TOOLS[c.tool] || c.tool || "no tool picked"}`);
  const build = lastBuild(files);
  out.push(build.length ? `Last build:\n${build.join("\n")}` : "Last build: none found. It hasn't been built, or the build failed.");
  if (missing.length) out.push(`The project lists these files, but they aren't in the folder, so it won't build: ${missing.join(", ")}`);
  if (extra.length && listed.length) out.push(`In the folder but not added to the project, so they aren't built: ${extra.map((f) => f.path).join(", ")}`);
  const mcc = files.filter((f) => /\.mc3$/i.test(f.path) && !MADE.test(f.path)).slice(0, 2).map((f) => readMc3(f.text));
  out.push(...mcc);
  // Your own code comes first. Code Configurator's generated drivers go last, so they can't push yours out.
  const generated = (f) => Number(/(^|\/)mcc_generated_files\//i.test(f.path));
  const order = (f) => { const i = listed.findIndex((p) => p.toLowerCase() === f.path.toLowerCase()); return i < 0 ? 1e6 : i; };
  sources.sort((a, b) => generated(a) - generated(b) || order(a) - order(b) || a.path.localeCompare(b.path));
  for (const f of sources) out.push(`===== ${f.path} =====\n${f.text.trim() || "(empty)"}`);
  if (!sources.length) out.push("There are no source files in this project yet.");
  return out.join("\n\n");
}

/** A zipped project (how many classes ask for it). Returns its text, or "" when the zip holds no MPLAB X project. */
function readProjectZip(buf) {
  const files = readZip(buf, READ).filter((f) => f.data.length <= MAX_FILE).map((f) => ({ path: f.name.replace(/\\/g, "/"), text: plain(f.data) }));
  const roots = files.filter((f) => f.path.toLowerCase().endsWith(SETTINGS) && !/\/private\//i.test(f.path)).map((f) => f.path.slice(0, -SETTINGS.length));
  return roots.slice(0, 5).map((root) => projectText(root.split("/").filter(Boolean).pop() || "project", files.filter((f) => f.path.startsWith(root)).map((f) => ({ ...f, path: f.path.slice(root.length) })))).join("\n\n\n");
}

const isProject = (dir) => fsp.stat(path.join(dir, SETTINGS)).then((s) => s.isFile(), () => false);

/** Read a project from its folder. */
async function readProjectFolder(dir) {
  const files = [];
  const visit = async (from, depth) => {
    for (const e of await fsp.readdir(from, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(from, e.name);
      const rel = path.relative(dir, full).split(path.sep).join("/");
      if (files.length >= MAX_FILES || e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (depth < 6 && !/^(build|debug|private|\.)/i.test(e.name)) await visit(full, depth + 1); continue; }
      if (!READ.test(rel) || (await fsp.stat(full)).size > MAX_FILE) continue;
      files.push({ path: rel, text: plain(await fsp.readFile(full)) });
    }
  };
  await visit(dir, 0);
  return projectText(path.basename(dir), files);
}

const heads = new Map();
/** One line about the project a source file belongs to, so the AI knows which chip and assembler it is for. "" when it isn't in one. */
async function projectLine(file) {
  if (!SOURCE.test(file)) return "";
  let dir = path.dirname(file);
  for (let up = 0; up < 5 && dir !== path.dirname(dir); up++, dir = path.dirname(dir)) {
    const settings = path.join(dir, SETTINGS);
    const st = await fsp.stat(settings).catch(() => null);
    if (!st) continue;
    const key = `${settings}|${st.mtimeMs}`;
    if (!heads.has(key)) {
      if (heads.size > 500) heads.clear();
      const [first] = setups(await fsp.readFile(settings, "utf8").catch(() => ""));
      heads.set(key, first ? `[From the MPLAB X project ${path.basename(dir)}: ${described(first)}]\n` : "");
    }
    return heads.get(key);
  }
  return "";
}

module.exports = { readProjectZip, readProjectFolder, projectLine, isProject, projectText, readMc3, hexBytes, plain };
