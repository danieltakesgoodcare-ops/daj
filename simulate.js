// Calculates what a circuit does with ngspice, the simulator engineers use, so answers come with real numbers instead of an AI's guess.
// Everything runs on this computer, in a separate thread with a time limit.
"use strict";
const path = require("path");
const { Worker } = require("worker_threads");
const { pretty, netName, toNumber } = require("./circuit");
const { num } = require("./engineering");

/** Run a netlist. Returns { plots, errors }. */
function run(netlist, { timeoutMs = 12000 } = {}) {
  return new Promise((resolve) => {
    let worker;
    const finish = (value) => { clearTimeout(timer); worker?.removeAllListeners(); worker?.on("error", () => {}); worker?.terminate(); resolve(value); };
    const timer = setTimeout(() => finish({ plots: [], errors: ["The simulation took too long, so DAJ stopped it."] }), timeoutMs);
    try {
      worker = new Worker(path.join(__dirname, "simulate-worker.js"), { workerData: { netlist }, resourceLimits: { maxOldGenerationSizeMb: 768 } });
    } catch (err) { return finish({ plots: [], errors: [err.message] }); }
    worker.on("message", finish);
    worker.on("error", (err) => finish({ plots: [], errors: [err.message] }));
    worker.on("exit", () => finish({ plots: [], errors: ["The simulator stopped."] }));
  });
}

const CYCLES = 5; // cycles measured, after the circuit has settled

function netlistFor(deck) {
  const lines = [`* ${String(deck.title || "circuit").replace(/[^\x20-\x7e]/g, " ")}`, ...deck.lines, ".param temp=27", ".options rshunt=1e12 itl1=500 itl4=100", ".op"];
  let tone = 0;
  if (deck.tones.length) {
    const low = Math.min(...deck.tones);
    const high = Math.max(...deck.tones);
    const settle = deck.stores ? 25 : 1;
    const step = Math.max(1 / (high * 100), (settle + CYCLES) / low / 60000);
    tone = low;
    lines.push(`.tran ${step} ${(settle + CYCLES) / low} ${settle / low} ${step}`);
    if ((deck.stores || deck.active) && !deck.rectifies) lines.push(`.ac dec 20 ${Math.max(low / 1e4, 0.01)} ${Math.min(low * 1e4, 1e9)}`);
  }
  if (!tone && deck.period) {
    const step = deck.period / 400;
    lines.push(`.tran ${step} ${deck.period * 30} ${deck.period * 15} ${step}`);
  }
  lines.push(".end");
  return { text: lines.join("\n"), tone };
}

const pick = (plot, name) => (name === "0" ? null : plot.vars.find((v) => v.name === `v(${name})` || v.name === name));
const at = (plot, name, i) => pick(plot, name)?.data[i] ?? 0;
/** Average, RMS, lowest and highest of f(i) over time. */
function measure(plot, f) {
  const t = plot.vars[0].data;
  let area = 0;
  let square = 0;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < plot.points; i++) {
    const y = f(i);
    low = Math.min(low, y);
    high = Math.max(high, y);
    if (i) { const dt = t[i] - t[i - 1]; const last = f(i - 1); area += (dt * (y + last)) / 2; square += (dt * (y * y + y * last + last * last)) / 3; }
  }
  const span = t[plot.points - 1] - t[0] || 1;
  // Where it crosses the middle going up, for its frequency and how much of the time it is high.
  const middle = (low + high) / 2;
  const rises = [];
  let up = 0;
  for (let i = 1; i < plot.points; i++) {
    if (f(i) > middle) up += t[i] - t[i - 1];
    if (f(i - 1) <= middle && f(i) > middle) rises.push(t[i]);
  }
  const frequency = rises.length > 2 ? (rises.length - 1) / (rises.at(-1) - rises[0]) : 0;
  return { average: area / span, rms: Math.sqrt(square / span), low, high, frequency, duty: up / span };
}

