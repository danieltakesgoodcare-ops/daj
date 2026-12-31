// What a browser puts on the clipboard when you copy an answer from an AI's page, turned back into Markdown with LaTeX.
// It only reads the text of that HTML. Nothing in it is run, loaded or put on the page.
"use strict";
(function (root) {
  const { toTex } = typeof module === "object" && module.exports ? require("./mathml") : root.pasteTex;
  const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
  const SKIP = new Set("script style head title noscript template svg button select textarea input iframe object video audio canvas img picture".split(" "));
  const BLOCK = new Set("address article aside blockquote body center dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr html li main nav ol p pre section summary table tbody td tfoot th thead tr ul".split(" "));
  const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", times: "×", deg: "°", micro: "µ", middot: "·", bull: "•", minus: "−", plusmn: "±" };
  const DEEP = 300; // deeper than any page. What's nested further is read as if it were at this level
  const decode = (s) => (!s.includes("&") ? s : s.replace(/&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([a-zA-Z]{2,8}));/g, (all, dec, hex, name) => {
    if (name) return NAMED[name] ?? all;
    const n = dec ? parseInt(dec, 10) : parseInt(hex, 16);
    return n > 8 && n < 0x110000 && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : "";
  }));

  const MISSING = "\\text{(a formula is missing here)}";
  const has = (node, name) => (` ${node.attrs.class || ""} `).includes(` ${name} `);
  /** Is this a formula with a line of its own? */
  const isDisplay = (n) => has(n, "katex-display") || has(n, "math-block") || has(n, "math-display") || (n.tag === "mjx-container" && n.attrs.display === "true") || (n.tag === "math" && n.attrs.display === "block") || ("data-math" in n.attrs && n.tag === "div");

  /** HTML as a tree of { tag, attrs, kids, big }. big: something in it needs a line of its own. */
  function tree(html) {
    const top = { tag: "", attrs: {}, kids: [] };
    const open = [top];
    const size = html.length;
    let at = 0;
    while (at < size) {
      const lt = html.indexOf("<", at);
      if (lt !== at) open.at(-1).kids.push(decode(html.slice(at, lt < 0 ? size : lt)));
      if (lt < 0) break;
      if (html.startsWith("<!--", lt)) { const end = html.indexOf("-->", lt + 4); at = end < 0 ? size : end + 3; continue; }
      if (html[lt + 1] === "!" || html[lt + 1] === "?") { const end = html.indexOf(">", lt); at = end < 0 ? size : end + 1; continue; }
      const closing = html[lt + 1] === "/";
      let p = lt + (closing ? 2 : 1);
      if (!/[a-zA-Z]/.test(html[p] || "")) { open.at(-1).kids.push("<"); at = lt + 1; continue; }
      const start = p;
      while (p < size && !/[\s/>]/.test(html[p])) p++;
      const tag = html.slice(start, p).toLowerCase();
      const facts = p;
      for (let quote = ""; p < size && (quote || html[p] !== ">"); p++) { if (quote) { if (html[p] === quote) quote = ""; } else if (html[p] === '"' || html[p] === "'") quote = html[p]; }
      const said = html.slice(facts, p);
      at = p + 1;
      if (closing) { for (let i = open.length - 1; i > 0; i--) if (open[i].tag === tag) { open.length = i; break; } continue; }
      const node = { tag, attrs: {}, kids: [] };
      for (const m of said.matchAll(/([^\s"'>/=]{1,60})\s{0,9}=\s{0,9}(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g)) node.attrs[m[1].toLowerCase()] ??= decode(m[2] ?? m[3] ?? m[4]);
      // A new paragraph, point, row or cell ends the one before it.
      if (tag === "li" || tag === "tr" || tag === "p") { if (open.at(-1).tag === tag) open.pop(); } else if ((tag === "td" || tag === "th") && /^t[dh]$/.test(open.at(-1).tag)) open.pop();
      open.at(-1).kids.push(node);
      if (BLOCK.has(tag) || isDisplay(node)) for (let i = open.length - 1; i > 0 && !open[i].big; i--) open[i].big = true;
      if (tag === "script" || tag === "style") { // its text isn't HTML
        const end = html.toLowerCase().indexOf(`</${tag}`, at);
        if (/^math\/tex/.test(node.attrs.type || "")) node.kids.push(html.slice(at, end < 0 ? size : end));
        at = end < 0 ? size : end;
        open.push(node);
      } else if (!VOID.has(tag) && !/\/\s*$/.test(said) && open.length < DEEP) open.push(node);
    }
    return top;
  }

  const textOf = (node) => { let out = ""; const todo = [...node.kids].reverse(); while (todo.length) { const k = todo.pop(); if (typeof k === "string") out += k; else if (k.tag === "br") out += "\n"; else for (let i = k.kids.length - 1; i >= 0; i--) todo.push(k.kids[i]); } return out; };
  const find = (node, test) => { const todo = [node]; while (todo.length) { const k = todo.pop(); if (test(k)) return k; for (let i = k.kids.length - 1; i >= 0; i--) if (typeof k.kids[i] !== "string") todo.push(k.kids[i]); } return null; };

  /** The numbers behind the lines of an align, as KaTeX draws them: one row for each line, empty without a number. */
  function lineNumbers(n) {
    const column = find(n, (k) => has(k, "katex-tag") || has(k, "tag")); // its name in newer and older versions of KaTeX
    const rows = column && find(column, (k) => has(k, "vlist") && k.kids.length);
    return rows ? rows.kids.filter((k) => k.tag).map((k) => textOf(k).replace(/[\s\u200b]+/g, " ").trim()) : [];
  }
  /** The LaTeX of a formula on the page: { tex, display }, or null. KaTeX keeps it in an annotation (ChatGPT, Claude, Perplexity and most others), Gemini in data-math, MathJax 4 in data-latex.
   *  A browser that copies what you select leaves the annotation out. Then the formula's MathML is read. */
  function mathOf(n) {
    let tex;
    if ("data-math" in n.attrs) tex = n.attrs["data-math"];
    else if (n.tag === "script" && /^math\/tex/.test(n.attrs.type || "")) return { tex: textOf(n).trim(), display: /mode=display/.test(n.attrs.type) };
    else if (n.tag === "math" || n.tag === "mjx-container" || has(n, "katex") || has(n, "katex-display") || has(n, "math-inline") || has(n, "math-block") || has(n, "math-display") || has(n, "mwe-math-element")) { // nothing else is a formula, even if there's one in it
      const note = find(n, (k) => k.tag === "annotation" && /tex/i.test(k.attrs.encoding || ""));
      tex = note ? textOf(note) : find(n, (k) => "data-math" in k.attrs)?.attrs["data-math"] ?? find(n, (k) => "data-latex" in k.attrs)?.attrs["data-latex"] ?? find(n, (k) => k.tag === "math" && k.attrs.alttext)?.attrs.alttext;
    } else return null;
    const display = () => isDisplay(n) || !!find(n, (k) => isDisplay(k));
    if (tex === undefined) {
      const math = find(n, (k) => k.tag === "math");
      if (math) tex = toTex(math, display(), lineNumbers(n));
      else return has(n, "katex") || has(n, "katex-display") || n.tag === "mjx-container" ? { tex: MISSING, display: display(), missing: true } : null; // only its picture came along
    }
    tex = tex.replace(/\s+/g, " ").trim();
    const inner = /^\{\\displaystyle (.*)\}$/.exec(tex); // Wikipedia
    if (inner) tex = inner[1].trim();
    return tex ? { tex, display: display() } : null;
  }

  const hidden = (n) => SKIP.has(n.tag) || n.attrs["aria-hidden"] === "true" || "hidden" in n.attrs || has(n, "sr-only") || has(n, "katex-html") || has(n, "code-block-decoration") || /(?:^|;)\s*display:\s*none/.test(n.attrs.style || "");
  const keeps = (n) => /white-space(?:-collapse)?:\s*(?:pre|break-spaces|preserve)/.test(n.attrs.style || "") || /\bwhitespace-(?:pre|break-spaces)/.test(n.attrs.class || ""); // line breaks count here
  const heavy = (n) => { const w = /font-weight:\s*(\d+|bold|normal)/.exec(n.attrs.style || "")?.[1]; return n.tag === "strong" || n.tag === "b" ? !(w === "normal" || (+w && +w < 600)) : n.tag === "span" && (w === "bold" || +w >= 600); };
  const UP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "+": "⁺", "-": "⁻", "−": "⁻", n: "ⁿ", i: "ⁱ" };
  const DOWN = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", "+": "₊", "-": "₋", "−": "₋" };

  /** Put ** or * around some text, leaving the spaces outside. */
  const around = (mark, s) => { const [, a, b, c] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s); return b && !b.includes(mark) ? `${a}${mark}${b}${mark}${c}` : s; };
  const words = (s, ctx) => {
    let t = s.replace(/[\u200b-\u200d\u2060\ufeff\ue000-\uf8ff]/g, "").replace(/\u00a0/g, " ").replace(/\r/g, "");
    t = ctx.keep ? t.replace(/[ \t]+/g, " ") : t.replace(/\s+/g, " ");
    return ctx.cell ? t.replace(/\|/g, "\\|") : t;
  };
  const inlineMath = (m, ctx) => `\\(${ctx.cell ? m.tex.replace(/\\\|/g, "\\Vert ").replace(/\|/g, "\\vert ") : m.tex}\\)`; // a | would end the table's cell

  /** The inside of a paragraph, heading or cell as Markdown. */
  function inline(kids, ctx) {
    let out = "";
    for (const k of kids) {
      if (typeof k === "string") { out += words(k, ctx); continue; }
      const m = mathOf(k);
      if (m) { out += inlineMath(m, ctx); continue; }
      if (hidden(k)) continue;
      const t = k.tag;
      const next = keeps(k) ? { ...ctx, keep: true } : ctx;
      if (t === "br") out += ctx.cell ? " " : "\n";
      else if (t === "code" || t === "kbd" || t === "samp") { const c = textOf(k).replace(/\s+/g, " ").trim(); out += !c ? "" : c.includes("`") ? c : `\`${ctx.cell ? c.replace(/\|/g, "\\|") : c}\``; }
      else if (heavy(k) && !ctx.bold) out += around("**", inline(k.kids, { ...next, bold: true }));
      else if ((t === "em" || t === "i") && !ctx.italic) out += around("*", inline(k.kids, { ...next, italic: true }));
      else if (t === "sup" || t === "sub") { const s = inline(k.kids, next); const map = t === "sup" ? UP : DOWN; const c = s.trim(); out += c && [...c].every((x) => map[x]) ? [...c].map((x) => map[x]).join("") : /^\[?\d|\]\(/.test(c) ? s : c ? `${t === "sup" ? "^" : "_"}${c.length > 1 ? `(${c})` : c}` : ""; }
      else if (t === "a") { const s = inline(k.kids, next); const href = k.attrs.href || ""; out += s.trim() && !/[[\]]|\\\(/.test(s) && /^https:\/\/[^\s()<>"']{1,500}$/.test(href) ? `[${s.trim()}](${href})` : s; }
      else { const s = inline(k.kids, next); out += k.big && out && !/\s$/.test(out) && s ? ` ${s}` : s; }
    }
    return out;
  }
  const tidy = (s) => s.replace(/[ \t]*\n[ \t]*/g, "\n").replace(/[ \t]{2,}/g, " ").replace(/\n{2,}/g, "\n").trim();

  function table(node) {
    const rows = [];
    const todo = [...node.kids].reverse();
    while (todo.length) {
      const k = todo.pop();
      if (typeof k === "string" || hidden(k)) continue;
      if (k.tag !== "tr") { if (k.tag !== "table") for (let i = k.kids.length - 1; i >= 0; i--) todo.push(k.kids[i]); continue; }
      const row = [];
      for (const c of k.kids) if (/^t[dh]$/.test(c.tag || "")) { row.push(tidy(inline(c.kids, { cell: true, bold: !rows.length })).replace(/\n/g, " ")); for (let n = Math.min(20, +c.attrs.colspan || 1); n > 1; n--) row.push(""); }
      if (row.length) rows.push(row);
    }
    const wide = rows.reduce((w, r) => Math.max(w, r.length), 0);
    if (!wide) return "";
    const line = (r) => `| ${Array.from({ length: wide }, (_, i) => r[i] ?? "").join(" | ")} |`;
    return [line(rows[0]), `|${" --- |".repeat(wide)}`, ...rows.slice(1).map(line)].join("\n");
  }
  function code(node) {
    const inner = find(node, (k) => k.tag === "code") || node;
    const lang = /(?:language|lang|hljs)-([\w+#.-]{1,20})/.exec(`${inner.attrs.class || ""} ${node.attrs.class || ""}`)?.[1] || "";
    const text = textOf(inner).replace(/\u00a0/g, " ").replace(/\r/g, "").replace(/^\n+|\s+$/g, "").replace(/^[ \t]*```/gm, "'''");
    return text ? `\`\`\`${lang}\n${text}\n\`\`\`` : "";
  }
  const addAll = (to, from) => { for (const x of from) to.push(x); }; // to.push(...from) breaks with very many
  /** A list as Markdown lines. Code and tables in a point come after it, and the numbers go on behind them. */
  function list(node, depth) {
    const out = [];
    let lines = [];
    const cut = () => { if (lines.length) out.push(lines.join("\n")); lines = []; };
    let n = Math.max(0, parseInt(node.attrs.start, 10) || 1);
    const [pad, inner] = [depth, depth + 1].map((n) => "  ".repeat(Math.min(n, 5)));
    for (const li of node.kids) {
      if (typeof li === "string" || hidden(li)) continue;
      if (li.tag === "ul" || li.tag === "ol") { addAll(lines, list(li, depth + 1).join("\n").split("\n")); continue; } // some pages leave out the point around it
      const parts = blocks(li.kids, { depth: depth + 1 });
      const drawn = parts.length > 1 && /^(?:(\d{1,3})[.)]|[•◦▪‣·○●■–-])$/.exec(parts[0]); // Gemini writes the number or dot into the page itself
      if (drawn) { parts.shift(); if (drawn[1]) n = +drawn[1]; }
      const mark = node.tag === "ol" ? `${n++}. ` : "- ";
      let first = true;
      for (const part of parts) {
        if (/^(?:```|\|)/.test(part)) { if (first) lines.push(`${pad}${mark}`); cut(); out.push(part); }
        else if (first) addAll(lines, part.replace(/^\$\$\n([\s\S]*)\n\$\$$/, "$$$$$1$$$$").split("\n").map((l, i) => (i ? `${pad}  ${l}` : `${pad}${mark}${l}`)));
        else if (/^ *(?:[-*]|\d+\.) /.test(part) && part.startsWith(inner)) addAll(lines, part.split("\n"));
        else addAll(lines, part.replace(/^\$\$\n([\s\S]*)\n\$\$$/, "$$$$$1$$$$").split("\n").map((l) => `${pad}  ${l}`));
        first = false;
      }
    }
    cut();
    return out;
  }
  /** Everything as Markdown blocks. */
  function blocks(kids, ctx = {}) {
    const out = [];
    let line = "";
    const flush = () => { const t = tidy(line); if (t) out.push(t); line = ""; };
    const add = (s) => { flush(); if (s) out.push(s); };
    for (const k of kids) {
      if (typeof k === "string") { line += words(k, ctx); continue; }
      const m = mathOf(k);
      if (m) { if (m.display) add(`$$\n${m.tex}\n$$`); else line += inlineMath(m, ctx); continue; }
      if (hidden(k)) continue;
      const t = k.tag;
      const next = keeps(k) ? { ...ctx, keep: true } : ctx;
      if (/^h[1-6]$/.test(t)) { const s = tidy(inline(k.kids, { bold: true })).replace(/\n/g, " "); add(s && `${"#".repeat(+t[1])} ${s}`); }
      else if (t === "ul" || t === "ol") { flush(); addAll(out, list(k, ctx.depth || 0)); }
      else if (t === "table") add(table(k));
      else if (t === "pre") add(code(k));
      else if (t === "hr") add("---");
      else if (t === "blockquote" && !ctx.quoted) { flush(); const inside = blocks(k.kids, { quoted: true }).join("\n"); if (inside) out.push(inside.split("\n").map((l) => `> ${l}`).join("\n")); }
      else if (BLOCK.has(t)) { flush(); addAll(out, blocks(k.kids, next)); }
      else if (k.big) { const inside = blocks(k.kids, next); if (inside.length > 1 || BLOCK.has(k.kids.find((x) => x.tag)?.tag)) { flush(); addAll(out, inside); } else line += inside[0] || ""; }
      else line += inline([k], ctx);
    }
    flush();
    return out;
  }
  function fromHtml(html) {
    const start = html.indexOf("<!--StartFragment-->");
    const end = html.lastIndexOf("<!--EndFragment-->");
    return blocks(tree(start >= 0 && end > start ? html.slice(start + 20, end) : html).kids).join("\n\n");
  }

  /** What a piece of Markdown has in it. */
  const marks = (t) => ({
    formulas: /\\\(|\\\[|\$\$|\$[^$\n]+\$/.test(t), headings: /^#{1,6} /m.test(t), tables: /^[ \t]*(?:\|[ \t]*)?:?-{2,}:?[ \t]*\|/m.test(t), bold: /\*\*\S/.test(t), code: /^[ \t]*```/m.test(t), lists: /^[ \t]*(?:[-*•]|\d+\.) /m.test(t),
  });
  /** The clipboard holds an answer as HTML and as text. An AI's own Copy button puts its Markdown in the text. If you select an answer and copy it, only the HTML still has the formulas and tables. */
  function pick(html, plain) {
    const made = html ? fromHtml(html) : "";
    if (!made.trim()) return { text: plain, from: "text" };
    const [a, b] = [marks(made), marks(plain)];
    const bare = plain.replace(/\s+/g, "");
    const lost = [...made.matchAll(/\\\((.+?)\\\)|\$\$\n(.+)\n\$\$/g)].some((m) => !bare.includes((m[1] ?? m[2]).replace(/\s+/g, ""))); // "$5 and $10" looks like a formula too, so the formulas themselves are compared
    return lost || Object.keys(a).some((k) => a[k] && !b[k]) ? { text: made, from: "html" } : { text: plain || made, from: "text" };
  }

  /** Some pages eat the backslashes of \( … \) and \[ … \], and "[ x = \frac{1}{2} ]" is left. Only in a text without any other formulas. */
  function repair(text) {
    if (!/\\[a-zA-Z]{2,}/.test(text) || marks(text).formulas) return { text, fixed: 0 };
    let fixed = 0;
    const isTex = (t) => /\\[a-zA-Z]{2,}|[_^]/.test(t) || /^\s+[^,;:]*=[^,;:]*\s+$/.test(t);
    let t = text.replace(/^([ \t]*(?:(?:[-*•]|\d{1,3}[.)])[ \t]+)?)\[[ \t]*\n?([^\n[\]](?:(?!^[ \t]*\[)[\s\S]){0,3000}?)\n?[ \t]*\][ \t]*([.,;]?)[ \t]*$/gm, (all, before, inside, stop) => (isTex(inside) ? (fixed++, `${before}$$${inside.trim()}${stop}$$`) : all));
    let out = "", at = 0, inside$ = false, next$ = t.indexOf("$$"); // between $$ and $$ everything is a formula already
    for (let i = t.indexOf("("); i >= 0; i = t.indexOf("(", Math.max(i + 1, at))) {
      while (next$ >= 0 && next$ < i) { inside$ = !inside$; next$ = t.indexOf("$$", next$ + 2); }
      if (inside$) continue;
      let depth = 0, end = -1;
      for (let j = i; j < t.length && j < i + 400 && t[j] !== "\n"; j++) { if (t[j] === "(") depth++; else if (t[j] === ")" && !--depth) { end = j; break; } }
      if (end < 0) continue;
      const inside = t.slice(i + 1, end);
      if (inside.includes("$$") || !(/^\s/.test(inside) && /\s$/.test(inside) ? isTex(inside) || /^\s+[a-zA-Z]\s+$/.test(inside) : /^\\[a-zA-Z]{2,}|^[a-zA-Z][_^]\{?\w+\}?$/.test(inside))) continue;
      out += `${t.slice(at, i)}\\(${inside.trim()}\\)`; at = end + 1; fixed++;
    }
    return { text: out + t.slice(at), fixed };
  }

  const api = { fromHtml, pick, repair, marks, MISSING };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.pasteRead = api;
})(typeof window !== "undefined" ? window : this);
