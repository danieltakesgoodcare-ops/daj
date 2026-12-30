// Finding the page in a photo, cutting it out and making it straight.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), S = require("../phone/public/scan.js");

/** A made-up photo: a page with lines of writing on a table, seen at an angle. at: the page's corners as shares. */
function photo(at, { w = 900, h = 1200, table = [110, 80, 55], paper = 235, shade = 0 } = {}) {
  const data = new Uint8ClampedArray(w * h * 4), p = at.map(([x, y]) => [x * w, y * h]);
  const inside = (x, y) => p.every((a, i) => { const b = p[(i + 1) % 4]; return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, noise = ((x * 7 + y * 13) % 11) - 5, on = inside(x, y), dim = 1 - (shade * x) / w;
    const ink = on && y % 40 < 5 && x % 90 < 60 && inside(x - 50, y - 50) && inside(x + 50, y + 50);
    for (let c = 0; c < 3; c++) data[i + c] = ((on ? (ink ? 40 : paper) : table[c]) + noise) * dim;
    data[i + 3] = 255;
  }
  return { data, width: w, height: h };
}
const close = (a, b, d = 0.02) => a && a.every(([x, y], i) => Math.abs(x - b[i][0]) < d && Math.abs(y - b[i][1]) < d);

test("the page is found on a table, tilted, in a shadow, and on a grey desk", () => {
  const tilted = [[0.15, 0.12], [0.88, 0.08], [0.92, 0.9], [0.08, 0.86]];
  assert.ok(close(S.findPage(photo(tilted)), tilted));
  assert.ok(close(S.findPage(photo(tilted, { shade: 0.35 })), tilted, 0.03));
  assert.ok(close(S.findPage(photo(tilted, { table: [120, 122, 125] })), tilted));
  const turned = [[0.3, 0.05], [0.95, 0.35], [0.7, 0.95], [0.05, 0.65]];
  const got = S.findPage(photo(turned)); assert.ok(got && turned.every((t) => got.some((g) => Math.hypot(g[0] - t[0], g[1] - t[1]) < 0.03)));
});

test("nothing is cut when it isn't sure", () => {
  assert.equal(S.findPage(photo([[0, 0], [1, 0], [1, 1], [0, 1]])), null, "the page fills the photo");
  assert.equal(S.findPage(photo([[0.45, 0.45], [0.55, 0.45], [0.55, 0.55], [0.45, 0.55]])), null, "a small bright thing");
  const round = photo([[0, 0], [0.001, 0], [0.001, 0.001], [0, 0.001]]); for (let y = 0; y < 1200; y++) for (let x = 0; x < 900; x++) if (Math.hypot(x - 450, y - 600) < 380) round.data.fill(235, (y * 900 + x) * 4, (y * 900 + x) * 4 + 3);
  assert.equal(S.findPage(round), null, "a plate isn't a page");
});

test("the page comes out straight, in the shape of a letter page", () => {
  const at = [[0.15, 0.12], [0.88, 0.08], [0.92, 0.9], [0.08, 0.86]], out = S.straighten(photo(at), at);
  assert.ok(out.height > out.width);
  for (const [x, y] of [[0.02, 0.02], [0.98, 0.02], [0.98, 0.98], [0.02, 0.98]]) assert.ok(out.data[(Math.floor(y * out.height) * out.width + Math.floor(x * out.width)) * 4] > 200, "paper right up to the corners");
  const letter = S.straighten(photo(at), [[0.1, 0.1], [0.9, 0.1], [0.9, 0.876], [0.1, 0.876]]);
  assert.ok(Math.abs(letter.height / letter.width - 11 / 8.5) < 0.01);
  assert.throws(() => S.straighten(photo(at), [[0, 0], [0, 0], [0, 0], [0, 0]]), /corners/);
});

test("a saved copy is named like scanner apps do it", () => assert.equal(S.scanName("2026-12-09T08:30"), "DAJ Scan Dec 9, 2026.pdf"));
