const test = require("node:test");
const assert = require("node:assert");
const { make, formulaOf, slidesOf, tablesOf, printable } = require("../makers");
const { readZip } = require("../zip");
const { extractText } = require("../reader");

const TEXT = `# RC filters & "friends"

Intro with **bold**, *italic*, \`code\` <b>not html</b> and a [link](https://example.com/a?b=1&c=2).

## What it does

- Passes low frequencies
    - Below the cutoff

Notes: The capacitor acts like an open circuit at DC.

## Steps

1. Pick R
2. Pick C

Then

1. Start again

## Values

| Part | Value | Cost | Share | Id |
|---|---|---|---|---|
| R1 | 1,000 | $1.50 | 45% | 007 |
| C1 | 4.7e-6 | $0.20 | 5.5% | 12 |
| Total | | =SUM(C2:C3) | | |

\`\`\`matlab
x = 1;
\`\`\`
`;
/** Every part of the file, after checking that its XML opens and closes properly. */
function parts(data) {
  const out = Object.fromEntries(readZip(data, /./).map((p) => [p.name, p.data.toString("utf8")]));
  for (const [name, xml] of Object.entries(out)) {
    const open = [];
    for (const [, close, tag, rest] of xml.matchAll(/<(\/?)([\w:]+)((?:"[^"]*"|[^">])*)>/g)) {
      if (close) assert.equal(open.pop(), tag, name); else if (!rest.endsWith("/")) open.push(tag);
    }
    assert.deepEqual(open, [], name);
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|#)/.test(xml), name);
  }
  // Everything the content list and the relationships name is really there.
  for (const [, part] of out["[Content_Types].xml"].matchAll(/PartName="\/([^"]+)"/g)) assert.ok(out[part], part);
  return out;
}

test("Word: title, headings, lists, tables, links and code, and DAJ can read it back", async () => {
  const data = await make(".docx", TEXT, "Fallback");
  const p = parts(data);
  const doc = p["word/document.xml"];
  assert.match(doc, /w:val="Title"\/>.*?RC filters &amp; "friends"|w:val="Title"\/>.*?RC filters &amp; &quot;friends&quot;/s);
  assert.equal((doc.match(/RC filters/g) || []).length, 1); // the first heading is the title, not repeated
  assert.match(doc, /&lt;b&gt;not html&lt;\/b&gt;/);
  assert.match(p["word/_rels/document.xml.rels"], /Target="https:\/\/example\.com\/a\?b=1&amp;c=2" TargetMode="External"/);
  assert.equal((p["word/numbering.xml"].match(/<w:num /g) || []).length, 3); // bullets, and two numbered lists that each start at 1
  const { text } = await extractText(data, "x.docx");
  assert.match(text, /Below the cutoff[\s\S]*Start again[\s\S]*=SUM/);
});

test("PowerPoint: one slide for each heading, with the speaker's notes, and long ones split", async () => {
  const { slides } = slidesOf(TEXT, "x");
  assert.deepEqual(slides.map((s) => s.title), ["Overview", "What it does", "Steps", "Values", "Values (continued)"]);
  assert.equal(slides[1].notes, "The capacitor acts like an open circuit at DC.");
  const p = parts(await make(".pptx", TEXT, "Fallback", { subtitle: "EEE-000" }));
  assert.ok(p["ppt/slides/slide6.xml"] && !p["ppt/slides/slide7.xml"]);
  assert.match(p["ppt/notesSlides/notesSlide3.xml"], /open circuit at DC/);
  const long = slidesOf(`# T\n\n## Many\n\n${Array.from({ length: 30 }, (_, i) => `- point ${i}`).join("\n")}`, "x").slides;
  assert.equal(long.length, 3);
  assert.equal(slidesOf("# T\n\nSlide body only", "x").slides.length, 1);
});

