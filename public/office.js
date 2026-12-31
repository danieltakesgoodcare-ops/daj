// Makes Word files from an answer (Markdown), with real equations. DAJ uses it (makers.js), and so does the web page Paste Ready (tools/paste-page).
// Nothing here needs Office, a server or the internet.
"use strict";
(function (root) {
const inNode = typeof module === "object" && module.exports;
const { parse, plain, apart, goesOn } = inNode ? require("./markdown") : root.dajMarkdown;
const { equation } = inNode ? require("./equations") : root.dajEquations;

const x = (s) => String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f￾￿]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG = "http://schemas.openxmlformats.org/package/2006";
const rels = (list) => `${XML}<Relationships xmlns="${PKG}/relationships">${list.map(([id, type, target, outside]) => `<Relationship Id="${id}" Type="${/^https?:/.test(type) ? type : `${REL}/${type}`}" Target="${x(target)}"${outside ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`;
const types = (list) => `${XML}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${list.map(([part, type]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-${type}+xml"/>`).join("")}</Types>`;
const core = (title) => `${XML}<cp:coreProperties xmlns:cp="${PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(title)}</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`;
const ROOT_RELS = (main) => rels([["rId1", "officeDocument", main], ["rId2", `${PKG}/relationships/metadata/core-properties`, "docProps/core.xml"]]);
const CORE_TYPE = ["/docProps/core.xml", "package.core-properties"];

/** The title to use, and the blocks without a first heading that only repeats it. */
function titled(text, title, options) {
  const blocks = parse(text, options);
  const first = blocks.find((b) => b.type !== "rule");
  if (first?.type === "heading" && first.level === 1) return { title: plain(first.runs) || title, blocks: blocks.slice(blocks.indexOf(first) + 1) };
  return { title, blocks };
}

// ---------- Word ----------
const W_NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"`;
function wordStyles() {
  const style = (id, label, ppr, rpr, { based = "Normal", type = "paragraph", next = "" } = {}) => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${label}"/>${based ? `<w:basedOn w:val="${based}"/>` : ""}${next ? `<w:next w:val="${next}"/>` : ""}<w:qFormat/>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}</w:style>`;
  const heading = (n, size, before) => style(`Heading${n}`, `heading ${n}`, `<w:keepNext/><w:keepLines/><w:spacing w:before="${before}" w:after="80"/><w:outlineLvl w:val="${n - 1}"/>`, `<w:b/><w:color w:val="1F5F5B"/><w:sz w:val="${size}"/>`, { next: "Normal" });
  const mono = (size) => `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="${size}"/>`;
  return `${XML}<w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + style("Title", "Title", '<w:spacing w:after="200"/>', '<w:b/><w:color w:val="1F2328"/><w:sz w:val="44"/>', { next: "Normal" })
    + heading(1, 32, 320) + heading(2, 27, 260) + heading(3, 24, 200) + heading(4, 22, 160)
    + style("ListParagraph", "List Paragraph", '<w:spacing w:after="60"/>', "")
    + style("Quote", "Quote", '<w:ind w:left="480" w:right="480"/>', '<w:i/><w:color w:val="595959"/>')
    + style("Code", "Code", '<w:shd w:val="clear" w:color="auto" w:fill="F4F4F2"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/>', mono(19))
    + style("CodeText", "Code Text", "", mono(20), { type: "character", based: "" })
    + style("Hyperlink", "Hyperlink", "", '<w:color w:val="0563C1"/><w:u w:val="single"/>', { type: "character", based: "" })
    + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    + `<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join("")}</w:tblBorders></w:tblPr></w:style></w:styles>`;
}
/** How APA 7 wants a paper, like most US colleges: Times New Roman 12, double spacing, black headings, no lines between a table's columns. */
function schoolStyles() {
  const font = (f, size) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/><w:sz w:val="${size}"/>`;
  const style = (id, label, ppr, rpr, { based = "Normal", type = "paragraph", next = "" } = {}) => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${label}"/>${based ? `<w:basedOn w:val="${based}"/>` : ""}${next ? `<w:next w:val="${next}"/>` : ""}<w:qFormat/>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}</w:style>`;
  const heading = (n, ppr, rpr) => style(`Heading${n}`, `heading ${n}`, `<w:keepNext/><w:keepLines/>${ppr}<w:outlineLvl w:val="${n - 1}"/>`, rpr, { next: "BodyText" });
  return `${XML}<w:styles ${W_NS}><w:docDefaults><w:rPrDefault><w:rPr>${font("Times New Roman", 24)}<w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="480" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
    + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + style("BodyText", "Body Text", '<w:ind w:firstLine="720"/>', "")
    + style("Title", "Title", '<w:jc w:val="center"/>', "<w:b/>", { next: "BodyText" })
    + heading(1, '<w:jc w:val="center"/>', "<w:b/>") + heading(2, "", "<w:b/>") + heading(3, "", "<w:b/><w:i/>") + heading(4, '<w:ind w:firstLine="720"/>', "<w:b/>")
    + style("ListParagraph", "List Paragraph", "", "")
    + style("Quote", "Quote", '<w:ind w:left="720"/>', "")
    + style("Code", "Code", '<w:spacing w:line="240" w:lineRule="auto"/>', font("Consolas", 20))
    + style("CodeText", "Code Text", "", font("Consolas", 21), { type: "character", based: "" })
    + style("Hyperlink", "Hyperlink", "", '<w:color w:val="0563C1"/><w:u w:val="single"/>', { type: "character", based: "" })
    + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'
    + `<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblBorders>${["top", "bottom"].map((s) => `<w:${s} w:val="single" w:sz="8" w:space="0" w:color="000000"/>`).join("")}</w:tblBorders></w:tblPr></w:style></w:styles>`;
}
/** An answer (Markdown) as the parts of a Word file: [{ name, data }]. look "school" is for a paper. Without a name, only the answer's own title is used. */
function wordParts(text, name, { look = "" } = {}) {
  const school = look === "school";
  const { title, blocks } = titled(text, name, { math: true });
  const top = Math.min(6, ...blocks.filter((b) => b.type === "heading").map((b) => b.level)); // a paper's biggest heading is level 1, whatever the AI started with
  const links = [];
  const run = (r, i, all) => {
    const eq = r.math && equation(r.math, { display: !!r.display && all.length === 1 }); // a real equation, unless KaTeX can't read it
    if (eq) return r.display || all.length > 1 ? eq : `${eq}<w:r><w:t xml:space="preserve"> </w:t></w:r>`; // alone in a cell or a list, Word would put it in the middle
    const props = `${r.code ? '<w:rStyle w:val="CodeText"/>' : r.href ? '<w:rStyle w:val="Hyperlink"/>' : ""}${r.bold ? "<w:b/>" : ""}${r.italic ? "<w:i/>" : ""}`;
    const body = `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}${r.text.split("\n").map((l) => `<w:t xml:space="preserve">${x(l)}</w:t>`).join("<w:br/>")}</w:r>`;
    if (!r.href) return body;
    links.push(r.href);
    return `<w:hyperlink r:id="link${links.length}">${body}</w:hyperlink>`;
  };
  const p = (runs, style, extra = "") => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>${runs.map(run).join("")}</w:p>`;
  const starts = []; // list 1 is the bullets; every numbered list gets its own, so each starts at its first number
  const table = (rows) => {
    const n = rows[0].length;
    const wide = Math.floor(9360 / n);
    const cell = (runs, head) => `<w:tc><w:tcPr><w:tcW w:w="${wide}" w:type="dxa"/>${!head ? "" : school ? '<w:tcBorders><w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/></w:tcBorders>' : '<w:shd w:val="clear" w:color="auto" w:fill="E3EFED"/>'}</w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="40"${school ? ' w:line="240" w:lineRule="auto"' : ""}/></w:pPr>${runs.map((r, i, all) => run(head ? { ...r, bold: true } : r, i, all)).join("")}</w:p></w:tc>`;
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${wide * n}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${wide}"/>`.repeat(n)}</w:tblGrid>${rows.map((r, i) => `<w:tr><w:trPr><w:cantSplit/>${i ? "" : "<w:tblHeader/>"}</w:trPr>${r.map((c) => cell(c, i === 0)).join("")}</w:tr>`).join("")}</w:tbl><w:p/>`;
  };
  const body = blocks.map((b) => {
    if (b.type === "heading") return p(b.runs, `Heading${Math.min(4, school ? 1 + b.level - top : Math.max(1, b.level - 1))}`);
    if (b.type === "quote") return p(b.runs, "Quote");
    if (b.type === "rule") return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>';
    if (b.type === "code") return `${b.text.split("\n").map((l) => p([{ text: l }], "Code")).join("")}<w:p/>`;
    if (b.type === "table") return table(b.rows);
    if (b.type === "list") {
      const numbered = b.items.find((i) => i.ordered);
      if (numbered) starts.push(numbered.n || 1);
      return b.items.flatMap((i) => apart(i.runs).map((g, n) => p(g, "ListParagraph", n ? `<w:ind w:left="${720 + i.level * 360}"/>` // a formula on its own line stays under its point
        : `<w:numPr><w:ilvl w:val="${i.level}"/><w:numId w:val="${i.ordered ? starts.length + 1 : 1}"/></w:numPr>`))).join("");
    }
    // In a paper, a new paragraph starts half an inch in. What goes on after a formula ("where R is…") doesn't, and a line that's all bold is more of a heading.
    return apart(b.runs).map((g, n) => p(g, ...(!school || g[0]?.display ? [] : ["BodyText", goesOn(g, n) ? '<w:ind w:firstLine="0"/>' : ""]))).join("");
  }).join("");
  const levels = (fmt, txt) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt(i)}"/><w:lvlText w:val="${txt(i)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr></w:lvl>`).join("");
  const numbering = `${XML}<w:numbering ${W_NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(() => "bullet", (i) => ["•", "◦", "▪"][i % 3])}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${levels((i) => ["decimal", "lowerLetter", "lowerRoman"][i % 3], (i) => `%${i + 1}.`)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${starts.map((s, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${s}"/></w:lvlOverride></w:num>`).join("")}</w:numbering>`;
  const field = (type) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
  const [edge, tag] = school ? ["header", "hdr"] : ["footer", "ftr"]; // where the page number goes
  const number = `${XML}<w:${tag} ${W_NS}><w:p><w:pPr><w:jc w:val="${school ? "right" : "center"}"/></w:pPr>${field("begin")}<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>${field("separate")}<w:r><w:t>1</w:t></w:r>${field("end")}</w:p></w:${tag}>`;
  const T = "officedocument.wordprocessingml.";
  return [
    { name: "[Content_Types].xml", data: types([["/word/document.xml", `${T}document.main`], ["/word/styles.xml", `${T}styles`], ["/word/numbering.xml", `${T}numbering`], [`/word/${edge}1.xml`, `${T}${edge}`], CORE_TYPE]) },
    { name: "_rels/.rels", data: ROOT_RELS("word/document.xml") }, { name: "docProps/core.xml", data: core(title) },
    { name: "word/document.xml", data: `${XML}<w:document ${W_NS}><w:body>${title ? p([{ text: title }], "Title") : ""}${body}<w:sectPr><w:${edge}Reference w:type="default" r:id="rId3"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: "word/_rels/document.xml.rels", data: rels([["rId1", "styles", "styles.xml"], ["rId2", "numbering", "numbering.xml"], ["rId3", edge, `${edge}1.xml`], ...links.map((l, i) => [`link${i + 1}`, "hyperlink", l, true])]) },
    { name: "word/styles.xml", data: school ? schoolStyles() : wordStyles() }, { name: "word/numbering.xml", data: numbering }, { name: `word/${edge}1.xml`, data: number },
  ];
}

/** A .zip in the browser, not packed smaller, which Word reads just the same. (DAJ has zip.js.) */
function zip(parts) {
  const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = (bytes) => { let c = ~0; for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const field = (...list) => { const v = new DataView(new ArrayBuffer(list.reduce((n, [size]) => n + size, 0))); let at = 0; for (const [size, value] of list) { size === 2 ? v.setUint16(at, value, true) : v.setUint32(at, value, true); at += size; } return new Uint8Array(v.buffer); };
  const out = [], list = [];
  let at = 0;
  for (const part of parts) {
    const name = new TextEncoder().encode(part.name), data = new TextEncoder().encode(part.data);
    // version, "names are UTF-8", not packed, time, January 1 2026, checksum, two sizes, length of the name, no extras
    const facts = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x5c21], [4, crc(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    list.push(field([4, 0x02014b50], [2, 20], ...facts, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]), name);
    const start = field([4, 0x04034b50], ...facts);
    out.push(start, name, data);
    at += start.length + name.length + data.length;
  }
  const size = list.reduce((n, b) => n + b.length, 0);
  const all = [...out, ...list, field([4, 0x06054b50], [2, 0], [2, 0], [2, parts.length], [2, parts.length], [4, size], [4, at], [2, 0])];
  const file = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
  let to = 0;
  for (const b of all) { file.set(b, to); to += b.length; }
  return file;
}

const api = { x, XML, REL, PKG, rels, types, core, ROOT_RELS, CORE_TYPE, titled, wordParts, zip };
if (inNode) module.exports = api;
else root.dajOffice = api;
})(typeof window !== "undefined" ? window : this);
