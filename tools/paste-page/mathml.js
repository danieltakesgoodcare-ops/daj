// A formula as web pages hold it (MathML), turned back into LaTeX.
// When you select an answer and copy it, the browser leaves out the LaTeX that KaTeX and MathJax hide in the page. The MathML comes along.
// It works on the light tree read.js makes: { tag, attrs, kids }, with text as strings.
"use strict";
(function (root) {
  const pairs = (s) => { const a = s.trim().split(/\s+/); const out = {}; for (let i = 0; i < a.length; i += 2) out[a[i]] = a[i + 1]; return out; };
  const LETTERS = pairs(`α alpha β beta γ gamma δ delta ε varepsilon ϵ epsilon ζ zeta η eta θ theta ϑ vartheta ι iota κ kappa ϰ varkappa λ lambda μ mu µ mu ν nu ξ xi π pi ϖ varpi ρ rho ϱ varrho σ sigma ς varsigma τ tau υ upsilon φ varphi ϕ phi χ chi ψ psi ω omega
    Γ Gamma Δ Delta ∆ Delta Θ Theta Λ Lambda Ξ Xi Π Pi Σ Sigma Υ Upsilon Φ Phi Ψ Psi Ω Omega Ω Omega ∞ infty ∂ partial ∇ nabla ℏ hbar ℓ ell ℜ Re ℑ Im ℵ aleph ∅ emptyset ∠ angle ∡ measuredangle ∀ forall ∃ exists ∄ nexists ¬ neg ⊤ top ⊥ perp ⟂ perp △ triangle □ square ′ prime ° degree ı imath ȷ jmath`);
  const BETWEEN = pairs(`× times ⋅ cdot · cdot ÷ div ± pm ∓ mp ≈ approx ≠ neq ≤ leq ≥ geq ⩽ leqslant ⩾ geqslant ≪ ll ≫ gg → to ← leftarrow ↔ leftrightarrow ⇒ Rightarrow ⇐ Leftarrow ⇔ Leftrightarrow ⟹ implies ⟸ impliedby ⟺ iff ⟶ longrightarrow ⟵ longleftarrow ↦ mapsto ⇌ rightleftharpoons ∝ propto ∈ in ∉ notin ∋ ni
    ∪ cup ∩ cap ⊂ subset ⊃ supset ⊆ subseteq ⊇ supseteq ∖ setminus ⊕ oplus ⊗ otimes ⊙ odot ∧ wedge ∨ vee ≡ equiv ≅ cong ∼ sim ≃ simeq ≺ prec ≻ succ ⊢ vdash ⊨ models ∗ ast ⋆ star ∘ circ ≜ triangleq ≔ coloneqq ∴ therefore ∵ because ≲ lesssim ≳ gtrsim`);
  const SIGNS = pairs("↑ uparrow ↓ downarrow … ldots ⋯ cdots ⋮ vdots ⋱ ddots • bullet ∙ bullet ⟨ langle ⟩ rangle ⌊ lfloor ⌋ rfloor ⌈ lceil ⌉ rceil † dagger ‡ ddagger ∎ blacksquare √ surd ★ bigstar ✓ checkmark");
  const BIG = pairs("∑ sum ∏ prod ∐ coprod ∫ int ∬ iint ∭ iiint ∮ oint ⋃ bigcup ⋂ bigcap ⨁ bigoplus ⨂ bigotimes ⋁ bigvee ⋀ bigwedge");
  const NAMED = new Set("sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth log ln lg exp det max min lim sup inf gcd arg deg dim hom ker Pr".split(" "));
  const FENCE = { "(": "(", ")": ")", "[": "[", "]": "]", "{": "\\{", "}": "\\}", "∣": "|", "|": "|", "∥": "\\|", "‖": "\\|", "⟨": "\\langle ", "⟩": "\\rangle ", "⌊": "\\lfloor ", "⌋": "\\rfloor ", "⌈": "\\lceil ", "⌉": "\\rceil ", "/": "/", "↑": "\\uparrow ", "↓": "\\downarrow " };
  const OVER = { "^": "hat", "ˆ": "hat", "ˉ": "bar", "¯": "bar", "‾": "overline", "⃗": "vec", "~": "tilde", "˜": "tilde", "˙": "dot", "¨": "ddot", "ˇ": "check", "˘": "breve", "ˊ": "acute", "´": "acute", "ˋ": "grave", "`": "grave", "→": "overrightarrow", "←": "overleftarrow", "↔": "overleftrightarrow", "⏞": "overbrace" };
  const WIDE = { hat: "widehat", tilde: "widetilde", bar: "overline" };
  const VARIANT = { normal: "mathrm", bold: "mathbf", "bold-italic": "boldsymbol", italic: "mathit", "double-struck": "mathbb", script: "mathcal", fraktur: "mathfrak", "sans-serif": "mathsf", monospace: "mathtt" };
  const ENV = { "()": "pmatrix", "[]": "bmatrix", "{}": "Bmatrix", "||": "vmatrix", "‖‖": "Vmatrix" };
  const SIZES = { "1.2em": "\\big", "1.8em": "\\Big", "2.4em": "\\bigg", "3em": "\\Bigg", "3.0em": "\\Bigg" };
  const SPACES = [[-0.05, "\\!"], [0.05, ""], [0.18, "\\,"], [0.25, "\\:"], [0.6, "\\;"], [1.5, "\\quad "], [9, "\\qquad "]];
  const HIDDEN = /[\u2061-\u2064\u200b-\u200d\ufeff]/g; // "apply this function", "times" and other signs nobody sees

  const els = (n) => n.kids.filter((k) => typeof k !== "string");
  const own = (n) => (n.said ??= n.kids.map((k) => (typeof k === "string" ? k.replace(HIDDEN, "").normalize("NFC") : own(k))).join("")); // kept, because it's asked for again and again
  const escape = (s) => s.replace(/\\/g, "\\backslash ").replace(/[{}$%#&_]/g, "\\$&");
  const group = (s) => (/^(?:[a-zA-Z0-9]|\\[a-zA-Z]+ ?)$/.test(s) ? s.trim() : `{${s.trim()}}`);
  const command = (name) => `\\${name} `;
  /** One sign or letter. */
  function sign(c) {
    if (LETTERS[c]) return command(LETTERS[c]);
    if (BIG[c]) return command(BIG[c]);
    if (BETWEEN[c]) return ` ${command(BETWEEN[c])}`;
    if (SIGNS[c]) return command(SIGNS[c]);
    if (c === "∣" || c === "|") return "|";
    if (c === "∥" || c === "‖") return "\\|";
    if (c === "−" || c === "-") return " - ";
    if (/[=<>+]/.test(c)) return ` ${c} `;
    if (/^\s$/.test(c)) return "";
    return escape(c);
  }
  function word(text, variant) {
    if (NAMED.has(text)) return command(text);
    if (text === "lim sup" || text === "lim inf") return command(text.replace(" ", ""));
    return variant && variant !== "normal" && VARIANT[variant] ? `\\${VARIANT[variant]}{${escape(text)}}` : `\\operatorname{${escape(text)}}`;
  }
  /** Skip wrappers that only hold one thing. */
  const core = (n) => { while (/^(?:mrow|mstyle|mpadded|semantics|mjx-math)$/.test(n.tag)) { const k = els(n).filter((x) => x.tag !== "annotation" && x.tag !== "annotation-xml"); if (k.length !== 1) break; n = k[0]; } return n; };

  function row(kids, wide) {
    const parts = [];
    for (const k of kids) {
      const t = typeof k === "string" ? "" : one(k, wide);
      if (!t) continue;
      const last = parts.at(-1) ?? "";
      const unit = /^\\(mathrm|mathbf|text)\{((?:[^{}\\]|\\.)*)\}$/.exec(t);
      if (unit) { if (last.name === unit[1]) last.bits.push(unit[2]); else parts.push({ name: unit[1], bits: [unit[2]] }); } // k and g next to each other are kg
      else if (/^ [+-] $/.test(t) && !last.name && (!last.trim() || /[([{|,]$|^ .* $/.test(last))) parts.push(t.trim()); // a sign in front of a number, not between two
      else parts.push(t);
    }
    return parts.map((p) => (p.name ? `\\${p.name}{${p.bits.join("")}}` : p)).join("");
  }
  let numbers = []; // of the lines of an align. KaTeX only draws them, so read.js hands them over
  function cells(table, wide) {
    return els(table).filter((r) => r.tag === "mtr" || r.tag === "mlabeledtr").map((r, i) => {
      const all = els(r).filter((c) => c.tag === "mtd");
      const number = all.some((c) => /eqn-num/.test(c.attrs.class || "")) && numbers[i] ? { kids: [numbers[i]] } : null;
      return { row: all.filter((c) => !/eqn-num|mtr-glue/.test(c.attrs.class || "")).map((c) => row(c.kids, wide).trim()), number: number ? own(number).trim().replace(/^\((.*)\)$/, "$1") : "" };
    });
  }
  function grid(n, wide, env = "") {
    const a = n.attrs;
    const all = els(n)[0] ? els(els(n)[0]) : [];
    if (a.width === "100%" && els(n).length === 1 && all.length === 4) return `${row(all[1].kids, true).trim()} \\tag{${escape(own(all[3]).trim().replace(/^\((.*)\)$/, "$1"))}}`;
    const show = /displaystyle="?true/.test(a.displaystyle ? `displaystyle="${a.displaystyle}"` : "") || !!els(n).some((r) => els(r).some((c) => core0(c)?.attrs.displaystyle === "true"));
    const rows = cells(n, show);
    const sides = (a.columnalign || "").trim().split(/\s+/).filter(Boolean);
    const lines = (a.columnlines || "").trim().split(/\s+/).filter(Boolean), across = (a.rowlines || "").trim().split(/\s+/).filter(Boolean);
    const body = (between = " \\\\ ") => rows.map((r) => r.row.join(" & ") + (r.number ? ` \\tag{${escape(r.number)}}` : "")).join(between);
    if (rows.some((r) => r.number)) return `\\begin{align*} ${body()} \\end{align*}`;
    if (!env && (lines.some((l) => l !== "none") || across.some((l) => l !== "none"))) {
      const wideness = rows.reduce((w, r) => Math.max(w, r.row.length), 0);
      const spec = Array.from({ length: wideness }, (_, i) => `${(sides[i] || sides.at(-1) || "center")[0]}${i < wideness - 1 && (lines[i] ?? lines.at(-1) ?? "none") !== "none" ? "|" : ""}`).join("");
      return `\\begin{array}{${spec}} ${rows.map((r, i) => r.row.join(" & ") + (i < rows.length - 1 ? ` \\\\ ${(across[i] ?? across.at(-1) ?? "none") !== "none" ? "\\hline " : ""}` : "")).join("")} \\end{array}`;
    }
    const name = env || (sides[0] === "right" && (sides[1] || "left") === "left" ? "aligned" : show && sides.every((s) => s === "center") && rows.every((r) => r.row.length < 2) ? "gathered" : sides.some((s) => s !== "center") ? "array" : "matrix");
    return `\\begin{${name}}${name === "array" ? `{${sides.map((s) => s[0]).join("")}}` : ""} ${body()} \\end{${name}}`;
  }
  const core0 = (cell) => els(cell).find((k) => k.tag === "mstyle");

  /** A row that starts or ends with a bracket that grows: \left( … \right). */
  function fenced(kids, wide, grows) {
    const isFence = (k) => k?.tag === "mo" && !k.attrs.minsize && (k.attrs.fence === "true" || (grows && /^(?:OPEN|CLOSE)$/.test(k.attrs["data-mjx-texclass"] || "")));
    const [first, last] = [isFence(kids[0]) ? kids[0] : null, kids.length > 1 && isFence(kids.at(-1)) ? kids.at(-1) : null];
    if (!first && !last) return null;
    const inside = kids.slice(first ? 1 : 0, last ? -1 : undefined);
    const [a, b] = [first ? own(first).trim() : "", last ? own(last).trim() : ""];
    if (first && !(a in FENCE) && a) return null;
    if (last && !(b in FENCE) && b) return null;
    if (inside.length === 1) {
      const only = core(inside[0]);
      const same = (x) => (x === "∣" ? "|" : x === "∥" ? "‖" : x);
      if (only.tag === "mfrac" && /^0(?:px|em|pt)?$/.test(only.attrs.linethickness || "") && a === "(" && b === ")") return `\\binom{${row([els(only)[0]], false).trim()}}{${row([els(only)[1]], false).trim()}}`;
      if (only.tag === "mtable") { const env = a === "{" && !b ? "cases" : ENV[same(a) + same(b)]; if (env && !(only.attrs.columnlines || "").includes("solid")) return grid(only, wide, env); }
    }
    const middle = inside.map((k) => (isFence(k) && own(k).trim() in FENCE ? `\\middle${FENCE[own(k).trim()]}` : k));
    let out = "", part = [];
    for (const k of middle) if (typeof k === "string") { out += row(part, wide) + k; part = []; } else part.push(k);
    return `\\left${a ? FENCE[a] : "."}${`${out}${row(part, wide)}`.trim()}\\right${b ? FENCE[b] : "."} `;
  }

  function limits(n, wide) {
    const k = els(n);
    const [base, low, high] = n.tag === "munderover" ? k : n.tag === "munder" ? [k[0], k[1]] : [k[0], undefined, k[1]];
    if (!base) return "";
    const script = (x) => row([x], false).trim();
    const over = high && own(high).trim(), under = low && own(low).trim();
    if (n.tag === "mover" && OVER[over] && (n.attrs.accent === "true" || core(high).attrs.stretchy === "true" || "⏞‾⃗".includes(over))) { const name = OVER[over]; const stretches = core(high).attrs.stretchy === "true"; return `\\${stretches ? WIDE[name] || name : name === "overrightarrow" ? "vec" : name}{${row([base], wide).trim()}}`; }
    if (n.tag === "munder" && /^[‾_̲⏟]$/.test(under)) return `\\${under === "⏟" ? "underbrace" : "underline"}{${row([base], wide).trim()}}`;
    const inner = core(base);
    if ((inner.tag === "munder" && own(els(inner)[1] || inner).trim() === "⏟" && low && !high) || (inner.tag === "mover" && own(els(inner)[1] || inner).trim() === "⏞" && high && !low)) return `${one(inner, wide).trim()}${low ? `_{${script(low)}}` : `^{${script(high)}}`}`;
    const what = own(base).trim();
    if (/^[→←⇌]$/.test(what) && inner.attrs.stretchy === "true") return ` \\${{ "→": "xrightarrow", "←": "xleftarrow", "⇌": "xrightleftharpoons" }[what]}${low ? `[${script(low)}]` : ""}{${high ? script(high) : ""}} `;
    if (BIG[what] || NAMED.has(what) || /^lim\s?(?:sup|inf)$/.test(what)) return `${one(base, wide).trim()}${wide && !/^[∫∬∭∮]$/.test(what) ? "" : "\\limits"}${low ? `_{${script(low)}}` : ""}${high ? `^{${script(high)}}` : ""} `;
    let out = one(base, wide).trim();
    if (low) out = `\\underset{${script(low)}}{${out}}`;
    if (high) out = `\\overset{${script(high)}}{${out}}`;
    return ` ${out} `;
  }
  function scripts(n, wide) {
    const k = els(n);
    const [base, low, high] = n.tag === "msubsup" ? k : n.tag === "msub" ? [k[0], k[1]] : [k[0], undefined, k[1]];
    if (!base) return "";
    let b = one(base, wide);
    const what = own(base).trim();
    if (BIG[what] && !/^[∫∬∭∮]$/.test(what) && wide) b = `${b.trim()}\\nolimits`;
    else if (!NAMED.has(what)) { const t = b.trim(); b = /^\\(?:left|begin)/.test(t) || /^\\(?:hat|bar|vec|dot|ddot|tilde|math\w+|operatorname|boldsymbol|text)\{[^{}]*\}$/.test(t) || (t.length < 3 && [...t].length < 2) || /^(?:\\[a-zA-Z]+|\d+|\\[|{}])$/.test(t) ? t : `{${t}}`; }
    let out = b.trim() || "{}";
    if (low) out += `_${group(row([low], false))}`;
    if (high) { const h = own(high).trim(); out += /^[′″‴']+$/.test(h) ? "'".repeat([...h].reduce((s, c) => s + ({ "″": 2, "‴": 3 }[c] || 1), 0)) : `^${group(row([high], false))}`; }
    return NAMED.has(what) || BIG[what] ? `${out} ` : out;
  }

  /** One element as LaTeX. wide: it has the room of a formula on its own line. */
  function one(n, wide) {
    const k = els(n);
    const inside = (w = wide) => row(k, w);
    switch (n.tag) {
      case "mi": case "mo": {
        if (k.length && !n.kids.some((x) => typeof x === "string" && x.trim())) { // \overset and \bmod put more than a sign in here
          const t = row(k, wide).trim();
          return /^\\mathrm\{mod\}$/.test(t) ? " \\bmod " : ` ${t} `;
        }
        const t = own(n).trim();
        if (!t) return "";
        const v = n.attrs.mathvariant;
        if ([...t].length > 1) return /^[′']+$/.test(t) ? "'".repeat(t.length) : /^[a-zA-Z][a-zA-Z ]*$/.test(t) ? word(t, v) : [...t].map(sign).join("");
        if (n.tag === "mo" && SIZES[n.attrs.minsize] && t in FENCE) return `${SIZES[n.attrs.minsize]}${FENCE[t]}`;
        if (n.tag === "mo" && t === "∣" && n.attrs.fence !== "true") return " \\mid ";
        if (n.tag === "mo" && t in FENCE) return FENCE[t];
        if (v && v !== "italic" && VARIANT[v] && !(v === "normal" && !/[a-zA-Z]/.test(t))) return `\\${VARIANT[v]}{${sign(t).trim()}}`;
        return sign(t);
      }
      case "mn": { const t = own(n).trim(); const v = n.attrs.mathvariant; return v === "bold" ? `\\mathbf{${escape(t)}}` : escape(t).replace(/,(?=\d)/g, "{,}").replace(/∞/g, "\\infty "); }
      case "mtext": case "ms": {
        const t = own(n);
        if (/^\s*$/.test(t) && n.kids.join("").includes("\u2063")) return "\\!"; // KaTeX's sign for a negative space
        if (/^\s*$/.test(t)) return !t ? "" : t === "\u2009" || t === "\u200a\u2009" ? "\\," : /^[\u2005\u205f]$/.test(t) ? "\\:" : /^\u2004|^\u2005\u200a/.test(t) ? "\\;" : /^\u2003\u2003/.test(t) ? "\\qquad " : /^\u2003/.test(t) ? "\\quad " : "\\ ";
        const v = n.attrs.mathvariant;
        return `\\${v === "bold" ? "textbf" : v === "italic" ? "textit" : v === "monospace" ? "texttt" : "text"}{${t.replace(/[\u00a0\s]+/g, " ").replace(/\\/g, "\\textbackslash ").replace(/[{}$%#&_]/g, "\\$&").replace(/\^/g, "\\textasciicircum ")}}`;
      }
      case "mspace": { if (n.attrs.linebreak === "newline") return " \\\\ "; const w = parseFloat(n.attrs.width); return !/em$/.test(n.attrs.width || "") || Number.isNaN(w) ? "" : (SPACES.find(([to]) => w <= to) || [0, "\\qquad "])[1]; }
      case "mfrac": { const [a, b] = k; if (!b) return inside(); const t = `{${row([a], false).trim()}}{${row([b], false).trim()}}`; return /^0(?:px|em|pt)?$/.test(n.attrs.linethickness || "") ? `\\genfrac{}{}{0pt}{}${t}` : `\\frac${t}`; }
      case "msqrt": return `\\sqrt{${inside().trim()}}`;
      case "mroot": return k.length < 2 ? inside() : `\\sqrt[${row([k[1]], false).trim()}]{${row([k[0]], wide).trim()}}`;
      case "msub": case "msup": case "msubsup": return scripts(n, wide);
      case "munder": case "mover": case "munderover": return limits(n, wide);
      case "mtable": return grid(n, wide);
      case "mphantom": { const t = inside().trim(); return t ? `\\phantom{${t}}` : ""; } // Firefox leaves out what nobody sees
      case "menclose": { const how = n.attrs.notation || ""; const name = /box/.test(how) ? "boxed" : /updiagonalstrike/.test(how) ? (/down/.test(how) ? "xcancel" : "cancel") : /downdiagonalstrike/.test(how) ? "bcancel" : /horizontalstrike/.test(how) ? "sout" : /phasorangle/.test(how) ? "phase" : ""; return name ? `\\${name}{${inside().trim()}}` : inside(); }
      case "mstyle": return inside(n.attrs.displaystyle ? n.attrs.displaystyle === "true" : wide);
      case "mfenced": return `\\left${FENCE[n.attrs.open ?? "("] ?? "."}${k.map((x) => one(x, wide)).join(n.attrs.separators ?? ",").trim()}\\right${FENCE[n.attrs.close ?? ")"] ?? "."} `;
      case "semantics": return k[0] ? one(k[0], wide) : "";
      case "annotation": case "annotation-xml": return "";
      default: return fenced(k, wide, n.attrs["data-mjx-texclass"] === "INNER") ?? inside(); // math, mrow, mpadded, merror and whatever else holds more of them
    }
  }
  /** The LaTeX of a <math> element. lineNumbers: what stands behind each line of an align. */
  function toTex(math, display, lineNumbers = []) {
    numbers = lineNumbers;
    return one(math, display).replace(/ {2,}/g, " ")
      .replace(/(?:\\ )? ?\\bmod ?(?:\\ )?/g, " \\bmod ").replace(/\\(?:quad |[;:,])\(\\mathrm\{mod\}\\;([^()]*)\)/g, "\\pmod{$1}")
      .replace(/(\\[a-zA-Z]+) (?=[)\]}|,.^_'(\\[]|$)/g, "$1").trim();
  }

  const api = { toTex };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.pasteTex = api;
})(typeof window !== "undefined" ? window : this);
