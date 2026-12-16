// Turns a circuit (from multisim.js) into words an AI can follow, and into a "deck" the simulator can run (simulate.js).
"use strict";
const { num } = require("./engineering");
const { logicReport } = require("./logic");

const GROUND = /^(0|GND|DGND|AGND|VSS_GND)$/i;
const isGround = (net) => GROUND.test(net);
const netName = (net) => (!net ? "nothing" : isGround(net) ? "ground" : /^\d+(\.\d+)?$/.test(net) ? `wire ${net}` : net);
// Multisim's myDAQ and ELVIS boards bring dozens of hidden wires with them.
const isHidden = (net) => /^DMNGJ_/.test(net);
/** A label such as "+12V" or "-9V_1" that promises a voltage. */
const promised = (net) => { const m = /^([+-]?\d+(?:\.\d+)?)\s*V(?:_\d+)?(?:\.\d+)?$/i.exec(net); return m ? Number(m[1]) : null; };

const INSTRUMENTS = { XSC: "oscilloscope", XBP: "Bode plotter", XMM: "multimeter", XFG: "function generator", XSA: "spectrum analyzer", XIV: "IV analyzer", XFC: "frequency counter", XLC: "logic converter", XLA: "logic analyzer", XWG: "word generator", XWM: "wattmeter", XDA: "distortion analyzer" };
const instrumentOf = (p) => (!p.group && !p.part ? INSTRUMENTS[p.ref.slice(0, 3).toUpperCase()] : "");
const KINDS = {
  RESISTOR: "resistor", CAPACITOR: "capacitor", CAP_ELECTROLIT: "electrolytic capacitor", INDUCTOR: "inductor", POTENTIOMETER: "potentiometer", VARIABLE_RESISTOR: "variable resistor", OPAMP: "op-amp",
  DIODE: "diode", SWITCHING_DIODE: "diode", SCHOTTKY_DIODE: "Schottky diode", ZENER: "Zener diode", LED: "LED", BJT_NPN: "NPN transistor (BJT)", BJT_PNP: "PNP transistor (BJT)", DARLINGTON_NPN: "NPN Darlington transistor",
  MOS_ENH_N: "N-channel MOSFET (enhancement)", MOS_ENH_P: "P-channel MOSFET (enhancement)", TRANSFORMER: "transformer", FUSE: "fuse", TIMER: "timer chip", VOLTAGE_REGULATOR: "voltage regulator", VIRTUAL_LAMP: "lamp",
  PROBE: "logic probe (shows 1 or 0)", TIL: "logic gate", DIGITAL_SOURCES: "logic input", SWITCH: "switch", SUPPLEMENTARY_SWITCHES: "switch",
};

// Multisim writes 1M for one million. SPICE reads M as one thousandth, so DAJ writes Meg.
const spiceValue = (v) => String(v ?? "").trim().replace(/^([-+]?[\d.]+(?:e[-+]?\d+)?)\s*M(?![a-z])/, "$1Meg").replace(/[Ωµ]/g, (c) => (c === "µ" ? "u" : "")) || "0";
const SCALE = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, g: 1e9, t: 1e12 };
function toNumber(v) {
  const m = /^([-+]?[\d.]+(?:e[-+]?\d+)?)\s*(meg|[fpnumkgt])?/i.exec(spiceValue(v));
  return m ? Number(m[1]) * (m[2] ? (/^meg$/i.test(m[2]) ? 1e6 : SCALE[m[2].toLowerCase()]) : 1) : NaN;
}
/** 0.0047 A as "4.7 mA". */
function pretty(x, unit) {
  if (!Number.isFinite(x)) return "?";
  const a = Math.abs(x);
  if (a < 1e-12) return `0 ${unit}`;
  const [scale, prefix] = a >= 1e6 ? [1e6, "M"] : a >= 1e3 ? [1e3, "k"] : a >= 1 || unit === "V" && a >= 0.1 ? [1, ""] : a >= 1e-3 ? [1e-3, "m"] : a >= 1e-6 ? [1e-6, "µ"] : a >= 1e-9 ? [1e-9, "n"] : [1e-12, "p"];
  return `${num(x / scale)} ${prefix}${unit}`;
}

// ---------- the words ----------

