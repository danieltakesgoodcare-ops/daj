// Reads engineering files that other AI tools can't: SolidWorks parts, assemblies and drawings, MATLAB data files,
// 3D prints and LabVIEW labels. Multisim is in circuit.js. Files are only ever read, never changed.
// Each reader takes the file's bytes and returns plain text an AI can use. Runs in reader-worker.js.
"use strict";
const zlib = require("zlib");

const MAX_PART = 60 * 1024 * 1024;
const problem = (message) => Object.assign(new Error(message), { friendly: true });
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s) => String(s || "").replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => (name ? ENTITIES[name] ?? all : String.fromCodePoint(Math.min(0x10ffff, hex ? parseInt(hex, 16) : Number(dec)))));
const num = (x, digits = 4) => (Number.isFinite(x) ? String(Number(x.toPrecision(digits))) : "?");

// ---------- SolidWorks ----------

const asText = (d) => (!d ? "" : d[0] === 0xff && d[1] === 0xfe ? d.toString("utf16le", 2) : d[1] === 0 ? d.toString("utf16le") : d.toString("utf8"));

/** SolidWorks 2015 and newer: the file is a run of small compressed pieces, each with a nibble-swapped name. */
function newPieces(buf) {
  const mark = Buffer.from([0x14, 0, 6, 0, 8, 0]);
  const out = new Map();
  for (let p = buf.indexOf(mark); p >= 0 && p + 26 < buf.length; p = buf.indexOf(mark, p + 6)) {
    const packed = buf.readUInt32LE(p + 14);
    const nameLength = buf.readUInt32LE(p + 22);
    const start = p + 26 + nameLength;
    if (!packed || !nameLength || nameLength > 300 || start + packed > buf.length) continue;
    const name = Buffer.from(buf.subarray(p + 26, start).map((x) => ((x << 4) | (x >> 4)) & 255)).toString("latin1");
    if (!WANTED.test(name)) continue;
    try { out.set(name, zlib.inflateRawSync(buf.subarray(start, start + packed), { maxOutputLength: MAX_PART })); } catch { /* an index entry, not the piece itself */ }
  }
  return out;
}
const WANTED = /^(PreviewPNG|SheetPreviews\/SheetNames|swXmlContents\/(KeyWords|COMPINSTANCETREE|MATERIALTREE|CustomProperties)|docProps\/(ISolidWorksInformation|custom|Config-\d+-Properties)\.xml)$/;

/** SolidWorks 2014 and older: a Microsoft "compound file", like an old .doc. */
function oldPieces(buf) {
  const size = 1 << buf.readUInt16LE(30);
  const small = 1 << buf.readUInt16LE(32);
  const limit = buf.readUInt32LE(56);
  const at = (n) => (n + 1) * size;
  const fatSectors = [];
  for (let i = 0; i < 109; i++) fatSectors.push(buf.readUInt32LE(76 + i * 4));
  for (let s = buf.readUInt32LE(68), n = 0; s < 0xfffffffa && n < 500; n++) {
    for (let i = 0; i < size / 4 - 1; i++) fatSectors.push(buf.readUInt32LE(at(s) + i * 4));
    s = buf.readUInt32LE(at(s) + size - 4);
  }
  const fat = [];
  for (const s of fatSectors) if (s < 0xfffffffa && at(s) + size <= buf.length) for (let i = 0; i < size; i += 4) fat.push(buf.readUInt32LE(at(s) + i));
  const chain = (first, table, read) => {
    const bits = [];
    for (let s = first, n = 0; s < 0xfffffffa && n < 300000; n++) { bits.push(read(s)); s = table[s] ?? 0xfffffffe; }
    return Buffer.concat(bits);
  };
  const big = (first) => chain(first, fat, (s) => buf.subarray(at(s), at(s) + size));
  const dir = big(buf.readUInt32LE(48));
  const miniFat = [];
  const mf = big(buf.readUInt32LE(60));
  for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mf.readUInt32LE(i));
  const root = big(dir.readUInt32LE(116));
  const out = new Map();
  for (let i = 0; i + 128 <= dir.length; i += 128) {
    if (dir[i + 66] !== 2) continue; // streams only
    const name = dir.toString("utf16le", i, i + Math.max(0, dir.readUInt16LE(i + 64) - 2));
    const first = dir.readUInt32LE(i + 116);
    const bytes = dir.readUInt32LE(i + 120);
    const key = { KeyWords__ZLB: "swXmlContents/KeyWords", KeyWords: "swXmlContents/KeyWords", COMPINSTANCETREE__ZLB: "swXmlContents/COMPINSTANCETREE", COMPINSTANCETREE: "swXmlContents/COMPINSTANCETREE", PreviewPNG: "PreviewPNG", ISolidWorksInformation: "docProps/ISolidWorksInformation.xml" }[name];
    if (!key || !bytes || bytes > MAX_PART) continue;
    let data = (bytes < limit ? chain(first, miniFat, (s) => root.subarray(s * small, (s + 1) * small)) : big(first)).subarray(0, bytes);
    if (name.endsWith("__ZLB")) {
      const z = [0, 4, 8].find((o) => data[o] === 0x78);
      try { data = zlib.inflateSync(data.subarray(z ?? 0)); } catch { continue; }
    }
    out.set(key, data);
  }
  return out;
}
function solidworksPieces(buf) {
  if (buf.length < 64) throw problem("This SolidWorks file is empty. If its name starts with ~$, it's only a marker that the real file is open.");
  const pieces = buf.readUInt32BE(0) === 0xd0cf11e0 ? oldPieces(buf) : newPieces(buf);
  if (!pieces.size) throw problem("DAJ couldn't find SolidWorks data in this file. It may be damaged, or only partly downloaded from the cloud.");
  return pieces;
}

