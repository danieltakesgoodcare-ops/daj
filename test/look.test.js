"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const PUBLIC = path.join(__dirname, "..", "public");
const css = fs.readFileSync(path.join(PUBLIC, "styles.css"), "utf8");

test("icons are drawn in the text color: nothing on the screens asks for a color emoji", () => {
  for (const f of fs.readdirSync(PUBLIC).filter((f) => /\.(js|html)$/.test(f)))
    assert.doesNotMatch(fs.readFileSync(path.join(PUBLIC, f), "utf8"), /[\uFE0F\u200D\u{1F900}-\u{1F90F}\u{1F919}-\u{1FAFF}]/u, `${f} has a hidden "show in color" or "join" mark, or a newer emoji that Windows can only show in color`);
  assert.match(css, /:root \{[^}]*font-variant-emoji: text/);
});

test("the highlight glides, windows open from where you clicked, and neither moves when you ask for less motion", () => {
  assert.match(css, /\.nav::before \{[^}]*transition: top/);
  assert.match(css, /dialog\[open\] \{[^}]*animation: open/);
  const calm = css.split("prefers-reduced-motion: reduce")[1] || "";
  assert.match(calm, /\.nav::before[^{}]*\{[^}]*transition: none/);
  assert.match(calm, /dialog\[open\][^{}]*\{[^}]*animation: none/);
});

test("the Studio tile you pressed fills up as far as DAJ really is, and breathes while that isn't known", () => {
  const { tileState } = require("../public/studio.js");
  assert.equal(tileState({ step: "files" }), null); // it doesn't know how many files yet
  assert.equal(tileState({ step: "files", done: 3, total: 12 }), "25%");
  assert.equal(tileState({ step: "files", done: 0, total: 0 }), null);
  assert.equal(tileState({ step: "writing" }), null); // one long answer: nobody knows how far it is
  assert.equal(tileState({ step: "writing", part: 1, parts: 4 }), "0%"); // part 1 has only just started
  assert.equal(tileState({ step: "writing", part: 4, parts: 4 }), "75%");
  assert.match(css.split("prefers-reduced-motion: reduce")[1], /\.working[^{}]*\{[^}]*animation: none/);
});
