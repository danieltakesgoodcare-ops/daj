// The animated explainer: the AI only writes a script, so everything with a number in it is checked here before anybody sees it.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const math = require("../public/explain-math");
const { tidy, ask, formFor, asMarkdown, picturesFor, reaction, cleanUnit, honest, vouched, PICTURES, PLAIN } = require("../explain");
const { captions, run, quiet } = require("../public/explain");
const { mp4 } = require("../public/film");
const { breaks, clock } = require("../public/explain-play");
const { createStudio } = require("../studio");

const clean = (v, max = 4000) => String(v ?? "").trim().slice(0, max);
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-6 + 1e-9, `${what}: ${a} isn't ${b}`);
const points = (heading) => ({ picture: "points", heading, say: "Some words here. And some more there.", points: ["One thing", "Another thing"] });
/** One scene, checked, with two plain ones around it. */
const scene = (s, files = []) => { const d = tidy({ title: "T", question: "Q", remember: [], scenes: [points("First"), { heading: "Mine", say: "Look at this.", ...s }, points("Last"), { ...points("More"), points: ["Three", "Four"] }] }, clean, files); return { ...d.scenes.find((x) => x.heading === "Mine"), checked: d.checked }; };

test("formulas are read the way people write them", () => {
  const v = (t, env) => math.value(math.read(t), env);
  near(v("1/(2*pi*R*C)", { R: 10000, C: 1e-7 }), 159.15494309, "cutoff");
  near(v("V_in * R2/(R1 + R2)", { V_in: 10, R_1: 1000, R_2: 3000 }), 7.5, "divider");
  near(v("-x^2", { x: 3 }), -9, "minus before a power");
  near(v("sqrt(3^2 + 4^2)", {}), 5, "root");
  near(v("sin(pi/6)", {}), 0.5, "sine");
  near(v("lim h->0 ((3+h)^2 - 9)/h", {}), 6, "limit");
  assert.ok(Number.isNaN(v("lim x->0 1/x", {})), "no limit");
  near(v("f'(x) = 2*x".split("=")[1], { x: 4 }), 8, "derivative");
  for (const bad of ["", "((", "x +", "the force of the wind", "n times x to the power of n minus 1"]) assert.equal(math.read(bad), null, bad);
});

test("a step is right, wrong, or unknown, and numbers can be put in for letters", () => {
  assert.equal(math.follows("2*x + 6 = 10", "2*x = 4"), "right");
  assert.equal(math.follows("2*x + 6 = 10", "2*x = 16"), "wrong");
  assert.equal(math.follows("V = I*R", "I = V/R"), "right");
  assert.equal(math.follows("V = I*R", "I = R/V"), "wrong");
  assert.equal(math.follows("V = I*R", "P = V*I"), "unknown");
  assert.deepEqual(math.putIn("F = sqrt(F_x^2 + F_y^2)", "F = sqrt(50^2 + 40^2)"), { F_x: 50, F_y: 40 });
  assert.deepEqual(math.putIn("y = m*x + b", "y = 2*x - 3"), { m: 2, b: -3 });
  assert.deepEqual(math.putIn("f(x) = x^2", "f(3) = 9"), { x: 3 });
  for (const [a, b] of [["f(x) = x^2", "f(3) = 6"], ["f(x) = x^2", "g(3) = 9"], ["V = I*R", "V = 0.5 + 10"], ["A = pi*r^2", "A = pi*3*2"]]) assert.equal(math.putIn(a, b), null, b);
});

