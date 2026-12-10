// Talk to DAJ: ask out loud, and hear answers read back. Uses $, api, state and renderMessages from app.js.
"use strict";

(() => {
  const RATE = 16000;
  const MAX_SECONDS = 120;
  let can = { listen: false, speak: false };
  let talk = null; // the question being recorded or written down
  let reading = null; // the answer being read aloud
  let problem = "";

  // ---------- asking out loud ----------
  function drawTalk() {
    const b = $("talkBtn");
    b.textContent = !talk ? "🎤 Talk" : talk.state === "on" ? `■ Done talking ${Math.floor(talk.bytes / RATE / 2)}s` : talk.state === "writing" ? "Writing it down…" : "Starting…";
    b.setAttribute("aria-pressed", String(!!talk));
    b.disabled = !!talk && talk.state !== "on";
    b.style.setProperty("--level", talk?.state === "on" ? Math.min(1, talk.peak * 2) : 0);
    $("voiceNote").textContent = problem || (talk?.state === "on" ? "Listening. Press Done talking, or Esc to cancel. You can fix the words before you send." : "");
  }
  async function closeMic(t) {
    if (t.node) await new Promise((done) => { t.flushed = done; t.node.port.postMessage("flush"); setTimeout(done, 1000); });
    t.stream?.getTracks().forEach((track) => track.stop());
    await t.context?.close().catch(() => {});
  }
  async function start() {
    stopReading();
    problem = "";
    const t = talk = { state: "starting", pieces: [], bytes: 0, peak: 0, loudest: 0 };
    drawTalk();
    try {
      t.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      t.context = new AudioContext({ sampleRate: RATE });
      await t.context.audioWorklet.addModule("/recorder-worklet.js");
      t.node = new AudioWorkletNode(t.context, "daj-recorder", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      t.node.port.onmessage = ({ data }) => {
        if (data.flushed) return t.flushed?.();
        t.pieces.push(data.samples);
        t.bytes += data.samples.byteLength;
        t.peak = data.peak;
        t.loudest = Math.max(t.loudest, data.peak);
        if (talk === t) drawTalk();
        if (t.state === "on" && t.bytes >= MAX_SECONDS * RATE * 2) finish();
      };
      t.stream.getAudioTracks()[0].addEventListener("ended", () => { if (talk === t && t.state === "on") finish(); });
      t.context.createMediaStreamSource(t.stream).connect(t.node);
      await t.context.resume();
      if (talk !== t) return closeMic(t); // canceled meanwhile
      t.state = "on";
    } catch (e) {
      await closeMic(t);
      if (talk === t) { talk = null; problem = micProblem(e); }
    }
    drawTalk();
  }
  async function finish() {
    const t = talk;
    t.state = "writing";
    drawTalk();
    await closeMic(t);
    try {
      if (!t.bytes || t.loudest < 0.005) throw new Error("DAJ didn't hear anything. Check that your microphone isn't muted, then try again.");
      const { text } = await api("/api/voice/listen", { method: "POST", body: new Blob(t.pieces).slice(0, MAX_SECONDS * RATE * 2), headers: { "Content-Type": "application/octet-stream" } });
      if (talk !== t) return;
      if (!text) throw new Error("DAJ couldn't make out any words. Try again a little closer to the microphone.");
      const box = $("input");
      box.value = box.value.trim() ? `${box.value.trimEnd()} ${text}` : text;
      box.focus();
      renderNote();
    } catch (e) {
      if (talk === t) problem = e.message;
    }
    if (talk === t) talk = null;
    drawTalk();
  }
  function cancel() {
    const t = talk;
    talk = null;
    if (t?.state === "on") closeMic(t); // while it's starting, start() closes it
    drawTalk();
  }

  // ---------- reading aloud ----------
  function stopReading() {
    const r = reading;
    reading = null;
    if (!r) return;
    r.abort.abort();
    r.audio?.pause();
    r.done?.();
    renderMessages();
  }
  async function read(answer) {
    stopReading();
    problem = "";
    const r = reading = { answer, abort: new AbortController(), audio: null, started: false };
    renderMessages();
    const post = (route, body) => fetch(`/api/voice/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: r.abort.signal })
      .then(async (x) => { if (!x.ok) throw new Error((await x.json().catch(() => ({}))).error || "DAJ couldn't read that aloud."); return x; });
    try {
      const { parts } = await (await post("read", { text: answer.content })).json();
      const get = (i) => { const p = i < parts.length ? post("say", { text: parts[i] }).then((x) => x.blob()) : Promise.resolve(null); p.catch(() => {}); return p; };
      let next = get(0);
      for (let i = 0; i < parts.length; i++) {
        const sound = await next;
        if (reading !== r) return;
        next = get(i + 1); // made while this piece plays, so there's no long gap
        const url = URL.createObjectURL(sound);
        try {
          r.audio = new Audio(url);
          const ended = new Promise((done, no) => { r.done = done; r.audio.onended = done; r.audio.onerror = () => no(new Error("DAJ couldn't play the sound.")); });
          ended.catch(() => {});
          await r.audio.play();
          if (!r.started) { r.started = true; renderMessages(); }
          await ended;
        } finally { URL.revokeObjectURL(url); }
        if (reading !== r) return;
      }
    } catch (e) {
      if (reading === r) problem = e.message;
    }
    if (reading === r) { reading = null; r.abort.abort(); renderMessages(); }
    drawTalk();
  }

  const answerAt = (key) => { const [mi, ai] = key.split(":"); const m = state.current?.messages[mi]; return ai === "c" ? m?.comparison : m?.answers[ai]; };
  const drawAloud = () => {
    const on = !!state.settings.readAloud;
    $("aloudBtn").textContent = on ? "🔊 Reading answers" : "🔈 Read answers";
    $("aloudBtn").setAttribute("aria-pressed", String(on));
  };

  window.voice = {
    /** The small button on a finished answer. */
    button(answer, key) {
      if (!key || !can.speak || answer.state !== "done") return "";
      const label = reading?.answer !== answer ? "Read aloud" : reading.started ? "Stop reading" : "Getting ready… (stop)";
      return `<button class="lec-link" data-read="${key}">${label}</button>`;
    },
    /** A new answer just finished. Never speaks up while a lecture is recording, or over a chat you've left. */
    answered(chat, message) {
      if (can.speak && state.settings.readAloud && !message.council && !talk && state.current === chat && message.answers[0].state === "done" && !window.lectureRecording?.()) read(message.answers[0]);
    },
    /** Stop if the answer being read is no longer on screen. */
    check() {
      const r = reading;
      if (r && !state.current?.messages.some((m) => m.comparison === r.answer || m.answers?.includes(r.answer))) { reading = null; r.abort.abort(); r.audio?.pause(); r.done?.(); }
    },
  };

  $("talkBtn").addEventListener("click", () => (talk ? finish() : start()));
  $("aloudBtn").addEventListener("click", async () => {
    await saveSettings({ readAloud: !state.settings.readAloud });
    if (!state.settings.readAloud) stopReading();
    drawAloud();
  });
  $("messages").addEventListener("click", (e) => {
    const key = e.target.closest("[data-read]")?.dataset.read;
    if (!key) return;
    const answer = answerAt(key);
    if (reading?.answer === answer) stopReading(); else if (answer) read(answer);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
    if (talk) cancel(); else stopReading();
  });

  (async () => {
    can = await api("/api/voice").catch(() => can);
    state.settings ||= await api("/api/settings");
    $("talkBtn").classList.toggle("hidden", !can.listen);
    $("aloudBtn").classList.toggle("hidden", !can.speak);
    drawTalk();
    drawAloud();
    renderMessages();
  })();
})();