function valueOf(p) {
  const v = p.params;
  const g = `${p.group}/${p.part}`;
  if (/AC_POWER/.test(g)) return `sine, ${v[1]} V RMS (${num(toNumber(v[1]) * Math.SQRT2)} V peak), ${v[5]}Hz, offset ${v[3]} V`;
  if (/AC_VOLTAGE/.test(g)) return `sine, ${v[1]} V peak, ${v[5]}Hz, offset ${v[3]} V`;
  if (/DC_POWER|DC_VOLTAGE|BATTERY/.test(g)) return `${v[1]} V DC`;
  if (/DC_INTERACTIVE_VOLTAGE/.test(g)) return `${v[3]} V DC, adjustable`;
  if (/POWER_SOURCES\/(VCC|VDD|VEE|VSS)/.test(g)) return `supply rail, ${v[0]} V`;
  if (/POWER_SOURCES\/D?GND|GROUND/.test(g)) return "ground";
  if (/VIRTUAL_LAMP/.test(g)) return `${v[5]} W at ${v[3]} V (${num(toNumber(v[3]) ** 2 / toNumber(v[5]))} ohm)`;
  if (/DIGITAL_CLOCK/.test(g)) return `clock, ${v[1]}Hz, ${v[3]}% duty`;
  if (/POTENTIOMETER|VARIABLE_RESISTOR/.test(g)) return `${p.label || v[5]} ohm total`;
  if (/FUSE/.test(g)) return p.part.replace(/_/g, " ");
  if (/PULSE|SQUARE|TRIANG|CLOCK|CURRENT|CONTROLLED/.test(g) && v.length) return `${p.part.replace(/_/g, " ").toLowerCase()} (settings ${v.filter((x, i) => i % 2).join(", ")})`;
  if (p.label) return /^RES/.test(p.group) ? `${p.label} ohm` : /^CAP/.test(p.group) ? `${p.label}F` : /^IND/.test(p.group) ? `${p.label}H` : p.label;
  const ohms = /RES = ([\d.]+\w*)/.exec(p.template);
  return ohms ? `${ohms[1]} ohm` : "";
}
function generatorOf(p) {
  const m = /vfgen_src_positive \S+ \S+ dc (\S+) ac \S+ (\w+)\(([^)]*)\)/i.exec(p.model?.text || "");
  if (!m) return "";
  const n = m[3].trim().split(/\s+/).map(Number);
  if (/^pulse$/i.test(m[2])) return `square or triangle wave, ${num(n[0])} V to ${num(n[1])} V, ${pretty(1 / n[6], "Hz")}, high ${num((n[5] / n[6]) * 100, 3)}% of the time`;
  if (/^sin$/i.test(m[2])) return `sine, ${pretty(n[1], "V")} peak on each side of COM, ${pretty(n[2], "Hz")}, offset ${num(n[0])} V`;
  return `${m[2].toLowerCase()} wave (${m[3].trim()})`;
}
const isSource = (p) => /SOURCES/.test(p.group);

