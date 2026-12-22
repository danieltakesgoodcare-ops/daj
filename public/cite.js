// Small numbers in an answer that open the exact part of your file that says the same thing.
// The AI doesn't write these, so it can't make one up: DAJ compares each sentence with the text it gave the AI, by its words,
// figures and units, and only adds a number when a passage really holds them. Plain functions, used by the page (app.js) and the tests.
(function (root) {
  "use strict";
  const OPEN = "", SHUT = ""; // private characters that hold a number's place until the answer is HTML
  const STOP = new Set(("a an and are as at be been being but by can could did do does each for from get given had has have he her here him his how i if in into is it its itself just "
    + "let me more most my no not of on or our out over per she should so some such than that the their them then there these they this those through to too under up us use used uses using very was we were what when where which while who why will with would you your "
    + "also called means mean known refers example important note key between about both any all other").split(" "));
  // A sentence that says the opposite of a passage shares nearly all its words, so these are checked by themselves.
  const OPPOSITES = [["increase", "decrease"], ["tension", "compression"], ["tensile", "compressive"], ["higher", "lower"], ["high", "low"], ["maximum", "minimum"], ["series", "parallel"], ["open", "closed"], ["positive", "negative"], ["greater", "less"], ["above", "below"], ["clockwise", "counterclockwise"], ["input", "output"], ["inverting", "noninverting"], ["rising", "falling"], ["stable", "unstable"], ["linear", "nonlinear"], ["elastic", "plastic"], ["before", "after"], ["zero", "nonzero"]];
  const NOT = /\b(?:not|never|no|none|without|cannot|neither|nor)\b|n['’]t\b/i;
  const UNIT = /^(?:[pnumkMGTµμ]?(?:Pa|N|V|A|W|Hz|Ω|F|H|J|m|g|s|L|C|K|T|Wb|VA|rad|bar|mol)|c?m|[mk]ph|psi|ksi|lb|lbs|lbf|ft|in|kip|kips|hr|h|min|deg|dB|rpm|ohms?|volts?|amps?|watts?|newtons?|hertz|bits?|bytes?|kB|MB)$/;
  const COUNT = { one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10" };
  const MAX_WINDOW = 420; // characters in one passage
  const MAX_PIECES = 9;
  const ENOUGH = 0.58; // how much of a sentence's meaning-bearing words the passage must hold

  /** One form for "deforms", "deformed", "deformation". Only used to compare, never shown. */
  function stem(word) {
    if (word.length < 5) return word.replace(/([^su])s$/, "$1");
    const w = word.replace(/(?:ies|ied)$/, "y").replace(/(?:ational|ations?|ating|ated|ates?)$/, "").replace(/(?:ments?|ness|ingly|edly|ings?|ed|ly)$/, "").replace(/([^s])s$/, "$1").replace(/(?:es|e)$/, "");
    return w.length < 3 ? word : w.replace(/([^lsz])\1$/, "$1");
  }
  const figure = (n) => String(parseFloat(n));
  const FIGURE = /(?<=^|[\s([=≈^,:<>≤≥×*/])-\d+(?:\.\d+)?|\d+(?:\.\d+)?|\p{L}+\d*/gu; // -5 is a figure of its own, but 5-10 is two
  /** The words, symbols and figures of a text, the unit after each figure, and the opposites it holds. */
  function read(text) {
    const plain = String(text).replace(/⁻(?=[⁰¹²³⁴-⁹])/g, "^-").normalize("NFKC").replace(/[−–](?=\d)/g, "-").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/_/g, "").replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, "$1");
    const terms = new Set(), figures = new Set(), units = new Map(), words = new Set();
    const tokens = [...plain.matchAll(FIGURE)];
    tokens.forEach((m, i) => {
      const raw = m[0];
      if (/^-?\d/.test(raw)) {
        const n = figure(raw);
        figures.add(n);
        terms.add(`#${n}`);
        const next = tokens[i + 1];
        if (next && UNIT.test(next[0]) && /^\s?$/.test(plain.slice(m.index + raw.length, next.index))) units.set(n, (units.get(n) || new Set()).add(next[0].replace("µ", "μ")));
        return;
      }
      const low = raw.toLowerCase();
      words.add(low.replace(/^non(?=inverting|linear|zero)/, "non"));
      if (COUNT[low]) { figures.add(COUNT[low]); terms.add(`#${COUNT[low]}`); return; }
      if (!STOP.has(low)) terms.add(stem(low));
    });
    return { terms, figures, units, words, not: NOT.test(plain) };
  }
  const says = (words, w) => words.has(w) || words.has(`${w}s`) || words.has(`${w}d`) || words.has(w.replace(/e$/, "ing"));

  /** A file's text as pieces, one line or sentence each, with where each starts and ends. */
  function piecesOf(text) {
    const out = [];
    let para = 0;
    let before = 0;
    for (const m of text.matchAll(/[^\n]+/g)) {
      let at = m.index;
      if (/\n\s*\n/.test(text.slice(before, at))) para++;
      before = at + m[0].length;
      for (const part of m[0].split(/(?<=[.!?])\s+(?=\S)/)) {
        const start = text.indexOf(part, at);
        at = start + part.length;
        if (!part.trim()) continue;
        if (/^\s*\[(?:…|\.\.\.)\]\s*$/.test(part)) { out.push({ gap: true }); continue; }
        for (let i = 0; i < part.length; i += MAX_WINDOW) out.push({ start: start + i, end: Math.min(at, start + i + MAX_WINDOW), para, ...read(part.slice(i, i + MAX_WINDOW)) });
      }
    }
    return out;
  }
  const cut = new WeakMap(); // a file's pieces, kept because every answer in a chat may be compared with it
  function piecesFor(f) {
    const key = f.key || f;
    const kept = cut.get(key);
    if (kept?.text === f.text) return kept.pieces;
    const pieces = piecesOf(f.text);
    cut.set(key, { text: f.text, pieces });
    return pieces;
  }
  /** Get files ready to compare: [{ text }] as [{ text, pieces }] and how often each word is used. */
  function prepare(files) {
    const sources = files.map((f) => ({ text: f.text, pieces: piecesFor(f) }));
    const uses = new Map();
    let total = 0;
    for (const s of sources) for (const p of s.pieces) if (!p.gap) { total++; for (const t of p.terms) uses.set(t, (uses.get(t) || 0) + 1); }
    return { sources, uses, total };
  }

  /** The passage that says what this sentence says: { file, start, end, quote }, or null. */
  function match(sentence, { sources, uses, total }) {
    if (/^\W*(?:sources?|files?|references?|from)\s*:/i.test(sentence)) return null;
    const claim = read(sentence);
    const terms = [...claim.terms];
    if (terms.length < 3) return null;
    // Rare words say more about a sentence than words that are all over the files.
    const weight = new Map(terms.map((t) => [t, 1 + (uses.has(t) ? Math.max(0, 1 - Math.log(1 + uses.get(t)) / Math.log(2 + total)) : 0)]));
    const all = [...weight.values()].reduce((a, b) => a + b, 0);
    let best = null;
    sources.forEach((source, file) => {
      const { pieces } = source;
      for (let i = 0; i < pieces.length; i++) {
        if (pieces[i].gap || !terms.some((t) => pieces[i].terms.has(t))) continue;
        const held = new Set();
        for (let j = i; j < pieces.length && j < i + MAX_PIECES && !pieces[j].gap && (j === i || pieces[j].end - pieces[i].start <= MAX_WINDOW); j++) {
          const before = held.size;
          for (const t of terms) if (pieces[j].terms.has(t)) held.add(t);
          if (held.size === before) continue; // a longer passage has to add something
          const share = [...held].reduce((n, t) => n + weight.get(t), 0) / all;
          const score = share - 0.03 * (j - i) - 0.12 * (pieces[j].para - pieces[i].para); // short passages, from one paragraph
          if (held.size < 3 || score < ENOUGH || (best && score <= best.score)) continue;
          if (agrees(claim, pieces.slice(i, j + 1), held)) best = { file, start: pieces[i].start, end: pieces[j].end, score };
        }
      }
    });
    return best && { file: best.file, start: best.start, end: best.end, quote: sources[best.file].text.slice(best.start, best.end).trim() };
  }
  /** Same figures, same units, and not the opposite. */
  function agrees(claim, pieces, held) {
    const any = (test) => pieces.some(test);
    for (const n of claim.figures) if (!any((p) => p.figures.has(n))) return false;
    for (const [n, mine] of claim.units) {
      const theirs = pieces.flatMap((p) => [...(p.units.get(n) || [])]);
      if (theirs.length && ![...mine].some((u) => theirs.includes(u))) return false;
    }
    for (const pair of OPPOSITES) for (const [x, y] of [pair, [...pair].reverse()]) {
      if (says(claim.words, x) && !says(claim.words, y) && any((p) => says(p.words, y)) && !any((p) => says(p.words, x))) return false;
    }
    // A "not" counts when it's in a line that holds a good part of the sentence, rather than in its neighbour.
    const strong = pieces.filter((p) => [...held].filter((t) => p.terms.has(t)).length >= 0.4 * held.size);
    return claim.not ? any((p) => p.not) : !strong.some((p) => p.not);
  }

  // Words about asking, not about the subject.
  const ASKING = new Set("explain tell show help please turn work works working find finds make give question answer answers understand simple simply quick quickly difference compare describe define definition example examples step steps solve calculate list write summarize summary class notes note file files lecture professor teacher exam test quiz homework assignment week chapter page topic about like really mean means happen happens need want know think look going thing things something anything maybe good best better first last next right wrong actually still again much many short long only years year today tomorrow".split(" "));
  /** The question's own subject words that are nowhere in the files' text, so an AI can be told instead of guessing that they are covered. */
  function missing(question, texts) {
    const have = new Set(texts.flatMap((t) => [...read(t).terms]));
    const out = new Map();
    for (const [word] of String(question).slice(0, 2000).matchAll(/\p{L}[\p{L}\d]{3,}/gu)) {
      const low = word.toLowerCase();
      if (!STOP.has(low) && !ASKING.has(low) && !have.has(stem(low)) && ![...have].some((h) => h.length > 4 && (low.startsWith(h) || h.startsWith(stem(low))))) out.set(stem(low), word);
    }
    return [...out.values()].slice(0, 8);
  }

  /** Where each sentence of a line ends. */
  function sentences(text) {
    const out = [];
    let start = 0;
    for (const m of text.matchAll(/\n+|(?<=[.!?][)"”’]?)(?<!\b(?:e\.g|i\.e|etc|vs|fig|eq|no|approx|dr|mr|ms)\.)\s+(?=[\p{Lu}\d"“(])/giu)) {
      if (m.index > start) out.push([start, m.index]);
      start = m.index + m[0].length;
    }
    if (start < text.length) out.push([start, text.length]);
    return out;
  }
  /** Put a number's place-holder into a line's runs, `at` characters in. */
  function insert(runs, marks) {
    let at = 0;
    const out = [];
    for (const r of runs) {
      const end = at + r.text.length;
      const here = marks.filter((m) => m.at > at && m.at <= end);
      if (!here.length || r.code || r.href || r.math) out.push(r, ...here.map((m) => ({ text: `${OPEN}${m.n}${SHUT}` })));
      else {
        let from = 0;
        for (const m of here) { out.push({ ...r, text: r.text.slice(from, m.at - at) }, { text: `${OPEN}${m.n}${SHUT}` }); from = m.at - at; }
        if (from < r.text.length) out.push({ ...r, text: r.text.slice(from) });
      }
      at = end;
    }
    return out;
  }

  /**
   * Compare an answer with the files the AI was given. `blocks` come from markdown.js (parse), `files` are [{ text, key }] (key: any object that stays the same for that file).
   * Returns { blocks, cites: [{ file, start, end, quote }], checked, matched }: number n in the blocks is cites[n - 1].
   */
  function cite(blocks, files) {
    const ready = prepare(files);
    const cites = [];
    let checked = 0, matched = 0;
    const numberOf = (hit) => {
      const same = (c) => Math.min(c.end, hit.end) - Math.max(c.start, hit.start) >= 0.7 * Math.max(c.end - c.start, hit.end - hit.start);
      const known = cites.findIndex((c) => c.file === hit.file && same(c));
      return known >= 0 ? known + 1 : cites.push(hit);
    };
    const line = (runs) => {
      const clean = runs.map((r) => ({ ...r, text: r.text.replace(/[]/g, "") }));
      const text = clean.map((r) => r.text).join("");
      const marks = [];
      let last = null;
      for (const [start, end] of sentences(text)) {
        const sentence = text.slice(start, end);
        if (/:\s*$/.test(sentence) || read(sentence).terms.size < 3) { last = null; continue; } // "…as follows:" says nothing yet
        checked++;
        const hit = match(sentence, ready);
        if (!hit) { last = null; continue; }
        matched++;
        const n = numberOf(hit);
        if (last?.n === n) last.at = end; // two sentences in a row from the same place need one number
        else marks.push(last = { at: end, n });
      }
      return insert(clean, marks);
    };
    const out = blocks.map((b) => {
      if (b.type === "para" || b.type === "quote") return { ...b, runs: line(b.runs) };
      if (b.type === "list") return { ...b, items: b.items.map((i) => ({ ...i, runs: line(i.runs) })) };
      if (b.type === "table") return { ...b, rows: b.rows.map((row, i) => {
        if (!i) return row;
        checked++;
        const hit = match(row.map((c) => c.map((r) => r.text).join("")).join(" "), ready);
        if (!hit) return row;
        matched++;
        return row.map((c, k) => (k === row.length - 1 ? [...c, { text: `${OPEN}${numberOf(hit)}${SHUT}` }] : c));
      }) };
      return b;
    });
    return { blocks: out, cites, checked, matched };
  }
  /** Turn the place-holders into HTML. */
  const fill = (html, button) => html.replace(/(\d+)/g, (all, n) => button(Number(n))).replace(/[]/g, "");

  /** Where a passage is in a file's text, whatever its spaces and line breaks: [start, end], or null. */
  function locate(text, quote) {
    const exact = text.indexOf(quote);
    if (!quote.trim()) return null;
    if (exact >= 0) return [exact, exact + quote.length];
    const squash = (s) => { let out = ""; const at = []; for (let i = 0; i < s.length; i++) if (!/\s/.test(s[i])) { out += s[i]; at.push(i); } return { out, at }; };
    const hay = squash(text);
    const found = hay.out.indexOf(squash(quote).out);
    return found < 0 ? null : [hay.at[found], hay.at[found + squash(quote).out.length - 1] + 1];
  }
  /** Which page of a PDF holds a passage, and which bits of text on it: { page, items }, or null. pages: a list of text bits for each page. */
  function onPage(pages, quote) {
    const bits = pages.flatMap((items, p) => items.map((text, i) => ({ text, page: p + 1, i })));
    const hit = locate(bits.map((b) => b.text).join("\n"), quote);
    if (!hit) return null;
    let at = 0;
    const held = bits.filter((b) => { const start = at; at += b.text.length + 1; return b.text.trim() && start < hit[1] && start + b.text.length > hit[0]; });
    return held.length ? { page: held[0].page, items: held.filter((b) => b.page === held[0].page).map((b) => b.i) } : null;
  }
  /** The page of a scan, from the "[Page 3]" lines DAJ writes when it reads one. */
  function scanPage(text, quote) {
    const hit = locate(text, quote);
    const before = hit && [...text.slice(0, hit[1]).matchAll(/^\[Page (\d+)\]$/gm)].at(-1);
    return before ? Number(before[1]) : 0;
  }

  const api = { cite, missing, match: (sentence, files) => match(sentence, prepare(files)), fill, locate, onPage, scanPage };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.dajCite = api;
})(typeof window === "object" ? window : globalThis);
