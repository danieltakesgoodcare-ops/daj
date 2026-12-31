// Formulas as real Word equations: in saved Word files and on the clipboard. What Word would refuse to open must never be written.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { equation } = require("../public/equations");
const markdown = require("../public/markdown");
const { make, printable } = require("../makers");
const { readZip } = require("../zip");

const root = path.join(__dirname, "..");
const page = { console };
page.window = page;
vm.createContext(page);
for (const f of ["vendor/katex/katex.min.js", "public/equations.js", "public/markdown.js"]) vm.runInContext(fs.readFileSync(path.join(root, f), "utf8"), page);
const toWord = (t) => page.dajMarkdown.toWord(t);
const documentOf = async (text) => readZip(await make(".docx", text, "Test"), /^word\/document\.xml$/)[0].data.toString("utf8");
/** Without the parts that say nothing about the formula: easier to read in a test. */
const bare = (tex, options) => equation(tex, options).replace(/<w:rPr>.*?<\/w:rPr>/g, "").replace(/ xml:space="preserve"/g, "").replace(/<m:r><m:t>([^<]*)<\/m:t><\/m:r>/g, "[$1]").replace(/<m:rPr><m:sty m:val="p"\/><\/m:rPr>/g, "p:");

const FORMULAS = ["f_c = \\frac{1}{2\\pi RC}", "\\sum_{i=1}^{n} x_i^2 + 3", "\\int_0^T v(t)\\,dt = \\sqrt{2}", "\\begin{bmatrix} 1 & 2 \\\\ 3 & \\end{bmatrix}", "\\begin{aligned} a &= b + c \\\\ &= d \\end{aligned}", "\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1",
  "\\vec{F} = m\\,\\vec{a}, \\quad \\hat{x}, \\bar{y}, \\dot{x}, \\widehat{abc}, \\overrightarrow{AB}, \\underline{x}, \\overline{AB}", "f(x)=\\begin{cases} 1 & x>0 \\\\ 0 & \\text{otherwise} \\end{cases}", "\\left( \\frac{a}{b} \\right)^2", "V_{\\text{out}} = 5\\ \\text{V}", "\\boxed{x = 3}", "\\sin^2(\\omega t) + \\log_{10} y",
  "\\ln\\left(\\frac{a}{b}\\right)+c", "\\underbrace{a+b}_{c} + \\overbrace{x}^{n}", "\\xrightarrow{\\text{heat}} \\xrightarrow[b]{a}", "90^\\circ, 25\\,^\\circ\\text{C}", "\\oint_C \\vec{E}\\cdot d\\vec{l} = -\\frac{d\\Phi_B}{dt}", "\\iint_S f \\, dA", "{}^{14}_{6}C", "\\mathcal{L}\\{f(t)\\} = \\int_0^\\infty f(t)e^{-st}\\,dt",
  "\\left.\\frac{dv}{dt}\\right|_{t=0}", "\\left(a\\middle|b\\right)", "\\not= a \\cancel{x} \\sout{y} \\phase{45^\\circ}", "\\sum_{i}\\sum_{j} a_{ij}", "\\binom{n}{k} \\sqrt[3]{x}", "\\mathbf{A}\\mathbf{x} = \\mathbf{b}, x \\in \\mathbb{R}^n, \\mathfrak{g}, \\mathtt{a}, \\mathsf{b}, \\boldsymbol{\\beta}", "\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix} = ad - bc",
  "f'(x), x'' , \\phantom{x} y", "\\overset{!}{=} \\underset{x}{\\min}\\; g", "\\bigl( a + b \\bigr)^2 \\big|_{0}^{1}", "|x| + \\|y\\| + \\left|\\frac{z}{2}\\right|", "a < b > c \\& d \\%", "\\int", "\\sum", "\\sin", "\\log_2", "\\frac{}{}", "\\sqrt{}", "x^{}", "\\begin{array}{c|c} a & b \\\\ \\hline c & d \\end{array}", "a \\\\ b", "\\sin\\cos x", "\\max(a, b", "f(x))"];
