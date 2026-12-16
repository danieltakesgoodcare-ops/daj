// Works out digital circuits exactly: the formula and truth table of a gate circuit, or the counting order of one with flip-flops.
// Plain logic, no AI, so the numbers are right whatever the model thinks.
"use strict";

const all = (v) => v.every(Boolean);
const any = (v) => v.some(Boolean);
const odd = (v) => v.filter(Boolean).length % 2 === 1;
const GATES = {
  AND: [all, " · "], OR: [any, " + "], XOR: [odd, " ⊕ "], BUFFER: [any, ""],
  NAND: [(v) => !all(v), " · ", true], NOR: [(v) => !any(v), " + ", true], XNOR: [(v) => !odd(v), " ⊕ ", true], NOT: [(v) => !v[0], "", true],
};
// 7400 and 4000 series chips by number. Letters like LS or HC in the middle don't change the logic.
const CHIPS = { "00": "NAND", "01": "NAND", "02": "NOR", "03": "NAND", "04": "NOT", "05": "NOT", "06": "NOT", "07": "BUFFER", "08": "AND", "09": "AND", 10: "NAND", 11: "AND", 14: "NOT", 20: "NAND", 21: "AND", 27: "NOR", 30: "NAND", 32: "OR", 86: "XOR", 266: "XNOR" };
const CMOS = { 4001: "NOR", 4002: "NOR", 4011: "NAND", 4012: "NAND", 4023: "NAND", 4025: "NOR", 4049: "NOT", 4050: "BUFFER", 4069: "NOT", 4070: "XOR", 4071: "OR", 4072: "OR", 4073: "AND", 4075: "OR", 4077: "XNOR", 4081: "AND", 4082: "AND" };

function gateType(p) {
  const name = p.part.toUpperCase();
  if (p.group === "TIL") { const m = /^(NAND|AND|XNOR|NOR|XOR|OR|NOT|INVERTER|BUFFER)\d*$/.exec(name); return m ? m[1].replace("INVERTER", "NOT") : ""; }
  const ttl = /^(?:SN|MM|DM)?(?:74|54)(?:[A-Z]{0,4})(\d{2,3})(?!\d)/.exec(name);
  if (ttl) return CHIPS[ttl[1]] || "";
  const cmos = /^(?:CD|HEF|MC1)?(4\d{3})/.exec(name);
  return cmos ? CMOS[cmos[1]] || "" : "";
}
/** A chip can hold several gates, told apart by the number in front of each pin: 1A, 1B, 1Y, 2A… */
function gatesOf(p) {
  const type = gateType(p);
  if (!type) return null;
  const sections = new Map();
  for (const q of p.pins) {
    const m = /^(\d?)([A-Z])$/.exec(q.pin);
    if (!m) continue;
    const s = sections.get(m[1]) || { in: [], out: "" };
    sections.set(m[1], s);
    if (m[2] === "Y") s.out = q.net; else s.in.push(q.net);
  }
  return [...sections.values()].filter((s) => s.out && s.in.length).map((s) => ({ ref: p.ref, type, ...s }));
}
const pinNet = (p, ...names) => { for (const n of names) { const q = p.pins.find((x) => x.pin === n); if (q) return q.net; } return ""; };
function flipFlopOf(p) {
  const name = p.part.toUpperCase();
  if (/^(CD|HEF|MC1)?4015/.test(name)) { // a shift register: four D flip-flops in a row
    return ["1", "2"].flatMap((s) => ["A", "B", "C", "D"].map((l, i, row) => ({ ref: `${p.ref}${l}`, type: "D", low: false, clk: pinNet(p, `CP${s}`), d: i ? pinNet(p, `${s}${row[i - 1]}`) || `${p.ref} ${s}${row[i - 1]}` : pinNet(p, `D${s}`), reset: pinNet(p, `MR${s}`), set: "", q: pinNet(p, `${s}${l}`) || `${p.ref} ${s}${l}` }))).filter((f) => f.clk);
  }
  const virtual = /^(D|T|JK|SR)_FF(_NEGSR)?$/.exec(name);
  const chip = /^(?:SN|MM|DM)?74[A-Z]{0,4}74(?!\d)/.test(name);
  if (!virtual && !chip) return null;
  const list = [];
  for (const s of chip ? ["1", "2"] : [""]) {
    const ff = { ref: p.ref, type: chip ? "D" : virtual[1], low: chip || !!virtual[2], clk: pinNet(p, `${s}CLK`), d: pinNet(p, `${s}D`), t: pinNet(p, "T"), j: pinNet(p, "J", "S"), k: pinNet(p, "K", "R"), set: pinNet(p, "SET", `~${s}PR`), reset: pinNet(p, "RESET", `~${s}CLR`), q: pinNet(p, `${s}Q`), nq: pinNet(p, `~${s}Q`) };
    if (ff.clk && (ff.q || ff.nq)) list.push(ff);
  }
  return list;
}