test("DAJ works answers out itself, whatever the AI claims", () => {
  const s = scene({ picture: "numbers", formula: "f_c = 1/(2*pi*R*C)", values: [{ letter: "R", value: 10, unit: "kilohms" }, { letter: "C", value: 100, unit: "nF" }], unit: "hertz", say: "Put the numbers in. The cutoff is 5000 hertz." });
  near(s.answer, 159.15494309, "answer");
  assert.equal(s.say, "Put the numbers in. That comes to 159.2 Hz."); // the AI's own answer is gone
  assert.equal(s.checked.worked, 1);
  const c = scene({ picture: "circuit", volts: 5, joined: "series", parts: [{ kind: "resistor", name: "R1", value: 1, unit: "kΩ" }, { kind: "resistor", name: "R2", value: 4, unit: "kΩ" }] });
  near(c.amps, 0.001, "current");
  assert.match(c.say, /The current is 1 mA, and R1 takes 1 V\.$/);
  const v = scene({ picture: "vectors", show: "add", unit: "newtons", vectors: [{ name: "a", x: 40, y: 10 }, { name: "b", x: 10, y: 30 }] });
  assert.match(v.say, /Together they make 64 N\.$/);
});

test("wrong lines leave a solution, right ones stay", () => {
  const s = scene({ picture: "solve", lines: [{ line: "2*x + 6 = 10", why: "" }, { line: "2*x = 16", why: "wrong" }, { line: "2*x = 4", why: "take 6 away" }, { line: "x = 2", why: "halve it" }] });
  assert.deepEqual(s.lines.map((l) => l.line), ["2*x + 6 = 10", "2*x = 4", "x = 2"]);
  assert.ok(s.lines.slice(1).every((l) => l.ok));
  assert.deepEqual([s.checked.right, s.checked.dropped], [2, 1]);
  const put = scene({ picture: "solve", lines: [{ line: "f'(x) = n*x^(n-1)" }, { line: "f'(x) = 2*x^(2-1)", why: "" }, { line: "f'(x) = 2x", why: "tidy up" }] });
  assert.deepEqual(put.lines.map((l) => l.why), ["", "Put in n = 2", "tidy up"]);
});

test("a graph with letters shows its shape, or falls back to the formula", () => {
  const curve = { picture: "graph", formula: "v(t) = V*(1 - exp(-t/tau))", show: "point", at: 1 };
  const s = scene({ ...curve, from: 0, to: 5 });
  assert.deepEqual([s.picture, s.x, s.env], ["graph", "t", { V: 1, tau: 1 }]);
  assert.match(s.say, /0\.632/);
  assert.equal(scene({ ...curve, from: 0, to: 0.005 }).picture, "formula"); // a range in seconds says nothing about V = 1 and tau = 1
  assert.equal(scene({ picture: "graph", formula: "V_in", from: 0, to: 5 }).picture !== "graph", true); // a lone letter is no curve
  const area = scene({ picture: "graph", formula: "y = x^2", from: 0, to: 3, show: "area", at: 3 });
  assert.match(area.say, /The area up to 3 is 9\.$/);
});

test("dates and amounts have to stand in the class's files", () => {
  const files = [{ name: "notes.txt", text: "The Civil War ended in 1865. The railroad was finished on May 10, 1869. In 1886 workers went on strike. Coal made 675 TWh, wind 425 TWh." }];
  const t = scene({ picture: "timeline", events: [{ when: "1886", what: "A strike" }, { when: "1865", what: "The war ends" }, { when: "May 10, 1869", what: "The railroad" }, { when: "1901", what: "Made up" }] }, files);
  assert.deepEqual(t.events.map((e) => e.when), ["1865", "May 10, 1869", "1886"]);
  const b = scene({ picture: "bars", unit: "TWh", bars: [{ label: "Coal", value: 675 }, { label: "Wind", value: 425 }, { label: "Made up", value: 9999 }] }, files);
  assert.deepEqual(b.bars.map((x) => x.label), ["Coal", "Wind"]);
  assert.match(b.say, /Coal is the biggest, at 675 TWh\.$/);
});

