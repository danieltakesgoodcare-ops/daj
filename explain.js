// The animated explainer: a short lesson in moving pictures, made from a class's files by the AI on this computer.
// The AI only writes the script: it picks a picture for each idea and fills in a small form. DAJ draws the picture, does every calculation
// itself, and checks each step of a solution with numbers. What doesn't check out is left out, so a small AI can't put wrong math on the screen.
"use strict";
const math = require("./public/explain-math");
const grade = require("./public/grade");

const text = (description, max = 200) => ({ type: "string", maxLength: max, description });
const number = (description) => ({ type: "number", description });
const list = (items, min, max) => ({ type: "array", items, minItems: min, maxItems: max });
const form = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });

const FORMULA = "one formula in plain text with * for times, such as V_out = V_in*R2/(R1 + R2)";
const SORTS = ["binary search", "linear search", "bubble sort", "insertion sort", "selection sort", "quick sort"];
const PARTS = ["resistor", "capacitor", "inductor", "LED", "lamp", "switch"];
const YEAR = /\b(?:1\d|20)\d\d\b/g;
/** Every picture DAJ can draw: when it fits the files, what the AI is told about it, and its form. */
const PICTURES = {
  points: { ask: "points: 2 to 4 short lines of text, for an idea no other picture fits", form: { points: list(text("2 to 9 words", 90), 2, 4) } },
  steps: { ask: "steps: boxes joined by arrows, for anything that happens in an order. loop is true when the last step leads back to the first", form: { steps: list(text("2 to 6 words", 60), 3, 6), loop: { type: "boolean" } } },
  compare: { ask: "compare: two things side by side", form: { left: form({ name: text("1 to 4 words", 40), points: list(text("2 to 8 words", 80), 2, 4) }), right: form({ name: text("1 to 4 words", 40), points: list(text("2 to 8 words", 80), 2, 4) }) } },
  timeline: { needs: (w) => new Set(w.match(YEAR) || []).size > 2, ask: "timeline: 3 to 6 events with their dates, in order. when is the date or year, copied exactly from the files", form: { events: list(form({ when: text("copied from the files, such as 1869", 24), what: text("2 to 9 words", 80) }), 3, 6) } },
  bars: { needs: (w) => (w.match(/\d+(?:\.\d+)?/g) || []).length > 5, ask: "bars: 2 to 6 amounts of the same kind side by side, to compare them. Copy each number exactly from the files", form: { bars: list(form({ label: text("1 to 4 words", 36), value: number("copied from the files") }), 2, 6), unit: text("their unit, or empty", 16) } },
  reaction: { needs: /\breact(s|ion|ions|ants?)\b|\bmolecules?\b|\bmoles?\b|H2O|CO2|O2\b|H₂O|CO₂|\bions?\b/, ask: "reaction: a chemical equation such as 2 H2 + O2 -> 2 H2O. DAJ counts the atoms on both sides. names says what each one is", form: { equation: text("the whole equation with + and ->", 120), names: list(form({ formula: text("such as H2O", 16), name: text("1 to 3 words", 30) }), 1, 6) } },
  formula: { needs: "math", ask: "formula: one formula, and what each of its letters means", form: { formula: text(FORMULA, 120), letters: list(form({ letter: text("exactly as in the formula", 12), means: text("what it is, with its unit, 2 to 8 words", 70) }), 1, 5) } },
  solve: { needs: "math", ask: "solve: change a formula step by step to get one letter alone. Each line is a complete equation and does only one thing to the line before", form: { lines: list(form({ line: text("one complete equation in plain text, such as V/R = I", 120), why: text("what was done, 2 to 6 words", 50) }), 2, 5) } },
  numbers: { needs: "math", ask: "numbers: put numbers in a formula. The formula starts with the letter you want, such as f = 1/(2*pi*R*C). Give a value and unit for every other letter. Never write the answer: DAJ works it out and says it", form: { formula: text(FORMULA, 120), values: list(form({ letter: text("exactly as in the formula", 12), value: number("the number"), unit: text("its unit, such as kohm, uF or m/s, or empty", 12) }), 1, 5), unit: text("the unit of the answer, or empty", 12) } },
  graph: { needs: "math", ask: "graph: a curve y = f(x). Use numbers and the letter x only. show is draw, point (a dot at x = at), slope (the slope at x = at) or area (the area from the start to x = at)", form: { formula: text("only the right side, such as 5*(1 - exp(-x/2))", 100), from: number("where x starts"), to: number("where x ends"), across: text("what x is, with its unit", 30), up: text("what y is, with its unit", 30), show: { type: "string", enum: ["draw", "point", "slope", "area"] }, at: number("the x to look at") } },
  change: { needs: "math", ask: "change: a curve that changes while one letter grows, such as a in a*x^2 or R in 5*(1 - exp(-x/R))", form: { formula: text("the right side, with x and that one letter", 100), letter: text("the letter that grows", 8), low: number("its smallest value, above 0"), high: number("its largest value"), from: number("where x starts"), to: number("where x ends"), across: text("what x is, with its unit", 30), up: text("what y is, with its unit", 30) } },
  waves: { needs: /phasor|sinusoid|\bac\b|sine wave|phase (shift|angle|difference)|impedance|reactance/i, ask: "waves: rotating arrows (phasors) that draw sine waves. angle is in degrees and the difference between two angles is their phase difference", form: { waves: list(form({ name: text("1 or 2 words", 20), size: number("the amplitude"), angle: number("degrees, from -180 to 180") }), 1, 3), unit: text("V, A or empty", 8) } },
  circuit: { needs: /circuit|resistor|ohm'?s law|voltage divider|kirchhoff|\bkvl\b|\bkcl\b/i, ask: "circuit: a battery and 1 to 4 parts in series or in parallel, with the current moving. DAJ works out the current and the voltages", form: { volts: number("the battery's voltage"), joined: { type: "string", enum: ["series", "parallel"] }, parts: list(form({ kind: { type: "string", enum: PARTS }, name: text("such as R1", 8), value: number("the number, or 0"), unit: text("such as kohm or uF, or empty", 8) }), 1, 4) } },
  vectors: { needs: /vector|\bforce|displacement|velocity|equilibrium|component/i, ask: "vectors: 1 to 3 arrows from the origin. show is add to put them tip to tail and get the sum", form: { vectors: list(form({ name: text("1 or 2 words", 16), x: number("x part"), y: number("y part") }), 1, 3), show: { type: "string", enum: ["add", "show"] }, unit: text("such as N, or empty", 8) } },
  matrix: { needs: /matrix|matrices|linear transformation|eigen/i, ask: "matrix: a 2 by 2 matrix that moves the whole grid. The first row is a, b and the second row is c, d", form: { a: number("a"), b: number("b"), c: number("c"), d: number("d") } },
  sort: { needs: /\bsort|binary search|linear search|algorithm|\barray/i, ask: "sort: a row of numbers that an algorithm searches or sorts. DAJ runs it. target is the number to look for, or 0", form: { how: { type: "string", enum: SORTS }, values: list({ type: "integer" }, 5, 8), target: { type: "integer" } } },
  binary: { needs: /\bbinary\b(?! (?:search|tree))|hexadecimal|\bhex\b|\bbits?\b|microcontroller|register/i, ask: "binary: one whole number from 1 to 255, turned into binary and hex", form: { number: { type: "integer" } } },
};
/** Pictures that make sense for these files. Fewer choices make a small AI pick better. */
function picturesFor(words) {
  const has = /=/.test(words) && /\d/.test(words);
  return Object.keys(PICTURES).filter((k) => { const { needs } = PICTURES[k]; return !needs || (needs === "math" ? has : typeof needs === "function" ? needs(words) : needs.test(words)); });
}
const HEAD = { heading: text("2 to 6 words", 60) };
const SAY = { say: text("what the narrator says while it moves, 2 to 4 short sentences", 480) };
const COUNT = [4, 6, 9];
const ask = (n, words = "") => `Write a short animated lesson as ${COUNT[n]} scenes, like the best math videos: one idea at a time, and the same simple example all the way through. "question" is what the lesson answers, one sentence that makes a student curious. Then for each scene choose the picture that shows the idea best and fill in its form:
${picturesFor(words).map((k) => `- ${PICTURES[k].ask}`).join("\n")}
Use at least three different pictures, and don't show the same one twice with the same values. Write formulas with signs, never in words: f'(x) = 2*x, not "f prime equals two x". Don't make a scene that only sums up: "remember" does that. "say" is read aloud: friendly, plain words, no symbols, no formulas and no results of calculations. "remember" are 2 or 3 short lines a student should keep in mind.`;
const formFor = (n, words = "") => form({
  title: text("the topic, 2 to 7 words", 70), question: text("one curious question", 140),
  scenes: list({ anyOf: picturesFor(words).map((k) => form({ picture: { type: "string", enum: [k] }, ...HEAD, ...PICTURES[k].form, ...SAY })) }, Math.max(3, COUNT[n] - 1), COUNT[n]),
  remember: list(text("5 to 14 words", 110), 2, 3),
});

// ---------- checking ----------
const finite = (...all) => all.every((v) => typeof v === "number" && Number.isFinite(v));
const idOf = (letter) => { const t = math.read(letter); return t ? (t.k === "var" ? t.id : t.k === "app" ? t.v.id : "") : ""; };
/** The size of a unit in plain units (volts, ohms, metres), or null when DAJ doesn't know it. */
const sizeOf = (u) => { const unit = grade.unit(u.replace(/^u(?=[A-Zmsg])/, "μ")); return unit ? unit.size : null; };
/** The dimensions of a formula's result, from those of its letters. Null when DAJ can't tell, such as when a plain 9.8 stands for m/s². */
function dimsOf(n, of) {
  const none = Array(8).fill(0);
  const go = (x) => dimsOf(x, of);
  switch (n.k) {
    case "num": return [0.5, 0.25, 0.75, 1.5].includes(n.v) || (Number.isInteger(n.v) && n.v <= 8) ? none : null;
    case "var": return of[n.id] || (n.id === "pi" || n.id === "e" ? none : null);
    case "app": return of[n.v.id] || null;
    case "par": case "neg": return go(n.a);
    case "fn": { const a = go(n.a[0]); return a && (n.f === "sqrt" ? a.map((d) => d / 2) : /^(abs|max|min)$/.test(n.f) ? a : none); }
    case "op": {
      if (n.o === "^") { const [a, p] = [go(n.a), math.value(n.b, {})]; return a && (a.every((d) => !d) ? none : Number.isFinite(p) ? a.map((d) => d * p) : null); }
      const [a, b] = [go(n.a), go(n.b)];
      if (!a || !b) return null;
      return n.o === "*" ? a.map((d, i) => d + b[i]) : n.o === "/" ? a.map((d, i) => d - b[i]) : a.every((d, i) => d === b[i]) ? a : null;
    }
    default: return null;
  }
}
const alike = (a, b) => a.every((d, i) => d === b[i] || i === 6); // an angle counts as a plain number
const RESULTS = ["", "Hz", "s", "V", "A", "Ω", "F", "H", "W", "J", "N", "Pa", "C", "m", "kg", "m/s", "m/s²", "m²", "m³"];
/** The unit of an answer: the AI's, if it fits the formula, else the one that does. */
function answerUnit(tree, find, values, asked) {
  const dims = dimsOf(tree, Object.fromEntries(values.filter((v) => v.unit && grade.unit(v.unit)).map((v) => [v.id, grade.unit(v.unit).dims])));
  if (!dims) return asked;
  const given = asked && grade.unit(asked);
  if (given && alike(given.dims, dims)) return asked;
  const name = RESULTS.find((u) => alike(grade.unit(u).dims, dims));
  return name === "Hz" && /^(omega|w)(_|$)/.test(find) ? "rad/s" : name === "J" && /^(tau|M|T)(_|$)/.test(find) ? "N·m" : name ?? "";
}
/** Small AIs slip by a power of ten when they turn 10 nF into farads. This finds the value the files have, or null when it's fine as it is. */
function slipped(plain, unit, written) {
  const mine = unit && plain && grade.unit(unit);
  let best = null;
  for (const w of mine ? written : []) {
    if (!w.plain || !alike(w.dims, mine.dims)) continue;
    if (near(w.plain, plain)) return null;
    const off = Math.abs(Math.log10(Math.abs(plain / w.plain)));
    if (off < 3.01 && Math.abs(off - Math.round(off)) < 0.003 && !(best?.off <= off)) best = { ...w, off };
  }
  return best;
}
const UNIT_WORDS = { volt: "V", amp: "A", ampere: "A", watt: "W", hertz: "Hz", ohm: "Ω", farad: "F", henry: "H", henrie: "H", pascal: "Pa", newton: "N", joule: "J", coulomb: "C", tesla: "T", weber: "Wb", second: "s", sec: "s", meter: "m", metre: "m", gram: "g", liter: "L", litre: "L", minute: "min", hour: "h", degree: "°", percent: "%" };
const PREFIX_WORDS = { "": "", kilo: "k", kil: "k", k: "k", mega: "M", meg: "M", giga: "G", milli: "m", micro: "μ", nano: "n", pico: "p", centi: "c", u: "μ", m: "m", M: "M" };
const UNIT_WORD = new RegExp(`^(${Object.keys(PREFIX_WORDS).filter(Boolean).sort((a, b) => b.length - a.length).join("|")})?(${Object.keys(UNIT_WORDS).sort((a, b) => b.length - a.length).join("|")})s?$`);
/** "kilohms" as kΩ, "meters per second squared" as m/s². */
const cleanUnit = (u) => { const t = String(u || "").slice(0, 60).trim().replace(/^(none|n\/a|unitless|dimensionless|-+|empty)$/i, "").replace(/\s+per\s+/gi, "/").replace(/\s+squared/gi, "²").replace(/\s+cubed/gi, "³")
  .split("/").map((x) => { const m = UNIT_WORD.exec(x.trim().replace(/^[A-Z](?=[a-z]{3})/, (c) => c.toLowerCase()).replace(/[²³]$/, "")); return m ? PREFIX_WORDS[m[1] || ""] + UNIT_WORDS[m[2]] + (/[²³]$/.exec(x.trim())?.[0] || "") : x.trim(); }).join("/").replace(/^u(?=[A-Zmsg])/, "μ"); return t.length > 20 ? "" : t; }; // a cut-off word is worse than none
// ---------- the AI's own words ----------
// Small AIs love to announce an answer, and it's often wrong. So every number they say has to come from somewhere DAJ can check.
const ONES = "one two three four five six seven eight nine".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const COUNTS = new Map([...["zero", ...ONES, ..."ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ")].map((w, i) => [w, i]), ...TENS.map((w, i) => [w, 20 + 10 * i])]);
const NUMBER = new RegExp(`(?<![\\w.])(\\d+(?:,\\d{3})*(?:\\.\\d+)?)|\\b(${TENS.join("|")})(?:[ -](${ONES.join("|")}))?\\b|\\b(${[...COUNTS.keys()].join("|")})\\b`, "gi");
const SPELLED = new RegExp(`\\b(?:(?:zero|${ONES.join("|")}) )?point(?: (?:zero|oh|${ONES.join("|")}))+\\b|\\b(?:(?:a|${ONES.join("|")}) )?(?:hundred|thousand|million|billion)\\b`, "gi");
const POWER = { kilo: 3, kil: 3, mega: 6, meg: 6, giga: 9, milli: -3, micro: -6, nano: -9, pico: -12, centi: -2, k: 3, M: 6, G: 9, m: -3, μ: -6, µ: -6, u: -6, n: -9, p: -12 };
const UNIT_NAME = /^[\s-]?(kilo|kil|mega|meg|giga|milli|micro|nano|pico|centi)?(?:volts?|amp(?:ere)?s?|ohms?|watts?|hertz|farads?|henr(?:y|ies)|joules?|coulombs?|newtons?|pascals?|seconds?|minutes?|hours?|met(?:er|re)s?|grams?|degrees?|percent|decibels?)\b/i;
const UNIT_SIGN = /^[\s-]?(?:([kMGmμµunp])?(?:V|A|Ω|ohms?|W|Hz|F|H|J|N|Pa|s|m|g|dB|min)(?![A-Za-z])|[°%])/;
/** The unit right after a number, as [text, power of ten], or null. */
const unitAt = (rest) => { const m = UNIT_NAME.exec(rest) || UNIT_SIGN.exec(rest); return m && [m[0].replace(/^[\s-]/, ""), POWER[m[1]?.length > 1 ? m[1].toLowerCase() : m[1]] ?? 0]; };
const SHARES = /^(?:degrees?|percent|decibels?|dB|°|%)/i;
const COMMON = new Set([3, 5, 6, 8, 10, 16, 20, 30, 32, 40, 45, 50, 60, 63, 63.2, 64, 70, 70.7, 90, 95, 99, 100, 128, 180, 256, 270, 360]); // "63 percent", "90 degrees", "8 bits"
/** Every number in a text, in digits or words. `base` is its size in plain units (10 kΩ is 10,000), and `claim` marks one that's given as a result. */
function numbersIn(text) {
  return [...text.matchAll(NUMBER)].map((m) => {
    const v = m[1] ? Number(m[1].replace(/,/g, "")) : COUNTS.get((m[2] || m[4]).toLowerCase()) + (m[3] ? COUNTS.get(m[3].toLowerCase()) : 0);
    const rest = text.slice(m.index + m[0].length, m.index + m[0].length + 24);
    const u = unitAt(rest);
    const claim = /(?:\b(?:is|are|equals?|gives?(?: us)?|gets?|becomes?|makes?|exactly|about|(?:comes?|drops?|rises?|falls?|goes|up|down) to)|=)\s*-?$/i.test(text.slice(Math.max(0, m.index - 16), m.index)) && /^\s*(?:[.,;!?]|$)/.test(rest);
    return { v, base: u ? v * 10 ** u[1] : v, unit: u ? u[0] : "", word: !m[1], claim };
  });
}
/** Every number inside a scene, also the ones in its formulas. `sized` leaves out what can't vouch for a number with a unit: the 1 in 1/(2πRC) doesn't make "1 nF" right. */
const numbersOf = (x, sized = false) => (typeof x === "number" ? [x] : typeof x === "string" ? numbersIn(x).flatMap((n) => (!sized ? [n.v, n.base] : n.unit ? [n.base] : Number.isInteger(n.v) && n.v < 10 ? [] : [n.v])) : x && typeof x === "object" ? Object.values(x).flatMap((y) => numbersOf(y, sized)) : []);
const near = (a, b) => Math.abs(a - b) <= Math.abs(b) * 0.006;
/** Can every number in this text be traced to `known`, or to `sized` when it has a unit? Small counts ("two parts") always can. `strict` is for scenes where DAJ does the math. */
function vouched(text, known, strict, sized = known) {
  let t = text;
  for (const m of text.matchAll(SPELLED)) { if (strict || unitAt(text.slice(m.index + m[0].length))) return false; t = t.replace(m[0], " "); }
  return numbersIn(t).every((n) => !n.v || (n.unit ? sized : known).some((k) => near(n.v, k) || near(n.base, k)) || (!n.claim && (n.unit ? !strict && SHARES.test(n.unit) && COMMON.has(n.v) : n.v <= (n.word ? 5 : 4) || (!strict && COMMON.has(n.v)))));
}
const keepWhere = (say, good) => say.split(/(?<=[.!?])\s+/).filter(good).join(" ");
/** Drops the sentences of a scene that state a number DAJ wasn't given. */
const honest = (say, known, sized) => keepWhere(say, (s) => vouched(s, known, true, sized));
const FASTER = /\b(?:slow(?:ly)?|gradual(?:ly)?|gent(?:le|ly)) at first\b|\bstarts? (?:out |off )?(?:slow|gradual|gent)|\b(?:gets?|getting) (?:faster|steeper|quicker)\b|\bspeeds? up\b|\bfaster and faster\b/i;
const SLOWER = /\b(?:fast|quick(?:ly)?|rapid(?:ly)?|steep(?:ly)?|sharp(?:ly)?) at first\b|\bstarts? (?:out |off )?(?:fast|quick|rapid|steep|sharp)|\bslow(?:s|ing)? down\b|\b(?:gets?|getting) (?:slower|flatter)\b|\blevels? (?:off|out)\b|\bflattens?\b/i;
/** Is a curve steeper where it starts (-1), where it ends (1), or about the same (0)? */
function bend(s) {
  const tree = math.read(s.formula);
  const [a, b] = [0.04, 0.96].map((k) => Math.abs(slope(tree, s.x, s.from + (s.to - s.from) * k, s.env)));
  return a > b * 1.5 ? -1 : b > a * 1.5 ? 1 : 0;
}
/** Drops a sentence about a curve that says the opposite of what the curve does. */
function fits(say, s) {
  const way = bend(s);
  const [wrong, right] = way < 0 ? [FASTER, SLOWER] : [SLOWER, FASTER];
  return way ? keepWhere(say, (t) => !wrong.test(t) || right.test(t)) : say;
}
/** Numbers that aren't written in a picture, but that DAJ can read off it: heights and slopes of a curve, the parts of a sum of arrows. */
function readOff(s) {
  if (s.picture === "graph") { const tree = math.read(s.formula); return [s.from, s.at, s.to].flatMap((at) => [math.value(tree, { ...s.env, [s.x]: at }), slope(tree, s.x, at, s.env)]); }
  return s.picture === "vectors" ? ["x", "y"].map((k) => Math.abs(s.vectors.reduce((t, v) => t + v[k], 0))) : [];
}
/** The numbers the words of a scene may use. Its results aren't among them: DAJ says those itself. */
function allowed(s) {
  const { adds, say, heading, answer, amps, tau, total, ...given } = s;
  const parts = s.picture === "numbers" ? s.values : s.picture === "circuit" ? s.parts : null;
  const more = [...readOff(s), ...(s.picture === "graph" ? numbersOf(adds) : []), ...(s.picture === "waves" ? s.waves.map((w) => Math.abs(w.angle)) : [])];
  return { known: [...numbersOf(given), ...more].filter(Number.isFinite), sized: (parts ? [...parts.map((p) => p.plain), s.volts] : [...numbersOf(given, true), ...more]).filter(Number.isFinite) };
}
/** What DAJ says about a picture itself, when nothing the AI said about it holds up. */
const PLAIN = {
  points: (s) => s.points.map((x) => `${x}.`).join(" "), steps: () => "One step after the other.", compare: () => "Look at the two side by side.", timeline: () => "This is how it went, in order.", bars: () => "Compare how long they are.",
  reaction: () => "Both sides need the same atoms.", formula: () => "Read it one letter at a time.", solve: () => "Take it one step at a time.", numbers: () => "Put the numbers in the formula.",
  graph(s) {
    const tree = math.read(s.formula);
    const y = Array.from({ length: 24 }, (_, i) => math.value(tree, { ...s.env, [s.x]: s.from + ((s.to - s.from) * (i + 0.5)) / 24 }));
    const goes = y.every((v, i) => !i || v > y[i - 1]) ? "climbs" : y.every((v, i) => !i || v < y[i - 1]) ? "falls" : "";
    return goes ? `It ${goes} ${["quickly at first, then more slowly", "at about the same rate all the way", "slowly at first, then faster and faster"][bend(s) + 1]}.` : "Follow the curve from left to right.";
  },
  change: (s) => `Watch what happens when ${plainName(s.letter)} grows.`, waves: () => "The arrows turn together, and each one draws a wave.", circuit: (s) => `Follow the current through ${s.parts.length > 1 ? `the parts, ${s.joined === "series" ? "one after another" : "side by side"}` : "the circuit"}.`,
  vectors: (s) => (s.show === "add" ? "Put the arrows tip to tail." : "An arrow shows how much, and which way."), matrix: () => "Watch where the grid goes.", sort: (s) => `Watch ${s.how} at work.`, binary: () => "Every place is worth twice as much as the one to its right.",
};
/** A formula that can be drawn, as a tree, with "= " in front filled in from the line before. */
function equation(line, before) {
  let t = String(line || "").trim().replace(/[.;]$/, "");
  if (/^[=≈]/.test(t) && before?.k === "rel") t = `${math.show(before.parts[0])} ${t}`;
  const tree = math.read(t);
  return tree && math.show(tree).length < 110 ? { tree, text: t } : null;
}

