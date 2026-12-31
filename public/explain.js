// Draws the animated explainer (explain.js on this computer writes the script). Every scene is a function of time, so the player can jump
// anywhere and the saved video looks exactly like what you watched. Wide for a computer, tall for a phone.
(function (root) {
  "use strict";
  const M = typeof module === "object" ? require("./explain-math") : root.dajMathShow;

  // ---------- time ----------
  const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const ease = (x) => { const v = clamp(x); return v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2; };
  const out = (x) => 1 - (1 - clamp(x)) ** 3;
  const mix = (a, b, k) => a + (b - a) * k;
  /** Seconds a scene needs when nobody reads it aloud. */
  const quiet = (say) => clamp(String(say).split(/\s+/).length / 2.5 + 1.5, 5, 40);
  /** A long sentence in pieces of about the same length, cut at a comma where that fits. */
  function pieces(text, most) {
    const words = text.split(/\s+/);
    const size = (i, j) => words.slice(i, j).join(" ").length;
    const all = size(0, words.length);
    const n = Math.min(Math.ceil(all / most), words.length);
    if (n < 2) return [text];
    // best[k][j]: the lowest cost of the first j words in k pieces, and where the last piece begins.
    const best = [[{ cost: 0 }]];
    for (let k = 1; k <= n; k++) {
      best[k] = [];
      for (let j = k; j <= words.length; j++) for (let i = k - 1; i < j; i++) {
        const before = best[k - 1][i];
        if (!before) continue;
        const long = size(i, j);
        const cost = before.cost + ((long * n) / all - 1) ** 2 + (long > most + 4 ? 9 : 0) - (/[,;:]$/.test(words[j - 1]) ? 0.12 : 0);
        if (!best[k][j] || cost < best[k][j].cost) best[k][j] = { cost, i };
      }
    }
    const out = [];
    for (let k = n, j = words.length; k > 0; k--) { const { i } = best[k][j] || { i: 0 }; out.unshift(words.slice(i, j).join(" ")); j = i; }
    return out;
  }
  /** The captions of a scene: short pieces, each with its start and end. `parts` are the spoken sentences: [{ text, start, end }]. */
  function captions(parts, shape = "wide") {
    const most = shape === "tall" ? 56 : 78; // what fits on two lines on a phone, and on one on a computer
    const list = [];
    for (const p of parts) {
      if (!p.text.trim()) continue;
      const lines = [];
      for (const s of p.text.split(/(?<=[.!?])\s+(?=\S)/)) {
        if (lines.length && (lines.at(-1).length < 18 || s.length < 12) && lines.at(-1).length + s.length < most) { lines.push(`${lines.pop()} ${s}`); continue; }
        lines.push(...pieces(s, most));
      }
      const size = lines.reduce((t, l) => t + l.length, 0);
      let at = p.start;
      for (const l of lines) { const end = at + ((p.end - p.start) * l.length) / size; list.push({ text: l, start: at, end }); at = end; }
    }
    return list;
  }

  // ---------- algorithms, run for real ----------
  /** Every step of a search or sort: { a: the row, hot: places compared, pivot, done: places finished, lo, hi, note }. */
  function run(how, values, target) {
    const a = [...values];
    const frames = [];
    const done = new Set();
    const add = (more = {}) => frames.push({ a: [...a], hot: [], done: new Set(done), note: "", ...more });
    const swap = (i, j) => { [a[i], a[j]] = [a[j], a[i]]; };
    if (/search/.test(how)) {
      add({ note: `Find ${target}`, lo: 0, hi: a.length - 1 });
      if (how === "linear search") { for (let i = 0; i < a.length; i++) { const hit = a[i] === target; if (hit) done.add(i); add({ hot: [i], lo: i, hi: a.length - 1, note: hit ? `${a[i]}: found it after ${i + 1} looks` : `${a[i]} is not ${target}, go on` }); if (hit) break; } return frames; }
      let [lo, hi, looks] = [0, a.length - 1, 0];
      while (lo <= hi) {
        const mid = Math.floor((lo + hi) / 2);
        looks++;
        if (a[mid] === target) { done.add(mid); add({ hot: [mid], lo, hi, note: `${a[mid]}: found it after ${looks} ${looks === 1 ? "look" : "looks"}` }); break; }
        add({ hot: [mid], lo, hi, note: `The middle is ${a[mid]}: ${target} is ${target > a[mid] ? "bigger, keep the right half" : "smaller, keep the left half"}` });
        if (a[mid] < target) lo = mid + 1; else hi = mid - 1;
      }
      return frames;
    }
    add({ note: "Start" });
    if (how === "bubble sort") for (let end = a.length - 1; end > 0; end--) { let moved = false; for (let i = 0; i < end; i++) { const big = a[i] > a[i + 1]; add({ hot: [i, i + 1], note: big ? `${a[i]} is bigger than ${a[i + 1]}: swap` : `${a[i]} and ${a[i + 1]} are in order` }); if (big) { swap(i, i + 1); moved = true; add({ hot: [i, i + 1] }); } } done.add(end); if (!moved) break; }
    if (how === "selection sort") for (let i = 0; i < a.length - 1; i++) { let least = i; for (let j = i + 1; j < a.length; j++) if (a[j] < a[least]) least = j; add({ hot: [least], note: `The smallest one left is ${a[least]}` }); swap(i, least); done.add(i); add({ hot: [i], note: `Put it in place ${i + 1}` }); }
    if (how === "insertion sort") for (let i = 1; i < a.length; i++) { add({ hot: [i], note: `Take ${a[i]}` }); let j = i; while (j > 0 && a[j - 1] > a[j]) { swap(j, j - 1); j--; } add({ hot: [j], note: j === i ? "It already fits" : `Slide it left to where it fits` }); }
    if (how === "quick sort") {
      const go = (lo, hi) => {
        if (lo > hi) return;
        if (lo === hi) { done.add(lo); return; }
        const pivot = a[hi];
        add({ pivot: hi, lo, hi, note: `Pick ${pivot} as the pivot` });
        let at = lo;
        for (let i = lo; i < hi; i++) if (a[i] < pivot) { if (i !== at) swap(i, at); at++; }
        swap(at, hi);
        done.add(at);
        add({ pivot: at, lo, hi, split: at, note: `Smaller goes left of ${pivot}, bigger goes right` });
        go(lo, at - 1);
        go(at + 1, hi);
      };
      go(0, a.length - 1);
    }
    for (let i = 0; i < a.length; i++) done.add(i);
    add({ note: "Sorted" });
    return frames;
  }
  /** About six round numbers for an axis. */
  function ticks(lo, hi, about = 6) {
    const raw = (hi - lo) / about;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw * 0.999);
    const list = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) list.push(Math.abs(v) < step * 1e-6 ? 0 : Number(v.toPrecision(10)));
    return list;
  }
  if (typeof module === "object") { module.exports = { run, ticks, captions, quiet, ease }; return; } // the tests need only this

  // ---------- the look ----------
  const LOOKS = {
    night: { name: "Night", back: "#0c181b", back2: "#12282c", ink: "#eef5f3", soft: "#93aaa6", sub: "#cfe0dc", line: "#2c4a4d", teal: "#4fd1c0", gold: "#f6b74a", coral: "#ff7d6b", sky: "#6fb4ff", violet: "#c6a0ff", lime: "#a9dd63", pink: "#ff9fcf", rust: "#e8a06a", panel: "rgba(12,24,27,.88)", tint: "rgba(246,183,74,.15)", strip: "rgba(5,12,14,.78)", said: "#ffffff" },
    paper: { name: "Paper", back: "#f5efe2", back2: "#fffdf7", ink: "#1c2a2c", soft: "#5b6c69", sub: "#3c4f4c", line: "#d3d6ca", teal: "#0d7a6f", gold: "#9a5900", coral: "#c23b27", sky: "#1f63b3", violet: "#7440ba", lime: "#48760f", pink: "#b02c79", rust: "#96552a", panel: "rgba(255,253,247,.92)", tint: "rgba(214,140,20,.16)", strip: "rgba(20,32,34,.86)", said: "#ffffff" },
    chalk: { name: "Chalkboard", back: "#1d372b", back2: "#2a4b3c", ink: "#f7f7ef", soft: "#abc4b6", sub: "#dbe8df", line: "#486b5b", teal: "#8fe3cf", gold: "#ffd97a", coral: "#ff9f8d", sky: "#a3d1ff", violet: "#dac1ff", lime: "#caef96", pink: "#ffc2e0", rust: "#f0b98a", panel: "rgba(27,51,40,.9)", tint: "rgba(255,217,122,.16)", strip: "rgba(12,24,18,.8)", said: "#ffffff" },
  };
  const C = { ...LOOKS.night }; // the colors in use; draw() sets them
  const PALETTE = [];
  const wear = (name) => { Object.assign(C, LOOKS[name] || LOOKS.night); PALETTE.splice(0, PALETTE.length, C.gold, C.teal, C.coral, C.sky, C.violet, C.lime, C.pink); };
  wear("night");
  const SANS = '"Segoe UI", Calibri, Roboto, "Helvetica Neue", Arial, sans-serif';
  const sans = (size, weight = 400) => `${weight} ${size}px ${SANS}`;
  const FACE = { i: (z) => `italic ${z}px KaTeX_Math, "Cambria Math", Cambria, Georgia, serif`, r: (z) => `${z}px KaTeX_Main, "Cambria Math", Cambria, Georgia, serif`, 1: (z) => `${z}px KaTeX_Size1, KaTeX_Main, serif`, 2: (z) => `${z}px KaTeX_Size2, KaTeX_Main, serif`, 3: (z) => `${z}px KaTeX_Size3, KaTeX_Main, serif`, 4: (z) => `${z}px KaTeX_Size4, KaTeX_Main, serif` };
  const pen = document.createElement("canvas").getContext("2d");
  const measure = (s, f, z) => { pen.font = FACE[f](z); return pen.measureText(s).width; };
  const wide = (s, font) => { pen.font = font; return pen.measureText(s).width; };
  const ready = () => Promise.all([FACE.i(40), FACE.r(40), FACE[1](40), FACE[2](40), FACE[3](40), FACE[4](40)].map((f) => document.fonts.load(f, "xπ(∑")));
  function wrap(text, width, font, most = 9) {
    pen.font = font;
    const lines = [];
    let now = "";
    for (const w of String(text).split(/\s+/)) { const next = now ? `${now} ${w}` : w; if (now && pen.measureText(next).width > width) { lines.push(now); now = w; } else now = next; }
    if (now) lines.push(now);
    if (lines.length > most) { lines.length = most; lines[most - 1] = `${lines[most - 1].replace(/\W*\s*\S*$/, "")}…`; }
    return lines;
  }
  /** The biggest size at which a text fits a box. */
  function fit(text, width, height, from, least = 18, weight = 400, gap = 1.28) {
    for (let z = from; ; z -= 2) { const lines = wrap(text, width, sans(z, weight), 99); if (z <= least || (lines.length * z * gap <= height && lines.every((l) => wide(l, sans(z, weight)) <= width))) return { z, lines }; }
  }
  function put(c, text, x, y, { size = 28, weight = 400, color = C.ink, align = "left", alpha = 1, font } = {}) {
    if (alpha <= 0.004) return;
    c.save(); c.globalAlpha *= clamp(alpha); c.font = font || sans(size, weight); c.fillStyle = color; c.textAlign = align; c.fillText(text, x, y); c.restore();
  }
  const lines = (c, list, x, y, o) => list.forEach((l, i) => put(c, l, x, y + i * o.size * (o.gap || 1.28), o));
  function box(c, x, y, w, h, r, { fill, stroke, width = 2, alpha = 1 } = {}) {
    c.save(); c.globalAlpha *= clamp(alpha); c.beginPath(); c.roundRect(x, y, w, h, r);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
    c.restore();
  }
  function stroke(c, points, { color = C.ink, width = 3, alpha = 1, dash } = {}) {
    if (points.length < 2 || alpha <= 0.004) return;
    c.save(); c.globalAlpha *= clamp(alpha); c.strokeStyle = color; c.lineWidth = width; c.lineJoin = c.lineCap = "round"; if (dash) c.setLineDash(dash);
    c.beginPath(); points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); c.restore();
  }
  function dot(c, x, y, r, color, alpha = 1) { if (alpha <= 0.004) return; c.save(); c.globalAlpha *= clamp(alpha); c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); c.restore(); }
  function arrow(c, x1, y1, x2, y2, { color = C.ink, width = 5, alpha = 1, head = 4 } = {}) {
    const long = Math.hypot(x2 - x1, y2 - y1);
    if (long < 2 || alpha <= 0.004) return;
    const [ux, uy] = [(x2 - x1) / long, (y2 - y1) / long];
    const h = Math.min(width * head, long * 0.5);
    stroke(c, [[x1, y1], [x2 - ux * h * 0.7, y2 - uy * h * 0.7]], { color, width, alpha });
    c.save(); c.globalAlpha *= clamp(alpha); c.fillStyle = color; c.beginPath(); c.moveTo(x2, y2); c.lineTo(x2 - ux * h - uy * h * 0.5, y2 - uy * h + ux * h * 0.5); c.lineTo(x2 - ux * h + uy * h * 0.5, y2 - uy * h - ux * h * 0.5); c.fill(); c.restore();
  }

  // ---------- formulas ----------
  /** A formula at the biggest size that fits. */
  function set(tree, width, height, from) {
    for (let z = from; ; z -= 2) { const l = M.layout(tree, z, measure); if (z <= 20 || (l.w <= width && l.a + l.d <= height)) return { ...l, z }; }
  }
  function sign(c, i, x, y, color, alpha, grow = 1) {
    if (alpha <= 0.004) return;
    c.save(); c.globalAlpha *= clamp(alpha); c.fillStyle = c.strokeStyle = color;
    if (i.t === "g") { c.font = FACE[i.f](i.z * grow); c.fillText(i.s, x - (grow - 1) * i.z * 0.25, y + (grow - 1) * i.z * 0.3); } else if (i.t === "l") c.fillRect(x, y, i.w, i.h); else if (i.t === "r") {
      const w = i.z * 0.05;
      c.lineWidth = w; c.lineJoin = "round"; c.beginPath();
      c.moveTo(x + i.z * 0.08, y + i.h * 0.62); c.lineTo(x + i.z * 0.2, y + i.h * 0.55); c.lineTo(x + i.z * 0.38, y + i.h - w); c.lineTo(x + i.lead - i.z * 0.08, y + w / 2); c.lineTo(x + i.w, y + w / 2); c.stroke();
    }
    c.restore();
  }
  const tint = (colors, i) => (i.v && colors[i.v]) || C.ink;
  /** Draws a formula with its left end at x. `come` (0 to 1) writes it sign by sign, `lit` lifts one letter and dims the rest. */
  function formula(c, l, x, y, { colors = {}, alpha = 1, come = 1, lit = null, glow = 0 } = {}) {
    const n = l.items.length;
    l.items.forEach((i, k) => {
      const at = come >= 1 ? 1 : out((come * (n * 0.35 + 6) - k * 0.35) / 6);
      const on = lit && i.v === lit;
      const dim = lit && !on ? 1 - 0.68 * glow : 1;
      sign(c, i.t === "l" ? { ...i, w: i.w * at } : i, x + i.x, y + i.y + (1 - at) * 16, tint(colors, i), alpha * at * dim, on ? 1 + 0.16 * glow : 1);
    });
  }
  /** One formula turning into the next: signs that stay slide over, the others fade. */
  function morph(c, from, x1, y1, to, x2, y2, k, colors, alpha = 1) {
    const plan = (to.plans ||= new Map()).get(from) || (() => { const p = M.pairs(from.items, to.items); to.plans.set(from, p); return p; })();
    const e = ease(k);
    for (const [i, j] of plan.pairs) {
      const [a, b] = [from.items[i], to.items[j]];
      const [x, y] = [mix(x1 + a.x, x2 + b.x, e), mix(y1 + a.y, y2 + b.y, e)];
      if (a.t === "g") {
        const z = mix(a.z, b.z, e);
        if (a.s === b.s) sign(c, { ...b, z }, x, y, tint(colors, b), alpha); else { sign(c, { ...a, z }, x, y, tint(colors, a), alpha * (1 - clamp(e * 2.4 - 0.6))); sign(c, { ...b, z }, x, y, tint(colors, b), alpha * clamp(e * 2.4 - 0.9)); }
      } else sign(c, { ...b, w: mix(a.w, b.w, e), h: mix(a.h, b.h, e) }, x, y, C.ink, alpha);
    }
    for (const i of plan.gone) sign(c, from.items[i], x1 + from.items[i].x, mix(y1, y2, e) + from.items[i].y, tint(colors, from.items[i]), alpha * (1 - clamp(e * 2.5)));
    for (const j of plan.born) sign(c, to.items[j], x2 + to.items[j].x, y2 + to.items[j].y, tint(colors, to.items[j]), alpha * clamp(e * 2.5 - 1.5));
  }
  /** Where the equals sign stands, to line up the rows of a solution. */
  const equals = (l) => l.items.find((i) => /^[=≈→]$/.test(i.s || ""))?.x ?? l.w / 2;
  const valueOf = (v, unit) => M.withUnit(v, unit, 4);

  // ---------- the scenes ----------
  // Each has prepare(scene, stage, colors), done once, and draw(c, ready, t, len, stage, colors), where t is the time in the scene in seconds.
  // beat(i, n) spreads n things over the time somebody talks.
  const beat = (i, n, len, from = 0.1, to = 0.8) => len * (from + ((to - from) * i) / Math.max(1, n));
  const S = {};
  S.points = {
    prepare(s, g) {
      const rows = s.points.map((p) => ({ p }));
      let z = g.tall ? 48 : 50;
      let total;
      do { z -= 2; for (const r of rows) r.lines = wrap(r.p, g.w - 110, sans(z)); total = rows.reduce((t, r) => t + r.lines.length * z * 1.3 + 34, -34); } while (total > g.h && z > 22);
      let y = g.y + (g.h - total) / 2;
      for (const r of rows) { r.y = y; y += r.lines.length * z * 1.3 + 34; }
      return { rows, z };
    },
    draw(c, p, t, len, g) {
      p.rows.forEach((r, i) => {
        const k = out((t - beat(i, p.rows.length, len, 0.04, 0.8)) / 0.7);
        const color = PALETTE[(i + 1) % PALETTE.length];
        const mid = r.y + p.z * 0.62;
        dot(c, g.x + 30, mid, 24 * k, color, k);
        put(c, String(i + 1), g.x + 30, mid + 9, { size: 26, weight: 700, color: C.back, align: "center", alpha: k });
        lines(c, r.lines, g.x + 84 + (1 - k) * 40, r.y + p.z * 0.95, { size: p.z, gap: 1.3, alpha: k });
      });
    },
  };
  S.steps = {
    prepare(s, g) {
      const n = s.steps.length;
      const across = g.tall ? 1 : n <= 3 ? n : n === 4 ? 4 : 3;
      const down = Math.ceil(n / across);
      const gapX = 62;
      const gapY = g.tall ? 46 : 74;
      const w = Math.min(g.tall ? g.w : 330, (g.w - (across - 1) * gapX) / across);
      const h = Math.min(g.tall ? 116 : 156, (g.h - (down - 1) * gapY - (s.loop ? 50 : 0)) / down);
      const boxes = s.steps.map((text, i) => {
        const row = Math.floor(i / across);
        const back = row % 2 === 1; // the second row runs from right to left, so the arrows never cross
        const inRow = Math.min(across, n - row * across);
        const col = back ? across - 1 - (i % across) : i % across;
        const left = g.x + (g.w - (across * w + (across - 1) * gapX)) / 2;
        const top = g.y + (g.h - (down * h + (down - 1) * gapY) - (s.loop ? 40 : 0)) / 2;
        const one = down === 1 ? g.x + (g.w - (inRow * w + (inRow - 1) * gapX)) / 2 : left;
        return { x: one + col * (w + gapX), y: top + row * (h + gapY), ...fit(text, w - 44, h - 24, g.tall ? 34 : 31, 18, 600) };
      });
      return { boxes, w, h, loop: s.loop };
    },
    draw(c, p, t, len, g) {
      const n = p.boxes.length;
      const mid = (b) => [b.x + p.w / 2, b.y + p.h / 2];
      const edge = (a, b) => { const [[ax, ay], [bx, by]] = [mid(a), mid(b)]; return Math.abs(ax - bx) > Math.abs(ay - by) ? [[ax + (Math.sign(bx - ax) * p.w) / 2, ay], [bx - (Math.sign(bx - ax) * p.w) / 2, by]] : [[ax, ay + (Math.sign(by - ay) * p.h) / 2], [bx, by - (Math.sign(by - ay) * p.h) / 2]]; };
      const now = Math.max(0, p.boxes.findLastIndex((_, i) => t >= beat(i, n, len, 0.03, 0.84)));
      p.boxes.forEach((b, i) => {
        const start = beat(i, n, len, 0.03, 0.84);
        const k = out((t - start) / 0.6);
        const color = PALETTE[(i + 1) % PALETTE.length];
        if (i) { const [[x1, y1], [x2, y2]] = edge(p.boxes[i - 1], b); const a = out((t - start + 0.35) / 0.5); arrow(c, x1, y1, mix(x1, x2, a), mix(y1, y2, a), { color: C.soft, width: 4, alpha: a }); }
        const on = i === now ? 1 : 0;
        box(c, b.x, b.y + (1 - k) * 18, p.w, p.h, 18, { fill: C.back2, stroke: color, width: on ? 5 : 2.5, alpha: k });
        put(c, String(i + 1), b.x + 20, b.y + 34 + (1 - k) * 18, { size: 21, weight: 700, color, alpha: k });
        lines(c, b.lines, b.x + p.w / 2, b.y + p.h / 2 - ((b.lines.length - 1) * b.z * 1.28) / 2 + b.z * 0.34 + (1 - k) * 18, { size: b.z, weight: 600, align: "center", alpha: k });
      });
      if (p.loop && n > 2) {
        const k = ease((t - len * 0.8) / 0.9);
        const [a, b] = [p.boxes[n - 1], p.boxes[0]];
        const y = Math.max(...p.boxes.map((x) => x.y)) + p.h + 34;
        const points = g.tall ? [[a.x + p.w + 4, a.y + p.h / 2], [g.x + g.w + 26, a.y + p.h / 2], [g.x + g.w + 26, b.y + p.h / 2], [b.x + p.w + 6, b.y + p.h / 2]] : [[a.x + p.w / 2, a.y + p.h + 2], [a.x + p.w / 2, y], [b.x + p.w / 2, y], [b.x + p.w / 2, b.y + p.h + 6]];
        if (g.tall || Math.abs(a.x - b.x) > 20 || a.y === b.y) path(c, points, k, C.gold);
      }
    },
  };
  /** A line that grows along its points and ends in an arrow. */
  function path(c, points, k, color, width = 4) {
    if (k <= 0) return;
    const parts = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
    let left = parts.reduce((a, b) => a + b, 0) * k;
    const shown = [points[0]];
    for (let i = 0; i < parts.length && left > 0; i++) { const f = Math.min(1, left / parts[i]); shown.push([mix(points[i][0], points[i + 1][0], f), mix(points[i][1], points[i + 1][1], f)]); left -= parts[i]; }
    const [a, b] = shown.slice(-2);
    stroke(c, shown.slice(0, -1).concat([[mix(a[0], b[0], 0.98), mix(a[1], b[1], 0.98)]]), { color, width });
    arrow(c, ...a, ...b, { color, width });
  }
  S.timeline = {
    prepare(s, g) {
      const n = s.events.length;
      const at = s.events.map((e, i) => {
        const when = fit(e.when, g.tall ? 210 : 220, 46, g.tall ? 38 : 34, 20, 700);
        if (g.tall) { const step = Math.min(150, g.h / n); return { when, ...fit(e.what, g.w - 290, step - 22, 34, 20), x: g.x + 232, y: g.y + (g.h - step * n) / 2 + step * (i + 0.5) }; }
        const step = g.w / n;
        const up = i % 2 === 0;
        return { when, up, ...fit(e.what, Math.min(360, step * (n > 3 ? 1.75 : 0.9)), g.h / 2 - 92, 31, 19), x: g.x + step * (i + 0.5), y: g.y + g.h / 2 };
      });
      for (const e of at) if (!g.tall) { const half = Math.max(...e.lines.map((l) => wide(l, sans(e.z)))) / 2; e.tx = clamp(e.x, g.x + half, g.x + g.w - half); } // the text stays on the page
      return { at };
    },
    draw(c, p, t, len, g) {
      const n = p.at.length;
      const start = (i) => beat(i, n, len, 0.05, 0.86);
      const [a, b] = [p.at[0], p.at[n - 1]];
      const now = p.at.findLastIndex((_, i) => t >= start(i));
      const next = now < 0 ? 0 : now + 1 < n ? mix(now, now + 1, ease((t - start(now)) / (start(now + 1) - start(now)))) : n - 1 + clamp((t - start(n - 1)) / 1.2) * 0.45;
      const k = clamp((next + 0.45) / (n - 0.1)) * ease(t / 0.6);
      const ends = g.tall ? [[a.x, a.y - 46], [a.x, b.y + 46]] : [[g.x, a.y], [g.x + g.w, a.y]];
      stroke(c, ends, { color: C.line, width: 5, alpha: ease(t / 0.6) });
      stroke(c, [ends[0], [mix(ends[0][0], ends[1][0], k), mix(ends[0][1], ends[1][1], k)]], { color: C.teal, width: 5 });
      p.at.forEach((e, i) => {
        const q = out((t - start(i)) / 0.6);
        const color = PALETTE[i % PALETTE.length];
        const on = i === now ? 1 : 0.72;
        dot(c, e.x, e.y, 13 + (i === now ? 3 : 0), color, q); dot(c, e.x, e.y, 5, C.back, q);
        if (g.tall) {
          lines(c, e.when.lines.slice(0, 1), e.x - 34, e.y + e.when.z * 0.34, { size: e.when.z, weight: 700, color, align: "right", alpha: q });
          lines(c, e.lines, e.x + 40 + (1 - q) * 24, e.y - ((e.lines.length - 1) * e.z * 1.24) / 2 + e.z * 0.34, { size: e.z, gap: 1.24, alpha: q * on });
        } else {
          const high = e.lines.length * e.z * 1.24;
          const y = e.up ? e.y - 78 - high + e.z : e.y + 98 + e.z * 0.2;
          stroke(c, [[e.x, e.y + (e.up ? -18 : 18)], [e.x, e.y + (e.up ? -26 : 26)]], { color, width: 3, alpha: q });
          lines(c, e.when.lines.slice(0, 1), e.tx, e.up ? e.y - 38 : e.y + 58, { size: e.when.z, weight: 700, color, align: "center", alpha: q });
          lines(c, e.lines, e.tx, y + (1 - q) * (e.up ? 14 : -14), { size: e.z, gap: 1.24, align: "center", alpha: q * on });
        }
      });
    },
  };
  S.bars = {
    prepare(s, g) {
      const n = s.bars.length;
      const most = Math.max(...s.bars.map((b) => b.value));
      const values = s.bars.map((b) => valueOf(b.value, s.unit));
      const room = Math.max(...values.map((v) => wide(v, sans(32, 700)))) + 26;
      const step = Math.min(g.tall ? 150 : 96, g.h / n);
      const side = g.tall ? 0 : Math.min(g.w * 0.34, Math.max(...s.bars.map((b) => wide(b.label, sans(30, 600)))) + 28);
      const top = g.y + (g.h - step * n) / 2;
      return { s, n, step, side, top, room, full: g.w - side - room, rows: s.bars.map((b, i) => ({ ...fit(b.label, g.tall ? g.w : side - 24, g.tall ? 40 : step - 14, 30, 17, 600, 1.12), k: b.value / most, value: b.value, y: top + step * i })) };
    },
    draw(c, p, t, len, g) {
      const from = g.x + p.side;
      const h = Math.min(g.tall ? 62 : 58, p.step * 0.62);
      p.rows.forEach((r, i) => {
        const start = beat(i, p.n, len, 0.05, 0.6);
        const q = out((t - start) / 0.5);
        const k = ease((t - start - 0.2) / 1.3);
        const color = PALETTE[(i + 1) % PALETTE.length];
        const y = r.y + (g.tall ? p.step - h - 14 : (p.step - h) / 2);
        if (g.tall) lines(c, r.lines.slice(0, 1), g.x, y - 14, { size: r.z, weight: 600, alpha: q }); else lines(c, r.lines, from - 24, y + h / 2 - ((r.lines.length - 1) * r.z * 1.12) / 2 + r.z * 0.34, { size: r.z, gap: 1.12, weight: 600, align: "right", alpha: q });
        const w = Math.max(6, p.full * r.k * k);
        box(c, from, y, w, h, [0, 10, 10, 0], { fill: color, alpha: q * 0.92 });
        put(c, valueOf(k >= 1 ? r.value : Number((r.value * k).toPrecision(2)), p.s.unit), from + w + 16, y + h / 2 + 11, { size: 32, weight: 700, alpha: q });
      });
      stroke(c, [[from, p.top - 6], [from, p.top - 6 + (p.step * p.n + 12) * ease(t / 0.8)]], { color: C.soft, width: 3 });
    },
  };
  // ---------- chemistry ----------
  const ATOM = { H: "ink", C: "soft", O: "coral", N: "sky", S: "gold", P: "rust", Cl: "lime", Na: "violet", K: "violet", Ca: "teal", Fe: "rust", Mg: "teal", Cu: "rust" };
  const atomColor = (e, list) => C[ATOM[e]] || PALETTE[list.indexOf(e) % PALETTE.length];
  /** One molecule, such as 6 CO₂, drawn from x. Returns its width. Without a canvas it only measures. */
  function molecule(c, m, x, y, z, list, alpha = 1) {
    const from = x;
    const text = (s, size, color, dy = 0, weight = 600) => { if (c) put(c, s, x, y + dy, { size, weight, color, alpha }); x += wide(s, sans(size, weight)); };
    if (m.word) { text(m.word, z * 0.72, C.gold); return x - from; }
    if (m.n > 1) { text(String(m.n), z, C.gold, 0, 700); x += z * 0.14; }
    for (const [s, kind, e] of m.parts) if (kind === "sub") text(s, z * 0.62, e ? atomColor(e, list) : C.ink, z * 0.2); else if (kind === "sup") text(s, z * 0.6, C.ink, -z * 0.38); else text(s, z, e ? atomColor(e, list) : C.ink);
    return x - from;
  }
  S.reaction = {
    prepare(s, g) {
      const list = s.atoms.map((a) => a.e);
      const width = (side, z) => side.reduce((t, m) => t + molecule(null, m, 0, 0, z, list), 0) + (side.length - 1) * z * 1.1;
      const n = s.atoms.length;
      let rows = [];
      let z = g.tall ? 66 : 70;
      const oneRow = () => width(s.left, z) + width(s.right, z) + z * 2.4 <= g.w;
      while (z > (g.tall ? 60 : 40) && !oneRow()) z -= 2;
      const single = oneRow() && !g.tall;
      if (!single) { z = 66; while (z > 22 && Math.max(width(s.left, z), width(s.right, z)) > g.w) z -= 2; }
      const high = n ? g.h * (g.tall ? 0.52 : single ? 0.4 : 0.56) : g.h;
      if (single) { const all = width(s.left, z) + width(s.right, z) + z * 2.4; const x = g.x + (g.w - all) / 2; const y = g.y + high * 0.5; rows = [{ side: s.left, x, y }, { side: s.right, x: x + width(s.left, z) + z * 2.4, y }]; } else { const y = g.y + high * 0.2; rows = [{ side: s.left, x: g.x + (g.w - width(s.left, z)) / 2, y }, { side: s.right, x: g.x + (g.w - width(s.right, z)) / 2, y: g.y + high * 0.78 }]; }
      for (const r of rows) { let x = r.x; r.at = r.side.map((m) => { const w = molecule(null, m, 0, 0, z, list); const one = { m, x, w }; x += w + z * 1.1; return one; }); }
      const top = g.y + high;
      const step = Math.min(g.tall ? 72 : 56, (g.h - high) / Math.max(1, n));
      return { s, z, rows, single, list, top, step, arrow: single ? [rows[1].x - z * 1.9, rows[0].y - z * 0.32, rows[1].x - z * 0.5, rows[0].y - z * 0.32] : [g.x + g.w / 2, rows[0].y + z * 0.62 + 34, g.x + g.w / 2, rows[1].y - z * 0.92] };
    },
    draw(c, p, t, len, g) {
      const { s, z, list } = p;
      const total = s.left.length + s.right.length;
      const until = s.atoms.length ? 0.5 : 0.85;
      let i = 0;
      p.rows.forEach((r, side) => r.at.forEach((o, j) => {
        const k = out((t - beat(i++, total, len, 0.03, until)) / 0.6);
        if (j) put(c, "+", o.x - z * 0.55, r.y, { size: z * 0.8, color: C.soft, align: "center", alpha: k });
        molecule(c, o.m, o.x, r.y + (1 - k) * 18, z, list, k);
        if (o.m.name) { const name = fit(o.m.name, Math.max(o.w + z * 0.9, 130), 54, 24, 15); lines(c, name.lines, o.x + o.w / 2, r.y + z * 0.62 + name.z * 0.5, { size: name.z, gap: 1.1, color: C.soft, align: "center", alpha: k }); }
        if (side && !j) { const [x1, y1, x2, y2] = p.arrow; arrow(c, x1, y1, mix(x1, x2, k), mix(y1, y2, k), { color: C.gold, width: 6, alpha: k }); }
      }));
      const n = s.atoms.length;
      const mid = g.x + g.w / 2;
      s.atoms.forEach((a, q) => { // the same atoms on both sides, one by one
        const start = beat(q, n, len, 0.54, 0.92);
        const k = clamp((t - start) / 1.1);
        if (k <= 0) return;
        const y = p.top + p.step * (q + 0.5);
        const color = atomColor(a.e, list);
        const show = Math.ceil(a.n * ease(k));
        const per = Math.min(a.n, g.tall ? 9 : 20); // more than that go on a second line
        const down = Math.min(3, Math.ceil(a.n / per));
        const gap = Math.min((p.step * (down > 1 ? 0.86 : 0.62)) / down, (g.w / 2 - 140) / per);
        const r = Math.min(p.step * 0.24, gap * 0.42);
        put(c, a.e, mid, y + 10, { size: 32, weight: 700, color, align: "center", alpha: out(k * 3) });
        for (const dir of [-1, 1]) {
          put(c, String(show), mid + dir * 62, y + 9, { size: 27, weight: 700, align: "center", alpha: out(k * 3) });
          for (let d = 0; d < Math.min(show, per * down); d++) dot(c, mid + dir * (100 + (d % per) * gap), y + (Math.floor(d / per) - (down - 1) / 2) * gap, r, color, 0.95);
        }
        if (k >= 1) put(c, "✓", mid + (g.tall ? g.w / 2 - 8 : g.w / 2 - 10), y + 9, { size: 26, weight: 700, color: C.lime, align: "center", alpha: out((t - start - 1.1) / 0.4) });
      });
    },
  };
  S.compare = {
    prepare(s, g) {
      const gap = g.tall ? 26 : 40;
      const w = g.tall ? g.w : (g.w - gap) / 2;
      const most = g.tall ? (g.h - gap) / 2 : g.h;
      const z = Math.min(...[s.left, s.right].map((x) => { let size = 36; while (size > 18 && x.points.reduce((t, p) => t + wrap(p, w - 90, sans(size)).length * size * 1.25 + 18, 0) > most - 110) size -= 1; return size; }));
      const h = Math.min(most, Math.max(...[s.left, s.right].map((x) => x.points.reduce((t, p) => t + wrap(p, w - 90, sans(z)).length * z * 1.25 + 18, 0))) + 116);
      const top = g.y + (g.h - (g.tall ? 2 * h + gap : h)) / 2;
      return { sides: [s.left, s.right].map((x, i) => ({ x: g.x + (g.tall ? 0 : i * (w + gap)), y: top + (g.tall ? i * (h + gap) : 0), name: fit(x.name, w - 60, 50, 38, 22, 700), rows: x.points.map((p) => wrap(p, w - 90, sans(z))) })), w, h, z };
    },
    draw(c, p, t, len) {
      const most = Math.max(...p.sides.map((x) => x.rows.length));
      p.sides.forEach((side, i) => {
        const color = [C.teal, C.gold][i];
        const k = out((t - i * 0.5) / 0.7);
        box(c, side.x, side.y + (1 - k) * 20, p.w, p.h, 20, { fill: C.back2, stroke: color, width: 3, alpha: k });
        lines(c, side.name.lines.slice(0, 1), side.x + 32, side.y + 56, { size: side.name.z, weight: 700, color, alpha: k });
        let y = side.y + 108;
        side.rows.forEach((row, r) => { const a = out((t - beat(r + i * 0.5, most, len, 0.12, 0.88)) / 0.6); dot(c, side.x + 42, y - p.z * 0.32, 6, color, a); lines(c, row, side.x + 62 + (1 - a) * 24, y, { size: p.z, gap: 1.25, alpha: a }); y += row.length * p.z * 1.25 + 18; });
      });
    },
  };
  S.formula = {
    prepare(s, g) {
      const n = s.letters.length;
      const l = set(M.parse(s.formula), g.w * 0.92, g.h * (n ? 0.4 : 0.7), n ? 92 : 104);
      const cols = !g.tall && n > 3 ? 2 : 1;
      const width = g.w / cols - 40;
      const rows = s.letters.map((x) => { const name = M.layout(M.read(x.letter), 40, measure); return { ...x, name, ...fit(x.means, width - Math.max(90, name.w + 34), 60, 30, 19) }; });
      const down = Math.ceil(n / cols);
      const rowH = Math.min(74, (g.h * 0.52) / Math.max(1, down));
      const side = Math.min(width, Math.max(0, ...rows.map((r) => 90 + wide(r.lines[0], sans(r.z)))));
      return { l, rows, cols, down, rowH, side, x: g.x + (g.w - l.w) / 2, y: g.y + (n ? g.h * 0.2 : g.h * 0.5) + (l.a - l.d) / 2 + 10 };
    },
    draw(c, p, t, len, g, colors) {
      const n = p.rows.length;
      const now = p.rows.findLastIndex((_, i) => t >= beat(i, n, len, 0.24, 0.86));
      const over = t > beat(n, n, len, 0.24, 0.86);
      const glow = now < 0 || over ? 0 : Math.min(out((t - beat(now, n, len, 0.24, 0.86)) / 0.5), 1);
      formula(c, p.l, p.x, p.y, { colors, come: t / 1.6, lit: now >= 0 && !over ? p.rows[now].id : null, glow });
      const top = g.y + g.h * 0.47;
      const left = p.cols === 1 ? g.x + (g.w - p.side) / 2 : g.x + 20;
      p.rows.forEach((r, i) => {
        const k = out((t - beat(i, n, len, 0.24, 0.86)) / 0.6);
        const x = left + Math.floor(i / p.down) * (g.w / p.cols);
        const y = top + (i % p.down) * p.rowH + 40;
        formula(c, r.name, x, y, { colors, alpha: k });
        lines(c, r.lines, x + Math.max(90, r.name.w + 34) - (1 - k) * 20, y - ((r.lines.length - 1) * r.z * 1.2) / 2, { size: r.z, gap: 1.2, alpha: k * (over || i === now ? 1 : 0.62) });
      });
    },
  };
  S.solve = {
    prepare(s, g) {
      const n = s.lines.length;
      const note = g.tall ? 0 : 250;
      const trees = s.lines.map((l) => M.parse(l.line));
      let z = g.tall ? 56 : 60;
      let set_;
      let total;
      const GAP = g.tall ? 62 : 34;
      for (;; z -= 2) {
        set_ = trees.map((t) => M.layout(t, z, measure));
        total = set_.reduce((t, l) => t + l.a + l.d + GAP, -GAP);
        const before = Math.max(...set_.map(equals));
        const after = Math.max(...set_.map((l) => l.w - equals(l)));
        if (z <= 24 || (total <= g.h && before + after <= g.w - note)) { const lined = before + after <= g.w - note; const block = Math.min(g.w, before + after + (note ? note + 40 : 0)); let y = g.y + (g.h - total) / 2 + (g.tall ? 20 : 0); const x = g.x + (g.w - block) / 2 + before; const rows = set_.map((l, i) => { const r = { l, x: lined ? x - equals(l) : g.x + (g.w - note - l.w) / 2, y: y + l.a, why: s.lines[i].why, ok: s.lines[i].ok }; y += l.a + l.d + GAP; return r; }); return { rows, side: Math.min(g.x + g.w - note, x + after + 50), z }; }
      }
    },
    draw(c, p, t, len, g, colors) {
      const n = p.rows.length;
      p.rows.forEach((r, i) => {
        const start = beat(i, n, len, 0.02, 0.88);
        if (t < start) return;
        const next = i + 1 < n ? clamp((t - beat(i + 1, n, len, 0.02, 0.88)) / 0.8) : 0;
        const alpha = mix(1, 0.6, next);
        if (!i) formula(c, r.l, r.x, r.y, { colors, come: t / 1.3, alpha }); else { const a = p.rows[i - 1]; const k = (t - start) / 1.2; if (k < 1) morph(c, a.l, a.x, a.y, r.l, r.x, r.y, k, colors, alpha); else formula(c, r.l, r.x, r.y, { colors, alpha }); }
        const k = out((t - start - 0.7) / 0.6);
        if (r.why) { const list = wrap(r.why, g.tall ? g.w - 60 : 216, sans(24)); const y = g.tall ? r.y - r.l.a - 16 - (list.length - 1) * 29 : r.y - ((list.length - 1) * 29) / 2 - p.z * 0.1; lines(c, list, g.tall ? g.x + g.w / 2 : p.side + 34, y, { size: 24, gap: 1.22, color: C.soft, align: g.tall ? "center" : "left", alpha: k * alpha }); }
        if (r.ok) put(c, "✓", g.tall ? Math.min(g.x + g.w - 20, r.x + r.l.w + 22) : p.side, r.y - p.z * 0.1, { size: 26, weight: 700, color: C.lime, alpha: k * alpha });
      });
    },
  };
  S.numbers = {
    prepare(s, g) {
      const tree = M.parse(s.formula);
      const given = Object.fromEntries(s.values.map((v) => [v.id, { v: v.plain, text: M.nice(v.plain) }]));
      const chips = s.values.map((v) => { const name = M.layout(M.read(v.letter), 32, measure); const text = `= ${valueOf(v.value, v.unit)}`; return { name, text, id: v.id, w: name.w + wide(text, sans(28, 600)) + 58 }; });
      const rows = [[]]; // chips side by side, on a new row when they don't fit
      let w = 0;
      for (const ch of chips) { if (w + ch.w > g.w && rows.at(-1).length) { rows.push([]); w = 0; } ch.row = rows.length - 1; rows.at(-1).push(ch); w += ch.w + 18; }
      for (const r of rows) { let x = g.x + (g.w - r.reduce((t, ch) => t + ch.w + 18, -18)) / 2; for (const ch of r) { ch.x = x; x += ch.w + 18; } }
      const top = g.y + rows.length * 66;
      const free = g.y + g.h - top - 92; // the answer's box
      const numbersIn = M.put(tree, given);
      let z = g.tall ? 74 : 70;
      let l;
      let n;
      do { z -= 2; l = set(tree, g.w * 0.86, 999, z); n = set(numbersIn, g.w * 0.94, 999, z); } while (z > 26 && l.a + l.d + n.a + n.d + 66 > free);
      const gap = (free - l.a - l.d - n.a - n.d) / 3;
      return { l, n, chips, y1: top + gap * 0.9 + l.a, y2: top + gap * 1.8 + l.a + l.d + n.a, y3: g.y + g.h - 30, name: M.layout(M.variable(...(([a, ...b]) => [a, b.join("_")])(s.find.split("_"))), 56, measure), answer: s.answer, unit: s.unit };
    },
    draw(c, p, t, len, g, colors) {
      const n = p.chips.length;
      formula(c, p.l, g.x + (g.w - p.l.w) / 2, p.y1, { colors, come: t / 1.3, alpha: mix(1, 0.55, clamp((t - len * 0.46) / 1.4)) });
      p.chips.forEach((ch, i) => { const k = out((t - beat(i, n, len, 0.14, 0.42)) / 0.5); const y = g.y + ch.row * 66; box(c, ch.x, y + (1 - k) * 12, ch.w, 52, 26, { fill: C.back2, stroke: colors[ch.id] || C.line, alpha: k }); formula(c, ch.name, ch.x + 22, y + 36 + (1 - k) * 12, { colors, alpha: k }); put(c, ch.text, ch.x + 32 + ch.name.w, y + 36 + (1 - k) * 12, { size: 28, weight: 600, alpha: k }); });
      const start = len * 0.46;
      if (t > start) morph(c, p.l, g.x + (g.w - p.l.w) / 2, p.y1, p.n, g.x + (g.w - p.n.w) / 2, p.y2, (t - start) / 1.6, colors);
      const from = len * 0.72;
      const k = out((t - from) / 0.6);
      if (k > 0) {
        const text = `= ${valueOf(p.answer * ease((t - from) / 1.4), p.unit)}`;
        const last = wide(`= ${valueOf(p.answer, p.unit)}`, sans(52, 700));
        const w = p.name.w + last + 84;
        const x = g.x + (g.w - w) / 2;
        box(c, x, p.y3 - 60, w, 88, 20, { fill: C.tint, stroke: C.gold, width: 4, alpha: k });
        formula(c, p.name, x + 32, p.y3, { colors, alpha: k });
        put(c, text, x + 48 + p.name.w, p.y3, { size: 52, weight: 700, alpha: k });
      }
    },
  };
  // ---------- graphs ----------
  const nameOf = (id) => { const [a, ...b] = String(id || "x").split("_"); return (M.GREEK[a] || a) + b.join(""); }; // "F_x" as Fx, "tau" as τ
  function plot(s, g, fs) {
    const N = 240;
    const xs = Array.from({ length: N + 1 }, (_, i) => s.from + ((s.to - s.from) * i) / N);
    const all = fs.flatMap((f) => xs.map(f)).filter(Number.isFinite).sort((a, b) => a - b);
    let [lo, hi] = [all[0], all.at(-1)];
    const [q1, q9] = [all[Math.floor(all.length * 0.04)], all[Math.floor(all.length * 0.96)]];
    if (hi - lo > (q9 - q1) * 8) { lo = q1 - (q9 - q1) * 0.4; hi = q9 + (q9 - q1) * 0.4; } // one spike shouldn't flatten the rest
    if (hi - lo < 1e-12) { lo -= 1; hi += 1; }
    if (lo > 0 && lo < (hi - lo) * 0.9) lo = 0;
    if (hi < 0 && -hi < (hi - lo) * 0.9) hi = 0;
    const pad = (hi - lo) * 0.09;
    if (lo !== 0) lo -= pad;
    if (hi !== 0) hi += pad;
    const a = { x: g.x + 88, y: g.y + 14, w: g.w - 116, h: g.h - 84 };
    const X = (x) => a.x + ((x - s.from) / (s.to - s.from)) * a.w;
    const Y = (y) => a.y + a.h - ((y - lo) / (hi - lo)) * a.h;
    return { a, X, Y, lo, hi, xs, tx: ticks(s.from, s.to, g.tall ? 5 : 8), ty: ticks(lo, hi, 6) };
  }
  function axes(c, p, s, k) {
    const { a, X, Y } = p;
    const zero = clamp(Y(0), a.y, a.y + a.h);
    const small = (v) => M.nice(v, 3);
    for (const v of p.tx) { stroke(c, [[X(v), a.y], [X(v), a.y + a.h]], { color: C.line, width: 1.2, alpha: k * 0.55 }); put(c, small(v), X(v), a.y + a.h + 30, { size: 21, color: C.soft, align: "center", alpha: k }); }
    for (const v of p.ty) { stroke(c, [[a.x, Y(v)], [a.x + a.w, Y(v)]], { color: C.line, width: 1.2, alpha: k * 0.55 }); put(c, small(v), a.x - 14, Y(v) + 7, { size: 21, color: C.soft, align: "right", alpha: k }); }
    stroke(c, [[a.x, zero], [a.x + a.w * k, zero]], { color: C.ink, width: 2.6, alpha: 0.85 });
    stroke(c, [[a.x, a.y + a.h], [a.x, a.y + a.h * (1 - k)]], { color: C.ink, width: 2.6, alpha: 0.85 });
    put(c, s.across || nameOf(s.x), a.x + a.w, a.y + a.h + 62, { size: 23, color: C.soft, align: "right", alpha: k });
    put(c, s.up || "y", a.x + 14, a.y + 16, { size: 23, color: C.soft, alpha: k });
  }
  function drawCurve(c, p, f, k, color, { width = 5, alpha = 1 } = {}) {
    const last = Math.floor(clamp(k) * (p.xs.length - 1));
    let piece = [];
    c.save(); c.beginPath(); c.rect(p.a.x - 2, p.a.y - 4, p.a.w + 6, p.a.h + 8); c.clip();
    for (let i = 0; i <= last; i++) { const y = f(p.xs[i]); const at = p.Y(y); if (!Number.isFinite(at) || Math.abs(at) > 1e5 || (piece.length && Math.abs(at - piece.at(-1)[1]) > p.a.h * 1.5)) { stroke(c, piece, { color, width, alpha }); piece = []; if (!Number.isFinite(at) || Math.abs(at) > 1e5) continue; } piece.push([p.X(p.xs[i]), at]); }
    stroke(c, piece, { color, width, alpha });
    c.restore();
    return piece.at(-1);
  }
  /** The curve's formula in a corner where the curve isn't. */
  function label(p, fs, l, g) {
    const w = l.w + 40;
    const h = l.a + l.d + 26;
    const spots = [[p.a.x + p.a.w - w - 8, p.a.y + 8], [p.a.x + p.a.w - w - 8, p.a.y + p.a.h - h - 14], [p.a.x + 60, p.a.y + 30], [p.a.x + (p.a.w - w) / 2, p.a.y + 8], [p.a.x + (p.a.w - w) / 2, p.a.y + p.a.h - h - 14]];
    const hits = ([x, y]) => fs.reduce((t, f) => t + p.xs.filter((v) => { const [px, py] = [p.X(v), p.Y(f(v))]; return px > x - 14 && px < x + w + 14 && py > y - 14 && py < y + h + 14; }).length, 0);
    const [x, y] = spots.map((s) => [s, hits(s)]).sort((a, b) => a[1] - b[1])[0][0];
    return { x, y, w, h };
  }
  /** Which letters count as 1 in this picture, and where the formula goes with that line under it. */
  function withOnes(s, l, place) {
    const list = Object.keys(s.env || {}).map((id) => `${nameOf(id)} = 1`);
    const note = list.length ? `with ${list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0]}` : "";
    return { note, spot: place(note ? { w: Math.max(l.w, wide(note, sans(20))), a: l.a, d: l.d + 30 } : l) };
  }
  S.graph = {
    prepare(s, g) {
      const tree = M.parse(s.formula);
      const f = (x) => M.value(tree, { ...s.env, [s.x]: x });
      const p = plot(s, g, [f]);
      const l = set({ k: "rel", signs: ["="], parts: [M.variable("y"), tree] }, g.w * 0.5, 110, 38);
      return { ...p, f, l, ...withOnes(s, l, (size) => label(p, [f], size, g)), s };
    },
    draw(c, p, t, len, g, colors) {
      const { s, f, X, Y } = p;
      axes(c, p, s, ease(t / 1));
      const show = s.show !== "draw";
      const head = drawCurve(c, p, f, ease((t - 0.7) / (show ? len * 0.38 : len * 0.6)), C.teal);
      const a = out((t - 0.9) / 0.6);
      box(c, p.spot.x, p.spot.y, p.spot.w, p.spot.h, 14, { fill: C.panel, alpha: a });
      formula(c, p.l, p.spot.x + 20, p.spot.y + 13 + p.l.a, { colors, alpha: a });
      put(c, p.note, p.spot.x + 20, p.spot.y + p.spot.h - 13, { size: 20, color: C.soft, alpha: a });
      const from = 0.7 + len * (show ? 0.38 : 0.6);
      if (head && t < from + 0.3) { dot(c, head[0], head[1], 16, C.teal, 0.25); dot(c, head[0], head[1], 7, C.ink); }
      if (!show || t < from) return;
      const k = ease((t - from) / (len * 0.34));
      const start = s.show === "slope" ? s.from + (s.to - s.from) * (s.at > (s.from + s.to) / 2 ? 0.92 : 0.06) : s.from;
      const x = mix(start, s.at, k);
      const y = f(x);
      const [px, py] = [X(x), Y(y)];
      if (s.show === "area") {
        c.save(); c.globalAlpha *= 0.32; c.fillStyle = C.gold; c.beginPath(); c.moveTo(X(s.from), Y(0));
        for (let i = 0; i <= 120; i++) { const v = mix(s.from, x, i / 120); const at = f(v); if (Number.isFinite(at)) c.lineTo(X(v), Y(at)); }
        c.lineTo(px, Y(0)); c.fill(); c.restore();
        drawCurve(c, p, f, 1, C.teal);
        tag(c, `area = ${M.nice(M.integral(f, s.from, x), 4)}`, px, py, p, C.gold);
      } else if (s.show === "slope") {
        const h = (s.to - s.from) * 1e-5;
        const m = (f(x + h) - f(x - h)) / (2 * h);
        const run_ = (s.to - s.from) * 0.17;
        c.save(); c.beginPath(); c.rect(p.a.x, p.a.y, p.a.w, p.a.h); c.clip();
        stroke(c, [[X(x - run_), Y(y - m * run_)], [X(x + run_), Y(y + m * run_)]], { color: C.gold, width: 5 });
        c.restore();
        dot(c, px, py, 9, C.ink);
        tag(c, `slope = ${M.nice(m, 3)}`, px, py, p, C.gold, m > 0);
      } else {
        stroke(c, [[px, py], [px, clamp(Y(0), p.a.y, p.a.y + p.a.h)]], { color: C.gold, width: 2.5, dash: [8, 8] });
        stroke(c, [[px, py], [p.a.x, py]], { color: C.gold, width: 2.5, dash: [8, 8] });
        dot(c, px, py, 18, C.gold, 0.25); dot(c, px, py, 9, C.gold);
        tag(c, `(${M.nice(x, 3)}, ${M.nice(y, 3)})`, px, py, p, C.gold, f(x + (s.to - s.from) * 0.02) > y);
      }
    },
  };
  /** A small label beside a point, kept inside the graph. */
  function tag(c, text, x, y, p, color, under = false) {
    const w = wide(text, sans(28, 700)) + 32;
    let bx = x + 24;
    if (bx + w > p.a.x + p.a.w) bx = x - w - 24;
    let by = under ? y + 26 : y - 66;
    const q = p.spot;
    if (q && bx < q.x + q.w + 8 && bx + w > q.x - 8 && by < q.y + q.h + 8 && by + 48 > q.y - 8) by = q.y > p.a.y + p.a.h / 2 ? q.y - 58 : q.y + q.h + 10;
    by = clamp(by, p.a.y + 6, p.a.y + p.a.h - 56);
    box(c, bx, by, w, 48, 12, { fill: C.panel, stroke: color });
    put(c, text, bx + 16, by + 34, { size: 28, weight: 700 });
  }
  S.change = {
    prepare(s, g) {
      const tree = M.parse(s.formula);
      const at = (v) => (x) => M.value(tree, { ...s.env, [s.x]: x, [s.letter]: v });
      const bar = 74;
      const p = plot(s, { ...g, h: g.h - bar }, [at(s.low), at(s.high), at((s.low + s.high) / 2)]);
      const l = set({ k: "rel", signs: ["="], parts: [M.variable("y"), tree] }, g.w * 0.5, 110, 38);
      const [a, ...b] = s.letter.split("_");
      return { ...p, at, l, ...withOnes(s, l, (size) => label(p, [at(s.low), at(s.high), at((s.low + s.high) / 2)], size, g)), s, name: M.layout(M.variable(a, b.join("_")), 38, measure), bar: g.y + g.h - 26 };
    },
    draw(c, p, t, len, g, colors) {
      const { s } = p;
      const color = colors[s.letter] || C.gold;
      axes(c, p, s, ease(t / 1));
      const come = ease((t - 0.7) / 1.4);
      const began = 2.3;
      // From small to large and back to the middle, while the voice talks.
      const k = clamp((t - began) / Math.max(1, len * 0.86 - began));
      const v = k < 0.68 ? mix(s.low, s.high, ease(k / 0.68)) : mix(s.high, (s.low + s.high) / 2, ease((k - 0.68) / 0.32));
      for (const [ghost, when] of [[s.low, 0], [s.high, 0.68]]) if (k > when) drawCurve(c, p, p.at(ghost), 1, C.soft, { width: 2.5, alpha: 0.5 * clamp((k - when) * 12) });
      drawCurve(c, p, p.at(v), come, C.teal);
      const a = out((t - 0.9) / 0.6);
      box(c, p.spot.x, p.spot.y, p.spot.w, p.spot.h, 14, { fill: C.panel, alpha: a });
      formula(c, p.l, p.spot.x + 20, p.spot.y + 13 + p.l.a, { colors, alpha: a });
      put(c, p.note, p.spot.x + 20, p.spot.y + p.spot.h - 13, { size: 20, color: C.soft, alpha: a });
      const [x1, x2] = [g.x + 150, g.x + g.w - 170];
      stroke(c, [[x1, p.bar], [x2, p.bar]], { color: C.line, width: 8, alpha: a });
      const x = mix(x1, x2, (v - s.low) / (s.high - s.low));
      stroke(c, [[x1, p.bar], [x, p.bar]], { color, width: 8, alpha: a });
      dot(c, x, p.bar, 15, color, a);
      formula(c, p.name, x1 - 40 - p.name.w, p.bar + 12, { colors, alpha: a });
      put(c, `= ${M.nice(v, 3)}`, x2 + 34, p.bar + 11, { size: 30, weight: 700, alpha: a });
    },
  };
  S.waves = {
    prepare(s, g) {
      const most = Math.max(...s.waves.map((w) => w.size));
      const r = g.tall ? Math.min(g.w * 0.3, (g.h - 76 - 40 * s.waves.length) / 4.2) : Math.min(g.h * 0.36, g.w * 0.2);
      const names = s.waves.map((w) => `${w.name}: ${valueOf(w.size, s.unit)} at ${M.nice(w.angle, 4)}°`);
      return { s, most, r, names, cx: g.tall ? g.x + g.w / 2 : g.x + r + 30, cy: g.tall ? g.y + r + 10 : g.y + g.h * 0.39, gx: g.tall ? g.x + 20 : g.x + 2 * r + 110, gw: g.tall ? g.w - 40 : g.w - 2 * r - 130, gy: g.tall ? g.y + 3 * r + 56 : g.y + g.h * 0.39 };
    },
    draw(c, p, t, len, g) {
      const { s, r, cx, cy, gx, gy, gw } = p;
      const k = ease(t / 1);
      const spin = Math.max(0, t - 1) * Math.PI * 0.7; // about a third of a turn each second
      const colors = [C.gold, C.teal, C.coral];
      for (const f of [0.5, 1]) { c.save(); c.globalAlpha = 0.6 * k; c.strokeStyle = C.line; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, r * f, 0, Math.PI * 2 * k); c.stroke(); c.restore(); }
      stroke(c, [[cx - r * 1.1, cy], [cx + r * 1.1, cy]], { color: C.line, width: 2, alpha: k }); stroke(c, [[cx, cy - r * 1.1], [cx, cy + r * 1.1]], { color: C.line, width: 2, alpha: k });
      stroke(c, [[gx, gy], [gx + gw * k, gy]], { color: C.soft, width: 2 });
      const shown = Math.PI * 5; // two and a half turns fit on the paper
      s.waves.forEach((w, i) => {
        const a = out((t - 0.4 - i * 0.9) / 0.7);
        if (a <= 0) return;
        const size = (w.size / p.most) * r * a;
        const angle = (w.angle * Math.PI) / 180 + spin;
        const tip = [cx + size * Math.cos(angle), cy - size * Math.sin(angle)];
        const pts = [];
        for (let q = 0; q <= 160; q++) { const back = (q / 160) * Math.min(shown, spin); pts.push([gx + (back / shown) * gw, gy - size * Math.sin(angle - back)]); }
        stroke(c, pts, { color: colors[i], width: 4.5 });
        arrow(c, cx, cy, tip[0], tip[1], { color: colors[i], width: 7, head: 3.4 });
        if (!g.tall) stroke(c, [tip, [gx, gy - size * Math.sin(angle)]], { color: colors[i], width: 1.8, alpha: 0.5, dash: [6, 8] });
        dot(c, gx, gy - size * Math.sin(angle), 7, colors[i]);
        const y = g.y + g.h - 14 - (s.waves.length - 1 - i) * 40;
        const x = g.tall ? g.x + 20 : gx;
        dot(c, x + 10, y - 9, 9, colors[i], a);
        put(c, p.names[i], x + 34, y, { size: 27, weight: 600, alpha: a });
      });
      if (s.waves.length > 1 && t > len * 0.5) { // the angle between the first two arrows
        const a = out((t - len * 0.5) / 0.6);
        const [w1, w2] = s.waves.map((w) => (w.angle * Math.PI) / 180 + spin);
        const gap = Math.atan2(Math.sin(w1 - w2), Math.cos(w1 - w2));
        c.save(); c.globalAlpha = a; c.strokeStyle = C.ink; c.lineWidth = 4; c.beginPath(); c.arc(cx, cy, r * 0.34, -w1, -w1 + gap, gap < 0); c.stroke(); c.restore();
        const mid = w1 - gap / 2;
        if (Math.abs(gap) > 0.02) put(c, `${M.nice((Math.abs(gap) * 180) / Math.PI, 4)}°`, cx + Math.cos(mid) * r * 1.16, cy - Math.sin(mid) * r * 1.16 + 9, { size: 26, weight: 700, align: "center", alpha: a });
      }
    },
  };
  // ---------- arrows and grids ----------
  function plane(g, reach) {
    const unit = Math.min(g.w, g.h) / (2 * reach);
    const [ox, oy] = [g.x + g.w / 2, g.y + g.h / 2];
    return { unit, ox, oy, X: (x) => ox + x * unit, Y: (y) => oy - y * unit, nx: Math.ceil(g.w / 2 / unit), ny: Math.ceil(g.h / 2 / unit) };
  }
  S.vectors = {
    prepare(s, g) {
      let [x, y] = [0, 0];
      const ends = s.vectors.flatMap((v) => { x += v.x; y += v.y; return [[v.x, v.y], ...(s.show === "add" ? [[x, y]] : [])]; });
      const [lx, hx] = [Math.min(0, ...ends.map((e) => e[0])), Math.max(0, ...ends.map((e) => e[0]))];
      const [ly, hy] = [Math.min(0, ...ends.map((e) => e[1])), Math.max(0, ...ends.map((e) => e[1]))];
      const unit = Math.min((g.w - 260) / (hx - lx || 1), (g.h - 110) / (hy - ly || 1));
      const ox = g.x + g.w / 2 - ((lx + hx) / 2) * unit;
      const oy = g.y + g.h / 2 + ((ly + hy) / 2) * unit;
      return { s, unit, ox, oy, step: ticks(0, Math.max(hx - lx, hy - ly), 6)[1] || 1, sum: [x, y] };
    },
    draw(c, p, t, len, g) {
      const { s, ox, oy, unit } = p;
      const X = (x) => ox + x * unit;
      const Y = (y) => oy - y * unit;
      const k = ease(t / 1);
      c.save(); c.beginPath(); c.rect(g.x, g.y, g.w, g.h); c.clip();
      for (let v = -60; v <= 60; v++) { const [x, y] = [X(v * p.step), Y(v * p.step)]; if (x > g.x && x < g.x + g.w) stroke(c, [[x, g.y], [x, g.y + g.h]], { color: v ? C.line : C.soft, width: v ? 1.3 : 2.4, alpha: k * (v ? 0.6 : 0.8) }); if (y > g.y && y < g.y + g.h) stroke(c, [[g.x, y], [g.x + g.w, y]], { color: v ? C.line : C.soft, width: v ? 1.3 : 2.4, alpha: k * (v ? 0.6 : 0.8) }); }
      c.restore();
      const n = s.vectors.length;
      const move = s.show === "add" ? ease((t - len * 0.45) / (len * 0.18)) : 0;
      let [sx, sy] = [0, 0];
      const all = [[0, 0]];
      { let [x, y] = [0, 0]; for (const v of s.vectors) { all.push([x * move + v.x, y * move + v.y]); x += v.x; y += v.y; } }
      const middle = [X(all.reduce((q, e) => q + e[0], 0) / all.length), Y(all.reduce((q, e) => q + e[1], 0) / all.length)];
      const name = (text, x1, y1, x2, y2, color, a) => { // on the side away from the other arrows
        const [mx, my] = [(x1 + x2) / 2, (y1 + y2) / 2];
        const d = Math.hypot(x2 - x1, y2 - y1) || 1;
        const w = wide(text, sans(27, 700));
        let [nx, ny] = [(y2 - y1) / d, -(x2 - x1) / d];
        if (nx * (mx - middle[0]) + ny * (my - middle[1]) < 0) { nx = -nx; ny = -ny; }
        const far = Math.abs(nx) * (w / 2) + Math.abs(ny) * 14 + 20;
        const [x, y] = [clamp(mx + nx * far, g.x + w / 2, g.x + g.w - w / 2), clamp(my + ny * far + 9, g.y + 28, g.y + g.h - 6)];
        box(c, x - w / 2 - 6, y - 25, w + 12, 33, 8, { fill: C.panel, alpha: a });
        put(c, text, x, y, { size: 27, weight: 700, color, align: "center", alpha: a });
      };
      s.vectors.forEach((v, i) => {
        const a = out((t - beat(i, n, len, 0.08, 0.42)) / 0.7);
        const [x0, y0] = [sx * move, sy * move];
        const color = [C.gold, C.teal, C.sky][i];
        arrow(c, X(x0), Y(y0), X(x0 + v.x * a), Y(y0 + v.y * a), { color, width: 8, alpha: a, head: 3.4 });
        name(`${v.name || "v"} (${M.nice(v.x, 3)}, ${M.nice(v.y, 3)})`, X(x0), Y(y0), X(x0 + v.x), Y(y0 + v.y), color, a);
        sx += v.x; sy += v.y;
      });
      if (s.show === "add") {
        const a = ease((t - len * 0.66) / 0.9);
        arrow(c, X(0), Y(0), X(sx * a), Y(sy * a), { color: C.coral, width: 9, alpha: a, head: 3.4 });
        if (a > 0) name(`sum (${M.nice(sx, 3)}, ${M.nice(sy, 3)}): ${valueOf(Number(Math.hypot(sx, sy).toPrecision(4)), s.unit)}`, X(sx), Y(sy), X(0), Y(0), C.coral, a);
      }
    },
  };
  S.matrix = {
    prepare(s, g) { const most = Math.max(1.6, Math.hypot(s.a, s.c), Math.hypot(s.b, s.d)); return { s, ...plane(g, most * 1.45) }; },
    draw(c, p, t, len, g) {
      const { s, X, Y } = p;
      const k = ease((t - len * 0.3) / (len * 0.38));
      const [a, b, cc, d] = [mix(1, s.a, k), mix(0, s.b, k), mix(0, s.c, k), mix(1, s.d, k)];
      const at = (x, y) => [X(a * x + b * y), Y(cc * x + d * y)];
      const come = ease(t / 1);
      c.save(); c.beginPath(); c.rect(g.x, g.y, g.w, g.h); c.clip();
      const n = Math.max(p.nx, p.ny) + 6;
      for (let v = -n; v <= n; v++) { stroke(c, [[X(v), g.y], [X(v), g.y + g.h]], { color: C.line, width: 1, alpha: 0.35 * come }); stroke(c, [[g.x, Y(v)], [g.x + g.w, Y(v)]], { color: C.line, width: 1, alpha: 0.35 * come }); }
      for (let v = -n; v <= n; v++) { stroke(c, [at(v, -n), at(v, n)], { color: v ? C.teal : C.ink, width: v ? 1.8 : 3, alpha: come * (v ? 0.55 : 0.9) }); stroke(c, [at(-n, v), at(n, v)], { color: v ? C.teal : C.ink, width: v ? 1.8 : 3, alpha: come * (v ? 0.55 : 0.9) }); }
      const show = out((t - 0.9) / 0.7);
      c.save(); c.globalAlpha = 0.3 * show; c.fillStyle = C.gold; c.beginPath(); [[0, 0], [1, 0], [1, 1], [0, 1]].forEach((q, i) => (i ? c.lineTo(...at(...q)) : c.moveTo(...at(...q)))); c.fill(); c.restore();
      arrow(c, ...at(0, 0), ...at(show, 0), { color: C.gold, width: 8, alpha: show }); arrow(c, ...at(0, 0), ...at(0, show), { color: C.coral, width: 8, alpha: show });
      c.restore();
      const cell = (v) => M.nice(Number(v.toFixed(2)), 3);
      const [bx, by, bw, bh] = [g.x + 6, g.y + 6, 230, 128];
      box(c, bx, by, bw, bh, 16, { fill: C.panel, stroke: C.line, alpha: show });
      [[a, b], [cc, d]].forEach((row, i) => row.forEach((v, j) => put(c, cell(v), bx + 68 + j * 96, by + 52 + i * 48, { size: 34, weight: 700, color: [C.gold, C.coral][j], align: "center", alpha: show })));
      for (const [x, dir] of [[bx + 22, 1], [bx + bw - 22, -1]]) stroke(c, [[x + 10 * dir, by + 16], [x, by + 16], [x, by + bh - 16], [x + 10 * dir, by + bh - 16]], { color: C.soft, width: 3, alpha: show });
      const area = `area × ${M.nice(Number(Math.abs(a * d - b * cc).toFixed(2)), 3)}`;
      if (k > 0) { const w = wide(area, sans(28, 700)) + 36; box(c, bx, by + bh + 14, w, 50, 14, { fill: C.panel, stroke: C.gold }); put(c, area, bx + 18, by + bh + 49, { size: 28, weight: 700 }); }
    },
  };
  // ---------- rows of numbers ----------
  S.sort = {
    prepare(s, g) {
      const frames = run(s.how, s.values, s.target);
      const n = s.values.length;
      const gap = 14;
      const w = Math.min(g.tall ? 96 : 118, (g.w - gap * (n - 1)) / n);
      return { frames, n, w, gap, x: g.x + (g.w - (n * w + (n - 1) * gap)) / 2, y: g.y + g.h * 0.36, search: /search/.test(s.how), target: s.target, how: s.how };
    },
    draw(c, p, t, len, g) {
      const span = (len * 0.94 - 1) / p.frames.length;
      const at = clamp((t - 0.8) / span, 0, p.frames.length - 0.001);
      const i = Math.floor(at);
      const [f, before] = [p.frames[i], p.frames[Math.max(0, i - 1)]];
      const k = ease((at - i) / Math.min(1, 0.55 / span));
      const come = out(t / 0.8);
      // Equal numbers keep their order, so each box knows where it came from.
      const used = new Set();
      f.a.forEach((v, j) => {
        let was = before.a[j] === v && !used.has(j) ? j : before.a.findIndex((u, q) => u === v && !used.has(q));
        if (was < 0) was = j;
        used.add(was);
        const x = mix(p.x + was * (p.w + p.gap), p.x + j * (p.w + p.gap), k);
        const lift = was !== j ? Math.sin(k * Math.PI) * 52 * (was < j ? -1 : 1) : 0;
        const out_ = f.lo !== undefined && (j < f.lo || j > f.hi);
        const hot = f.hot.includes(j);
        const color = f.pivot === j ? C.gold : f.done.has(j) ? C.lime : f.split !== undefined && !out_ ? (j < f.split ? C.teal : C.coral) : hot ? C.sky : C.line;
        const a = come * (out_ && !f.done.has(j) ? 0.28 : 1);
        box(c, x, p.y + lift, p.w, p.w, 16, { fill: C.back2, stroke: color, width: color === C.line ? 2.5 : 5, alpha: a });
        put(c, String(v), x + p.w / 2, p.y + lift + p.w * 0.64, { size: p.w * (String(v).length > 2 ? 0.34 : 0.42), weight: 700, align: "center", color: color === C.line ? C.ink : color, alpha: a });
      });
      put(c, p.how, g.x + g.w / 2, p.y - 70, { size: 26, color: C.soft, align: "center", alpha: come });
      const note = fit(f.note || before.note || "", g.w - 60, 100, 36, 22, 600);
      lines(c, note.lines, g.x + g.w / 2, p.y + p.w + 104, { size: note.z, weight: 600, align: "center", alpha: come });
      if (i) put(c, `Step ${i} of ${p.frames.length - 1}`, g.x + g.w / 2, p.y + p.w + 104 + note.lines.length * note.z * 1.28 + 16, { size: 22, color: C.soft, align: "center", alpha: come });
    },
  };
  S.binary = {
    prepare(s, g) { const w = Math.min(118, (g.w - 7 * 12) / 8); return { s, w, x: g.x + (g.w - (8 * w + 7 * 12)) / 2, y: g.y + g.h * 0.24 }; },
    draw(c, p, t, len, g) {
      const n = p.s.number;
      let left = n;
      const come = out(t / 0.8);
      const now = clamp(Math.floor((t - len * 0.12) / ((len * 0.62) / 8)), -1, 8);
      for (let i = 0; i < 8; i++) {
        const place = 2 ** (7 - i);
        const bit = (n >> (7 - i)) & 1;
        const k = out((t - len * 0.12 - i * ((len * 0.62) / 8)) / 0.4);
        const x = p.x + i * (p.w + 12);
        if (i <= now && bit) left -= place;
        put(c, String(place), x + p.w / 2, p.y - 18, { size: 26, color: bit && k > 0 ? C.gold : C.soft, align: "center", alpha: come, weight: bit && k > 0 ? 700 : 400 });
        box(c, x, p.y, p.w, p.w * 1.1, 14, { fill: bit && k > 0 ? C.tint : C.back2, stroke: i === now ? C.sky : bit && k > 0 ? C.gold : C.line, width: i === now ? 5 : 3, alpha: come });
        put(c, String(bit), x + p.w / 2, p.y + p.w * 0.76, { size: p.w * 0.58, weight: 700, color: bit ? C.gold : C.soft, align: "center", alpha: k });
      }
      const y = p.y + p.w * 1.1;
      const uses_ = Array.from({ length: 8 }, (_, i) => 2 ** (7 - i)).filter((v, i) => (n & v) && i <= now);
      put(c, `${uses_.join(" + ") || "0"}${left > 0 ? `, still ${left} to go` : ` = ${n}`}`, g.x + g.w / 2, y + 76, { size: 38, weight: 600, align: "center", alpha: come });
      const k = out((t - len * 0.8) / 0.6);
      put(c, `${n} = ${n.toString(2).padStart(8, "0").replace(/(....)/, "$1 ")} = 0x${n.toString(16).toUpperCase().padStart(2, "0")}`, g.x + g.w / 2, y + 156, { size: g.tall ? 40 : 46, weight: 700, color: C.gold, align: "center", alpha: k });
    },
  };
  // ---------- circuits ----------
  function part(c, kind, x, y, w, { up = false, color = C.ink, on = 0, alpha = 1 } = {}) {
    c.save(); c.translate(x, y); if (up) c.rotate(Math.PI / 2); c.globalAlpha *= clamp(alpha);
    const h = w / 2;
    const line = (pts, width = 4.5) => stroke(c, pts, { color, width });
    if (kind === "resistor") { const z = w * 0.8; const s = (w - z) / 2; line([[-h, 0], [-h + s, 0], ...Array.from({ length: 6 }, (_, i) => [-h + s + (z * (i + 0.5)) / 6, i % 2 ? 17 : -17]), [h - s, 0], [h, 0]]); } else if (kind === "capacitor") { line([[-h, 0], [-9, 0]]); line([[9, 0], [h, 0]]); line([[-9, -28], [-9, 28]], 6); line([[9, -28], [9, 28]], 6); } else if (kind === "inductor") { line([[-h, 0], [-h + 8, 0]]); line([[h - 8, 0], [h, 0]]); const q = (w - 16) / 4; c.strokeStyle = color; c.lineWidth = 4.5; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(-h + 8 + q * (i + 0.5), 0, q / 2, Math.PI, 0); c.stroke(); } } else if (kind === "LED") { line([[-h, 0], [-18, 0]]); line([[18, 0], [h, 0]]); c.fillStyle = on ? C.coral : "transparent"; c.strokeStyle = color; c.lineWidth = 4.5; c.lineJoin = "round"; c.beginPath(); c.moveTo(-18, -20); c.lineTo(18, 0); c.lineTo(-18, 20); c.closePath(); c.fill(); c.stroke(); line([[18, -20], [18, 20]]); if (on) for (const d of [0, 14]) arrow(c, 2 + d, -24, 14 + d, -42, { color: C.coral, width: 3, alpha: 0.5 + 0.5 * on }); } else if (kind === "lamp") { line([[-h, 0], [-24, 0]]); line([[24, 0], [h, 0]]); if (on) dot(c, 0, 0, 40, C.gold, 0.22 * on); c.strokeStyle = color; c.lineWidth = 4.5; c.beginPath(); c.arc(0, 0, 24, 0, 7); c.stroke(); line([[-17, -17], [17, 17]]); line([[-17, 17], [17, -17]]); } else if (kind === "switch") { line([[-h, 0], [-26, 0]]); line([[26, 0], [h, 0]]); dot(c, -26, 0, 6, color); dot(c, 26, 0, 6, color); line([[-26, 0], [mix(20, 26, on), mix(-30, 0, on)]]); }
    c.restore();
  }
  S.circuit = {
    prepare(s, g) {
      const n = s.parts.length;
      const [x1, x2] = g.tall ? [g.x + 90, g.x + g.w - 110] : [g.x + 170, g.x + g.w - 190];
      const [y1, y2] = g.tall ? [g.y + 80, g.y + g.h - 130] : [g.y + 70, g.y + g.h - 96];
      const parts = [];
      const loops = [];
      if (s.joined === "series") {
        // Up to two on top, then one on the right, then one at the bottom.
        const spots = n === 1 ? [["right", 0.5]] : n === 2 ? [["top", 0.5], ["right", 0.5]] : n === 3 ? [["top", 0.28], ["top", 0.74], ["right", 0.5]] : [["top", 0.28], ["top", 0.74], ["right", 0.5], ["bottom", 0.5]];
        s.parts.forEach((p, i) => { const [side, f] = spots[i]; parts.push({ ...p, side, x: side === "right" ? x2 : mix(x1, x2, f), y: side === "top" ? y1 : side === "bottom" ? y2 : mix(y1, y2, f), up: side === "right" }); });
        loops.push({ points: [[x1, y2], [x1, y1], [x2, y1], [x2, y2], [x1, y2]], share: 1 });
      } else {
        const by = (y1 + y2) / 2;
        const amps = s.parts.map((p) => p.amps || 1);
        const total = amps.reduce((a, b) => a + b, 0);
        const xs = s.parts.map((_, i) => (n === 1 ? x2 : mix(x1 + (x2 - x1) * (g.tall ? 0.28 : 0.36), x2, i / (n - 1))));
        const share = (a) => Math.max(0.1, a / total);
        s.parts.forEach((p, i) => { parts.push({ ...p, side: "right", x: xs[i], y: by, up: true }); loops.push({ points: [[xs[i], y1], [xs[i], y2]], share: share(amps[i]) }); });
        // Each piece of wire carries what the parts behind it need.
        for (let i = 0; i < n; i++) { const rest = share(amps.slice(i).reduce((a, b) => a + b, 0)); const from = i ? xs[i - 1] : x1; loops.push({ points: [[from, y1], [xs[i], y1]], share: rest }, { points: [[xs[i], y2], [from, y2]], share: rest }); }
        loops.push({ points: [[x1, y2], [x1, y1]], share: 1 });
      }
      const holes = [...parts.map((q) => [q.x, q.y, 56]), [x1, (y1 + y2) / 2, 16]];
      const wires = loops.map((l) => l.points.slice(1).map((b, i) => { // the wire without the places where parts sit
        const a = l.points[i];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const cuts = holes.map(([x, y, r]) => { const at = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / long; return Math.abs((x - a[0]) * (b[1] - a[1]) - (y - a[1]) * (b[0] - a[0])) / long < 3 && at > -r && at < long + r ? [at - r, at + r] : null; }).filter(Boolean).sort((q, w) => q[0] - w[0]);
        const bits = [];
        let at = 0;
        for (const [q, w] of cuts) { if (q > at) bits.push([at, q]); at = Math.max(at, w); }
        if (at < long) bits.push([at, long]);
        return { a, b, long, bits };
      }));
      return { s, parts, loops, wires, x1, x2, y1, y2 };
    },
    draw(c, p, t, len, g) {
      const { s, x1, y1, y2 } = p;
      const k = ease(t / 1.2);
      for (const pieces of p.wires) {
        let left = k * pieces.reduce((q, w) => q + w.long, 0);
        for (const w of pieces) { const on = (d) => [mix(w.a[0], w.b[0], d / w.long), mix(w.a[1], w.b[1], d / w.long)]; for (const [from, to] of w.bits) if (from < left) stroke(c, [on(from), on(Math.min(to, left))], { color: C.soft, width: 4.5 }); left -= w.long; }
      }
      const flow = out((t - len * 0.3) / 0.8);
      const blocked = s.tau && p.parts.some((q) => q.kind === "capacitor");
      if (flow > 0) for (const l of p.loops) { // the charges, going round
        const long = l.points.slice(1).map((q, i) => Math.hypot(q[0] - l.points[i][0], q[1] - l.points[i][1]));
        const all = long.reduce((a, b) => a + b, 0);
        const gone = t - len * 0.3;
        const run_ = blocked ? 330 * 1.6 * (1 - Math.exp(-gone / 1.6)) : (s.joined === "series" ? 130 : 210) * l.share * gone; // a filling capacitor slows them down
        const step = all / Math.max(1, Math.round(all / 56));
        for (let d = run_ % step; d < all; d += step) {
          let at = d;
          let i = 0;
          while (i < long.length - 1 && at > long[i]) at -= long[i++];
          const [x, y] = [mix(l.points[i][0], l.points[i + 1][0], at / long[i]), mix(l.points[i][1], l.points[i + 1][1], at / long[i])];
          if (Math.hypot(x - x1, y - (y1 + y2) / 2) < 24 || p.parts.some((q) => q.kind === "capacitor" && Math.hypot(x - q.x, y - q.y) < 26)) continue; // nothing jumps the gap
          dot(c, x, y, 7, C.gold, flow * (blocked ? 0.35 + 0.65 * Math.exp(-gone / 2.2) : 1));
        }
      }
      const by = (y1 + y2) / 2; // the battery
      stroke(c, [[x1 - 36, by - 14], [x1 + 36, by - 14]], { color: C.teal, width: 5, alpha: k }); stroke(c, [[x1 - 18, by + 14], [x1 + 18, by + 14]], { color: C.teal, width: 9, alpha: k });
      put(c, "+", x1 + 30, by - 28, { size: 26, weight: 700, color: C.teal, alpha: k });
      put(c, valueOf(s.volts, "V"), x1 - 50, by + 10, { size: 32, weight: 700, color: C.teal, align: "right", alpha: k });
      p.parts.forEach((q, i) => {
        const a = out((t - 0.9 - i * 0.35) / 0.6);
        const color = PALETTE[(i + 2) % PALETTE.length];
        part(c, q.kind, q.x, q.y, 112, { up: q.up, color, on: flow, alpha: a });
        const text = `${q.name}${q.value ? ` = ${valueOf(q.value, q.unit)}` : ""}`;
        const result = q.volts ? (s.joined === "series" ? valueOf(q.volts, "V") : valueOf(q.amps, "A")) : "";
        const r = out((t - len * 0.66 - i * 0.3) / 0.6);
        const pos = q.side === "top" ? [q.x, q.y - 40, "center", q.x, q.y + 62] : q.side === "bottom" ? [q.x, q.y + 62, "center", q.x, q.y - 34] : [q.x + 44, q.y + 2, "left", q.x + 44, q.y + 40];
        const crowded = q.side === "right" && (g.tall || (s.joined === "parallel" && s.parts.length > 2)); // no room beside it
        const small = crowded ? 23 : 28;
        const beside = q.x + ({ lamp: 46, capacitor: 40, LED: 38 }[q.kind] || 32);
        if (crowded) { put(c, q.name, beside, q.y - 12, { size: small, weight: 700, color, alpha: a }); if (q.value) put(c, valueOf(q.value, q.unit), beside, q.y + 18, { size: small, alpha: a }); put(c, result, beside, q.y + 48, { size: small, weight: 700, color: C.gold, alpha: r }); } else { put(c, text, pos[0], pos[1], { size: small, weight: 600, color, align: pos[2], alpha: a }); put(c, result, pos[3], pos[4], { size: small, weight: 700, color: C.gold, align: pos[2], alpha: r }); }
      });
      const done = s.amps ? `${s.joined === "series" ? "Current" : "Total current"} = ${valueOf(Number(s.amps.toPrecision(3)), "A")}` : s.tau ? `Time constant = ${valueOf(Number(s.tau.toPrecision(3)), "s")}` : "";
      const r = out((t - len * 0.6) / 0.7);
      if (done && r > 0) { const w = wide(done, sans(32, 700)) + 48; const x = g.x + (g.w - w) / 2; const y = g.tall ? g.y + g.h - 60 : s.joined === "parallel" ? y2 + 22 : (y1 + y2) / 2 - 30; box(c, x, y, w, 62, 16, { fill: C.panel, stroke: C.gold, width: 3, alpha: r }); put(c, done, x + 24, y + 42, { size: 32, weight: 700, alpha: r }); }
    },
  };

  // ---------- the whole lesson ----------
  const KIND = { points: "THE IDEA", timeline: "ON A TIMELINE", bars: "SIDE BY SIDE", reaction: "THE REACTION", steps: "STEP BY STEP", compare: "SIDE BY SIDE", formula: "THE FORMULA", solve: "SOLVE IT", numbers: "WITH NUMBERS", graph: "THE GRAPH", change: "WHAT IF", waves: "WAVES", circuit: "THE CIRCUIT", vectors: "ARROWS", matrix: "MOVING SPACE", sort: "WATCH IT RUN", binary: "BITS", end: "REMEMBER" };
  /** A lesson ready to draw: the title, the scenes, and what to remember. `say` is what the voice reads for each. */
  function lesson(d) {
    const list = [{ picture: "title", title: d.title, question: d.question, say: [d.title, d.question].filter(Boolean).map((x) => x.replace(/([^.!?])$/, "$1.")).join(" ") }, ...d.scenes];
    if (d.remember.length) list.push({ picture: "end", heading: "What to remember", points: d.remember, say: `Remember. ${d.remember.map((r) => r.replace(/([^.!?])$/, "$1.")).join(" ")}` });
    // The same letter has the same color in the whole lesson.
    const letters = [];
    const add = (id) => { if (id && !letters.includes(id) && !/^(pi|e|j)$/.test(id)) letters.push(id); };
    for (const s of d.scenes) for (const t of [s.formula, ...(s.lines || []).map((l) => l.line)]) { const tree = t && M.read(t); if (tree) for (const n of JSON.stringify(tree).matchAll(/"id":"([^"]+)"/g)) add(n[1]); }
    return { scenes: list, letters, look: "night", cache: new Map() };
  }
  const SIZE = { wide: [1280, 720], tall: [720, 1280] };
  function stageOf(shape, scene) {
    const [W, H] = SIZE[shape];
    const tall = shape === "tall";
    const head = tall ? 270 : 158;
    return { tall, W, H, x: tall ? 44 : 84, y: head, w: W - (tall ? 88 : 168), h: H - head - (tall ? 270 : 116), scene };
  }
  function title(c, s, t, len, g) {
    const { W, H, tall } = g;
    // Two waves drift behind the words.
    for (const [i, color] of [C.teal, C.gold].entries()) { const pts = []; for (let x = -20; x <= W + 20; x += 8) pts.push([x, H * (tall ? 0.76 : 0.8) + Math.sin(x / (120 - i * 34) + t * (0.9 + i * 0.5)) * (34 - i * 10)]); stroke(c, pts, { color, width: 4, alpha: 0.5 * out(t / 1.2) }); }
    const name = fit(s.title, W - (tall ? 100 : 220), H * 0.34, tall ? 74 : 82, 34, 700, 1.14);
    const q = fit(s.question || "", W - (tall ? 100 : 260), H * 0.2, tall ? 40 : 38, 22);
    const top = H * (tall ? 0.34 : 0.36) - ((name.lines.length - 1) * name.z * 1.14) / 2;
    const x = tall ? 50 : 110;
    name.lines.forEach((l, i) => { const k = out((t - 0.1 - i * 0.15) / 0.8); put(c, l, x, top + i * name.z * 1.14 + (1 - k) * 26, { size: name.z, weight: 700, alpha: k }); });
    const under = top + (name.lines.length - 1) * name.z * 1.14 + 40;
    c.fillStyle = C.gold; c.fillRect(x, under, 130 * ease((t - 0.5) / 0.7), 7);
    const k = out((t - Math.min(1.6, len * 0.35)) / 0.8);
    lines(c, q.lines, x, under + 40 + q.z, { size: q.z, color: C.sub, alpha: k });
  }
  /** Draw one moment. `movie` comes from lesson(). `n` is the scene, `t` the seconds since it began, `len` how long it lasts. */
  function draw(canvas, movie, shape, n, t, len, { caption = "", done = -1 } = {}) {
    const [W, H] = SIZE[shape];
    wear(movie.look);
    const colors = Object.fromEntries(movie.letters.map((id, i) => [id, PALETTE[i % PALETTE.length]]));
    const c = canvas.getContext("2d");
    const scale = canvas.width / W;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.globalAlpha = 1; c.textAlign = "left"; c.textBaseline = "alphabetic";
    const sky = c.createRadialGradient(W * 0.5, H * 0.42, 60, W * 0.5, H * 0.5, Math.max(W, H) * 0.72);
    sky.addColorStop(0, C.back2); sky.addColorStop(1, C.back);
    c.fillStyle = sky; c.fillRect(0, 0, W, H);
    const s = movie.scenes[n];
    const g = stageOf(shape, s);
    const leave = clamp((len - t) / 0.35); // fades at both ends, so scenes flow into each other
    c.globalAlpha = Math.min(clamp(t / 0.25 + 0.05), n === movie.scenes.length - 1 ? 1 : leave);
    c.save();
    if (s.picture === "title") title(c, s, t, len, g); else {
      const k = out(t / 0.6);
      const count = movie.scenes.filter((x) => x.picture !== "title" && x.picture !== "end").length;
      put(c, s.picture === "end" ? KIND.end : `${n} OF ${count}  ·  ${KIND[s.picture]}`, g.x, g.tall ? 118 : 58, { size: 20, weight: 700, color: C.teal, alpha: k });
      const head = fit(s.heading, g.w, g.tall ? 104 : 52, g.tall ? 50 : 44, 26, 700, 1.12);
      lines(c, head.lines.slice(0, 2), g.x - (1 - k) * 24, (g.tall ? 118 : 58) + 16 + head.z, { size: head.z, gap: 1.12, weight: 700, alpha: k });
      const kind = S[s.picture === "end" ? "points" : s.picture];
      const key = `${movie.look}${shape}${n}`;
      if (!movie.cache.has(key)) movie.cache.set(key, kind.prepare(s, g, colors));
      kind.draw(c, movie.cache.get(key), t, len, g, colors);
      if (s.picture === "end") put(c, "Made with DAJ, free and open source", W - g.x, g.tall ? H - 232 : 58, { size: 18, color: C.soft, align: "right", alpha: k });
      if (s.from) put(c, `Formula found in your files: ${s.from.length > 44 ? `${s.from.slice(0, 42)}…` : s.from}`, W - g.x, g.tall ? H - 232 : 58, { size: 18, color: C.soft, align: "right", alpha: k });
    }
    c.restore();
    c.globalAlpha = 1;
    if (caption) {
      const z = g.tall ? 34 : 28;
      const list = wrap(caption, W - (g.tall ? 90 : 240), sans(z, 600), 2);
      const y = g.tall ? H - 150 : H - 34 - (list.length - 1) * z * 1.25;
      const w = Math.max(...list.map((l) => wide(l, sans(z, 600)))) + 44;
      box(c, (W - w) / 2, y - z - 8, w, list.length * z * 1.25 + 20, 14, { fill: C.strip });
      lines(c, list, W / 2, y, { size: z, weight: 600, gap: 1.25, align: "center", color: C.said });
    }
    if (done >= 0) { c.fillStyle = C.line; c.fillRect(0, H - 6, W, 6); c.fillStyle = C.gold; c.fillRect(0, H - 6, W * clamp(done), 6); }
  }

  root.dajExplain = { lesson, draw, captions, quiet, ready, SIZE, run, looks: LOOKS };
})(typeof self === "object" ? self : this);
