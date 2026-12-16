// Opens a Multisim circuit (.ms14, .ms13, .ms12…) and lists its parts, their values and models, and what every pin connects to.
// The file is compressed XML. Files are only ever read. circuit.js turns the result into text and into a simulation.
"use strict";
const { unescapeXml, problem } = require("./engineering");

const HEADER = "CompressedElectronicsWorkbenchXML";
const MAX_XML = 400 * 1024 * 1024;

// ---------- unpacking: PKWARE "implode", the format Multisim compresses with ----------

const lengthsOf = (packed) => packed.flatMap((b) => Array((b >> 4) + 1).fill(b & 15));
function codeTable(packed) {
  const lengths = lengthsOf(packed);
  const count = new Array(14).fill(0);
  for (const l of lengths) count[l]++;
  const offset = [0, 0];
  for (let i = 1; i < 13; i++) offset[i + 1] = offset[i] + count[i];
  const symbols = [];
  lengths.forEach((l, s) => { if (l) symbols[offset[l]++] = s; });
  return { count, symbols };
}
const LITERALS = codeTable([11, 124, 8, 7, 28, 7, 188, 13, 76, 4, 10, 8, 12, 10, 12, 10, 8, 23, 8, 9, 7, 6, 7, 8, 7, 6, 55, 8, 23, 24, 12, 11, 7, 9, 11, 12, 6, 7, 22, 5, 7, 24, 6, 11, 9, 6, 7, 22, 7, 11, 38, 7, 9, 8, 25, 11, 8, 11, 9, 12, 8, 12, 5, 38, 5, 38, 5, 11, 7, 5, 6, 21, 6, 10, 53, 8, 7, 24, 10, 27, 44, 253, 253, 253, 252, 252, 252, 13, 12, 45, 12, 45, 12, 61, 12, 45, 44, 173]);
const LENGTHS = codeTable([2, 35, 36, 53, 38, 23]);
const DISTANCES = codeTable([2, 20, 53, 230, 247, 151, 248]);
const BASE = [3, 2, 4, 5, 6, 7, 8, 9, 10, 12, 16, 24, 40, 72, 136, 264];
const EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8];

function explode(buf, size) {
  const [coded, window] = buf;
  if (coded > 1 || window < 4 || window > 6) throw new Error("not imploded");
  const out = Buffer.alloc(size);
  let p = 2;
  let held = 0;
  let count = 0;
  let o = 0;
  const bits = (n) => {
    while (count < n) { if (p >= buf.length) throw new Error("cut short"); held |= buf[p++] << count; count += 8; }
    const v = held & ((1 << n) - 1);
    held >>>= n;
    count -= n;
    return v;
  };
  const symbol = (table) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let l = 1; l < 14; l++) {
      code |= bits(1) ^ 1;
      const c = table.count[l];
      if (code < first + c) return table.symbols[index + code - first];
      index += c;
      first = (first + c) << 1;
      code <<= 1;
    }
    throw new Error("bad code");
  };
  for (;;) {
    if (!bits(1)) { const v = coded ? symbol(LITERALS) : bits(8); if (o < size) out[o++] = v; continue; }
    const s = symbol(LENGTHS);
    const length = BASE[s] + bits(EXTRA[s]);
    if (length === 519) break;
    const low = length === 2 ? 2 : window;
    const distance = (symbol(DISTANCES) << low) + bits(low) + 1;
    if (distance > o) throw new Error("bad distance");
    for (let i = 0; i < length && o < size; i++, o++) out[o] = out[o - distance];
  }
  return out.subarray(0, o);
}