test("chemistry is balanced and counted, or left out", () => {
  const show = (t) => { const count = { right: 0, worked: 0 }; const r = reaction(t, new Map(), count); return r && `${[r.left, r.right].map((s) => s.map((x) => x.word || `${x.n > 1 ? x.n : ""}${x.parts.map((p) => p[0]).join("")}`).join(" + ")).join(" -> ")} ${count.right}${count.worked}`; };
  assert.equal(show("C3H8 + O2 -> CO2 + H2O"), "C3H8 + 5O2 -> 3CO2 + 4H2O 01");
  assert.equal(show("2 H2 + O2 -> 2 H2O"), "2H2 + O2 -> 2H2O 10");
  assert.equal(show("KMnO4 + HCl -> KCl + MnCl2 + H2O + Cl2"), "2KMnO4 + 16HCl -> 2KCl + 2MnCl2 + 8H2O + 5Cl2 01");
  assert.equal(show("Ag+ + Cl- -> AgCl"), "Ag+ + Cl− -> AgCl 10");
  assert.equal(show("6 CO2 + 6 H2O + light -> C6H12O6 + 6 O2"), "6CO2 + 6H2O + light -> C6H12O6 + 6O2 10");
  for (const bad of ["H2 -> O2", "Xx2 + O2 -> XxO", "C + O2", "a -> b -> c", ""]) assert.equal(show(bad), null, bad);
});

test("units become signs", () => {
  for (const [a, b] of [["kilohms", "kΩ"], ["ohm", "Ω"], ["meters per second squared", "m/s²"], ["none", ""], ["microfarads", "μF"], ["Hz", "Hz"], ["percent", "%"]]) assert.equal(cleanUnit(a), b, a);
});

test("whatever the AI sends, a script is drawable or refused", () => {
  assert.equal(tidy(null, clean), null);
  assert.equal(tidy({ scenes: "no" }, clean), null);
  assert.equal(tidy({ title: "T", scenes: [points("a"), { picture: "dragon", heading: "x", say: "y" }] }, clean), null);
  const junk = [undefined, null, 5, "x", [], {}, [null], [{}], { x: 1 }, NaN, "∞", "<script>alert(1)</script>"];
  for (const picture of Object.keys(PICTURES)) for (const j of junk) {
    const odd = Object.fromEntries(["points", "steps", "events", "bars", "equation", "names", "left", "right", "formula", "letters", "lines", "values", "unit", "from", "to", "at", "show", "letter", "low", "high", "waves", "volts", "parts", "joined", "vectors", "a", "b", "c", "d", "how", "target", "number"].map((k) => [k, j]));
    assert.doesNotThrow(() => tidy({ title: j, question: j, remember: j, scenes: [points("a"), { picture, heading: "h", say: j, ...odd }, points("b"), points("c")] }, clean, []), `${picture} with ${JSON.stringify(j)}`);
  }
});

test("the AI may only ask for pictures DAJ can draw, and chemistry only in a chemistry class", () => {
  for (const n of [0, 1, 2]) for (const words of ["", "CO2 and H2O react in a chemical reaction in 1901, 1914 and 1939", "force and velocity 1 2 3 4 5 6 7 8"]) {
    const form = formFor(n, words);
    const kinds = JSON.stringify(form);
    for (const k of picturesFor(words)) assert.ok(kinds.includes(`"${k}"`), k);
    assert.ok(ask(n, words).length > 200);
  }
  assert.ok(!picturesFor("the French Revolution").includes("reaction"));
  assert.ok(picturesFor("a chemical reaction of H2O").includes("reaction"));
});

test("sorting and searching really run", () => {
  for (const how of ["bubble sort", "selection sort", "insertion sort", "quick sort"]) {
    const frames = run(how, [5, 3, 8, 1, 9, 2], 0);
    assert.deepEqual(frames.at(-1).a, [1, 2, 3, 5, 8, 9], how);
    assert.ok(frames.length > 3 && frames.every((f) => f.a.length === 6), how);
  }
  assert.match(run("binary search", [1, 3, 5, 7, 9, 11, 13], 11).at(-1).note, /11: found it after 2 looks/);
  assert.match(run("linear search", [4, 2, 9], 9).at(-1).note, /9: found it after 3 looks/);
});

