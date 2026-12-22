// Sums and units, worked out by DAJ and not by an AI: a safe calculator, reading an answer such as "1.59 kHz", and telling whether
// two answers are the same. Used by practice exams and the tutor, in the page and on the server.
(function (root) {
  "use strict";
  const FUNCS = { sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, arctan: Math.atan, arcsin: Math.asin, arccos: Math.acos, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, abs: Math.abs };
  const CONST = { pi: Math.PI, "π": Math.PI, e: Math.E, deg: Math.PI / 180, "°": Math.PI / 180 };
  const plainSigns = (s) => String(s).normalize("NFKC").replace(/[−–—]/g, "-").replace(/[×·⋅∙]/g, "*").replace(/÷/g, "/").replace(/\*\*/g, "^").replace(/√/g, "sqrt");

  /** The value of a sum such as "1/(2*pi*10e3*10e-9)", or null when it isn't one. Nothing in it is ever run as code. */
  function calculate(text) {
    const src = plainSigns(text).replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/^[^=]*=\s*(?=[^=]*$)/, "").trim();
    if (!src || src.length > 400) return null;
    const tokens = [];
    const re = /\s*(?:(\d+(?:\.\d*)?(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)|([a-zA-Zπ°][a-zA-Z]*\d*)|([-+*/^()]))/y;
    while (re.lastIndex < src.length) {
      const at = re.lastIndex;
      const m = re.exec(src);
      if (!m) return /^\s*$/.test(src.slice(at)) && tokens.length ? run(tokens) : null;
      if (m[1]) tokens.push({ n: Number(m[1]) });
      else if (m[2]) { const w = m[2].toLowerCase(); if (FUNCS[w]) tokens.push({ f: w }); else if (CONST[w] !== undefined) tokens.push({ n: CONST[w], named: true, angle: /deg|°/.test(w) }); else return null; }
      else tokens.push({ op: m[3] });
    }
    return run(tokens);
  }
  function run(tokens) {
    let i = 0;
    let depth = 0;
    let angle = false; // "deg" was used inside a sine or cosine
    const peek = () => tokens[i];
    const fail = () => { throw new Error("not a sum"); };
    const sum = () => { let v = product(); while (peek()?.op === "+" || peek()?.op === "-") v = tokens[i++].op === "+" ? v + product() : v - product(); return v; };
    const product = () => {
      let v = signed();
      for (;;) {
        const t = peek();
        if (t?.op === "*" || t?.op === "/") { i++; v = t.op === "*" ? v * signed() : v / signed(); } else if (t && (t.named || t.f || t.op === "(" || (t.n !== undefined && (tokens[i - 1].named || tokens[i - 1].op === ")")))) v *= power(); // 2 pi, 3(4), but "3 4" is not a sum
        else return v;
      }
    };
    const signed = () => { const t = peek(); if (t?.op === "-") { i++; return -signed(); } if (t?.op === "+") { i++; return signed(); } return power(); };
    const power = () => { const v = one(); if (peek()?.op !== "^") return v; i++; return Math.pow(v, signed()); };
    const one = () => {
      if (++depth > 200) fail();
      const t = tokens[i++];
      let v;
      if (!t) fail();
      if (t.n !== undefined) { if (t.angle) angle = true; v = t.n; } else if (t.op === "(") { v = sum(); if (tokens[i++]?.op !== ")") fail(); } else if (t.f) {
        const before = angle;
        angle = false;
        v = one();
        // sin(30) almost always means 30 degrees, but nobody can tell for sure, so it isn't used.
        if (/^(sin|cos|tan)$/.test(t.f) && !angle && Math.abs(v) > 2 * Math.PI + 1e-9) fail();
        angle = before;
        v = FUNCS[t.f](v);
      } else fail();
      depth--;
      return v;
    };
    try { const v = sum(); return i === tokens.length && Number.isFinite(v) ? v : null; } catch { return null; }
  }

  // Units as powers of [metre, kilogram, second, ampere, kelvin, mole, angle, decibel], with their size.
  const UNITS = {
    m: [1, [1]], g: [1e-3, [0, 1]], s: [1, [0, 0, 1]], A: [1, [0, 0, 0, 1]], K: [1, [0, 0, 0, 0, 1]], mol: [1, [0, 0, 0, 0, 0, 1]], rad: [1, [0, 0, 0, 0, 0, 0, 1]],
    V: [1, [2, 1, -3, -1]], W: [1, [2, 1, -3]], VA: [1, [2, 1, -3]], Hz: [1, [0, 0, -1]], "Ω": [1, [2, 1, -3, -2]], S: [1, [-2, -1, 3, 2]], F: [1, [-2, -1, 4, 2]], H: [1, [2, 1, -2, -2]], Pa: [1, [-1, 1, -2]], N: [1, [1, 1, -2]],
    J: [1, [2, 1, -2]], C: [1, [0, 0, 1, 1]], T: [1, [0, 1, -2, -1]], Wb: [1, [2, 1, -2, -1]], L: [1e-3, [3]], eV: [1.602176634e-19, [2, 1, -2]], bar: [1e5, [-1, 1, -2]],
    deg: [Math.PI / 180, [0, 0, 0, 0, 0, 0, 1]], rev: [2 * Math.PI, [0, 0, 0, 0, 0, 0, 1]], rpm: [2 * Math.PI / 60, [0, 0, -1, 0, 0, 0, 1]], dB: [1, [0, 0, 0, 0, 0, 0, 0, 1]], "%": [0.01, []],
    min: [60, [0, 0, 1]], h: [3600, [0, 0, 1]], hr: [3600, [0, 0, 1]], day: [86400, [0, 0, 1]], atm: [101325, [-1, 1, -2]], psi: [6894.757, [-1, 1, -2]], ksi: [6894757, [-1, 1, -2]],
    in: [0.0254, [1]], ft: [0.3048, [1]], mi: [1609.344, [1]], lb: [4.448222, [1, 1, -2]], lbf: [4.448222, [1, 1, -2]], kip: [4448.222, [1, 1, -2]], slug: [14.5939, [0, 1]], bit: [1, []], bits: [1, []],
  };
  const PREFIX = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, "μ": 1e-6, m: 1e-3, c: 1e-2, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
  const SCALED = new Set(["m", "g", "s", "A", "mol", "rad", "V", "W", "VA", "Hz", "Ω", "S", "F", "H", "Pa", "N", "J", "C", "T", "Wb", "L", "eV", "bar", "K", "bit", "bits"]);
  const NAMES = [[/^(volt)s?$/, "V"], [/^(amp|ampere)s?$/, "A"], [/^watts?$/, "W"], [/^hertz$/, "Hz"], [/^ohms?$/, "Ω"], [/^farads?$/, "F"], [/^henr(y|ys|ies)$/, "H"], [/^pascals?$/, "Pa"], [/^newtons?$/, "N"], [/^joules?$/, "J"], [/^coulombs?$/, "C"], [/^teslas?$/, "T"], [/^webers?$/, "Wb"], [/^siemens$/, "S"], [/^(second|sec)s?$/, "s"], [/^(meter|metre)s?$/, "m"], [/^grams?$/, "g"], [/^(liter|litre)s?$/, "L"], [/^kelvins?$/, "K"], [/^moles?$/, "mol"], [/^(degree|degree)s?$/, "deg"], [/^radians?$/, "rad"], [/^(minute|min)s?$/, "min"], [/^(hour|hr)s?$/, "h"], [/^days?$/, "day"], [/^decibels?$/, "dB"], [/^percent$/, "%"], [/^(feet|foot)$/, "ft"], [/^inch(es)?$/, "in"], [/^pounds?$/, "lb"], [/^(rev|revolution)s?$/, "rev"], [/^kips$/, "kip"], [/^lbs$/, "lb"]];
  const LONG = [["femto", 1e-15], ["pico", 1e-12], ["nano", 1e-9], ["micro", 1e-6], ["milli", 1e-3], ["centi", 1e-2], ["kilo", 1e3], ["mega", 1e6], ["giga", 1e9], ["tera", 1e12]];
  function oneUnit(raw) {
    if (UNITS[raw]) return UNITS[raw];
    const word = raw.toLowerCase();
    const named = (w) => NAMES.find(([re]) => re.test(w))?.[1];
    if (named(word)) return UNITS[named(word)];
    for (const [p, size] of LONG) if (word.startsWith(p)) { const u = named(word.slice(p.length).replace(/^hms?$/, "ohm")) || (/^o?hms?$/.test(word.slice(p.length)) ? "Ω" : ""); if (u) return [UNITS[u][0] * size, UNITS[u][1]]; }
    const rest = named(raw.slice(1).toLowerCase()) && raw.length > 3 ? named(raw.slice(1).toLowerCase()) : raw.slice(1); // "kohm"
    if (PREFIX[raw[0]] && SCALED.has(rest)) return [UNITS[rest][0] * PREFIX[raw[0]], UNITS[rest][1]];
    return null;
  }
  /** "V/μs" as { size, dims }, "" as no unit, or null when DAJ doesn't know it. */
  function unit(text) {
    const t = String(text || "").normalize("NFKC").replace(/µ/g, "μ").replace(/°(?=\s*[CF]\b)/g, "").replace(/°/g, "deg").replace(/[⋅·∙×]/g, "*").replace(/\bper\b/gi, "/").replace(/−/g, "-").replace(/[.;,]+$/, "").trim();
    let size = 1;
    const dims = Array(8).fill(0);
    if (!t) return { size, dims, none: true };
    let sign = 1;
    for (const part of t.replace(/\s*([*/^])\s*/g, "$1").split(/(?=[*/])|\s+/)) {
      const m = /^([*/]?)\(?([^\d^()*/\s-]+)\)?\^?(-?\d)?\)?$/.exec(part);
      if (!m) return null;
      if (m[1] === "/") sign = -1; else if (m[1] === "*" && !/\([^)]*$/.test(t.slice(0, t.indexOf(part)))) sign = 1;
      const u = oneUnit(m[2]);
      if (!u) return null;
      const p = sign * Number(m[3] || 1);
      size *= u[0] ** p;
      u[1].forEach((d, i) => { dims[i] += d * p; });
    }
    return { size, dims };
  }

  /** The number and unit in an answer: "fc ≈ 1.59 kHz" is { value: 1.59, unit: "kHz" }. Null when there's no number. */
  function quantity(text) {
    let t = plainSigns(String(text || "").replace(/⁻/g, "^-").replace(/\*\*|[$`]/g, "")).replace(/(\d),(?=\d{3}(?!\d))/g, "$1").replace(/(^|[=≈]\s*)10\s*\^/g, "$11*10^").trim();
    if (/[=≈]/.test(t)) t = t.split(/[=≈]/).filter((p) => /\d/.test(p)).at(-1) || t; // the last thing they worked out
    const m = /(?<![\p{L}\d.])([-+]?\s?(?:\d+(?:\.\d+)?|\.\d+))(?:\s*[*x]\s*10\s*\^?\s*\(?\s*([-+]?\d+)\)?|[eE]([-+]?\d+)(?![\p{L}\d]))?(?:\s*\/\s*(\d+(?:\.\d+)?)(?![\d.]))?\s*(.*)$/su.exec(t);
    if (!m) return null;
    let value = Number(m[1].replace(/\s/g, "")) * 10 ** Number(m[2] || m[3] || 0) / Number(m[4] || 1);
    let rest = m[5].split(/[,;:\n]| \(| (?:and|or|because|so|which|at|when|with|for|is|to)\b/)[0].trim();
    while (rest && unit(rest) === null) rest = rest.replace(/\s*\S+$/, ""); // words after the unit
    if (!rest && /^[kM](?![\p{L}])/u.test(m[5])) value *= PREFIX[m[5][0]]; // "10k"
    return Number.isFinite(value) ? { value, unit: rest.replace(/[.;,]+$/, "") } : null;
  }
  const near = (a, b, tol) => Math.abs(a - b) <= Math.max(Math.abs(b) * tol, 1e-12);

  /**
   * Is a typed answer the same as the right one? { ok, why }: why is "" or "unit" (right number, unit missing), "wrong unit",
   * "sign", "size" (off by a power of ten) or "number". Within 2%, so rounding along the way is fine.
   */
  function same(given, right, tol = 0.02) {
    const g = typeof given === "object" && given ? given : quantity(given);
    if (!g) return { ok: false, why: "none" };
    const want = unit(right.unit);
    const have = unit(g.unit);
    const no = (a, b) => (near(-a, b, tol) && b ? "sign" : b && a / b > 0 && Math.abs(Math.log10(a / b) - Math.round(Math.log10(a / b))) < 0.009 && Math.round(Math.log10(a / b)) ? "size" : "number");
    if (!want || !have || have.none || want.none) {
      const ok = near(g.value, right.value, tol) || (!!want && !!have && want.none && near(g.value * have.size, right.value, tol));
      return ok ? { ok, why: have?.none && want && !want.none ? "unit" : "" } : { ok: false, why: no(g.value, right.value) };
    }
    const [a, b] = [g.value * have.size, right.value * want.size];
    if (have.dims.some((d, i) => d !== want.dims[i])) return { ok: false, why: "wrong unit" };
    return near(a, b, tol) ? { ok: true, why: "" } : { ok: false, why: no(a, b) };
  }
  const SCALED_WORD = /\b(?:kilo(?!gram)|mega|giga|milli|micro|nano|pico)[a-z]+|(?<![\p{L}])[kMGmμµunp](?:Ω|ohms?|V|A|W|Hz|F|H|s|N|Pa|J)(?![\p{L}])/u;
  /**
   * Does a sum use "0.5 volts per microsecond" as plain 0.5, for an answer in a plain unit such as Hz? Then it's off by powers of ten.
   * shortcut: also turns away sums whose prefixes cancel (kΩ × mA = V); weigh the prefixes against each other if too many are lost.
   */
  function misscaled(question, sum, answerUnit) {
    const u = unit(answerUnit);
    if (!u || u.none || u.size !== 1) return false;
    const used = new Set((String(sum).match(/(?<![\d.e+-])\d+(?:\.\d+)?(?![\d.]|e[+-]?\d)/gi) || []).map(Number));
    return [...String(question).matchAll(/(\d+(?:\.\d+)?)([^\d]*)/g)].some((m) => used.has(Number(m[1])) && SCALED_WORD.test(m[2].slice(0, 30)));
  }
  /** A number short enough to read: 1591.549 becomes 1592, and 0.00015915 becomes 1.592e-4. */
  function tidyNumber(v, digits = 4) {
    if (!Number.isFinite(v)) return "";
    if (v === 0) return "0";
    const r = Number(v.toPrecision(digits));
    const a = Math.abs(r);
    return a >= 1e6 || a < 1e-3 ? r.toExponential().replace("e+", "e") : String(r);
  }
  const WHY = { unit: "Right number. Add the unit too.", "wrong unit": "Check the unit.", sign: "Check the sign.", size: "Off by a power of ten. Check the prefixes, such as k, m and μ.", number: "That isn't the right number.", none: "DAJ couldn't find a number in that." };

  const api = { calculate, unit, quantity, same, misscaled, tidyNumber, WHY };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.dajGrade = api;
})(typeof window === "object" ? window : globalThis);