function describe(circuit) {
  const out = [];
  const joinedPart = (p) => p.pins.some((q) => q.net && !isHidden(q.net));
  const tools = circuit.parts.filter((p) => instrumentOf(p) && joinedPart(p));
  const shown = circuit.parts.filter((p) => !instrumentOf(p) && !(p.pins.length === 1 && /GROUND|GND/.test(p.part))).sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }));
  const real = shown.filter(joinedPart);
  const loose = shown.filter((p) => !joinedPart(p) && !/ELVIS/i.test(p.group + p.part));
  if (!real.length) out.push("Nothing is wired up on this schematic yet.");
  const pin = (q) => `${q.pin || "pin"} to ${netName(q.net)}`;
  const joins = (p) => p.pins.filter((q) => q.net && !isHidden(q.net));
  const line = (p) => {
    const kind = isSource(p) && p.group !== "DIGITAL_SOURCES" ? "source" : KINDS[p.group] || p.what || p.group.replace(/_/g, " ").toLowerCase();
    const name = p.part.replace(/_VIRTUAL$|_RATED$/, "");
    const said = [kind, KINDS[p.group] && name.toUpperCase() === p.group ? "" : name.replace(/_/g, " "), valueOf(p)].filter(Boolean).join(", ");
    const unused = p.pins.filter((q) => !q.net).map((q) => q.pin);
    return `- ${p.ref}: ${said} | ${joins(p).map(pin).join("; ")}${unused.length ? ` (not connected: ${unused.length > 8 ? `${unused.length} other pins` : unused.join(", ")})` : ""}`;
  };
  if (real.length) out.push("Parts, values, and what each pin connects to:", ...real.map(line));
  if (tools.length) out.push("", "Instruments:", ...tools.map((p) => `- ${p.ref}: ${instrumentOf(p)}${generatorOf(p) ? `, ${generatorOf(p)}` : ""} | ${joins(p).map((q) => `terminal ${q.pin} to ${netName(q.net)}`).join("; ")}`));
  if (loose.length) out.push("", `On the page but not wired to anything: ${loose.map((p) => p.ref).join(", ")}`);
  const nets = new Map();
  for (const p of circuit.parts) for (const q of p.pins) if (q.net && !isHidden(q.net) && !(p.pins.length === 1 && isGround(q.net))) { const k = netName(q.net); if (!nets.has(k)) nets.set(k, []); nets.get(k).push(`${p.ref}${q.pin ? `.${q.pin}` : ""}`); }
  const wires = [...nets].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], undefined, { numeric: true }));
  if (wires.length) out.push("", "Wires (everything on one line is joined together):", ...wires.map(([n, list]) => `- ${n}: ${list.join(", ")}`));
  const alone = wires.filter(([, l]) => l.length === 1).map(([n]) => n);
  if (alone.length) out.push(`Wires that go to only one pin, which may be a mistake: ${alone.join(", ")}`);
  const unfed = [...unfedRails(circuit)].map(([net]) => net);
  if (unfed.length) out.push(`Nothing on this schematic supplies ${unfed.join(" or ")}. The label alone isn't a voltage source, so Multisim treats ${unfed.length > 1 ? "them" : "it"} as unconnected. Tell the student to add a DC source there.`);
  return out.join("\n").trim();
}
/** Wires labelled with a voltage that no source is connected to. */
function unfedRails(circuit) {
  const nets = new Map();
  for (const p of circuit.parts) for (const q of p.pins) if (promised(q.net) !== null) nets.set(q.net, (nets.get(q.net) || 0) + (isSource(p) || /REGULATOR|ELVIS|BATTERY/.test(p.group) ? 1 : 0));
  return new Map([...nets].filter(([, fed]) => !fed).map(([net]) => [net, promised(net)]));
}

// ---------- the simulator's input ----------

const safe = (s) => String(s).replace(/[^\w]/g, "_");

/** E1 a b POLY(2) c d e f 0 1 1: an old way to write a formula. DAJ rewrites it as one. */
function unpoly(line) {
  const m = /^\s*([efgh]\S*)\s+(\S+)\s+(\S+)\s+poly\s*\(\s*(\d+)\s*\)\s*(.*)$/i.exec(line);
  if (!m) return line;
  const n = Number(m[4]);
  const rest = m[5].replace(/[(),]/g, " ").trim().split(/\s+/);
  const type = m[1][0].toLowerCase();
  const inputs = [];
  for (let i = 0; i < n; i++) inputs.push(type === "e" || type === "g" ? `V(${rest.shift()},${rest.shift()})` : `I(${rest.shift()})`);
  const terms = [];
  let order = [[]];
  while (rest.length && order.length < 400) {
    for (const t of order) { const k = rest.shift(); if (k === undefined) break; if (Number(k) !== 0) terms.push([k, ...t.map((i) => inputs[i])].join("*")); }
    order = order.flatMap((t) => inputs.map((x, i) => i).filter((i) => !t.length || i >= t.at(-1)).map((i) => [...t, i]));
  }
  return `B${m[1]} ${m[2]} ${m[3]} ${type === "e" || type === "h" ? "V" : "I"}=${terms.join("+").replace(/\+-/g, "-") || "0"}`;
}
/** Part makers write models for PSpice. ngspice spells a few things another way. */
function modernize(text) {
  const lines = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s;.*$/, "").trimEnd();
    if (!line.trim() || line.trimStart().startsWith("*")) continue;
    if (line.trimStart().startsWith("+") && lines.length) lines[lines.length - 1] += ` ${line.trimStart().slice(1)}`;
    else lines.push(line.trimStart());
  }
  const plain = (f) => f.replace(/(?<![\w.])(\d+(?:\.\d+)?(?:meg|[munpkg])?)[VA]\b/gi, "$1").replace(/\btemp\b/gi, "27"); // 5V inside a formula is just 5, and TEMP is room temperature
  return lines.map((l) => {
    const s = /^\.model\s+(\S+)\s+([vi])switch\s*\(?([^)]*)\)?/i.exec(l);
    if (s) {
      const of = (key, other) => plain((new RegExp(`\\b${key}\\s*=\\s*(\\{[^}]*\\}|\\S+)`, "i").exec(s[3]) || [, other])[1].replace(/[{}]/g, ""));
      const [on, off] = s[2].toLowerCase() === "v" ? [of("von", "1"), of("voff", "0")] : [of("ion", "1m"), of("ioff", "0")];
      const [t, h, kind] = s[2].toLowerCase() === "v" ? ["vt", "vh", "SW"] : ["it", "ih", "CSW"];
      return `.model ${s[1]} ${kind}(${t}={((${on})+(${off}))/2} ${h}={((${on})-(${off}))/2} ron={${of("ron", "1")}} roff={${of("roff", "1meg")}})`;
    }
    // "Join these two wires" and IF(test, yes, no) are Multisim's and PSpice's own words.
    return unpoly(l.replace(/^\.mergenodes\s+(\S+)\s+(\S+)/i, "Rjoin $1 $2 1u").replace(/\bif\s*\(/gi, "ternary_fcn(").replace(/\{.*\}/, plain).replace(/\bt_(measured|abs|rel_global|rel_local)\s*=\s*\S+/gi, ""));
  });
}

