// "I'm working on…": what DAJ notices so it can show an example beside the chat.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { workingOn, wantsHelp, pickExample, exampleQuery } = require("../public/working");

test("notices what you're working on", () => {
  assert.equal(workingOn("yo I am working on topic 6 essay for STG-242"), "topic 6 essay for STG-242");
  assert.equal(workingOn("I'm working on the lab 3 report, can you help?"), "lab 3 report");
  assert.equal(workingOn("im working on my CLC paper and need help with the intro"), "CLC paper");
  assert.equal(workingOn("I'm currently stuck on homework 7. Where do I start?"), "homework 7");
  assert.equal(workingOn("Is DAJ currently working on Windows?"), "");
  assert.equal(workingOn("Is the server now working on port 80?"), "");
  assert.equal(workingOn("I'm starting on the Bode plot worksheet right now"), "Bode plot worksheet");
  assert.equal(workingOn("I'm working on it"), "");
  assert.equal(workingOn("What is a Bode plot?"), "");
  assert.equal(workingOn("the team is working on robots"), "");
});

test("notices when you ask for help, and searches for an example", () => {
  assert.ok(wantsHelp("need help on it"));
  assert.ok(wantsHelp("can you help me with the intro"));
  assert.ok(wantsHelp("I'm stuck"));
  assert.ok(!wantsHelp("what is the cutoff frequency?"));
  assert.ok(!wantsHelp("the loop is stuck on line 3"));
  assert.equal(exampleQuery("topic 6 essay for STG-242"), "example topic 6 essay for STG-242");
});

test("notices schoolwork you ask for help with, but not every question", () => {
  assert.equal(workingOn("help me with my lab 3 report"), "lab 3 report");
  assert.equal(workingOn("I need help on the topic 6 essay for STG-242, where do I start?"), "topic 6 essay for STG-242");
  assert.equal(workingOn("I have to write a reflection paper but I don't know how"), "reflection paper");
  assert.equal(workingOn("I’m working on homework 7"), "homework 7");
  assert.equal(workingOn("help me with Ohm's law"), "");
  assert.equal(workingOn("need help on it"), "");
  assert.equal(workingOn("can you help me do this"), "");
});

test("picks the example with the right number, and none rather than a wrong one", () => {
  const files = (...paths) => paths.map((path) => ({ path, name: path.split("/").pop() }));
  const pick = (what, list, sure = false) => pickExample(what, list, sure)?.path;
  assert.equal(pick("topic 6 essay", files("old/Topic 5 essay.docx", "old/Topic_06 essay.docx")), "old/Topic_06 essay.docx");
  assert.equal(pick("topic 7 essay", files("old/Topic 5 essay.docx", "old/Topic 6 essay.docx"), true), undefined);
  assert.equal(pick("lab 3 report", files("Lab 13 report.docx"), true), undefined);
  assert.equal(pick("hw 7", files("Homework 7.pdf")), "Homework 7.pdf");
  assert.equal(pick("topic 6 essay", files("Essay sample.docx")), "Essay sample.docx");
  assert.equal(pick("CLC paper", files("Topic 5/CLC paper.docx"), true), "Topic 5/CLC paper.docx");
  assert.equal(pick("bridge project", files("notes about a bridge.txt")), undefined);
});