const LENGTH = { 0: ["mm", 1000], 1: ["cm", 100], 2: ["m", 1], 3: ["in", 39.3700787], 4: ["ft", 3.2808399], 5: ["in", 39.3700787] };
// Things every SolidWorks file has that say nothing about this one.
const ROUTINE = /^(Annotations|Surface Bodies|Solid Bodies|SOLIDWORKS Materials|Ambient|Directional|Equations|Notes|Exploded Views|Markups|Sensors|Favorites|History|Selection Sets|Lights and Cameras|Design Binder|Comments|Live Section Planes|Origin|Mates|Attribute|Attribute-Definition|Folder ?|Detail Folder|.* Anchor|Border|Tables|Documents|Block|.*Folder)$/i;
const cleanDimension = (s) => unescapeXml(s).replace(/<MOD-DIAM>/g, "⌀").replace(/<MOD-DEG>/g, "°").replace(/<MOD-PM>/g, "±").replace(/<HOLE-DEPTH>/g, "depth ").replace(/<[^>]*>/g, "").trim();

function keywords(xml) {
  const items = [];
  let open = null;
  for (const m of xml.matchAll(/<(\/?)(\w+)((?:\s+\w+="[^"]*")*)\s*(\/?)>([^<]*)/g)) {
    const [, close, tag, attrs, selfClose, text] = m;
    if (tag === "Keywords") continue;
    if (close) { if (tag !== "Dimension" && tag !== "Attribute") open = null; continue; }
    const a = Object.fromEntries([...attrs.matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], unescapeXml(x[2])]));
    if (tag === "Dimension") { const item = open || (items.own ||= { dims: [] }); item.dims.push([a.Name || "", cleanDimension(text)]); continue; }
    const item = { tag, id: Number(a.id), name: a.Name || "", type: a.Type || "", material: a.Material || "", text: unescapeXml(text).trim(), dims: [] };
    items.push(item);
    if (!selfClose) open = item;
  }
  return items;
}