function words(deck, { plots }, tone, over = "") {
  const op = plots.find((p) => /Operating Point/i.test(p.name));
  const tran = plots.find((p) => /Transient/i.test(p.name) && p.points > 10);
  const ac = plots.find((p) => /AC Analysis/i.test(p.name) && p.points > 2);
  const out = [];
  const nets = deck.nets.filter((n) => !/^(0|ground)$/.test(netName(n.label))).sort((a, b) => Number(/^\d+$/.test(a.label)) - Number(/^\d+$/.test(b.label)) || a.label.localeCompare(b.label, undefined, { numeric: true })).slice(0, 40);
  const label = netName;
  if (op && !tran) {
    out.push("Steady (DC) voltages, measured from ground:", ...nets.map((n) => `- ${label(n.label)}: ${pretty(at(op, n.node, 0), "V")}`));
    const flows = deck.watch.map((w) => {
      const v = at(op, w.from, 0) - at(op, w.to, 0);
      const i = w.ohms ? v / w.ohms : op.vars.find((x) => x.name === `i(${w.source})`)?.data[0];
      if (i === undefined) return "";
      if (!w.ohms) return `- ${w.ref}: ${i <= 0 ? "supplies" : "takes in"} ${pretty(Math.abs(i), "A")}, ${pretty(Math.abs(v * i), "W")}`;
      return `- ${w.ref}: ${pretty(Math.abs(v), "V")} across it, ${pretty(Math.abs(i), "A")} flowing from ${v >= 0 ? w.names[0] : w.names[1]} to ${v >= 0 ? w.names[1] : w.names[0]}, ${pretty(Math.abs(v * i), "W")}`;
    }).filter(Boolean);
    if (flows.length) out.push("Current and power in each part:", ...flows);
  }
  if (tran) {
    out.push(over || (tone ? `Voltages with the signals running, measured from ground over ${CYCLES} cycles at ${pretty(tone, "Hz")} after settling:` : "Voltages while it runs, measured from ground after settling:"));
    for (const n of nets) {
      const v = pick(tran, n.node);
      if (!v) continue;
      const m = measure(tran, (i) => v.data[i]);
      const swing = m.high - m.low;
      out.push(`- ${label(n.label)}: ${swing < 1e-3 + Math.abs(m.average) * 1e-4 ? `steady ${pretty(m.average, "V")}` : `from ${pretty(m.low, "V")} to ${pretty(m.high, "V")} (${pretty(swing, "V")} peak to peak), average ${pretty(m.average, "V")}, RMS ${pretty(m.rms, "V")}${!tone && m.frequency ? `, ${pretty(m.frequency, "Hz")}, high ${num(m.duty * 100, 3)}% of the time` : ""}`}`);
    }
    const flows = deck.watch.filter((w) => w.ohms).map((w) => {
      const m = measure(tran, (i) => (at(tran, w.from, i) - at(tran, w.to, i)) / w.ohms);
      return `- ${w.ref}: ${pretty(m.rms, "A")} RMS, ${pretty(Math.max(Math.abs(m.low), Math.abs(m.high)), "A")} peak, ${pretty(m.rms ** 2 * w.ohms, "W")} average`;
    });
    if (flows.length) out.push("Current and power in each resistor:", ...flows);
  }
  if (ac && deck.input) {
    const f = ac.vars[0].data;
    const size = (name, i) => { const v = pick(ac, name); return v ? [v.data[i], v.imag[i]] : [0, 0]; };
    const ratio = (node, i) => {
      const [a, b] = size(node, i);
      const [c1, d1] = size(deck.input.from, i);
      const [c2, d2] = size(deck.input.to, i);
      const [c, d] = [c1 - c2, d1 - d2];
      const q = c * c + d * d;
      return q ? [(a * c + b * d) / q, (b * c - a * d) / q] : [0, 0];
    };
    const mag = (z) => Math.hypot(z[0], z[1]);
    let near = 0;
    if (tone) for (let i = 0; i < ac.points; i++) if (Math.abs(Math.log(f[i] / tone)) < Math.abs(Math.log(f[near] / tone))) near = i;
    const lines = [];
    for (const n of nets.filter((x) => x.node !== deck.input.from && !/^[+-]?\d+(\.\d+)?V|^V(CC|DD|EE|SS)/i.test(x.label)).slice(0, 12)) {
      const all = Array.from({ length: ac.points }, (_, i) => mag(ratio(n.node, i)));
      const top = Math.max(...all);
      if (!tone) near = all.indexOf(top); // no signal to compare at, so say where it's strongest
      const g = all[near];
      if (g < 1e-6) continue;
      const edges = [];
      for (let i = 1; i < all.length; i++) {
        const [a, b, c] = [all[i - 1], all[i], top / Math.SQRT2];
        if ((a - c) * (b - c) < 0) edges.push(`${pretty(f[i - 1] * (f[i] / f[i - 1]) ** ((Math.log(c / a)) / Math.log(b / a)), "Hz")} (${b > a ? "passes above" : "drops above"})`);
      }
      const z = ratio(n.node, near);
      lines.push(`- ${label(n.label)}: gain ${num(g)} (${num(20 * Math.log10(g), 3)} dB), phase ${Math.round((Math.atan2(z[1], z[0]) * 1800) / Math.PI) / 10}° at ${pretty(f[near], "Hz")}${edges.length && edges.length < 4 ? `; 3 dB cutoff at ${edges.join(" and ")}` : ""}`);
    }
    if (lines.length) out.push(`Frequency response compared with ${deck.input.name} (small signals):`, ...lines);
  }
  return out;
}

