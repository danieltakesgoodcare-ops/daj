// Every file here is made up by the test. No real class files.
const test = require("node:test");
const assert = require("node:assert");
const zlib = require("zlib");
const { readSolidworks, readMat, readStl } = require("../engineering");
const { explode, value, readCircuit } = require("../multisim");
const { report, toNumber, unpoly } = require("../circuit");
const { circuitText, simulateText, graphs } = require("../simulate");
const { readProjectZip, hexBytes } = require("../mplab");
const { writeZip } = require("../zip");
const { extractText } = require("../reader");

test("Multisim's compression unpacks", () => {
  assert.equal(explode(Buffer.from([0, 4, 0x82, 0x24, 0x25, 0x8f, 0x80, 0x7f]), 13).toString(), "AIAIAIAIAIAIA");
  assert.equal(value("&amp;UNI10 k_uc103a9"), "10 kΩ");
  assert.throws(() => readCircuit(Buffer.alloc(100)), /isn't a Multisim file/);
});

test("component values: M means a million in Multisim", () => {
  assert.equal(toNumber("1M"), 1e6);
  assert.equal(toNumber("4.7k"), 4700);
  assert.ok(Math.abs(toNumber("10µF") - 1e-5) < 1e-12);
  assert.equal(unpoly("E1 a 0 POLY(1) b 0 0 2"), "BE1 a 0 V=2*V(b,0)");
});

const resistor = (ref, ohms, a, b) => ({ ref, group: "RESISTOR", part: "RESISTOR", what: "Resistor", label: ohms, template: "r%p %t1 %t2 #0\n", params: [ohms], strings: [], model: null, pins: [{ pin: "1", net: a }, { pin: "2", net: b }] });
const battery = { ref: "V1", group: "POWER_SOURCES", part: "DC_POWER", what: "DC source", label: "", template: "v%p %t1 %t2 dc #0\n", params: ["12"], strings: [], model: null, pins: [{ pin: "1", net: "VIN" }, { pin: "2", net: "0" }] };

test("a circuit is described in words and simulated: 12 V across 1k and 2k", async () => {
  const text = await circuitText(report({ title: "Divider", notes: [], sheets: [{ parts: [battery, resistor("R1", "1k", "VIN", "VOUT"), resistor("R2", "2k", "VOUT", "0")] }] }));
  assert.match(text, /Multisim circuit: Divider/);
  assert.match(text, /R1[^\n]*1k[^\n]*VIN[^\n]*VOUT/);
  assert.match(text, /calculated by ngspice/);
  assert.match(text, /VOUT[^\n]*\b8 V/);
  assert.match(text, /4 mA/);
});

test("a netlist an AI wrote runs: an RC filter, over time and over frequency", async () => {
  const r = await simulateText("V1 in 0 AC 1 SIN(0 1 1k)\nR1 in out 1k\nC1 out 0 159n\n.ac dec 10 10 100k\n.tran 10u 3m\n.end");
  assert.ok(r.ok, r.text);
  const g = graphs(r.result);
  assert.deepEqual(g.map((x) => x.kind).sort(), ["frequency", "time"]);
  const f = g.find((x) => x.kind === "frequency");
  const out = f.lines.find((l) => l.name === "out");
  const i = f.x.findIndex((x) => x >= 999);
  assert.ok(Math.abs(out.y[i] + 3) < 0.2, String(out.y[i])); // -3 dB at 1 kHz
  const bad = await simulateText("not a circuit at all");
  assert.equal(bad.ok, false);
});

test("a netlist can't run scripts or read other files", async () => {
  const r = await simulateText("t\nV1 a 0 5\nR1 a 0 1k\n.include C:/secret.txt\n.control\nshell dir\n.endc\n.op\n.end");
  assert.ok(r.ok, r.text);
  assert.match(r.text, /Left out, because DAJ doesn't have these files: \.include C:\/secret\.txt/);
});

/** One piece of a new-style SolidWorks file: its name has each letter's two halves swapped. */
const piece = (name, text) => {
  const packed = zlib.deflateRawSync(Buffer.from(text));
  const head = Buffer.alloc(26);
  head.set([0x14, 0, 6, 0, 8, 0]);
  head.writeUInt32LE(packed.length, 14);
  head.writeUInt32LE(name.length, 22);
  return Buffer.concat([head, Buffer.from([...Buffer.from(name)].map((x) => ((x << 4) | (x >> 4)) & 255)), packed]);
};
test("a SolidWorks part: features, sizes and material", () => {
  const part = Buffer.concat([Buffer.alloc(64), piece("swXmlContents/KeyWords", '<Keywords><Configuration id="1" Name="Default" Material="6061 Alloy"></Configuration><Feature id="9" Name="Boss-Extrude1" Type="Boss-Extrude"><Dimension Name="D1">25.4mm</Dimension></Feature><Feature id="12" Name="Hole1" Type="Hole"><Dimension Name="D1">&lt;MOD-DIAM&gt;5</Dimension></Feature></Keywords>')]);
  const { text } = readSolidworks(part, ".sldprt");
  assert.match(text, /Material: 6061 Alloy/);
  assert.match(text, /Boss-Extrude1: D1=25\.4mm\n- Hole1: D1=⌀5/);
  assert.throws(() => readSolidworks(Buffer.from("~$"), ".sldprt"), /only a marker/);
  assert.throws(() => readSolidworks(Buffer.alloc(200), ".sldprt"), /couldn't find SolidWorks data/);
});

/** A MATLAB data file with one matrix. */
function mat(name, dims, data) {
  const el = (type, b) => { const h = Buffer.alloc(8); h.writeUInt32LE(type, 0); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b, Buffer.alloc((8 - (b.length % 8)) % 8)]); };
  const body = el(14, Buffer.concat([el(6, Buffer.from(Uint32Array.from([6, 0]).buffer)), el(5, Buffer.from(Int32Array.from(dims).buffer)), el(1, Buffer.from(name)), el(9, Buffer.from(Float64Array.from(data).buffer))]));
  const head = Buffer.alloc(128, " ");
  head.write("MATLAB 5.0 MAT-file");
  head.writeUInt16LE(0x0100, 124);
  head.write("IM", 126);
  return Buffer.concat([head, el(15, zlib.deflateSync(body))]);
}
test("a MATLAB data file: names, sizes and values, read row by row", async () => {
  assert.match(readMat(mat("gain", [2, 2], [1, 3, 2, 4.5])).text, /gain = double 2×2\n  \[1, 2\]\n  \[3, 4\.5\]/);
  assert.match((await extractText(mat("x", [1, 1], [9.81]), "data.mat")).text, /x = 9\.81/);
  assert.throws(() => readMat(Buffer.concat([Buffer.from("MATLAB 7.3 MAT-file".padEnd(200)), Buffer.alloc(8)])), /-v7/);
});

test("a 3D print: overall size and volume", () => {
  const v = [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]];
  const faces = [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]];
  const text = `solid t\n${faces.map((f) => `facet normal 0 0 0\nouter loop\n${f.map((i) => `vertex ${v[i].join(" ")}`).join("\n")}\nendloop\nendfacet`).join("\n")}\nendsolid`;
  const out = readStl(Buffer.from(text.padEnd(200))).text;
  assert.match(out, /10 × 10 × 10/);
  assert.match(out, /Volume: 166\.7/);
});