function readSolidworks(buf, ext) {
  const pieces = solidworksPieces(buf);
  const items = keywords(asText(pieces.get("swXmlContents/KeyWords")));
  const infoXml = asText(pieces.get("docProps/ISolidWorksInformation.xml"));
  const info = Object.fromEntries([...infoXml.matchAll(/name="([^"]+)" pid="\d+"[^>]*>\s*<vt:\w+[^>]*>([^<]*)</g)].map((m) => [m[1], unescapeXml(m[2])]));
  const [unit, scale] = LENGTH[info.SW_UnitsLinear] || ["", 1000];
  const kind = { ".sldprt": "part", ".sldasm": "assembly", ".slddrw": "drawing" }[ext] || "file";
  const out = [`SolidWorks ${kind}${info["SW-File Name"] ? `: ${info["SW-File Name"]}` : ""}`];
  if (unit) out.push(`Units: ${unit}`);
  if (info["SW-Last Saved Date"]) out.push(`Last saved: ${info["SW-Last Saved Date"]}`);

  if (kind === "part") {
    const material = items.find((i) => i.tag === "Configuration" && i.material)?.material || "";
    out.push(`Material: ${material && !/not specified/i.test(material) ? material : "not set"}`);
    const mat = asText(pieces.get("swXmlContents/MATERIALTREE"));
    const facts = [...mat.matchAll(/<(\w+) displayname="([^"]+)" value="([\d.eE+-]+)"/g)].filter((m) => Number(m[3]) && /^(EX|NUXY|DENS|SIGXT|SIGYLD)$/.test(m[1]))
      .map((m) => `${unescapeXml(m[2])} ${m[1] === "EX" || m[1].startsWith("SIG") ? `${num(Number(m[3]) / 1e6)} MPa` : m[1] === "DENS" ? `${num(Number(m[3]))} kg/m³` : num(Number(m[3]))}`);
    if (facts.length) out.push(`Material properties: ${[...new Set(facts)].join(", ")}`);
  }
  const mass = (info["SW-MassProp-Config-0"] || "").split(",").map(Number);
  if (mass.length >= 6 && mass[3] > 0) {
    const per = scale ** 3;
    out.push(`Volume: ${num(mass[3] * per)} ${unit}³, surface area: ${num(mass[4] * scale ** 2)} ${unit}², mass: ${num(mass[5] * 1000)} g (with the material set in the file), center of mass: ${mass.slice(0, 3).map((x) => num(x * scale)).join(", ")} ${unit}`);
  }

  const custom = [...asText(pieces.get("docProps/custom.xml")).matchAll(/<property name="([^"]+)"[^>]*>\s*<vt:lpstr>([^<]+)</g)].map((m) => `${unescapeXml(m[1])}: ${unescapeXml(m[2])}`).filter((s) => !/^(SWFormatSize|CW_)/.test(s));
  if (custom.length) out.push("", "Custom properties:", ...custom.map((s) => `- ${s}`));

  const tree = asText(pieces.get("swXmlContents/COMPINSTANCETREE"));
  if (tree) {
    const models = new Map([...tree.matchAll(/<swModel id="(\d+)" swName="([^"]*)"/g)].map((m) => [m[1], unescapeXml(m[2]).replace(/^.*[\\/]/, "")]));
    const counts = new Map();
    for (const m of tree.matchAll(/<swReference\b[^>]*\bswModelRef="(\d+)"/g)) counts.set(m[1], (counts.get(m[1]) || 0) + 1);
    const list = [...models].filter(([id]) => counts.size === 0 || counts.has(id)).map(([id, name]) => `- ${name}${counts.get(id) > 1 ? ` × ${counts.get(id)}` : ""}`);
    if (list.length) out.push("", `Parts in this assembly (${list.length} different):`, ...list.slice(0, 200));
  }
  const sheets = asText(pieces.get("SheetPreviews/SheetNames")).replace(/[^\x20-\x7e]+/g, " ").trim();
  if (kind === "drawing" && sheets) out.push(`Sheets: ${sheets}`);

  const steps = items.filter((i) => i.tag !== "Configuration" && i.tag !== "Attribute" && i.tag !== "Reference" && i.name && !/___EndTag___/.test(i.name) && (i.dims.length || !(ROUTINE.test(i.type) || ROUTINE.test(i.name) || /^(Front|Top|Right) Plane$/i.test(i.name))))
    .sort((a, b) => a.id - b.id);
  if (steps.length) {
    out.push("", "Features, in the order they were made (D1, D2… are the dimensions):");
    for (const s of steps.slice(0, 400)) out.push(`- ${s.name}${s.type && !s.name.toLowerCase().startsWith(s.type.toLowerCase()) ? ` (${s.type})` : !s.type && !/^(Feature|Sketch)$/.test(s.tag) && !s.name.toLowerCase().includes(s.tag.toLowerCase().slice(0, 6)) ? ` (${s.tag})` : ""}${s.dims.length ? `: ${s.dims.map(([n, v]) => `${n}=${v}`).join(", ")}` : ""}`);
  }
  if (items.own?.dims.length) out.push("", `Other dimensions: ${items.own.dims.slice(0, 300).map(([n, v]) => `${n}=${v}`).join(", ")}`);
  const notes = items.filter((i) => i.tag === "Attribute" && i.text).map((i) => i.text);
  if (notes.length) out.push("", `Text on the sheet: ${[...new Set(notes)].join(" | ")}`);
  out.push("", "Note: DAJ reads the feature list, sizes and material, not the exact 3D shape. Positions of sketches aren't listed.");
  return { text: out.join("\n"), more: false };
}

/** The picture SolidWorks saves inside every file, as PNG bytes, or null. */
function solidworksPicture(buf) {
  try {
    const png = solidworksPieces(buf).get("PreviewPNG");
    return png && png.readUInt32BE(0) === 0x89504e47 ? png : null;
  } catch { return null; }
}

// ---------- MATLAB data (.mat) and figures (.fig) ----------

const MAT_TYPES = { 1: [1, "readInt8"], 2: [1, "readUInt8"], 3: [2, "readInt16LE"], 4: [2, "readUInt16LE"], 5: [4, "readInt32LE"], 6: [4, "readUInt32LE"], 7: [4, "readFloatLE"], 9: [8, "readDoubleLE"], 12: [8, "readBigInt64LE"], 13: [8, "readBigUInt64LE"], 16: [1, "readUInt8"], 17: [2, "readUInt16LE"], 18: [4, "readUInt32LE"] };
const MAT_CLASSES = { 1: "cell", 2: "struct", 3: "object", 4: "char", 5: "sparse", 6: "double", 7: "single", 8: "int8", 9: "uint8", 10: "int16", 11: "uint16", 12: "int32", 13: "uint32", 14: "int64", 15: "uint64" };
const MOST = 2000; // numbers kept from one variable

function* elements(buf, start, end) {
  let p = start;
  while (p + 8 <= end) {
    const word = buf.readUInt32LE(p);
    if (word >>> 16) { yield { type: word & 0xffff, at: p + 4, size: word >>> 16 }; p += 8; continue; } // small element, packed in 8 bytes
    const size = buf.readUInt32LE(p + 4);
    if (p + 8 + size > end) return;
    yield { type: word, at: p + 8, size };
    p += 8 + size + (word === 15 ? 0 : (8 - (size % 8)) % 8);
  }
}
function values(buf, e) {
  const t = MAT_TYPES[e.type];
  if (!t) return [];
  const out = [];
  for (let i = 0; i + t[0] <= e.size && out.length < MOST; i += t[0]) out.push(Number(buf[t[1]](e.at + i)));
  return out;
}
function matrix(buf, e, depth = 0) {
  const it = elements(buf, e.at, e.at + e.size);
  const flags = it.next().value;
  if (!flags) return null; // an empty []
  const cls = MAT_CLASSES[buf[flags.at]] || "other";
  const complex = !!(buf[flags.at + 1] & 8);
  const logical = !!(buf[flags.at + 1] & 2);
  if (cls === "other") return { cls, dims: [], name: "" };
  const dims = values(buf, it.next().value);
  const n = it.next().value;
  const v = { cls: logical ? "logical" : cls, dims, complex, name: n ? buf.toString("latin1", n.at, n.at + n.size) : "" };
  if (cls === "char") { const c = it.next().value; v.text = c ? (c.type === 16 ? buf.toString("utf8", c.at, c.at + c.size) : values(buf, c).map((x) => String.fromCharCode(x)).join("")) : ""; return v; }
  if (cls === "struct") {
    const width = values(buf, it.next().value)[0];
    const names = it.next().value;
    const keys = [];
    for (let i = 0; i + width <= names.size; i += width) keys.push(buf.toString("latin1", names.at + i, names.at + i + width).replace(/\0.*$/s, ""));
    v.fields = [];
    let i = 0;
    for (const f of it) { if (f.type === 14 && v.fields.length < 400 && depth < 12) v.fields.push([keys[i % keys.length], matrix(buf, f, depth + 1)]); i++; }
    return v;
  }
  if (cls === "cell") { v.cells = []; for (const f of it) if (f.type === 14 && v.cells.length < 200 && depth < 12) v.cells.push(matrix(buf, f, depth + 1)); return v; }
  if (cls === "sparse" || cls === "object") return v;
  const re = it.next().value;
  v.data = re ? values(buf, re) : [];
  if (complex) { const im = it.next().value; v.imag = im ? values(buf, im) : []; }
  return v;
}
const sizeOf = (v) => v.dims.join("×");
function showMatrix(v, pad = "") {
  if (!v) return "[]";
  if (v.cls === "char") return `"${v.text.slice(0, 300)}"`;
  if (v.fields) return `struct ${sizeOf(v)}\n${v.fields.slice(0, 60).map(([k, x]) => `${pad}  .${k} = ${showMatrix(x, pad + "  ")}`).join("\n")}`;
  if (v.cells) return `cell ${sizeOf(v)}\n${v.cells.slice(0, 40).map((x, i) => `${pad}  {${i + 1}} = ${showMatrix(x, pad + "  ")}`).join("\n")}`;
  if (!v.data) return `${v.cls} ${sizeOf(v)}`;
  const one = (i) => `${num(v.data[i], 6)}${v.imag ? `${v.imag[i] < 0 ? "-" : "+"}${num(Math.abs(v.imag[i]), 6)}i` : ""}`;
  const total = v.dims.reduce((a, b) => a * b, 1);
  if (total === 1) return one(0);
  const finite = v.data.filter(Number.isFinite);
  const range = finite.length > 8 ? `, from ${num(Math.min(...finite))} to ${num(Math.max(...finite))}, average ${num(finite.reduce((a, b) => a + b, 0) / finite.length)}${total > MOST ? ` (first ${MOST} values)` : ""}` : "";
  const [rows, cols = 1] = v.dims;
  if (v.dims.length === 2 && rows > 1 && cols > 1 && rows <= 20 && cols <= 12) {
    return `${v.cls} ${sizeOf(v)}${range}\n${Array.from({ length: rows }, (_, r) => pad + "  [" + Array.from({ length: cols }, (_, c) => one(c * rows + r)).join(", ") + "]").join("\n")}`;
  }
  return `${v.cls} ${sizeOf(v)}${range}: [${Array.from({ length: Math.min(total, v.data.length, 40) }, (_, i) => one(i)).join(", ")}${total > 40 ? ", …" : ""}]`;
}
function matVariables(buf) {
  const head = buf.toString("latin1", 0, 124);
  if (head.startsWith("MATLAB 7.3") || buf.readUInt32BE(0) === 0x89484446) throw problem("This .mat file was saved in MATLAB's v7.3 format, which DAJ can't read yet. In MATLAB, load it and run: save('copy.mat', '-v7')");
  if (!head.startsWith("MATLAB 5.0") || buf.toString("latin1", 126, 128) !== "IM") throw problem("This isn't a MATLAB data file DAJ knows.");
  const out = [];
  for (const e of elements(buf, 128, buf.length)) {
    let b = buf;
    let m = e;
    if (e.type === 15) {
      try { b = zlib.inflateSync(buf.subarray(e.at, e.at + e.size), { maxOutputLength: MAX_PART }); } catch { continue; }
      m = elements(b, 0, b.length).next().value;
    }
    if (m?.type === 14) { const v = matrix(b, m); if (v?.name) out.push(v); }
  }
  return out;
}
function readMat(buf) {
  const vars = matVariables(buf);
  if (!vars.length) throw problem("This MATLAB data file has no variables DAJ can show.");
  return { text: `MATLAB data file with ${vars.length} variable${vars.length > 1 ? "s" : ""}\n\n${vars.map((v) => `${v.name} = ${showMatrix(v)}`).join("\n\n")}`, more: false };
}
/** A saved figure is a .mat file holding a tree of drawing objects. DAJ lists the titles, labels and curves. */
function readFig(buf) {
  const out = ["MATLAB figure"];
  const walk = (v, depth = 0) => {
    if (!v || depth > 40) return;
    for (const c of v.cells || []) walk(c, depth + 1);
    if (!v.fields) return;
    const each = [];
    for (const [k, x] of v.fields) { if (!each.length || k in each.at(-1)) each.push({}); each.at(-1)[k] = x; }
    for (const o of each) {
      const p = Object.fromEntries(o.properties?.fields || []);
      const type = o.type?.text || "";
      if (p.String?.text?.trim()) out.push(`Text: ${p.String.text.trim()}`);
      if (p.XData?.data && p.YData?.data) out.push(`Curve${p.DisplayName?.text ? ` "${p.DisplayName.text}"` : ""} (${type}):\n  x = ${showMatrix(p.XData)}\n  y = ${showMatrix(p.YData)}`);
      for (const x of Object.values(o)) if (x?.fields || x?.cells) walk(x, depth + 1);
    }
  };
  for (const v of matVariables(buf)) walk(v);
  if (out.length === 1) throw problem("DAJ found no curves or labels in this MATLAB figure.");
  return { text: out.slice(0, 300).join("\n"), more: false };
}

// ---------- 3D prints ----------

function readStl(buf) {
  const tris = [];
  const count = buf.length >= 84 ? buf.readUInt32LE(80) : 0;
  if (count && buf.length >= 84 + count * 50) {
    for (let i = 0, p = 96; i < count; i++, p += 50) tris.push(Array.from({ length: 9 }, (_, k) => buf.readFloatLE(p + k * 4)));
  } else {
    const n = [...buf.toString("latin1").matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
    for (let i = 0; i + 2 < n.length; i += 3) tris.push([...n[i], ...n[i + 1], ...n[i + 2]]);
  }
  if (!tris.length) throw problem("This STL file has no shape in it.");
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let volume = 0;
  let area = 0;
  for (const t of tris) {
    for (let k = 0; k < 9; k++) { lo[k % 3] = Math.min(lo[k % 3], t[k]); hi[k % 3] = Math.max(hi[k % 3], t[k]); }
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = t;
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const u = [bx - ax, by - ay, bz - az];
    const w = [cx - ax, cy - ay, cz - az];
    area += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
  }
  const size = hi.map((h, i) => h - lo[i]);
  return { text: `3D print file (STL)\nOverall size (width × depth × height): ${size.map((x) => num(x)).join(" × ")} (STL files don't say the unit; it's usually mm)\nVolume: ${num(Math.abs(volume))} cubic units\nSurface area: ${num(area)} square units\nTriangles: ${tris.length}\nNote: an STL is only the outer surface. It has no features, dimensions or material.`, more: false };
}

// ---------- LabVIEW (labels only) ----------

function readVi(buf) {
  if (buf.toString("latin1", 0, 4) !== "RSRC") throw problem("This isn't a LabVIEW file DAJ knows.");
  const words = new Set();
  for (let p = buf.indexOf(0x78); p >= 0 && p < buf.length - 2; p = buf.indexOf(0x78, p + 1)) {
    if ((buf[p] * 256 + buf[p + 1]) % 31) continue;
    let d;
    try { d = zlib.inflateSync(buf.subarray(p), { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: 20 * 1024 * 1024 }); } catch { continue; }
    for (const m of d.toString("latin1").matchAll(/[A-Za-z][A-Za-z0-9 _.,/()%:'-]{3,200}/g)) { const w = m[0].trim(); if (/[a-z]{3}/i.test(w) && /[aeiou]/i.test(w) && !/[A-Z]{2}[a-z][A-Z]|^.{1,4}$/.test(w)) words.add(w); }
  }
  if (!words.size) throw problem("DAJ found no labels in this LabVIEW file.");
  return { text: `LabVIEW program (labels and help text only)\nDAJ can't read the wiring between the blocks, so don't guess how they connect. Ask for a screenshot of the block diagram if the wiring matters.\n\n${[...words].slice(0, 400).join("\n")}`, more: words.size > 400 };
}

module.exports = { readSolidworks, solidworksPicture, readMat, readFig, readStl, readVi, unescapeXml, num, problem };
