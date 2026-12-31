// A LaTeX formula as Word's own kind of equation (Office Math), so Word gets real equations you can click and change.
// KaTeX reads the LaTeX and writes MathML, the web's way of writing math. This file turns that into Word's.
// Used by makers.js (require) for saved Word files, and by the page (window.dajEquations) for the Copy button.
"use strict";
(function (root) {
  const katex = typeof module === "object" && module.exports ? require("../vendor/katex/katex.min.js") : root.katex;

  const safe = (s) => String(s).normalize("NFC").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: "\u00a0" };

  // ---------- reading ----------
  /** MathML as a tree: { tag, at, kids }, where a kid is a tree or text. It only ever reads what KaTeX wrote. */
  function read(xml) {
    const top = { tag: "math", at: {}, kids: [] };
    const open = [top];
    for (const [, end, tag, attrs, shut, text] of xml.matchAll(/<(\/?)([a-z]+)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>|([^<]+)/g)) {
      if (text !== undefined) open.at(-1).kids.push(text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, n, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : n ? String.fromCodePoint(Number(n)) : NAMED[name] ?? all)));
      else if (end) { if (open.length > 1) open.pop(); }
      else {
        const el = { tag, at: Object.fromEntries([...attrs.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1], m[2]])), kids: [] };
        open.at(-1).kids.push(el);
        if (!shut) open.push(el);
      }
    }
    return top;
  }
  const textOf = (n) => (typeof n === "string" ? n : n.kids.map(textOf).join(""));
  const isSign = (n, signs) => n?.tag === "mo" && signs.includes(textOf(n)) && textOf(n) !== "";
  /** The bracket \left or \right made. \big( has a size of its own and stays a normal sign. */
  const isFence = (n) => n?.tag === "mo" && n.at?.fence === "true" && !n.at.minsize;
  const isPair = (n) => n.tag === "mrow" && (isFence(n.kids[0]) || isFence(n.kids.at(-1)));
  /** Rows inside rows say nothing in Word, so they're opened up. Only a pair of growing brackets stays together. */
  const flat = (nodes) => nodes.flatMap((n) => {
    if (typeof n === "string") return n.trim() ? [{ tag: "mtext", at: {}, kids: [n] }] : [];
    if (n.tag === "semantics") return flat(n.kids.slice(0, 1)); // the rest is the LaTeX it came from
    if (n.tag === "mtext" && /^\s+\u2063$/.test(textOf(n))) return []; // \! pulls things together, which Word can't
    if (["span", "math", "mstyle", "mpadded"].includes(n.tag) || (n.tag === "mrow" && !isPair(n)) || (["mo", "mi"].includes(n.tag) && n.kids.some((k) => typeof k !== "string"))) return flat(n.kids);
    return [n];
  });

  // ---------- writing ----------
  const FONT = '<w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>';
  const el = (tag, ...inside) => `<m:${tag}>${inside.join("")}</m:${tag}>`;
  const is = (tag, value) => `<m:${tag} m:val="${safe(value)}"/>`;
  let pasting = false; // on the clipboard Word wants the same tags inside HTML, where <i> and <b> say how letters look
  /** Letters in one look, such as { text: "v", look: "" }. "" is Word's normal math look: slanted letters, upright digits. */
  const run = ({ text, look }) => {
    const words = look.endsWith("text");
    const props = words ? "<m:nor/>" : look;
    if (!pasting) return `<m:r>${props ? el("rPr", props) : ""}<w:rPr>${FONT}${look === "bold text" ? "<w:b/>" : ""}</w:rPr><m:t xml:space="preserve">${safe(text)}</m:t></m:r>`;
    const tags = [!look || /"(bi|i)"/.test(look) ? "i" : "", look === "bold text" || /"(b|bi)"/.test(look) ? "b" : ""].filter(Boolean);
    const inner = `<m:r>${props ? el("rPr", props) : ""}${safe(text).replace(/^ | $/g, "&nbsp;")}</m:r>`;
    return `${tags.map((t) => `<${t}>`).join("")}<span style='font-family:"Cambria Math",serif'>${inner}</span>${tags.reverse().map((t) => `</${t}>`).join("")}`;
  };
  const hollow = () => run({ text: "\u200b", look: "" }); // in an empty place Word would draw a dotted box
  /** Pieces (letters, or things already written) one after another, with letters in the same look in one run. */
  function write(pieces) {
    let out = "", now = null;
    const flush = () => { if (now) out += run(now); now = null; };
    for (const p of pieces) {
      if (typeof p === "string") { flush(); out += p; }
      else if (!p.text) continue;
      else if (now && now.look === p.look) now.text += p.text;
      else { flush(); now = { ...p }; }
    }
    flush();
    return out;
  }
  const row = (nodes) => write(pieces(nodes));
  const place = (tag, nodes) => el(tag, row(nodes) || hollow());

  // ---------- what's what ----------
  const BIG = "∑∏∐∫∬∭∮∯∰⋃⋂⨁⨂⨀⨄⨆⋁⋀";
  const ENDS = "=≠≈≡∼≃≅∝<>≤≥≪≫⩽⩾→←↔⇒⇐⇔⟹⟸⟺⟶⟵↦∈∉⊂⊆⊃⊇+−±∓,;"; // a sum or an integral stops before these
  const OPEN = "([{⟨⌊⌈", CLOSE = ")]}⟩⌋⌉";
  const SCRIPTS = ["msub", "msup", "msubsup", "munder", "mover", "munderover"];
  const BRACKET = { "∣": "|", "∥": "‖" };
  const OVER = { "^": "\u0302", "~": "\u0303", "\u02c9": "\u0305", "\u02d9": "\u0307", "\u00a8": "\u0308", "\u20d7": "\u20d7", "\u02c7": "\u030c", "\u02d8": "\u0306", "\u02ca": "\u0301", "\u02cb": "\u0300", "\u02da": "\u030a" };
  const LOOKS = {
    normal: is("sty", "p"), bold: is("sty", "b"), italic: "", "bold-italic": is("sty", "bi"), "double-struck": is("scr", "double-struck") + is("sty", "p"), script: is("scr", "script") + is("sty", "p"),
    "bold-script": is("scr", "script") + is("sty", "b"), fraktur: is("scr", "fraktur") + is("sty", "p"), "bold-fraktur": is("scr", "fraktur") + is("sty", "b"), "sans-serif": is("scr", "sans-serif") + is("sty", "p"),
    "bold-sans-serif": is("scr", "sans-serif") + is("sty", "b"), "sans-serif-italic": is("scr", "sans-serif"), monospace: is("scr", "monospace") + is("sty", "p"),
  };
  const isApply = (n) => n?.tag === "mo" && textOf(n) === "\u2061"; // KaTeX's invisible mark after sin, log, lim …
  /** The sign a sum or an integral starts with, also when it has limits. */
  const bigSign = (n) => {
    if (!n) return "";
    if (SCRIPTS.includes(n.tag)) { const inner = flat(n.kids.slice(0, 1)); return inner.length === 1 ? bigSign(inner[0]) : ""; }
    return isSign(n, BIG) ? textOf(n) : "";
  };
  /** sin, log with its base, lim with what stands under it: how many pieces the name takes, 0 when it's no name. */
  const nameSize = (list, i) => (isApply(list[i + 1]) && !isApply(list[i]) ? 2 : list[i] && SCRIPTS.includes(list[i].tag) && flat(list[i].kids.slice(0, 1)).some(isApply) ? 1 : 0);
  /** Where the bracket opened at `i` closes, or -1. */
  function closes(list, i) {
    let deep = 0;
    for (let n = i; n < list.length; n++) {
      if (isSign(list[n], OPEN)) deep++;
      else if (isSign(list[n], CLOSE) && --deep === 0) return n;
    }
    return -1;
  }
  /** Where a sum's or an integral's own part ends: at the next +, = or comma that isn't in brackets. */
  function reach(list, from) {
    for (let n = from; n < list.length; n++) {
      if (isSign(list[n], OPEN)) { const end = closes(list, n); if (end > 0) n = end; continue; }
      if (isSign(list[n], CLOSE) || (n > from && isSign(list[n], ENDS)) || (n === from && isSign(list[n], ENDS) && !isSign(list[n], "+−±∓"))) return n;
    }
    return list.length;
  }
  /** Where a function's own part ends: one thing, one pair of brackets, or another function with its part. */
  function part(list, from) {
    const n = list[from];
    if (!n || n.tag === "mspace" || (n.tag === "mtext" && !textOf(n).trim())) return from;
    const name = nameSize(list, from);
    if (name) return part(list, from + name);
    const at = n.tag === "mo" ? from : from + 1; // f(x) is one thing: the f, and the brackets behind it
    const end = isSign(list[at], OPEN) ? closes(list, at) : -1;
    return end > 0 ? end + 1 : at;
  }

  /** Everything in a row, as pieces for write(). */
  function pieces(nodes) {
    const list = flat(nodes);
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const sign = bigSign(list[i]);
      if (sign) {
        const end = reach(list, i + 1);
        out.push(big(list[i], sign, list.slice(i + 1, end)));
        i = end - 1;
        continue;
      }
      const name = nameSize(list, i);
      if (name) {
        const end = part(list, i + name);
        const called = one(list[i]);
        out.push(...(end > i + name ? [el("func", el("fName", write(called)), place("e", list.slice(i + name, end)))] : called));
        i = end - 1;
        continue;
      }
      out.push(...one(list[i]));
    }
    return out;
  }
  /** A sum, product or integral with its limits and its own part. */
  function big(n, sign, own) {
    const [, a, b] = n.kids;
    const low = ["msub", "munder"].includes(n.tag) ? a : ["msubsup", "munderover"].includes(n.tag) ? a : null;
    const high = ["msup", "mover"].includes(n.tag) ? a : ["msubsup", "munderover"].includes(n.tag) ? b : null;
    return el("nary", el("naryPr", is("chr", sign), is("limLoc", n.tag.startsWith("mu") || n.tag === "mover" ? "undOvr" : "subSup"), low ? "" : is("subHide", 1), high ? "" : is("supHide", 1)),
      low ? place("sub", [low]) : "<m:sub/>", high ? place("sup", [high]) : "<m:sup/>", place("e", own));
  }
  /** One thing that isn't a sum or a function, as pieces. */
  function one(n) {
    const [a, b, c] = n.kids;
    const text = textOf(n);
    switch (n.tag) {
      case "mi": return [{ text: text === "∣" ? "|" : text, look: LOOKS[n.at.mathvariant] ?? ([...text].length > 1 ? LOOKS.normal : "") }];
      case "mn": return [{ text, look: LOOKS[n.at.mathvariant] ?? "" }];
      case "mo": return [{ text: text.replace(/[\u2061-\u2064]/g, ""), look: "" }];
      case "mtext": case "ms": return [{ text: text.replace(/\u2063/g, "").replace(/\u00a0/g, " "), look: /bold/.test(n.at.mathvariant) ? "bold text" : "text" }];
      case "mspace": {
        if (n.at.linebreak === "newline") return ["<m:r><w:br/></m:r>"];
        const wide = parseFloat(n.at.width) || 0;
        return [{ text: wide >= 0.9 ? "\u2003".repeat(Math.min(6, Math.round(wide))) : wide >= 0.3 ? "\u2002" : wide > 0.1 ? "\u2009" : "", look: "text" }];
      }
      case "mrow": return [brackets(n)];
      case "mfrac": return [el("f", /^0/.test(n.at.linethickness) ? el("fPr", is("type", "noBar")) : "", place("num", [a]), place("den", [b]))];
      case "msqrt": return [el("rad", el("radPr", is("degHide", 1)), "<m:deg/>", place("e", n.kids))];
      case "mroot": return [el("rad", place("deg", [b]), place("e", [a]))];
      case "msup": return textOf(b) === "∘" ? [...pieces([a]), { text: "°", look: "" }] : [el("sSup", place("e", [a]), place("sup", [b]))];
      case "msub": return [el("sSub", place("e", [a]), place("sub", [b]))];
      case "msubsup": return [el("sSubSup", place("e", [a]), place("sub", [b]), place("sup", [c]))];
      case "munder": case "mover": case "munderover": return [stacked(n)];
      case "mtable": return [table(n)];
      case "menclose": return enclosed(n);
      case "mphantom": return [el("phant", el("phantPr", is("show", 0)), place("e", n.kids))];
      default: return pieces(n.kids);
    }
  }
  /** \left( … \middle| … \right): brackets that grow with what's in them. A side without one stays open. */
  function brackets(n) {
    const kids = [...n.kids];
    const mark = (m) => { const t = textOf(m); return BRACKET[t] || t; };
    const first = isFence(kids[0]) ? mark(kids.shift()) : "";
    const last = isFence(kids.at(-1)) ? mark(kids.pop()) : "";
    const groups = [[]];
    let middle = "";
    for (const k of kids) { if (isFence(k)) { middle = mark(k); groups.push([]); } else groups.at(-1).push(k); }
    return el("d", el("dPr", is("begChr", first), middle ? is("sepChr", middle) : "", is("endChr", last)), ...groups.map((g) => place("e", g)));
  }
  /** Something with a mark, a brace or words above or below it. */
  function stacked(n) {
    const [base, a, b] = n.kids;
    const flatBase = flat([base]);
    const mark = textOf(a);
    const isMark = flat([a]).length === 1 && flat([a])[0].tag === "mo";
    const inside = () => place("e", [base]);
    const group = (sign, where, content) => el("groupChr", el("groupChrPr", is("chr", sign), is("pos", where), is("vertJc", where === "top" ? "bot" : "top")), content);
    if (n.tag === "mover" && isMark) {
      if (n.at.accent === "true" && mark === "‾") return el("bar", el("barPr", is("pos", "top")), inside());
      if (n.at.accent === "true" && OVER[mark]) return el("acc", el("accPr", is("chr", OVER[mark])), inside());
      if (n.at.accent === "true" || "⏞⎴⏠".includes(mark)) return group(mark, "top", inside());
    }
    if (n.tag === "munder" && isMark) {
      if (n.at.accentunder === "true" && mark === "‾") return el("bar", el("barPr", is("pos", "bot")), inside());
      if (n.at.accentunder === "true" || "⏟⎵⏡".includes(mark)) return group(mark, "bot", inside());
    }
    // \xrightarrow{heat}: the arrow is as long as the words on it.
    if (flatBase.length === 1 && flatBase[0].tag === "mo" && flatBase[0].at.minsize) {
      const over = n.tag === "munder" ? null : n.tag === "mover" ? a : b;
      const arrow = group(textOf(base), over ? "bot" : "top", place("e", [over || a]));
      return n.tag === "munderover" ? el("limLow", el("e", arrow), place("lim", [a])) : arrow;
    }
    if (n.tag === "munder") return el("limLow", inside(), place("lim", [a]));
    if (n.tag === "mover") return el("limUpp", inside(), place("lim", [a]));
    return el("limUpp", el("e", el("limLow", inside(), place("lim", [a]))), place("lim", [b]));
  }
  /** A matrix, or lines of an equation lined up at their "=". */
  function table(n) {
    const tagged = n.at.width === "100%"; // \tag{1}: [space, formula, space, (1)]
    const rows = n.kids.filter((r) => r.tag === "mtr").map((r) => {
      const cells = r.kids.filter((c) => c.tag === "mtd" && c.at.class !== "mtr-glue" && !(tagged && c.at.width));
      const number = tagged || cells.at(-1)?.at.class === "mml-eqn-num" ? cells.pop() : null;
      return { cells, number: number && textOf(number).trim() ? number : null };
    });
    const sides = (n.at.columnalign || "").split(/\s+/).filter(Boolean);
    const lined = sides[0] === "right" && sides[1] === "left" && /^0em/.test(n.at.columnspacing || "");
    if (tagged || lined) {
      const line = ({ cells, number }) => write([...cells.flatMap((c, i) => [...(i ? [{ text: "&", look: "" }] : []), ...pieces([...c.kids])]), ...(number ? [{ text: "#", look: "" }, ...pieces(number.kids)] : [])]);
      return el("eqArr", rows.some((r) => r.number) ? el("eqArrPr", is("maxDist", 1)) : "", ...rows.map((r) => el("e", line(r) || hollow())));
    }
    const wide = Math.max(1, ...rows.map((r) => r.cells.length));
    if (rows.length === 1 && wide === 1) return row(rows[0].cells[0]?.kids || []); // \begin{equation} is only a frame
    const column = (i) => el("mc", el("mcPr", is("count", 1), is("mcJc", sides[i] || "center")));
    return el("m", el("mPr", is("plcHide", 1), el("mcs", ...Array.from({ length: wide }, (_, i) => column(i)))), ...rows.map((r) => el("mr", ...Array.from({ length: wide }, (_, i) => el("e", r.cells[i] ? row(r.cells[i].kids) : "")))));
  }
  /** \boxed, \cancel and other lines around or through something. */
  function enclosed(n) {
    const kind = n.at.notation || "";
    if (kind === "phasorangle") return [{ text: "∠", look: "" }, ...pieces(n.kids)];
    const strikes = [["horizontalstrike", "strikeH"], ["updiagonalstrike", "strikeBLTR"], ["downdiagonalstrike", "strikeTLBR"]].filter(([k]) => kind.split(" ").includes(k)).map(([, tag]) => is(tag, 1));
    if (!strikes.length && !kind.includes("box")) return pieces(n.kids);
    return [el("borderBox", strikes.length ? el("borderBoxPr", ...["hideTop", "hideBot", "hideLeft", "hideRight"].map((h) => is(h, 1)), ...strikes) : "", place("e", n.kids))];
  }

  const PASTED = "http://schemas.microsoft.com/office/2004/12/omml"; // what Word calls these tags in HTML
  /** KaTeX leaves out the number of a line inside \begin{align} or \begin{equation}, so it's written behind the line. */
  const numbered = (tex) => tex.replace(/\\begin\{(align|equation|gather|alignat)\*?\}[\s\S]*?\\end\{\1\*?\}/g, (all) => all.replace(/\\tag(\*?)\s*\{([^{}]*)\}/g, (t, star, n) => `\\qquad\\text{${star ? n : `(${n})`}}`));
  /**
   * The formula as <m:oMath>, or "" when KaTeX can't read it: then it stays text, as it was.
   * `display`: it has a line of its own. `paste`: for the clipboard instead of a file.
   */
  function equation(tex, { display = false, paste = false } = {}) {
    if (String(tex).length > 12000) return ""; // no real formula is this long, and an AI that got stuck shouldn't stop the page
    pasting = paste;
    try {
      const body = row(read(katex.renderToString(numbered(String(tex)), { displayMode: display, throwOnError: true, trust: false, strict: "ignore", maxExpand: 200, output: "mathml" })).kids);
      if (!body) return "";
      const whole = display ? el("oMathPara", el("oMath", body)) : el("oMath", body);
      return paste ? whole.replace(/^<m:\w+/, `$& xmlns:m="${PASTED}"`) : whole;
    } catch { return ""; } finally { pasting = false; }
  }

  const api = { equation, katex };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.dajEquations = api;
})(typeof window !== "undefined" ? window : this);
