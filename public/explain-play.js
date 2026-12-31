// Plays the animated explainer in the Studio: explain.js draws it, DAJ's voice reads it, and this file keeps the two together.
// It also hands studio.js everything it needs to save the same thing as a video.
"use strict";

(() => {
  const LEAD = 0.35; // a breath before the first word of a scene
  const REST = 0.9; // and one after the last

  /** Where one sentence ends and the next begins in a recording, in seconds. A comma sounds just like a full stop, so it takes the pauses that fit
   *  best to how long each sentence is. `sizes` are the lengths of the sentences as they're spoken. */
  function breaks(wave, rate, sizes) {
    const length = wave.length / rate;
    const all = sizes.reduce((a, b) => a + b, 0);
    const want = sizes.map((z) => (z / all) * length);
    const plain = [];
    for (let i = 0, at = 0; i < want.length - 1; i++) plain.push((at += want[i]));
    if (!plain.length) return plain;
    const step = Math.round(rate / 100);
    const loud = [];
    for (let i = 0; i + step <= wave.length; i += step) { let t = 0; for (let j = i; j < i + step; j++) t += wave[j] * wave[j]; loud.push(Math.sqrt(t / step)); }
    const hush = 0.03 * ([...loud].sort((a, b) => a - b)[Math.floor(loud.length * 0.95)] || 0);
    const pauses = [];
    let from = -1;
    loud.forEach((v, i) => { if (v < hush) { if (from < 0) from = i; return; } if (from > 0 && i - from >= 20) pauses.push((from + i) / 200); from = -1; });
    if (pauses.length < plain.length) return plain;
    const off = (long, n) => (long / want[n] - 1) ** 2;
    let row = pauses.map((p) => ({ cost: off(p, 0), path: [p] })); // the best way to have this pause as the newest break
    for (let n = 1; n < plain.length; n++) row = pauses.map((p, j) => { let best = { cost: Infinity, path: [] }; for (let i = 0; i < j; i++) { const cost = row[i].cost + off(p - pauses[i], n); if (cost < best.cost) best = { cost, path: [...row[i].path, p] }; } return best; });
    const best = row.map((r, j) => ({ cost: r.cost + off(length - pauses[j], plain.length), path: r.path })).reduce((a, b) => (b.cost < a.cost ? b : a));
    return Number.isFinite(best.cost) ? best.path : plain;
  }
  const clock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
  if (typeof module === "object") { module.exports = { breaks, clock }; return; } // the tests need only this

  const X = window.dajExplain;
  const look = { shape: matchMedia("(max-width: 640px) and (orientation: portrait)").matches ? "tall" : "wide", voice: true, words: true, style: Object.keys(X.looks).find((k) => k === localStorage.getItem("daj.explainStyle")) || "night" };
  const sentences = (say) => say.split(/(?<=[.!?])\s+(?=\S)/).filter((s) => /[\p{L}\p{N}]/u.test(s));
  /** A scene nobody reads aloud. */
  const quiet = (say) => { const len = X.quiet(say); return { len, parts: [{ text: say, start: LEAD, end: len - 0.6 }], sounds: [] }; };

  // ---------- the voice ----------
  let heard = null; // the explainer opened last: reading takes a while, so it's kept
  /** DAJ's voice for one explainer. Scenes are read one after another. The one you're waiting for doesn't wait for one that's only read ahead. */
  function voiceOf(item, movie) {
    if (heard?.id === item.id) return heard;
    const ctx = new OfflineAudioContext(1, 1, 48000); // only opens sound files
    const jobs = new Map(); // scene -> { promise, value, asked }
    const line = [];
    let busy = 0;
    async function read(n) {
      const list = sentences(movie.scenes[n].say);
      const said = [];
      for (const text of list) { const { parts } = await api("/api/voice/read", { method: "POST", body: JSON.stringify({ text }) }); if (parts.length) said.push({ text, words: parts.join(" ") }); }
      // Starting the voice takes a few seconds, so it gets as many sentences at once as it takes.
      const turns = [];
      for (const s of said) { const now = turns.at(-1); if (now && now.words.length + s.words.length < 1100) { now.words += ` ${s.words}`; now.list.push(s); } else turns.push({ words: s.words, list: [s] }); }
      const scene = { parts: [], sounds: [], len: 0 };
      let at = LEAD;
      for (const turn of turns) {
        const r = await fetch("/api/voice/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: turn.words }) });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "DAJ's voice stopped.");
        const buffer = await ctx.decodeAudioData(await r.arrayBuffer());
        const cuts = [0, ...breaks(buffer.getChannelData(0), buffer.sampleRate, turn.list.map((s) => s.words.length)), buffer.duration];
        turn.list.forEach((s, i) => scene.parts.push({ text: s.text, start: at + cuts[i], end: at + cuts[i + 1] }));
        scene.sounds.push({ buffer, at });
        at += buffer.duration + 0.1;
      }
      scene.len = Math.max(at - 0.1 + REST, 4.5);
      return scene;
    }
    async function work(asked) {
      if (busy > (asked ? 1 : 0)) return;
      busy++;
      while (line.length && (busy === 1 || jobs.get(line[0]).asked)) { const n = line.shift(); const job = jobs.get(n); try { job.value = await read(n); job.ok(job.value); } catch (e) { jobs.delete(n); job.no(e); } }
      busy--;
    }
    heard = {
      id: item.id,
      ready: (n) => jobs.get(n)?.value || null,
      /** Read a scene. `asked` puts it first in line, otherwise it's read ahead. */
      get(n, asked = true) {
        let job = jobs.get(n);
        if (!job) { job = {}; job.promise = new Promise((ok, no) => Object.assign(job, { ok, no })); job.promise.catch(() => {}); jobs.set(n, job); line.push(n); }
        job.asked ||= asked;
        if (asked && line.includes(n)) { line.splice(line.indexOf(n), 1); line.unshift(n); }
        work(asked);
        return job.promise;
      },
      /** Stop reading ahead. What somebody waits for is still read. */
      rest() { for (const n of [...line]) if (!jobs.get(n).asked) { line.splice(line.indexOf(n), 1); jobs.delete(n); } },
    };
    return heard;
  }

  // ---------- the player ----------
  /** `tools`: { speak: is there a voice, note(text), ask(question), setKeys(fn), setStop(fn) } from studio.js. */
  function player(box, d, item, tools) {
    const movie = X.lesson(d);
    movie.look = look.style;
    const last = movie.scenes.length - 1;
    const voice = tools.speak ? voiceOf(item, movie) : null;
    const mute = movie.scenes.map((s) => quiet(s.say));
    const aloud = () => !!voice && look.voice;
    const scene = (i) => (aloud() && voice.ready(i)) || mute[i];
    const before = (i) => { let t = 0; for (let j = 0; j < i; j++) t += scene(j).len; return t; };
    const still = (i) => Math.max(0, scene(i).len - 0.4); // everything is on screen, and nothing fades yet
    let [n, t] = [0, 0]; // the scene, and the seconds since it began
    let on = false;
    let poster = true; // shows the finished picture of a scene, until you press Play
    let waiting = false;
    let run = 0; // counts jumps, so an old one can't finish later
    let fonts = false;
    let ctx = null;
    let zero = 0;
    let now = () => performance.now() / 1000;
    let playing = [];

    const pressed = (yes) => `aria-pressed="${yes}"`;
    box.innerHTML = `<div class="ex-stage"><canvas role="img" tabindex="0"></canvas><button type="button" class="ex-big" data-do="play" aria-label="Play">▶</button></div>
      <div class="ex-bar"><button type="button" class="btn btn-ghost sm" data-do="prev" aria-label="Scene before" title="Scene before (left arrow)">⏮</button><button type="button" class="btn btn-primary sm ex-play" data-do="play"></button><button type="button" class="btn btn-ghost sm" data-do="next" aria-label="Next scene" title="Next scene (right arrow)">⏭</button>
        <input type="range" min="0" step="0.1" aria-label="Place in the explainer" /><span class="hint ex-time"></span>
        ${voice ? `<button type="button" class="btn btn-outline sm" data-do="voice" ${pressed(look.voice)} title="DAJ's voice">🔊<span> Voice</span></button>` : ""}<button type="button" class="btn btn-outline sm" data-do="words" ${pressed(look.words)} title="Captions (C)">💬<span> Captions</span></button><button type="button" class="btn btn-outline sm" data-do="shape" ${pressed(look.shape === "tall")} title="Tall, for a phone">📱<span> Tall</span></button><select aria-label="Style" title="Style">${Object.entries(X.looks).map(([k, l]) => `<option value="${k}" ${k === look.style ? "selected" : ""}>${l.name}</option>`).join("")}</select>${document.fullscreenEnabled ? '<button type="button" class="btn btn-outline sm" data-do="full" title="Full screen (F)">⛶<span> Full screen</span></button>' : ""}</div>
      <ol class="ex-scenes">${movie.scenes.map((s, i) => `<li><button type="button" class="chip" data-scene="${i}">${i ? `${s.picture === "end" ? "✓" : i} ${esc(s.heading)}` : "Start"}</button></li>`).join("")}</ol>
      <div class="mm-note"><p class="ex-say"></p><button type="button" class="btn btn-outline sm" data-do="ask">Ask about this</button></div>
      ${d.checked ? `<p class="hint">${checkedLine(d.checked)}</p>` : ""}`;
    const stage = box.querySelector(".ex-stage");
    const canvas = box.querySelector("canvas");
    const range = box.querySelector("input");
    box.querySelector("select").onchange = (e) => { movie.look = look.style = e.target.value; localStorage.setItem("daj.explainStyle", look.style); show(); };
    const time = box.querySelector(".ex-time");
    const el = (name) => box.querySelector(name);

    // The captions of a scene are worked out once for each shape.
    const lines = new WeakMap();
    const caption = (at) => { const s = scene(n); let c = lines.get(s); if (!c) lines.set(s, (c = {})); return (c[look.shape] ||= X.captions(s.parts, look.shape)).find((x) => x.start <= at && at < x.end)?.text || ""; };
    function paint() {
      if (!fonts || !canvas.isConnected) return;
      const at = poster ? still(n) : Math.min(t, scene(n).len - 0.001);
      const [W, H] = X.SIZE[look.shape];
      const width = Math.max(W / 2, Math.min(W * 1.5, Math.round(canvas.clientWidth * devicePixelRatio) || W));
      if (Math.abs(canvas.width - width) > 2 || Math.abs(canvas.height / canvas.width - H / W) > 0.01) { canvas.width = width; canvas.height = Math.round((width * H) / W); }
      const [place, all] = [before(n) + (poster ? 0 : t), before(last + 1)];
      X.draw(canvas, movie, look.shape, n, at, scene(n).len, { caption: look.words && !poster ? caption(at) : "", done: document.fullscreenElement === stage ? place / all : -1 });
      if (range.max !== all.toFixed(1)) range.max = all.toFixed(1);
      if (Math.abs(range.value - place) > 0.05) range.value = place;
      range.style.setProperty("--done", `${(100 * place) / all}%`);
      const label = `${clock(place)} / ${clock(all)}`;
      if (time.textContent !== label) { time.textContent = label; range.setAttribute("aria-valuetext", `${label}, ${movie.scenes[n].heading || "Start"}`); }
    }
    /** What changes only with the scene, or with Play and Pause. */
    function show() {
      const s = movie.scenes[n];
      stage.style.background = X.looks[look.style].back;
      stage.className = `ex-stage ${look.shape}${on ? " on" : ""}${poster ? " poster" : ""}`;
      canvas.setAttribute("aria-label", `${s.heading || s.title}. ${s.say}`);
      const p = el(".ex-play");
      p.textContent = on ? "❚❚ Pause" : "▶ Play";
      p.title = `${on ? "Pause" : "Play"} (space)`;
      el(".ex-say").textContent = s.say;
      el('[data-do="ask"]').hidden = s.picture === "title" || s.picture === "end";
      el('[data-do="prev"]').disabled = n === 0;
      el('[data-do="next"]').disabled = n === last;
      box.querySelectorAll("[data-scene]").forEach((b) => { const here = Number(b.dataset.scene) === n; if (here && b.getAttribute("aria-current") !== "true") b.parentElement.parentElement.scrollTo({ left: b.offsetLeft - b.parentElement.parentElement.offsetLeft - 60, behavior: "smooth" }); b.classList.toggle("on", here); if (here) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
      paint();
    }
    const hush = () => { for (const s of playing) try { s.stop(); } catch { /* it had ended */ } playing = []; };
    /** Go to a moment. `flow` means the scene before just ended, so its picture stays until the voice is ready. */
    async function go(to, from = 0, flow = false) {
      const my = ++run;
      hush();
      waiting = false;
      if (on && aloud() && !voice.ready(to)) {
        if (!flow) n = to;
        waiting = poster = true;
        show();
        tools.note("DAJ is getting the voice ready…");
        let failed = "";
        try { await voice.get(to); } catch (e) { failed = e.message; }
        if (my !== run) return;
        if (failed) { look.voice = false; el('[data-do="voice"]').setAttribute("aria-pressed", "false"); }
        tools.note(failed ? `⚠ ${failed} It plays without the voice.` : "");
        waiting = false;
      }
      [n, t] = [to, Math.min(from, scene(to).len - 0.01)];
      if (on) {
        poster = false;
        const s = scene(n);
        if (aloud() && voice.ready(n)) {
          await ctx.resume();
          if (my !== run) return;
          now = () => ctx.currentTime;
          zero = ctx.currentTime + 0.05 - t;
          for (const { buffer, at } of s.sounds) { if (at + buffer.duration <= t) continue; const src = ctx.createBufferSource(); src.buffer = buffer; src.connect(ctx.destination); src.start(Math.max(0, zero + at), Math.max(0, t - at)); playing.push(src); }
          for (let i = n + 1; i <= last; i++) voice.get(i, false); // the rest is read ahead while you watch
        } else { now = () => performance.now() / 1000; zero = now() - t; }
      }
      show();
    }
    /** Moves on. A timer does it too, because a hidden window doesn't draw but can still talk. */
    function step() {
      if (!on || waiting) return;
      t = Math.max(0, now() - zero);
      if (t < scene(n).len) return;
      if (n < last) return void go(n + 1, 0, true);
      t = scene(n).len;
      pause();
    }
    let frame = 0;
    const loop = () => { frame = requestAnimationFrame(loop); if (!on || waiting) return; step(); if (on && !waiting) paint(); };
    loop();
    const timer = setInterval(step, 300);
    function pause() { if (!on) return; on = false; run++; waiting = false; hush(); tools.note(""); show(); }
    function play() {
      if (on) return pause();
      if (voice) ctx ||= new AudioContext(); // right on the click, or a phone keeps it silent
      on = true;
      const over = n === last && !poster && t >= scene(n).len - 0.05;
      go(over ? 0 : n, over || poster ? 0 : t);
    }
    const jump = (i) => { if (i < 0 || i > last) return; if (!on) poster = true; t = 0; go(i); };
    /** Change something without losing the place. */
    const keep = (change) => { const part = t / scene(n).len; change(); t = part * scene(n).len; if (on) go(n, t); else show(); };
    const press = (name, yes) => el(`[data-do="${name}"]`)?.setAttribute("aria-pressed", String(yes));
    const act = {
      play,
      prev: () => jump(n - 1),
      next: () => jump(n + 1),
      voice: () => keep(() => { look.voice = !look.voice; press("voice", look.voice); tools.note(""); }),
      words: () => { look.words = !look.words; press("words", look.words); paint(); },
      shape: () => { look.shape = look.shape === "tall" ? "wide" : "tall"; press("shape", look.shape === "tall"); show(); },
      full: () => { if (document.fullscreenElement) document.exitFullscreen(); else if (document.fullscreenEnabled) stage.requestFullscreen().then(() => canvas.focus(), () => tools.note("Full screen isn't allowed here.")); },
      ask: () => { const s = movie.scenes[n]; tools.ask(`Explain ${s.heading ? `"${s.heading}" from ` : ""}"${d.title}" step by step, using my class files, with a simple example.`); },
    };
    box.onclick = (e) => {
      const to = e.target.closest("[data-scene]")?.dataset.scene;
      if (to !== undefined) return jump(Number(to));
      act[e.target.closest("[data-do]")?.dataset.do || (e.target === canvas ? "play" : "")]?.();
    };
    range.oninput = () => { run++; hush(); waiting = on; poster = false; let at = Math.min(Number(range.value), before(last + 1) - 0.05); n = 0; while (n < last && at >= scene(n).len) at -= scene(n++).len; t = at; show(); };
    range.onchange = () => { if (on) go(n, t); };
    tools.setKeys((k) => {
      const name = { " ": "play", ArrowLeft: "prev", ArrowRight: "next", c: "words", f: "full" }[k.length === 1 ? k.toLowerCase() : k];
      if (!name || (k === " " && document.activeElement?.matches("button"))) return false; // a focused button does its own thing
      act[name]();
      return true;
    });
    const size = new ResizeObserver(paint);
    size.observe(canvas);
    tools.setStop(() => { on = false; run++; hush(); cancelAnimationFrame(frame); clearInterval(timer); size.disconnect(); voice?.rest(); ctx?.close().catch(() => {}); if (document.fullscreenElement === stage) document.exitFullscreen().catch(() => {}); });
    show();
    X.ready().finally(() => { fonts = true; paint(); });
    if (aloud()) for (const i of [0, 1]) voice.get(i, false); // so Play starts right away
  }
  /** What DAJ did with the AI's numbers. */
  function checkedLine(checked) {
    const [worked, right, dropped, fixed] = ["worked", "right", "dropped", "fixed"].map((k) => Number(checked[k]) || 0);
    const n = (count, what) => `${count} ${what}${count === 1 ? "" : "s"}`;
    const list = [worked ? `worked out ${n(worked, "answer")} itself` : "", right ? `checked ${n(right, "step")} with numbers` : "", fixed ? `corrected ${n(fixed, "value")} from your files` : ""].filter(Boolean);
    const did = list.length > 2 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list.join(" and ");
    return `${did ? `DAJ ${did}. ` : ""}${dropped ? `${n(dropped, "line")} of math didn't add up and ${dropped === 1 ? "was" : "were"} left out. ` : ""}The pictures are drawn by DAJ, the AI only writes the script.`;
  }

  // ---------- the video ----------
  /** Everything film.js needs to save the explainer the way you watched it: with or without voice and captions. */
  async function movie(item, shape, { speak, tell, signal }) {
    const film = X.lesson(item.data);
    film.look = look.style;
    const voice = speak && look.voice ? voiceOf(item, film) : null;
    const gone = new Promise((_, no) => { signal.addEventListener("abort", () => no(new DOMException("Stopped", "AbortError")), { once: true }); });
    gone.catch(() => {});
    await X.ready();
    const scenes = [];
    for (const [i, s] of film.scenes.entries()) {
      if (voice && !voice.ready(i)) tell(`Reading the script aloud (${i + 1} of ${film.scenes.length})…`);
      scenes.push(voice ? await Promise.race([voice.get(i), gone]) : quiet(s.say));
    }
    let seconds = 0;
    const starts = scenes.map((s) => { const at = seconds; seconds += s.len; return at; });
    const words = scenes.map((s) => (look.words ? X.captions(s.parts, shape) : []));
    const [width, height] = X.SIZE[shape].map((v) => v * 1.5);
    return {
      width, height, fps: 30, seconds,
      sounds: scenes.flatMap((s, i) => s.sounds.map(({ buffer, at }) => ({ buffer, at: starts[i] + at }))),
      draw(canvas, t) {
        const i = Math.max(0, starts.findLastIndex((s) => s <= t));
        const at = t - starts[i];
        X.draw(canvas, film, shape, i, at, scenes[i].len, { caption: words[i].find((c) => c.start <= at && at < c.end)?.text || "", done: t / seconds });
      },
    };
  }

  window.dajExplainPlay = { player, movie, clock };
})();
