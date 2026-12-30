// Paper plan: how finished papers for a class are laid out, and the real sources they used. Plain code reads it from the text of the
// files, no AI, so nothing here is made up. It gives section names, counts and sources, never another student's sentences.
"use strict";
const path = require("path");
const { linkOf } = require("./public/paper");

// [name everybody gets, what papers call it, what goes there]. In the order papers use.
const SECTIONS = [
  ["Abstract", /^(abstract|executive summary|summary)$/, "The whole paper in 4 to 6 sentences: the goal, what you did, the main number you found, and what it means. Write it last."],
  ["Introduction", /^(introduction|overview|purpose|objectives?|purpose and objectives?|problem statement|introduction and (background|purpose|objectives?))$/, "What is the problem, why does it matter, and what will this paper show?"],
  ["Background", /^(background|theory|background and theory|theoretical background|theory and background|literature review|related work|prior work)$/, "What does the reader have to know first? Define your terms and give the equations you use, with a source for each."],
  ["Equipment", /^(equipment|materials|apparatus|materials and equipment|equipment and materials|equipment list|equipment table|parts list|components)$/, "What did you use? List models, values and tolerances."],
  ["Methods", /^(methods?|methodology|materials and methods|methods and materials|procedures?|experimental (procedure|setup|methods?|design)|test (procedure|setup)|approach|design|design process|design of experiment)$/, "What did you do, in order? Someone else should be able to repeat it. Add a picture or diagram of the setup."],
  ["Calculations", /^(calculations?|sample calculations?|analysis|data analysis|simulations?|expected results?|graphical analysis|statistical analysis|circuit analysis)$/, "Show one full calculation with units, then say how the rest were done."],
  ["Results", /^(results?|data|data and results|results and data|findings|observations|experimental results|results and (analysis|discussion)|data and analysis)$/, "What did you measure? Put numbers in tables and graphs, and say in words what each one shows."],
  ["Discussion", /^(discussion|discussion of results|analysis and discussion|interpretation|error analysis|sources of error|limitations)$/, "What do the results mean? Compare them with theory, give the percent error, and explain the differences."],
  ["Conclusion", /^(conclusions?|summary and conclusions?|conclusions? and (recommendations?|future work)|recommendations?|future work|closing)$/, "Answer the question from your introduction, with your main number. What would you do next?"],
  ["References", /^(references|works cited|bibliography|sources|literature cited|reference list)$/, "Every source you used, in the style your teacher asks for. Open and read each one yourself."],
  ["Appendix", /^(appendix|appendices|appendix [a-z\d](\b.*)?|attachments)$/, "Raw data, code and long calculations."],
];
const clean = (l) => l.replace(/^#+\s*/, "").replace(/\*+/g, "").trim().replace(/^(?:section\s+)?(?:\d{1,2}(?:\.\d{1,2})*|[IVX]{1,5}|[A-H])[.):]?\s+(?=\S)/i, "").replace(/\s*[:.]\s*$/, "").replace(/\s*\.{3,}\s*\d+$/, "").trim();
const whole = (c) => SECTIONS.findIndex(([, re]) => re.test(c));
/** Which section a line names, or -1. "Experimental Materials and Methods" and "Conclusion and Summary" count too: the first part decides. */
function sectionOf(line) {
  const c = clean(line).toLowerCase().replace(/\s+\d{1,3}$/, "").replace(/&/g, "and").replace(/\s+/g, " ").replace(/^section [ivx\d]+[:.]?\s*/, "");
  if (!c || c.length > 45) return -1;
  const short = c.replace(/^(the|lab|laboratory|experimental|experiment) (?=\S)/, ""), parts = short.split(/ and |\/|, /).map((x) => x.replace(/ information$/, "").trim());
  for (const x of [c, short]) if (whole(x) >= 0) return whole(x);
  return parts.length === 2 && parts.every((x) => x.split(" ").length < 4) ? whole(parts[0]) : -1;
}
const different = (text, re) => new Set([...text.matchAll(re)].map((m) => m[1].toLowerCase())).size;

/** The layout of one paper from its text, or null when it isn't laid out like one. */
function layoutOf(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n").map((l) => l.trim()), at = [];
  lines.forEach((l, i) => { const s = l && sectionOf(l); if (l && s >= 0) at.push([s, i, /(\.{3,}|\s)\s*\d{1,3}$/.test(l)]); });
  // A table of contents names every section once more, with a page number: those lines count only when nothing else names the section.
  const first = new Map(); for (const page of [false, true]) for (const [n, i, p] of at) if (p === page && !first.has(n)) first.set(n, i);
  const last = new Map(at.map(([n, i]) => [n, i])), sections = [...first].sort((a, b) => a[1] - b[1]).map(([n]) => SECTIONS[n][0]);
  if (sections.length < 3) return null;
  const refs = last.get(SECTIONS.findIndex(([n]) => n === "References")), end = refs === undefined ? -1 : Math.min(...[...last.values()].filter((i) => i > refs), lines.length);
  const body = (refs === undefined ? lines : lines.slice(0, refs)).join("\n"), sources = refs === undefined ? [] : sourcesOf(lines.slice(refs + 1, end));
  return {
    sections, words: body.split(/\s+/).filter(Boolean).length, sources,
    figures: different(body, /\bfig(?:ure|\.)?\s*(\d{1,2})\b/gi), tables: different(body, /\btable\s*(\d{1,2}|[ivx]{1,4})\b/gi),
    style: /\[\d{1,2}(?:\s*[,–-]\s*\d{1,2})*\]/.test(body) ? "numbers, like [1]" : /\([A-Z][\p{L}'-]+(?: et al\.?| (?:&|and) [A-Z][\p{L}'-]+)?,\s*(?:19|20)\d\d[a-z]?\)/u.test(body) ? "author and year, like (Smith, 2024)" : "",
  };
}
/** The entries of a reference list, put back together when a line was broken. */
function sourcesOf(lines) {
  const out = [], numbered = lines.filter((l) => /^(\[\d{1,2}\]|\d{1,2}[.)])\s/.test(l)).length > 1;
  const fresh = (l) => (numbered ? /^(\[\d{1,2}\]|\d{1,2}[.)])(\s|$)/.test(l) : /^["“]?[A-Z][\p{L}'’-]+(?:,| [A-Z]\.|\.| [A-Z])/u.test(l) && (!out.length || /(?:[.)\]/]|\d)$/.test(out.at(-1))));
  for (const l of lines) {
    if (!l || /^(page )?\d{1,3}( of \d+)?$/i.test(l)) continue;
    if (fresh(l) || !out.length) out.push(l); else out[out.length - 1] += /(?:https?:\/\/\S*[/\-_.=]|-)$/.test(out.at(-1)) ? l : ` ${l}`;
    if (out.length > 40) break;
  }
  return out.map((t) => t.replace(/^(\[\d{1,2}\]|\d{1,2}[.)])\s*/, "").replace(/\s+/g, " ").trim()).filter((t) => t.length > 25 && t.length < 600 && (/\b(19|20)\d\d\b/.test(t) || linkOf(t))).slice(0, 25).map((t) => ({ text: t, link: linkOf(t) }));
}

