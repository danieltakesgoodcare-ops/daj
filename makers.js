// Turns an answer (Markdown) into a real file: Word, PowerPoint, Excel, CSV, MATLAB, a circuit file, or other code.
// Everything is made here on this computer. No Office or extra packages needed. PDF is printed by the app's window (main.js).
"use strict";
const path = require("path");
const { pathToFileURL } = require("url");
const { parse, plain, toHtml, apart, LANGS } = require("./public/markdown");
const { equation, katex } = require("./public/equations");
const { writeZip } = require("./zip");

const bad = (message) => Object.assign(new Error(message), { status: 400 });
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
function word(text, name) {
  const { title, blocks } = titled(text, name, { math: true });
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
    const cell = (runs, head) => `<w:tc><w:tcPr><w:tcW w:w="${wide}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="E3EFED"/>' : ""}</w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="40"/></w:pPr>${runs.map((r, i, all) => run(head ? { ...r, bold: true } : r, i, all)).join("")}</w:p></w:tc>`;
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${wide * n}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${wide}"/>`.repeat(n)}</w:tblGrid>${rows.map((r, i) => `<w:tr><w:trPr><w:cantSplit/>${i ? "" : "<w:tblHeader/>"}</w:trPr>${r.map((c) => cell(c, i === 0)).join("")}</w:tr>`).join("")}</w:tbl><w:p/>`;
  };
  const body = blocks.map((b) => {
    if (b.type === "heading") return p(b.runs, `Heading${Math.min(4, Math.max(1, b.level - 1))}`);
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
    return apart(b.runs).map((g) => p(g)).join("");
  }).join("");
  const levels = (fmt, txt) => Array.from({ length: 9 }, (_, i) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt(i)}"/><w:lvlText w:val="${txt(i)}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr></w:lvl>`).join("");
  const numbering = `${XML}<w:numbering ${W_NS}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels(() => "bullet", (i) => ["•", "◦", "▪"][i % 3])}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${levels((i) => ["decimal", "lowerLetter", "lowerRoman"][i % 3], (i) => `%${i + 1}.`)}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${starts.map((s, i) => `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="${s}"/></w:lvlOverride></w:num>`).join("")}</w:numbering>`;
  const field = (type) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
  const footer = `${XML}<w:ftr ${W_NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${field("begin")}<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>${field("separate")}<w:r><w:t>1</w:t></w:r>${field("end")}</w:p></w:ftr>`;
  const T = "officedocument.wordprocessingml.";
  return writeZip([
    { name: "[Content_Types].xml", data: types([["/word/document.xml", `${T}document.main`], ["/word/styles.xml", `${T}styles`], ["/word/numbering.xml", `${T}numbering`], ["/word/footer1.xml", `${T}footer`], CORE_TYPE]) },
    { name: "_rels/.rels", data: ROOT_RELS("word/document.xml") }, { name: "docProps/core.xml", data: core(title) },
    { name: "word/document.xml", data: `${XML}<w:document ${W_NS}><w:body>${p([{ text: title }], "Title")}${body}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: "word/_rels/document.xml.rels", data: rels([["rId1", "styles", "styles.xml"], ["rId2", "numbering", "numbering.xml"], ["rId3", "footer", "footer1.xml"], ...links.map((l, i) => [`link${i + 1}`, "hyperlink", l, true])]) },
    { name: "word/styles.xml", data: wordStyles() }, { name: "word/numbering.xml", data: numbering }, { name: "word/footer1.xml", data: footer },
  ]);
}

