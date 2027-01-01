// The Studio on each class page: flashcards, quiz, mind map, diagram, slides, videos, infographic, table and report, made from the class's files.
// studio.js on this computer writes them. This file shows them, and draws the pictures. explain-play.js plays the animated explainer, and film.js
// makes the video files. Uses helpers from app.js.
"use strict";

(() => {
  /** How far the job really is, as a width for the tile you pressed, or null while nobody knows. `v` is a line from /api/studio/make. */
  const tileState = (v) => (v.part ? `${Math.round((100 * (v.part - 1)) / v.parts)}%` : v.step === "files" && v.total ? `${Math.round((100 * v.done) / v.total)}%` : null);
  if (typeof module === "object") { module.exports = { tileState }; return; } // the tests need only this
  const TILES = [["audio", "🎧", "Audio overview"], ["video", "🎬", "Video overview"], ["explain", "🎞", "Animated explainer"], ["guide", "📘", "Study guide"], ["cards", "🃏", "Flashcards"], ["quiz", "❓", "Quiz"], ["exam", "🎯", "Practice exam"], ["paper", "📑", "Paper plan"], ["wiki", "🔗", "Linked notes"], ["mindmap", "🗺", "Mind map"], ["diagram", "🔀", "Diagram"], ["slides", "📽", "Slide deck"], ["infographic", "🖼", "Infographic"], ["table", "📊", "Data table"], ["report", "📄", "Report"]];
  const ICON = Object.fromEntries(TILES.map(([k, i]) => [k, i]));
  const SAVES = { cards: [".csv", ".docx", ".pdf"], quiz: [".docx", ".pdf"], exam: [".docx", ".pdf"], wiki: ["notes", ".docx", ".pdf"], mindmap: [".png", ".docx"], diagram: [".png", ".docx", ".pdf"], slides: [".pptx", ".pdf"], video: ["video", ".pptx"], explain: ["video", "tall", ".docx", ".pdf"], infographic: [".png", ".docx"], table: [".xlsx", ".csv", ".docx"], report: [".docx", ".pdf", ".md"] };
  const s = { course: "", items: [], reports: {}, formats: new Set(), topic: "", size: "1", report: false, job: null, note: "", item: null, speak: false, film: null };
  api("/api/make").then((r) => { s.formats = new Set([...r.formats, ".png", "video", "tall", "notes"]); }, () => {});
  api("/api/voice").then((r) => { s.speak = !!r.speak; }, () => {});

  // ---------- the class page ----------
  function panelHtml() {
    const busy = s.job || s.film;
    return `<h3>Studio</h3>${window.dajDue?.line(s.course) || ""}
      <div class="studio-options"><input id="studyTopic" type="text" placeholder="Topic (optional), such as trusses" aria-label="Topic for the Studio" value="${esc(s.topic)}" /><select id="studioSize" aria-label="How long">${["Short", "Normal", "Long"].map((l, i) => `<option value="${i}" ${String(i) === s.size ? "selected" : ""}>${l}</option>`).join("")}</select></div>
      <div class="studio-tiles">${TILES.map(([k, icon, label]) => `<button type="button" data-studio="${k}" ${k === "report" ? `aria-expanded="${s.report}"` : ""} ${busy && k !== "report" ? "disabled" : ""} ${s.job?.kind === k ? `class="working" ${s.job.done ? `style="--done:${s.job.done}"` : ""}` : ""}><span aria-hidden="true">${icon}</span>${label}</button>`).join("")}</div>
      ${s.report ? `<div class="studio-report"><p class="hint">Which report?</p><div class="study-buttons">${Object.entries(s.reports).map(([k, l]) => `<button type="button" class="btn btn-outline sm" data-report="${k}" ${busy ? "disabled" : ""}>${esc(l)}</button>`).join("")}</div><div class="studio-options"><input id="studioAbout" type="text" maxlength="300" placeholder="Or describe your own" aria-label="Describe your own report" /><button type="button" class="btn btn-outline sm" data-report="own" ${busy ? "disabled" : ""}>Write it</button></div></div>` : ""}
      ${s.job ? `<p class="studio-status" role="status"><span data-status="job">${esc(s.job.text)}</span><button type="button" class="btn btn-ghost sm" data-studio-stop>Stop</button></p>` : ""}
      ${s.film ? `<p class="studio-status" role="status"><span data-status="film">${esc(s.film.text)}</span><button type="button" class="btn btn-ghost sm" data-film-stop>Stop</button></p>` : ""}
      ${s.note ? `<p class="hint" role="alert">⚠ ${esc(s.note)}</p>` : ""}
      ${s.items.length ? `<ul class="file-list studio-items">${s.items.map((i) => `<li><button type="button" data-studio-open="${i.id}" title="${esc(i.label)}, made ${new Date(i.createdAt).toLocaleString()}"><span>${ICON[i.kind]} ${esc(i.title)}</span><span class="sz">${i.score !== undefined ? `<b>${i.score}%</b> ` : ""}${esc(i.label)}</span></button></li>`).join("")}</ul>` : `<p class="hint">Made from ${esc(courseLabel(s.course))}'s files by the AI on this computer. Leave the topic empty to cover everything.</p>`}`;
  }
  function draw() {
    const box = $("studioPanel");
    if (!box) return;
    const typed = document.activeElement?.id === "studyTopic"; // keep the cursor when the list changes while you type
    box.innerHTML = panelHtml();
    if (typed) { $("studyTopic").focus(); $("studyTopic").setSelectionRange(s.topic.length, s.topic.length); }
  }
  /** Change only the progress line, so what you're typing stays put. */
  function tick(kind) {
    const line = $("studioPanel")?.querySelector(`[data-status="${kind}"]`);
    if (!line || !s[kind]) return draw();
    line.textContent = s[kind].text;
    if (kind === "job") $("studioPanel").querySelector(".working")?.style.setProperty("--done", s.job.done || "");
  }
  async function render(course) {
    if (course !== s.course) Object.assign(s, { course, items: [], topic: "", note: "", report: false });
    draw();
    const r = await api(`/api/studio?course=${encodeURIComponent(course)}`).catch(() => null);
    if (!r || s.course !== course) return;
    s.items = r.items;
    s.reports = r.reports;
    draw();
  }
  /** The Studio always uses an AI on this computer, even when chat is set to an online one. */
  async function localModel() {
    const t = targets()[0];
    if (t && t !== AUTO && !isOnline(t)) return t;
    return state.status.models?.includes(state.settings.model) ? state.settings.model : (t === AUTO ? (await autoPick("summarize my class files")).model : "") || state.status.models?.[0] || "";
  }
  async function make(kind, extra = {}) {
    if (s.job) return;
    if (state.busy) { s.note = "Wait for the answer in chat to finish, then try again."; return draw(); }
    const course = s.course;
    const model = await localModel();
    if (!model) { s.note = "Pick a model at the top first."; return draw(); }
    const label = TILES.find(([k]) => k === kind)[2].toLowerCase();
    const stop = new AbortController();
    s.job = { kind, text: `Making ${/^(flash|linked)/.test(label) ? "" : /^[aeiou]/.test(label) ? "an " : "a "}${label}: reading your files…`, stop };
    s.note = "";
    s.report = false;
    draw();
    const began = Date.now();
    let writing = null;
    let part = "";
    try {
      const item = await streamLines("/api/studio/make", { course, kind, topic: s.topic, size: Number(s.size), model, ...extra }, (v) => {
        if (v.step === "files" && v.total) s.job.text = `Reading your files (${v.done} of ${v.total})…`;
        s.job.done = tileState(v);
        if (v.part) part = ` (part ${v.part} of ${v.parts})`;
        if (v.step === "writing" && !writing) {
          const tell = () => { if (s.job) { s.job.text = `Writing the ${label}${part}… ${Math.round((Date.now() - began) / 1000)} s`; tick("job"); } };
          writing = setInterval(tell, 1000);
          tell();
        }
        tick("job");
      }, stop.signal);
      if (!item) throw new Error("The AI stopped.");
      s.job = null;
      if (s.course === course) await render(course);
      open(item.id);
      if (kind === "video" && s.speak) film(item).catch(() => {});
    } catch (e) {
      s.job = null;
      s.note = e.name === "AbortError" ? "" : e.message;
    } finally { clearInterval(writing); draw(); }
  }
  document.addEventListener("click", (e) => {
    const at = (sel) => e.target.closest?.(sel);
    if (!at("#studioPanel")) return;
    const tile = at("[data-studio]")?.dataset.studio;
    if (tile === "paper") return window.dajPaper.open(s.course);
    if (tile === "report") { s.report = !s.report; return draw(); }
    if (tile === "audio" || tile === "guide") return window.startStudy(tile, s.topic);
    if (tile) return make(tile);
    const style = at("[data-report]")?.dataset.report;
    if (style === "own") { const about = $("studioAbout").value.trim(); return about ? make("report", { about }) : $("studioAbout").focus(); }
    if (style) return make("report", { style });
    if (at("[data-studio-stop]")) return s.job?.stop.abort();
    if (at("[data-film-stop]")) return s.film?.stop();
    const id = at("[data-studio-open]")?.dataset.studioOpen;
    if (id) open(id);
  });
  document.addEventListener("input", (e) => { if (e.target.id === "studyTopic") s.topic = e.target.value; });
  document.addEventListener("change", (e) => { if (e.target.id === "studioSize") s.size = e.target.value; });

  // ---------- drawing ----------
  const COLORS = { ink: "#1f2328", soft: "#5b6169", deep: "#1f5f5b", gold: "#f2a541", pale: "#e3efed", line: "#c9d6d3", paper: "#ffffff" };
  const FONT = 'Calibri, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const pen = document.createElement("canvas").getContext("2d");
  /** Cut text into lines that fit a width. */
  function wrap(text, width, font, most = 99) {
    pen.font = font;
    const lines = [];
    let now = "";
    for (const word of String(text).split(/\s+/)) {
      const next = now ? `${now} ${word}` : word;
      if (now && pen.measureText(next).width > width) { lines.push(now); now = word; } else now = next;
    }
    if (now) lines.push(now);
    if (lines.length > most) { lines.length = most; lines[most - 1] = `${lines[most - 1].replace(/\W*\s*\S*$/, "")}…`; }
    return lines;
  }
  const font = (size, weight = 400) => `${weight} ${size}px ${FONT}`;
  const textSvg = (lines, x, y, size, { weight = 400, color = COLORS.ink, gap = 1.3, anchor = "start" } = {}) => `<text font-family='${FONT}' font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${lines.map((l, i) => `<tspan x="${x}" y="${y + i * size * gap}">${esc(l)}</tspan>`).join("")}</text>`;

  function infographicSvg(d) {
    const W = 900;
    const M = 40;
    let y = 0;
    let out = "";
    const title = wrap(d.title, W - 2 * M, font(40, 700), 3);
    const sub = wrap(d.subtitle || "", W - 2 * M, font(19), 2);
    const top = 44 + title.length * 48 + (sub.length ? sub.length * 26 + 8 : 0) + 22;
    out += `<rect width="${W}" height="${top}" fill="${COLORS.deep}"/><rect y="${top}" width="${W}" height="6" fill="${COLORS.gold}"/>${textSvg(title, M, 74, 40, { weight: 700, color: "#fff", gap: 1.18 })}${sub.length ? textSvg(sub, M, 74 + title.length * 48, 19, { color: "#dcebe8" }) : ""}`;
    y = top + 34;
    if (d.stats.length) {
      const w = (W - 2 * M - (d.stats.length - 1) * 16) / d.stats.length;
      const cells = d.stats.map((t) => { let size = 34; let value; do { value = wrap(t.value, w - 32, font(size, 700)); size -= 2; } while (value.length > 1 && size > 20); return { size: size + 2, value: value.slice(0, 2), label: wrap(t.label, w - 32, font(16), 3) }; });
      const h = Math.max(...cells.map((c) => 30 + c.value.length * c.size * 1.15 + c.label.length * 21 + 18));
      out += cells.map((c, i) => { const x = M + i * (w + 16); return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="${COLORS.pale}"/>${textSvg(c.value, x + 16, y + 18 + c.size, c.size, { weight: 700, color: COLORS.deep, gap: 1.15 })}${textSvg(c.label, x + 16, y + 30 + c.value.length * c.size * 1.15 + 14, 16, { color: COLORS.soft })}`; }).join("");
      y += h + 26;
    }
    const w = (W - 2 * M - 20) / 2;
    for (let i = 0; i < d.sections.length; i += 2) {
      const pair = d.sections.slice(i, i + 2).map((t) => ({ t, head: wrap(t.heading, (d.sections.length - i === 1 ? W - 2 * M : w) - 96, font(21, 700), 2), body: wrap(t.text, (d.sections.length - i === 1 ? W - 2 * M : w) - 96, font(17)) }));
      const h = Math.max(...pair.map((p) => 28 + p.head.length * 26 + p.body.length * 23 + 18));
      out += pair.map((p, n) => { const x = M + n * (w + 20); const wide = pair.length === 1 ? W - 2 * M : w; return `<rect x="${x}" y="${y}" width="${wide}" height="${h}" rx="14" fill="#fff" stroke="${COLORS.line}"/><text x="${x + 20}" y="${y + 50}" font-size="34">${esc(p.t.icon)}</text>${textSvg(p.head, x + 76, y + 36, 21, { weight: 700, color: COLORS.deep, gap: 1.24 })}${textSvg(p.body, x + 76, y + 36 + p.head.length * 26, 17, { gap: 1.35 })}`; }).join("");
      y += h + 18;
    }
    if (d.takeaway) {
      const lines = wrap(`Remember: ${d.takeaway}`, W - 2 * M - 48, font(20, 700));
      const h = lines.length * 27 + 34;
      out += `<rect x="${M}" y="${y + 6}" width="${W - 2 * M}" height="${h}" rx="14" fill="${COLORS.gold}" fill-opacity=".25"/>${textSvg(lines, M + 24, y + 37, 20, { weight: 700, gap: 1.35 })}`;
      y += h + 24;
    }
    const H = Math.ceil(y + 26);
    return { w: W, h: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(`Infographic: ${d.title}`)}"><rect width="${W}" height="${H}" fill="#fff"/>${out}</svg>` };
  }

  const BRANCH = ["#1f5f5b", "#b3541e", "#2370cd", "#7a4b8f", "#4a7c59", "#a8326a", "#8a6d1b", "#4b5d78"];
  /** The mind map as a tree that grows to the right. `closed` holds the ids of folded branches. */
  function mindmapSvg(d, closed = new Set(), picked = "") {
    const tree = { id: "r", label: d.title, depth: 0, kids: d.branches.map((b, i) => ({ id: `${i}`, label: b.label, note: b.note, depth: 1, color: BRANCH[i % BRANCH.length], kids: b.items.map((p, j) => ({ id: `${i}.${j}`, label: p.label, note: p.note, depth: 2, color: BRANCH[i % BRANCH.length], kids: p.details.map((t, k) => ({ id: `${i}.${j}.${k}`, label: t, depth: 3, color: BRANCH[i % BRANCH.length], kids: [] })) })) })) };
    const SIZE = [20, 17, 15, 14];
    const MAX = [190, 200, 220, 240];
    const widest = [0, 0, 0, 0];
    const size = (n) => {
      n.lines = wrap(n.label, MAX[n.depth], font(SIZE[n.depth], n.depth < 2 ? 700 : 400));
      pen.font = font(SIZE[n.depth], n.depth < 2 ? 700 : 400);
      n.w = Math.max(...n.lines.map((l) => pen.measureText(l).width)) + 28;
      n.h = n.lines.length * SIZE[n.depth] * 1.25 + 16;
      widest[n.depth] = Math.max(widest[n.depth], n.w);
      n.open = n.kids.length && !closed.has(n.id);
      if (n.open) n.kids.forEach(size);
      n.tall = Math.max(n.h + 12, n.open ? n.kids.reduce((t, k) => t + k.tall, 0) : 0);
    };
    size(tree);
    const left = [20];
    for (let i = 1; i < 4; i++) left[i] = left[i - 1] + widest[i - 1] + 64;
    let links = "";
    let nodes = "";
    const place = (n, top) => {
      n.x = left[n.depth];
      n.y = top + n.tall / 2;
      if (n.open) {
        let at = top + (n.tall - n.kids.reduce((t, k) => t + k.tall, 0)) / 2;
        for (const k of n.kids) {
          place(k, at);
          at += k.tall;
          const [x1, x2] = [n.x + n.w, k.x];
          links += `<path d="M${x1} ${n.y}C${x1 + 34} ${n.y} ${x2 - 34} ${k.y} ${x2} ${k.y}" fill="none" stroke="${k.color}" stroke-width="2" stroke-opacity=".55"/>`;
        }
      }
      const solid = n.depth === 0;
      nodes += `<g class="mm-node" data-node="${n.id}" ${n.kids.length || n.note ? `tabindex="0" role="button" aria-label="${esc(n.label)}${n.kids.length ? (n.open ? ", open" : ", folded") : ""}"` : ""}><rect x="${n.x}" y="${n.y - n.h / 2}" width="${n.w}" height="${n.h}" rx="${n.depth < 2 ? 12 : 8}" fill="${solid ? COLORS.deep : n.depth === 1 ? n.color : "#fff"}" stroke="${n.id === picked ? COLORS.gold : n.color || COLORS.deep}" stroke-width="${n.id === picked ? 3 : 1.2}"/>${textSvg(n.lines, n.x + 14, n.y - n.h / 2 + 8 + SIZE[n.depth] * 0.95, SIZE[n.depth], { weight: n.depth < 2 ? 700 : 400, color: n.depth < 2 ? "#fff" : COLORS.ink, gap: 1.25 })}${n.kids.length && n.depth ? `<circle cx="${n.x + n.w}" cy="${n.y}" r="8" fill="#fff" stroke="${n.color}"/><text x="${n.x + n.w}" y="${n.y + 4}" font-size="12" font-weight="700" text-anchor="middle" fill="${n.color}" font-family="Arial">${n.open ? "−" : "+"}</text>` : ""}</g>`;
    };
    place(tree, 16);
    const W = Math.ceil(Math.max(...[tree, ...tree.kids, ...tree.kids.filter((k) => k.open).flatMap((k) => k.kids), ...tree.kids.filter((k) => k.open).flatMap((k) => k.kids.filter((p) => p.open).flatMap((p) => p.kids))].map((n) => (n.x || 0) + (n.w || 0))) + 30);
    const H = Math.ceil(tree.tall + 32);
    return { w: W, h: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${esc(`Mind map: ${d.title}`)}"><rect width="${W}" height="${H}" fill="#fff"/>${links}${nodes}</svg>` };
  }
  /** Steps from top to bottom. Each "no" runs down its own lane on the right, so the lines never cover the boxes. */
  function diagramSvg(d, picked = -1) {
    const [W, GAP, LANE] = [440, 40, 30];
    const left = d.steps.some((x) => x.when) ? 170 : 30;
    const jumps = d.steps.map((x, i) => [i, x.no - 1]).filter(([, to]) => to >= 0);
    const title = wrap(d.title, W + left - 30, font(24, 700), 3);
    let y = 44 + title.length * 30;
    const boxes = d.steps.map((x) => {
      const lines = wrap(x.label, W - 80, font(17, 700));
      const b = { y, h: lines.length * 22 + 26, lines };
      y += b.h + GAP;
      return b;
    });
    const right = left + W;
    const mid = left + W / 2;
    const width = right + 40 + jumps.length * LANE + (jumps.length ? 20 : 0);
    const arrow = (x, top, dir) => `<path d="${dir === "down" ? `M${x - 6} ${top - 9}L${x} ${top}L${x + 6} ${top - 9}Z` : `M${x + 9} ${top - 6}L${x} ${top}L${x + 9} ${top + 6}Z`}" fill="${COLORS.deep}"/>`;
    let out = textSvg(title, 30, 42, 24, { weight: 700, color: COLORS.deep, gap: 1.25 });
    boxes.forEach((b, i) => {
      if (i === boxes.length - 1) return;
      const end = boxes[i + 1].y;
      out += `<path d="M${mid} ${b.y + b.h}V${end - 6}" stroke="${COLORS.deep}" stroke-width="2"/>${arrow(mid, end, "down")}${d.steps[i].no ? textSvg(["Yes"], mid + 10, b.y + b.h + 24, 15, { weight: 700, color: COLORS.deep }) : ""}`;
    });
    jumps.forEach(([from, to], n) => {
      const lane = right + 50 + n * LANE;
      const y1 = boxes[from].y + boxes[from].h / 2 - 6; // leaves above the middle and arrives below it, so two lines never share a spot
      const y2 = boxes[to].y + boxes[to].h / 2 + 6;
      out += `<path d="M${right} ${y1}H${lane}V${y2}H${right + 6}" fill="none" stroke="#b3541e" stroke-width="2" stroke-linejoin="round"/>${arrow(right, y2, "left").replace(COLORS.deep, "#b3541e")}${textSvg(["No"], right + 8, y1 - 6, 15, { weight: 700, color: "#b3541e" })}`;
    });
    boxes.forEach((b, i) => {
      const x = d.steps[i];
      if (x.when) out += textSvg(wrap(x.when, left - 44, font(15, 700), 2), left - 16, b.y + b.h / 2 + 5, 15, { weight: 700, color: COLORS.soft, anchor: "end" });
      out += `<g class="mm-node" data-node="${i}" tabindex="0" role="button" aria-label="${esc(`Step ${i + 1}: ${x.label}${x.no ? ` No goes to step ${x.no}` : ""}`)}"><rect x="${left}" y="${b.y}" width="${W}" height="${b.h}" rx="${x.no ? b.h / 2 : 10}" fill="${x.no ? "#fdf1dd" : COLORS.pale}" stroke="${x.no ? COLORS.gold : COLORS.deep}" stroke-width="${i === picked ? 4 : 1.5}"/>${textSvg([String(i + 1)], left + 26, b.y + b.h / 2 + 5, 15, { weight: 700, color: COLORS.soft, anchor: "middle" })}${textSvg(b.lines, mid + 10, b.y + 30, 17, { weight: 700, anchor: "middle", gap: 22 / 17 })}</g>`;
    });
    const H = Math.ceil(y - GAP + 28);
    return { w: width, h: H, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${H}" width="${width}" height="${H}" role="group" aria-label="${esc(`Diagram: ${d.title}`)}"><rect width="${width}" height="${H}" fill="#fff"/>${out}</svg>` };
  }
  async function svgToPng({ svg, w, h }) {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("The picture couldn't be drawn.")); img.src = url; });
      const scale = Math.min(2, 8000 / w, 8000 / h);
      const c = document.createElement("canvas");
      c.width = Math.round(w * scale);
      c.height = Math.round(h * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("The picture couldn't be saved."))), "image/png"));
    } finally { URL.revokeObjectURL(url); }
  }

  /** One slide on a canvas, for the viewer and the video. Slide 0 is the title. `done` (0 to 1) draws a thin progress line. */
  function drawSlide(canvas, d, n, { done = -1, subtitle = "" } = {}) {
    const c = canvas.getContext("2d");
    const [W, H] = [1280, 720];
    if (canvas.width !== W) { canvas.width = W; canvas.height = H; }
    const put = (lines, x, y, size, color, weight = 400, gap = 1.25) => { c.font = font(size, weight); c.fillStyle = color; lines.forEach((l, i) => c.fillText(l, x, y + i * size * gap)); return lines.length * size * gap; };
    if (n === 0) {
      c.fillStyle = COLORS.deep; c.fillRect(0, 0, W, H);
      const size = d.title.length > 60 ? 50 : 62;
      const lines = wrap(d.title, W - 200, font(size, 700), 4);
      const y = 400 - (lines.length - 1) * size * 1.2;
      put(lines, 100, y, size, "#fff", 700, 1.2);
      c.fillStyle = COLORS.gold; c.fillRect(100, 434, 120, 7);
      put(wrap(d.subtitle || subtitle, W - 200, font(28), 2), 100, 494, 28, "#dcebe8");
    } else {
      const t = d.slides[n - 1];
      c.fillStyle = COLORS.paper; c.fillRect(0, 0, W, H);
      c.fillStyle = COLORS.gold; c.fillRect(0, 48, 18, 82);
      const ts = t.title.length > 48 ? 36 : 44;
      const head = wrap(t.title, W - 160, font(ts, 700), 2);
      put(head, 74, head.length > 1 ? 78 : 104, ts, COLORS.deep, 700, 1.15);
      let size = 36;
      let blocks;
      do { blocks = t.bullets.map((b) => wrap(b, W - 220, font(size))); size -= 2; } while (blocks.reduce((sum, l) => sum + l.length * (size + 2) * 1.25 + 20, 0) > 480 && size > 18);
      size += 2;
      let y = 206;
      for (const lines of blocks) { c.fillStyle = COLORS.gold; c.beginPath(); c.arc(88, y - size * 0.32, 7, 0, 7); c.fill(); y += put(lines, 114, y, size, COLORS.ink) + 20; }
      c.textAlign = "right"; put([String(n + 1)], W - 46, H - 34, 18, COLORS.soft); c.textAlign = "left";
    }
    if (done >= 0) { c.fillStyle = COLORS.gold; c.fillRect(0, H - 6, W * Math.min(1, done), 6); }
  }

  // ---------- video: the slides with DAJ's voice, or the animated explainer ----------
  const { clock } = window.dajExplainPlay;
  /** The spoken words of each slide as sounds ready to play. */
  async function speakSlides(d, ctx, onPart, stopped) {
    const words = [`${d.title}. ${d.subtitle || ""}`, ...d.slides.map((t) => t.notes || `${t.title}. ${t.bullets.join(". ")}`)];
    const out = [];
    for (const [i, w] of words.entries()) {
      const { parts } = await api("/api/voice/read", { method: "POST", body: JSON.stringify({ text: w }) });
      const sounds = [];
      // Starting the voice takes a few seconds, so it gets a whole slide at once.
      for (const text of parts.reduce((list, x) => { if (list.length && list.at(-1).length + x.length < 1100) list.push(`${list.pop()} ${x}`); else list.push(x); return list; }, [])) {
        if (stopped()) throw new DOMException("Stopped", "AbortError");
        const r = await fetch("/api/voice/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "DAJ's voice stopped.");
        sounds.push(await ctx.decodeAudioData(await r.arrayBuffer()));
      }
      out.push(sounds);
      onPart(i + 1, words.length);
    }
    return out;
  }
  /** The slides as a video: what to draw when, and the sounds. */
  async function slideMovie(item, tell, stopped) {
    const d = item.data;
    const sounds = await speakSlides(d, new OfflineAudioContext(1, 1, 48000), (n, total) => tell(`Reading the script aloud (${n} of ${total})…`), stopped);
    const plan = [];
    let at = 0.4;
    sounds.forEach((list, n) => { const start = at; at += 0.3; const play = list.map((buffer) => { const from = at; at += buffer.duration + 0.08; return { buffer, at: from }; }); at += 0.7; plan.push({ n, start, play }); });
    const seconds = at;
    const subtitle = courseLabel(item.course);
    return { width: 1280, height: 720, fps: 15, seconds, sounds: plan.flatMap((p) => p.play), draw: (canvas, now) => drawSlide(canvas, d, plan.findLast((p) => p.start <= now)?.n || 0, { done: now / seconds, subtitle }) };
  }
  /** Make the video and save it with the class. */
  async function film(item, shape = "wide") {
    if (s.film) return;
    const gone = new AbortController();
    const stopped = () => gone.signal.aborted;
    const here = (t) => { if (s.item?.id === item.id) viewerNote(t); };
    s.note = "";
    s.film = { id: item.id, text: "", stop: () => gone.abort() };
    const tell = (t) => { if (s.film && s.film.text !== t) { s.film.text = t; tick("film"); here(t); } };
    tell(item.kind === "explain" ? "Getting the video ready…" : "Reading the script aloud…");
    draw();
    try {
      const job = item.kind === "explain" ? await window.dajExplainPlay.movie(item, shape, { speak: s.speak, tell, signal: gone.signal }) : await slideMovie(item, tell, stopped);
      const made = await window.dajFilm.make({ ...job, stopped, onProgress: (part, live) => tell(live ? `Recording the video: ${clock(part * job.seconds)} of ${clock(job.seconds)}. You can keep using DAJ, just leave it open.` : `Making the video: ${Math.round(part * 100)}%`) });
      tell("Saving the video…");
      const file = await saveRaw(item, made.blob, made.ext, made.seconds, shape === "tall" ? " (tall)" : "");
      s.film = null;
      viewerSaved(item.id, file);
    } catch (e) {
      s.film = null;
      if (e.name !== "AbortError") { s.note = `The video couldn't be made: ${e.message}`; here(s.note); } else here(`Stopped. The ${item.kind === "explain" ? "explainer is" : "slides and script are"} still here.`);
    } finally { draw(); }
  }

  // ---------- saving ----------
  async function saveRaw(item, blob, ext, seconds = 0, more = "") {
    const r = await fetch(`/api/make/raw?item=${item.id}`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-Seconds": String(seconds), "X-File-Name": encodeURIComponent(`${item.title}${more}${ext}`) }, body: blob });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "It couldn't be saved.");
    return j;
  }
  async function saveItem(format) {
    const item = s.item;
    if (format === "video" || format === "tall") return film(item, format === "tall" ? "tall" : "wide");
    viewerNote("Saving…");
    try {
      const file = format === ".png" ? await saveRaw(item, await svgToPng({ mindmap: mindmapSvg, diagram: diagramSvg, infographic: infographicSvg }[item.kind](item.data)), ".png")
        : await api("/api/make", { method: "POST", body: JSON.stringify({ item: item.id, format }) });
      viewerSaved(item.id, file);
    } catch (e) { viewerNote(`⚠ ${e.message}`); }
  }
  const withExt = (f) => ({ ...f, ext: extOf(f.name) });
  function viewerSaved(id, file) {
    if (s.item?.id === id) { s.item.saved = [...(s.item.saved || []).filter((f) => f.path !== file.path), file]; viewerNote(""); drawSaved(); }
    if (s.course) window.reloadCourse?.();
  }
  const viewerNote = (t) => { if ($("studioDialog").open) $("studioNote").textContent = t; };
  const drawSaved = () => { $("studioSaved").innerHTML = (s.item.saved || []).slice(-3).map((f) => window.dajMake.fileCard(withExt(f))).join(""); };

  // ---------- the viewer ----------
  let keys = null; // what the arrow keys and space do for the item on screen
  let playing = null; // stops the spoken slideshow or the explainer, while one is open
  const stopPlaying = () => { playing?.(); playing = null; };
  const ask = (text) => { $("studioDialog").close(); $("input").value = text; $("input").focus(); $("input").dispatchEvent(new Event("input", { bubbles: true })); };
  async function open(id) {
    stopPlaying();
    let item;
    try { item = await api(`/api/studio/${id}`); } catch (e) { s.note = e.message; return render(s.course); }
    s.item = item;
    $("studioTitle").textContent = item.title;
    $("studioNote").textContent = s.film?.id === item.id ? s.film.text : "";
    $("studioSaves").innerHTML = SAVES[item.kind].filter((f) => s.formats.has(f) && (f !== "video" || s.speak || item.kind === "explain")).map((f) => `<button type="button" class="btn btn-outline sm" data-studio-save="${f}">${f === "video" ? (item.kind === "explain" ? "🎬 Save as video" : "🎬 Make the video file") : f === "tall" ? "📱 Save as tall video" : f === "notes" ? "Save as linked files (Obsidian opens them too)" : `Save as ${f === ".png" ? "picture" : esc(window.dajMake.nameOf(f))}`}</button>`).join("");
    $("studioSources").innerHTML = `Made from ${item.sources.map((f) => `<button type="button" class="lec-link" data-source="${esc(f.path)}" data-place="${esc(f.place)}">${esc(f.name)}</button>`).join(", ")}. The AI can be wrong, so check anything important against your files.`;
    drawSaved();
    keys = null;
    $("studioBody").className = `studio-body ${item.kind}`;
    VIEWS[item.kind]($("studioBody"), item.data, item);
    if (!$("studioDialog").open) $("studioDialog").showModal();
    $("studioBody").scrollTop = 0;
  }
  const VIEWS = {
    report(box, d) { box.innerHTML = `<div class="answer-body">${renderMarkdown(d.text)}</div>`; },
    table(box, d) { box.innerHTML = `<div class="answer-body"><div class="table-wrap"><table><thead><tr>${d.columns.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${d.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>`; },
    infographic(box, d) { box.innerHTML = infographicSvg(d).svg; },
    cards(box, d, item) {
      let deck = d.cards.map((_, i) => i);
      let at = 0;
      let back = false;
      let saving = false;
      const missed = new Set();
      const next = {}; // when each card would come back after each answer (spaced.js)
      window.dajDue && api(`/api/due/item?id=${item.id}`).then((r) => { for (const c of r.cards) next[c.n] = c.next; if (back && at < deck.length) show(); }, () => {});
      const show = () => {
        if (at >= deck.length) {
          box.innerHTML = `<div class="card-done"><p><b>${deck.length - missed.size} of ${deck.length}</b> known.</p><p class="hint">DAJ remembers your answers and brings each card back in <b>Flashcards due</b> just before you'd forget it.</p><div class="study-buttons">${missed.size ? `<button type="button" class="btn btn-primary" data-do="again">Practice the ${missed.size} you forgot</button>` : ""}<button type="button" class="btn btn-outline" data-do="all">Start over</button></div></div>`;
          return box.querySelector("button").focus();
        }
        const c = d.cards[deck[at]];
        box.innerHTML = `<p class="hint">Card ${at + 1} of ${deck.length}. Click the card or press space to flip it.</p><button type="button" class="flip ${back ? "back" : ""}" data-do="flip" aria-live="polite"><span class="flip-side">${back ? "Answer" : "Question"}</span><span class="flip-text">${esc(back ? c.back : c.front)}</span></button>
          <div class="study-buttons grades">${back && window.dajDue ? window.dajDue.buttons(next[deck[at]]) : `<button type="button" class="btn btn-ghost" data-do="prev" ${at ? "" : "disabled"}>Back</button><button type="button" class="btn btn-primary" data-do="flip">Show answer</button><button type="button" class="btn btn-ghost" data-do="shuffle">Shuffle</button>`}</div>
          ${back ? '<p class="hint">How well did you know it? The card comes back after the time on the button. Keys 1 to 4 work too.</p>' : ""}`;
        box.querySelector(".flip").focus();
      };
      const grade = async (g) => {
        if (!back || saving || at >= deck.length) return;
        const n = deck[at];
        saving = true;
        try { const card = await window.dajDue.rate(item.id, n, g); if (card) next[n] = card.next; viewerNote(""); } catch (e) { viewerNote(`⚠ ${e.message}`); }
        saving = false;
        if (g === 1) missed.add(n); else missed.delete(n);
        at++;
        back = false;
        show();
      };
      const act = { flip: () => { back = !back; }, prev: () => { at = Math.max(0, at - 1); back = false; }, all: () => { deck = d.cards.map((_, i) => i); at = 0; missed.clear(); }, again: () => { deck = [...missed]; at = 0; missed.clear(); }, shuffle: () => { for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; } at = 0; back = false; missed.clear(); } };
      box.onclick = (e) => { const g = e.target.closest("[data-grade]"); if (g) return grade(Number(g.dataset.grade)); const a = e.target.closest("[data-do]")?.dataset.do; if (act[a]) { act[a](); show(); } };
      keys = (k) => { if (at >= deck.length) return false; if (/^[1-4]$/.test(k) && back) { grade(Number(k)); return true; } if (k === "ArrowLeft") { act.prev(); show(); return true; } if (k === "ArrowRight" && !back) { act.flip(); show(); return true; } return false; };
      show();
    },
    quiz(box, d, item) {
      let order = d.questions.map((_, i) => i);
      let at = 0;
      let chosen = -1;
      let wrong = [];
      const show = () => {
        if (at >= order.length) {
          const right = order.length - wrong.length;
          box.innerHTML = `<div class="card-done"><p class="score">${right} of ${order.length} right</p>${wrong.length ? `<p>Worth another look. They're in <b>Flashcards due</b> from tomorrow:</p><ul>${wrong.map((i) => `<li>${esc(d.questions[i].question)} <b>${esc(d.questions[i].choices[d.questions[i].answer])}</b></li>`).join("")}</ul>` : "<p>All of them. Nice work.</p>"}<div class="study-buttons">${wrong.length ? `<button type="button" class="btn btn-primary" data-do="again">Try the missed ones again</button>` : ""}<button type="button" class="btn btn-outline" data-do="all">Start over</button></div></div>`;
          return;
        }
        const q = d.questions[order[at]];
        box.innerHTML = `<p class="hint">Question ${at + 1} of ${order.length}</p><p class="quiz-q">${esc(q.question)}</p><div class="quiz-choices">${q.choices.map((c, i) => `<button type="button" data-choice="${i}" ${chosen >= 0 ? "disabled" : ""} class="${chosen < 0 ? "" : i === q.answer ? "right" : i === chosen ? "wrong" : ""}"><b>${"ABCD"[i]}</b><span>${esc(c)}</span>${chosen >= 0 && i === q.answer ? "<em>✓ Right answer</em>" : chosen === i ? "<em>✗ Your answer</em>" : ""}</button>`).join("")}</div>
          ${chosen >= 0 ? `<div class="quiz-why" role="status"><b>${chosen === q.answer ? "Right." : "Not quite."}</b> ${esc(q.why)}</div><div class="study-buttons"><button type="button" class="btn btn-primary" data-do="next">${at + 1 < order.length ? "Next question" : "See your score"}</button><button type="button" class="btn btn-ghost" data-do="explain">Explain this in chat</button></div>` : ""}`;
        box.querySelector('[data-do="next"]')?.focus();
      };
      const choose = (i) => { const q = d.questions[order[at]]; if (chosen >= 0 || !q?.choices[i]) return; chosen = i; if (i !== q.answer) wrong.push(order[at]); show(); window.dajDue?.rate(item.id, order[at], i === q.answer ? 3 : 1).catch(() => {}); };
      box.onclick = (e) => {
        const c = e.target.closest("[data-choice]");
        if (c) return choose(Number(c.dataset.choice));
        const a = e.target.closest("[data-do]")?.dataset.do;
        if (a === "next") { at++; chosen = -1; show(); }
        if (a === "all" || a === "again") { order = a === "all" ? d.questions.map((_, i) => i) : wrong; wrong = []; at = 0; chosen = -1; show(); }
        if (a === "explain") { const q = d.questions[order[at]]; ask(`Explain this quiz question step by step: "${q.question}" The answer given is "${q.choices[q.answer]}". Check that it's right, and say why the other choices are wrong: ${q.choices.filter((_, i) => i !== q.answer).join("; ")}.`); }
      };
      keys = (k) => { const i = "abcd".indexOf(k.toLowerCase()); if (k.length === 1 && i >= 0) { choose(i); return true; } return false; };
      show();
    },
    wiki(box, d, item) {
      let at = 0;
      const trail = [];
      const index = new Map(d.notes.map((n, i) => [n.title, i]));
      const back = d.notes.map((n) => d.notes.filter((o) => o.links.includes(n.title)).map((o) => index.get(o.title)));
      const chip = (i) => `<button type="button" class="file-tag" data-note="${i}">${esc(d.notes[i].title)}</button>`;
      const spots = wikiSpots(d, index);
      const picture = () => `<svg viewBox="0 0 600 420" role="group" aria-label="How the notes link together">${d.notes.flatMap((n, i) => n.links.map((l) => index.get(l)).filter((j) => j > i || !d.notes[j].links.includes(n.title)).map((j) => `<line x1="${spots[i].x}" y1="${spots[i].y}" x2="${spots[j].x}" y2="${spots[j].y}" class="${i === at || j === at ? "on" : ""}"/>`)).join("")}${d.notes.map((n, i) => `<g data-note="${i}" class="${i === at ? "on" : ""}" role="button" aria-label="${esc(n.title)}"><circle cx="${spots[i].x}" cy="${spots[i].y}" r="${6 + Math.min(8, back[i].length * 1.6)}"/><text x="${spots[i].x}" y="${spots[i].y + 24 + Math.min(8, back[i].length)}" text-anchor="middle">${esc(n.title)}</text></g>`).join("")}</svg>`;
      /** The note's words, with other notes' titles as links. Longest first, so "RC filter gain" wins over "gain". */
      const linked = (n) => {
        let html = esc(n.text);
        const held = [];
        for (const t of [...n.links].sort((a, b) => b.length - a.length)) html = html.replace(new RegExp(`(?<![\\p{L}\\p{N}&])${esc(t).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu"), (shown) => { held.push(`<button type="button" class="lec-link" data-note="${index.get(t)}">${shown}</button>`); return `\uE000${held.length - 1}\uE001`; });
        return html.replace(/\uE000(\d+)\uE001/g, (all, i) => held[i]);
      };
      const show = () => {
        const n = d.notes[at];
        const from = item.sources[n.file - 1];
        box.innerHTML = `<div class="wiki-view"><article><p class="hint">${trail.length ? `<button type="button" class="lec-link" data-do="back">← ${esc(d.notes[trail.at(-1)].title)}</button>` : `${d.notes.length} notes`}</p><h3 tabindex="-1">${esc(n.title)}</h3><p class="wiki-text">${linked(n)}</p>
          ${n.links.length ? `<h4>Leads to</h4><p>${n.links.map((l) => chip(index.get(l))).join(" ")}</p>` : ""}${back[at].length ? `<h4>Comes up in</h4><p>${back[at].map(chip).join(" ")}</p>` : ""}
          <div class="study-buttons"><button type="button" class="btn btn-outline sm" data-do="ask">Ask about this</button>${from ? `<button type="button" class="btn btn-ghost sm" data-do="file">Open ${esc(from.name)}</button>` : ""}</div></article><div class="wiki-map">${picture()}</div></div>`;
      };
      const go = (i, keep = true) => { if (i === at) return; if (keep) trail.push(at); at = i; show(); box.querySelector("h3").focus(); };
      box.onclick = (e) => {
        const note = e.target.closest("[data-note]")?.dataset.note;
        if (note !== undefined) return go(Number(note));
        const a = e.target.closest("[data-do]")?.dataset.do;
        if (a === "back") go(trail.pop(), false);
        if (a === "ask") ask(`Explain "${d.notes[at].title}" using my class files, and how it connects to ${d.notes[at].links.join(", ") || "the rest of the class"}.`);
        if (a === "file") { const f = item.sources[d.notes[at].file - 1]; $("studioDialog").close(); previewFile(f.path, false, f.place); }
      };
      show();
    },
    exam(box, d, item) { window.dajExam(box, d, item, { note: viewerNote, ask, model: localModel, setKeys: (fn) => { keys = fn; }, restart: (topic) => { $("studioDialog").close(); start(item.course, "exam", topic, "0"); } }); },
    mindmap(box, d) {
      const closed = new Set(d.branches.flatMap((b) => b.items.flatMap((i) => i.details)).length > 8 ? d.branches.flatMap((b, i) => b.items.map((_, j) => `${i}.${j}`)) : []);
      let picked = "";
      const node = (id) => { const [i, j, k] = id.split(".").map(Number); const b = d.branches[i]; return k !== undefined ? { label: b.items[j].details[k] } : j !== undefined ? b.items[j] : b; };
      const show = () => {
        const scroll = box.querySelector(".mm-scroll");
        const [x, y] = [scroll?.scrollLeft || 0, scroll?.scrollTop || 0];
        const n = picked && node(picked);
        box.innerHTML = `<div class="mm-scroll">${mindmapSvg(d, closed, picked).svg}</div><div class="mm-note">${n ? `<p><b>${esc(n.label)}</b>${n.note ? ` ${esc(n.note)}` : ""}</p><button type="button" class="btn btn-outline sm" data-do="ask">Ask about this</button>` : '<p class="hint">Click a box to read about it. Click again to fold or open its branch.</p>'}</div>`;
        box.querySelector(".mm-scroll").scrollTo(x, y);
      };
      const pick = (id) => {
        if (!id || id === "r") return;
        const has = id.split(".").length < 3 && (node(id).items || node(id).details)?.length;
        if (has && (picked === id || closed.has(id))) { if (closed.has(id)) closed.delete(id); else closed.add(id); }
        picked = id;
        show();
        box.querySelector(`[data-node="${id}"]`)?.focus();
      };
      const middle = () => { const m = box.querySelector(".mm-scroll"); m.scrollTop = (m.scrollHeight - m.clientHeight) / 2; }; // start at the main subject
      box.onclick = (e) => { if (e.target.closest('[data-do="ask"]')) return ask(`Explain "${node(picked).label}" in ${d.title}, using my class files, with a simple example.`); pick(e.target.closest("[data-node]")?.dataset.node); };
      box.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { const id = e.target.closest?.("[data-node]")?.dataset.node; if (id) { e.preventDefault(); pick(id); } } };
      show();
      requestAnimationFrame(middle);
    },
    diagram(box, d) {
      let picked = -1;
      const show = () => {
        const top = box.querySelector(".mm-scroll")?.scrollTop || 0;
        const x = d.steps[picked];
        box.innerHTML = `<div class="mm-scroll">${diagramSvg(d, picked).svg}</div><div class="mm-note" aria-live="polite">${x ? `<p><b>${esc(x.label)}</b> ${esc(x.note)}</p><button type="button" class="btn btn-outline sm" data-do="ask">Ask about this</button>` : '<p class="hint">Click a step to read about it.</p>'}</div>`;
        box.querySelector(".mm-scroll").scrollTop = top;
      };
      const pick = (id) => { if (id === undefined) return; picked = Number(id); show(); box.querySelector(`[data-node="${id}"]`).focus({ preventScroll: true }); };
      box.onclick = (e) => (e.target.closest('[data-do="ask"]') ? ask(`Explain the step "${d.steps[picked].label}" in ${d.title}, using my class files, with a simple example.`) : pick(e.target.closest("[data-node]")?.dataset.node));
      box.onkeydown = (e) => { const id = e.target.closest?.("[data-node]")?.dataset.node; if (id !== undefined && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(id); } };
      show();
    },
    slides: (box, d, item) => slideshow(box, d, item),
    video: (box, d, item) => slideshow(box, d, item),
    explain: (box, d, item) => window.dajExplainPlay.player(box, d, item, { speak: s.speak, note: (t) => { if (s.film?.id !== item.id) viewerNote(t); }, ask, setKeys: (fn) => { keys = fn; }, setStop: (fn) => { playing = fn; } }),
  };
  /** Places for the linked notes: they push apart, and links pull them together. The same notes always land in the same places. */
  function wikiSpots(d, index) {
    const p = d.notes.map((_, i) => ({ x: 300 + 150 * Math.cos(i * 2.4), y: 210 + 110 * Math.sin(i * 2.4) }));
    const pairs = d.notes.flatMap((n, i) => n.links.map((l) => [i, index.get(l)]));
    for (let round = 0; round < 300; round++) {
      const calm = 1 - round / 300;
      const push = p.map(() => ({ x: 0, y: 0 }));
      for (let i = 0; i < p.length; i++) for (let j = 0; j < i; j++) { const dx = p[i].x - p[j].x || 0.1, dy = (p[i].y - p[j].y || 0.1) * 1.5, f = 1400 / (dx * dx + dy * dy); push[i].x += dx * f; push[i].y += dy * f; push[j].x -= dx * f; push[j].y -= dy * f; }
      for (const [i, j] of pairs) { const dx = (p[j].x - p[i].x) * 0.035, dy = (p[j].y - p[i].y) * 0.035; push[i].x += dx; push[i].y += dy; push[j].x -= dx; push[j].y -= dy; }
      p.forEach((s, i) => { const c = (v) => Math.max(-14, Math.min(14, v)) * calm; s.x += c(push[i].x + (300 - s.x) * 0.01); s.y += c(push[i].y + (210 - s.y) * 0.02); });
    }
    // Stretch the result to fill the picture, with room for the names.
    const fit = (k, from, to) => { const all = p.map((s) => s[k]); const [low, high] = [Math.min(...all), Math.max(...all)]; return (v) => Math.round(from + ((v - low) / (high - low || 1)) * (to - from)); };
    const [fx, fy] = [fit("x", 65, 535), fit("y", 24, 378)];
    return p.map((s) => ({ x: fx(s.x), y: fy(s.y) }));
  }
  function slideshow(box, d, item) {
    let at = 0;
    box.innerHTML = `<canvas class="slide" role="img" tabindex="0"></canvas><div class="slide-bar"><button type="button" class="btn btn-outline sm" data-do="prev">Back</button><span class="hint" data-count></span><button type="button" class="btn btn-outline sm" data-do="next">Next</button>${s.speak ? '<button type="button" class="btn btn-primary sm" data-do="play">▶ Play with voice</button>' : ""}</div><p class="slide-notes"></p>`;
    const canvas = box.querySelector("canvas");
    const last = d.slides.length;
    const show = () => {
      drawSlide(canvas, d, at, { subtitle: courseLabel(item.course) });
      const t = d.slides[at - 1];
      canvas.setAttribute("aria-label", t ? `${t.title}. ${t.bullets.join(". ")}` : d.title);
      box.querySelector("[data-count]").textContent = `${at + 1} of ${last + 1}`;
      box.querySelector(".slide-notes").textContent = t?.notes || "";
      box.querySelector('[data-do="prev"]').disabled = at === 0;
      box.querySelector('[data-do="next"]').disabled = at === last;
    };
    const go = (n) => { at = Math.max(0, Math.min(last, n)); show(); };
    async function play() {
      const b = box.querySelector('[data-do="play"]');
      const ctx = new AudioContext();
      let on = true;
      playing = () => { on = false; ctx.close().catch(() => {}); if (b.isConnected) b.textContent = "▶ Play with voice"; };
      b.textContent = "■ Stop";
      try {
        await ctx.resume();
        for (let n = at === last ? 0 : at; n <= last && on; n++) {
          go(n);
          const one = n ? { title: "", subtitle: "", slides: [d.slides[n - 1]] } : { title: d.title, subtitle: d.subtitle, slides: [] };
          const sounds = (await speakSlides(one, ctx, () => {}, () => !on)).flat();
          for (const buffer of sounds) { if (!on) break; await new Promise((ok) => { const src = ctx.createBufferSource(); src.buffer = buffer; src.connect(ctx.destination); src.onended = ok; src.start(); const wait = setInterval(() => { if (!on) { clearInterval(wait); ok(); } }, 200); src.addEventListener("ended", () => clearInterval(wait)); }); }
        }
      } catch (e) { if (on && e.name !== "AbortError") viewerNote(`⚠ ${e.message}`); }
      if (on) stopPlaying();
    }
    box.onclick = (e) => {
      const a = e.target.closest("[data-do]")?.dataset.do;
      if (a === "play") { if (playing) stopPlaying(); else play(); return; }
      if (a || e.target === canvas) { stopPlaying(); go(at + (a === "prev" ? -1 : 1)); }
    };
    keys = (k) => { const step = { ArrowRight: 1, ArrowLeft: -1 }[k]; if (!step) return false; stopPlaying(); go(at + step); return true; };
    show();
  }

  $("studioDialog").addEventListener("keydown", (e) => { if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && keys?.(e.key)) e.preventDefault(); });
  $("studioDialog").addEventListener("close", () => { if ($("studioDialog").open) return; /* already showing the next one */ stopPlaying(); keys = null; const box = $("studioBody"); box.onclick = box.onkeydown = null; box.replaceChildren(); s.item = null; });
  $("studioClose").addEventListener("click", () => $("studioDialog").close());
  $("studioRemove").addEventListener("click", async () => {
    if (!s.item || !confirm(`Delete "${s.item.title}" from the Studio? Files you saved from it stay where they are${/^(cards|quiz|exam)$/.test(s.item.kind) ? ", and its cards leave Flashcards due" : ""}.`)) return;
    await api("/api/studio/remove", { method: "POST", body: JSON.stringify({ id: s.item.id }) }).catch((e) => alert(e.message));
    $("studioDialog").close();
    render(s.course);
    window.dajDue?.refresh();
  });
  $("studioSaves").addEventListener("click", (e) => { const f = e.target.closest("[data-studio-save]")?.dataset.studioSave; if (f) saveItem(f); });
  $("studioSources").addEventListener("click", (e) => { const b = e.target.closest("[data-source]"); if (b) { $("studioDialog").close(); previewFile(b.dataset.source, false, b.dataset.place); } });

  /** Make something from another screen, such as Today. A practice exam you haven't taken yet is opened instead of making a new one. */
  async function start(course, kind, topic = "", size = "1") {
    if (s.course !== course) Object.assign(s, { course, items: [], note: "", report: false });
    Object.assign(s, { topic, size });
    if (kind === "exam") {
      const r = await api(`/api/studio?course=${encodeURIComponent(course)}`).catch(() => ({ items: [] }));
      const ready = r.items.find((i) => i.kind === "exam" && i.score === undefined && (i.topic || "").toLowerCase() === topic.toLowerCase() && Date.now() - i.createdAt < 14 * 86400000);
      if (ready) return open(ready.id);
    }
    return make(kind);
  }
  window.dajStudio = { start, open: (id, course) => { if (course && s.course !== course) Object.assign(s, { course, items: [], note: "" }); return open(id); }, render, items: () => s.items, redraw: () => draw() };
})();