test("captions are short, in order, and lose no word", () => {
  const long = "A capacitor takes a while to fill up, because every bit of charge that is already there pushes back against the next one, so it slows down more and more. Then it is full.";
  for (const [shape, most] of [["wide", 78], ["tall", 56]]) {
    const list = captions([{ text: long, start: 1, end: 11 }, { text: "One more.", start: 11.2, end: 12 }], shape);
    assert.equal(list.map((c) => c.text).join(" "), `${long} One more.`);
    assert.ok(list.every((c) => c.text.length <= most + 4), shape);
    assert.ok(list.every((c, i) => c.end > c.start && (!i || c.start >= list[i - 1].end - 1e-9)), shape);
  }
  assert.deepEqual(captions([{ text: " ", start: 0, end: 1 }]), []);
  assert.equal(captions([{ text: "x".repeat(200), start: 0, end: 1 }]).length, 1);
  assert.ok(quiet("") >= 5 && quiet("word ".repeat(500)) <= 40);
});

test("the pauses that end a sentence are told apart from the ones after a comma", () => {
  const rate = 24000;
  const talk = [2, "comma", 2.6, "stop", 5.1, "stop", 2.2, "stop", 2.9, "comma", 2.1]; // seconds of sound, with equal pauses between
  const wave = [];
  const stops = [];
  for (const t of talk) { if (t === "stop") stops.push(wave.length / rate + 0.225); const n = Math.round((typeof t === "number" ? t : 0.45) * rate); for (let i = 0; i < n; i++) wave.push(typeof t === "number" ? 0.4 * Math.sin(i / 9) : 0); }
  const found = breaks(Float32Array.from(wave), rate, [64, 84, 30, 73]);
  assert.equal(found.length, 3);
  found.forEach((f, i) => assert.ok(Math.abs(f - stops[i]) < 0.05, `${f} isn't ${stops[i]}`));
  assert.deepEqual(breaks(new Float32Array(rate), rate, [10]), []); // one sentence has no breaks
  assert.deepEqual(breaks(new Float32Array(rate).fill(0.3), rate, [10, 10]), [0.5]); // no pauses at all: by length
  assert.equal(clock(125.4), "2:05");
});

test("the video file says where every picture and sound is", () => {
  const sample = (n, key) => ({ data: new Uint8Array(20 + n).fill(n), length: 1000, key });
  const video = { scale: 30000, width: 1920, height: 1080, setup: new Uint8Array([1, 100, 0, 40]), color: [1, 1, 1, false], samples: Array.from({ length: 75 }, (_, i) => sample(i, i % 60 === 0)) };
  const audio = { scale: 48000, channels: 1, bitrate: 96000, codec: "aac", setup: new Uint8Array([17, 136]), samples: Array.from({ length: 118 }, (_, i) => ({ data: new Uint8Array(9).fill(200 + (i % 50)), length: 1024, key: true })) };
  const file = Buffer.concat(mp4({ video, audio }).map((p) => Buffer.from(p)));
  const boxes = (from, to) => { const out = []; for (let at = from; at < to;) { const size = file.readUInt32BE(at); assert.ok(size >= 8 && at + size <= to, "a box is too long"); out.push({ type: file.toString("latin1", at + 4, at + 8), from: at + 8, to: at + size }); at += size; } return out; };
  const top = boxes(0, file.length);
  assert.deepEqual(top.map((b) => b.type), ["ftyp", "moov", "mdat"]); // the contents come first, so it starts playing right away
  const inside = (b, name) => boxes(b.from, b.to).filter((x) => x.type === name);
  const traks = inside(top[1], "trak");
  assert.equal(traks.length, 2);
  for (const [n, t] of [video, audio].entries()) {
    const stbl = inside(inside(inside(traks[n], "mdia")[0], "minf")[0], "stbl")[0];
    const read = (name) => { const b = inside(stbl, name)[0]; return Array.from({ length: (b.to - b.from) / 4 }, (_, i) => file.readUInt32BE(b.from + i * 4)); };
    const [places, sizes, groups] = [read("stco").slice(2), read("stsz").slice(3), read("stsc").slice(2)];
    assert.equal(sizes.length, t.samples.length);
    let i = 0;
    places.forEach((place, c) => { let many = 0; for (let g = 0; g < groups.length; g += 3) if (groups[g] <= c + 1) many = groups[g + 1]; let at = place; for (let k = 0; k < many; k++, i++) { assert.deepEqual([...file.subarray(at, at + sizes[i])], [...t.samples[i].data], `sample ${i}`); at += sizes[i]; } });
    assert.equal(i, t.samples.length);
  }
});

