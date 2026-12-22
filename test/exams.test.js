// Practice exams: only sound questions get in, marks are fair, and what you missed comes back as flashcards.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createStudio, tidy, asMarkdown } = require("../studio");
const { createSpaced } = require("../spaced");
const { createExams, markSelf, readMarks } = require("../exams");

const CHOICE = { topic: "Op amps", question: "What limits an op amp's output?", why: "The rails.", right: "The supply rails", wrong: ["The input", "The load", "Nothing"] };
const NUMBER = { topic: "RC filters", question: "R = 10 kΩ and C = 10 nF. Find fc in Hz.", why: "fc = 1/(2 pi R C)", calc: "1/(2*pi*10e3*10e-9)", answer: "1591.5", unit: "Hz" };
const SHORT = { topic: "Op amps", question: "Why does an op amp clip?", points: ["The output can't pass the supply rails", "The top of the wave is cut flat"], why: "Model answer." };

test("DAJ works out every number itself and drops problems whose answer doesn't fit their own sum", () => {
  const d = tidy("exam", { title: "Exam", choice: [CHOICE, CHOICE], number: [NUMBER, { ...NUMBER, question: "wrong key, with none of its numbers", answer: "900" }, { ...NUMBER, question: "letters", calc: "1/(2*pi*R*C)" }], short: [SHORT, { ...SHORT, points: [], question: "no facts" }] });
  assert.deepEqual(d.questions.map((q) => [q.type, q.topic, q.worth]), [["choice", "Op amps", 1], ["number", "RC filters", 2], ["short", "Op amps", 2]]);
  assert.ok(Math.abs(d.questions[1].value - 1591.549) < 0.01);
  assert.equal(tidy("exam", { choice: [CHOICE], number: [], short: [] }), null); // too few to be an exam
  assert.match(asMarkdown({ kind: "exam", title: "Exam", data: d }), /## Answer key[\s\S]*1592 Hz/);
});

test("the AI's bad arithmetic doesn't matter when its sum uses the question's own numbers", () => {
  const value = (over) => tidy("exam", { choice: [CHOICE, { ...CHOICE, question: "Another?" }, { ...CHOICE, question: "A third?" }], number: [{ ...NUMBER, ...over }], short: [] }).questions[3]?.value;
  assert.ok(Math.abs(value({ answer: "[15.9]" }) - 1591.549) < 0.01);
  assert.ok(Math.abs(value({ answer: "[15.9]", unit: "kHz" }) - 1.591549) < 0.00001); // plain units in the sum, kilohertz asked for
  assert.equal(value({ answer: "15.9", calc: "1/(2*pi*47e3*10e-9)" }), undefined); // 47 isn't in the question
  assert.equal(value({ answer: "15.9", calc: "1/(2*pi*10*10)" }), undefined); // could be in any unit
});
test("an answer in kilohertz fits a sum in hertz", () => {
  const d = tidy("exam", { choice: [CHOICE, { ...CHOICE, question: "Another?" }], number: [{ ...NUMBER, answer: "1.59", unit: "kHz" }], short: [] });
  assert.ok(Math.abs(d.questions[2].value - 1.5915) < 0.001);
});

test("choices and numbers are marked without an AI, with half for a slipped prefix or sign", () => {
  const n = { type: "number", value: 1591.549, unit: "Hz", worth: 2 };
  const got = (a, q = n) => markSelf(q, a).got;
  assert.deepEqual([got("1.59 kHz"), got("1590"), got("1.59 Hz"), got("-1591 Hz"), got("20 Hz"), got("1591 V"), got(""), got("   ")], [2, 1.5, 1, 1, 0, 0, 0, 0]);
  const c = { type: "choice", answer: 0, worth: 1 };
  assert.deepEqual([got(0, c), got(2, c), got("", c)], [1, 0, 0]); // choice A is 0, which isn't "blank"
  assert.equal(markSelf({ type: "short", worth: 2 }, "something"), null);
});

test("the AI only gives credit for words that are really in the answer", () => {
  const q = { points: ["a", "b", "c"] };
  const given = "The output cannot go past the supply rails, so it flattens.";
  const say = (points) => readMarks(q, given, JSON.stringify({ points, advice: "Good." }));
  assert.deepEqual(say([{ has: true, words: "cannot go past the supply rails" }, { has: true, words: "slew rate is limited by current" }, { has: true, words: "" }]).has, [true, false, false]);
  assert.equal(readMarks(q, given, "not json"), null);
  assert.deepEqual(say([]).has, [false, false, false]);
});

test("a whole exam: made in three parts, taken, marked, saved, corrected, and missed questions become cards", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-exam-"));
  try {
    const replies = [JSON.stringify({ title: "Filters exam", choice: [CHOICE] }), "{ cut", JSON.stringify({ number: [NUMBER] }), JSON.stringify({ short: [SHORT] })];
    const steps = [];
    const studio = createStudio({ dir: path.join(dir, "studio"), ask: async () => replies.shift(), context: async () => ({ total: 1, files: [{ name: "n.txt", path: "n.txt", place: "organized", text: "fc = 1/(2 pi R C), such as 1.59 kHz" }] }) });
    const item = await studio.make({ course: "EEE-1", kind: "exam", size: 0, model: "m" }, { onProgress: (v) => steps.push(v.part) });
    assert.deepEqual([item.title, item.data.questions.length, steps.filter(Boolean)], ["Filters exam", 3, [1, 2, 3]]);
    const spaced = createSpaced({ file: path.join(dir, "review.json"), item: studio.get });
    let studied = 0;
    const exams = createExams({ studio, spaced, onStudied: async (n) => { studied += n; }, ask: async () => JSON.stringify({ points: [{ fact: "", words: "the rails stop it", has: true }, { fact: "", words: "", has: false }], advice: "Say what the wave looks like." }) });
    await exams.draft({ id: item.id, draft: { answers: [1, "5 Hz", null], flags: [1, 99], at: 7, spent: 40, timed: true } });
    assert.deepEqual((await studio.get(item.id)).draft, { answers: [1, "5 Hz", null], flags: [1], at: 2, spent: 40, timed: true });
    await assert.rejects(exams.draft({ id: item.id, draft: { answers: [1] } }), /don't fit/);
    const right = item.data.questions[0].answer;
    const a = await exams.finish({ id: item.id, answers: [right, "5 Hz", "Because the rails stop it"], seconds: 65, model: "m" });
    assert.deepEqual([a.got, a.max, a.percent, a.results[2].note], [2, 5, 40, "Say what the wave looks like."]);
    assert.equal(a.topics[0].topic, "RC filters");
    assert.equal((await studio.get(item.id)).draft, undefined); // finished, so nothing to go back to
    assert.equal(studied, 3);
    assert.deepEqual((await spaced.cards()).map((c) => [c.from, c.n]), [["exam", 1], ["exam", 2]]); // the one you got right isn't a card
    assert.match((await spaced.cards())[0].back, /^1592 Hz/);
    const fixed = await exams.mark({ id: item.id, n: 2, got: 2 });
    assert.deepEqual([fixed.got, fixed.percent, fixed.results[2].yours], [3, 60, true]);
    await assert.rejects(exams.mark({ id: item.id, n: 0, got: 1 }), /couldn't be changed/);
    assert.equal((await studio.list("EEE-1"))[0].score, 60);
    assert.equal((await studio.all("exam")).length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
