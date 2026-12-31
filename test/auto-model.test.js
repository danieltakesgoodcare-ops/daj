// Checks for Auto (best for this question): which model on this computer it picks, and what it says about it.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { chooseModel, niceName, kindOf } = require("../public/auto-model");

// DAJ's AI lists its models smallest first.
const ALL = ["llama3.2-3b", "phi4-mini", "qwen3.5-4b", "nemotron-3-nano-4b", "mistral-7b", "deepseek-r1-8b"];
const pick = (q) => chooseModel({ installed: ALL, visionModel: "qwen3.5-4b", ...q });

test("a picture goes to the model that can see", () => {
  const r = pick({ text: "What is this?", pictures: 1 });
  assert.equal(r.model, "qwen3.5-4b");
  assert.equal(r.reason, "picture");
  assert.match(r.note, /^Auto picked Qwen 3\.5 because it can look at pictures\.$/);
});

test("a picture with no model that can see says so in plain words", () => {
  const r = pick({ text: "What is this?", pictures: 2, visionModel: "" });
  assert.equal(r.model, "qwen3.5-4b");
  assert.match(r.note, /None of your models can look at pictures/);
});

test("a picture wins over a math question", () => {
  assert.equal(pick({ text: "Solve the equation in this photo", pictures: 1 }).reason, "picture");
});

test("math, proofs, physics, engineering, code and step by step go to DeepSeek R1", () => {
  for (const text of [
    "Solve 3x + 4 = 19 for x",
    "Find the derivative of sin(x) * x^2",
    "Prove that the square root of 2 is irrational",
    "A car's velocity goes from 0 to 30 m/s in 5 s. What's its acceleration?",
    "Draw the free body diagram for this beam and find the reactions",
    "Why does my Python loop never stop?",
    "Explain photosynthesis step by step",
    "What is 12 * 7?",
  ]) {
    const r = pick({ text });
    assert.equal(r.model, "deepseek-r1-8b", text);
    assert.equal(r.reason, "reasoning", text);
  }
});

test("the note names the kind of question", () => {
  assert.equal(pick({ text: "Integral of 1/x? Solve it" }).note, "Auto picked DeepSeek R1 for this math question. It thinks it through first, so it's slower.");
  assert.match(pick({ text: "Fix this code please" }).note, /for this code question/);
  assert.match(pick({ text: "Walk me through it step-by-step" }).note, /for this step-by-step question/);
  assert.match(pick({ text: "What is torque in physics" }).note, /for this physics question/);
  assert.match(pick({ text: "Help with my statics engineering homework" }).note, /for this engineering question/);
});

test("without DeepSeek R1, math goes to Qwen and says where to get R1", () => {
  const r = chooseModel({ text: "Solve x^2 - 4 = 0", installed: ["llama3.2-3b", "qwen3.5-4b"] });
  assert.equal(r.model, "qwen3.5-4b");
  assert.equal(chooseModel({ text: "Solve 2x + 3 = 11", installed: ["qwen3.5:4b"], fixed: true }).note, "Auto picked Qwen 3.5 for this math question.", "a home server can't add one");
  assert.match(r.note, /^Auto picked Qwen 3\.5 for this math question\. DeepSeek R1 would think it through more carefully\. You can get it in Settings, More AI models\.$/);
});

test("short or simple questions go to the smallest model", () => {
  for (const text of ["When is my lab report due?", "hi", "Define osmosis", "What does the word ubiquitous mean when people use it in an essay about cities?"]) {
    const r = pick({ text });
    assert.equal(r.model, "llama3.2-3b", text);
    assert.equal(r.reason, "short", text);
  }
  assert.match(pick({ text: "hi" }).note, /^Auto picked Llama 3\.2 3B because it's the quickest for a short question\.$/);
});

test("the smallest model is never DeepSeek R1, even when it's listed first", () => {
  assert.equal(chooseModel({ text: "hi", installed: ["deepseek-r1-8b", "qwen3.5-4b"] }).model, "qwen3.5-4b");
});

test("long files or class files go to Qwen 3.5", () => {
  const files = pick({ text: "Summarize this", fileChars: 20000 });
  assert.equal(files.model, "qwen3.5-4b");
  assert.equal(files.reason, "files");
  assert.match(files.note, /to read your files/);
  const course = pick({ text: "What's on the next quiz?", classFiles: true });
  assert.equal(course.model, "qwen3.5-4b");
  assert.match(course.note, /^Auto picked Qwen 3\.5 to read your class files\.$/);
});

test("a short question with a small file isn't sent to the smallest model", () => {
  assert.equal(pick({ text: "Fix the grammar", fileChars: 800 }).reason, "default");
});

test("everything else goes to Qwen 3.5", () => {
  const r = pick({ text: "Can you help me plan an essay about the causes of the French Revolution and what historians disagree about?" });
  assert.equal(r.model, "qwen3.5-4b");
  assert.equal(r.reason, "default");
  assert.equal(r.note, "Auto picked Qwen 3.5 for this question.");
});

test("without Qwen, the default is the model picked before, then the first one", () => {
  const long = "Can you help me plan an essay about the causes of the French Revolution and what historians disagree about?";
  assert.equal(chooseModel({ text: long, installed: ["llama3.2-3b", "mistral-7b"], fallback: "mistral-7b" }).model, "mistral-7b");
  assert.equal(chooseModel({ text: long, installed: ["llama3.2-3b", "mistral-7b"] }).model, "llama3.2-3b");
});

test("works with Ollama-style names", () => {
  const installed = ["qwen3.5:4b", "deepseek-r1:8b", "llama3.2:3b"];
  assert.equal(chooseModel({ text: "Solve 2+2", installed }).model, "deepseek-r1:8b");
  assert.equal(chooseModel({ text: "Summarize it", installed, classFiles: true }).model, "qwen3.5:4b");
});

test("online models are never picked", () => {
  const installed = ["online:groq:openai/gpt-oss-120b", "qwen3.5-4b"];
  for (const q of [{ text: "hi" }, { text: "Solve 2+2" }, { text: "Look", pictures: 1, visionModel: "online:groq:openai/gpt-oss-120b" }]) {
    assert.equal(chooseModel({ ...q, installed }).model, "qwen3.5-4b");
  }
  assert.equal(chooseModel({ text: "hi", installed: ["online:groq:x"] }).model, "");
});

test("no models means no pick", () => {
  assert.deepEqual(chooseModel({ text: "hi", installed: [] }), { model: "", reason: "none", note: "" });
});

test("everyday words aren't mistaken for math or code", () => {
  for (const text of ["What's the current due date for the essay?", "Help me integrate quotes into my essay", "Is the energy of this paragraph too low?", "What time is it in Java, Indonesia"]) {
    assert.notEqual(kindOf(text) === "math" || kindOf(text) === "physics", true, text);
  }
});

test("friendly names", () => {
  assert.equal(niceName("deepseek-r1-8b"), "DeepSeek R1");
  assert.equal(niceName("qwen3.5:4b"), "Qwen 3.5");
  assert.equal(niceName("phi4-mini"), "Phi-4 mini");
  assert.equal(niceName("something-else"), "something-else");
});
