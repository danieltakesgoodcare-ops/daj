// DAJ's opening cartoon: the DJ says hi, gets chased by a little zipped bomb, and the burst opens the file manager.
// It can always be skipped, never flashes, stays silent until sound is turned on, and touches no files.
// Uses $, api, state and saveSettings from app.js.
"use strict";

(() => {
  const box = $("intro");
  const stage = $("introStage");
  // Seconds from the start.
  const T = { hello: 0.9, bomb: 3.4, run: 4.9, lane2: 6.1, lane3: 7.4, stop: 8.3, boom: 9.1, back: 9.6, end: 12.2 };
  const LAG = 0.42; // how far the bomb is behind the DJ
  const LINES = [
    [T.hello, T.bomb, "Welcome to DAJ, your file explorer manager!"],
    [T.bomb, T.run, "Wait… who zipped a bomb?!"],
    [T.back + 0.2, T.end, "Just kidding! Your files are safe. Let's organize them."],
  ];
  const COLORS = ["#f2b84b", "#5fb3aa", "#f4f1ea", "#e8795a"];

  const DJ = `
    <g id="djLegL"><path d="M-9 -34 L-10 -4" stroke="#2b3440" stroke-width="12" stroke-linecap="round"/><path d="M-12 -2 h12" stroke="#f4f1ea" stroke-width="8" stroke-linecap="round"/></g>
    <g id="djLegR"><path d="M9 -34 L8 -4" stroke="#2b3440" stroke-width="12" stroke-linecap="round"/><path d="M6 -2 h12" stroke="#f4f1ea" stroke-width="8" stroke-linecap="round"/></g>
    <g id="djArmB"><path d="M-17 -70 L-28 -48" stroke="#17504c" stroke-width="11" stroke-linecap="round"/><circle cx="-29" cy="-45" r="6.5" fill="#c98a5e"/></g>
    <rect x="-22" y="-82" width="44" height="52" rx="15" fill="#23736d"/>
    <path d="M-12 -44 h24 v8 h-24z" fill="#17504c"/>
    <path id="djD" d="M-5 -67 h5 a8.500 8.500 0 0 1 0 17 h-5z" fill="none" stroke="#f2b84b" stroke-width="4"/>
    <g id="djHead">
      <circle cx="0" cy="-105" r="26" fill="#c98a5e"/>
      <path d="M-26 -108 C-28 -140 28 -140 26 -108 C16 -120 -10 -122 -26 -108z" fill="#2a1d1a"/>
      <rect x="-13" y="-112" width="17" height="11" rx="4" fill="#12181c"/><rect x="7" y="-112" width="17" height="11" rx="4" fill="#12181c"/><path d="M3 -108 h5" stroke="#12181c" stroke-width="3"/>
      <path id="djSmile" d="M-2 -94 q8 8 16 0" fill="none" stroke="#5a2f1d" stroke-width="3" stroke-linecap="round"/>
      <ellipse id="djGasp" cx="7" cy="-91" rx="5" ry="6" fill="#5a2f1d"/>
      <path d="M-27 -108 a27 28 0 0 1 54 0" fill="none" stroke="#f2b84b" stroke-width="6"/>
      <rect x="-33" y="-115" width="12" height="24" rx="6" fill="#f2b84b"/><rect x="22" y="-115" width="10" height="24" rx="5" fill="#d99a2b"/>
    </g>
    <g id="djArmF"><path d="M17 -70 L29 -49" stroke="#2b8a83" stroke-width="11" stroke-linecap="round"/><circle cx="30" cy="-46" r="6.5" fill="#c98a5e"/></g>`;
  const DECK = `
    <rect x="-74" y="-40" width="148" height="40" rx="8" fill="#2b3440"/><rect x="-74" y="-40" width="148" height="9" rx="4" fill="#3b4654"/>
    <g class="disc"><ellipse cx="-38" cy="-42" rx="28" ry="8" fill="#12181c" stroke="#56636d" stroke-width="1.500"/><ellipse cx="-38" cy="-42" rx="9" ry="3" fill="#f2b84b"/></g>
    <g class="disc"><ellipse cx="38" cy="-42" rx="28" ry="8" fill="#12181c" stroke="#56636d" stroke-width="1.500"/><ellipse cx="38" cy="-42" rx="9" ry="3" fill="#e8795a"/></g>
    <text x="0" y="-11" text-anchor="middle" font-size="17" font-weight="800" letter-spacing="3" fill="#f2b84b">DAJ</text>`;
  const BOMB = `
    <g id="bombLegL"><path d="M-10 -14 v10 h-6" fill="none" stroke="#8b98a8" stroke-width="5" stroke-linecap="round"/></g>
    <g id="bombLegR"><path d="M10 -14 v10 h6" fill="none" stroke="#8b98a8" stroke-width="5" stroke-linecap="round"/></g>
    <g id="bombBody">
      <path d="M8 -70 C12 -88 26 -84 28 -94" fill="none" stroke="#d8c7a0" stroke-width="4" stroke-linecap="round"/>
      <g id="spark"><circle cx="28" cy="-96" r="7" fill="#f2b84b"/><circle cx="28" cy="-96" r="3.500" fill="#fff4d6"/></g>
      <rect x="-9" y="-74" width="20" height="11" rx="3" fill="#5a6675"/>
      <circle cx="0" cy="-39" r="29" fill="#39434f"/><path d="M-19 -50 a22 22 0 0 1 12 -11" fill="none" stroke="#7b8898" stroke-width="4" stroke-linecap="round"/>
      <path d="M0 -24 V-12" stroke="#f2b84b" stroke-width="7" stroke-dasharray="2.500 2"/><rect x="-4" y="-29" width="8" height="8" rx="2" fill="#f2b84b"/>
      <circle cx="-9" cy="-44" r="6" fill="#fff"/><circle cx="11" cy="-44" r="6" fill="#fff"/><circle cx="-7" cy="-43" r="2.800" fill="#12181c"/><circle cx="13" cy="-43" r="2.800" fill="#12181c"/>
      <path d="M-16 -54 l11 4 M18 -54 l-11 4" stroke="#12181c" stroke-width="3.500" stroke-linecap="round"/>
    </g>`;

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const part = (t, a, b) => clamp((t - a) / (b - a));
  const mix = (a, b, k) => a + (b - a) * k;
  const pop = (k) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; // goes slightly past, then settles
  const place = (el, x, y, s = 1, flip = 1, turn = 0) => el.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(s * flip).toFixed(3)} ${s.toFixed(3)}) rotate(${turn.toFixed(1)})`);
  const swing = (id, angle, x, y) => $(id).setAttribute("transform", `rotate(${angle.toFixed(1)} ${x} ${y})`);

  let show = null; // the showing in progress

  // ---------- drawing ----------
  /** Where a runner is at time t. They cross the bottom, then the top, then run in to the middle. */
  function lane(t, w, h, s, stopX) {
    const out = 90 * s;
    const floor = h - 36;
    if (t < T.lane2) return { x: mix(100 * s, w + out, part(t, T.run, T.lane2 - 0.05)), y: floor, flip: 1 };
    if (t < T.lane3) return { x: mix(w + out, -out, part(t, T.lane2, T.lane3 - 0.05)), y: h * 0.42, flip: -1 };
    return { x: mix(-out, stopX, part(t, T.lane3, T.stop)), y: h * 0.68, flip: 1 };
  }

  function draw(t) {
    const w = box.clientWidth;
    const h = box.clientHeight;
    const s = clamp(Math.min(w / 900, h / 620), 0.62, 1.25);
    stage.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const beat = Math.sin(t * Math.PI * 4);
    const running = t >= T.run && t < T.stop;
    const floor = h - 36;

    // The DJ
    let dj = { x: 100 * s, y: floor, flip: 1 };
    if (t < T.run) dj.y = floor - 22 * s + (1 - pop(part(t, 0.1, 0.8))) * 220 * s;
    else if (t < T.boom) dj = lane(t, w, h, s, w / 2 + 75 * s);
    else dj = { x: w / 2, y: h * 0.72 + (1 - pop(part(t, T.back, T.back + 0.5))) * h * 0.6, flip: 1 };
    if (t >= T.stop && t < T.boom) dj.flip = -1; // turns to face the bomb
    const step = running ? Math.sin(t * 22) : 0;
    const scared = t >= T.bomb && t < T.boom;
    place($("introDj"), dj.x, dj.y - Math.abs(step) * 7 * s, s * 1.15, dj.flip, running ? 7 : 0);
    $("introDj").style.display = t >= T.boom && t < T.back ? "none" : "";
    swing("djLegL", step * 42, -9, -34);
    swing("djLegR", -step * 42, 9, -34);
    const waving = t >= T.back || (t > T.hello && t < T.hello + 1.4);
    swing("djArmF", running ? -70 + step * 45 : waving ? -92 + Math.sin(t * 11) * 16 : scared ? -110 : beat * 9, 17, -70);
    swing("djArmB", running ? 70 + step * 45 : scared ? 110 : -beat * 9, -17, -70);
    swing("djHead", running || scared ? 0 : beat * 4, 0, -82);
    $("djD").setAttribute("transform", dj.flip < 0 ? "translate(3.5 0) scale(-1 1)" : ""); // keep the letter readable
    $("djSmile").style.display = scared ? "none" : "";
    $("djGasp").style.display = scared ? "" : "none";

    // The turntables stay in the corner and slide away when the chase starts
    place($("introDeck"), 100 * s, floor + (1 - pop(part(t, 0, 0.6))) * 160 * s + part(t, T.run, T.run + 0.5) * 160 * s, s * 1.15);
    stage.querySelectorAll(".disc").forEach((d, i) => d.setAttribute("transform", `translate(0 ${(beat * (i ? -1 : 1)).toFixed(1)})`));

    // The bomb
    const bombOn = t >= T.bomb && t < T.boom;
    $("introBomb").style.display = bombOn ? "" : "none";
    if (bombOn) {
      const bt = t - LAG;
      const waitX = Math.min(w - 60 * s, 430 * s);
      let b = { x: waitX, y: floor - Math.abs(Math.cos(part(t, T.bomb, T.bomb + 0.8) * Math.PI * 1.5)) * (1 - part(t, T.bomb, T.bomb + 0.8)) * h * 0.8, flip: -1 };
      if (t >= T.run && bt < T.run) b = { x: mix(waitX, -70 * s, part(t, T.run, T.run + LAG)), y: floor, flip: -1 }; // ducks out, then follows
      else if (bt >= T.run) b = lane(bt, w, h, s, w / 2 - 45 * s);
      if (bt >= T.run && bt < T.lane2) b.x = mix(-70 * s, w + 90 * s, part(bt, T.run, T.lane2 - 0.05));
      const bs = bt >= T.run && bt < T.stop ? Math.sin(t * 26) : 0;
      place($("introBomb"), b.x, b.y - Math.abs(bs) * 6 * s, s * (1 + 0.55 * part(t, T.stop + LAG, T.boom) ** 2), b.flip);
      swing("bombLegL", bs * 35, -10, -14);
      swing("bombLegR", -bs * 35, 10, -14);
      swing("bombBody", bs * 5, 0, -20);
      $("spark").setAttribute("transform", `translate(28 -96) scale(${(1 + Math.sin(t * 6) * 0.15).toFixed(2)}) translate(-28 96)`); // a slow glow, not a flicker
    }

    // One burst of papers
    const age = t - T.boom;
    $("introBurst").style.display = age >= 0 ? "" : "none";
    if (age >= 0) {
      const cx = w / 2;
      const cy = h * 0.6;
      $("introRing").setAttribute("cx", cx);
      $("introRing").setAttribute("cy", cy);
      $("introRing").setAttribute("r", Math.sqrt(clamp(age / 0.9)) * Math.max(w, h) * 0.5);
      $("introRing").setAttribute("opacity", 0.45 * (1 - clamp(age / 0.9)));
      show.papers.forEach((p) => {
        const reach = (1 - Math.exp(-age * 3)) * p.speed * Math.max(w, h) * 0.6;
        place(p.el, cx + Math.cos(p.angle) * reach, cy + Math.sin(p.angle) * reach * 0.8 + age * age * 120, p.size * s, 1, p.turn * age);
        p.el.setAttribute("opacity", 1 - part(age, 1.6, 2.6));
      });
    }

    // Speech
    const line = LINES.find(([a, b]) => t >= a && t < b);
    const bubble = $("introText");
    const text = line ? line[2] : "";
    if (bubble.textContent !== text) bubble.textContent = text;
    bubble.classList.toggle("on", !!line);
    if (line) {
      const left = clamp(dj.x - (t >= T.back ? bubble.offsetWidth / 2 : 20), 12, Math.max(12, w - bubble.offsetWidth - 12));
      bubble.style.left = `${left}px`;
      bubble.style.top = `${Math.max(64, h - (h - (t >= T.back ? h * 0.72 : floor - 22 * s)) - 172 * s - bubble.offsetHeight)}px`;
    }
    box.style.opacity = 1 - part(t, T.end - 0.4, T.end);
  }

  // ---------- sound (made on the spot, so there are no music files) ----------
  function makeSound() {
    const ctx = new AudioContext();
    const out = ctx.createGain();
    out.gain.value = 0.16;
    out.connect(ctx.destination);
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    noise.getChannelData(0).forEach((_, i, a) => { a[i] = Math.random() * 2 - 1; });
    const fade = (node, volume, length) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(volume, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length);
      node.connect(g).connect(out);
      node.start();
      node.stop(ctx.currentTime + length);
    };
    const tone = (type, from, to, volume, length) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(from, ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + length);
      fade(o, volume, length);
    };
    const hiss = (type, frequency, volume, length) => {
      const n = ctx.createBufferSource();
      const f = ctx.createBiquadFilter();
      n.buffer = noise;
      f.type = type;
      f.frequency.value = frequency;
      n.connect(f);
      const g = ctx.createGain();
      g.gain.setValueAtTime(volume, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + length);
      f.connect(g).connect(out);
      n.start();
      n.stop(ctx.currentTime + length);
    };
    const BASS = [55, 55, 65.4, 55, 73.4, 65.4, 55, 49];
    return {
      step(n, fast) {
        if (n % 4 === 0) tone("sine", 130, 42, 1, 0.22);
        if (n % 4 === 2) hiss("highpass", 7000, 0.3, 0.06);
        if (n % 2 === 0) tone("triangle", BASS[(n / 2) % 8] * (fast ? 2 : 1), BASS[(n / 2) % 8] * (fast ? 2 : 1), 0.5, 0.16);
      },
      boom() { tone("sine", 110, 28, 1, 0.9); hiss("lowpass", 900, 0.8, 0.8); },
      tada() { [262, 330, 392, 523].forEach((f) => tone("triangle", f, f, 0.3, 1.2)); },
      stop: () => ctx.close().catch(() => {}),
    };
  }

  function setSound(on) {
    if (!show) return;
    if (on && !show.sound) show.sound = makeSound();
    if (!on && show.sound) { show.sound.stop(); show.sound = null; }
    $("introSound").textContent = on ? "Sound on" : "Sound off";
    $("introSound").setAttribute("aria-pressed", String(on));
  }

  function playSound(before, t) {
    if (!show.sound) return;
    const pace = (x) => (x < T.run ? x / 0.136 : T.run / 0.136 + (x - T.run) / 0.1);
    if (t < T.boom && Math.floor(pace(t)) !== Math.floor(pace(before))) show.sound.step(Math.floor(pace(t)), t >= T.run);
    if (before < T.boom && t >= T.boom) show.sound.boom();
    if (before < T.back && t >= T.back) show.sound.tada();
  }

  // ---------- showing it ----------
  function play({ opening = false } = {}) {
    if (show) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    stage.innerHTML = `<g id="introBurst"><circle id="introRing" fill="none" stroke="#f2b84b" stroke-width="10"/></g><g id="introDj">${DJ}</g><g id="introDeck">${DECK}</g><g id="introBomb">${BOMB}</g>`;
    const papers = Array.from({ length: 44 }, (_, i) => {
      const el = document.createElementNS("http://www.w3.org/2000/svg", "g");
      const color = COLORS[i % COLORS.length];
      el.innerHTML = i % 3 ? `<path d="M-13 -17 h18 l8 8 v26 h-26z" fill="${color}"/><path d="M-8 -3 h15 M-8 3 h15 M-8 9 h10" stroke="#12181c" stroke-opacity=".45" stroke-width="2"/>`
        : `<path d="M-18 -12 h13 l4 5 h19 v20 h-36z" fill="${color}"/><path d="M-18 -3 h36" stroke="#12181c" stroke-opacity=".3" stroke-width="2"/>`;
      $("introBurst").append(el);
      return { el, angle: (i / 44) * Math.PI * 2 + (i % 5) * 0.09, speed: 0.45 + ((i * 37) % 60) / 100, size: 0.9 + ((i * 13) % 10) / 12, turn: ((i * 71) % 400) - 200 };
    });
    show = { opening, papers, t: 0, last: performance.now(), frame: 0, sound: null };
    box.style.opacity = 1;
    $("introSkip").textContent = still ? "Let's go" : "Skip";
    $("introSound").classList.toggle("hidden", still);
    box.showModal();
    $("introSkip").focus();
    if (still) { // for people who turn animations off in Windows: one calm picture
      draw(T.hello + 1.4);
      return;
    }
    setSound(!!state.settings?.introSound);
    const frame = (now) => {
      if (!show) return;
      const before = show.t;
      show.t += Math.min(0.1, Math.max(0, (now - show.last) / 1000)); // after a hiccup, carry on instead of jumping
      show.last = now;
      if (show.t >= T.end) return finish();
      if (show.opening && before < T.back && show.t >= T.back) openManager(); // ready behind the cartoon before it fades
      draw(show.t);
      playSound(before, show.t);
      show.frame = requestAnimationFrame(frame);
    };
    draw(0);
    show.frame = requestAnimationFrame(frame);
  }

  // Someone new starts by adding classes. Everyone else lands on Today, and so does someone without an AI model: the Download button is there.
  const openManager = () => { if (state.status.models.length && !window.courseChoices?.().length && $("organizer").classList.contains("hidden")) $("openOrganizer").click(); };

  function finish() {
    if (!show) return;
    const { opening, frame, sound } = show;
    cancelAnimationFrame(frame);
    sound?.stop();
    show = null;
    if (box.open) box.close();
    stage.replaceChildren();
    if (!opening) return;
    saveSettings({ introSeen: true }).catch(() => {}); // if this fails, the intro just plays again next time
    openManager();
  }

  $("introSkip").addEventListener("click", finish);
  box.addEventListener("cancel", (e) => { e.preventDefault(); finish(); }); // Esc
  box.addEventListener("close", finish);
  $("introSound").addEventListener("click", () => {
    const on = !show?.sound;
    setSound(on);
    saveSettings({ introSound: on }).catch(() => {});
  });

  $("openSettings").addEventListener("click", () => { $("introAlways").checked = !!state.settings?.introAlways; });
  $("introAlways").addEventListener("change", (e) => saveSettings({ introAlways: e.target.checked }).catch((err) => { e.target.checked = !e.target.checked; alert(err.message); }));
  $("introReplay").addEventListener("click", () => { $("settingsDialog").close(); play(); });

  if (new URLSearchParams(location.search).has("examples")) return; // the Examples window shows only examples
  api("/api/settings").then((s) => {
    state.settings ||= s;
    if (!s.introSeen || s.introAlways) play({ opening: true });
  }).catch(() => {}); // the rest of DAJ shows any problem
})();
