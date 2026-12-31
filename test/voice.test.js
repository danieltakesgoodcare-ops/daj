// Talk to DAJ: what gets said, and the two engines when their folders are given.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { speakable, split, createPronouncer, guess } = require("../speakable");
const { createVoice } = require("../voice");

const known = (w) => ["nasa", "lab", "it", "not"].includes(w);
const says = (text, expected) => assert.equal(speakable(text, known), expected);

test("numbers are spelled out, because the voice skips digits", () => {
  says("It took 3.5 minutes in 2026, about 45% of 1,250.", "It took three point five minutes in twenty twenty six, about forty five percent of one thousand two hundred fifty.");
  says("It was -5 °C on 2026-12-10.", "It was minus five degrees celsius on December tenth, twenty twenty six.");
  says("The 1990s, the 21st, and $5.50.", "The nineteen nineties, the twenty first, and five dollars and fifty cents.");
  says("Read pages 5-10 at 2:05 pm.", "Read pages five to ten at two oh five zqp zqm.");
  says("A force of 25 N moves it 3 m/s.", "a force of twenty five newtons moves it three meters per second.");
});

test("units of electricity are words too", () => {
  says("With 10 kΩ and 100 nF it takes 1 ms.", "With ten kilohms and one hundred nanofarads it takes one millisecond.");
  says("A 4.7 µF or 4.7 μF capacitor, 220 \u2126, 1 Ω and 2.2 MΩ.", "a four point seven microfarads or four point seven microfarads capacitor, two hundred twenty ohms, one ohm and two point two megohms.");
  says("It draws 5 A, then 1 A, then 20 mA at 3.3 V.", "It draws five amps, then one amp, then twenty milliamps at three point three volts.");
  says("The chip runs at 2.4 GHz and gains 3 dB.", "The chip runs at two point four gigahertz and gains three decibels.");
  says("$I = 5\\,\\text{A}$ and a torque of 5 N·m at 3 rad/s.", "I equals five amps and a torque of five newton meters at three radians per second.");
  says("Plan A has 5 a day, and Ω alone is a letter.", "Plan zqa has five a day, and omega alone is a letter.");
});

test("symbols, formulas and formatting turn into words", () => {
  says("$E = mc^2$", "zqe equals zqm zqc squared.");
  says("\\(\\frac{a}{b} \\times 10^{23}\\)", "zqa over zqb times ten to the twenty three.");
  says("**Key** points\n- H2O\n- CO₂", "Key points. zqh two zqo. zqc zqo two.");
  says("| Cat | Dog |\n|---|---|\n| one | two |", "Cat, Dog. one, two.");
  says("See this:\n```js\nlet x = 1;\n```\nDone", "See this: There's some code on the screen. Done.");
  says("I am NOT at NASA. STG-242 🎉", "I am NOT at NASA. zqs zqt zqg two hundred forty two.");
});

test("only safe characters reach the engine, whatever the answer says", () => {
  for (const nasty of ["--help", "\"; del *", "é ñ 漢字 \u0000", "$$$ \\ {} ^^ __ ``` ", "'''a'", "1/0 && <b>", ""]) assert.match(speakable(nasty), /^([A-Za-z][A-Za-z' .,;:?!]*)?$/);
});

test("long answers become short pieces and nothing is lost", () => {
  const text = speakable(`Short start. ${"This sentence has a good number of words in it. ".repeat(20)}${"word ".repeat(200)}`);
  const parts = split(text);
  assert.equal(parts[0], "Short start.");
  assert.ok(parts.every((p) => p.length <= 300));
  assert.equal(parts.join(" ").replace(/\s+/g, " "), text);
});

test("words the voice doesn't have still get a pronunciation", () => {
  const list = { answer: "ˈɑːnsə", smith: "smˈɪθ", class: "klˈɑːs", d: "dˈiː", hope: "hˈQp" };
  const say = createPronouncer((w) => list[w] || "");
  assert.equal(say("answers"), "ˈɑːnsəz");
  assert.equal(say("Smith's"), "smˈɪθs");
  assert.equal(say("classes"), "klˈɑːsɪz");
  assert.equal(say("hoped"), "hˈQpt");
  assert.equal(say("zqd"), "dˈiː");
  assert.equal(say("DAJ"), "dˈaʤ");
  for (const w of ["phosphofructokinase", "flibberton", "xyzzy"]) assert.equal((guess(w).match(/ˈ/g) || []).length, 1, w);
});

test("missing engines are reported, not guessed at", async () => {
  const voice = createVoice({ dir: os.tmpdir() });
  assert.equal(voice.canListen() || voice.canSpeak(), false);
  await assert.rejects(voice.listen(Buffer.alloc(2)), /missing/);
  await assert.rejects(voice.say("Hello."), /missing/);
});

const { DAJ_SPEECH: speechDir, DAJ_VOICE: folder } = process.env;
test("DAJ understands its own voice, numbers and all", { skip: !speechDir || !folder }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-vöice-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const voice = createVoice({ dir, folder, speech: { exe: path.join(speechDir, "whisper-cli.exe"), model: path.join(speechDir, "ggml-small.en-q5_1.bin"), vad: path.join(speechDir, "ggml-silero-v6.2.0.bin") } });
  const [part] = voice.read("Doctor Smith's 12 examples took 3.5 minutes in 2026.");
  const wav = await voice.say(part);
  const rate = wav.readUInt32LE(24);
  const sound = wav.subarray(wav.indexOf("data") + 8);
  // The microphone records at 16 kHz, so bring the voice down to that.
  const count = Math.floor((sound.length / 2) * (16000 / rate));
  const mic = Buffer.alloc(count * 2);
  for (let i = 0; i < count; i++) mic.writeInt16LE(sound.readInt16LE(Math.floor((i * rate) / 16000) * 2), i * 2);
  const heard = await voice.listen(mic);
  for (const word of [/smith'?s/i, /12|twelve/i, /examples/i, /3\.5/, /2026/]) assert.match(heard, word);
  assert.equal(await voice.listen(Buffer.alloc(64000)), "");
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 300);
  await assert.rejects(voice.say(part, stop.signal), /Stopped/);
  await assert.rejects(voice.say("--help"), /can't read/);
  assert.deepEqual(fs.readdirSync(dir), []); // no sound is left behind
});
