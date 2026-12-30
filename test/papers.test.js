"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const { layoutOf, createPapers } = require("../papers"), { linkOf, searchFor, outline } = require("../public/paper");
const PAPER = `Filter Lab
Table of Contents
Introduction ........ 2
Results ........ 4
1. Introduction
A secret sentence nobody else may copy [1].
2. Theory
See Figure 1 and Figure 2. The cutoff is in Table 1.
III. Experimental Setup
Fig. 1 shows it again.
4. Results and Discussion:
Table 2 has the values (see [2]).
Conclusions
It worked.
References
[1] A. Made, "Filters for everybody," Journal of Tests, vol. 1, 2019, doi: 10.1234/abc.5.
[2] B. Up, Circuits, 3rd ed. New York: Press, 2015. https://example.org/
circuits.
Appendix A
Raw data 2020 that is not a source at all, really.`;

test("the layout comes from the headings, and the contents page doesn't count twice", () => {
  const p = layoutOf(PAPER);
  assert.deepEqual(p.sections, ["Introduction", "Background", "Methods", "Results", "Conclusion", "References", "Appendix"]);
  assert.equal(p.figures, 2); assert.equal(p.tables, 2); assert.match(p.style, /\[1\]/);
  assert.deepEqual(p.sources.map((x) => x.link), ["https://doi.org/10.1234/abc.5", "https://example.org/circuits"]);
  assert.deepEqual(layoutOf("Objectives and Introduction\nx\nExperimental Materials and Methods\nx\nExperimental Results and Discussion\nx\nConclusion and Summary\t9\nx\nThe results and the method and a lot more\n").sections, ["Introduction", "Methods", "Results", "Conclusion"]);
  assert.equal(layoutOf("Homework 3\nProblem 1\nV = IR\nProblem 2"), null, "homework isn't a paper");
  assert.match(layoutOf("Abstract\nx\nMethods\ny (Smith, 2020)\nDiscussion\nz").style, /author and year/);
});

test("nobody's sentences come along, only section names, counts and sources", async () => {
  const all = [{ path: "Labs/Filter lab.docx", name: "Filter lab.docx", place: "shared", full: "a", whose: "Community" }, { path: "HW 1.pdf", name: "HW 1.pdf", place: "organized", full: "b", whose: "Yours" }, { path: "photo.png", name: "photo.png", place: "organized", full: "c", whose: "Yours" }, { path: "broken report.pdf", name: "broken report.pdf", place: "shared", full: "d", whose: "Community" }];
  const read = [], r = await createPapers({ files: async () => all, read: async (f) => { read.push(f); if (f === "d") throw new Error("broken"); return f === "a" ? PAPER : "Problem 1"; } }).find("EEE-202", "lab report on filter design");
  assert.equal(r.papers.length, 1); assert.equal(r.papers[0].name, "Filter lab"); assert.ok(!read.includes("c"));
  assert.ok(!JSON.stringify(r).includes("secret")); assert.ok(!outline("My lab", r.plan).includes("secret"));
  assert.ok(r.plan.find((s) => s.name === "Results").on);
  const none = await createPapers({ files: async () => [], read: async () => "" }).find("X", "");
  assert.deepEqual(none.plan.map((s) => s.name), ["Introduction", "Results", "Conclusion", "References"], "still an outline without examples");
});

test("a source opens at its own link, or as a search for its title", () => {
  assert.equal(linkOf("See https://a.edu/x)."), "https://a.edu/x"); assert.equal(linkOf("no link"), "");
  assert.match(searchFor('A. Made, "A long enough title here," 2019'), /q=A%20long%20enough%20title%20here/);
});