function logicReport(circuit) {
  const gates = [];
  const flops = [];
  const adders = [];
  const fixed = new Map([["0", false], ["GND", false], ["DGND", false]]);
  const inputs = [];
  const clocks = [];
  const shown = new Set();
  const unknown = [];
  for (const p of circuit.parts) {
    const g = gatesOf(p);
    if (g) { gates.push(...g); continue; }
    const f = flipFlopOf(p);
    if (f) { flops.push(...f); continue; }
    if (p.group === "TIL" && /^(FULL|HALF)_ADDER$/.test(p.part)) { adders.push({ a: pinNet(p, "A"), b: pinNet(p, "B"), c: pinNet(p, "CIN"), sum: pinNet(p, "SUM"), carry: pinNet(p, "CARRY", "COUT") }); continue; }
    const net = p.pins[0]?.net;
    if (/^INTERACTIVE_DIGITAL_CONSTANT$/.test(p.part)) { if (net && !inputs.some((i) => i.net === net)) inputs.push({ net, ref: p.ref }); continue; }
    if (p.part === "DIGITAL_CONSTANT") { if (net) fixed.set(net, p.strings[0] === "1"); continue; }
    if (/DIGITAL_CLOCK|CLOCK_VOLTAGE/.test(p.part)) { if (net) clocks.push(net); continue; }
    if (/^(VCC|VDD)$/.test(p.part)) { if (net) fixed.set(net, true); continue; }
    if (/^(D?GND|VSS)$/.test(p.part)) { if (net) fixed.set(net, false); continue; }
    if (/^PROBE/.test(p.group) || p.group === "LED") { for (const q of p.pins) if (q.net) shown.add(q.net); continue; }
    if (/^(TIL|74|CMOS)/.test(p.group)) unknown.push(`${p.ref} (${p.part})`);
  }
  if (!gates.length && !flops.length && !adders.length) return "";
  const driven = new Set([...gates.map((g) => g.out), ...flops.flatMap((f) => [f.q, f.nq]), ...adders.flatMap((a) => [a.sum, a.carry]), ...fixed.keys(), ...clocks].filter(Boolean));
  for (const i of inputs) driven.add(i.net);
  const reads = [...gates.flatMap((g) => g.in), ...flops.flatMap((f) => [f.clk, f.d, f.t, f.j, f.k, f.set, f.reset]), ...adders.flatMap((a) => [a.a, a.b, a.c])].filter(Boolean);
  for (const n of reads) if (!driven.has(n)) { driven.add(n); inputs.push({ net: n, ref: "" }); }
  const label = (i) => (/^\d+$/.test(i.net) && i.ref ? i.ref : i.net);
  const order = (a, b) => label(a).localeCompare(label(b), undefined, { numeric: true });
  inputs.sort(order);
  const feeds = new Set(reads);
  const results = [...new Set([...gates.map((g) => g.out), ...adders.flatMap((a) => [a.sum, a.carry])].filter(Boolean))].filter((n) => shown.has(n) || !feeds.has(n) || !/^\d+$/.test(n)).filter((n) => !inputs.some((i) => i.net === n));

  /** Let every gate settle. Returns false when a loop of gates never does. */
  const settle = (nets) => {
    const get = (n) => !!nets.get(n);
    for (let i = 0; i < gates.length * 2 + adders.length * 2 + 4; i++) {
      let changed = false;
      const put = (n, v) => { if (n && get(n) !== v) { nets.set(n, v); changed = true; } };
      for (const g of gates) put(g.out, GATES[g.type][0](g.in.map(get)));
      for (const a of adders) { const n = [a.a, a.b, a.c].filter((x) => x && get(x)).length; put(a.sum, n % 2 === 1); put(a.carry, n >= 2); }
      if (!changed) return true;
    }
    return false;
  };
  const start = (bits) => new Map([...fixed, ...inputs.map((i, k) => [i.net, !!bits[k]])]);
  const out = ["Digital logic, worked out exactly by DAJ (not by AI):"];
  if (unknown.length) return `${out[0]}\nThis circuit uses chips DAJ's logic checker doesn't know: ${unknown.join(", ")}. Use the pin list and the chip's datasheet.`;

  if (!flops.length) {
    const maker = new Map(gates.map((g) => [g.out, g]));
    const nameOf = new Map(inputs.map((i) => [i.net, label(i)]));
    /** A gate's formula as { text, sign }: sign is the operator joining it, "" for a single letter. NOT of NOT cancels out. */
    const formula = (net, deep = 0) => {
      const g = maker.get(net);
      if (!g || deep > 12) return { text: nameOf.get(net) || (fixed.has(net) ? (fixed.get(net) ? "1" : "0") : net), sign: "" };
      const [, sign, inverted] = GATES[g.type];
      const parts = g.in.map((n) => formula(n, deep + 1));
      const inside = parts.length === 1 ? parts[0] : { text: parts.map((x) => (x.sign && !x.not && x.sign !== sign ? `(${x.text})` : x.text)).join(sign), sign };
      if (!inverted) return inside;
      if (inside.not) return inside.not;
      return { text: inside.sign ? `(${inside.text})'` : `${inside.text}'`, sign: "", not: inside };
    };
    for (const n of results.slice(0, 16)) { const f = formula(n).text; if (maker.has(n) && f.length <= 400) out.push(`${n} = ${f}`); }
    if (out.length > 1) out[1] = `(· is AND, + is OR, ⊕ is XOR, ' is NOT)\n${out[1]}`;
    if (inputs.length > 8 || !results.length || !inputs.length) return out.length > 1 ? out.join("\n") : "";
    const rows = [];
    for (let n = 0; n < 2 ** inputs.length; n++) {
      const bits = inputs.map((x, k) => (n >> (inputs.length - 1 - k)) & 1);
      const nets = start(bits);
      if (!settle(nets)) return `${out.join("\n")}\nThe gates feed back into each other (a latch or an oscillator), so a truth table doesn't fit. Work through it step by step.`;
      rows.push(`${bits.join(" ")} | ${results.map((r) => (nets.get(r) ? 1 : 0)).join(" ")}`);
    }
    out.push(`Truth table. Columns: ${inputs.map(label).join(" ")} | ${results.join(" ")}`, ...rows);
    return out.join("\n");
  }

  // With flip-flops: start with every Q at 0, then press the clock and write down the Qs.
  const clockNets = new Set(flops.map((f) => f.clk));
  const pulsed = [...clocks, ...inputs.map((i) => i.net)].find((n) => clockNets.has(n)) || [...clocks][0];
  if (!pulsed) return `${out[0]}\nDAJ couldn't tell which wire is the clock, so it didn't work out the order of states.`;
  const others = inputs.filter((i) => i.net !== pulsed);
  if (others.length > 4) return `${out[0]}\nThere are ${others.length} inputs besides the clock, too many to list every order of states.`;
  const idle = (net) => { const uses = flops.filter((f) => f.set === net || f.reset === net); return uses.length ? uses[0].low : null; };
  const free = others.filter((i) => idle(i.net) === null);
  const names = flops.map((f) => (f.q && !/^\d+$/.test(f.q) ? f.q : `${f.ref}.Q`));
  out.push(`${flops.length} flip-flop${flops.length > 1 ? "s" : ""}, all starting at 0. Each step is one rising edge of ${pulsed}. Order of columns: ${names.join(" ")}`);
  for (let n = 0; n < 2 ** free.length; n++) {
    const nets = start([]);
    for (const i of others) nets.set(i.net, idle(i.net) ?? !!((n >> (free.length - 1 - free.indexOf(i))) & 1));
    const q = flops.map(() => false);
    const get = (x) => !!nets.get(x);
    const show = () => flops.forEach((f, i) => { if (f.q) nets.set(f.q, q[i]); if (f.nq) nets.set(f.nq, !q[i]); });
    /** Change the clock, then follow every edge it causes, such as one flip-flop clocking the next. */
    const step = (level) => {
      nets.set(pulsed, level);
      let before = flops.map((f) => seen.get(f) ?? false);
      for (let i = 0; i < 64; i++) {
        show();
        if (!settle(nets)) return false;
        const now = flops.map((f) => get(f.clk));
        const next = flops.map((f, k) => {
          if (f.reset && get(f.reset) !== f.low) return false;
          if (f.set && get(f.set) !== f.low) return true;
          if (!now[k] || before[k]) return q[k];
          return f.type === "D" ? get(f.d) : f.type === "T" ? (get(f.t) || !f.t ? !q[k] : q[k]) : get(f.j) && get(f.k) ? !q[k] : get(f.j) ? true : get(f.k) ? false : q[k];
        });
        flops.forEach((f, k) => seen.set(f, now[k]));
        before = now;
        if (next.every((v, k) => v === q[k])) return true;
        next.forEach((v, k) => { q[k] = v; });
      }
      return false;
    };
    const seen = new Map();
    show();
    settle(nets);
    flops.forEach((f) => seen.set(f, get(f.clk)));
    const states = [q.map(Number).join("")];
    let fine = step(false);
    for (let i = 0; fine && i < 32; i++) {
      fine = step(true);
      const s = q.map(Number).join("");
      fine &&= step(false);
      states.push(q.map(Number).join("") === s ? s : `${s}(then ${q.map(Number).join("")})`);
      if (states.indexOf(states.at(-1)) < states.length - 1) break;
    }
    if (!fine) return `${out[0]}\nThis circuit doesn't settle, so DAJ couldn't work out its order of states.`;
    const back = states.indexOf(states.at(-1));
    out.push(`${free.length ? `With ${free.map((i) => `${label(i)}=${get(i.net) ? 1 : 0}`).join(", ")}: ` : ""}${states.join(" → ")}${back < states.length - 1 ? ` (repeats every ${states.length - 1 - back})` : ""}`);
  }
  return out.join("\n");
}

module.exports = { logicReport };