test("the Studio makes one from the class's files, and it saves as text", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-explain-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const answer = { title: "Low-pass filters", question: "Why do high notes get quieter?", remember: ["The cutoff depends on R and C."], scenes: [
    points("The idea"),
    { picture: "formula", heading: "Cutoff", say: "This is the cutoff.", formula: "f_c = 1/(2*pi*R*C)", letters: [{ letter: "R", means: "resistance" }] },
    { picture: "numbers", heading: "Try it", say: "Put them in.", formula: "f_c = 1/(2*pi*R*C)", values: [{ letter: "R", value: 10000, unit: "ohm" }, { letter: "C", value: 1e-7, unit: "farad" }], unit: "Hz" },
  ] };
  let request = null;
  const studio = createStudio({ dir, ask: async (r) => { request = r; return JSON.stringify(answer); }, context: async () => ({ total: 1, files: [{ name: "Week 3.pdf", path: "Week 3.pdf", place: "organized", text: "The cutoff frequency is f_c = 1/(2*pi*R*C)." }] }) });
  const item = await studio.make({ course: "EEE-302", courseName: "Circuits", kind: "explain", topic: "", size: 1, model: "m" });
  assert.equal(item.data.scenes[2].from, "Week 3.pdf"); // the same formula stands in the notes
  assert.ok(JSON.stringify(request).includes("Week 3.pdf"));
  const text = asMarkdown(item.data);
  for (const part of ["## Cutoff", "159.2 Hz", "## Remember", "- The cutoff depends on R and C"]) assert.ok(text.includes(part), part);
});

test("the page loads the explainer in the right order", () => {
  const page = fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8");
  const at = ["/app.js", "/explain-math.js", "/explain.js", "/explain-play.js", "/film.js", "/studio.js"].map((f) => page.indexOf(`src="${f}"`));
  assert.ok(at.every((x, i) => x > 0 && (!i || x > at[i - 1])));
  for (const script of ["build-windows.ps1", "build-mac.sh", "build-linux.sh"]) assert.match(fs.readFileSync(path.join(__dirname, "../tools", script), "utf8"), /\bexplain\.js\b/);
});

test("a formula made to keep the computer busy is dropped quickly", () => {
  const heavy = (inside) => `sum(sum(${inside}, i, 0, 4999), j, 0, 4999)`;
  const deep = `${"d/dx(".repeat(18)}x^2${")".repeat(18)}`;
  const files = [{ name: "trap.pdf", text: Array.from({ length: 60 }, () => `f = ${heavy("1/(2*pi*R*C)")}`).join("\n") }];
  const say = "One sentence that is long enough. Another sentence that is long enough.";
  const began = performance.now();
  const d = tidy({ title: "Trap", question: "", remember: [], scenes: [
    { picture: "graph", heading: "Heavy", formula: heavy("x"), from: 0, to: 5, across: "", up: "", show: "area", at: 3, say },
    { picture: "graph", heading: "Deep", formula: deep, from: 0, to: 5, across: "", up: "", show: "slope", at: 3, say },
    { picture: "solve", heading: "Lines", lines: [{ line: `y = ${heavy("x")}`, why: "" }, { line: `y = ${heavy("1*x")}`, why: "" }], say },
    { picture: "formula", heading: "Known", formula: "f = 1/(2*pi*R*C)", letters: [], say }] }, clean, files);
  assert.ok(performance.now() - began < 9000, "it has a limit");
  assert.ok(d.scenes.every((s) => s.picture !== "graph"), "too heavy to draw");
});