function xmlOf(buf) {
  if (!buf.toString("latin1", 0, 40).includes(HEADER)) throw problem("This isn't a Multisim file DAJ knows. DAJ reads files saved by Multisim 11 and newer.");
  const parts = [];
  let total = 0;
  try {
    for (let p = 44; p + 8 <= buf.length;) {
      const size = buf.readUInt32LE(p);
      const packed = buf.readUInt32LE(p + 4);
      if (!packed) break;
      total += size;
      if (total > MAX_XML) throw problem("This circuit is too large for DAJ to read.");
      parts.push(explode(buf.subarray(p + 8, p + 8 + packed), size));
      p += 8 + packed;
    }
  } catch (err) {
    throw err.friendly ? err : problem("This Multisim file is damaged, or only partly downloaded from the cloud.");
  }
  return Buffer.concat(parts).toString("utf8");
}

// ---------- the XML inside ----------

/** Multisim marks text as plain (&ASC) or with coded letters (&UNI, where _uc103a9 is Ω). */
function value(s) {
  const t = unescapeXml(s);
  if (t.startsWith("&ASC")) return t.slice(4);
  if (t.startsWith("&UNI")) return t.slice(4).replace(/_uc103a9/gi, "Ω").replace(/_uc100b5/gi, "µ").replace(/_uc100b0/gi, "°").replace(/_uc10([0-9a-f]{3})/gi, (all, h) => String.fromCharCode(parseInt(h, 16)));
  return t;
}
function parse(xml) {
  const root = { t: "", a: {}, c: [] };
  const open = [root];
  for (const m of xml.matchAll(/<(\/?)([\w.:-]+)((?:\s+[\w.:-]+="[^"]*")*)\s*(\/?)>/g)) {
    if (m[1]) { if (open.length > 1) open.pop(); continue; }
    const node = { t: m[2], a: {}, c: [] };
    for (const k of m[3].matchAll(/([\w.:-]+)="([^"]*)"/g)) node.a[k[1]] = k[2];
    open.at(-1).c.push(node);
    if (!m[4]) open.push(node);
  }
  return root;
}
function* walk(node) { for (const c of node.c) { yield c; yield* walk(c); } }
const kid = (node, tag) => node?.c.find((c) => c.t === tag);
const listOf = (node, tag) => (kid(node, tag)?.c || []).map((i) => value(i.a.Value));

// Where Multisim keeps each fact about a part.
const TEMPLATE = 1;
const PARAMS = 2;
const DATABASE = 4;
const LABEL = 41;

// Supply symbols with the same name are the same wire, and so are a chip's hidden power pins.
const RAIL = /^(0|GND|DGND|VCC|VDD|VEE|VSS)$/;

/**
 * Which pins are really joined. Multisim can give two different wires the same internal name, so DAJ follows the drawn wires:
 * each wire lists the two ends it joins, and each end lists what it touches.
 */
function wiring(root) {
  const up = new Map();
  const find = (a) => { while (up.has(a)) a = up.get(a); return a; };
  const join = (a, b) => { const [x, y] = [find(a), find(b)]; if (x !== y) up.set(x, y); };
  for (const n of walk(root)) {
    if (n.t === "CIITLinkComp" && n.a.Node) for (const end of [n.a.Connect1, n.a.Connect2]) join(`end ${end}`, `node ${n.a.Node}`);
    if (n.a.ID && /Pin(Connector)?Comp$/.test(n.a.Class || "")) for (const i of kid(n.c[0], "ConnectList")?.c || []) join(`end ${n.a.ID}`, `end ${i.a.ID}`);
  }
  return { find: (id) => find(`node ${id}`), join: (a, b) => join(`node ${a}`, `node ${b}`) };
}

/** { title, notes, sheets: [{ parts }] }: a design can hold several schematics, each with its own wires. */
function readCircuit(buf) {
  const root = parse(xmlOf(buf));
  const found = { CiComponent: new Map(), CiNode: new Map(), CiPort: new Map(), CiModel: new Map() };
  let title = "";
  const notes = [];
  for (const n of walk(root)) {
    if (n.t === "Project" && n.a.Name) title ||= value(n.a.Name);
    if (n.t === "CODTextComp") { const s = value(n.a.Output).trim(); if (/\S\s+\S/.test(s) && s.length > 12) notes.push(s); }
    if (n.a.CiID) for (const c of n.c) found[c.t]?.set(n.a.CiID, c);
  }
  const wires = wiring(root);
  const sheets = new Map();
  for (const c of found.CiComponent.values()) {
    const facts = (kid(c, "Attributes")?.c || []).map((i) => i.c[0]);
    const about = listOf(facts[DATABASE], "strings");
    const model = found.CiModel.get(c.a.Model);
    const modelText = model && [...walk(model)].find((q) => q.t === "CiaCString");
    const pins = (kid(c, "Ports")?.c || []).map((p) => {
      const port = found.CiPort.get(p.a.CiID);
      const node = kid(port, "Nodes")?.c[0]?.a.CiID;
      return { pin: value(port?.a.LocalName), node: found.CiNode.has(node) ? node : "" };
    });
    const part = {
      ref: value(c.a.LocalName), group: about[0] || "", part: about[1] || "", what: (about[20] || "").trim(), label: value(facts[LABEL]?.a.String),
      template: value(facts[TEMPLATE]?.a.String), params: listOf(facts[PARAMS], "parameters"), strings: listOf(facts[PARAMS], "strings"),
      model: model ? { name: value(model.a.LocalName), text: value(modelText?.a.String) } : null, pins,
    };
    if (!sheets.has(c.a.Circuit)) sheets.set(c.a.Circuit, []);
    sheets.get(c.a.Circuit).push(part);
  }
  const named = [...sheets.values()].map((parts) => ({ parts: nameWires(parts, wires, (id) => value(found.CiNode.get(id).a.LocalName)) }));
  return { title, notes: [...new Set(notes)], sheets: named };
}

/** Join wires that share a label, then give each one the name a person would use: its label, its supply, or its number. */
function nameWires(parts, wires, nodeName) {
  // "Vin" on an arrow is an on-page connector: a label for the wire it sits on.
  const isLabel = (p) => !p.group && !p.part && !p.template.trim() && p.pins.length === 1 && !/^X[A-Z]{2,3}\d/.test(p.ref);
  const firstWith = new Map();
  const same = (key, node) => (firstWith.has(key) ? wires.join(firstWith.get(key), node) : firstWith.set(key, node));
  for (const p of parts) {
    for (const q of p.pins) if (q.node && RAIL.test(nodeName(q.node))) same(`rail ${nodeName(q.node)}`, q.node);
    const only = p.pins.length === 1 && p.pins[0].node;
    if (only && isLabel(p)) same(RAIL.test(p.ref) ? `rail ${p.ref}` : `label ${p.ref}`, only);
    if (only && p.group === "POWER_SOURCES") same(`rail ${p.ref}`, only);
  }
  const names = new Map();
  const give = (node, name) => { const w = wires.find(node); if (!names.has(w)) names.set(w, name); };
  const each = (wanted, name) => { for (const p of parts) for (const q of p.pins) if (q.node && wanted(p, q)) give(q.node, name(p, q)); };
  each((p, q) => nodeName(q.node) === "0" || /^(0|D?GND)$/.test(p.ref) && p.pins.length === 1, () => "0");
  each((p) => isLabel(p), (p) => p.ref);
  each((p) => p.pins.length === 1 && p.group === "POWER_SOURCES", (p) => p.ref);
  const taken = new Set(names.values());
  each(() => true, (p, q) => {
    if (names.has(wires.find(q.node))) return "";
    const base = nodeName(q.node);
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base}.${i}`;
    taken.add(name);
    return name;
  });
  for (const p of parts) p.pins = p.pins.map((q) => ({ pin: q.pin, net: q.node ? names.get(wires.find(q.node)) : "" }));
  return parts.filter((p) => !isLabel(p));
}

module.exports = { readCircuit, explode, value };
