// Work it out with me: steps that never give themselves away, and checks DAJ can stand behind.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTutor, tidyPlan, givesAway } = require("../tutor");

const PROBLEM = "An inverting amplifier has Rf = 47 kΩ and Rin = 4.7 kΩ. What is its gain?";
const STEP = { ask: "Which formula gives the gain?", nudge: "Which two parts set it?", hint: "It's a ratio of the feedback and input parts.", work: "Gain = -Rf/Rin", calc: "", unit: "", answer: "-Rf/Rin" };
const LAST = { ask: "What is the gain?", nudge: "Put the numbers in.", hint: "The gain is -10, from 47/4.7.", work: "-47/4.7 = -10", calc: "-47/4.7", unit: "", answer: "-10" };

test("a hint that gives the answer away is dropped, and numbers are worked out by DAJ", () => {
  const p = tidyPlan({ title: "Gain", steps: [STEP, LAST] }, PROBLEM);
  assert.equal(p.steps[1].value, -10);
  assert.equal(p.steps[1].hint, "");
  assert.equal(p.steps[1].nudge, "Put the numbers in.");
  assert.equal(p.steps[0].value, undefined);
  assert.equal(tidyPlan({ steps: [STEP, { ...LAST, answer: "-12" }] }, PROBLEM).steps[1].value, undefined); // the sum and the answer disagree
  assert.equal(tidyPlan({ steps: [STEP] }), null);
  assert.equal(tidyPlan("nonsense"), null);
});
test("a remark in place of an answer is swapped for the working, and a hint with the finished formula goes", () => {
  const [s] = tidyPlan({ steps: [{ ...STEP, ask: "What is the cutoff formula?", work: "$f_c = \\frac{1}{2\\pi RC}$", answer: "Formula applied", hint: "Use $\\frac{1}{2\\pi RC}$.", nudge: "Which two parts set it?" }, LAST] }, PROBLEM).steps;
  assert.equal(s.answer, "$f_c = \\frac{1}{2\\pi RC}$");
  assert.equal(s.hint, "");
  assert.equal(s.nudge, "Which two parts set it?");
  assert.equal(tidyPlan({ steps: [{ ...STEP, answer: "Resonance found" , work: "" }, LAST, LAST] }, PROBLEM).steps.length, 2);
});
test("a lesson that stops short gets a last step, and steps that only read the problem go", () => {
  const read = { ...STEP, ask: "What values are given?", answer: "47 and 4.7" };
  const p = tidyPlan({ steps: [read, STEP, { ...STEP, ask: "Is it negative?", answer: "Yes" }], final: "The gain is $-10$, so 1 V in gives 10 V out." }, PROBLEM);
  assert.deepEqual(p.steps.map((s) => s.ask), [STEP.ask, "Is it negative?", "Now put it together. What's the final answer to the problem?"]);
  assert.equal(tidyPlan({ steps: [STEP, LAST], final: "-10" }, PROBLEM).steps.length, 2);
});
test("giving away is noticed in other units, but the problem's own numbers are fine", () => {
  const s = { ask: "Find fc.", answer: "1591.5 Hz", value: 1591.549, unit: "Hz" };
  assert.equal(givesAway("Remember it comes to about 1.59 kHz.", s), true);
  assert.equal(givesAway("Check your 10 kΩ and 10 nF.", s, "R = 10 kΩ, C = 10 nF"), false);
  assert.equal(givesAway("It is the supply rails that stop it", { ask: "What stops it?", answer: "the supply rails" }), true);
  assert.equal(givesAway("Think about what powers it.", { ask: "What stops it?", answer: "the supply rails" }), false);
});
test("a problem is solved first, then split into steps, with the class's notes", async () => {
  const asked = [];
  const replies = ["The gain is -47/4.7 = -10.", "{ cut", JSON.stringify({ title: "Gain", steps: [STEP, LAST] })];
  const tutor = createTutor({ ask: async (r, m, o) => { asked.push([r, o]); return replies.shift(); }, context: async () => ({ files: [{ name: "week 5.txt", path: "week 5.txt", place: "organized", text: "Gain is -Rf/Rin" }] }) });
  const p = await tutor.plan({ problem: PROBLEM, course: "EEE-1", model: "m" });
  assert.equal(asked[0][1].think, true);
  assert.match(asked[0][0].messages[1].content, /week 5\.txt[\s\S]*Problem:/);
  assert.match(asked[1][0].messages[1].content, /Worked solution:\nThe gain is/);
  assert.deepEqual([p.steps.length, p.files[0].name, p.problem], [2, "week 5.txt", PROBLEM]);
  await assert.rejects(tutor.plan({ problem: "hi" }), /problem first/);
});
test("numbers are checked by DAJ; the AI's comments can't leak the answer", async () => {
  let reply = {};
  let calls = 0;
  let studied = 0;
  const tutor = createTutor({ onStudied: async () => { studied++; }, ask: async () => { calls++; return JSON.stringify(reply); } });
  const [first, last] = tidyPlan({ steps: [STEP, LAST] }, PROBLEM).steps;
  assert.deepEqual(await tutor.check({ step: last, problem: PROBLEM, attempt: "gain = -10" }), { verdict: "right", say: "Right.", by: "daj" });
  assert.deepEqual((await tutor.check({ step: last, problem: PROBLEM, attempt: "10" })).say, "Check the sign.");
  assert.equal(calls, 0);
  reply = { verdict: "wrong", say: "The answer is -Rf/Rin, so try again." };
  const wrong = await tutor.check({ step: first, problem: PROBLEM, attempt: "Rin + Rf" });
  assert.equal(wrong.verdict, "wrong");
  assert.doesNotMatch(wrong.say, /Rf/);
  reply = { verdict: "right", say: "Yes, that's it." };
  assert.equal((await tutor.check({ step: first, problem: PROBLEM, attempt: "minus Rf over Rin" })).say, "Yes, that's it.");
  assert.equal(studied, 2);
  await assert.rejects(tutor.check({ step: first, attempt: "  " }), /Write your answer/);
});
