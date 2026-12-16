// Circuits in chat and in the file preview: runs them in DAJ's simulator (simulate.js) and draws the signals. Uses helpers from app.js.
"use strict";

(() => {
  const SERIES = 8; // colors in styles.css, in an order that stays readable with color blindness
  const SHOWN = 3; // lines drawn at first; the others are one click away
  const SPICE = /^(spice|ngspice|ltspice|netlist|cir|circuit|sp)$/;

  /** 0.00123 V reads as "1.23 mV". */
  function unit(v, u) {
    if (!Number.isFinite(v) || v === 0) return `0 ${u}`;
    const [scale, name] = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]].find(([s]) => Math.abs(v) >= s * 0.9995) || [1e-12, "p"];
    return `${Number((v / scale).toPrecision(3))} ${name}${u}`;
  }
  /** About `count` round numbers between two values. */
  function ticks(low, high, count) {
    const raw = (high - low) / count || 1;
    const p = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].find((m) => m * p >= raw) * p;
    const out = [];
    for (let v = Math.ceil(low / step) * step; v <= high + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-6 ? 0 : v);
    return out;
  }
  const el = (name, attrs = {}, text = "") => { const e = document.createElementNS("http://www.w3.org/2000/svg", name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; };
  const TITLES = { time: "Voltage over time", frequency: "Frequency response: size of each signal in dB", sweep: "Voltage as the input is swept" };

  function chart(graph) {
    const box = document.createElement("figure");
    box.className = "sim-chart";
    const on = new Set(graph.lines.map((_, i) => i).sort((a, b) => Number(/^wire /.test(graph.lines[a].name)) - Number(/^wire /.test(graph.lines[b].name)) || a - b).slice(0, graph.lines.length <= 4 ? 4 : SHOWN));
    let W = 560; // follows the real width, so the labels stay readable in the narrow side panel
    const [H, L, R, T, B] = [230, 58, 14, 10, 34];
    const log = graph.kind === "frequency";
    const u = log ? "dB" : "V";
    const value = (v) => (log ? `${Number(v.toPrecision(3))} dB` : unit(v, "V"));
    const xText = (v) => unit(v, graph.kind === "time" ? "s" : log ? "Hz" : "V");
    const draw = () => {
      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${TITLES[graph.kind]}: ${graph.lines.map((l) => l.name).join(", ")}` });
      const shown = graph.lines.filter((_, i) => on.has(i));
      const all = shown.flatMap((l) => l.y);
      let [low, high] = [Math.min(...all), Math.max(...all)];
      if (log) low = Math.max(low, high - 80); // a signal 80 dB down is as good as gone
      const room = (high - low || Math.abs(high) || 1) * 0.06;
      low -= room; high += room;
      const f = log ? Math.log10 : (v) => v;
      const [x0, x1] = [f(graph.x[0]), f(graph.x.at(-1))];
      const X = (v) => L + ((f(v) - x0) / (x1 - x0 || 1)) * (W - L - R);
      const Y = (v) => T + (1 - (Math.max(v, low) - low) / (high - low)) * (H - T - B);
      for (const t of ticks(low, high, 4)) svg.append(el("line", { class: t === 0 ? "zero" : "grid", x1: L, x2: W - R, y1: Y(t), y2: Y(t) }), el("text", { x: L - 6, y: Y(t) + 4, "text-anchor": "end" }, value(t).replace(/ dB$/, "")));
      const marks = log ? Array.from({ length: Math.floor(x1) - Math.ceil(x0) + 1 }, (_, i) => 10 ** (Math.ceil(x0) + i)).filter((_, i, a) => i % Math.ceil(a.length / Math.max(2, Math.round(W / 90))) === 0) : ticks(x0, x1, Math.max(2, Math.round(W / 110)));
      for (const t of marks) svg.append(el("text", { x: X(t), y: H - B + 16, "text-anchor": "middle" }, xText(t)));
      svg.append(el("text", { x: (L + W - R) / 2, y: H - 3, "text-anchor": "middle" }, graph.kind === "time" ? "time" : log ? "frequency" : "input"));
      graph.lines.forEach((l, i) => { if (on.has(i)) svg.append(el("path", { class: `s${(i % SERIES) + 1}`, d: l.y.map((y, n) => `${n ? "L" : "M"}${X(graph.x[n]).toFixed(1)} ${Y(y).toFixed(1)}`).join("") })); });
      const cross = el("line", { class: "cross", y1: T, y2: H - B, visibility: "hidden" });
      svg.append(cross);
      const at = (e) => {
        const r = svg.getBoundingClientRect();
        const px = ((e.clientX - r.left) / r.width) * W;
        let n = 0;
        for (let i = 1; i < graph.x.length; i++) if (Math.abs(X(graph.x[i]) - px) < Math.abs(X(graph.x[n]) - px)) n = i;
        cross.setAttribute("x1", X(graph.x[n])); cross.setAttribute("x2", X(graph.x[n]));
        cross.setAttribute("visibility", "visible");
        read(n);
      };
      svg.addEventListener("pointermove", at);
      svg.addEventListener("pointerleave", () => { cross.setAttribute("visibility", "hidden"); read(-1); });
      box.querySelector("svg")?.remove();
      box.insertBefore(svg, legend);
      read(-1);
    };
    const title = document.createElement("figcaption");
    title.textContent = TITLES[graph.kind];
    const legend = document.createElement("div");
    legend.className = "sim-legend";
    // The legend is also the readout: while you point at the graph, each name shows its value there.
    const read = (n) => {
      title.textContent = n < 0 ? TITLES[graph.kind] : `At ${xText(graph.x[n])}`;
      legend.replaceChildren(...graph.lines.map((l, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("aria-pressed", String(on.has(i)));
        b.title = on.has(i) ? "Hide this line" : "Show this line";
        const key = document.createElement("i");
        key.className = `s${(i % SERIES) + 1}`;
        b.append(key, l.name);
        if (n >= 0 && on.has(i)) { const v = document.createElement("b"); v.textContent = ` ${value(l.y[n])}`; b.append(v); }
        b.addEventListener("click", () => { if (on.has(i) && on.size > 1) on.delete(i); else on.add(i); draw(); });
        return b;
      }));
    };
    box.append(title, legend);
    draw();
    new ResizeObserver(([e]) => { const w = Math.max(240, Math.round(e.contentRect.width)); if (Math.abs(w - W) > 4) { W = w; draw(); } }).observe(box);
    return box;
  }
  const charts = (graphs) => graphs.filter((g) => g.lines.length).map(chart);

  // ---------- circuits an AI wrote in an answer ----------
  const circuitsIn = (text) => window.dajMarkdown.parse(text).filter((b) => b.type === "code" && (SPICE.test(b.lang) || (!b.lang && /^\s*\.(op|tran|ac|dc)\b/im.test(b.text) && /^\s*[vir]\w*\s+\S+\s+\S+/im.test(b.text))));
  const html = (a, key) => (a.state !== "done" || !a.content ? "" : circuitsIn(a.content).map((b, i) => {
    const sim = a.sims?.[i];
    if (!sim) return `<p><button type="button" class="btn btn-outline sm" data-sim="${key}:${i}" title="DAJ's simulator calculates this circuit on this computer">▶ Run this circuit</button></p>`;
    if (sim.state === "running") return `<p class="hint" role="status">Running the circuit…</p>`;
    return `<div class="sim-result"><div data-sim-graphs="${key}:${i}"></div><pre>${esc(sim.text)}</pre><div class="study-buttons"><button type="button" class="btn btn-ghost sm" data-sim="${key}:${i}">Run again</button>${sim.ok ? "" : `<button type="button" class="btn btn-outline sm" data-sim-fix="${key}:${i}">Ask the AI to fix it</button>`}</div></div>`;
  }).join(""));
  const find = (key) => { const [mi, ai, i] = key.split(":"); const m = state.current?.messages[mi]; return { a: ai === "c" ? m?.comparison : m?.answers?.[ai], i: Number(i) }; };
  $("messages").addEventListener("click", async (e) => {
    const fix = e.target.closest("[data-sim-fix]");
    if (fix && !state.busy) {
      const { a, i } = find(fix.dataset.simFix);
      $("input").value = `The circuit you wrote doesn't run. The simulator said:\n${a.sims[i].text}\n\nFix it and give me the whole circuit again.`;
      return sendMessage(true);
    }
    const b = e.target.closest("[data-sim]");
    if (!b) return;
    const chat = state.current;
    const { a, i } = find(b.dataset.sim);
    if (!a) return;
    a.sims ||= {};
    a.sims[i] = { state: "running" };
    renderMessages();
    try {
      const r = await api("/api/simulate", { method: "POST", body: JSON.stringify({ netlist: circuitsIn(a.content)[i].text }) });
      a.sims[i] = { state: "done", ...r, graphs: r.graphs.map((g) => ({ ...g, lines: g.lines.slice(0, 6) })) };
    } catch (err) { a.sims[i] = { state: "done", ok: false, text: err.message, graphs: [] }; }
    if (state.current === chat) renderMessages();
    await persist(chat);
  });
  /** After messages are drawn: put the graphs in their places. */
  function fill() {
    for (const place of document.querySelectorAll("[data-sim-graphs]")) {
      const { a, i } = find(place.dataset.simGraphs);
      if (a?.sims?.[i]?.graphs) place.replaceChildren(...charts(a.sims[i].graphs));
    }
  }

  // ---------- the file preview ----------
  $("graphPreview").addEventListener("click", async () => {
    const b = $("graphPreview");
    const token = state.previewToken;
    b.disabled = true;
    b.textContent = "Simulating…";
    const note = document.createElement("p");
    note.className = "hint";
    try {
      const r = await api("/api/simulate", { method: "POST", body: JSON.stringify({ path: state.previewPath, place: state.previewPlace }) });
      if (state.previewToken !== token) return;
      const drawn = charts(r.graphs);
      note.textContent = drawn.length ? "Click a name to show or hide its line. The same numbers are in the text below." : "This circuit has steady voltages only, so there's nothing to graph. The numbers are in the text below.";
      $("previewGraphs").replaceChildren(...drawn, note);
    } catch (err) {
      if (state.previewToken !== token) return;
      note.textContent = err.message;
      $("previewGraphs").replaceChildren(note);
    } finally { b.disabled = false; b.textContent = "Simulate and graph"; }
  });

  window.dajCircuits = { html, fill, charts };
})();