// Which parts each kind of thing may have, and in which order. Word calls a file with anything else damaged.
const PARTS = {
  oMathPara: /^(oMath )+$/, f: /^(fPr )?num den $/, sSup: /^e sup $/, sSub: /^e sub $/, sSubSup: /^e sub sup $/, nary: /^naryPr sub sup e $/, rad: /^(radPr )?deg e $/, d: /^dPr (e )+$/, func: /^fName e $/, limLow: /^e lim $/, limUpp: /^e lim $/,
  acc: /^accPr e $/, bar: /^barPr e $/, groupChr: /^groupChrPr e $/, borderBox: /^(borderBoxPr )?e $/, phant: /^phantPr e $/, eqArr: /^(eqArrPr )?(e )+$/, m: /^mPr (mr )+$/, mr: /^(e )+$/, r: /^(rPr )?(w:rPr t |w:br )$/, naryPr: /^chr limLoc (subHide )?(supHide )?$/, dPr: /^begChr (sepChr )?endChr $/,
  groupChrPr: /^chr pos vertJc $/, borderBoxPr: /^(hideTop hideBot hideLeft hideRight )?(strikeH )?(strikeBLTR )?(strikeTLBR )?$/, mPr: /^plcHide mcs $/, rPr: /^(nor |(scr )?(sty )?)$/, mc: /^mcPr $/, mcPr: /^count mcJc $/, mcs: /^(mc )+$/,
};
/** Goes through the tags: each one closed, each one's parts in order, no empty place Word would draw a box in. */
function check(xml, name) {
  const open = [{ tag: "", kids: "" }];
  for (const [, end, tag, shut] of xml.matchAll(/<(\/?)([\w:]+)(?:\s[^<>]*?)?(\/?)>/g)) {
    const short = tag.replace(/^m:/, "");
    if (end) {
      const el = open.pop();
      assert.equal(el.tag, short, `${name}: tags cross`);
      if (PARTS[short]) assert.match(el.kids, PARTS[short], `${name}: the parts of ${short}`);
      if (["e", "num", "den", "sub", "sup", "deg", "lim", "fName"].includes(short) && open.at(-1).tag !== "mr") assert.notEqual(el.kids, "", `${name}: an empty ${short}`);
    } else {
      open.at(-1).kids += `${short} `;
      if (!shut) open.push({ tag: short, kids: "" });
    }
  }
  assert.equal(open.length, 1, `${name}: a tag stays open`);
}

