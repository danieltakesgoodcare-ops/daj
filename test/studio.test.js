const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createStudio, tidy, asMarkdown, noteFiles, KINDS } = require("../studio");
const { plainMath } = require("../public/markdown");

test("a quiz keeps one right answer, drops repeated choices, and mixes their order", () => {
  const q = { question: "Vout?", why: "half", right: "0.9", wrong: ["0.90", "B) 0.1", "0.5 ", "7"] };
  const first = tidy("quiz", { title: "t", questions: [q, { question: "no choices", right: "x", wrong: [] }] }, () => 0);
  assert.deepEqual(first.questions, [{ question: "Vout?", choices: ["0.9", "0.1", "0.5", "7"], answer: 0, why: "half" }]);
  const last = tidy("quiz", { title: "t", questions: [q] }, () => 0.99).questions[0];
  assert.equal(last.choices[last.answer], "0.9");
  assert.equal(last.answer, 3);
});

test("formulas come out as plain text, even when the AI broke their backslashes", () => {
  assert.equal(plainMath("$f(x) = \\binom{n}{x} p^x (1-p)^{n-x}$ with $(1-p)$ costs $5 (or $10)"), "f(x) = C(n, x) p^x (1-p)^(n-x) with (1-p) costs $5 (or $10)");
  assert.equal(tidy("cards", { title: "t", cards: [{ front: "$\frac{V}{R}$", back: "2 \times 3" }] }).cards[0].front, "V/R");
});

test("tables lose empty columns and filler words; infographics never repeat an icon or show half a formula", () => {
  const t = tidy("table", { title: "t", columns: ["a", "b", "c"], rows: [["x", "None", "1"], ["y", "N/A"]] });
  assert.deepEqual([t.columns, t.rows], [["a", "c"], [["x", "1"], ["y", ""]]]);
  const i = tidy("infographic", { title: "t", stats: [{ value: "f(x) = (1-", label: "l" }, { value: "5 V", label: "supply" }], sections: [{ icon: "🎯", heading: "h", text: "t" }, { icon: "🎯", heading: "h", text: "t" }] });
  assert.equal(i.stats.length, 1);
  assert.notEqual(i.sections[0].icon, i.sections[1].icon);
});

test("the Studio reads class files, retries a broken answer once, and keeps what it made", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-studio-"));
  try {
    const asked = [];
    const answers = ["{ broken", JSON.stringify({ title: "Filters", cards: [{ front: "What is fc?", back: "The cutoff | frequency" }] })];
    const studio = createStudio({
      dir, ask: async (request, model, o) => { asked.push({ request, model, o }); return answers.shift(); },
      context: async (query, course, o) => (course === "EEE-1" ? { total: 1, files: [{ name: "filters.txt", path: "a/filters.txt", place: "organized", text: "fc is the cutoff frequency" }] } : { total: 0, files: [] }),
    });
    const item = await studio.make({ course: "EEE-1", kind: "cards", topic: "filters", size: 0, model: "m" });
    assert.equal(asked.length, 2);
    assert.match(asked[0].request.messages[1].content, /fc is the cutoff frequency/);
    assert.equal(item.title, "Filters");
    assert.equal((await studio.list("EEE-1")).length, 1);
    assert.equal((await studio.list("EEE-2")).length, 0);
    assert.match(asMarkdown(item), /\| What is fc\? \| The cutoff \\\| frequency \|/);
    await studio.savedAs(item.id, { path: "x.docx", name: "x.docx" });
    assert.equal((await studio.get(item.id)).saved.length, 1);
    await assert.rejects(studio.make({ course: "EEE-2", kind: "cards" }), /no files DAJ can read/);
    await assert.rejects(studio.make({ course: "EEE-1", kind: "nope" }), /doesn't know/);
    await assert.rejects(studio.get("../../settings"), /Not found/);
    await studio.remove(item.id);
    assert.equal((await studio.list("EEE-1")).length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("every tool that fills in a form asks for a valid one", () => {
  for (const [kind, k] of Object.entries(KINDS)) for (const n of [0, 1, 2]) {
    for (const part of k.parts ? k.parts(n) : [{ ask: k.ask(n, {}), form: k.form?.(n) }]) {
      assert.ok(part.ask.length > 50, kind);
      if (part.form) assert.equal(part.form.type, "object");
    }
  }
});

test("linked notes only link to notes that exist, and save as files whose links work", () => {
  const d = tidy("wiki", { title: "RC: filters", notes: [
    { title: "Cutoff frequency", note: "Where the gain is down 3 dB. It depends on the [[Time constant]].", links: ["Bode plot", "Nowhere"], file: 1 },
    { title: "Time constant", note: "R times C.", links: ["cutoff FREQUENCY", "Time constant"], file: 9 },
    { title: "Bode plot?", note: "Gain against frequency.", links: [], file: 1 },
    { title: "time constant", note: "Again.", links: [] }] });
  assert.deepEqual(d.notes.map((n) => [n.title, n.links]), [["Cutoff frequency", ["Time constant"]], ["Time constant", ["Cutoff frequency"]], ["Bode plot?", []]]);
  const files = noteFiles({ title: d.title, course: "EEE-1", createdAt: 0, sources: [{ name: "week 4.pdf" }], data: d });
  assert.deepEqual(files.map((f) => f.name), ["All notes - RC filters.md", "Cutoff frequency.md", "Time constant.md", "Bode plot.md"]);
  assert.match(files[0].text, /- \[\[Bode plot\|Bode plot\?\]\]/);
  assert.match(files[1].text, /source: "week 4\.pdf"[\s\S]*depends on the \[\[Time constant\]\]\./);
  assert.match(files[2].text, /Related: \[\[Cutoff frequency\]\]/);
  const names = new Set(files.map((f) => f.name.replace(/\.md$/, "")));
  for (const f of files) for (const m of f.text.matchAll(/\[\[([^\]|]+)/g)) assert.ok(names.has(m[1]), m[1]);
  assert.equal(tidy("wiki", { notes: [{ title: "One", note: "x" }] }), null);
});
