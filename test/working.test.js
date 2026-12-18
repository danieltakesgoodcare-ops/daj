// "I'm working on…": what DAJ notices so it can show an example beside the chat.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { workingOn, wantsHelp, exampleQuery } = require("../public/working");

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
