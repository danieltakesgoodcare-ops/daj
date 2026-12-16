const test = require("node:test");
const assert = require("node:assert");
const { wants, titleFrom, PROMPTS } = require("../public/make");
const markdown = require("../public/markdown");

test("a request for a file is spotted, with its kind", () => {
  for (const [text, ext] of [
    ["make me a Word doc about op amps", ".docx"], ["Write a 2 page word document on trusses", ".docx"], ["put this in word", ".docx"], ["can you turn that into a google doc?", ".docx"], ["Create a document that explains KVL", ".docx"],
    ["make a powerpoint on diodes", ".pptx"], ["Make slides about filters", ".pptx"], ["turn my notes into a slide deck", ".pptx"], ["create a 10 slide presentation for my lab", ".pptx"], ["I need a short powerpoint presentation on Bode plots", ".pptx"],
    ["make an excel sheet of resistor values", ".xlsx"], ["Put the results in a spreadsheet", ".xlsx"], ["export that as a csv", ".csv"],
    ["give me a study guide as a pdf", ".pdf"], ["make a PDF document of this", ".pdf"], ["write a summary and save it as a PDF", ".pdf"],
    ["write a matlab script that plots a sine wave", ".m"], ["make me a .m file for lab 3", ".m"], ["create a spice netlist for an RC filter", ".cir"], ["make a multisim file of a voltage divider", ".cir"],
    ["write an assembly program that blinks an LED", ".asm"], ["make a python script to read a csv", ".py"],
  ]) assert.equal(wants(text), ext, text);
});

test("questions and other requests are left alone", () => {
  for (const text of [
    "How do I make a PowerPoint look better?", "what is in this word document?", "Summarize this pdf", "Give me a summary of this Word doc", "give me feedback on a powerpoint I made", "write a 500 word essay on ethics",
    "explain the matlab code", "make flashcards for my presentation", "write a word problem about speed", "make a list of key ideas from the slides", "Write MATLAB code to add two numbers", "is there a way to create a pdf?", "make this shorter",
  ]) assert.equal(wants(text), "", text);
});

test("a file without a title is named after the request", () => {
  assert.equal(titleFrom("write a matlab script that plots a sine wave", ".m"), "sine wave");
  assert.equal(titleFrom("write me a matlab script that plots a binomial pmf with n=20 p=0.3", ".m"), "binomial pmf with n=20 p=0.3");
  assert.ok(titleFrom("make a spice netlist for a very long winded circuit that has many parts and goes on and on forever", ".cir").length <= 60);
  assert.ok(Object.keys(PROMPTS).length > 10);
});

test("Markdown becomes safe HTML, with lists, tables and readable formulas", () => {
  const html = markdown.toHtml("# T\n\n- a\n    - b\n- <img src=x onerror=1>\n\n| A | B |\n|:-:|---|\n| 1 | 2 |\n\n$V_{out} = \\frac{R_2}{R_1 + R_2} V_{in}$ costs $5 and $6");
  assert.match(html, /<ul><li>a<ul><li>b<\/li><\/ul><\/li><li>&lt;img/);
  assert.match(html, /<th>A<\/th>/);
  assert.match(html, /V_out = R₂\/\(R₁ \+ R₂\) V_in costs \$5 and \$6/);
  assert.ok(!/<img|onerror=1>(?!<)/.test(html.replace(/&lt;img src=x onerror=1&gt;/, "")));
  assert.equal(markdown.toHtml("[x](javascript:alert(1))").includes("<a"), false);
});