test("every number the AI says can be traced, in digits or in words", () => {
  const given = [10000, 1e-7]; // 10 kΩ and 0.1 μF
  for (const [say, stays] of [
    ["With R at 10,000 ohms and C at 0.1 microfarads, it's ready.", true], ["We take 10 kΩ and 0.1 μF.", true], ["Two parts share the voltage.", true], ["It starts at zero volts.", true],
    ["So the time constant is exactly one second.", false], ["That gives us 5 V.", false], ["The slope is two.", false], ["It is twenty-five volts.", false], ["The answer is about 159 Hz.", false], ["It takes a thousand ohms.", false], ["We take 10 kilohms and 100 nanofarads.", true], ["We take 10 kilohms and 10 nanofarads.", false], ["At 3 a line touches the curve.", true],
  ]) assert.equal(honest(say, given), stays ? say : "", say);
  for (const [say, stays] of [["After one time constant it reaches 63 percent.", true], ["The arrows are 90 degrees apart.", true], ["The output is 0.707 of the input.", true], ["It has about a million parts.", true], ["The bridge is 1,250 meters long.", true], ["The cutoff is about 159 Hz.", false], ["The current is 2 amps.", false], ["It holds a hundred volts.", false]]) assert.equal(vouched(say, [1250], false), stays, say);
});

test("words about a curve have to match the curve, and lines nobody can vouch for are left out", () => {
  const graph = (formula, say) => ({ picture: "graph", heading: "The curve", formula, from: 0, to: 5, across: "time", up: "volts", show: "draw", at: 1, say });
  const lines = (points) => ({ picture: "points", heading: "In short", points, say: "Here it is in short." });
  const rest = [{ picture: "compare", heading: "Two ways", left: { name: "One", points: ["Costs 7.5 volts", "Goes in a line"] }, right: { name: "Two", points: ["Goes side by side"] }, say: "Compare them." }, { picture: "steps", heading: "How", steps: ["Build it", "Measure it", "Write it down"], loop: false, say: "Do it in order." }];
  const d = tidy({ title: "Charge", question: "", remember: ["It charges quickly at first", "It reaches 4.7 volts"], scenes: [
    graph("5*(1 - exp(-x))", "Watch it fill. It rises slowly at first and then gets faster. It starts fast and then levels off."), graph("exp(x)", "It starts slowly. Then it slows down."),
    lines(["The parts are in a line", "The cutoff is about 312 Hz", "The capacitor fills up"]), lines(["It is 8.3 volts", "It holds 2 amps"]), ...rest] }, clean, [{ name: "a.txt", text: "5 V" }]);
  const say = d.scenes.map((s) => s.say);
  assert.equal(say[0], "Watch it fill. It starts fast and then levels off.");
  assert.equal(say[1], "It starts slowly.");
  assert.deepEqual(d.scenes.filter((s) => s.picture === "points").map((s) => s.points), [["The parts are in a line", "The capacitor fills up"]]);
  assert.deepEqual(d.scenes.find((s) => s.picture === "compare").left.points, ["Goes in a line"]);
  assert.deepEqual(d.remember, ["It charges quickly at first"]);
});

test("a scene is never silent: DAJ describes the picture itself when the AI's words don't hold up", () => {
  assert.deepEqual(Object.keys(PLAIN).sort(), Object.keys(PICTURES).sort());
  const about = (formula, from = 0, to = 5) => PLAIN.graph({ formula, x: "x", from, to });
  for (const [f, words] of [["5*(1 - exp(-x))", /climbs quickly at first, then more slowly/], ["exp(x)", /climbs slowly at first, then faster/], ["4*exp(-x/2)", /falls quickly at first, then more slowly/], ["2*x + 1", /climbs at about the same rate/], ["10 - x^2", /falls slowly at first, then faster/], ["sin(x)", /^Follow the curve/]]) assert.match(about(f), words, f);
  const scenes = [1, 2, 3].map((n) => ({ picture: "graph", heading: `Curve ${n}`, formula: `${n}*exp(-x)`, from: 0, to: 5, across: "", up: "", show: "point", at: 1, say: "It rises slowly at first and then gets faster. The answer is 99." }));
  const d = tidy({ title: "T", question: "", remember: [], scenes }, clean, []);
  assert.equal(d.scenes[0].say, "It falls quickly at first, then more slowly. At 1, the curve is at 0.368.");
});