// ---------- chemistry: DAJ counts the atoms ----------
const ELEMENTS = new Set("H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu".split(" "));
const ELEMENT_NAMES = { H: "hydrogen", C: "carbon", N: "nitrogen", O: "oxygen", F: "fluorine", Na: "sodium", Mg: "magnesium", Al: "aluminum", Si: "silicon", P: "phosphorus", S: "sulfur", Cl: "chlorine", K: "potassium", Ca: "calcium", Mn: "manganese", Fe: "iron", Cu: "copper", Zn: "zinc", Br: "bromine", Ag: "silver", I: "iodine", Ba: "barium", Pb: "lead", Li: "lithium" };
/** "2 Ca(OH)2" as { n: 2, atoms: { Ca: 1, O: 2, H: 2 }, charge, parts: [[text, "" | "sub" | "sup", element]] }, or null. */
function species(raw) {
  let t = raw.normalize("NFKC").replace(/\((?:g|l|s|aq)\)\s*$/i, "").replace(/−/g, "-").trim();
  const n = Number(/^(\d+)\s*(?=[A-Z([])/.exec(t)?.[1] || 1);
  t = t.replace(/^\d+\s*(?=[A-Z([])/, "");
  let charge = 0;
  const c = /\^?\{?(\d*)([+-])\}?$/.exec(t);
  if (c) {
    const caret = t.includes("^");
    const single = /^[A-Z][a-z]?\d*[+-]$/.test(t);
    const size = caret || single ? c[1] : c[1].length > 1 ? c[1].slice(-1) : ""; // Ca2+ and SO42-, but NH4+
    charge = Number(size || 1) * (c[2] === "+" ? 1 : -1);
    t = t.slice(0, t.length - c[0].length) + (caret || single ? "" : c[1].slice(0, c[1].length - size.length));
  }
  const atoms = {};
  const parts = [];
  const stack = [{}];
  const re = /([A-Z][a-z]?)(\d*)|([([])|([)\]])(\d*)/y;
  while (re.lastIndex < t.length) {
    const m = re.exec(t);
    if (!m) return null;
    if (m[1]) {
      if (!ELEMENTS.has(m[1])) return null;
      stack.at(-1)[m[1]] = (stack.at(-1)[m[1]] || 0) + Number(m[2] || 1);
      parts.push([m[1], "", m[1]]);
      if (m[2]) parts.push([m[2], "sub", m[1]]);
    } else if (m[3]) { stack.push({}); parts.push(["(", ""]); } else {
      if (stack.length < 2) return null;
      const inside = stack.pop();
      for (const [e, k] of Object.entries(inside)) stack.at(-1)[e] = (stack.at(-1)[e] || 0) + k * Number(m[5] || 1);
      parts.push([")", ""]);
      if (m[5]) parts.push([m[5], "sub"]);
    }
  }
  if (stack.length !== 1 || !parts.length) return null;
  Object.assign(atoms, stack[0]);
  if (charge) parts.push([`${Math.abs(charge) > 1 ? Math.abs(charge) : ""}${charge > 0 ? "+" : "−"}`, "sup"]);
  return { n, atoms, charge, parts };
}
/** The smallest whole numbers in front that make both sides equal, or null when there's no single answer. */
function balance(left, right) {
  const all = [...left, ...right];
  const kinds = [...new Set(all.flatMap((s) => Object.keys(s.atoms)))];
  const rows = [...kinds.map((e) => all.map((s, i) => (s.atoms[e] || 0) * (i < left.length ? 1 : -1))), all.map((s, i) => s.charge * (i < left.length ? 1 : -1))];
  const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
  const lead = [];
  let r = 0;
  for (let col = 0; col < all.length && r < rows.length; col++) { // whole numbers only, so nothing gets rounded
    const p = rows.findIndex((x, i) => i >= r && x[col]);
    if (p < 0) continue;
    [rows[r], rows[p]] = [rows[p], rows[r]];
    for (let i = 0; i < rows.length; i++) if (i !== r && rows[i][col]) { const [a, b] = [rows[r][col], rows[i][col]]; rows[i] = rows[i].map((v, k) => v * a - rows[r][k] * b); const g = rows[i].reduce((x, y) => gcd(x, y), 0) || 1; rows[i] = rows[i].map((v) => v / g); }
    lead.push(col);
    r++;
  }
  if (lead.length !== all.length - 1) return null;
  const free = all.findIndex((_, i) => !lead.includes(i));
  let scale = 1;
  lead.forEach((col, i) => { const d = Math.abs(rows[i][col] / gcd(rows[i][col], rows[i][free])); scale = (scale * d) / gcd(scale, d); });
  const out = all.map((_, i) => (i === free ? scale : (-rows[lead.indexOf(i)][free] * scale) / rows[lead.indexOf(i)][i]));
  const g = out.reduce((x, y) => gcd(x, y), 0) || 1;
  const small = out.map((v) => v / g);
  return small.every((v) => Number.isInteger(v) && v > 0 && v < 100) ? small : null;
}
const isBalanced = (left, right) => { const total = (side) => { const t = { charge: 0 }; for (const s of side) { t.charge += s.n * s.charge; for (const [e, k] of Object.entries(s.atoms)) t[e] = (t[e] || 0) + s.n * k; } return t; }; const [a, b] = [total(left), total(right)]; return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((e) => (a[e] || 0) === (b[e] || 0)); };
/** A chemical equation, balanced and counted. Things like "light" stay, but aren't counted. */
function reaction(text, names, count) {
  const sides = String(text || "").split(/\s*(?:-+>|→|⟶|⇌|<=>|<->|=)\s*/);
  if (sides.length !== 2) return null;
  const read = (side) => side.split(/\s\+\s/.test(side) ? /\s+\+\s+/ : /\+/).map((x) => x.trim()).filter(Boolean).map((x) => species(x) || (/^[A-Za-z][A-Za-z -]{2,22}$/.test(x) ? { word: x } : null));
  const [left, right] = sides.map(read);
  if (![left, right].every((s) => s.length && s.length < 5 && s.every(Boolean))) return null;
  const real = (side) => side.filter((s) => s.atoms);
  const show = (s) => ({ ...(s.word ? { word: s.word } : { n: s.n, parts: s.parts, atoms: s.atoms }), name: s.word ? "" : names.get(s.parts.map((p) => p[0]).join("")) || "" });
  if (!real(left).length && !real(right).length) return { left: left.map(show), right: right.map(show), atoms: [] }; // an equation in words
  if (!real(left).length || !real(right).length) return null;
  if (!isBalanced(real(left), real(right))) {
    const n = balance(real(left), real(right));
    if (!n) return null;
    [...real(left), ...real(right)].forEach((s, i) => { s.n = n[i]; });
    count.worked++;
  } else count.right++;
  const atoms = [...new Set(real(left).flatMap((s) => Object.keys(s.atoms)))].map((e) => ({ e, n: real(left).reduce((t, s) => t + s.n * (s.atoms[e] || 0), 0) }));
  const words = atoms.map((a) => `${a.n} ${ELEMENT_NAMES[a.e] || a.e}`);
  return { left: left.map(show), right: right.map(show), atoms, adds: `Count the atoms: ${words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]} on each side.` };
}

const CHECK = {
  points: (s, { all }) => { const points = all(s.points, 100); return points.length > 1 ? { points: points.slice(0, 4) } : null; },
  steps: (s, { all }) => {
    const steps = all(s.steps, 70).map((x) => x.replace(/^(step\s*)?\d+[.):]\s*/i, ""));
    const again = /\b(again|repeat|cycle|loop|over and over|back to|starts? over|until|keeps? (going|doing|cutting)|never stops?)\b/i.test(`${steps.join(" ")} ${s.say} ${s.heading}`); // small AIs say "loop" to nearly everything
    return steps.length > 2 ? { steps: steps.slice(0, 6), loop: !!s.loop && again } : null;
  },
  timeline(s, { clean, words }) {
    const seen = new Set();
    const events = (Array.isArray(s.events) ? s.events : []).map((e) => ({ when: clean(e?.when, 28), what: clean(e?.what, 90).replace(/[.]$/, "") })).filter((e) => e.what && /\d/.test(e.when) && words.includes(e.when.toLowerCase()) && !seen.has(e.what) && seen.add(e.what)); // only dates that are in the files
    const year = (e) => Number(e.when.match(YEAR)?.[0] || NaN);
    if (events.every((e) => year(e))) events.sort((a, b) => year(a) - year(b));
    return events.length > 2 ? { events: events.slice(0, 6) } : null;
  },
  bars(s, { clean, words }) {
    const inside = new Set((words.replace(/(\d),(?=\d{3}\b)/g, "$1").match(/\d+(?:\.\d+)?/g) || []).map(Number));
    const bars = (Array.isArray(s.bars) ? s.bars : []).map((b) => ({ label: clean(b?.label, 40), value: b?.value })).filter((b) => b.label && finite(b.value) && b.value > 0 && inside.has(b.value)).slice(0, 6);
    if (bars.length < 2) return null;
    const unit = cleanUnit(s.unit);
    const most = bars.reduce((a, b) => (b.value > a.value ? b : a));
    return { bars, unit, adds: bars.filter((b) => b.value === most.value).length > 1 ? "" : `${most.label} is the biggest, at ${math.withUnit(most.value, unit)}.` };
  },
  reaction: (s, { clean, count }) => reaction(clean(s.equation, 160), new Map((Array.isArray(s.names) ? s.names : []).map((x) => [clean(x?.formula, 20).normalize("NFKC").replace(/^\d+\s*(?=[A-Z])/, "").replace(/\s/g, ""), clean(x?.name, 34)])), count),

  compare: (s, { all, clean }) => { const side = (x) => ({ name: clean(x?.name, 40), points: all(x?.points, 90).slice(0, 4) }); const [left, right] = [side(s.left), side(s.right)]; return left.name && right.name && left.points.length && right.points.length ? { left, right } : null; },
  formula(s, { clean }) {
    const e = equation(s.formula);
    if (!e || e.tree.k !== "rel" || e.tree.parts.every((p) => p.k === "var" || p.k === "app")) return null; // "y = N(t)" says nothing
    const has = new Set(JSON.stringify(e.tree).match(/"id":"[^"]+"/g)?.map((x) => x.slice(6, -1)));
    const seen = new Set();
    const letters = (Array.isArray(s.letters) ? s.letters : []).map((l) => ({ id: idOf(clean(l?.letter, 16)), letter: clean(l?.letter, 16), means: clean(l?.means, 80).replace(/[.]$/, "") })).filter((l) => l.id && !/^(pi|e)$/.test(l.id) && l.means && has.has(l.id) && !seen.has(l.id) && seen.add(l.id));
    return { formula: e.text, letters: letters.slice(0, 5) };
  },
  solve(s, { clean, count }) {
    const lines = [];
    for (const l of Array.isArray(s.lines) ? s.lines : []) {
      const e = equation(l?.line, lines.at(-1)?.tree);
      if (!e || e.tree.k !== "rel") continue;
      const before = lines.at(-1);
      if (before && math.show(before.tree) === math.show(e.tree)) continue;
      let step = before ? math.follows(before.tree, e.tree) : "start";
      const put = before && step !== "right" ? math.putIn(before.tree, e.tree) : null; // "f = 1/(2 pi R C)", then the same with the numbers
      if (put) step = "right";
      if (step === "wrong") { count.dropped++; continue; } // the next line may still follow from the last right one
      if (step === "right") count.right++;
      lines.push({ tree: e.tree, line: e.text, why: before ? clean(l.why, 60).replace(/[.]$/, "") || (put ? `Put in ${Object.entries(put).map(([id, v]) => `${plainName(id)} = ${math.nice(v)}`).join(" and ")}` : "") : "", ok: step === "right" });
    }
    return lines.length > 1 ? { lines: lines.slice(0, 5).map(({ tree, ...l }) => l) } : null;
  },
  numbers(s, { clean, count, written }) {
    const e = equation(s.formula);
    if (!e || e.tree.k !== "rel" || e.tree.signs[0] !== "=") return null;
    const values = [];
    const env = {};
    for (const v of Array.isArray(s.values) ? s.values : []) {
      const id = idOf(clean(v?.letter, 16));
      const unit = cleanUnit(v?.unit);
      const size = unit ? sizeOf(unit) : 1;
      if (!id || !finite(v?.value) || env[id] !== undefined) continue;
      env[id] = v.value * (size ?? 1);
      const right = slipped(env[id], unit, written);
      if (right) { env[id] = right.plain; count.fixed++; }
      values.push({ id, letter: clean(v.letter, 16), value: right?.value ?? v.value, unit: right?.unit ?? unit, plain: env[id] });
    }
    const [left, right] = [e.tree.parts[0], e.tree.parts[1]];
    const missing = [...math.names(e.tree)].filter((id) => env[id] === undefined);
    // The letter to find: the one without a value, or the one the formula starts with.
    const find = missing.length === 1 ? missing[0] : missing.length === 0 ? idOf(math.show(left)) : "";
    if (!find || !values.length) return null;
    delete env[find];
    const answer = math.solve(left, right, find, env);
    if (!Number.isFinite(answer)) return null;
    const alone = idOf(math.show(left)) === find;
    const unit = alone ? answerUnit(right, find, values, cleanUnit(s.unit)) : cleanUnit(s.unit);
    const size = unit ? sizeOf(unit) : 1;
    if (unit && size === null && values.some((v) => v.unit)) return null; // a unit DAJ can't convert to
    count.worked++;
    const name = find.replace(/_.*/, "");
    return { formula: e.text, values: values.filter((v) => v.id !== find).slice(0, 5), find, unit, answer: answer / (size || 1), adds: `That comes to ${math.withUnit(answer / (size || 1), unit)}.`, name };
  },
  graph(s, { clean }) {
    const f = curve(s.formula);
    if (!f || f.tree.k === "var" || f.tree.k === "app") return null;
    const [from, to] = range(s.from, s.to);
    const x = f.letters.length === 1 ? f.letters[0] : f.runs;
    const env = f.letters.length === 1 ? {} : ones(f.letters, [x], from, to);
    if (!x || !env || !drawable(f.tree, x, from, to, env)) return null;
    let at = finite(s.at) ? Math.min(to, Math.max(from, s.at)) : (from + to) / 2;
    let show = ["draw", "point", "slope", "area"].includes(s.show) ? s.show : "draw";
    if (show === "area" && at === from) at = to;
    if (show === "slope" && (at === from || at === to)) at = from + (to - from) * 0.4;
    const y = math.value(f.tree, { ...env, [x]: at });
    if (show !== "draw" && !Number.isFinite(y)) show = "draw";
    const v = (n) => math.nice(n, 3);
    let adds = "";
    if (show === "point" && (y || at)) adds = `At ${v(at)}, the curve is at ${v(y)}.`;
    if (show === "slope") adds = `At ${v(at)}, the slope is ${v(slope(f.tree, x, at, env))}.`;
    if (show === "area") { const a = math.integral((n) => math.value(f.tree, { ...env, [x]: n }), from, at); if (Number.isFinite(a)) adds = `The area up to ${v(at)} is ${v(a)}.`; else show = "draw"; }
    return { formula: f.text, x, ...(Object.keys(env).length ? { env } : {}), from, to, across: axis(clean(s.across, 34)), up: axis(clean(s.up, 34)), show, at, adds };
  },
  change(s, { clean }) {
    const f = curve(s.formula);
    const letter = idOf(clean(s.letter, 10));
    if (!f || f.letters.length < 2 || !f.letters.includes(letter)) return null;
    const x = f.letters.length === 2 ? f.letters.find((l) => l !== letter) : f.runs;
    const [from, to] = range(s.from, s.to);
    const env = f.letters.length === 2 ? {} : ones(f.letters, [x, letter], from, to);
    if (!x || x === letter || !env) return null;
    const [low, high] = range(s.low, s.high);
    if (![low, (low + high) / 2, high].every((v) => drawable(f.tree, x, from, to, { ...env, [letter]: v }))) return null;
    return { formula: f.text, x, ...(Object.keys(env).length ? { env } : {}), letter, low, high, from, to, across: axis(clean(s.across, 34)), up: axis(clean(s.up, 34)) };
  },
  waves(s, { clean }) {
    const waves = (Array.isArray(s.waves) ? s.waves : []).filter((w) => finite(w?.size, w?.angle) && w.size > 0).slice(0, 3).map((w) => ({ name: clean(w.name, 24) || "Wave", size: w.size, angle: turn(w.angle) }));
    if (!waves.length) return null;
    const [a, b] = waves;
    const gap = b ? turn(a.angle - b.angle) : 0;
    const adds = !b ? "" : Math.abs(gap) < 0.05 ? `${a.name} and ${b.name.toLowerCase()} are in step.` : `${gap > 0 ? a.name : b.name} is ahead by ${math.nice(Math.abs(gap), 4)} degrees.`;
    return { waves, unit: cleanUnit(s.unit), adds };
  },
  circuit(s, { clean, count, written }) {
    const joined = s.joined === "parallel" ? "parallel" : "series";
    const parts = (Array.isArray(s.parts) ? s.parts : []).filter((p) => PARTS.includes(p?.kind)).slice(0, 4).map((p) => { const unit = cleanUnit(p.unit); const size = unit ? sizeOf(unit) : 1; const part = { kind: p.kind, name: clean(p.name, 10) || p.kind, value: finite(p.value) && p.value > 0 && size ? p.value : 0, unit, plain: finite(p.value) && size ? p.value * size : 0 }; const right = slipped(part.plain, unit, written); if (right) { count.fixed++; Object.assign(part, { value: right.value, unit: right.unit, plain: right.plain }); } return part; });
    if (!parts.length || !finite(s.volts) || s.volts <= 0 || s.volts > 1e6) return null;
    const volts = s.volts;
    const out = { volts, joined, parts };
    const only = (kinds) => parts.every((p) => kinds.includes(p.kind));
    if (only(["resistor", "lamp"]) && parts.every((p) => p.plain > 0)) {
      count.worked++;
      const total = joined === "series" ? parts.reduce((t, p) => t + p.plain, 0) : 1 / parts.reduce((t, p) => t + 1 / p.plain, 0);
      out.total = total;
      out.amps = volts / total;
      for (const p of parts) { p.volts = joined === "series" ? out.amps * p.plain : volts; p.amps = joined === "series" ? out.amps : volts / p.plain; }
      out.adds = joined === "series" ? `The current is ${math.withUnit(out.amps, "A", 3)}${parts.length > 1 ? `, and ${parts[0].name} takes ${math.withUnit(parts[0].volts, "V", 3)}` : ""}.` : `Together they draw ${math.withUnit(out.amps, "A", 3)}.`;
    } else if (joined === "series" && parts.length === 2 && parts.some((p) => p.kind === "resistor" && p.plain > 0) && parts.some((p) => /capacitor|inductor/.test(p.kind) && p.plain > 0)) {
      count.worked++;
      const r = parts.find((p) => p.kind === "resistor").plain;
      const other = parts.find((p) => p.kind !== "resistor");
      out.tau = other.kind === "capacitor" ? r * other.plain : other.plain / r;
      out.adds = `The time constant is ${math.withUnit(out.tau, "s", 3)}.`;
    }
    return out;
  },
  vectors(s, { clean }) {
    const vectors = (Array.isArray(s.vectors) ? s.vectors : []).filter((v) => finite(v?.x, v?.y) && (v.x || v.y)).slice(0, 3).map((v) => ({ name: clean(v.name, 20), x: v.x, y: v.y }));
    if (!vectors.length) return null;
    const show = s.show === "add" && vectors.length > 1 ? "add" : "show";
    const [x, y] = [vectors.reduce((t, v) => t + v.x, 0), vectors.reduce((t, v) => t + v.y, 0)];
    const unit = cleanUnit(s.unit);
    return { vectors, show, unit, adds: show === "add" ? `Together they make ${math.withUnit(Math.hypot(x, y), unit, 3)}.` : `${vectors[0].name || "Its length"} is ${math.withUnit(Math.hypot(vectors[0].x, vectors[0].y), unit, 3)} long.` };
  },
  matrix(s) {
    const [a, b, c, d] = [s.a, s.b, s.c, s.d];
    if (!finite(a, b, c, d) || Math.max(...[a, b, c, d].map(Math.abs)) > 6) return null;
    const det = a * d - b * c;
    return { a, b, c, d, adds: Math.abs(det) < 1e-9 ? "The whole grid falls onto a line, so there is no way back." : `Every area gets ${math.nice(Math.abs(det), 3)} times as big${det < 0 ? ", and the grid flips over" : ""}.` };
  },
  sort(s) {
    let values = (Array.isArray(s.values) ? s.values : []).filter((v) => finite(v) && Math.abs(v) < 1000).slice(0, 8);
    if (values.length < 4 || !SORTS.includes(s.how)) return null;
    const search = / search$/.test(s.how);
    if (s.how === "binary search") values = [...new Set(values)].sort((a, b) => a - b);
    if (values.length < 4) return null;
    return { how: s.how, values, target: search ? (finite(s.target) && values.includes(s.target) ? s.target : values[Math.floor(values.length * 0.7)]) : 0 };
  },
  binary(s) { return Number.isInteger(s.number) && s.number > 0 && s.number < 256 ? { number: s.number, adds: `${s.number} is ${s.number.toString(2).split("").join(" ")} in binary, and ${s.number.toString(16).toUpperCase().split("").join(" ")} in hex.` } : null; },
};
const axis = (name) => (/[{}[\]=;]|^[^A-Za-zΑ-ω]*$/.test(name) ? "" : name); // "{x=0},{x=1}" is no name
const turn = (a) => { let t = a % 360; if (t > 180) t -= 360; if (t <= -180) t += 360; return Number(t.toFixed(4)); };
const range = (a, b) => { let [lo, hi] = [finite(a) ? a : 0, finite(b) ? b : 10]; if (lo > hi) [lo, hi] = [hi, lo]; if (lo === hi) hi = lo + (Math.abs(lo) || 10); return [lo, hi]; };
const plainName = (id) => { const [a, ...b] = id.split("_"); return (math.GREEK[a] || a) + b.join(""); }; // "F_x" as Fx, "tau" as τ
/** The right side of "y = ..." with the letters it needs. `runs` is the one along the bottom: t in "v(t) = ...", else x or t. */
function curve(formula) {
  let tree = math.read(formula);
  let runs = "";
  if (tree?.k === "rel") { const [left] = tree.parts; if (left.k === "app" && left.a.length === 1 && left.a[0].k === "var") runs = left.a[0].id; tree = tree.signs.length === 1 ? tree.parts[1] : null; }
  if (!tree) return null;
  const letters = [...math.names(tree)];
  return { tree, text: math.show(tree), letters, runs: runs || ["x", "t"].find((l) => letters.includes(l)) || "" };
}
/** v(t) = V(1 - e^(-t/tau)) has no numbers for V and tau. With 1 for both, the picture shows its shape, counted in V and tau. That only
 *  makes sense when the range is counted that way too. */
const ones = (letters, but, from, to) => (letters.length - but.length > 3 || to - from < 1 || to - from > 20 || !but.every((l) => letters.includes(l)) ? null : Object.fromEntries(letters.filter((l) => !but.includes(l)).map((l) => [l, 1])));
function slope(tree, x, at, env = {}) { const h = Math.max(1e-5, Math.abs(at) * 1e-5); return (math.value(tree, { ...env, [x]: at + h }) - math.value(tree, { ...env, [x]: at - h })) / (2 * h); }
/** Can this be drawn? Most of it has to be a number, it can't shoot off to infinity everywhere, and it has to be light, because the page works
 *  it out again for every picture. */
const drawable = (tree, x, from, to, env = {}) => math.within(1e5, () => {
  let good = 0;
  for (let i = 0; i <= 80; i++) { const y = math.value(tree, { ...env, [x]: from + ((to - from) * i) / 80 }); if (Number.isFinite(y) && Math.abs(y) < 1e15) good++; }
  return good > 48;
});
/** Formulas written in the class's own files, so a scene can say where its formula stands. */
function inFiles(files) {
  const found = [];
  for (const f of files) for (const m of String(f.text).matchAll(/(?<![\w=])([A-Za-zα-ωΑ-Ω][\w]{0,8}(?:\([a-zω]\))?)\s*=\s*([^=;\n]{2,70})/g)) {
    if (found.length > 400) return found;
    const tree = math.read(`${m[1]} = ${m[2].replace(/[.,:]\s.*$|[.,:]$/, "").trim()}`);
    if (tree?.k === "rel" && math.names(tree).size > 1) found.push({ tree, key: [...math.names(tree)].sort().join(), name: f.name });
  }
  return found;
}

const MATH = /^(numbers|graph|change|circuit|waves|vectors|matrix|binary)$/; // scenes where DAJ does the math
/** The script, with every number checked. `clean` comes from studio.js. Null when too little of it can be used. */
const tidy = (...a) => math.within(4e7, () => check(...a));
function check(d, clean, files = []) {
  if (!d || typeof d !== "object") return null;
  const count = { right: 0, dropped: 0, worked: 0, fixed: 0 };
  const written = files.flatMap((f) => numbersIn(String(f.text))).flatMap((n) => { const u = n.unit && grade.unit(n.unit); return u ? [{ value: n.v, unit: cleanUnit(n.unit), plain: n.v * u.size, dims: u.dims }] : []; }); // "10 nF"
  const all = (v, max) => (Array.isArray(v) ? v : []).map((x) => clean(x, max).replace(/^[-•*]\s*/, "").replace(/[.]$/, "")).filter(Boolean);
  const formulas = inFiles(files);
  const words = files.map((f) => f.text).join("\n").toLowerCase();
  const shown = new Set();
  const plain = (formula) => { const tree = math.read(String(formula || "")); return tree ? math.show(tree) : ""; };
  const coming = new Set((Array.isArray(d.scenes) ? d.scenes : []).filter((s) => /^(formula|numbers)$/.test(s?.picture)).map((s) => plain(s.formula)).filter(Boolean));
  const list = [];
  for (let s of Array.isArray(d.scenes) ? d.scenes : []) {
    const heading = clean(s?.heading, 70).replace(/[.:]$/, "");
    let say = clean(s?.say, 700);
    if (say.split(" ").length < 3) say = "";
    if (s?.picture === "binary" && /binary search/i.test(`${heading} ${say}`)) s = { ...s, picture: "sort", how: "binary search", values: [3, 8, 12, 19, 27, 34, 41], target: 34 }; // not the same thing
    if (!heading || !CHECK[s.picture]) continue;
    if (s.picture === "points" && list.length > 2 && d.scenes.at(-1)?.heading === s.heading && d.remember?.length && /remember|recap|summary|sum(ming)? up|takeaway|key points/i.test(heading)) continue; // the last page does that
    let made = null;
    let picture = s.picture;
    const eq = s.formula || s.lines?.[0]?.line;
    if (/->|→|⇌/.test(eq || "") && !/\blim/i.test(eq)) { made = CHECK.reaction({ equation: eq, names: (Array.isArray(s.letters) ? s.letters : []).map((l) => ({ formula: l?.letter, name: l?.means })) }, { clean, count }); picture = "reaction"; if (!made) continue; }
    try { made ||= CHECK[picture](s, { clean, all, count, words, written }); } catch { /* the picture can't be used */ }
    const same = made && JSON.stringify([picture, { ...made, adds: "" }]);
    if (shown.has(same)) { made = null; picture = "points"; } // the same picture again says nothing new
    shown.add(same);
    if (!made && /^(numbers|solve|graph|change)$/.test(picture)) { // the formula itself may still be fine
      made = CHECK.formula({ formula: eq, letters: [] }, { clean });
      if (made && (shown.has(made.formula) || (s.picture !== "numbers" && coming.has(plain(made.formula))))) made = null; // another scene has it
      picture = "formula";
    }
    if (made?.formula) shown.add(made.formula);
    if (made && MATH.test(picture)) { // DAJ says the results itself, so the AI may only repeat what it put in
      const { known, sized } = allowed({ picture, ...made });
      const results = numbersIn(made.adds || "").map((n) => n.base);
      say = honest(say, [...known, ...results], [...sized, ...results]);
      if (picture === "graph") say = fits(say, made);
      const told = numbersIn(say).map((n) => n.base);
      if (results.length && results.every((v) => told.some((n) => near(n, v)))) made.told = true; // the AI got it right, so DAJ doesn't say it again
    }
    if (!made) { // no picture, but the words can stay
      made = { points: say.split(/(?<=[.!?])\s+/).map((x) => x.replace(/[.]$/, "")).filter((x) => x.length > 8 && x.length < 120).slice(0, 3) };
      picture = "points";
    }
    if (picture === "formula" || picture === "numbers") {
      const tree = math.read(made.formula);
      const key = [...math.names(tree)].sort().join();
      made.from = formulas.find((k) => k.key === key && math.follows(k.tree, tree) === "right")?.name;
      if (!made.from) delete made.from;
    }
    made.say = say;
    list.push({ picture, heading, ...made });
  }
  // The words of the other scenes: a number has to be in the files, in a scene DAJ worked out, or be one everybody knows.
  const sure = list.filter((s) => !/^(points|steps|compare)$/.test(s.picture)).map((s) => ({ ...allowed(s), adds: s.adds || "" }));
  const from = (sized) => [9.8, 9.81, ...files.flatMap((f) => numbersOf(String(f.text), sized)), ...sure.flatMap((x) => [...x[sized ? "sized" : "known"], ...numbersOf(x.adds, sized)])].filter(Number.isFinite);
  const [known, sized] = [from(false), from(true)];
  const good = (t) => vouched(t, known, false, sized);
  const scenes = [];
  for (const s of list) {
    if (!MATH.test(s.picture)) s.say = keepWhere(s.say, good);
    if (s.picture === "points" && (s.points = s.points.filter(good)).length < 2) continue;
    if (s.picture === "steps" && !s.steps.every(good)) continue;
    if (s.picture === "compare") { for (const side of [s.left, s.right]) side.points = side.points.filter(good); if (!s.left.points.length || !s.right.points.length) continue; }
    const { told, ...scene } = s;
    scenes.push({ ...scene, say: [s.say || PLAIN[s.picture](s), told ? "" : s.adds].filter(Boolean).join(" ") });
  }
  const remember = all(d.remember, 130).filter(good).slice(0, 3);
  if (scenes.length < 3) return null;
  return { title: clean(d.title, 90) || scenes[0].heading, question: clean(d.question, 170), scenes, remember, checked: count };
}

/** The script as text, for Word and PDF. */
function asMarkdown(d) {
  const term = (x) => (x.word ? x.word : `${x.n > 1 ? `${x.n} ` : ""}${x.parts.map((p) => p[0]).join("")}`);
  const lines = { timeline: (s) => s.events.map((e) => `- **${e.when}**: ${e.what}`), bars: (s) => s.bars.map((b) => `- ${b.label}: ${math.withUnit(b.value, s.unit)}`), reaction: (s) => [`**${s.left.map(term).join(" + ")} → ${s.right.map(term).join(" + ")}**`, ...(s.atoms.length ? ["", `Atoms on each side: ${s.atoms.map((a) => `${a.n} ${a.e}`).join(", ")}`] : [])], points: (s) => s.points.map((p) => `- ${p}`), steps: (s) => s.steps.map((p, i) => `${i + 1}. ${p}`), compare: (s) => [s.left, s.right].flatMap((x) => [`**${x.name}**`, "", ...x.points.map((p) => `- ${p}`), ""]), formula: (s) => [`**${s.formula}**`, "", ...s.letters.map((l) => `- ${l.letter}: ${l.means}`)], solve: (s) => s.lines.map((l) => `- ${l.line}${l.why ? ` (${l.why})` : ""}`), numbers: (s) => [`**${s.formula}**`, "", ...s.values.map((v) => `- ${v.letter} = ${math.withUnit(v.value, v.unit)}`), `- Answer: **${math.withUnit(s.answer, s.unit)}**`], graph: (s) => [`Graph: y = ${s.formula}, from ${s.from} to ${s.to}`], change: (s) => [`Graph: y = ${s.formula}, with ${s.letter} from ${s.low} to ${s.high}`], waves: (s) => s.waves.map((w) => `- ${w.name}: ${math.withUnit(w.size, s.unit)} at ${w.angle}°`), circuit: (s) => [`${s.volts} V, in ${s.joined}:`, "", ...s.parts.map((p) => `- ${p.name} (${p.kind})${p.value ? `: ${math.withUnit(p.value, p.unit)}` : ""}`)], vectors: (s) => s.vectors.map((v) => `- ${v.name || "Arrow"}: (${v.x}, ${v.y})`), matrix: (s) => [`Matrix: ${s.a}, ${s.b} / ${s.c}, ${s.d}`], sort: (s) => [`${s.how}: ${s.values.join(", ")}`], binary: (s) => [`${s.number} = ${s.number.toString(2)} in binary`] };
  return `${d.question ? `*${d.question}*\n\n` : ""}${d.scenes.map((s) => `## ${s.heading}\n\n${lines[s.picture](s).join("\n")}\n\n${s.say}`).join("\n\n")}${d.remember.length ? `\n\n## Remember\n\n${d.remember.map((r) => `- ${r}`).join("\n")}` : ""}`;
}

module.exports = { ask, formFor, tidy, asMarkdown, picturesFor, honest, vouched, slope, reaction, cleanUnit, answerUnit, PICTURES, PLAIN };
