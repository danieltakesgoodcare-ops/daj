// Turns the Markdown AI models write into blocks, so chat, Word, PowerPoint and PDF all show the same thing.
// Used by the page (window.dajMarkdown) and by makers.js (require).
"use strict";
(function (root) {
  const SIGNS = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω", Pi: "Π",
    times: "×", cdot: "·", div: "÷", pm: "±", mp: "∓", approx: "≈", neq: "≠", ne: "≠", leq: "≤", le: "≤", geq: "≥", ge: "≥", ll: "≪", gg: "≫", infty: "∞", int: "∫", iint: "∬", oint: "∮", sum: "Σ", prod: "∏", partial: "∂", nabla: "∇", rightarrow: "→", to: "→", Rightarrow: "⇒", implies: "⇒", leftarrow: "←", leftrightarrow: "↔", iff: "⇔", angle: "∠", circ: "°", degree: "°", parallel: "∥", perp: "⊥", propto: "∝", in: "∈", notin: "∉", forall: "∀", exists: "∃", cup: "∪", cap: "∩", subset: "⊂", ldots: "…", dots: "…", cdots: "⋯", oplus: "⊕", otimes: "⊗", land: "∧", lor: "∨", neg: "¬", therefore: "∴", because: "∵", quad: "  ", qquad: "    ", hbar: "ℏ", ell: "ℓ", prime: "′",
    equiv: "≡", cong: "≅", sim: "∼", simeq: "≃", subseteq: "⊆", supset: "⊃", supseteq: "⊇", emptyset: "∅", varnothing: "∅", setminus: "∖", mapsto: "↦", gets: "←", longrightarrow: "→", Longrightarrow: "⇒", Leftrightarrow: "⇔", uparrow: "↑", downarrow: "↓", iiint: "∭", bullet: "•", ast: "*", star: "⋆", wedge: "∧", vee: "∨", bot: "⊥", top: "⊤",
    langle: "⟨", rangle: "⟩", lfloor: "⌊", rfloor: "⌋", lceil: "⌈", rceil: "⌉", vert: "|", lvert: "|", rvert: "|", mid: "|", Vert: "‖", lVert: "‖", rVert: "‖", lbrace: "{", rbrace: "}", colon: ":", xrightarrow: "→", Xi: "Ξ", iota: "ι", upsilon: "υ", vartheta: "ϑ", varrho: "ϱ", varsigma: "ς", hline: "" };
  const UP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", i: "ⁱ", "°": "°", "′": "′" };
  const DOWN = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎" };
  const small = (text, map, sign) => ([...text].every((c) => map[c]) ? [...text].map((c) => map[c]).join("") : sign === "^" ? `^${/^\w+$/.test(text) ? text : `(${text})`}` : /^[\w,. ]+$/.test(text) ? `_${text.replace(/[ ,]+/g, "_")}` : `_(${text})`);
  const ROOT = "[√∛](?:\\([^()]*\\)|[\\d.]+|[A-Za-z\u0370-\u03FFℏℓ](?:_\\w+|[₀-₉]+)?)";
  const WHOLE = new RegExp(`^(?:[\\w.\u0370-\u03FF∂∇ℏℓ₀-₉⁰-⁹²³ⁿ′]+|${ROOT})$`);
  const wrap = (s) => (WHOLE.test(s.trim()) ? s.trim() : `(${s.trim()})`);
  // Below a fraction line or under a root, two things next to each other need brackets: 1/(2R), not 1/2R. One number, letter, word or unit doesn't.
  const ONE = new RegExp(`^(?:\\d[\\d.]*|[d∂Δ]?[A-Za-z\u0370-\u03FFℏℓ](?:_\\w+|[₀-₉]+)?[⁰-⁹²³ⁿ′]*|[a-z]{3,}|(?:[kmcnμp]?(?:m|g|s|Hz|V|A|W|F|H|J|N|Pa|Ω)|[MG](?:Hz|V|W|J|Pa|Ω))[²³]?|${ROOT})$`);
  const under = (s) => (ONE.test(s.trim()) ? s.trim() : `(${s.trim()})`);

  /** One LaTeX formula as plain text: "\frac{V_{in}}{R_1}" reads as "V_in/R₁". */
  function formula(tex) {
    let t = tex.replace(/\\\\(\[[^\]]*\])?/g, "\n").replace(/\\\{/g, "\uE012").replace(/\\\}/g, "\uE013") // written brackets, not the ones that only group
      .replace(/\\(?:left|right|middle)(?![a-zA-Z])\s*\.?|\\(?:[bB]igg?[lrm]?|displaystyle|textstyle|limits|nolimits|!)(?![a-zA-Z])/g, "").replace(/\\[,;:]/g, " ")
      .replace(/\\(?:text)?color\s*\{[^{}]*\}/g, "").replace(/\\not\s*(=|\\in(?![a-zA-Z]))/g, (all, x) => (x === "=" ? "≠" : "∉")).replace(/\^\s*(?:\\circ|\{\s*\\circ\s*\})/g, "°").replace(/\\tag\*?\s*\{([^{}]*)\}/g, "  ($1)")
      .replace(/\\(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc|log|ln|exp|det|max|min|lim)(?![a-zA-Z])(?=\s*[\\a-zA-Z0-9])/g, "$1 ").replace(/\\begin\{\w+\*?\}(\{[^}]*\})?|\\end\{\w+\*?\}/g, "").replace(/(?<!\\)[&~]/g, " ")
      .replace(/\\([lr]brace)(?![a-zA-Z])/g, (all, n) => (n === "lbrace" ? "\uE012" : "\uE013")).replace(/\\([a-zA-Z]+)/g, (all, n) => SIGNS[n] ?? all) // before the braces open: \mu\text{F} is μF, not \muF
      .replace(/\^([0-9n+-])/g, (all, c) => UP[c]).replace(/_([0-9])/g, (all, c) => DOWN[c]).replace(/(\d)\s*μ\s+(?=[FHAVWCJTsmgf](?![a-zA-Z_{]))/g, "$1 μ");
    for (let i = 0; i < 8; i++) { // innermost braces first
      const before = t;
      t = t.replace(/\\(?:text|textrm|mbox|mathrm|mathbf|mathit|mathsf|mathtt|mathfrak|mathscr|boldsymbol|bm|textbf|textit|operatorname\*?|mathcal|mathbb|boxed|cancel|underbrace|overbrace|overrightarrow|widehat|widetilde|vec|hat|bar|overline|underline|tilde|ddot|dot|ce|unit)\s*\{([^{}]*)\}/g, (all, x) => (/\\(overline|bar)/.test(all) ? `${x}̅` : x))
        .replace(/([∂∇Δ])\s+(?=[a-zA-Z\u0370-\u03FF])/g, "$1")
        .replace(/\\(?:[dtc]|nice)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (all, a, b) => `${wrap(a)}/${under(b)}`)
        .replace(/\\[dt]?binom\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "C($1, $2)")
        .replace(/\\sqrt\s*\[([^\]]*)\]\s*\{([^{}]*)\}/g, (all, n, x) => (n.trim() === "3" ? `∛${under(x)}` : `(${x})^(1/${n})`))
        .replace(/\\sqrt\s*\{([^{}]*)\}/g, (all, x) => `√${under(x)}`)
        .replace(/\^\s*\{([^{}]*)\}/g, (all, x) => small(x.replace(/\\circ/g, "°").trim(), UP, "^"))
        .replace(/_\s*\{([^{}]*)\}/g, (all, x) => small(x.trim(), DOWN, "_"));
      if (t === before) break;
    }
    return t.replace(/\\circ/g, "°").replace(/\\([a-zA-Z]+)/g, (all, n) => SIGNS[n] ?? n).replace(/[{}]/g, "").replace(/\uE012/g, "{").replace(/\uE013/g, "}").replace(/\\([%$#_& ])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
  }
  /** Between dollar signs: a formula such as x, f(x) or V_{in}, or just prices? */
  const NUMBER = /^[-+]?\d(?:[\d.,]*\d)?$/; // $0.707$ is a number, not a price
  const isMath = (t) => /[\\^_={}]|^[a-zA-Z]$|^\|[^|$]{1,60}\|/.test(t) || (/^[a-zA-Z(]/.test(t) && /[()+\-*/|<>!]/.test(t) && !/[a-zA-Z]{3}/.test(t));
  // \[ … \], $$ … $$ and \( … \). None may hold another opening one: an AI that got stuck can write thousands that never close. "\\[2pt]" is a line break.
  const DISPLAY = /(?<!\\)\\\[((?:(?!(?<!\\)\\\[)[\s\S])+?)\\\]|\$\$([\s\S]+?)\$\$/g;
  const INLINE = /\\\(((?:(?!\\\().)+?)\\\)/g;
  /** Replace the LaTeX in a piece of text. Dollar signs used for money are left alone. */
  const BAR = /\uE012/g; // a | in a formula, which must not end a table's cell
  const barred = (tex) => formula(tex).replace(/\|/g, "\uE012");
  const plainMath = (text, read = formula) => text.replace(DISPLAY, (all, a, b) => read(a ?? b)).replace(INLINE, (all, a) => read(a))
    .replace(/\$(?!\s)([^$\n]{1,300}?)(?<!\s)\$(?!\d)/g, (all, a) => (NUMBER.test(a) ? a : isMath(a) ? read(a) : all))
    .replace(/\\(?:frac|sqrt|text|mathrm)\s*\{[^\n]*/g, (all) => formula(all));

  // Formulas kept as LaTeX, for a page that can typeset them (see mathHtml). Each one holds its place in the text as a private character pair.
  const HOLD = /\uE010(\d+)\uE011/;
  function keepMath(text, kept) {
    // The starred kind has no numbers of its own, which would clash with the ones the AI wrote.
    const hold = (tex, all, display) => { kept.push({ tex: tex.trim().replace(/\\(begin|end)\{(equation|align|gather|alignat)\}/g, "\\$1{$2*}"), all, display }); return `\uE010${kept.length - 1}\uE011`; };
    return text.replace(/[\uE010\uE011]/g, "")
      .replace(DISPLAY, (all, a, b) => hold(a ?? b, all, true))
      .replace(/\\begin\{(equation|align|gather|alignat)(\*?)\}[\s\S]+?\\end\{\1\2\}/g, (all) => hold(all, all, true)) // some write these without dollar signs
      .replace(INLINE, (all, a) => hold(a, all, false))
      .replace(/(?<!\\)\$(?!\s)([^$\n]{1,300}?)(?<!\s)\$(?!\d)/g, (all, a) => (NUMBER.test(a) ? a : isMath(a) || /^[a-zA-Z]\w?$/.test(a) ? hold(a, all, false) : all));
  }

  /** **bold**, *italic*, `code` and [links](https://…) in one line, as [{ text, bold, italic, code, href }]. */
  function inline(text) {
    const runs = [];
    const re = /`([^`\n]+)`|\*\*([\s\S]+?)\*\*|(?<![\w*])\*([^*\s](?:[^*\n]*[^*\s])?)\*(?![\w*])|\[([^\]\n]{1,200})\]\((https:\/\/[^\s()<>"']{1,500}|[a-z][a-z0-9+.-]{1,20}:[^\s()<>"']{1,500})\)/g;
    let at = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > at) runs.push({ text: text.slice(at, m.index) });
      if (m[1] !== undefined) runs.push({ text: m[1], code: true });
      else if (m[2] !== undefined) runs.push(...inline(m[2]).map((r) => ({ ...r, bold: true })));
      else if (m[3] !== undefined) runs.push({ text: m[3], italic: true });
      else runs.push(m[5].startsWith("https://") ? { text: m[4], href: m[5] } : { text: m[4] }); // small models make up file links, which lead nowhere
      at = m.index + m[0].length;
    }
    if (at < text.length) runs.push({ text: text.slice(at) });
    return runs;
  }
  /** Split runs where a formula was, so each formula is a run of its own: { text: how it reads, math: its LaTeX }. In `code` it goes back as it was. */
  const withMath = (runs, kept) => runs.flatMap((r) => (!HOLD.test(r.text) ? [r] : r.code || r.href ? [{ ...r, text: r.text.replace(/\uE010(\d+)\uE011/g, (all, n) => kept[n].all) }]
    : r.text.split(/\uE010(\d+)\uE011/).map((t, i) => (i % 2 ? { ...r, text: formula(kept[t].tex), math: kept[t].tex, ...(kept[t].display ? { display: true } : {}) } : { ...r, text: t })).filter((x) => x.text || x.math)));
  const plainInline = inline;
  const ITEM = /^(\s*)([-*•+]|\d{1,3}[.)])\s+(.*)$/;

  /** A heading without the # signs some put behind it. "C#" keeps its own. */
  const titleOf = (line) => { const t = line.trimEnd(); let end = t.length; while (t[end - 1] === "#") end--; return end < t.length && (!end || /\s/.test(t[end - 1])) ? t.slice(0, end).trimEnd() : t; };
  /** The whole text as blocks: heading, para, list, table, code, quote or rule. */
  function parse(text, { math = false } = {}) {
    text = String(text ?? "").replace(/(?:<<<|>>)(?:END )?FILE\b[^<>\n]*(?:>>>|<<<)\n?/g, ""); // small models copy the marks around your files (wire.js) into the answer
    const out = [];
    const kept = [];
    const inline = (t) => { const runs = plainInline(t.replace(BAR, "|")); return kept.length ? withMath(runs, kept) : runs; };
    const cells = (line) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => inline(c.replace(/\\\|/g, "|").trim()));
    const pieces = String(text ?? "").replace(/\r/g, "").split(/^[ \t]*```/m);
    pieces.forEach((piece, i) => {
      if (i % 2 === 1) {
        const line = piece.indexOf("\n");
        const lang = (line < 0 ? piece : piece.slice(0, line)).trim();
        return out.push({ type: "code", lang: /^[\w+#.-]*$/.test(lang) ? lang.toLowerCase() : "", text: (line < 0 ? "" : piece.slice(line + 1)).replace(/\n$/, "") });
      }
      const lines = plainMath(math ? keepMath(piece, kept) : piece, barred).split("\n");
      let para = [];
      const flush = () => { if (para.length) out.push({ type: "para", runs: inline(para.join("\n")) }); para = []; };
      for (let n = 0; n < lines.length; n++) {
        const l = lines[n];
        const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(l);
        if (!l.trim()) { flush(); continue; }
        if (heading) { flush(); out.push({ type: "heading", level: heading[1].length, runs: inline(titleOf(heading[2])) }); continue; }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push({ type: "rule" }); continue; }
        if (l.includes("|") && /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test((lines[n + 1] || "").trim())) {
          flush();
          const rows = [cells(l)];
          for (n += 2; n < lines.length && lines[n].includes("|") && lines[n].trim(); n++) rows.push(cells(lines[n]));
          n--;
          const wide = rows[0].length;
          out.push({ type: "table", rows: rows.map((r) => Array.from({ length: wide }, (_, c) => r[c] || [])) });
          continue;
        }
        const item = ITEM.exec(l);
        if (item) {
          flush();
          const last = out.at(-1);
          const list = last?.type === "list" && !last.closed ? last : { type: "list", items: [] };
          if (list !== last) out.push(list);
          const pad = item[1].replace(/\t/g, "    ").length;
          list.items.push({ level: Math.min(4, Math.floor(pad / 2)), ordered: /\d/.test(item[2]), n: parseInt(item[2], 10) || 0, runs: inline(item[3]) });
          continue;
        }
        if (/^\s*>\s?/.test(l)) { flush(); out.push({ type: "quote", runs: inline(l.replace(/^\s*>\s?/, "")) }); continue; }
        const last = out.at(-1);
        // A line indented under a list item belongs to it.
        if (!para.length && last?.type === "list" && /^\s{2,}/.test(l) && lines[n - 1]?.trim()) { last.items.at(-1).runs.push(...inline(`\n${l.trim()}`)); continue; }
        if (last?.type === "list") last.closed = true;
        para.push(l.trim());
      }
      flush();
    });
    // Indents like 3 or 4 spaces mean one level down, whatever the model used.
    for (const b of out) if (b.type === "list") { const levels = [...new Set(b.items.map((i) => i.level))].sort(); for (const i of b.items) i.level = levels.indexOf(i.level); delete b.closed; }
    return out;
  }
  const plain = (runs) => runs.map((r) => r.text).join("");

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let mathAs = "html"; // or "mathml", which phones draw by themselves, without KaTeX's fonts, or "word" for pasting
  let kit = null; // KaTeX, where there's no page to find it in
  let preview = false; // for "word": the same page with the formulas drawn by the browser, to look at before copying
  // How a pasted answer looks in Word. "school" is what APA 7 asks for, like most US colleges: Times New Roman 12, double spacing, black headings.
  const PAPER = "font-family:'Times New Roman',Times,serif;font-size:12pt;color:#000;margin:0;line-height:";
  const LOOKS = {
    "": { all: "font-family:Calibri,Arial,sans-serif", cell: "margin:0;font-family:Calibri,Arial,sans-serif" },
    school: {
      all: `${PAPER}200%`, p: `${PAPER}200%;text-indent:.5in`, on: `${PAPER}200%`, title: `${PAPER}200%;text-align:center`,
      // As paragraphs with an outline level, which Word lists as headings. From <h1> it drops what equals its own default (Times, bold), and the document's heading style would win.
      h1: `${PAPER}200%;text-align:center;mso-outline-level:1`, h2: `${PAPER}200%;mso-outline-level:2`, h3: `${PAPER}200%;mso-outline-level:3`, h4: `${PAPER}200%;text-indent:.5in;mso-outline-level:4`,
      quote: `${PAPER}200%;margin-left:.5in`, code: "margin:0;line-height:100%;font-family:Consolas,monospace;font-size:10pt", cell: `${PAPER}100%`, table: "border-collapse:collapse;border:none", head: "border:none;border-top:1pt solid #000;border-bottom:.5pt solid #000", td: "border:none", last: "border:none;border-bottom:1pt solid #000",
    },
  };
  let look = LOOKS[""];
  const css = (part) => (look[part] ? ` style="${look[part]}"` : "");
  const gap = () => (look.on ? `<p${css("on")}>&nbsp;</p>` : "<p></p>"); // an empty line after a table or code
  const runHtml = (runs) => runs.map((r, i) => {
    const inWord = r.math && mathAs === "word" && !preview && root.dajEquations?.equation(r.math, { display: !!r.display && runs.length === 1, paste: true });
    // Word makes a real equation of the first part. Every other program skips that and reads the second.
    // The space is for a formula alone in a cell or a list: without it, Word would put it in the middle.
    if (inWord) return `<!--[if gte msEquation 12]>${inWord}${r.display || runs.length > 1 ? "" : "&nbsp;"}<![endif]--><![if !msEquation]>${esc(r.text).replace(/\n/g, "<br>")}<![endif]>`;
    if (r.math && (mathAs !== "word" || preview) && (kit || root.katex)) { // typeset it; anything KaTeX can't read is shown as plain text instead
      try {
        const out = (kit || root.katex).renderToString(r.math, { displayMode: !!r.display, throwOnError: true, trust: false, strict: "ignore", maxExpand: 200, output: preview ? "mathml" : mathAs });
        return preview ? out.replace(/<mo fence="true">([∣∥])<\/mo>/g, (all, c) => `<mo fence="true" stretchy="true" symmetric="true">${c === "∣" ? "|" : "‖"}</mo>`) : out; // browsers only stretch the plain bars
      } catch { /* below */ }
    }
    let text = r.text;
    if (runs[i - 1]?.display) text = text.replace(/^[ \t]*\n/, ""); // a formula on a line of its own needs no line breaks around it
    if (runs[i + 1]?.display) text = text.replace(/\n[ \t]*$/, "");
    let h = r.display && runs.length > 1 ? `<br>${esc(text)}<br>` : esc(text);
    h = h.replace(/\n/g, "<br>");
    if (r.code) h = `<code>${h}</code>`;
    if (r.italic) h = `<i>${h}</i>`;
    if (r.bold) h = `<b>${h}</b>`;
    return r.href ? `<a href="${esc(r.href)}" target="_blank" rel="noopener noreferrer">${h}</a>` : h;
  }).join("");
  /** A paragraph's runs, cut where a formula has a line of its own: [[words…], [formula], [words…]]. */
  function apart(runs) {
    const out = [[]];
    for (const r of runs) { if (r.display) out.push([r], []); else out.at(-1).push(r); }
    for (let i = 1; i < out.length; i += 2) {
      const before = out[i - 1], after = out[i + 1];
      const stop = after[0] && !after[0].math && /^\s*([.,;])(?=\s|$)/.exec(after[0].text); // a full stop behind the formula goes with it
      if (stop) out[i] = [{ ...out[i][0], math: `${out[i][0].math}${stop[1]}`, text: `${out[i][0].text}${stop[1]}` }];
      if (after[0]) after[0] = { ...after[0], text: after[0].text.slice(stop ? stop[0].length : 0).trimStart() };
      if (before.length) before[before.length - 1] = { ...before.at(-1), text: before.at(-1).text.trimEnd() };
    }
    const groups = out.map((g) => g.filter((r) => r.text)).filter((g) => g.length);
    return groups.length ? groups : [[]];
  }
  /** What goes on after a formula ("where R is…"), or is all bold like a heading, doesn't start half an inch in like a paper's other paragraphs. */
  const goesOn = (runs, n = 0) => n > 0 || /^\s*[a-z]/.test(plain(runs)) || runs.every((r) => r.bold || !r.text.trim());
  /** Runs as one paragraph. For Word, a formula on its own line gets a paragraph of its own, in the middle. */
  const paraHtml = (runs, bare = false) => (mathAs !== "word" ? (bare ? runHtml(runs) : `<p>${runHtml(runs)}</p>`)
    : apart(runs).map((g, i) => (g[0]?.display ? `<p align="center"${css("on")}>${runHtml(g)}</p>` : bare && !i && !look.on ? runHtml(g) : `<p${css(bare || goesOn(g, i) ? "on" : "p")}>${runHtml(g)}</p>`)).join(""));
  function listHtml(items) {
    let html = "";
    const open = [];
    for (const i of items) {
      while (open.length > i.level + 1 || (open.length === i.level + 1 && open.at(-1) !== (i.ordered ? "ol" : "ul"))) html += `</li></${open.pop()}>`;
      if (open.length === i.level + 1) html += "</li>";
      while (open.length < i.level + 1) { const t = i.ordered ? "ol" : "ul"; html += `<${t}${i.ordered && i.n > 1 ? ` start="${i.n}"` : ""}>`; open.push(t); }
      html += `<li>${paraHtml(i.runs, true)}`;
    }
    while (open.length) html += `</li></${open.pop()}>`;
    return html;
  }
  /** Safe HTML: every bit of text is escaped. */
  const blocksHtml = (blocks) => blocks.map((b) => {
    if (b.type === "heading") {
      if (b.title) return `<p align="center"${css("title")}><b>${runHtml(b.runs)}</b></p>`;
      const h = Math.min(6, mathAs === "word" ? b.level : b.level + 1);
      if (mathAs === "word" && look.h1) return `<p${css(`h${Math.min(4, h)}`)}><b>${h === 3 ? `<i>${runHtml(b.runs)}</i>` : runHtml(b.runs)}</b></p>`;
      return `<h${h}>${runHtml(b.runs)}</h${h}>`;
    }
    if (b.type === "list") return listHtml(b.items);
    if (b.type === "code") return mathAs === "word" && look.code ? `<pre${css("code")}>${esc(b.text)}</pre>${gap()}` : `<pre><code>${esc(b.text)}</code></pre>`;
    if (b.type === "quote") return mathAs === "word" && look.quote ? `<p${css("quote")}>${runHtml(b.runs)}</p>` : `<blockquote>${runHtml(b.runs)}</blockquote>`;
    if (b.type === "rule") return "<hr>";
    if (b.type === "table" && mathAs === "word") return `<table${look.table ? ` width="100%"${css("table")}` : ' border="1"'} cellspacing="0" cellpadding="5"${look.table ? "" : ' style="border-collapse:collapse"'}>${b.rows.map((r, i, all) => `<tr>${r.map((c) => (i ? `<td${css(i === all.length - 1 ? "last" : "td")}><p${css("cell")}>${runHtml(c)}</p></td>` : `<th align="left"${css("head")}><p${css("cell")}>${runHtml(c)}</p></th>`)).join("")}</tr>`).join("")}</table>${gap()}`; // every cell gets the font: Word's tables don't take it over from what's around them
    if (b.type === "table") return `<div class="table-wrap"><table><thead><tr>${b.rows[0].map((c) => `<th>${runHtml(c)}</th>`).join("")}</tr></thead><tbody>${b.rows.slice(1).map((r) => `<tr>${r.map((c) => `<td>${runHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    return paraHtml(b.runs);
  }).join("");
  const toHtml = (text, options) => { mathAs = options?.mathml ? "mathml" : "html"; kit = options?.katex || null; try { return blocksHtml(parse(text, options)); } finally { mathAs = "html"; kit = null; } };
  /** For the clipboard: Word gets headings, lists, tables and real equations. Other programs get the equations as text. as: "" or "school", for a paper. show: only to look at. */
  function toWord(text, as = "", { show = false } = {}) {
    let blocks = parse(text, { math: true });
    if (as === "school") { // the first big heading is the title, and the biggest one after it is level 1, whatever the AI started with
      const first = blocks.find((b) => b.type !== "rule");
      const title = first?.type === "heading" && first.level === 1 ? first : null;
      const top = Math.min(...blocks.filter((b) => b.type === "heading" && b !== title).map((b) => b.level));
      blocks = blocks.map((b) => (b === title ? { ...b, title: true } : b.type === "heading" ? { ...b, level: 1 + b.level - top } : b));
    }
    mathAs = "word"; look = LOOKS[as] || LOOKS[""]; preview = show;
    try { return `<div${css("all")}>${blocksHtml(blocks)}</div>`; } finally { mathAs = "html"; look = LOOKS[""]; preview = false; }
  }

  // What a code block's name says about the file it belongs in.
  const LANGS = {
    ".m": /^(matlab|octave|m)$/, ".cir": /^(spice|ngspice|ltspice|netlist|cir|circuit|sp)$/, ".py": /^(python|py)$/, ".c": /^c$/, ".h": /^h$/, ".cpp": /^(cpp|c\+\+)$/, ".ino": /^(arduino|ino)$/,
    ".asm": /^(asm|avrasm|avr|assembly|armasm|nasm|gas)$/, ".s": /^(s|gas)$/, ".v": /^(verilog|v)$/, ".sv": /^(systemverilog|sv)$/, ".vhd": /^(vhdl|vhd)$/,
    ".js": /^(javascript|js)$/, ".java": /^java$/, ".html": /^html$/, ".sql": /^sql$/, ".r": /^r$/, ".json": /^json$/, ".tex": /^(latex|tex)$/,
  };
  /** The kinds of files an answer could become, best first: what "Save as" offers. */
  function fitsFor(text) {
    const blocks = parse(text);
    const codes = Object.keys(LANGS).filter((ext) => blocks.some((b) => b.type === "code" && LANGS[ext].test(b.lang)));
    return [...codes, ".docx", ".pptx", ...(blocks.some((b) => b.type === "table") ? [".xlsx", ".csv"] : []), ".pdf", ".md"];
  }

  const api = { parse, plain, plainMath, toHtml, toWord, apart, goesOn, blocksHtml, inline, LANGS, fitsFor };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.dajMarkdown = api;
})(typeof window !== "undefined" ? window : this);
