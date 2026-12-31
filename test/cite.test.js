// Numbers in an answer that open the exact part of your file: they must point at the right place, and never at a passage that says something else.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const cite = require("../public/cite");
const markdown = require("../public/markdown");

const NOTES = `Week 3: Axial stress
Normal stress is the axial force divided by the cross-sectional area, sigma = P/A.
A steel rod with a diameter of 20 mm carries a load of 50 kN.
The yield strength of A36 steel is 250 MPa. Past the yield point, steel deforms
permanently and does not return to its original length.
[…]
Buckling
A long column fails by buckling before the material yields.
The critical load decreases when the column gets longer.`;
const SLIDES = `Op amps
In a closed loop, the inverting op amp has a gain of -Rf/R1.
No current flows into the input terminals of an ideal op amp.`;
const files = [{ text: NOTES }, { text: SLIDES }];
const quoteFor = (sentence) => cite.match(sentence, files)?.quote || null;

test("a sentence is matched to the passage that says it, in other words too", () => {
  assert.match(quoteFor("The yield strength of A36 steel is 250 MPa."), /^The yield strength of A36 steel is 250 MPa\.$/);
  assert.match(quoteFor("Normal stress equals axial force over cross-sectional area."), /^Normal stress is the axial force/);
  assert.match(quoteFor("After the yield point, steel is permanently deformed."), /deforms\npermanently/); // across a line break
  assert.equal(cite.match("Current doesn't flow into an ideal op amp's input terminals.", files).file, 1);
});

test("a wrong figure, unit or direction gets no number", () => {
  assert.equal(quoteFor("The yield strength of A36 steel is 350 MPa."), null);
  assert.equal(quoteFor("The yield strength of A36 steel is 250 kPa."), null);
  assert.equal(quoteFor("The critical load increases when the column gets longer."), null);
  assert.equal(quoteFor("Current flows into the input terminals of an ideal op amp."), null);
  assert.equal(quoteFor("A long column does not fail by buckling before the material yields."), null);
});

test("a minus sign counts, in front of a number and in a power of ten", () => {
  const says = (sentence, text) => !!cite.match(sentence, [{ text }]);
  assert.equal(says("The bias voltage of the gate is -5 V.", "The bias voltage of the gate is 5 V."), false);
  assert.equal(says("The bias voltage of the gate is 5 V.", "The bias voltage of the gate is -5 V."), false);
  assert.equal(says("The bias voltage of the gate is \u22125 V.", "The bias voltage of the gate is -5 V."), true);
  assert.equal(says("The leakage current is about 10^3 amps.", "The leakage current is about 10⁻³ amps."), false);
  assert.equal(says("Read chapter pages 5-10 about beams.", "Read chapter pages 5 to 10 about beams."), true);
});

test("things your files don't say, and lines too short to check, get no number", () => {
  assert.equal(quoteFor("Photosynthesis turns sunlight into chemical energy in plants."), null);
  assert.equal(quoteFor("Here is the answer."), null);
  assert.equal(quoteFor("Source: Week 3 axial stress notes on steel rod diameter"), null);
  assert.equal(cite.match("The yield strength is high.", []), null);
  // The two halves are far apart in the file, with a part left out between them.
  assert.equal(quoteFor("Steel returns to its original length by buckling of a long column."), null);
});

test("numbers go at the end of each sentence, in order, and survive formatting", () => {
  const answer = "## Stress\nThe **yield strength of A36 steel is 250 MPa.** Bananas are a yellow tropical fruit. In a closed loop, the inverting op amp has a gain of `-Rf/R1`.\n\n- The critical load decreases when the column gets longer.\n- The yield strength of A36 steel is 250 MPa.\n\n```matlab\nyield strength of A36 steel is 250 MPa\n```";
  const r = cite.cite(markdown.parse(answer), files);
  assert.equal(r.cites.length, 3);
  const html = cite.fill(markdown.blocksHtml(r.blocks), (n) => `<sup>${n}</sup>`);
  assert.match(html, /<b>The|<b>yield strength of A36 steel is 250 MPa\.<\/b><sup>1<\/sup> Bananas are a yellow tropical fruit\. In/);
  assert.match(html, /<code>-Rf\/R1<\/code>\.<sup>2<\/sup><\/p>/);
  assert.match(html, /longer\.<sup>3<\/sup><\/li>.*250 MPa\.<sup>1<\/sup><\/li>/s); // the same place keeps its number
  assert.doesNotMatch(html, /<pre>.*<sup>.*<\/pre>/s);
  assert.doesNotMatch(html, /<h3>.*<sup>.*<\/h3>/);
  assert.deepEqual([r.checked, r.matched], [5, 4]);
});