// ---------- PowerPoint ----------
const NOTES = /^\s*(speaker\s+)?notes?\s*:\s*/i;
/** The text as slides: [{ title, lines | table | code, notes }]. "##" starts a slide, "Notes:" is what the speaker says, and long slides are split. */
/** A paragraph's runs, cut after each sentence. Initials, decimals and "e.g." don't end one. */
function sentences(runs) {
  const out = [[]];
  for (const r of runs) {
    const bits = r.text.split(/(?<=[a-z\d)\]%][.!?])(?<!\b(?:e\.g|i\.e|etc|vs|approx|fig|eq)\.)\s+(?=[A-Z])/);
    bits.forEach((text, i) => { if (i) out.push([]); if (text.trim()) out.at(-1).push({ ...r, text }); });
  }
  return out.filter((s) => s.length);
}
function slidesOf(text, name) {
  const { title, blocks } = titled(text, name);
  const top = Math.min(6, ...blocks.filter((b) => b.type === "heading").map((b) => b.level));
  const slides = [];
  let now = { title: "", blocks: [], notes: [] };
  const keep = () => { if (now.title || now.blocks.length || now.notes.length) slides.push(now); };
  const bare = (t) => t.replace(/^slide\s*\d+\s*[:.–-]\s*/i, "").replace(/^\d+[.)]\s+/, "");
  let notes = false;
  for (const b of blocks) {
    const words = b.runs ? plain(b.runs) : "";
    if (b.type === "heading" && NOTES.test(`${words}:`)) { notes = true; continue; }
    if (b.type === "heading" && (b.level === top || /^slide\s*\d+/i.test(words))) { keep(); now = { title: bare(words), blocks: [], notes: [] }; notes = false; continue; }
    if (b.type === "rule") { notes = false; continue; }
    if (b.type === "para" && NOTES.test(words)) { now.notes.push(words.replace(NOTES, "")); notes = true; continue; }
    if (b.type === "list" && b.items.some((i) => NOTES.test(plain(i.runs)))) {
      now.notes.push(...b.items.filter((i) => NOTES.test(plain(i.runs))).map((i) => plain(i.runs).replace(NOTES, "")));
      const rest = b.items.filter((i) => !NOTES.test(plain(i.runs)));
      if (rest.length) now.blocks.push({ ...b, items: rest });
      continue;
    }
    if (notes && ["para", "list", "quote"].includes(b.type)) { now.notes.push(b.type === "list" ? b.items.map((i) => plain(i.runs)).join("\n") : words); continue; }
    notes = false;
    now.blocks.push(b);
  }
  keep();
  // Split what doesn't fit: tables and code get their own slide, and text is cut at about eleven lines.
  const out = [];
  for (const s of slides) {
    const pages = [];
    let lines = [];
    let room = 0;
    const flush = () => { if (lines.length) pages.push({ lines }); lines = []; room = 0; };
    const add = (line) => { const size = Math.ceil((plain(line.runs).length + line.level * 4) / 72) || 1; if (room + size > 11) flush(); lines.push(line); room += size; };
    for (const b of s.blocks) {
      if (b.type === "table") {
        flush();
        for (let i = 1; i < b.rows.length || i === 1; i += 9) pages.push({ table: [b.rows[0], ...b.rows.slice(i, i + 9)] });
      } else if (b.type === "code") {
        flush();
        const l = b.text.split("\n");
        for (let i = 0; i < l.length; i += 16) pages.push({ code: l.slice(i, i + 16) });
      } else if (b.type === "list") b.items.forEach((i) => add({ ...i, bullet: true }));
      else if (b.type === "heading") add({ runs: b.runs.map((r) => ({ ...r, bold: true })), level: 0 });
      else if (!s.blocks.some((q) => q.type === "list") && sentences(b.runs).length > 1) sentences(b.runs).forEach((runs) => add({ runs, level: 0, bullet: true })); // a paragraph is hard to read on a slide
      else add({ runs: b.runs, level: 0 });
    }
    flush();
    if (!pages.length) pages.push({ lines: [] });
    pages.forEach((page, i) => out.push({ title: `${s.title || "Overview"}${i ? " (continued)" : ""}`, ...page, notes: i ? "" : s.notes.join("\n").trim() }));
  }
  return { title, slides: out };
}