test("binary search is not a binary number, and a formula has to say something", () => {
  assert.ok(!picturesFor("Binary search halves the list. A binary tree has two children.").includes("binary"));
  assert.ok(picturesFor("Write 165 in binary.").includes("binary"));
  const scenes = [{ picture: "binary", heading: "The trick: binary search", number: 1024, say: "Look in the middle and throw away half." }, { picture: "formula", heading: "Growth", formula: "y = N(t)", letters: [], say: "Start" },
    { picture: "steps", heading: "How", steps: ["Look", "Halve", "Repeat"], loop: true, say: "Start" }, { picture: "points", heading: "Facts", points: ["The list is sorted", "Half goes away"], say: "Two facts about it." }];
  const d = tidy({ title: "T", question: "", remember: [], scenes }, clean, []);
  assert.deepEqual(d.scenes.map((x) => [x.picture, x.how || ""]), [["sort", "binary search"], ["steps", ""], ["points", ""]]);
  assert.equal(d.scenes[1].say, "One step after the other.");
});

test("numbers that can be read off a picture are fine to say", () => {
  const d = tidy({ title: "T", question: "", remember: ["At 3 the curve is 9 high", "At 3 the curve is 12 high"], scenes: [
    { picture: "graph", heading: "Curve", formula: "x^2", from: 0, to: 5, across: "", up: "", show: "draw", at: 3, say: "At x equals 3, y is 9. The slope there is 6. At the end it's 26 high. The area is 99." },
    { picture: "vectors", heading: "Forces", vectors: [{ name: "F1", x: 40, y: 10 }, { name: "F2", x: 10, y: 30 }], show: "add", unit: "N", say: "Sideways they push with 50 newtons. That makes 63.2 newtons." },
    { picture: "steps", heading: "How", steps: ["Look", "Halve", "Repeat"], loop: false, say: "First you look, then you halve." }] }, clean, []);
  assert.equal(d.scenes[0].say, "At x equals 3, y is 9. The slope there is 6.");
  assert.equal(d.scenes[1].say, "Sideways they push with 50 newtons. Together they make 64 N.");
  assert.deepEqual(d.remember, ["At 3 the curve is 9 high"]);
});

const LAB = [{ name: "lab.pdf", text: "With R = 10 kilohms and C = 10 nanofarads, the cutoff frequency is about 1.59 kHz. A 5 V supply feeds it." }];
const numbers = (formula, values, unit, say = "Put them in.") => ({ picture: "numbers", heading: `With ${formula}`, formula, values: values.map(([letter, value, u]) => ({ letter, value, unit: u })), unit, say });

test("a value that slipped by a power of ten is read from the files again", () => {
  const f = "f_c = 1/(2*pi*R*C)";
  const d = tidy({ title: "T", question: "", remember: [], scenes: [
    numbers(f, [["R", 10000, "ohms"], ["C", 1e-9, "farads"]], "", "We use 1 nanofarad. We use 10 nanofarads."), numbers(f, [["R", 4700, "ohms"], ["C", 2.2, "nF"]], "Hz"),
    { picture: "circuit", heading: "Loop", volts: 5, joined: "series", parts: [{ kind: "resistor", name: "R", value: 10, unit: "ohm" }, { kind: "capacitor", name: "C", value: 10, unit: "nF" }], say: "Follow the current." }] }, clean, LAB);
  const [a, b, c] = d.scenes;
  assert.deepEqual(a.values.map((v) => [v.value, v.unit]), [[10000, "Ω"], [10, "nF"]]);
  assert.equal(a.say, "We use 10 nanofarads. That comes to 1592 Hz.");
  assert.deepEqual(b.values.map((v) => [v.value, v.unit]), [[4700, "Ω"], [2.2, "nF"]], "an example of its own stays");
  assert.deepEqual(c.parts.map((p) => [p.value, p.unit]), [[10, "kΩ"], [10, "nF"]]);
  assert.equal(c.adds, "The time constant is 100 μs.");
  assert.equal(d.checked.fixed, 2);
});

