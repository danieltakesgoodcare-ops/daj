// Turns a written answer into words the voice can say. The voice engine silently skips anything that isn't in its word list,
// so numbers and symbols are spelled out here, and words it has never seen get a worked-out pronunciation.
"use strict";
const RULES = require("./pronounce.json"); // made by tools/make-pronounce.py

// ---------- numbers ----------
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const digits = (s) => [...s].map((d) => ONES[d]).join(" ");

function whole(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${whole(n % 100)}` : ""}`;
  for (const [size, name] of [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"], [1e3, "thousand"]]) {
    if (n >= size) return `${whole(Math.floor(n / size))} ${name}${n % size ? ` ${whole(n % size)}` : ""}`;
  }
}
function number(text) {
  const [a, b] = text.replace(/,/g, "").split(".");
  const first = a.length > 15 || /^0\d/.test(a) ? digits(a) : whole(Number(a || 0));
  return b ? `${first} point ${digits(b)}` : first;
}
function year(n) {
  if (n % 1000 < 10) return whole(n);
  const rest = n % 100;
  return `${whole(Math.floor(n / 100))} ${rest === 0 ? "hundred" : rest < 10 ? `oh ${ONES[rest]}` : whole(rest)}`;
}
const ORDINAL = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const ordinal = (n) => whole(n).replace(/\w+$/, (w) => ORDINAL[w] || (w.endsWith("y") ? `${w.slice(0, -1)}ieth` : `${w}th`));
const plural = (words) => words.replace(/\w+$/, (w) => (w.endsWith("y") ? `${w.slice(0, -1)}ies` : w.endsWith("x") ? `${w}es` : `${w}s`));

// ---------- symbols ----------
const UNITS = {
  km: "kilometer", cm: "centimeter", mm: "millimeter", nm: "nanometer", m: "meter", kg: "kilogram", mg: "milligram", g: "gram", ms: "millisecond", s: "second",
  mL: "milliliter", ml: "milliliter", L: "liter", N: "newton", kN: "kilonewton", Pa: "pascal", kPa: "kilopascal", MPa: "megapascal", J: "joule", kJ: "kilojoule",
  W: "watt", kW: "kilowatt", V: "volt", Hz: "hertz", kHz: "kilohertz", mol: "mole", GB: "gigabyte", MB: "megabyte", KB: "kilobyte", ft: "foot", lb: "pound", lbs: "pound", min: "minute", hr: "hour", h: "hour",
  // Electricity. Ω and μ are written as "ohm" and "u" by then.
  ohm: "ohm", mohm: "milliohm", kohm: "kilohm", Mohm: "megohm", A: "amp", mA: "milliamp", uA: "microamp", nA: "nanoamp", mV: "millivolt", uV: "microvolt", kV: "kilovolt", mW: "milliwatt", uW: "microwatt", MW: "megawatt", GW: "gigawatt",
  mF: "millifarad", uF: "microfarad", nF: "nanofarad", pF: "picofarad", mH: "millihenry", uH: "microhenry", MHz: "megahertz", GHz: "gigahertz", THz: "terahertz", us: "microsecond", ns: "nanosecond", ps: "picosecond", dB: "decibel", eV: "electronvolt",
  Wh: "watt hour", kWh: "kilowatt hour", uC: "microcoulomb", nC: "nanocoulomb", mT: "millitesla", um: "micrometer", ug: "microgram", ng: "nanogram", uL: "microliter", GPa: "gigapascal", Nm: "newton meter", rad: "radian", atm: "atmosphere", TB: "terabyte",
};
const MANY = { foot: "feet", hertz: "hertz", kilohertz: "kilohertz", megahertz: "megahertz", gigahertz: "gigahertz", terahertz: "terahertz" };
const SIGNS = {
  "×": "times", "·": "times", "÷": "divided by", "≈": "is about", "≤": "is at most", "≥": "is at least", "≠": "is not equal to", "±": "plus or minus", "→": "to", "⇒": "so", "⇌": "to and from",
  "√": "the square root of", "∞": "infinity", "∑": "the sum of", "∫": "the integral of", "∂": "partial", "∆": "delta", "µ": "micro", "°": "degrees", "&": "and", "%": "percent", "=": "equals", "+": "plus", "<": "is less than", ">": "is greater than", "@": "at", "#": "number", "^": "to the", "*": "times",
};
const MONTHS = "January February March April May June July August September October November December".split(" ");
const GREEK = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma sigma tau upsilon phi chi psi omega".split(" ");
const SPELLED = ["US", "AM", "PM", "ID", "AI", "DNA", "RNA"]; // even though some look like words
const SHORT = [[/\be\.g\.,?/gi, "for example,"], [/\bi\.e\.,?/gi, "that is,"], [/\betc\./gi, "et cetera."], [/\bvs\.?(?=\s)/gi, "versus"], [/\bDr\.(?=\s)/g, "Doctor"], [/\bMr\.(?=\s)/g, "Mister"], [/\bMrs\.(?=\s)/g, "Missus"], [/\bMs\.(?=\s)/g, "Miz"], [/\bProf\.(?=\s)/g, "Professor"], [/\bFig\.(?=\s)/g, "Figure"], [/\bapprox\./gi, "approximately"], [/\bOK\b/g, "okay"]];

function math(s) {
  s = s.replace(/(\d)(?:\s|~|\\[,;:!\s])*\\(?:text|mathrm)\s*\{\s*A\s*\}/g, "$1 amps"); // a plain A in a formula is a letter
  for (let i = 0; i < 4; i++) s = s.replace(/\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, " $1 over $2 ").replace(/\\sqrt\s*\{([^{}]*)\}/g, " the square root of $1 ").replace(/\\(?:text|mathrm|mathbf|vec|hat|bar|ce)\s*\{([^{}]*)\}/g, " $1 ");
  return s.replace(/\\(?:left|right|quad|qquad|displaystyle|[,;!:\s])/g, " ")
    .replace(/\\(?:times|cdot)\b/g, " × ").replace(/\\(?:approx|sim)\b/g, " ≈ ").replace(/\\leq?\b/g, " ≤ ").replace(/\\geq?\b/g, " ≥ ").replace(/\\neq?\b/g, " ≠ ").replace(/\\pm\b/g, " ± ").replace(/\\(?:long)?rightarrow\b|\\to\b/g, " → ").replace(/\\infty\b/g, " ∞ ").replace(/\\degree\b|\^\{?\\circ\}?/g, " ° ")
    .replace(/\^\{([^{}]*)\}/g, "^$1 ").replace(/_\{([^{}]*)\}/g, " $1 ").replace(/_/g, " ").replace(/\\([a-zA-Z]+)/g, " $1 ").replace(/[\\{}$]/g, " ").replace(/(^|[\s=(+*/-])[aA](?=$|[\s=)^+*/-])/g, "$1AAA");
}

/** Markdown in, plain spoken English out: only letters, apostrophes, spaces and . , ; : ? !
 *  A letter said by its name becomes zq and the letter, so "a" the word and "A" the letter stay apart. */
function speakable(markdown, known = () => false) {
  let s = String(markdown).replace(/\r/g, "")
    .replace(/```[\s\S]*?(?:```|$)/g, "\n\nThere's some code on the screen.\n\n")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\bhttps?:\/\/\S+/g, "a web link")
    .replace(/\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]|\\\(([\s\S]*?)\\\)/g, (_, a, b, c) => ` ${math(a ?? b ?? c)} `)
    .replace(/\$([^$\n]*)\$/g, (all, a) => (/[\\^_={}]/.test(a) || /^[A-Za-z]$/.test(a) ? ` ${math(a)} ` : all));
  if (/\\[a-zA-Z]+/.test(s)) s = math(s);
  s = s.replace(/^[ \t]*\|?[ \t:|-]*-{3,}[ \t:|-]*$/gm, "").replace(/^[ \t]*>+[ \t]?/gm, "").replace(/^#{1,6}\s+/gm, "").replace(/^[ \t]*[-*•+][ \t]+/gm, "").replace(/^[ \t]*(\d+)[.)][ \t]+/gm, "$1: ")
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row) => row.split("|").map((c) => c.trim()).filter(Boolean).join(", "))
    .replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/gm, "$1$2").replace(/`/g, "")
    .replace(/([^\s.,;:!?])[ \t]*(?=\n|$)/g, "$1."); // a line without an ending still gets a pause
  s = s.replace(/[‘’ʼ]/g, "'").replace(/[“”"]/g, "").replace(/…/g, ". ").replace(/\s*—\s*/g, ", ").replace(/[‑‐]/g, "-").replace(/−/g, "-").replace(/µ/g, "μ");
  for (const [from, to] of SHORT) s = s.replace(from, to);
  s = s.replace(/[⁰¹²³⁴-⁹⁻]+/g, (x) => `^${[...x].map((c) => (c === "⁻" ? "-" : "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c))).join("")} `).replace(/[₀-₉]/g, (c) => c.charCodeAt(0) - 0x2080)
    .replace(/(\d)\s?([kMmμ]?)[Ω\u2126](?![A-Za-z'])/g, (_, d, k) => `${d} ${k === "μ" ? "micro" : k}ohm`).replace(/(\d)\s?μ(?=[AVWFHCLsmg](?![A-Za-z']))/g, "$1 u").replace(/(\d)\s?N\s?·\s?m(?![A-Za-z'])/g, "$1 Nm")
    .replace(/[α-ωΑ-Ω]/g, (c) => ` ${GREEK[c.toLowerCase().charCodeAt(0) - 0x3b1] || ""} `)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  const n = "(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)";
  const re = (t, f = "g") => new RegExp(t.replace(/N/g, () => n).replace(/~/g, "N"), f);
  const unit = Object.keys(UNITS).sort((a, b) => b.length - a.length).map((u) => u.replace("N", "~")).join("|");
  const say = (u, one) => (one ? UNITS[u] : MANY[UNITS[u]] || plural(UNITS[u]));
  s = s.replace(/\$(\d[\d,]*)(?:\.(\d\d))?(?!\d)(?:\s*(million|billion|trillion))?/g, (_, a, b, big) => (big ? `${number(b ? `${a}.${b}` : a)} ${big} dollars` : `${number(a)} ${a === "1" ? "dollar" : "dollars"}${b && b !== "00" ? ` and ${whole(Number(b))} cents` : ""}`))
    .replace(/(\d)\s*([ap])(?:m\b|\.m\.)/gi, (_, d, x) => `${d} ${x.toUpperCase()}M`)
    .replace(/\b(\d{4})-(0[1-9]|1[0-2])-([0-3]\d)\b/g, (_, y, m, d) => `${MONTHS[m - 1]} ${ordinal(Number(d))}, ${year(Number(y))}`)
    .replace(/\b(1[1-9]|20)(\d0)s\b/g, (_, a, b) => plural(year(Number(a + b))))
    .replace(/(^|[\s(=])-(?=\d)/gm, "$1minus ")
    .replace(/\b(?:[A-Z][a-z]?){1,5}\d[A-Za-z\d]*/g, (x) => (known(x.replace(/\d.*/, "").toLowerCase()) && /^[A-Z][a-z]+\d+$/.test(x) ? x : x.replace(/[A-Za-z]/g, (c) => ` ${c === "A" ? "AAA" : c} `))) // H2O, CO2, B12
    .replace(/\b(\d{1,2}):([0-5]\d)\b/g, (_, h, m) => `${whole(Number(h))} ${m === "00" ? (Number(h) > 12 ? "hundred" : "o'clock") : m[0] === "0" ? `oh ${ONES[m[1]]}` : whole(Number(m))}`)
    .replace(/o'clock(?=\s*[AP]M\b)/g, "")
    .replace(/\^\s*\(?(-?)(\d+|[a-zA-Z]\b)\)?/g, (_, minus, p) => (!minus && p === "2" ? " squared " : !minus && p === "3" ? " cubed " : ` to the ${minus ? "minus " : ""}${/\d/.test(p) ? number(p) : p.toUpperCase()} `))
    .replace(re(`N\\s*[–-]\\s*(?=\\d)`), "$1 to ") // 5-10
    .replace(re(`N\\s*°\\s*([CF])\\b`), (_, a, t) => `${number(a)} degrees ${t === "C" ? "celsius" : "fahrenheit"}`).replace(re(`(^|[^A-Za-z\\d])N°`), (_, b, a) => `${b}${number(a)} degrees`)
    .replace(re(`(^|[^A-Za-z\\d.])N\\s?(${unit})\\/(${unit})(?![A-Za-z'])`), (_, b, a, u, v) => `${b}${number(a)} ${say(u, a === "1")} per ${say(v, true)}`)
    .replace(re(`(^|[^A-Za-z\\d.])N\\s?(${unit})(?![A-Za-z'])`), (_, b, a, u) => `${b}${number(a)} ${say(u, a === "1")}`)
    .replace(/\b(\d{1,3})\/(\d{1,3})\b/g, (_, a, b) => `${number(a)} over ${number(b)}`)
    .replace(/([\d)])\s+-\s+(?=[\d(])/g, "$1 minus ").replace(/\s+[–-]+\s+/g, ", ")
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, (_, a) => ordinal(Number(a)))
    .replace(/\b(1[1-9]\d\d|20\d\d)(?![\d,.]*\d|\s*%)\b/g, (_, a) => year(Number(a)))
    .replace(re(`N`), (_, a) => ` ${number(a)} `)
    .replace(/[×·÷≈≤≥≠±→⇒⇌√∞∑∫∂∆°&%=+<>@#^*]/g, (c) => ` ${SIGNS[c]} `)
    .replace(/\band\/or\b/gi, "and or").replace(/\s*[()[\]]\s*/g, ", ").replace(/[–/|~_-]/g, " ");

  s = s.replace(/[A-Za-z][A-Za-z']*/g, (w, at) => {
    const letters = (x) => [...x].map((c) => `zq${c.toLowerCase()}`).join(" ");
    if (w === "I" || /^I'/.test(w)) return w;
    if (w.length === 1) return w === "a" || (w === "A" && /(^|[.!?:]\s*|\n\s*)$/.test(s.slice(0, at))) ? "a" : letters(w);
    if (w === "AAA") return letters("a");
    if (w.length < 5 && !/[aeiouy']/i.test(w) && !known(w.toLowerCase())) return letters(w);
    const caps = /^([A-Z]{2,5})('?s)?$/.exec(w);
    if (caps && (SPELLED.includes(caps[1]) || (caps[1] !== "DAJ" && !known(caps[1].toLowerCase())))) return letters(caps[1]) + (caps[2] ? "z" : "");
    return w;
  });
  return s.replace(/[^A-Za-z' .,;:?!\n]/g, " ").replace(/(^|[^A-Za-z])'+|'+(?![A-Za-z])/g, "$1").replace(/\s+/g, " ").replace(/\s+([.,;:?!])/g, "$1")
    .replace(/[.,;:?!]{2,}/g, (x) => x.match(/[?!.]/)?.[0] || x[0]).replace(/([.,;:?!])(?=[A-Za-z])/g, "$1 ").replace(/^[\s.,;:?!]+/, "").trim();
}

/** Short pieces, so the first words start quickly and Stop is quick too. */
function split(text, size = 220) {
  const parts = [];
  for (let sentence of text.match(/[^.?!]+[.?!]*\s*/g) || []) {
    sentence = sentence.trim();
    while (sentence.length > 300) {
      const cut = Math.max(sentence.lastIndexOf(", ", 260) + 1, 0) || sentence.lastIndexOf(" ", 260);
      const at = cut > 0 ? cut : 260;
      parts.push(sentence.slice(0, at).trim());
      sentence = sentence.slice(at).trim();
    }
    const last = parts.length - 1;
    if (!/[a-z]/i.test(sentence)) continue;
    if (last > 0 && parts[last].length + sentence.length < size) parts[last] += ` ${sentence}`;
    else parts.push(sentence);
  }
  return parts;
}

// ---------- pronunciation ----------
const EXTRA = {
  daj: "dˈaʤ", a: "ɐ", to: "tə", miz: "mˈɪz",
  // units its list doesn't have
  kilohm: "kˈɪlQm", milliohm: "mˈɪlɪQm", nanofarad: "nˈanQfˌaɹad", picofarad: "pˈiːkQfˌaɹad", millifarad: "mˈɪlɪfˌaɹad", millihenry: "mˈɪlɪhˌɛnɹi", microhenry: "mˈIkɹQhˌɛnɹi", microamp: "mˈIkɹQˌamp", nanoamp: "nˈanQˌamp", microwatt: "mˈIkɹQwˌɒt",
  microcoulomb: "mˈIkɹQkˌuːlɒm", nanocoulomb: "nˈanQkˌuːlɒm", millitesla: "mˈɪlɪtˌɛslə", microliter: "mˈIkɹQlˌiːtə", kilonewton: "kˈɪlQnjˌuːtᵊn", kilopascal: "kˈɪlQpˌaskᵊl", megapascal: "mˈɛɡəpˌaskᵊl", gigapascal: "ɡˈɪɡəpˌaskᵊl",
};
let rules = null;
const VIEWS = [[4, 4], [3, 4], [3, 3], [2, 3], [2, 2], [1, 2], [1, 1], [0, 1], [0, 0]]; // same as tools/make-pronounce.py, longest first
function guess(word) {
  rules ||= new Map(Object.entries(RULES).flatMap(([sound, keys]) => keys.split(" ").map((k) => [k, sound])));
  const w = `____${word}____`;
  let out = "";
  for (let i = 4; i < 4 + word.length; i++) {
    for (const [l, r] of VIEWS) {
      const sound = rules.get(w.slice(i - l, i) + w[i].toUpperCase() + w.slice(i + 1, i + 1 + r));
      if (sound !== undefined) { out += sound; break; }
    }
  }
  if (!out) return "";
  // Exactly one main stress, or it sounds like two words.
  let main = false;
  out = out.replace(/ˈ/g, () => (main ? "ˌ" : ((main = true), "ˈ")));
  return main ? out : out.includes("ˌ") ? out.replace("ˌ", "ˈ") : out.replace(/[aɑɒɔəɛɜiɪuʊʌᵊAIOQWY]/, "ˈ$&");
}

/** `lookup(word)` gives a word's sounds from the voice's own list, or "". */
function createPronouncer(lookup) {
  const ending = (base, kind) => {
    const last = base.replace(/ː$/, "").slice(-1);
    if (kind === "s") return base + (/[szʃʒʧʤ]/.test(last) ? "ɪz" : /[ptkfθ]/.test(last) ? "s" : "z");
    return base + (/[td]/.test(last) ? "ɪd" : /[pkfθsʃʧ]/.test(last) ? "t" : "d");
  };
  const listed = (w) => EXTRA[w] || lookup(w);
  return function pronounce(raw) {
    const w = raw.toLowerCase();
    const letter = /^zq([a-z])(z?)$/.exec(w);
    if (letter) return letter[2] ? ending(lookup(letter[1]), "s") : letter[1] === "a" ? "ˈA" : lookup(letter[1]);
    if (listed(w)) return listed(w);
    const base = w.replace(/'s$|s'$/, (x) => (x === "s'" ? "s" : ""));
    if (base !== w) return w.endsWith("s'") ? pronounce(base) : ending(pronounce(base), "s");
    const tries = [[/ies$/, "y", "s"], [/es$/, "", "s"], [/s$/, "", "s"], [/ied$/, "y", "d"], [/ed$/, "e", "d"], [/ed$/, "", "d"]];
    // "answers" is "answer" with an s, but "glass" isn't "glas".
    for (const [end, put, kind] of tries) if (end.test(w) && !/ss$/.test(w) && w.length > 4 && listed(w.replace(end, put))) return ending(listed(w.replace(end, put)), kind);
    for (const [end, sound] of [[/ly$/, "li"], [/ing$/, "ɪŋ"], [/ness$/, "nəs"]]) if (end.test(w) && listed(w.replace(end, ""))) return listed(w.replace(end, "")) + sound;
    return guess(w.replace(/'/g, ""));
  };
}

module.exports = { speakable, split, createPronouncer, guess, number, year, ordinal };