test("a passage stays short, and each number shows the part that says its own sentence", () => {
  const text = "Cutoff frequency\nThe cutoff frequency is fc = 1/(2 pi R C).\n\nAt the cutoff frequency the output amplitude is about 0.707 of the input,\nwhich is -3 dB. The output power is half of its maximum there.\n\nAbove the cutoff\nThe gain falls by 20 dB per decade.";
  const r = cite.cite(markdown.parse("The cutoff frequency is fc = 1/(2 * pi * R * C).\n\nThe output amplitude is about 0.707 of the input voltage.\n\nThe output power is half of its maximum value."), [{ text }]);
  assert.deepEqual(r.cites.map((c) => c.quote.replace(/\s+/g, " ")), ["The cutoff frequency is fc = 1/(2 pi R C).", "At the cutoff frequency the output amplitude is about 0.707 of the input,", "The output power is half of its maximum there."]);
});

test("table rows are matched as a whole", () => {
  const r = cite.cite(markdown.parse("| Material | Property | Value |\n|---|---|---|\n| A36 steel | Yield strength | 250 MPa |\n| A36 steel | Yield strength | 900 MPa |"), files);
  assert.equal(r.matched, 1);
  assert.match(cite.fill(markdown.blocksHtml(r.blocks), (n) => `[${n}]`), /250 MPa\[1\]<\/td>.*900 MPa<\/td>/s);
});

test("text from an answer can't pretend to be a number, and stays escaped", () => {
  const html = cite.fill(markdown.blocksHtml(cite.cite(markdown.parse("Sneaky 7 <img src=x onerror=alert(1)> text here"), files).blocks), (n) => `<sup>${n}</sup>`);
  assert.doesNotMatch(html, /<sup>|<img/);
});

test("a passage is found again in the file, whatever its spaces and line breaks", () => {
  const [a, b] = cite.locate("One.\nPast the yield\npoint,  steel deforms.\nTwo.", "Past the yield point, steel deforms.");
  assert.equal("One.\nPast the yield\npoint,  steel deforms.\nTwo.".slice(a, b), "Past the yield\npoint,  steel deforms.");
  assert.equal(cite.locate("abc", "xyz"), null);
  assert.equal(cite.locate("abc", "  "), null);
});

test("the right PDF page and the lines on it are found", () => {
  const pages = [["Week 3", "Axial stress"], ["The yield strength", " of A36 steel", "is 250 MPa.", "Next topic"], ["The end"]];
  assert.deepEqual(cite.onPage(pages, "The yield strength of A36 steel\nis 250 MPa."), { page: 2, items: [0, 1, 2] });
  assert.equal(cite.onPage(pages, "not in there"), null);
  const scan = "[This is a scan.]\n\n[Page 1]\nStatics\n\n[Page 2]\nSum of forces is zero";
  assert.equal(cite.scanPage(scan, "Sum of forces is zero"), 2);
  assert.equal(cite.scanPage(scan, "missing"), 0);
});

test("question words that are nowhere in the files are noticed, and everyday words aren't", () => {
  const texts = [NOTES, SLIDES];
  assert.deepEqual(cite.missing("How does a MOSFET turn on?", texts), ["MOSFET"]);
  assert.deepEqual(cite.missing("What did the professor say about Laplace transforms?", texts), ["Laplace", "transforms"]);
  assert.deepEqual(cite.missing("Can you explain why columns buckle, with an example?", texts), []);
  assert.deepEqual(cite.missing("what's the gain of an inverting op amp", texts), []);
  assert.deepEqual(cite.missing("Is the yielding stress for steels in my notes?", texts), []);
});

test("a long answer and long files stay quick", () => {
  const long = [{ text: Array.from({ length: 900 }, (_, i) => `Beam number ${i} carries a load of ${i * 3} kN at its midpoint support.`).join("\n") }];
  const answer = Array.from({ length: 80 }, (_, i) => `Beam number ${i} carries a load of ${i * 3} kN at its midpoint support.`).join(" ");
  const start = Date.now();
  assert.equal(cite.cite(markdown.parse(answer), long).matched, 80);
  assert.ok(Date.now() - start < 3000);
});

// "Just the next step" answers with a plan ("Open your notes, 5 min"), and a plan has nothing to match in your files. A quick question still gets a real answer.
test("the 'couldn't match' note stays away from a plan of steps, and only from that", () => {
  const app = ["wire", "app"].map((f) => require("node:fs").readFileSync(require("node:path").join(__dirname, `../public/${f}.js`), "utf8")).join("\n").replace(/\r/g, "");
  const take = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
  const note = new Function(`${take("const QUICK_QUESTION", "\nconst nextStepPrompt")}\n${take("function citedNote", "\n/** Open what")}\nreturn citedNote;`)();
  const said = (content, nextStep) => note({ matched: 0, checked: 4, asked: { content, nextStep } });
  assert.match(said("How do I start my lab report?", false), /couldn't match/);
  assert.equal(said("How do I start my lab report?", true), "");
  assert.match(said("What is the yield strength of A36 steel?", true), /couldn't match/);
});