test("a zipped MPLAB X project: chip, compiler, your files first, and what's missing", async () => {
  const xml = '<configurationDescriptor><logicalFolder><itemPath>main.s</itemPath><itemPath>gone.s</itemPath></logicalFolder><confs><conf name="default" type="2"><toolsSet><targetDevice>PIC18F47Q10</targetDevice><platformTool>nEdbgTool</platformTool><languageToolchain>pic-as</languageToolchain><languageToolchainVersion>2.45</languageToolchainVersion></toolsSet></conf></confs></configurationDescriptor>';
  const zip = writeZip([["Blink.X/nbproject/configurations.xml", xml], ["Blink.X/nbproject/project.xml", "<name>Blink</name>"], ["Blink.X/main.s", "; turn on the LED\nbsf LATE,0\n"], ["Blink.X/extra.s", "nop"]].map(([name, data]) => ({ name, data })));
  const text = readProjectZip(zip);
  assert.match(text, /MPLAB X project: Blink/);
  assert.match(text, /chip PIC18F47Q10, compiler pic-as, the PIC assembler 2\.45, runs on Curiosity Nano board/);
  assert.match(text, /aren't in the folder, so it won't build: gone\.s/);
  assert.match(text, /not added to the project[^\n]*extra\.s/);
  assert.ok(text.indexOf("===== main.s") < text.indexOf("===== extra.s"));
  assert.equal(hexBytes(":10000000000102030405060708090A0B0C0D0E0F78\n:00000001FF"), 16);
});