test("Excel: numbers are numbers, formulas are formulas, and IDs stay as written", async () => {
  const p = parts(await make(".xlsx", TEXT, "Fallback"));
  const sheet = p["xl/worksheets/sheet1.xml"];
  assert.match(p["xl/workbook.xml"], /name="Values"/);
  assert.match(sheet, /r="B2" s="5"><v>1000<\/v>/);
  assert.match(sheet, /r="C2" s="4"><v>1\.5<\/v>/);
  assert.match(sheet, /r="D2" s="3"><v>0\.45<\/v>/);
  assert.match(sheet, /r="B3" s="0"><v>0\.0000047<\/v>/);
  assert.match(sheet, /r="C4" s="4"><f>SUM\(C2:C3\)<\/f>/);
  assert.match(sheet, /r="E2" t="inlineStr"[^>]*><is><t[^>]*>007</);
  parts(await make(".xlsx", "No table here.\n\n- one\n- two", "Plain: notes/1")); // still a valid workbook
  assert.equal(tablesOf("## Data\n\n```csv\na,b\n\"x, y\",2\n```", "x")[0].rows[1][0], "x, y");
});

test("CSV, MATLAB and circuit files hold just their content", async () => {
  assert.match((await make(".csv", TEXT, "x")).toString(), /^﻿Part,Value,Cost,Share,Id\r\nR1,"1,000",\$1\.50,45%,007\r\n/);
  await assert.rejects(make(".csv", "no table", "x"), /no table/);
  assert.equal((await make(".m", TEXT, "x")).toString(), "x = 1;\r\n");
  assert.match((await make(".m", "just words", "x")).toString(), /^% just words/);
  assert.equal((await make(".cir", "```spice\nold\n```\n\n```spice\nnew\nV1 1 0 5\n.end\n```", "x")).toString(), "new\r\nV1 1 0 5\r\n.end\r\n");
  await assert.rejects(make(".py", TEXT, "x"), /no \.py code/);
  await assert.rejects(make(".exe", TEXT, "x"), /can't make/);
  await assert.rejects(make(".docx", "  ", "x"), /nothing to save/);
});

test("PDF pages are safe to print, and need the app", async () => {
  const html = printable('# <script>alert(1)</script>\n\n<img src=x onerror=y>', "x");
  assert.ok(!/<script|<img/.test(html));
  await assert.rejects(make(".pdf", TEXT, "x"), /DAJ app/);
  assert.equal(await make(".pdf", TEXT, "x", { printPdf: async (h) => (h.includes("RC filters") ? "pdf" : "") }), "pdf");
});

test("Excel only ever gets formulas it accepts", async () => {
  for (const [from, to] of [
    ["EXP(-3)*(3^0)/0!", "EXP(-3)*(3^0)/FACT(0)"], ["SUM(B2:B5)", "SUM(B2:B5)"], ["poisson.dist(A2, 3, FALSE)", "_xlfn.POISSON.DIST(A2,3,FALSE)"], ["-B2*$C$1%", "-B2*$C$1%"], ["IF(A1>=5,\"a, b\",\"\")", "IF(A1>=5,\"a, b\",\"\")"],
    ["PI()*(B2/2)^2", "PI()*(B2/2)^2"], ["SUM(B:B)", "SUM(B:B)"], ["A2!", "FACT(A2)"], ["1.5e-3*A1", "1.5e-3*A1"], ["LOG10(B2)", "LOG10(B2)"], ["IF(A1,,2)", "IF(A1,,2)"], ["Data!B2*2", "Data!B2*2"], ["B2×C2", "B2*C2"],
  ]) assert.equal(formulaOf(from, ["data"]), to, from);
  for (const bad of ["SUM(B2:B5", "5 V", "B2*", "V = I*R", "Other!A1", "[book.xlsx]Data!A1", "e^(-3)", "", "1 2", "SUM(,", ")("]) assert.equal(formulaOf(bad, ["data"]), "", bad);
  const p = parts(await make(".xlsx", "| k | P |\n|---|---|\n| 0 | =e^-3 |\n| 1 | =0! |", "x"));
  assert.match(p["xl/worksheets/sheet1.xml"], />=e\^-3</);
  assert.match(p["xl/worksheets/sheet1.xml"], /<f>FACT\(0\)<\/f>/);
});