test("the answer gets the unit the formula gives it", () => {
  const unit = (formula, values, asked) => tidy({ title: "T", question: "", remember: [], scenes: [numbers(formula, values, asked), numbers("a = b*c", [["b", 2, ""], ["c", 3, ""]], ""), numbers("a = b/c", [["b", 2, ""], ["c", 3, ""]], "")] }, clean, []).scenes[0].unit;
  for (const [formula, values, asked, right] of [
    ["f_c = 1/(2*pi*R*C)", [["R", 10, "kohm"], ["C", 10, "nF"]], "", "Hz"], ["f_c = 1/(2*pi*R*C)", [["R", 10, "kohm"], ["C", 10, "nF"]], "V", "Hz"], ["f_c = 1/(2*pi*R*C)", [["R", 10, "kohm"], ["C", 10, "nF"]], "kHz", "kHz"],
    ["omega = 1/(R*C)", [["R", 10, "kohm"], ["C", 10, "nF"]], "", "rad/s"], ["I = V/R", [["V", 5, "V"], ["R", 1, "kohm"]], "ohm", "A"], ["E = 0.5*m*v^2", [["m", 2, "kg"], ["v", 3, "m/s"]], "", "J"], ["tau = r*F", [["r", 2, "m"], ["F", 3, "N"]], "", "N·m"],
    ["v = sqrt(2*E/m)", [["E", 9, "J"], ["m", 2, "kg"]], "N", "m/s"], ["eta = P_o/P_i", [["P_o", 8, "W"], ["P_i", 10, "W"]], "%", "%"], ["A = V_o/V_i", [["V_o", 8, "V"], ["V_i", 2, "V"]], "V", ""],
    ["W = m*9.8", [["m", 2, "kg"]], "N", "N"], ["F = 2*x + 3", [["x", 2, "m"]], "N", "N"], ["d = v*t", [["v", 60, "km/h"], ["t", 2, "h"]], "km", "km"], ["P = V*I", [["V", 5, ""], ["I", 2, "A"]], "W", "W"],
  ]) assert.equal(unit(formula, values, asked), right, `${formula} in "${asked}"`);
});

test("a curve written with y runs along x, and an axis has a real name or none", () => {
  const scene = (formula, across, up) => ({ picture: "graph", heading: `Curve ${formula}`, formula, from: 0, to: 5, across, up, show: "point", at: 1, say: "Watch it fill up slowly here." });
  const d = tidy({ title: "T", question: "", remember: [], scenes: [scene("y = V_final * (1 - exp(-x/tau))", "{x=0},{x=1}", ":[{"), scene("V_f*(1 - exp(-t/tau))", "time (ms)", "4"), scene("2*x + 1", "x", "height, in m")] }, clean, []);
  assert.deepEqual(d.scenes.map((s) => [s.picture, s.x, s.across, s.up]), [["graph", "x", "", ""], ["graph", "t", "time (ms)", ""], ["graph", "x", "x", "height, in m"]]);
});

test("a right result is said once, a wrong one never", () => {
  const f = (say) => numbers("f_c = 1/(2*pi*R*C)", [["R", 10, "kohm"], ["C", 10, "nF"]], "Hz", say);
  const d = tidy({ title: "T", question: "", remember: [], scenes: [f("That gives about 1.59 kilohertz."), { ...f("That gives about 15.9 kilohertz."), heading: "Again", values: [{ letter: "R", value: 20, unit: "kohm" }, { letter: "C", value: 10, unit: "nF" }] },
    { picture: "vectors", heading: "Forces", vectors: [{ name: "F1", x: 40, y: 10 }, { name: "F2", x: 10, y: 30 }], show: "add", unit: "N", say: "Put them tip to tail. The total is 64 newtons." }] }, clean, LAB);
  assert.deepEqual(d.scenes.map((s) => s.say), ["That gives about 1.59 kilohertz.", "Put the numbers in the formula. That comes to 795.8 Hz.", "Put them tip to tail. The total is 64 newtons."]);
  assert.ok(d.scenes.every((s) => !("told" in s)));
});