const P_NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const E = 12700; // one point
const [SLIDE_W, SLIDE_H] = [960, 540];
function pptTheme(label) {
  const color = (name, hex) => `<a:${name}><a:srgbClr val="${hex}"/></a:${name}>`;
  const fills = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3);
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  return `${XML}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${label}"><a:themeElements><a:clrScheme name="DAJ">${color("dk1", "1F2328")}${color("lt1", "FFFFFF")}${color("dk2", "1F5F5B")}${color("lt2", "F7F6F3")}${["1F5F5B", "F2A541", "257DE0", "8A5A9E", "4A7C59", "C8553D"].map((c, i) => color(`accent${i + 1}`, c)).join("")}${color("hlink", "0563C1")}${color("folHlink", "954F72")}</a:clrScheme><a:fontScheme name="DAJ"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="DAJ"><a:fillStyleLst>${fills}</a:fillStyleLst><a:lnStyleLst>${'<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fills}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}
function powerpoint(text, name, { subtitle = "" } = {}) {
  const { title, slides } = slidesOf(text, name);
  let id = 1;
  const box = (px, py, w, h, tag = "a") => `<${tag}:xfrm><a:off x="${px * E}" y="${py * E}"/><a:ext cx="${w * E}" cy="${h * E}"/></${tag}:xfrm>`;
  const HEAD = box(56, 34, 848, 60);
  const BODY = box(56, 116, 848, 370);
  const run = (r, size, color = "") => `<a:r><a:rPr lang="en-US" sz="${size * 100}"${r.bold ? ' b="1"' : ""}${r.italic ? ' i="1"' : ""} dirty="0">${color ? `<a:solidFill><a:schemeClr val="${color}"/></a:solidFill>` : ""}${r.code ? '<a:latin typeface="Consolas"/><a:cs typeface="Consolas"/>' : ""}</a:rPr><a:t>${x(r.text.replace(/\n/g, " "))}</a:t></a:r>`;
  const mark = (l) => (!l.bullet ? "<a:buNone/>" : l.ordered ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"${l.n > 1 ? ` startAt="${l.n}"` : ""}/>` : '<a:buFont typeface="Arial"/><a:buChar char="•"/>');
  const para = (l, size) => `<a:p><a:pPr marL="${l.bullet ? (20 + l.level * 22) * E : 0}" indent="${l.bullet ? -20 * E : 0}"><a:spcBef><a:spcPts val="${l.level ? 300 : 700}"/></a:spcBef>${mark(l)}</a:pPr>${l.runs.map((r) => run(r, size - Math.min(2, l.level) * 2)).join("")}</a:p>`;
  const shape = (label, place, body, { ph = "", fill = "", anchor = "t" } = {}) => `<p:sp><p:nvSpPr><p:cNvPr id="${++id}" name="${label}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${place}${ph ? "" : `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill ? `<a:solidFill><a:schemeClr val="${fill}"/></a:solidFill>` : "<a:noFill/>"}<a:ln><a:noFill/></a:ln>`}</p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${body || '<a:p><a:endParaRPr lang="en-US"/></a:p>'}</p:txBody></p:sp>`;
  const TREE = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
  const MAP = "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>";
  const page = (tag, draw, { bg = "", more = MAP, attrs = "", label = "" } = {}) => {
    id = 1; // numbers start again on every page
    return `${XML}<p:${tag} ${P_NS}${attrs}><p:cSld${label ? ` name="${label}"` : ""}>${bg ? `<p:bg><p:bgPr><a:solidFill><a:schemeClr val="${bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` : ""}<p:spTree>${TREE}${draw()}</p:spTree></p:cSld>${more}</p:${tag}>`;
  };
  const table = (rows) => {
    const n = rows[0].length;
    const wide = Math.floor(848 / n) * E;
    const size = n > 5 || rows.length > 7 ? 12 : 15;
    const high = Math.min(44, Math.floor(370 / rows.length)) * E;
    const edge = ["L", "R", "T", "B"].map((s) => `<a:ln${s} w="6350"><a:solidFill><a:srgbClr val="D0D5D4"/></a:solidFill></a:ln${s}>`).join("");
    const cell = (c, i) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${(c.length ? c : [{ text: " " }]).map((t) => run(i ? t : { ...t, bold: true }, size, i ? "tx1" : "bg1")).join("")}</a:p></a:txBody><a:tcPr anchor="ctr">${edge}${i ? "<a:noFill/>" : '<a:solidFill><a:schemeClr val="accent1"/></a:solidFill>'}</a:tcPr></a:tc>`;
    return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${++id}" name="Table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>${box(56, 116, (wide * n) / E, (high * rows.length) / E, "p")}<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${`<a:gridCol w="${wide}"/>`.repeat(n)}</a:tblGrid>${rows.map((r, i) => `<a:tr h="${high}">${r.map((c) => cell(c, i)).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
  };
  const codeLine = (l) => `<a:p><a:pPr marL="0" indent="0"><a:buNone/></a:pPr>${l ? run({ text: l, code: true }, 14) : '<a:endParaRPr lang="en-US" sz="1400"/>'}</a:p>`;
  const number = (n) => shape("Number", box(854, 504, 50, 20), `<a:p><a:pPr algn="r"/><a:r><a:rPr lang="en-US" sz="1100"><a:solidFill><a:srgbClr val="6B7370"/></a:solidFill></a:rPr><a:t>${n}</a:t></a:r></a:p>`);
  const pages = [page("sld", () => shape("Title", box(72, 150, 816, 150), `<a:p>${run({ text: title }, title.length > 60 ? 34 : 42, "bg1")}</a:p>`, { ph: '<p:ph type="ctrTitle"/>', anchor: "b" })
    + shape("Line", box(72, 318, 90, 5), "", { fill: "accent2" }) + (subtitle ? shape("Subtitle", box(72, 340, 816, 50), `<a:p>${run({ text: subtitle }, 18, "bg1")}</a:p>`) : ""), { bg: "accent1" })];
  slides.forEach((s, i) => pages.push(page("sld", () => {
    const head = shape("Title", HEAD, `<a:p>${run({ text: s.title }, s.title.length > 55 ? 24 : 30)}</a:p>`, { ph: '<p:ph type="title"/>', anchor: "ctr" });
    if (s.table) return head + table(s.table) + number(i + 2);
    if (s.code) return head + shape("Code", BODY, s.code.map(codeLine).join("")) + number(i + 2);
    const weight = s.lines.reduce((n, l) => n + Math.ceil((plain(l.runs).length || 1) / 72), 0);
    return head + shape("Content", BODY, s.lines.map((l) => para(l, weight <= 5 ? 24 : weight <= 8 ? 20 : 18)).join(""), { ph: '<p:ph idx="1"/>' }) + number(i + 2);
  })));
  const locked = (n, label, more = "") => `<p:nvSpPr><p:cNvPr id="${n}" name="${label}"/><p:cNvSpPr><a:spLocks noGrp="1"${more}/></p:cNvSpPr>`;
  const PICTURE = locked(2, "Slide", ' noRot="1" noChangeAspect="1"');
  const noteXml = (t) => page("notes", () => `<p:sp>${PICTURE}<p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp>${locked(3, "Notes")}<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${t.split("\n").map((l) => `<a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${x(l)}</a:t></a:r></a:p>`).join("")}</p:txBody></p:sp>`);
  const notes = ["", ...slides.map((s) => s.notes)];
  const withNotes = notes.map((t, i) => [t, i + 1]).filter(([t]) => t);
  const CLR = `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" ${[1, 2, 3, 4, 5, 6].map((n) => `accent${n}="accent${n}"`).join(" ")} hlink="hlink" folHlink="folHlink"/>`;
  const bodyStyle = Array.from({ length: 5 }, (_, i) => `<a:lvl${i + 1}pPr marL="${(20 + i * 22) * E}" indent="${-20 * E}"><a:buFont typeface="Arial"/><a:buChar char="•"/><a:defRPr sz="${(24 - i * 2) * 100}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl${i + 1}pPr>`).join("");
  const master = page("sldMaster", () => shape("Title", HEAD, "", { ph: '<p:ph type="title"/>', anchor: "ctr" }) + shape("Text", BODY, "", { ph: '<p:ph type="body" idx="1"/>' }) + shape("Side bar", box(0, 34, 12, 60), "", { fill: "accent2" }), { bg: "bg1",
    more: `${CLR}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/><p:sldLayoutId id="2147483650" r:id="rId2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:buNone/><a:defRPr sz="3000" b="1"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle>${bodyStyle}</p:bodyStyle><p:otherStyle/></p:txStyles>` });
  const layouts = [
    page("sldLayout", () => shape("Title", box(72, 150, 816, 150), "", { ph: '<p:ph type="ctrTitle"/>', anchor: "b" }), { attrs: ' type="title" showMasterSp="0" preserve="1"', label: "Title slide" }),
    page("sldLayout", () => shape("Title", HEAD, "", { ph: '<p:ph type="title"/>', anchor: "ctr" }) + shape("Content", BODY, "", { ph: '<p:ph idx="1"/>' }), { attrs: ' type="obj" preserve="1"', label: "Title and content" }),
  ];
  const RECT = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  const notesMaster = page("notesMaster", () => `<p:sp>${PICTURE}<p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr>${box(54, 60, 432, 243)}${RECT}</p:spPr></p:sp><p:sp>${locked(3, "Notes")}<p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${box(54, 340, 432, 320)}${RECT}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="en-US"/></a:p></p:txBody></p:sp>`, { bg: "bg1", more: `${CLR}<p:notesStyle><a:lvl1pPr><a:defRPr sz="1200"/></a:lvl1pPr></p:notesStyle>` });
  const file = (folder, label, data, links) => [{ name: `ppt/${folder}/${label}.xml`, data }, { name: `ppt/${folder}/_rels/${label}.xml.rels`, data: rels(links) }];
  const files = [
    { name: "ppt/presentation.xml", data: `${XML}<p:presentation ${P_NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>${withNotes.length ? '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>' : ""}<p:sldIdLst>${pages.map((_, i) => `<p:sldId id="${256 + i}" r:id="slide${i + 1}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${SLIDE_W * E}" cy="${SLIDE_H * E}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>` },
    { name: "ppt/_rels/presentation.xml.rels", data: rels([["rId1", "slideMaster", "slideMasters/slideMaster1.xml"], ...(withNotes.length ? [["rId2", "notesMaster", "notesMasters/notesMaster1.xml"]] : []), ["rId3", "theme", "theme/theme1.xml"], ...pages.map((_, i) => [`slide${i + 1}`, "slide", `slides/slide${i + 1}.xml`])]) },
    ...file("slideMasters", "slideMaster1", master, [["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["rId2", "slideLayout", "../slideLayouts/slideLayout2.xml"], ["rId3", "theme", "../theme/theme1.xml"]]),
    ...layouts.flatMap((data, i) => file("slideLayouts", `slideLayout${i + 1}`, data, [["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]])),
    { name: "ppt/theme/theme1.xml", data: pptTheme("DAJ") },
    ...pages.flatMap((data, i) => file("slides", `slide${i + 1}`, data, [["rId1", "slideLayout", `../slideLayouts/slideLayout${i ? 2 : 1}.xml`], ...(notes[i] ? [["rId2", "notesSlide", `../notesSlides/notesSlide${i + 1}.xml`]] : [])])),
    ...(withNotes.length ? [{ name: "ppt/theme/theme2.xml", data: pptTheme("DAJ notes") }, ...file("notesMasters", "notesMaster1", notesMaster, [["rId1", "theme", "../theme/theme2.xml"]])] : []),
    ...withNotes.flatMap(([t, n]) => file("notesSlides", `notesSlide${n}`, noteXml(t), [["rId1", "notesMaster", "../notesMasters/notesMaster1.xml"], ["rId2", "slide", `../slides/slide${n}.xml`]])),
  ];
  const kind = (n) => (n.endsWith("/presentation.xml") ? "officedocument.presentationml.presentation.main" : n.includes("/theme/") ? "officedocument.theme" : `officedocument.presentationml.${/([A-Za-z]+)\d+\.xml$/.exec(n)[1]}`);
  return writeZip([{ name: "[Content_Types].xml", data: types([...files.filter((f) => !f.name.includes("_rels")).map((f) => [`/${f.name}`, kind(f.name)]), CORE_TYPE]) }, { name: "_rels/.rels", data: ROOT_RELS("ppt/presentation.xml") }, { name: "docProps/core.xml", data: core(title) }, ...files]);
}

// ---------- Excel ----------
const splitCsv = (line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)].filter((m, i, all) => m[0] || i < all.length - 1).map((m) => m[1].trim().replace(/^"([\s\S]*)"$/, "$1").replace(/""/g, '"'));
/** The tables in the text, named after the heading above each. A csv block counts too. */
function tablesOf(text, name) {
  const { title, blocks } = titled(text, name);
  const tables = [];
  let label = title;
  for (const b of blocks) {
    if (b.type === "heading") label = plain(b.runs);
    if (b.type === "table") tables.push({ name: label, rows: b.rows.map((r) => r.map(plain)) });
    if (b.type === "code" && /^(csv|tsv)$/.test(b.lang)) tables.push({ name: label, rows: b.text.split("\n").filter((l) => l.trim()).map((l) => (b.lang === "tsv" ? l.split("\t") : splitCsv(l))) });
  }
  return tables;
}
const column = (n) => (n < 26 ? "" : String.fromCharCode(64 + Math.floor(n / 26))) + String.fromCharCode(65 + (n % 26));
// Functions newer than 2007 need this mark inside the file, or Excel shows #NAME?.
const NEWER = /^(?:(?!ERROR\.TYPE|NETWORKDAYS\.INTL|WORKDAY\.INTL)[A-Z]+\d?\.[A-Z.\d]+|IFS|SWITCH|CONCAT|TEXTJOIN|MAXIFS|MINIFS|XLOOKUP|XMATCH|IFNA|DAYS|COMBINA|PERMUTATIONA|NUMBERVALUE|XOR|SEC|CSC|COT|ACOT|PHI|GAUSS|GAMMA)$/;
const TOKEN = /\s*(?:("(?:[^"]|"")*")|(\d+\.?\d*(?:E[+-]?\d+)?|\.\d+(?:E[+-]?\d+)?)(?![\w.])|((?:'[^'[\]]+'|[A-Z_]\w*)!)?(\$?[A-Z]{1,3}\$?[1-9]\d{0,6}(?::\$?[A-Z]{1,3}\$?[1-9]\d{0,6})?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3})(?![\w.(])|([A-Z][A-Z\d.]*)(?=\()|(TRUE|FALSE|PI\(\))(?!\w)|(<>|<=|>=|[-+*/^&=<>%(),]))/iy;
/**
 * A formula Excel will accept, or "" when it isn't one. One bad formula makes Excel refuse the whole file, so each is checked word by word.
 * AI models often write 5! for a factorial, which Excel calls FACT(5).
 */
function formulaOf(text, sheets = []) {
  const src = text.replace(/[×·]/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/(\$?\b[A-Z]{1,3}\$?\d+|\b\d+|\([^()]*\))!(?![A-Z$'])/gi, "FACT($1)");
  const tokens = [];
  TOKEN.lastIndex = 0;
  const end = src.trimEnd().length;
  while (TOKEN.lastIndex < end) {
    const m = TOKEN.exec(src);
    if (!m) return "";
    if (m[3] && !sheets.includes(m[3].slice(0, -1).replace(/^'|'$/g, "").toLowerCase())) return ""; // a sheet this file doesn't have
    if (m[5]) tokens.push(["name", NEWER.test(m[5].toUpperCase()) ? `_xlfn.${m[5].toUpperCase()}` : m[5].toUpperCase()]);
    else tokens.push(m[7] ? [m[7], m[7]] : ["value", m[0].trim()]);
  }
  let i = 0;
  const is = (...t) => t.includes(tokens[i]?.[0]);
  const value = () => {
    while (is("+", "-")) i++;
    if (is("name")) {
      i += 2;
      if (is(")")) { i++; return; }
      for (;;) { if (!is(",", ")")) sum(); if (is(")")) break; if (!is(",")) throw 0; i++; }
      i++;
    } else if (is("(")) { i++; sum(); if (!is(")")) throw 0; i++; } else if (is("value")) i++; else throw 0;
    while (is("%")) i++;
  };
  const sum = () => { value(); while (is("+", "-", "*", "/", "^", "&", "=", "<", ">", "<>", "<=", ">=")) { i++; value(); } };
  try { sum(); } catch { return ""; }
  return i === tokens.length ? tokens.map((t) => t[1]).join("") : "";
}
/** A cell's value: 1,250 and $12.50 and 45% become real numbers, so Excel can add them up. Formulas start with =. */
function cellOf(text, sheets) {
  const t = text.trim();
  if (t.startsWith("=") && t.length < 500) { const f = formulaOf(t.slice(1), sheets); return f ? { f } : { t }; }
  const m = /^([−-]?)(\$?)([−-]?)(\d{1,3}(?:,\d{3})+|\d+)?(\.\d+)?(e[+-]?\d+)?\s?(%?)$/i.exec(t);
  if (!m || (!m[4] && !m[5]) || (/^0\d/.test(m[4] || "") && !m[5]) || (m[4] || "").length > 15) return { t }; // 007 and long ID numbers stay as written
  const n = Number(`${m[4] || 0}${m[5] || ""}${m[6] || ""}`.replace(/,/g, "")) * (m[1] || m[3] ? -1 : 1);
  return { n: m[7] ? n / 100 : n, style: m[7] ? 3 : m[2] ? 4 : m[4]?.includes(",") && !m[5] ? 5 : 0 };
}
const X_STYLES = () => {
  const xf = (num, font, fill, more = "", attrs = "") => `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0"${num ? ' applyNumberFormat="1"' : ""}${attrs}${more ? ` applyAlignment="1">${more}</xf>` : "/>"}`;
  const wrap = '<alignment vertical="top" wrapText="1"/>';
  return `${XML}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE3EFED"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6">${xf(0, 0, 0)}${xf(0, 1, 2, wrap, ' applyFont="1" applyFill="1"')}${xf(0, 0, 0, wrap)}${xf(10, 0, 0)}${xf(164, 0, 0)}${xf(3, 0, 0)}</cellXfs></styleSheet>`;
};
function excel(text, name) {
  let tables = tablesOf(text, name);
  if (!tables.length) tables = [{ name, plain: true, rows: parse(text).flatMap((b) => (b.type === "list" ? b.items.map((i) => [plain(i.runs)]) : b.type === "code" ? b.text.split("\n").map((l) => [l]) : b.runs ? plain(b.runs).split("\n").map((l) => [l]) : [])) }];
  const used = new Set();
  const labels = tables.slice(0, 40).map((t, i) => {
    const base = t.name.replace(/[[\]:*?/\\']/g, " ").replace(/\s+/g, " ").trim().slice(0, 28).trim() || `Sheet ${i + 1}`;
    let label = base;
    for (let n = 2; used.has(label.toLowerCase()); n++) label = `${base.slice(0, 25)} ${n}`;
    used.add(label.toLowerCase());
    return label;
  });
  const sheets = tables.slice(0, 40).map((t, i) => {
    const label = labels[i];
    const wide = Math.max(1, ...t.rows.map((r) => r.length));
    const widths = Array.from({ length: wide }, (_, c) => Math.min(60, Math.max(9, ...t.rows.map((r) => (r[c] || "").length + 2))));
    const cell = (value, ri, c) => {
      if (!value) return "";
      const at = `r="${column(c)}${ri + 1}"`;
      const head = ri === 0 && !t.plain;
      const v = head ? { t: value } : cellOf(value, [...used]);
      if (v.f) return `<c ${at} s="${cellOf(t.rows[ri - 1]?.[c] || "").style || 0}"><f>${x(v.f)}</f></c>`; // looks like the numbers above it
      if (v.n !== undefined) return `<c ${at} s="${v.style}"><v>${v.n}</v></c>`;
      return `<c ${at} t="inlineStr" s="${head ? 1 : 2}"><is><t xml:space="preserve">${x(v.t)}</t></is></c>`;
    };
    const range = `A1:${column(wide - 1)}${Math.max(1, t.rows.length)}`;
    return { label, range, filter: !t.plain && t.rows.length > 2, data: `${XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="${range}"/><sheetViews><sheetView workbookViewId="0">${t.plain ? "" : '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'}</sheetView></sheetViews><cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${t.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, c) => cell(v, ri, c)).join("")}</row>`).join("")}</sheetData>${!t.plain && t.rows.length > 2 ? `<autoFilter ref="${range}"/>` : ""}</worksheet>` };
  });
  const S = "officedocument.spreadsheetml.";
  return writeZip([
    { name: "[Content_Types].xml", data: types([["/xl/workbook.xml", `${S}sheet.main`], ["/xl/styles.xml", `${S}styles`], ...sheets.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, `${S}worksheet`]), CORE_TYPE]) },
    { name: "_rels/.rels", data: ROOT_RELS("xl/workbook.xml") }, { name: "docProps/core.xml", data: core(name) },
    { name: "xl/workbook.xml", data: `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${x(s.label)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: rels([...sheets.map((_, i) => [`rId${i + 1}`, "worksheet", `worksheets/sheet${i + 1}.xml`]), ["styles", "styles", "styles.xml"]]) },
    { name: "xl/styles.xml", data: X_STYLES() }, ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: s.data })),
  ]);
}
const csvCell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
function csv(text, name) {
  const [t] = tablesOf(text, name);
  if (!t) throw bad("There's no table in this answer. Ask for one, such as \"put that in a table\".");
  return Buffer.from(`﻿${t.rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}\r\n`); // the mark at the start lets Excel show µ and Ω
}

// ---------- video ----------
/** The browser's recorder leaves the length out of an MP4, so players show the wrong time. DAJ writes it in. */
function stampLength(data, seconds) {
  const out = Buffer.from(data);
  let scale = 0;
  const walk = (from, to) => {
    for (let p = from; p + 8 <= to;) {
      const size = out.readUInt32BE(p);
      const type = out.toString("latin1", p + 4, p + 8);
      if (size < 8 || p + size > to) return;
      if (/^(moov|trak|mdia)$/.test(type)) walk(p + 8, p + size);
      const wide = out[p + 8] === 1; // long or short dates and lengths
      const put = (at, units) => { if (wide) out.writeBigUInt64BE(BigInt(Math.round(units)), at); else out.writeUInt32BE(Math.round(units), at); };
      const dates = p + 12 + (wide ? 16 : 8);
      if (type === "mvhd") { scale = out.readUInt32BE(dates); put(dates + 4, seconds * scale); }
      if (type === "mdhd") put(dates + 4, seconds * out.readUInt32BE(dates));
      if (type === "tkhd") put(dates + 8, seconds * scale);
      p += size;
    }
  };
  if (out.toString("latin1", 4, 8) === "ftyp" && seconds > 0) walk(0, out.length);
  return out;
}

// ---------- code and plain files ----------
/** What a comment starts with in these, so an answer without code can still be saved. */
const COMMENT = { ".m": "%", ".cir": "*", ".py": "#", ".asm": ";", ".r": "#", ".tex": "%" };
function code(text, ext) {
  const blocks = parse(text).filter((b) => b.type === "code" && b.text.trim());
  const fits = blocks.filter((b) => LANGS[ext].test(b.lang));
  const use = fits.length ? fits : blocks.filter((b) => !b.lang);
  if (use.length) return `${(ext === ".cir" ? [use.at(-1)] : use).map((b) => b.text.trimEnd()).join("\n\n")}\n`.replace(/\r?\n/g, "\r\n"); // one circuit to a file
  if (blocks.length || !COMMENT[ext]) throw bad(`There's no ${ext} code in this answer.`);
  return text.split("\n").map((l) => `${COMMENT[ext]} ${l}`.trimEnd()).join("\r\n");
}
/** The page DAJ prints to make a PDF. */
function printable(text, name) {
  const { title } = titled(text, name);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${x(title)}</title><link rel="stylesheet" href="${pathToFileURL(path.join(__dirname, "vendor", "katex", "katex.min.css"))}"><style>
body { font: 11pt/1.5 Calibri, "Segoe UI", Arial, sans-serif; color: #1f2328; margin: 0; }
h1, h2, h3, h4, h5, h6 { color: #1f5f5b; line-height: 1.25; margin: 1.1em 0 .4em; break-after: avoid; }
h1, body.own > h2:first-child { font-size: 22pt; color: #1f2328; margin-top: 0; } h2 { font-size: 16pt; } h3 { font-size: 14pt; } h4, h5, h6 { font-size: 11.5pt; }
p { margin: 0 0 .7em; } li { margin: .15em 0; } table { border-collapse: collapse; margin: .4em 0 1em; width: 100%; }
th, td { border: 1px solid #bfbfbf; padding: 4px 8px; text-align: left; vertical-align: top; } th { background: #e3efed; } tr { break-inside: avoid; }
pre { background: #f4f4f2; padding: 8px 10px; white-space: pre-wrap; font-size: 9.5pt; } code { font-family: Consolas, monospace; font-size: .93em; }
blockquote { border-left: 3px solid #bfbfbf; margin: 0 0 .7em; padding-left: 12px; color: #595959; } hr { border: 0; border-top: 1px solid #bfbfbf; }
.katex { font-size: 1.1em; } .katex-display { margin: .5em 0 .8em; break-inside: avoid; } .katex-display > .katex { white-space: normal; }
</style></head>${/^\s*#\s/.test(text) ? '<body class="own">' : `<body><h1>${x(title)}</h1>`}${toHtml(text, { math: true, katex })}</body></html>`;
}

const FORMATS = new Set([".docx", ".pptx", ".xlsx", ".csv", ".pdf", ".md", ".txt", ...Object.keys(LANGS)]);
/** Make the file's bytes. `printPdf(html)` is only there in the app. */
async function make(ext, text, title, { subtitle, printPdf } = {}) {
  if (!FORMATS.has(ext)) throw bad("DAJ can't make that kind of file.");
  text = String(text || "").slice(0, 400000);
  if (!text.trim()) throw bad("There's nothing to save yet.");
  if (ext === ".docx") return word(text, title);
  if (ext === ".pptx") return powerpoint(text, title, { subtitle });
  if (ext === ".xlsx") return excel(text, title);
  if (ext === ".csv") return csv(text, title);
  if (ext === ".md" || ext === ".txt") return Buffer.from(text);
  if (ext !== ".pdf") return Buffer.from(code(text, ext));
  if (!printPdf) throw bad("PDFs are made by the DAJ app. Open DAJ from its desktop shortcut, or save this as Word.");
  return printPdf(printable(text, title));
}

module.exports = { stampLength, formulaOf, make, slidesOf, tablesOf, printable, titled, FORMATS };