test("every formula becomes an equation Word can open, in a file and on the clipboard", () => {
  for (const tex of FORMULAS) for (const display of [false, true]) {
    const xml = equation(tex, { display });
    assert.match(xml, display ? /^<m:oMathPara><m:oMath>.+<\/m:oMath><\/m:oMathPara>$/ : /^<m:oMath>.+<\/m:oMath>$/, tex);
    check(xml, tex);
    const pasted = equation(tex, { display, paste: true });
    assert.match(pasted, /^<m:oMath(Para)? xmlns:m="http:\/\/schemas\.microsoft\.com\/office\/2004\/12\/omml">/);
    assert.equal(pasted.replace(/<[^>]*>|&nbsp;| /g, "").replace(/&#?\w+;/g, "?"), xml.replace(/<[^>]*>| /g, "").replace(/&#?\w+;/g, "?"), `${tex}: both have the same letters`);
  }
});
test("what belongs to a sum, a function or a bracket stays with it", () => {
  assert.equal(bare("\\sum_{i=1}^{n} x_i + 3"), '<m:oMath><m:nary><m:naryPr><m:chr m:val="∑"/><m:limLoc m:val="subSup"/></m:naryPr><m:sub>[i=1]</m:sub><m:sup>[n]</m:sup><m:e><m:sSub><m:e>[x]</m:e><m:sub>[i]</m:sub></m:sSub></m:e></m:nary>[+3]</m:oMath>');
  assert.match(bare("\\int (a + b)\\,dt = 1"), /<m:e>\[\(a\+b\)\].*\[dt\]<\/m:e><\/m:nary>\[=1\]/);
  assert.match(bare("\\int -x\\,dx"), /<m:e>\[−x\]/, "a minus in front belongs to it");
  assert.match(bare("\\max_{x} f(x) + 1"), /<m:e>\[f\(x\)\]<\/m:e><\/m:func>\[\+1\]/);
  assert.match(bare("\\sin(\\omega t) \\cos x"), /<m:func><m:fName><m:r>p:<m:t>sin<\/m:t><\/m:r><\/m:fName><m:e>\[\(ωt\)\]<\/m:e><\/m:func>.*cos.*<m:e>\[x\]<\/m:e><\/m:func>/);
  assert.match(bare("\\left.\\frac{dv}{dt}\\right|_{t=0}"), /<m:begChr m:val=""\/><m:endChr m:val="\|"\/>/);
});
test("equation numbers stay: at the right edge for one line, behind the line in a longer one", () => {
  assert.match(bare("x = 1 \\tag{2}", { display: true }), /<m:eqArr><m:eqArrPr><m:maxDist m:val="1"\/><\/m:eqArrPr><m:e>\[x=1#\].*\(2\)/);
  assert.match(bare("\\begin{align*} a &= b \\tag{1} \\\\ c &= d \\end{align*}", { display: true }), /\[a&amp;=b\].*\(1\).*<m:e>\[c&amp;=d\]<\/m:e><\/m:eqArr>/);
  assert.doesNotMatch(bare("\\begin{equation*} y = mx + b \\end{equation*}", { display: true }), /<m:m>|eqArr/, "one line needs no table around it");
});
test("signs that are two in the web's math are one in Word", () => {
  assert.equal(bare("a \\neq b"), "<m:oMath>[a≠b]</m:oMath>");
  assert.equal(bare("90^\\circ"), "<m:oMath>[90°]</m:oMath>");
});
test("a formula KaTeX can't read makes no equation, and prices are no formulas", async () => {
  for (const tex of ["\\frac{a}{", "\\nosuchthing{x}", ""]) assert.equal(equation(tex), "", tex);
  assert.doesNotMatch(equation("\\href{javascript:alert(1)}{x}"), /javascript/);
  const xml = await documentOf("Broken $\\frac{a}{$ here, and it costs $5 or $10.");
  assert.doesNotMatch(xml, /<m:oMath>/);
  assert.match(xml, /costs \$5 or \$10\./);
});

test("a saved Word file has the equations where they were", async () => {
  const xml = await documentOf("# Lab\n\nThe gain is $A_v = -\\frac{R_f}{R_1}$, so\n\n$$V = 2.$$\n\n1. **First**\n   $$x = 1$$\n   then $y$\n2. $z$\n\n| $f_c$ | Hz |\n| --- | --- |\n| $f_c$ | 5 |");
  check(xml.match(/<w:body>.*<\/w:body>/s)[0].replace(/<w:t( [^>]*)?>[^<]*<\/w:t>/g, "").replace(/ w:[\w-]+="[^"]*"/g, ""), "the whole page");
  assert.match(xml, /xmlns:m="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/math"/);
  assert.equal(xml.match(/<m:oMath>/g).length, 7);
  assert.equal(xml.match(/<m:oMathPara>/g).length, 2, "only the two on a line of their own");
  assert.match(xml, /<w:p><w:pPr><w:pStyle w:val="ListParagraph"\/><w:ind w:left="720"\/><\/w:pPr><m:oMathPara>/, "a formula stays under its point");
  assert.match(xml, /<\/m:oMath><w:r><w:t xml:space="preserve"> <\/w:t><\/w:r><\/w:p><\/w:tc>/, "alone in a cell, it isn't moved to the middle");
  assert.doesNotMatch(xml, /[\uE000-\uF8FF]|\\frac|\$/);
});
test("a PDF shows the same formulas, typeset with KaTeX's own fonts from this computer", () => {
  const html = printable("# Lab\n\nThe gain is $\\frac{a}{b}$.", "Lab");
  assert.match(html, /<link rel="stylesheet" href="file:\/\/\/[^"]*vendor\/katex\/katex\.min\.css">/);
  assert.match(html, /mfrac/);
  assert.doesNotMatch(html, /<script|https?:\/\/(?!www\.w3\.org)/);
});

test("copied for Word: real equations for Word, readable text for everyone else", () => {
  const html = toWord("# Title\n\nThe gain $\\frac{a}{b}$ is **big**.\n\n$$x^2$$\n\n| A | $f_c$ |\n| --- | --- |\n| 1 | 2 |");
  assert.match(html, /^<div style="font-family:Calibri,Arial,sans-serif"><h1>Title<\/h1><p>The gain <!--\[if gte msEquation 12\]><m:oMath [^>]*>.*?<!\[endif\]--><!\[if !msEquation\]>a\/b<!\[endif\]> is <b>big<\/b>\.<\/p>/);
  assert.match(html, /<p align="center"><!--\[if gte msEquation 12\]><m:oMathPara /);
  assert.match(html, /<table border="1"[^>]*><tr><th align="left">/);
  const others = html.replace(/<!--.*?-->/g, "").replace(/<!\[[^\]]*\]>/g, "");
  assert.doesNotMatch(others, /m:|omml/, "nothing of Word's part is left for the others");
  assert.match(others, /<p>The gain a\/b is <b>big<\/b>\.<\/p><p align="center">x²<\/p>/);
});
test("nothing in a formula can break out of the part only Word reads", () => {
  for (const tex of ["\\text{a --> b}", "\\text{<![endif]--><img src=x onerror=1>}", "a --> b", "\\text{--!>}"]) {
    const html = toWord(`x $${tex}$ y`);
    const others = html.replace(/<!--.*?--!?>/g, "").replace(/<!\[[^\]]*\]>/g, "");
    assert.doesNotMatch(others, /<img|<m:|<!|-->/, tex);
    assert.match(others, /^<div style="[^"]*"><p>x .* y<\/p><\/div>$/, tex);
  }
});

test("a formula on an indented line under a list step is shown, not its number", () => {
  const html = page.dajMarkdown.toHtml("1. **Find the gain**\n   $$A_v = 2$$\n   So $A_v$ is **big**.\n2. Next", { math: true });
  assert.doesNotMatch(html, /[\uE000-\uF8FF]/);
  assert.match(html, /<li><b>Find the gain<\/b><span class="katex-display">.*<\/span>So <span class="katex">.*<\/span> is <b>big<\/b>\.<\/li><li>Next<\/li><\/ol>$/s);
});
test("equations written without dollar signs count too, and don't number themselves", () => {
  const html = page.dajMarkdown.toHtml("So:\n\\begin{align}\na &= b \\\\\n&= c\n\\end{align}\nDone.", { math: true });
  assert.match(html, /^<p>So:<span class="katex-display">.*<\/span>Done\.<\/p>$/s);
  assert.doesNotMatch(html, /eqn-num/);
});
test("formulas read well as plain text, for PowerPoint, flashcards and the voice", () => {
  const read = (tex) => markdown.plainMath(`\\(${tex}\\)`);
  for (const [tex, text] of [["\\mathcal{L}\\{f(t)\\}", "L{f(t)}"], ["90^\\circ", "90°"], ["5\\,\\text{k}\\Omega", "5 kΩ"], ["\\left\\{ a \\right\\}", "{ a }"], ["\\cos\\omega t", "cos ω t"], ["\\cos(\\omega t)", "cos(ω t)"], ["\\boldsymbol{\\beta}", "β"], ["x \\not= y", "x ≠ y"], ["\\left.y\\right|_0", "y|₀"],
    ["\\sqrt[3]{8}", "∛8"], ["\\langle a \\rangle", "⟨ a ⟩"], ["x = 1 \\tag{2}", "x = 1 (2)"], ["\\textcolor{red}{x}", "x"], ["\\ce{H2O}", "H2O"], ["a \\equiv b", "a ≡ b"], ["\\int_0^T v\\,dt", "∫₀^T v dt"]]) assert.equal(read(tex), text, tex);
});
test("units, fractions and roots mean the same as plain text", () => {
  const read = (tex) => markdown.plainMath(`\\(${tex}\\)`);
  for (const [tex, text] of [["0.1\\,\\mu\\text{F}", "0.1 μF"], ["0.1 \\mu F", "0.1 μF"], ["10~\\mu\\text{s}", "10 μs"], ["\\mu F_N", "μ F_N"], ["\\Delta\\text{T}", "ΔT"], ["\\Omega\\cdot\\text{m}", "Ω·m"],
    ["\\frac{1}{2R}", "1/(2R)"], ["\\frac{1}{2\\pi}", "1/(2π)"], ["\\frac{1}{RC}", "1/(RC)"], ["\\frac{V_{in}}{R_1}", "V_in/R₁"], ["\\frac{\\Delta V}{\\Delta t}", "ΔV/Δt"], ["\\frac{\\partial f}{\\partial x}", "∂f/∂x"], ["\\frac{d^2y}{dx^2}", "d²y/dx²"],
    ["9.81\\,\\frac{\\text{m}}{\\text{s}^2}", "9.81 m/s²"], ["\\frac{\\text{J}}{\\text{kg}\\cdot\\text{K}}", "J/(kg·K)"], ["\\sqrt{LC}", "√(LC)"], ["\\sqrt{2}", "√2"], ["\\frac{1}{2\\pi\\sqrt{LC}}", "1/(2π√(LC))"], ["f^{\\prime}(x)", "f′(x)"], ["\\lbrace a \\rbrace", "{ a }"]]) assert.equal(read(tex), text, tex);
});
