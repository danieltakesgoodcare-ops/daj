// Formulas for the animated explainer. Reads plain math such as "f = 1/(2*pi*R*C)", works it out, checks that each line of a solution
// really follows from the line before, and lays it out like a printed book. Used by the page and by explain.js on this computer.
// Nothing in a formula is ever run as code.
(function (root) {
  "use strict";
  const GREEK = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω" };
  const LETTER = Object.fromEntries(Object.entries(GREEK).map(([word, sign]) => [sign, word]));
  const FUNCS = { sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, abs: Math.abs, sign: Math.sign, max: Math.max, min: Math.min };
  const RELS = { "=": "=", "≈": "≈", "<": "<", ">": ">", "≤": "≤", "≥": "≥", "≠": "≠", "→": "→" };
  const fail = (why) => { throw new Error(why); };

  // ---------- reading ----------
  const plain = (s) => String(s).replace(/[−–—]/g, "-").replace(/[×·⋅∙]/g, "*").replace(/÷/g, "/").replace(/\*\*/g, "^").replace(/<=/g, "≤").replace(/>=/g, "≥").replace(/!=/g, "≠").replace(/~=|~/g, "≈").replace(/->/g, "→").replace(/==/g, "=").replace(/√/g, "sqrt").replace(/µ/g, "μ").replace(/Ω/g, "Ω")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (m) => `^(${[...m].map((c) => (c === "⁻" ? "-" : "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c))).join("")})`)
    .replace(/[₀-₉]+/g, (m) => `_${[...m].map((c) => c.charCodeAt(0) - 0x2080).join("")}`).replace(/\binfinity\b|\binf\b/gi, "∞");
  /** "f prime of x equals 2 times x" with signs. Small AIs slip into words, even when they're asked for a formula. */
  const signs = (s) => (!/\b(equals?|times|divided by|plus|minus|squared|cubed|prime|square root|to the power)\b/i.test(s) ? s
    : /\b(over|divided by|to the power|square root)\b/i.test(s) && /\b(plus|minus)\b|[-+]/i.test(s) ? "?" : s // nobody can hear where the brackets go
    .replace(/\b([a-z]) prime(?: of ([a-z]))?\b/gi, (m, f, x) => `${f}'${x ? `(${x})` : ""}`).replace(/\b([a-z]) of ([a-z])\b/g, "$1($2)")
    .replace(/\bis equal to\b|\bequals?\b/gi, "=").replace(/\b(?:multiplied by|times)\b/gi, "*").replace(/\bdivided by\b|\bover\b/gi, "/").replace(/\bplus\b/gi, "+").replace(/\bminus\b/gi, "-")
    .replace(/\s*\bsquared\b/gi, "^2").replace(/\s*\bcubed\b/gi, "^3").replace(/\s*\b(?:raised )?to the power(?: of)?\s+/gi, "^").replace(/\b(?:the )?square root of\s+/gi, "sqrt "));
  function tokens(text) {
    const src = signs(plain(text)).trim();
    if (!src || src.length > 240) fail("empty or too long");
    const out = [];
    const re = /\s*(?:(\d+(?:\.\d+)?(?:[eE][-+]?\d+(?![\w.]))?|\.\d+)|([A-Za-zα-ωΑ-Ω]+)(\d+)?(?:_(?:\{([^{}]{1,16})\}|([A-Za-z0-9α-ω]{1,12})))?('*)|([-+*/^()[\]|,!%°∞±]|[=≈<>≤≥≠→]))/y;
    while (re.lastIndex < src.length) {
      const m = re.exec(src);
      if (!m) fail(`can't read "${src.slice(0, 40)}"`);
      if (m[1] !== undefined) out.push({ n: Number(m[1]), s: m[1] });
      else if (m[2]) out.push({ w: m[2], d: m[3] || "", sub: m[4] ?? m[5] ?? "", prime: m[6] || "" });
      else out.push({ o: m[7] });
    }
    return out;
  }
  const variable = (s, sub = "", word = false) => ({ k: "var", s: GREEK[s] || s, sub, word, id: (LETTER[s] || s) + (sub ? `_${sub}` : "") });
  const INDEX = /^(out|in|eq|avg|ave|max|min|tot|total|load|bat|oc|be|ce|net|on|off|line|base|gain|rate|air|earth|sun|ideal|real|a|e|i|o|u|y)$/;
  /** What a run of letters means: one letter, a letter with a small index, a word, or letters multiplied. */
  function letters(t) {
    const { w, prime } = t;
    const sub = t.d + (t.d && t.sub ? "," : "") + t.sub;
    const done = (v) => { if (prime) { v.prime = prime; v.id += prime; } return [v]; };
    if (GREEK[w] || LETTER[w]) return done(variable(LETTER[w] || w, sub));
    if (w.length === 1) return done(variable(w, sub));
    const greek = Object.keys(GREEK).filter((g) => w.startsWith(g) && w.length === g.length + 1).sort((a, b) => b.length - a.length)[0]; // "omegat"
    if (greek && !/^(eta|psi|chi|phi|rho|nu|mu|xi|pi)$/.test(greek)) return [variable(greek), ...done(variable(w.at(-1), sub))];
    if (/^[A-Z][a-z]+$/.test(w) && w.length < 7 && (!/[aeiouy]/.test(w.slice(1)) || INDEX.test(w.slice(1)))) return done(variable(w[0], w.slice(1) + sub)); // Vout, Req, but not Water
    if (/^[a-z](out|in|th|eq|max|min|rms|avg|ref|tot|sat|peak|pp|ss)$/.test(w) || /^[fw][csnor]$/.test(w)) return done(variable(w[0], w.slice(1) + sub)); // vin, fc
    if (w.length > 2 && /[aeiouy]/i.test(w) && !/^[A-Z]+$/.test(w)) return done(variable(w, sub, true)); // force, mass
    return [...w].map((c, i, all) => (i === all.length - 1 ? done(variable(c, sub))[0] : variable(c)));
  }
  const op = (o, a, b) => ({ k: "op", o, a, b });
  /** The formula as a tree, or an error when it isn't one. */
  function parse(text) {
    const ts = tokens(text);
    let i = 0;
    let depth = 0;
    const at = (o) => ts[i]?.o === o;
    const take = (o) => { if (!at(o)) fail(`expected ${o}`); i++; };
    const isD = (t, one) => t?.w && !t.d && new RegExp(one ? "^d$" : "^d[A-Za-zα-ωΑ-Ω]$").test(t.w);
    function relation() {
      const parts = [sum()];
      const signs = [];
      while (ts[i] && RELS[ts[i].o]) { signs.push(ts[i++].o); parts.push(sum()); }
      return signs.length ? { k: "rel", signs, parts } : parts[0];
    }
    function sum() {
      let v = product();
      while (at("+") || at("-") || at("±")) { const o = ts[i++].o; v = op(o, v, product()); }
      return v;
    }
    const starts = (t) => t && (t.n !== undefined || t.w || t.o === "(" || t.o === "∞" || t.o === "[");
    const prose = (t) => t?.w && !t.d && !t.sub && /^(to|per|of|the|and|is|are|for|when|if|as|at|by|with|or|from|than|then|so|has|gives|each|where)$/i.test(t.w); // a sentence, not a formula
    if (ts.some(prose)) fail("words");
    function product() {
      let v = signed();
      for (;;) {
        if (at("*") || at("/")) { const o = ts[i++].o; v = op(o, v, signed()); } else if (starts(ts[i])) v = op("*", v, power());
        else return v;
      }
    }
    function signed() {
      if (at("-")) { i++; return { k: "neg", a: signed() }; }
      if (at("+")) { i++; return signed(); }
      if (at("±")) { i++; return { k: "neg", a: signed(), pm: true }; }
      return power();
    }
    function power() {
      const list = atom();
      let v = list.pop();
      if (at("^")) { i++; v = op("^", v, signed()); }
      if (at("!") || at("%") || at("°")) v = { k: "post", o: ts[i++].o, a: v };
      return [...list, v].reduce((a, b) => op("*", a, b));
    }
    function args(close = ")") {
      const list = [sum()];
      while (at(",")) { i++; list.push(sum()); }
      take(close);
      return list;
    }
    /** One thing, or a few letters that belong together ("mgh"): only the last one takes the power. */
    function atom() {
      if (++depth > 120) fail("too deep");
      const t = ts[i++] || fail("ends too early");
      let v;
      if (t.n !== undefined) v = [{ k: "num", v: t.n, s: t.s }];
      else if (t.o === "∞") v = [{ k: "inf" }];
      else if (t.o === "(") { const a = sum(); take(")"); v = [{ k: "par", a }]; } else if (t.o === "[") { const a = sum(); take("]"); v = [{ k: "par", a }]; } else if (t.o === "|") { const a = sum(); take("|"); v = [{ k: "fn", f: "abs", a: [a] }]; } else if (!t.w) fail(`unexpected ${t.o}`);
      else if (/^(lim|limit)$/.test(t.w)) { // lim h->0 (...), lim_{h->0} ..., lim(h->0) ...
        const inside = t.sub ? parse(t.sub) : null;
        let by = inside;
        if (!by) { const open = at("("); if (open) i++; const x = atom().pop(); if (!at("→")) fail("lim"); i++; by = { k: "rel", signs: ["→"], parts: [x, at("-") ? signed() : power()] }; if (open) take(")"); }
        if (by.k !== "rel" || by.signs[0] !== "→" || by.parts[0].k !== "var") fail("lim");
        if (at(",")) i++;
        v = [{ k: "lim", by: by.parts[0], to: by.parts[1], of: product() }];
      } else if (/^(diff|deriv|derivative)$/.test(t.w) && at("(")) { i++; const a = args(); if (a.length !== 2 || a[1].k !== "var") fail("diff"); v = [{ k: "diff", of: a[0], by: a[1] }]; } else if (/^(int|integral|integrate)$/.test(t.w) && at("(")) { i++; const a = args(); if ((a.length !== 2 && a.length !== 4) || a[1].k !== "var") fail("int"); v = [{ k: "big", o: "∫", of: a[0], by: a[1], lo: a[2], hi: a[3] }]; } else if (t.w === "sum" && at("(")) { i++; const a = args(); if (a.length !== 4 || a[1].k !== "var") fail("sum"); v = [{ k: "big", o: "∑", of: a[0], by: a[1], lo: a[2], hi: a[3] }]; } else if (isD(t) && at("/") && isD(ts[i + 1])) { // di/dt
        const by = ts[i + 1];
        i += 2;
        v = [{ k: "diff", of: applied(variable(LETTER[t.w[1]] || t.w[1], t.d + t.sub)), by: variable(LETTER[by.w[1]] || by.w[1]) }];
      } else if (isD(t, true) && at("/") && isD(ts[i + 1])) { // d/dt (something)
        const by = ts[i + 1];
        i += 2;
        const of = power();
        v = [{ k: "diff", of: of.k === "par" ? of.a : of, by: variable(LETTER[by.w[1]] || by.w[1]), open: true }];
      } else if (FUNCS[t.w + t.d] || (FUNCS[t.w] && (!t.d || t.w === "log"))) {
        const f = FUNCS[t.w + t.d] ? t.w + t.d : t.w === "log" && FUNCS[`log${t.sub}`] ? `log${t.sub}` : t.w;
        let pow = null;
        if (at("^")) { i++; pow = at("-") ? signed() : atom().pop(); }
        let a;
        if (at("(")) { i++; a = args(); } else a = [f === "sqrt" ? atom().pop() : power()]; // sin x
        const fn = { k: "fn", f, a };
        v = [pow ? { ...op("^", fn, pow), fnpow: true } : fn];
      } else {
        v = letters(t);
        v.push(applied(v.pop()));
      }
      depth--;
      return v;
    }
    /** v(t), x[n], f(x + h): a value that depends on something, not a product. */
    function applied(v) {
      const open = ts[i]?.o;
      if ((open !== "(" && open !== "[") || v.k !== "var") return v;
      const [a, b, c, d] = ts.slice(i + 1, i + 5);
      const close = open === "(" ? ")" : "]";
      const depends = (t) => t?.w && !t.sub && /^(t|x|n|s|z|k|w|f|omega|ω|theta|θ|jw|jomega|jω|tau|τ|A|B|X)$/.test(t.w) && t.w !== LETTER[v.s] && t.w !== v.s;
      const simple = depends(a) && (b?.o === close || (/^[-+/]$/.test(b?.o) && (c?.n !== undefined || (c?.w && c.w.length < 4)) && d?.o === close));
      if (!simple && !(a?.n !== undefined && b?.o === close && /^[a-zA-Z]$/.test(v.s) && /^[fgvixyhupq]$/i.test(v.s) && !v.sub)) return v;
      if (open === "(" && /^[ACDKLMRabcdkmr]$/.test(v.s) && !v.sub && a.n === undefined && !/^[tns]$/.test(a.w)) return v; // R(x) is mostly a product, v(t) isn't
      i++;
      return { k: "app", v, a: args(close), open };
    }
    const tree = relation();
    if (i < ts.length) fail(`unexpected "${ts[i].o || ts[i].w || ts[i].s}"`);
    return tree;
  }
  const read = (text) => { try { return parse(text); } catch { return null; } };

  // ---------- working out ----------
  const bare = (n) => (n.k === "par" ? bare(n.a) : n);
  const keyOf = (n) => (n.k === "app" ? n.v.id : n.k === "diff" ? `d(${keyOf(bare(n.of))})/d${n.by.id}` : n.k === "var" ? n.id : "?");
  let fuel = Infinity; // how many small steps are left
  /** Does a job with a limit on the work, because sums inside sums could keep a computer busy for hours. What doesn't fit is NaN, or "unknown". */
  function within(steps, job) {
    const before = fuel;
    const most = (fuel = Math.min(before, steps));
    try { return job(); } finally { fuel = before - (most - fuel); }
  }
  /** The value of a tree with these letters, or NaN. */
  function value(n, env) {
    if (--fuel < 0) return NaN;
    switch (n.k) {
      case "num": return n.v;
      case "inf": return Infinity;
      case "var": return env[n.id] ?? (n.id === "pi" ? Math.PI : n.id === "e" ? Math.E : NaN);
      case "app": {
        if (typeof env[n.v.id] === "function") return env[n.v.id](...n.a.map((a) => value(a, env)));
        if (n.v.id === "u" && env.u === undefined) { const at = value(n.a[0], env); return Number.isNaN(at) ? NaN : at >= 0 ? 1 : 0; } // the unit step
        const a = bare(n.a[0]); // x[n-1] is another number than x[n]
        return a.k === "var" ? env[n.v.id] ?? NaN : env[`${n.v.id}@${show(n.a[0])}`] ?? NaN;
      }
      case "par": return value(n.a, env);
      case "neg": return -value(n.a, env);
      case "post": { const a = value(n.a, env); if (n.o === "%") return a / 100; if (n.o === "°") return (a * Math.PI) / 180; if (!Number.isInteger(a) || a < 0 || a > 170) return NaN; let f = 1; for (let i = 2; i <= a; i++) f *= i; return f; }
      case "fn": return FUNCS[n.f](...n.a.map((a) => value(a, env)));
      case "op": { const a = value(n.a, env); const b = value(n.b, env); return n.o === "+" || n.o === "±" ? a + b : n.o === "-" ? a - b : n.o === "*" ? a * b : n.o === "/" ? a / b : a ** b; }
      case "diff": {
        const known = env[keyOf(n)];
        if (known !== undefined) return known;
        const x = env[n.by.id];
        if (x === undefined || !uses(n.of, n.by.id)) return NaN;
        const h = Math.max(1e-5, Math.abs(x) * 1e-5);
        return (value(n.of, { ...env, [n.by.id]: x + h }) - value(n.of, { ...env, [n.by.id]: x - h })) / (2 * h);
      }
      case "lim": { // from both sides, close by
        const to = value(n.to, env);
        const f = (x) => value(n.of, { ...env, [n.by.id]: x });
        if (to === Infinity || to === -Infinity) { const [a, b] = [f(Math.sign(to) * 1e6), f(Math.sign(to) * 1e7)]; return Math.abs(a - b) <= Math.abs(b) * 1e-4 + 1e-5 ? b : NaN; }
        const h = Math.max(1e-5, Math.abs(to) * 1e-5);
        const [a, b] = [f(to - h), f(to + h)];
        return Math.abs(a - b) <= (Math.abs(a) + Math.abs(b)) * 1e-3 + 1e-4 ? (a + b) / 2 : NaN;
      }
      case "big": {
        if (!n.lo) return NaN;
        const [a, b] = [value(n.lo, env), value(n.hi, env)];
        if (n.o === "∑") { if (!Number.isInteger(a) || !(b - a < 5000)) return NaN; let t = 0; for (let i = a; i <= b; i++) t += value(n.of, { ...env, [n.by.id]: i }); return t; }
        return integral((x) => value(n.of, { ...env, [n.by.id]: x }), a, b);
      }
      default: return NaN;
    }
  }
  /** Simpson's rule, good to about six digits for the smooth curves of a class. */
  function integral(f, a, b, steps = 400) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
    const h = (b - a) / steps;
    let t = f(a) + f(b);
    for (let i = 1; i < steps; i++) t += f(a + i * h) * (i % 2 ? 4 : 2);
    return (t * h) / 3;
  }
  /** Every letter that needs a value. */
  function names(n, out = new Set(), inside = new Set()) {
    if (n.k === "var") { if (!inside.has(n.id) && n.id !== "pi" && !(n.id === "e" && !n.sub)) out.add(n.id); } else if (n.k === "app") { const a = bare(n.a[0]); out.add(a.k === "var" ? n.v.id : `${n.v.id}@${show(n.a[0])}`); if (n.v.id === "u") out.delete("u"); } else if (n.k === "diff") { if (uses(n.of, n.by.id) && bare(n.of).k !== "app") { names(n.of, out, inside); } else out.add(keyOf(n)); } else if (n.k === "lim") { names(n.of, out, new Set([...inside, n.by.id])); names(n.to, out, inside); } else if (n.k === "big") { const more = new Set([...inside, n.by.id]); names(n.of, out, more); if (n.lo) { names(n.lo, out, inside); names(n.hi, out, inside); } } else for (const c of kids(n)) names(c, out, inside);
    return out;
  }
  const kids = (n) => (n.k === "op" ? [n.a, n.b] : n.k === "fn" || n.k === "app" ? n.a : n.k === "par" || n.k === "neg" || n.k === "post" ? [n.a] : n.k === "rel" ? n.parts : n.k === "diff" ? [n.of] : n.k === "lim" ? [n.of, n.to] : n.k === "big" ? [n.of, ...(n.lo ? [n.lo, n.hi] : [])] : []);
  function uses(n, id) { return (n.k === "var" && n.id === id) || (n.k === "app" && n.v.id === id) || kids(n).some((c) => uses(c, id)); }

  /** The value of `id` that makes a = b true. Looks at positive numbers first, because that's what parts and lengths are. */
  function solve(a, b, id, env = {}) {
    const f = (x) => value(a, { ...env, [id]: x }) - value(b, { ...env, [id]: x });
    const only = (n) => bare(n).k === "var" && bare(n).id === id;
    if ((only(a) || keyOf(bare(a)) === id) && !uses(b, id)) return value(b, env);
    if ((only(b) || keyOf(bare(b)) === id) && !uses(a, id)) return value(a, env);
    const spots = [];
    for (let e = -12; e <= 12; e += 0.25) spots.push(10 ** e);
    for (const line of [spots, [...spots].reverse().map((x) => -x).concat(0, spots)]) {
      let before = null;
      for (const x of line) {
        const y = f(x);
        if (y === 0) return x;
        if (Number.isFinite(y) && before && Number.isFinite(before.y) && Math.sign(y) !== Math.sign(before.y)) {
          let [lo, hi, flo] = [before.x, x, before.y];
          for (let i = 0; i < 200; i++) { const mid = lo > 0 && hi / lo > 4 ? Math.sqrt(lo * hi) : (lo + hi) / 2; const m = f(mid); if (!Number.isFinite(m)) break; if (Math.sign(m) === Math.sign(flo)) { lo = mid; flo = m; } else hi = mid; }
          const at = (lo + hi) / 2;
          const size = Math.abs(value(a, { ...env, [id]: at })) + Math.abs(value(b, { ...env, [id]: at }));
          if (Math.abs(f(at)) <= size * 1e-6 + 1e-12) return at; // a real crossing, not a jump to infinity
        }
        before = { x, y };
      }
    }
    return NaN;
  }

  const rounded = (n) => (n.k === "num" ? /\./.test(n.s) : n.k !== "var" && kids(n).some(rounded));
  let seed = 7;
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }; // the same numbers every time, so a check never changes its mind
  /**
   * Does the second line follow from the first? "right", "wrong", or "unknown" when numbers can't tell (a new letter came in, or no solution was found).
   * It puts numbers in: whatever makes the first line true has to make the second one true as well.
   */
  function follows(first, second) {
    const [a, b] = [first, second].map((x) => (typeof x === "string" ? read(x) : x));
    if (!a || !b) return "unknown";
    const [na, nb] = [names(a), names(b)];
    seed = 7;
    const close = (x, y, signs) => { const slack = signs === "≈" || rounded(b) || rounded(a) ? 0.004 : 1e-5; return Math.abs(x - y) <= (Math.abs(x) + Math.abs(y)) * slack + 1e-9; };
    if (a.k !== "rel" || b.k !== "rel") {
      if (a.k === "rel" || b.k === "rel" || [...nb].some((x) => !na.has(x))) return "unknown";
      let good = 0;
      for (let t = 0; t < 6; t++) { const env = Object.fromEntries([...na].map((x) => [x, 0.4 + 2.4 * random()])); const [x, y] = [value(a, env), value(b, env)]; if (Number.isNaN(x) || Number.isNaN(y)) continue; if (!close(x, y)) return "wrong"; good++; }
      return good ? "right" : "unknown";
    }
    if ([...a.signs, ...b.signs].some((s) => s !== "=" && s !== "≈") || [...nb].some((x) => !na.has(x))) return "unknown";
    let good = 0;
    let bad = 0;
    for (let t = 0; t < 14 && good + bad < 5; t++) {
      const env = Object.fromEntries([...na].map((x) => [x, 0.4 + 2.4 * random()]));
      const id = [...na].filter((x) => !x.startsWith("d(") || na.size === 1)[t % Math.max(1, [...na].filter((x) => !x.startsWith("d(") || na.size === 1).length)];
      const all = (n) => n.parts.slice(1).every((p, i) => close(value(n.parts[i], env), value(p, env), n.signs[i]));
      if (id && !all(a)) { const x = solve(a.parts[0], a.parts.at(-1), id, env); if (!Number.isFinite(x)) continue; env[id] = x; } // some lines are true for every number
      if (b.parts.some((p) => !Number.isFinite(value(p, env)))) continue;
      if (!all(a)) continue; // the first line isn't true for these numbers, so it says nothing
      if (all(b)) good++; else bad++;
      if (!id) break; // only numbers: once is enough
    }
    return good && good >= bad ? "right" : bad ? "wrong" : "unknown";
  }

  /** Is the second line the first one with numbers put in for some letters? Returns them, such as { R: 100 }, or null. */
  function putIn(first, second) {
    const [a, b] = [first, second].map((x) => (typeof x === "string" ? read(x) : x));
    if (a?.k !== "rel" || b?.k !== "rel" || a.parts.length !== b.parts.length) return null;
    const pairs = a.parts.map((p, i) => { const q = b.parts[i]; return p.k === "app" && q.k === "app" && p.v.id === q.v.id && p.a.length === 1 && q.a.length === 1 ? [p.a[0], q.a[0]] : [p, q]; }); // f(x) and f(3)
    const [na, nb] = [0, 1].map((n) => new Set(pairs.flatMap((p) => [...names(p[n])])));
    const gone = [...na].filter((x) => !nb.has(x));
    if (!gone.length || gone.length > 3 || [...nb].some((x) => !na.has(x))) return null;
    const seen = new Set(); // the numbers in the new line are the only ones that can have been put in
    JSON.stringify(b, (_, n) => { if (n?.k === "num") seen.add(n.v); if (n?.k === "neg" && n.a?.k === "num") seen.add(-n.a.v); if (n?.k === "op" && n.o === "-" && n.b?.k === "num") seen.add(-n.b.v); return n; });
    const list = [...seen].slice(0, 9);
    seed = 11;
    const rest = Array.from({ length: 3 }, () => Object.fromEntries([...nb].map((x) => [x, 0.4 + 2.4 * random()])));
    const fits = (env) => rest.every((r) => pairs.every(([p, q]) => { const [x, y] = [value(p, { ...r, ...env }), value(q, r)]; return Number.isFinite(x) && Math.abs(x - y) <= (Math.abs(x) + Math.abs(y)) * 1e-6 + 1e-12; }));
    const go = (i, env) => { if (i === gone.length) return fits(env) ? env : null; for (const v of list) { const hit = go(i + 1, { ...env, [gone[i]]: v }); if (hit) return hit; } return null; };
    return go(0, {});
  }

  // ---------- writing ----------
  const minus = "−";
  /** A number the way people write it: 0.000015 is 1.5 × 10^-5. Returns [digits, power]. */
  function digits(v, sig = 4) {
    if (!Number.isFinite(v)) return [String(v), 0];
    const a = Math.abs(v);
    if (a !== 0 && (a >= 1e6 || a < 1e-3)) { const e = Math.floor(Math.log10(a) + 1e-9); const m = Number((v / 10 ** e).toPrecision(sig)); return Math.abs(m) >= 10 ? [String(m / 10), e + 1] : [String(m), e]; }
    const s = String(Number(v.toPrecision(Math.max(sig, Math.min(6, Math.ceil(Math.log10(a + 1)))))));
    return [a >= 10000 ? s.replace(/^(-?\d+)/, (w) => w.replace(/\B(?=(\d{3})+$)/g, ",")) : s, 0];
  }
  const nice = (v, sig = 4) => { const [m, e] = digits(v, sig); const power = [...String(e)].map((c) => (c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[c])).join(""); return `${m.replace("-", minus)}${e ? ` × 10${power}` : ""}`; };
  const PRE = [[1e12, "T"], [1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "μ"], [1e-9, "n"], [1e-12, "p"], [1e-15, "f"]];
  /** 0.0032 A as "3.2 mA". */
  function withUnit(v, unit = "", sig = 4) {
    const u = unit.trim().replace(/^ohms?$/i, "Ω").replace(/^(k|M|m|G)ohms?$/, "$1Ω").replace(/^u(?=[AVFHsWJCm]$)/, "μ").replace(/\^2$/, "²").replace(/\^3$/, "³");
    if (/^(V|A|W|Hz|Ω|F|H|J|C|s|m|N|Pa|S|T|Wb|VA)$/.test(u) && v && Number.isFinite(v) && (Math.abs(v) >= 1e4 || Math.abs(v) < 0.1)) {
      const p = PRE.find(([size]) => Math.abs(v) >= size * 0.99999);
      if (p && !(u === "s" && p[0] > 1) && !(u === "m" && p[0] > 1e3)) return `${nice(v / p[0], sig)} ${p[1]}${u}`;
    }
    return `${nice(v, sig)}${u ? (/^[°%]/.test(u) ? u : ` ${u}`) : ""}`;
  }
  /** A tree as plain text again, for the script and for screen readers. */
  function show(n) {
    switch (n.k) {
      case "num": return n.text || n.s;
      case "inf": return "∞";
      case "var": return n.s + (n.sub ? `_${n.sub}` : "") + (n.prime || "");
      case "app": return `${show(n.v)}${n.open}${n.a.map(show).join(", ")}${n.open === "(" ? ")" : "]"}`;
      case "par": return `(${show(n.a)})`;
      case "neg": return `${n.pm ? "±" : "-"}${show(n.a)}`;
      case "post": return show(n.a) + n.o;
      case "fn": return `${n.f}(${n.a.map(show).join(", ")})`;
      case "op": return n.o === "+" || n.o === "-" || n.o === "±" ? `${show(n.a)} ${n.o} ${show(n.b)}` : `${show(n.a)}${n.o}${show(n.b)}`;
      case "diff": return n.open ? `d/d${show(n.by)}(${show(n.of)})` : `d${show(n.of)}/d${show(n.by)}`;
      case "lim": return `lim ${show(n.by)}→${show(n.to)} ${show(n.of)}`;
      case "big": return `${n.o === "∑" ? "sum" : "int"}(${[n.of, n.by, ...(n.lo ? [n.lo, n.hi] : [])].map(show).join(", ")})`;
      case "rel": return n.parts.map((p, i) => `${i ? ` ${n.signs[i - 1]} ` : ""}${show(p)}`).join("");
      default: return "";
    }
  }
  /** The same formula with numbers where letters were. Each number keeps the letter's name, so it can fly to its place. */
  function put(n, values) {
    const go = (x, tight) => {
      const id = x.k === "var" ? x.id : x.k === "app" ? x.v.id : "";
      if (id && values[id]) { const num = { k: "num", v: values[id].v, s: String(values[id].v), text: values[id].text, from: id }; return tight && (values[id].v < 0 || /×/.test(values[id].text || "")) ? { k: "par", a: num } : num; }
      if (x.k === "op") return { ...x, a: go(x.a, x.o !== "+" && x.o !== "-" && x.o !== "±" && !(x.o === "/")), b: go(x.b, x.o !== "/" && !(x.o === "^")) };
      if (x.k === "fn") return { ...x, a: x.a.map((a) => go(a, false)) };
      if (x.k === "par" || x.k === "neg" || x.k === "post") return { ...x, a: go(x.a, x.k !== "par") };
      if (x.k === "rel") return { ...x, parts: x.parts.map((p) => go(p, false)) };
      return x;
    };
    return go(n, false);
  }

  // ---------- laying out ----------
  const UPRIGHT = { asin: "sin⁻¹", acos: "cos⁻¹", atan: "tan⁻¹", arcsin: "sin⁻¹", arccos: "cos⁻¹", arctan: "tan⁻¹", sign: "sgn" };
  /**
   * Where every sign of a formula goes. `measure(text, font, size)` gives a width; fonts are "i" (slanted letters), "r" (upright) and "1" to "4" (tall brackets).
   * Returns { w, a, d, items }: width, height above and below the line, and items { t, s, f, z, x, y, v, key }, with y counted from the line.
   */
  function layout(tree, size, measure) {
    const none = { w: 0, a: 0, d: 0, items: [] };
    const glyph = (s, f, z, more = {}) => ({ w: measure(s, f, z), a: z * (/^[a-z]$/.test(s) && !/[bdfhiklt]/.test(s) ? 0.5 : 0.74), d: z * (/[gjpqy(),[\]|βμρφψ]/.test(s) ? 0.24 : 0.02), items: [{ t: "g", s, f, z, x: 0, y: 0, key: more.v || s, ...more }] });
    const shift = (b, x, y) => b.items.map((i) => ({ ...i, x: i.x + x, y: i.y + y }));
    const row = (...list) => { const out = { w: 0, a: 0, d: 0, items: [] }; for (const b of list) { if (typeof b === "number") { out.w += b; continue; } out.items.push(...shift(b, out.w, 0)); out.w += b.w; out.a = Math.max(out.a, b.a); out.d = Math.max(out.d, b.d); } return out; };
    const AXIS = 0.25;
    function brackets(b, z, open = "(", close = ")") {
      const tall = Math.max(b.a - AXIS * z, b.d + AXIS * z) * 2;
      const [f, n] = tall <= z * 1.02 ? ["r", 1] : tall <= z * 1.25 ? ["1", 1.2] : tall <= z * 1.85 ? ["2", 1.8] : tall <= z * 2.45 ? ["3", 2.4] : ["4", 3];
      const s = f === "4" ? Math.max(z, tall / 3) : z;
      const side = (c) => { const g = glyph(c, f, s); g.a = AXIS * z + (n * s) / 2; g.d = (n * s) / 2 - AXIS * z; g.items[0].y = s === z ? 0 : AXIS * (s - z); return g; };
      return row(side(open), b, side(close));
    }
    function name(n, z) {
      const v = n.id;
      const word = n.word || (n.s.length > 1);
      const g = glyph(n.s, word || /[Α-Ω]/.test(n.s) ? "r" : "i", z, { v });
      const letter = g.w;
      let b = g;
      if (n.prime) { const mark = glyph("′".repeat(n.prime.length), "r", z * 0.7, { v, key: `${v}'` }); b = { w: b.w + mark.w + z * 0.04, a: Math.max(b.a, z * 0.86), d: b.d, items: [...b.items, ...shift(mark, b.w + z * 0.05, -z * 0.36)] }; }
      if (n.sub) { const small = glyph(n.sub, /^[a-z]$/i.test(n.sub) ? "i" : "r", z * 0.68, { v, key: `${v}_` }); b = { w: b.w + small.w + z * 0.03, a: b.a, d: Math.max(b.d, z * 0.17 + small.d), items: [...b.items, ...shift(small, b.w + z * 0.01, z * 0.17)] }; }
      b.letter = letter;
      return b;
    }
    function number(n, z) {
      const more = n.from ? { v: n.from, key: n.from } : {};
      if (n.text) return glyph(n.text, "r", z, more);
      const [m, e] = /[eE]/.test(n.s) || n.v >= 1e6 ? digits(n.v) : [n.s.length < 5 || /\./.test(n.s) ? n.s : digits(n.v, 6)[0], 0];
      if (!e) return glyph(m.replace("-", minus), "r", z, more);
      return m === "1" ? power(glyph("10", "r", z, more), glyph(String(e).replace("-", minus), "r", z * 0.68, more), z) : row(glyph(m.replace("-", minus), "r", z, more), z * 0.16, glyph("×", "r", z, more), z * 0.16, power(glyph("10", "r", z, more), glyph(String(e).replace("-", minus), "r", z * 0.68, more), z));
    }
    function power(b, e, z) {
      const up = Math.max(0.4 * z, b.a - 0.32 * z);
      const x = (b.letter && b.a < z ? b.letter : b.w) + z * 0.05;
      return { w: Math.max(b.w, x + e.w) + z * 0.03, a: Math.max(b.a, up + e.a), d: b.d, items: [...b.items, ...shift(e, x, -up)] };
    }
    function fraction(top, bottom, z) {
      const line = Math.max(1.5, z * 0.045);
      const w = Math.max(top.w, bottom.w) + z * 0.22;
      const gap = z * 0.16;
      const ty = -(AXIS * z + gap + top.d);
      const by = -AXIS * z + gap + bottom.a;
      return { w: w + z * 0.12, a: -ty + top.a, d: by + bottom.d, items: [...shift(top, z * 0.06 + (w - top.w) / 2, ty), { t: "l", x: z * 0.06, y: -AXIS * z - line / 2, w, h: line, key: "/bar" }, ...shift(bottom, z * 0.06 + (w - bottom.w) / 2, by)] };
    }
    const product = (n) => (n.k === "op" && n.o === "*" ? [...product(n.a), ...product(n.b)] : [n]);
    const simple = (n) => product(bare(n)).every((x) => x.k === "var" || x.k === "num");
    /** `deep` counts how far inside fractions and powers this is: 0 is the main line. */
    function draw(n, z, deep) {
      switch (n.k) {
        case "num": return number(n, z);
        case "inf": return glyph("∞", "r", z);
        case "var": return name(n, z);
        case "app": return row(name(n.v, z), brackets(row(...n.a.flatMap((a, i) => [...(i ? [glyph(",", "r", z), z * 0.16] : []), draw(a, z, deep)])), z, n.open, n.open === "(" ? ")" : "]"));
        case "par": return brackets(draw(n.a, z, deep), z);
        case "neg": return row(glyph(n.pm ? "±" : minus, "r", z), z * 0.04, draw(n.a, z, deep));
        case "post": return row(draw(n.a, z, deep), glyph(n.o, "r", z));
        case "rel": return row(...n.parts.flatMap((p, i) => [...(i ? [z * 0.28, glyph(n.signs[i - 1], "r", z), z * 0.28] : []), draw(p, z, deep)]));
        case "diff": {
          const d = (x) => row(glyph("d", "i", x), x * 0.02);
          const by = row(d(z * 0.9), draw(n.by, z * 0.9, deep + 1));
          if (n.open) return row(fraction(d(z * 0.9), by, z), z * 0.08, brackets(draw(n.of, z, deep), z));
          return fraction(row(d(z * 0.9), draw(n.of, z * 0.9, deep + 1)), by, z);
        }
        case "lim": {
          const word = glyph("lim", "r", z);
          const under = row(draw(n.by, z * 0.62, 2), z * 0.08, glyph("→", "r", z * 0.62), z * 0.08, draw(n.to, z * 0.62, 2));
          const w = Math.max(word.w, under.w);
          return row({ w, a: word.a, d: under.a + under.d + z * 0.1, items: [...shift(word, (w - word.w) / 2, 0), ...shift(under, (w - under.w) / 2, z * 0.12 + under.a)] }, z * 0.16, draw(n.of, z, deep));
        }
        case "big": {
          const sign = glyph(n.o, "2", z * 0.95);
          sign.a = z * 0.95; sign.d = z * 0.45;
          const small = (x) => (x ? draw(x, z * 0.6, deep + 2) : none);
          const [lo, hi] = [n.o === "∑" && n.lo ? row(draw(n.by, z * 0.6, 2), glyph("=", "r", z * 0.6), small(n.lo)) : small(n.lo), small(n.hi)];
          let head;
          if (n.o === "∑") {
            const w = Math.max(sign.w, lo.w, hi.w);
            head = { w, a: sign.a + hi.a + hi.d + z * 0.14, d: sign.d + lo.a + lo.d + z * 0.14, items: [...shift(sign, (w - sign.w) / 2, 0), ...shift(hi, (w - hi.w) / 2, -sign.a - z * 0.12 - hi.d), ...shift(lo, (w - lo.w) / 2, sign.d + z * 0.12 + lo.a)] };
          } else head = { w: sign.w + Math.max(lo.w, hi.w + z * 0.12), a: sign.a + hi.a * 0.6, d: sign.d + lo.d, items: [...sign.items, ...shift(hi, sign.w + z * 0.1, -sign.a + hi.a * 0.5), ...shift(lo, sign.w - z * 0.06, sign.d)] };
          const body = bare(n.of).k === "op" && /[-+±]/.test(bare(n.of).o) ? brackets(draw(bare(n.of), z, deep), z) : draw(n.of, z, deep);
          return row(head, z * 0.14, body, ...(n.o === "∫" ? [z * 0.14, glyph("d", "i", z), draw(n.by, z, deep)] : []));
        }
        case "fn": {
          if (n.f === "sqrt") {
            const b = draw(bare(n.a[0]), z, deep);
            const lead = z * 0.72;
            const over = z * 0.14;
            const a = Math.max(b.a, z * 0.7) + over;
            return { w: lead + b.w + z * 0.1, a: a + z * 0.06, d: b.d + z * 0.04, items: [{ t: "r", x: 0, y: -a, w: lead + b.w + z * 0.06, h: a + b.d + z * 0.04, lead, z, key: "√" }, ...shift(b, lead, 0)] };
          }
          if (n.f === "abs") { const b = draw(n.a[0], z, deep); const h = b.a + b.d + z * 0.12; const bar = (x) => ({ t: "l", x, y: -b.a - z * 0.06, w: Math.max(1.5, z * 0.045), h, key: "|" }); return { w: b.w + z * 0.3, a: b.a + z * 0.06, d: b.d + z * 0.06, items: [bar(z * 0.05), ...shift(b, z * 0.15, 0), bar(b.w + z * 0.24)] }; }
          if (n.f === "exp") return power(glyph("e", "i", z), draw(bare(n.a[0]), z * 0.68, deep + 2), z);
          return row(fname(n.f, z), called(n, z, deep));
        }
        case "op": {
          if (n.o === "^") {
            const e = bare(n.b);
            if (n.fnpow) return row(power(fname(n.a.f, z), draw(e, z * 0.68, deep + 2), z), called(n.a, z, deep));
            const b = bare(n.a).k === "num" || n.a.k === "var" || n.a.k === "par" || n.a.k === "app" ? draw(n.a, z, deep) : brackets(draw(n.a, z, deep), z);
            return power(b, draw(e, z * 0.68, deep + 2), z);
          }
          if (n.o === "/") {
            if (deep > 1) return row(draw(bare(n.a).k === "op" && /[-+]/.test(bare(n.a).o) ? n.a : bare(n.a), z, deep), z * 0.03, glyph("/", "r", z), z * 0.03, draw(simple(n.b) ? bare(n.b) : n.b, z, deep));
            const s = deep ? z * 0.74 : z * 0.92;
            return fraction(draw(bare(n.a), s, deep + 1), draw(bare(n.b), s, deep + 1), z);
          }
          if (n.o === "*") {
            const list = product(n);
            const out = [];
            list.forEach((x, i) => {
              const b = bare(x);
              const box = draw(x, z, deep);
              if (i) {
                const p = bare(list[i - 1]);
                const digit = (y, end) => y.k === "num" || (y.k === "op" && y.o === "^" && bare(end ? y.b : y.a).k === "num" && !end);
                if (digit(b) && x.k !== "par") out.push(z * 0.18, glyph(p.k === "num" ? "×" : "·", "r", z), z * 0.18);
                else if (b.k === "var" && p.k === "var" && (b.word || p.word)) out.push(z * 0.2, glyph("×", "r", z), z * 0.2);
                else out.push(x.k === "par" || list[i - 1].k === "par" ? z * 0.03 : b.k === "fn" || b.k === "big" || p.k === "fn" || (b.k === "op" && b.o === "/") || b.k === "diff" ? z * 0.16 : z * 0.09);
              }
              out.push(box);
            });
            return row(...out);
          }
          const right = n.b.k === "neg" ? brackets(draw(n.b, z, deep), z) : draw(n.b, z, deep);
          return row(draw(n.a, z, deep), z * 0.22, glyph(n.o === "-" ? minus : n.o, "r", z), z * 0.22, right);
        }
        default: return none;
      }
    }
    function fname(f, z) {
      if (/^log(2|10)$/.test(f)) { const g = glyph("log", "r", z); const small = glyph(f.slice(3), "r", z * 0.66); return { w: g.w + small.w, a: g.a, d: z * 0.24, items: [...g.items, ...shift(small, g.w, z * 0.2)] }; }
      const [word, up] = (UPRIGHT[f] || f).split("⁻¹");
      return up === undefined ? glyph(word, "r", z) : power(glyph(word, "r", z), glyph(`${minus}1`, "r", z * 0.66), z);
    }
    function called(n, z, deep) {
      const a = bare(n.a[0]);
      return n.a.length === 1 && (a.k === "var" && a.id !== "e") ? row(z * 0.14, draw(a, z, deep)) : brackets(row(...n.a.flatMap((x, i) => [...(i ? [glyph(",", "r", z), z * 0.16] : []), draw(x, z, deep)])), z);
    }
    return draw(tree, size, 0);
  }
  /** Which sign of one formula turns into which sign of the next. Keeps the order where it can, so terms slide instead of jumping around. */
  function pairs(from, to) {
    const [n, m] = [from.length, to.length];
    const table = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i][j] = from[i].key === to[j].key ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    const out = [];
    const used = new Set();
    for (let i = 0, j = 0; i < n && j < m;) { if (from[i].key === to[j].key) { out.push([i, j]); used.add(j); i++; j++; } else if (table[i + 1][j] >= table[i][j + 1]) i++; else j++; }
    const left = new Set(out.map(([i]) => i));
    from.forEach((x, i) => { if (left.has(i) || x.t !== "g") return; const j = to.findIndex((y, k) => !used.has(k) && y.key === x.key); if (j >= 0) { used.add(j); left.add(i); out.push([i, j]); } });
    return { pairs: out, gone: from.map((_, i) => i).filter((i) => !left.has(i)), born: to.map((_, j) => j).filter((j) => !used.has(j)) };
  }

  const capped = (steps, job) => (...a) => within(steps, () => job(...a));
  const api = { parse, read, within, value: capped(3e5, value), names, uses, solve: capped(3e6, solve), follows: capped(6e6, follows), putIn: capped(3e6, putIn), integral, nice, withUnit, digits, show, put, layout, pairs, bare, variable, GREEK };
  if (typeof module === "object") module.exports = api; else root.dajMathShow = api;
})(typeof self === "object" ? self : this);