/** Fill in a part's SPICE template: %p its name, %tA the wire on pin A, #3 a setting, %v4?X%v:Y%v; X only if setting 4 is on, <…> a sum. */
function fill(template, part, name, wire, modelName) {
  let t = template.split(/\r?\n/).filter((l) => !l.startsWith("*")).join("\n");
  const value = (n) => spiceValue(part.params[n] ?? "0");
  for (let i = 0; i < 20 && /%v\d+\?/.test(t); i++) t = t.replace(/%v(\d+)\?((?:(?!%v)[\s\S])*)%v:((?:(?!%v)[\s\S])*)%v;/g, (all, n, yes, no) => (toNumber(part.params[n]) ? yes : no));
  t = t.replace(/%tA?\?%t:d%t;/g, "%t");
  t = t.replace(/<([^<>]*)>/g, (all, sum) => `{${sum.replace(/#(\d+)/g, (a, n) => toNumber(part.params[n])).replace(/\^/g, "**")}}`);
  const pins = part.pins.map((q) => q.pin).sort((a, b) => b.length - a.length);
  t = t.replace(/%t([^\s%]+)/g, (all, word) => { const pin = pins.find((x) => x && word.startsWith(x)); return pin ? wire(part.pins.find((q) => q.pin === pin)) + word.slice(pin.length) : all; });
  return t.replace(/%n\w*?_(\w+?)_\w+/g, (all, n) => `shared_${n.toLowerCase()}`).replace(/#(\d+)/g, (all, n) => value(n)).replace(/%S(\d+)/g, (all, n) => part.strings[n] ?? "0").replace(/%p/g, name).replace(/%m/g, modelName || "");
}

// Multisim's 555 uses its digital engine, which ngspice in DAJ doesn't have. This one works the same way: two comparators at 1/3 and 2/3 of the supply, and a latch.
const TIMER = [
  ".subckt daj555 gnd tri out rst con thr dis vcc", "R1 vcc con 5k", "R2 con low 5k", "R3 low gnd 5k",
  "Bset set 0 V=V(rst,gnd)<0.7 ? 0 : V(tri)<V(low) ? 1 : V(thr)>V(con) ? 0 : V(q)>0.5 ? 1 : 0", "Rq set q 1k", "Cq q 0 100p",
  "Bout drive gnd V=V(q)>0.5 ? max(V(vcc,gnd)-1.2,0) : 0.1", "Rout drive out 10",
  "Sdis dis gnd off q closed", "Voff off 0 1", ".model closed SW(vt=0.5 vh=0.1 ron=10 roff=1e9)", "Rtri tri gnd 1e9", "Rthr thr gnd 1e9", "Rrst rst vcc 100k", ".ends",
];
const isTimer = (p) => /555/.test(p.part) && ["GND", "TRI", "OUT", "THR", "VCC"].every((n) => p.pins.some((q) => q.pin === n));

/** A part's lines for the simulator, or the reason it has to be left out. */
function linesFor(p, name, wire, models) {
  const g = `${p.group}/${p.part}`;
  const at = (pin) => wire(p.pins.find((q) => q.pin === pin));
  if (/POTENTIOMETER/.test(g) && p.pins.length >= 3) { const r = toNumber(p.label || p.params[5]) / 2; return { lines: [`R${name}a ${at("1")} ${at("2")} ${r}`, `R${name}b ${at("2")} ${at("3")} ${r}`], assumed: `${p.ref} is set to the middle` }; }
  if (/VARIABLE_RESISTOR/.test(g)) return { lines: [`R${name} ${at("1")} ${at("2")} ${toNumber(p.label || p.params[5]) / 2}`], assumed: `${p.ref} is set to half its value` };
  if (/SWITCH/.test(p.group) && p.pins.length === 2 && !/DIODE/.test(p.group)) {
    const closed = !/PB_NO|_NO_PB/.test(p.part);
    return { lines: [`R${name} ${wire(p.pins[0])} ${wire(p.pins[1])} ${closed ? "1m" : "1G"}`], assumed: `${p.ref} is ${closed ? "closed" : "not pressed"}` };
  }
  if (isTimer(p)) { models.set("daj555", TIMER); return { lines: [`X${name} ${["GND", "TRI", "OUT", "RST", "CON", "THR", "DIS", "VCC"].map(at).join(" ")} daj555`] }; }
  if (!p.template.trim()) return {};
  if (/\ba\w*\s[\s\S]*d_|^a%p|%vd\(/m.test(p.template) || p.group === "DIGITAL_SOURCES" || p.group === "TIL" || /PLDConnector|^PROBE\//.test(g)) return { skip: "digital" };
  let modelName = "";
  if (p.model?.name && /%m/.test(p.template)) {
    modelName = safe(p.model.name);
    if (!models.has(modelName)) {
      if (!p.model.text.trim()) return { skip: "no model in the file" };
      const text = modernize(p.model.text.split(p.model.name).join(modelName));
      if (text.some((l) => /^a/i.test(l))) return { skip: "its model can't run in DAJ's simulator" };
      // A model without its own name line is the body of one.
      models.set(modelName, text);
    }
  } else if (/%m/.test(p.template)) return { skip: "no model in the file" };
  const filled = fill(p.template, p, name, wire, modelName);
  if (/%/.test(filled)) return { skip: "DAJ doesn't know this part yet" };
  const lines = modernize(filled);
  return lines.some((l) => /^a/i.test(l)) ? { skip: "its model can't run in DAJ's simulator" } : { lines };
}

function deckFor(circuit) {
  const wires = new Map();
  let open = 0;
  const wire = (q) => {
    if (!q?.net) return `open${++open}`;
    if (isGround(q.net)) return "0";
    if (!wires.has(q.net)) wires.set(q.net, `n${wires.size + 1}`);
    return wires.get(q.net);
  };
  const models = new Map();
  const skipped = [];
  const assumed = [];
  const watch = [];
  const used = new Set();
  const rails = new Set();
  const body = [];
  for (const [net, volts] of unfedRails(circuit)) { body.push(`Vlabel${body.length} ${wire({ net })} 0 ${volts}`); assumed.push(`${net} is really ${volts} V, though nothing on the schematic supplies it`); }
  for (const p of circuit.parts) {
    let name = safe(p.ref);
    while (used.has(name.toLowerCase())) name += "x";
    used.add(name.toLowerCase());
    if (p.group === "POWER_SOURCES" && p.pins.length === 1 && p.pins[0].net) { // the same supply symbol drawn twice is one supply
      const rail = `${p.part} ${p.pins[0].net}`;
      if (rails.has(rail)) continue;
      rails.add(rail);
    }
    const r = linesFor(p, name, wire, models);
    if (r.skip) { skipped.push([p.ref, r.skip]); continue; }
    if (r.assumed) assumed.push(r.assumed);
    if (!r.lines?.length) continue;
    body.push(...r.lines);
    const ends = p.pins.filter((q) => q.net).map((q) => (isGround(q.net) ? "0" : wires.get(q.net)));
    if (/^(RESISTOR|MANUFACTURER_RESISTOR|VIRTUAL_LAMP)$/.test(p.group) && ends.length === 2) {
      const lamp = p.group === "VIRTUAL_LAMP" ? toNumber(p.params[3]) ** 2 / toNumber(p.params[5]) : 0;
      const ohms = lamp || toNumber(p.label || (/RES = ([\d.]+\w*)/.exec(p.template) || [])[1]);
      if (ohms > 0) watch.push({ ref: p.ref, ohms, from: ends[0], to: ends[1], names: p.pins.map((q) => netName(q.net)) });
    } else if (/^v/i.test(r.lines[0]) && ends.length) watch.push({ ref: p.ref, source: r.lines[0].split(/\s+/)[0].toLowerCase(), from: ends[0], to: ends[1] || "0" });
  }
  const lines = [...body, ...[...models.values()].flat()];
  // Wires with no path to ground would stop the simulator, so each gets a huge resistor to ground.
  for (const n of wires.values()) lines.push(`Rleak_${n} ${n} 0 1e12`);
  for (let i = 1; i <= open; i++) lines.push(`Rleak_open${i} open${i} 0 1e12`);
  const text = body.join("\n");
  const signals = [text, ...[...models].filter(([, m]) => m.some((l) => /^vfgen/i.test(l))).map(([, m]) => m.join("\n"))].join("\n");
  const tones = [...signals.matchAll(/\bsin\s*\(\s*\S+\s+\S+\s+([^\s)]+)/gi)].map((m) => toNumber(m[1]))
    .concat([...signals.matchAll(/\bpulse\s*\(([^)]*)\)/gi)].map((m) => 1 / toNumber(m[1].trim().split(/[\s,]+/)[6]))).filter((f) => f > 0 && Number.isFinite(f));
  // The signal everything else is compared with: the first AC source, or a function generator's + terminal.
  const ac = circuit.parts.find((p) => /^AC_(VOLTAGE|POWER)/.test(p.part) && p.pins[0]?.net) || circuit.parts.find((p) => generatorOf(p));
  const ends = ac && (generatorOf(ac) ? ["3", "2"].map((pin) => ac.pins.find((q) => q.pin === pin)) : ac.pins).map((q) => (!q?.net || isGround(q.net) ? "0" : wires.get(q.net) || "0"));
  const input = ends && ends[0] !== ends[1] ? { from: ends[0], to: ends[1], name: ac.ref } : null;
  // A 555 makes its own signal: about 0.7 × resistance × capacitance for each cycle.
  let period = 0;
  for (const p of circuit.parts.filter(isTimer)) {
    const near = p.pins.filter((q) => /^(THR|TRI|DIS)$/.test(q.pin) && q.net).map((q) => q.net);
    const touching = (group) => circuit.parts.filter((x) => x.group.startsWith(group) && x.pins.some((q) => near.includes(q.net))).map((x) => toNumber(x.label || x.params[5])).filter((v) => v > 0);
    const c = Math.max(0, ...touching("CAP"));
    period = Math.max(period, 0.7 * c * [...touching("RES"), ...touching("POT")].reduce((a, b) => a + b, 0) * 1.5);
  }
  const stores = circuit.parts.some((p) => /^(CAP|IND)/.test(p.group));
  const rectifies = circuit.parts.some((p) => /DIODE|LED|ZENER|RECT/.test(p.group)) && !circuit.parts.some((p) => p.group === "OPAMP");
  return { title: circuit.title, lines, rectifies, nets: [...wires].map(([label, node]) => ({ label, node })), watch, skipped, assumed, tones: [...new Set(tones)], stores, input, period, active: circuit.parts.some((p) => /^(OPAMP|BJT|MOS|DARL)/.test(p.group)), body: body.length, empty: !body.length };
}

/** Everything DAJ can say about a Multisim file without simulating it, and the deck to simulate for each schematic in it. */
function report({ title, notes, sheets }) {
  const full = sheets.filter((s) => s.parts.length).sort((a, b) => b.parts.length - a.parts.length);
  const head = `Multisim circuit${title ? `: ${title}` : ""}${full.length > 1 ? `\nThis design has ${full.length} schematics: a main one and blocks inside it. DAJ lists each one, but not how the blocks plug into each other.` : ""}${notes.length ? `\nText on the page: ${notes.slice(0, 20).join(" | ")}` : ""}`;
  if (!full.length) return { head: `${head}\nThere are no parts on this schematic yet.`, sheets: [] };
  return { head, sheets: full.map((s, i) => ({ text: [full.length > 1 ? `Schematic ${i + 1} of ${full.length}` : "", describe(s), logicReport(s)].filter(Boolean).join("\n\n"), deck: deckFor({ title, ...s }) })) };
}

module.exports = { report, describe, deckFor, modernize, unpoly, toNumber, pretty, isGround, netName };
