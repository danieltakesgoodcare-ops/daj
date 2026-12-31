// Typeset formulas: found where they are, left alone where they aren't, and harmless when they're broken.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const page = { console };
page.window = page;
vm.createContext(page);
for (const f of ["vendor/katex/katex.min.js", "public/markdown.js", "public/cite.js"]) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), page);
const html = (t) => page.dajMarkdown.toHtml(t, { math: true });

test("a file link the AI made up shows as its name, a web link stays a link, and formulas like h[n](x) stay as they are", () => {
  assert.match(html("See [Lab 3.pdf](file://localhost/Users/someone/Lab%203.pdf#page=1)."), /See Lab 3\.pdf\./);
  assert.match(html("See [the guide](https://example.com/a)."), /<a href="https:\/\/example\.com\/a"[^>]*>the guide<\/a>/);
  assert.match(html("The output is h[n](x)."), /h\[n\]\(x\)/);
});

test("formulas are typeset inline and on their own line", () => {
  assert.match(html("The cutoff is $f_c = \\frac{1}{2\\pi RC}$."), /^<p>The cutoff is <span class="katex">.*mfrac.*<\/span>\.<\/p>$/s);
  assert.match(html("$$\nV = \\begin{bmatrix} 1 \\\\ 2 \\end{bmatrix}\n$$"), /katex-display/);
  assert.match(html("\\(A_v\\) and \\[x^2\\]"), /katex.*katex-display/s);
});
test("prices and code stay as they are", () => {
  assert.equal(html("It costs $5 and then $10 more."), "<p>It costs $5 and then $10 more.</p>");
  assert.match(html("Type `$x$` here"), /<code>\$x\$<\/code>/);
  assert.match(html("```matlab\ny = '$a_b$';\n```"), /<pre><code>y = &#39;\$a_b\$&#39;;<\/code><\/pre>/);
});
test("a number between two dollar signs loses them, prices keep theirs", () => {
  assert.equal(html("At $0.707$ of the input ($-3$ dB), with $10,000$ ohms."), "<p>At 0.707 of the input (-3 dB), with 10,000 ohms.</p>");
  assert.equal(page.dajMarkdown.plainMath("$10,000$ ohms"), "10,000 ohms");
  for (const price of ["It costs $5,$10 or $1,000 now.", "From $5-$10, or $20.", "$5, $10, $15"]) assert.equal(html(price), `<p>${price}</p>`);
});
test("a broken or sneaky formula is only text", () => {
  assert.doesNotMatch(html("$\\frac{a}{$ and <img src=x onerror=1>"), /<img/);
  assert.doesNotMatch(html("$\\href{javascript:alert(1)}{x_1}$"), /href="javascript/);
  assert.doesNotMatch(html("$\\htmlData{a=b}{x_1} <img src=x>$"), /<img/);
  assert.equal(html("sneaky \uE0100\uE011 text"), "<p>sneaky 0 text</p>");
});
test("without the option, and in files DAJ saves, formulas still read as plain text", () => {
  assert.equal(page.dajMarkdown.toHtml("$f_c = \\frac{1}{2}$"), "<p>f_c = 1/2</p>");
  assert.equal(require("../public/markdown").plainMath("$\\frac{V}{R}$"), "V/R");
});
test("a formula can still be matched to your file", () => {
  const r = page.dajCite.cite(page.dajMarkdown.parse("The cutoff frequency is $f_c = \\frac{1}{2\\pi R C}$.", { math: true }), [{ text: "The cutoff frequency is fc = 1/(2 pi R C)." }]);
  assert.equal(r.matched, 1);
});

test("marks around your files that a small model copied don't show in the answer", () => {
  const { toHtml } = require("../public/markdown");
  assert.equal(toHtml('<<<FILE name="a.pdf" from="My files: a.pdf">>>\nV = IR\n<<<END FILE>>>'), toHtml("V = IR"));
  assert.equal(toHtml(">>END FILE LIST>>>\nIt is 220 ohms."), toHtml("It is 220 ohms."));
  assert.match(toHtml("```\ncat a >> FILE\n```"), /&gt;&gt; FILE/);
});