/** The simulation of a circuit deck from circuit.js, as text. "" when there is nothing to simulate. */
async function simulate(deck, options) {
  if (deck.empty || !deck.nets.length) return "";
  const digital = deck.skipped.filter((s) => s[1] === "digital").map((s) => s[0]);
  const missing = deck.skipped.filter((s) => s[1] !== "digital");
  if (digital.length && digital.length >= deck.watch.length) return "";
  const { text, tone } = netlistFor(deck);
  let result = await run(text, options);
  let shorted = false;
  if (!result.plots.length && /singular/.test(result.errors.join())) {
    // Voltage sources wired straight across each other have no exact answer. Real ones have a little resistance.
    let n = 0;
    const lines = deck.lines.flatMap((l) => { const m = n < deck.body && /^(v\S+)\s+(\S+)\s+(.*)$/i.exec(l); n++; return m ? [`${m[1]} soft${n} ${m[3]}`, `Rsoft${n} soft${n} ${m[2]} 1m`] : [l]; });
    result = await run(netlistFor({ ...deck, lines }).text, options);
    shorted = result.plots.length > 0;
  }
  const lines = words(deck, result, tone);
  if (!lines.length) return `DAJ tried to simulate this circuit and couldn't${result.errors.length ? ` (the simulator said: ${result.errors.slice(0, 3).join("; ").slice(0, 400)})` : ""}. Work the numbers out by hand, and say they weren't checked.`;
  const notes = [];
  if (deck.assumed.length) notes.push(`Assumed: ${deck.assumed.join(", ")}.`);
  if (shorted) notes.push("Check the wiring: two voltage sources are connected straight across each other, or one is shorted.");
  if (result.errors.some((e) => /tran/i.test(e)) && !result.plots.some((x) => /Transient/i.test(x.name) && x.points > 10)) notes.push("The simulator couldn't follow this circuit over time, so these are only the voltages at the very start, before its signals change.");
  if (digital.length) notes.push(`Left out because they are digital: ${digital.join(", ")}.`);
  if (missing.length) notes.push(`Left out, so numbers near them are wrong: ${missing.map((s) => `${s[0]} (${s[1]})`).join(", ")}.`);
  return ["Simulation results, calculated by ngspice on this computer (not by AI). Trust these numbers over mental math:", ...notes, ...lines].join("\n");
}