const PAPER = /\b(lab|labs|report|paper|essay|memo|proposal|project|research|case study|final draft|write ?up|experiment)\b/i;
const SMALL = new Set("the and for with from into about paper report lab essay write writing need have how what this that class homework".split(" "));
/** files(code) -> [{ path, place, name, full, whose }], read(file) -> text. */
function createPapers({ files, read, most = 30 }) {
  const seen = new Map(); // one reading for each file while DAJ is open
  const textLayout = async (f) => {
    const key = `${f.full}|${f.size || ""}`;
    if (!seen.has(key)) { if (seen.size > 400) seen.clear(); seen.set(key, await read(f.full).then((t) => ({ layout: layoutOf(t), head: String(t).slice(0, 3000).toLowerCase() }), () => null)); }
    return seen.get(key);
  };
  async function find(code, about = "") {
    const words = [...new Set(String(about).toLowerCase().match(/[\p{L}\d]{2,}/gu) || [])].filter((w) => !SMALL.has(w)).slice(0, 12);
    const nameScore = (f) => { const n = f.path.toLowerCase(); return words.reduce((s, w) => s + (n.includes(w) ? 3 : 0), 0) + (PAPER.test(n.replace(/[_-]/g, " ")) ? 2 : 0) + (/\.(docx|pdf)$/i.test(f.name) ? 1 : 0); };
    const pool = (await files(code)).filter((f) => /\.(docx|pdf|md|txt|odt|rtf)$/i.test(f.name)).map((f) => ({ f, n: nameScore(f) })).sort((a, b) => b.n - a.n).slice(0, most);
    const got = [];
    for (let i = 0; i < pool.length; i += 4) await Promise.all(pool.slice(i, i + 4).map(async ({ f, n }) => {
      const r = await textLayout(f); if (!r?.layout) return;
      const fit = words.filter((w) => r.head.includes(w) || f.path.toLowerCase().includes(w)).length;
      got.push({ path: f.path, place: f.place, name: path.basename(f.name, path.extname(f.name)), whose: f.whose, fit, score: n + fit * 2 + r.layout.sections.length / 4, ...r.layout });
    }));
    got.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
    const papers = got.slice(0, 5), plan = SECTIONS.map(([name, , ask]) => ({ name, ask, papers: papers.filter((p) => p.sections.includes(name)).length })).filter((s) => s.papers);
    // In a class with few papers every section of one paper would look like a rule, so an outline always has the basics.
    const need = new Set(["Introduction", "Results", "Conclusion", "References"]);
    for (const [name, , ask] of SECTIONS) if (need.has(name) && !plan.some((s) => s.name === name)) plan.push({ name, ask, papers: 0 });
    plan.sort((a, b) => SECTIONS.findIndex(([n]) => n === a.name) - SECTIONS.findIndex(([n]) => n === b.name));
    return { looked: pool.length, papers: papers.map(({ score, ...p }) => p), plan: plan.map((s) => ({ ...s, on: s.papers * 2 >= papers.length || need.has(s.name) })) };
  }
  return { find };
}
module.exports = { createPapers, layoutOf, SECTIONS };
