// Paste Ready (docs/paste.html): an AI's answer in, Word out.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createHash } = require("node:crypto");
const katex = require("../vendor/katex/katex.min.js");
const { equation } = require("../public/equations");
const markdown = require("../public/markdown");
const { wordParts, zip } = require("../public/office");
const { fromHtml, pick, repair, MISSING } = require("../tools/paste-page/read");
const { build } = require("../tools/paste-page/build");
const { readZip } = require("../zip");

const page = fs.readFileSync(path.join(__dirname, "..", "docs", "paste.html"), "utf8").replace(/\r\n/g, "\n");
/** A formula the way a browser puts it on the clipboard: KaTeX's page without the LaTeX, which browsers leave out. */
const copied = (tex, display = false) => katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: "ignore" }).replace(/<annotation[\s\S]*?<\/annotation>/, "");
const texOf = (text) => (/^\$\$\n([\s\S]*)\n\$\$$/.exec(text) || /^\\\(([\s\S]*)\\\)$/.exec(text) || [])[1];

test("the page on the website is the one these files make", () => {
  assert.equal(page, build(), "run: node tools/paste-page/build.js");
});

test("the page may only run its own scripts and can't connect to anything", () => {
  const rule = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page)[1];
  assert.match(rule, /default-src 'none'/);
  assert.match(rule, /form-action 'none'/);
  assert.doesNotMatch(rule, /connect-src|unsafe-eval|\*|script-src[^;]*unsafe-inline/);
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 7);
  const allowed = /script-src ([^;]+)/.exec(rule)[1].trim().split(/\s+/);
  assert.deepEqual(allowed, scripts.map((s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`));
  assert.doesNotMatch(page.replace(/<script>[\s\S]*?<\/script>/g, ""), /<script[^>]*src=|<link[^>]+stylesheet|<img|<iframe|\son[a-z]+="/);
});

const FORMULAS = [
  String.raw`f_c = \frac{1}{2\pi RC}`, String.raw`\sum_{i=1}^{n} x_i^2 + 3`, String.raw`\int_0^T v(t)\,dt = \sqrt{2}`, String.raw`\begin{bmatrix} 1 & 2 \\ 3 & 4 \end{bmatrix}`, String.raw`\begin{aligned} a &= b + c \\ &= d \end{aligned}`,
  String.raw`\lim_{x \to 0} \frac{\sin x}{x} = 1`, String.raw`\vec{F} = m\,\vec{a}, \quad \hat{x}, \bar{y}`, String.raw`f(x)=\begin{cases} 1 & x>0 \\ 0 & \text{otherwise} \end{cases}`, String.raw`\left( \frac{a}{b} \right)^2`, String.raw`V_{\text{out}} = 5\ \text{V}`,
  String.raw`\boxed{x = 3}`, String.raw`\sin^2(\omega t) + \log_{10} y`, String.raw`\underbrace{a+b}_{c} + \overbrace{x}^{n}`, String.raw`\xrightarrow{\text{heat}} \xrightarrow[b]{a}`, String.raw`90^\circ, 25\,^\circ\text{C}`, String.raw`\oint_C \vec{E}\cdot d\vec{l} = -\frac{d\Phi_B}{dt}`,
  String.raw`{}^{14}_{6}C`, String.raw`\mathcal{L}\{f(t)\} = \int_0^\infty f(t)e^{-st}\,dt`, String.raw`\left.\frac{dv}{dt}\right|_{t=0}`, String.raw`\left(a\middle|b\right)`, String.raw`\max_{x} f(x)`, String.raw`\dot{x} + \ddot{x} + \overline{AB} + \underline{x}`, String.raw`\binom{n}{k} \sqrt[3]{x}`,
  String.raw`\mathbf{A}\mathbf{x} = \mathbf{b}, x \in \mathbb{R}^n`, String.raw`H(s) = \frac{\omega_0^2}{s^2 + 2\zeta\omega_0 s + \omega_0^2}`, String.raw`A_v = -\frac{R_f}{R_1} = -\frac{10\,\text{k}\Omega}{1\,\text{k}\Omega} = -10`, String.raw`f'(x) + g''(x) - y'_1`, String.raw`\overset{!}{=} \underset{x}{\min}\; g`,
  String.raw`P(A \mid B) = \frac{P(A \cap B)}{P(B)}`, String.raw`|x| + \|y\| + \left|\frac{z}{2}\right|`, String.raw`\bigl( a + b \bigr)^2 \big|_{0}^{1}`, String.raw`a \equiv b \pmod{n}`, String.raw`a \bmod b`, String.raw`-x + (-1) - 2`, String.raw`1{,}000 \times 10^{-3}`, String.raw`50\% \text{ of \$5 \& up}`, String.raw`\mathrm{kg\,m/s^2}`,
  String.raw`\begin{array}{c|c} a & b \\ \hline c & d \end{array}`, String.raw`Z = 50\angle 45^\circ`, String.raw`x_{1,2} = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`, String.raw`\nabla \times \mathbf{E} = -\frac{\partial \mathbf{B}}{\partial t}`, String.raw`\operatorname{sinc}(x) \cancel{y}`, String.raw`-20\log_{10}\!\left(\dfrac{f}{f_c}\right)`, String.raw`\vert{}X_C\vert{} = \left\vert{}\frac{1}{j\omega C}\right\vert{}`,
];
const OWN_LINE = [String.raw`E = mc^2 \tag{7}`, String.raw`\begin{align} a &= b \tag{1} \\ c &= d \\ e &= f \tag{7a} \end{align}`, String.raw`\begin{gathered} a = 1 \\ b = 2 \end{gathered}`, String.raw`\begin{equation} y = mx + b \end{equation}`];

test("a formula that was selected and copied is the same equation in Word as the one the AI wrote", () => {
  for (const [list, display] of [[FORMULAS, false], [[...FORMULAS, ...OWN_LINE], true]]) for (const tex of list) {
    const back = texOf(fromHtml(copied(tex, display)));
    assert.ok(back, `nothing came back for ${tex}`);
    assert.equal(equation(back, { display }), equation(tex, { display }), `${tex}\nbecame ${back}`);
  }
});

test("the words, lists and tables around the formulas come along", () => {
  const html = `<html><body><!--StartFragment--><h2>Settling&nbsp;time</h2><p>The time constant is ${copied("\\tau = RC")}, so</p>${copied("t_s = 4\\tau", true)}<p>and it costs $5.</p><ol start="3"><li><p>One ${copied("x^2")}</p></li><li><p><strong>Two</strong></p><ul><li>deep</li></ul></li></ol><table><tbody><tr><th>A</th><th>B|C</th></tr><tr><td>${copied("|x|")}</td><td>2</td></tr></tbody></table><pre><code class="language-matlab">x = 1;\n</code></pre><!--EndFragment--></body></html>`;
  assert.equal(fromHtml(html), ["## Settling time", "The time constant is \\(\\tau = RC\\), so", "$$\nt_s = 4\\tau\n$$", "and it costs $5.", "3. One \\(x^2\\)\n4. **Two**\n  - deep", "| A | B\\|C |\n| --- | --- |\n| \\(\\vert x\\vert \\) | 2 |", "```matlab\nx = 1;\n```"].join("\n\n"));
});

test("formulas from Gemini, MathJax, Wikipedia and AI Studio are found too", () => {
  assert.equal(fromHtml('<p>A <span class="math-inline" data-math="V_{out} &lt; 3"><span class="katex">junk</span></span>.</p>'), "A \\(V_{out} < 3\\).");
  assert.equal(fromHtml('<div class="math-block" data-math="V = IR">x</div>'), "$$\nV = IR\n$$");
  assert.equal(fromHtml('We get <mjx-container data-latex="x^2"><mjx-math></mjx-math></mjx-container>.'), "We get \\(x^2\\).");
  assert.equal(fromHtml('<span class="katex"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">\\frac{1}{2}</annotation></semantics></math></span>'), "\\(\\frac{1}{2}\\)");
  assert.equal(fromHtml('<math alttext="{\\displaystyle E=mc^{2}}"><mi>E</mi></math>'), "\\(E=mc^{2}\\)");
});

test("numbers and dots the page draws itself aren't there twice", () => { // Gemini
  const point = (mark, text) => `<li><div><span>${mark}</span></div><div><div><p><span>${text}</span></p></div></div></li>`;
  assert.equal(fromHtml(`<ol start="1">${point("1.", "One")}${point("2.", "Two")}</ol>`), "1. One\n2. Two");
  assert.equal(fromHtml(`<ul>${point("•", "One")}${point("•", "Two")}</ul>`), "- One\n- Two");
  assert.equal(fromHtml("<ol><li>5.</li><li>7</li></ol>"), "1. 5.\n2. 7");
});

test("\\! pulls things together, so Word doesn't get a gap for it", () => {
  const letters = (tex) => (equation(tex).match(/<m:t[^>]*>[^<]*/g) || []).map((t) => t.replace(/.*>/, "")).join("");
  assert.equal(letters("a\\!b"), "ab");
  assert.equal(letters("a\\,b"), "a\u2009b");
  assert.match(equation("\\log_{10}\\!\\left(x\\right)"), /<m:func>/);
});

test("a formula that only came as a drawing is marked, not lost without a word", () => {
  const html = `<p>It is ${katex.renderToString("x^2", { output: "html" })} here.</p>`;
  assert.equal(fromHtml(html), `It is \\(${MISSING}\\) here.`);
});

test("nothing hidden and nothing that runs comes along", () => {
  const html = 'Good<script>alert(1)</script><style>p{}</style><span style="display:none">secret</span><button>Copy</button><img src=x onerror=alert(1)><span class="sr-only">said</span> <a href="javascript:alert(1)">link</a> <a href="https://example.com/a">site</a>';
  assert.equal(fromHtml(html), "Good link [site](https://example.com/a)");
  assert.doesNotMatch(markdown.toWord('<img src=x onerror=alert(1)> [a](javascript:alert(1)) $\\href{javascript:alert(1)}{x}$', "", { show: true }), /<img|href="javascript/);
});

test("the AI's own Copy button gives the better text, a selected answer the better HTML", () => {
  const html = `<p>We get ${copied("\\frac{1}{2}")}</p>`;
  assert.equal(pick(html, "We get 21").from, "html");
  assert.deepEqual(pick("<p>We get \\(\\frac{1}{2}\\)</p>", "We get \\(\\frac{1}{2}\\)"), { text: "We get \\(\\frac{1}{2}\\)", from: "text" });
  assert.deepEqual(pick("", "Just text"), { text: "Just text", from: "text" });
});

test("formulas that lost their backslashes work again, and normal brackets stay", () => {
  const { text, fixed } = repair("The cutoff (f_c) is\n\n[ f_c = \\frac{1}{2\\pi RC} ]\n\nwhere ( R ) is (see page 3) and f(x) too. The list [1, 2] stays.");
  assert.equal(text, "The cutoff \\(f_c\\) is\n\n$$f_c = \\frac{1}{2\\pi RC}$$\n\nwhere \\(R\\) is (see page 3) and f(x) too. The list [1, 2] stays.");
  assert.equal(fixed, 3);
  assert.equal(repair("Nothing (to do) [ here ]").fixed, 0);
});

test("|H| in a table doesn't start a new column, and prices stay prices", () => {
  const text = "| Value | Is |\n| --- | --- |\n| $|H|$ at $f_c$ | 0.707 |\n| a\\|b | $5 |";
  for (const math of [false, true]) {
    const rows = markdown.parse(text, { math })[0].rows.map((r) => r.map(markdown.plain));
    assert.deepEqual(rows, [["Value", "Is"], ["|H| at f_c", "0.707"], ["a|b", "$5"]]);
  }
  assert.equal(markdown.plain(markdown.parse("It costs $5 or $10, |a| or $|b.")[0].runs), "It costs $5 or $10, |a| or $|b.");
});

test("a heading keeps the # of C#", () => {
  const title = (t) => markdown.plain(markdown.parse(t)[0].runs);
  assert.equal(title("# Learn C#"), "Learn C#");
  assert.equal(title("## Results ##"), "Results");
  assert.equal(title("# C# ##  "), "C#");
});

const TEXT = "# Lab 4\n\nWe measured $f_c$ here.\n\n## Results\n\n$$f_c = \\frac{1}{2\\pi RC} \\tag{1}$$\n\nwhere $R$ is known.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n";
test("the saved school paper is a Word file with the look of a paper", () => {
  const files = readZip(Buffer.from(zip(wordParts(TEXT, "", { look: "school" }))), /./);
  const part = (name) => files.find((f) => f.name === name)?.data.toString("utf8");
  assert.ok(part("[Content_Types].xml"));
  assert.match(part("word/styles.xml"), /Times New Roman/);
  assert.match(part("word/styles.xml"), /w:line="480"/); // double-spaced
  assert.match(part("word/header1.xml"), / PAGE /);
  assert.equal((part("word/document.xml").match(/<m:oMath[ >]/g) || []).length, 3);
  for (const f of files) { const open = f.data.toString("utf8").match(/<[a-zA-Z][^>]*[^/]>|<[a-zA-Z]>/g)?.length ?? 0; assert.equal(open, f.data.toString("utf8").match(/<\/[a-zA-Z]/g)?.length ?? 0, `${f.name} doesn't close everything`); }
});

test("the copied version has real equations for Word and readable ones for the rest", () => {
  const web = {}; // these files as a page loads them
  web.window = web;
  vm.createContext(web);
  for (const f of ["vendor/katex/katex.min.js", "public/equations.js", "public/markdown.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), web);
  for (const look of ["", "school"]) {
    const html = web.dajMarkdown.toWord(TEXT, look);
    assert.equal((html.match(/<m:oMath /g) || []).length + (html.match(/<m:oMathPara /g) || []).length, 3);
    assert.equal((html.match(/<!\[if !msEquation\]>/g) || []).length, 3);
  }
  assert.match(web.dajMarkdown.toWord(TEXT, "school"), /Times New Roman/);
});

test("broken and very long input doesn't stop the page", () => {
  const long = (s) => s.repeat(Math.ceil(100000 / s.length));
  const spaces = " ".repeat(100000);
  const html = [long("<div>"), long("<"), `<a ${long('b="')}`, long("<!--"), `<table>${long("<tr><td>a|b")}`, long("<ul><li>a"), long("<blockquote>a"), long("<b>a"), `<math>${long("<msup><mi>x</mi>")}`, `<math>${long('<mi mathvariant="normal">k</mi>')}`, long('<span class="katex"><span class="tag">')];
  const text = [`# a${spaces}b`, `a|b\n${spaces}x`, `a|b\n|${spaces}x`, `\\frac ${long("( \\frac ")}`, `\\alpha\n${long("[ x\n")}`, `$$${"\\sum ".repeat(20000)}$$`];
  for (const input of html) { const t = Date.now(); fromHtml(input); assert.ok(Date.now() - t < 5000, `${input.slice(0, 30)} took ${Date.now() - t} ms`); }
  for (const input of text) { const t = Date.now(); markdown.toWord(repair(input).text, "school"); markdown.parse(input); assert.ok(Date.now() - t < 5000, `${input.slice(0, 30)} took ${Date.now() - t} ms`); }
});
