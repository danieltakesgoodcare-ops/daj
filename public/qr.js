// A QR code for a short address, up to 106 letters, as an SVG. Made here, so no website sees the address.
// Versions 1 to 5 at the lowest error level have a single block, which keeps this small.
"use strict";
(function (root) {
  const DATA = [0, 19, 34, 55, 80, 108], CHECK = [0, 7, 10, 15, 20, 26];
  const EXP = [], LOG = [];
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d; }
  const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
  function checkBytes(data, n) {
    let gen = [1];
    for (let i = 0; i < n; i++) { const next = [...gen, 0]; gen.forEach((g, j) => { next[j + 1] ^= mul(g, EXP[i]); }); gen = next; }
    const rest = [...data, ...Array(n).fill(0)];
    for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) gen.forEach((g, j) => { rest[i + j] ^= mul(g, f); }); }
    return rest.slice(data.length);
  }
  /** The code as rows of true (dark) and false. */
  function matrix(text) {
    const bytes = [...new TextEncoder().encode(text)], v = DATA.findIndex((n) => n >= bytes.length + 2);
    if (v < 0) throw new Error("That address is too long for a QR code.");
    const bits = ["0100", bytes.length.toString(2).padStart(8, "0"), ...bytes.map((b) => b.toString(2).padStart(8, "0")), "0000"].join("");
    const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
    for (let i = 0; data.length < DATA[v]; i++) data.push(i % 2 ? 0x11 : 0xec);
    const size = 17 + 4 * v, dark = Array.from({ length: size }, () => Array(size).fill(false)), fixed = dark.map((r) => r.slice());
    const put = (r, c, on) => { if (r >= 0 && c >= 0 && r < size && c < size) { dark[r][c] = on; fixed[r][c] = true; } };
    for (const [r0, c0] of [[0, 0], [0, size - 7], [size - 7, 0]]) for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) { const d = Math.max(Math.abs(r - 3), Math.abs(c - 3)); put(r0 + r, c0 + c, d !== 2 && d !== 4); }
    for (let i = 8; i < size - 8; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
    if (v > 1) for (let r = -2; r < 3; r++) for (let c = -2; c < 3; c++) put(size - 7 + r, size - 7 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
    const form = "111011111000100"; // lowest error level, mask 0
    for (let i = 0; i < 15; i++) {
      const on = form[i] === "1";
      put(...(i < 6 ? [8, i] : i < 8 ? [8, i + 1] : i === 8 ? [7, 8] : [14 - i, 8]), on);
      put(...(i < 7 ? [size - 1 - i, 8] : [8, size - 15 + i]), on);
    }
    put(size - 8, 8, true);
    const all = [...data, ...checkBytes(data, CHECK[v])].map((b) => b.toString(2).padStart(8, "0")).join("");
    let n = 0, up = true;
    for (let c = size - 1; c > 0; c -= 2, up = !up) {
      if (c === 6) c--;
      for (let i = 0; i < size; i++) for (const cc of [c, c - 1]) { const r = up ? size - 1 - i : i; if (!fixed[r][cc]) dark[r][cc] = (all[n++] === "1") !== ((r + cc) % 2 === 0); }
    }
    return dark;
  }
  const svg = (text) => {
    const m = matrix(text), n = m.length + 8;
    return `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="QR code of the address" shape-rendering="crispEdges" style="width:190px;max-width:100%"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${m.flatMap((r, y) => r.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("")}"/></svg>`;
  };
  const api = { matrix, svg };
  if (typeof module === "object" && module.exports) module.exports = api; else root.dajQr = api;
})(typeof window === "undefined" ? globalThis : window);