/** Names of the real wires in a result, leaving out the simulator's own inner points. */
const wiresOf = (plot) => plot.vars.slice(1).concat(/Operating/i.test(plot.name) ? plot.vars[0] : []).map((v) => (/^v\((.*)\)$/.exec(v.name) || [])[1]).filter((n) => n && !/[#.]/.test(n));

/** A netlist someone wrote (or an AI wrote) as ngspice can run it here: no scripts, no outside files, and at least one analysis. */
function tidy(netlist) {
  const { modernize } = require("./circuit");
  const raw = String(netlist).replace(/\r/g, "").replace(/[µμ]/g, "u").replace(/Ω/g, "").replace(/\.control\b[\s\S]*?\.endc\b/gi, "").split("\n").map((l) => l.trimEnd());
  while (raw.length && !raw[0].trim()) raw.shift();
  // The first line of a netlist is its title. AI models often forget that and start with a part.
  const isPart = /^\s*([rclvidqmjxesgfhbtkw]\w*\s+\S+\s+\S+|\.\w)/i.test(raw[0] || "") && !/^\s*\*/.test(raw[0]);
  const title = isPart ? "circuit" : (raw.shift() || "circuit").replace(/^\s*\*\s*/, "");
  const lines = modernize(raw.join("\n")).filter((l) => !/^\.(end|include|inc|lib|print|plot|probe|save|backanno|meas\w*|four)\b/i.test(l));
  const left = raw.filter((l) => /^\s*\.(include|inc|lib)\b/i.test(l)).map((l) => l.trim());
  const asks = lines.some((l) => /^\.(op|tran|ac|dc)\b/i.test(l));
  const tran = lines.findIndex((l) => /^\.tran\b/i.test(l));
  if (tran >= 0) { // LTspice writes ".tran 10m", with no step
    const n = lines[tran].split(/\s+/).slice(1);
    if (n.filter((x) => /^[\d.]/.test(x)).length === 1) lines[tran] = `.tran ${toNumber(n[0]) / 2000} ${n[0]}`;
  }
  return { title: title.slice(0, 100), lines: [...lines, ".options rshunt=1e12 itl1=500 itl4=100", ...(asks && lines.some((l) => /^\.op\b/i.test(l)) ? [] : [".op"])], left };
}

/** Run a netlist written as text, such as a .cir file or one an AI wrote in an answer. Returns { text, result, ok }. */
async function simulateText(netlist, options) {
  const { title, lines, left } = tidy(netlist);
  const result = await run([`* ${title.replace(/[^\x20-\x7e]/g, " ")}`, ...lines, ".end"].join("\n"), options);
  const first = result.plots.find((x) => x.vars.length);
  const problem = `DAJ couldn't run this netlist${result.errors.length ? ` (the simulator said: ${result.errors.slice(0, 3).join("; ").slice(0, 400)})` : ""}.${left.length ? ` It needs other files DAJ doesn't have: ${left.join(", ")}` : ""}`;
  if (!first) return { ok: false, text: problem, result };
  const nets = [...new Set(wiresOf(first))].map((n) => ({ node: n, label: n }));
  const watch = [];
  let input = null;
  let tone = 0;
  let deep = 0;
  for (const l of lines) {
    if (/^\.subckt/i.test(l)) deep++;
    if (/^\.ends/i.test(l)) deep--;
    if (deep) continue;
    const [name, from, to, value] = l.toLowerCase().split(/[\s,]+/);
    if (/^r/.test(name) && toNumber(value) > 0) watch.push({ ref: l.split(/\s+/)[0], from, to, ohms: toNumber(value), names: [netName(from), netName(to)] });
    if (/^[vi]/.test(name)) {
      if (/^v/.test(name)) watch.push({ ref: l.split(/\s+/)[0], from, to, source: name, names: [netName(from), netName(to)] });
      if (/\bac\b/i.test(l) && /^v/.test(name)) input = { name: l.split(/\s+/)[0], from, to };
      const sine = /\bsin\s*\(\s*\S+\s+\S+\s+([^\s)]+)/i.exec(l);
      if (sine) tone = tone ? Math.min(tone, toNumber(sine[1])) : toNumber(sine[1]);
    }
  }
  const said = words({ nets, watch, input }, result, tone, "Voltages over the whole run, measured from ground:");
  if (!said.length) return { ok: false, text: problem, result };
  return { ok: true, text: ["Simulation results, calculated by ngspice on this computer (not by AI):", ...(left.length ? [`Left out, because DAJ doesn't have these files: ${left.join(", ")}`] : []), ...said].join("\n"), result };
}

/** What a graph needs: voltages over time, or size against frequency. At most 500 points a line, so it stays quick to draw. */
function graphs({ plots }, names = null, input = null) {
  const out = [];
  for (const plot of plots) {
    const time = /Transient/i.test(plot.name);
    const sweep = /AC Analysis/i.test(plot.name);
    const dc = /DC transfer/i.test(plot.name);
    if ((!time && !sweep && !dc) || plot.points < 3) continue;
    const wanted = names || wiresOf(plot).map((n) => ({ node: n, label: n }));
    const x = plot.vars[0].data;
    const step = Math.max(1, Math.floor(plot.points / 500));
    const at = [];
    for (let i = 0; i < plot.points; i += step) at.push(i);
    const lines = [];
    for (const n of wanted) {
      const v = pick(plot, n.node);
      if (!v || (sweep && input && n.node === input.from)) continue;
      const y = at.map((i) => (sweep ? 20 * Math.log10(Math.max(Math.hypot(v.data[i], v.imag?.[i] || 0), 1e-12)) : v.data[i]));
      if (!time || Math.max(...y) - Math.min(...y) > 1e-9 || wanted.length < 4) lines.push({ name: netName(n.label), y: y.map((q) => Number(q.toPrecision(5))) });
    }
    if (lines.length) out.push({ kind: time ? "time" : sweep ? "frequency" : "sweep", x: at.map((i) => Number(x[i].toPrecision(7))), lines: lines.slice(0, 12) });
  }
  return out;
}

/** A Multisim file's whole text: the parts, the logic, and the simulation of each schematic in it. */
async function circuitText({ head, sheets }, options) {
  const out = [head];
  for (const s of sheets.slice(0, 8)) out.push(s.text, await simulate(s.deck, options));
  return out.filter(Boolean).join("\n\n");
}

module.exports = { run, simulate, simulateText, circuitText, netlistFor, graphs };
