// DAJ lecture screen: record, then read the transcript beside related notes. Uses $, api, esc and state from app.js.
"use strict";

(() => {
  const root = $("lectures");
  const RATE = 16000;
  const LIMIT_SECONDS = 7.9 * 3600;
  const view = { info: null, open: null, message: null, busy: false };
  const form = { course: "", lecture: "", topic: "", touched: false };
  let rec = null; // the recording in progress; `pieces` holds audio that isn't on disk yet
  let poll = 0;
  window.lectureRecording = () => !!rec; // so DAJ never talks during class

  const clock = (s) => { s = Math.floor(s); const p = (n) => String(n).padStart(2, "0"); return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; };
  const post = (route, body = {}) => api(`/api/lectures/${route}`, { method: "POST", body: JSON.stringify(body) });
  const recorded = () => (rec ? rec.bytes / (RATE * 2) : 0);
  const titleOf = (m) => `${m.course || "No class"}${m.lecture ? ` lecture ${m.lecture}` : ""}`;
  const dateOf = (m) => new Date(m.startedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  // ---------- microphone ----------
  async function openMic() {
    // Noise removal is off because it can erase a professor who is far from the laptop.
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    const context = new AudioContext({ sampleRate: RATE });
    try {
      await context.audioWorklet.addModule("/recorder-worklet.js");
      const node = new AudioWorkletNode(context, "daj-recorder", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      const mic = { stream, context, node, flushed: null };
      node.port.onmessage = ({ data }) => {
        if (data.flushed) return mic.flushed?.();
        if (!rec) return;
        rec.pieces.push(data.samples);
        rec.bytes += data.samples.byteLength;
        rec.peak = data.peak;
        rec.lastPiece = Date.now();
        if (data.peak > 0.01) rec.lastSound = Date.now();
        upload();
        tick();
        if (recorded() > LIMIT_SECONDS) pause("DAJ paused because this recording is almost 8 hours long. Stop and save it, then start a new one.");
      };
      stream.getAudioTracks()[0].addEventListener("ended", () => { if (rec?.mic === mic) pause("The microphone was disconnected, so DAJ paused. Everything up to then is safe."); });
      context.createMediaStreamSource(stream).connect(node);
      await context.resume();
      return mic;
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      context.close();
      throw e;
    }
  }

  async function closeMic() {
    const mic = rec.mic;
    rec.mic = null;
    if (!mic) return;
    await new Promise((done) => { mic.flushed = done; mic.node.port.postMessage("flush"); setTimeout(done, 1000); });
    mic.stream.getTracks().forEach((t) => t.stop());
    await mic.context.close().catch(() => {});
  }

  /** Send waiting audio to DAJ's folder in order. Failed pieces stay in line and are tried again. */
  function upload() {
    const r = rec;
    if (!r || r.sending || !r.pieces.length) return r?.sending;
    r.sending = (async () => {
      while (r.pieces.length) {
        const count = Math.min(r.pieces.length, 30);
        const batch = new Blob(r.pieces.slice(0, count));
        try {
          await api(`/api/lectures/${r.id}/audio?offset=${r.saved}`, { method: "POST", body: batch, headers: { "Content-Type": "application/octet-stream" } });
          r.pieces.splice(0, count);
          r.saved += batch.size;
          r.problem = "";
        } catch (e) {
          r.problem = `DAJ can't save the audio right now: ${e.message}`;
          break; // the timer below, or Stop, tries again
        }
      }
      r.sending = null;
    })();
    return r.sending;
  }

  // ---------- recording ----------
  async function act(action) {
    if (view.busy) return;
    view.busy = true;
    view.message = null;
    render();
    try { await action(); } catch (e) { view.message = { error: true, text: micProblem(e) }; }
    view.busy = false;
    render();
  }

  async function startRecording() {
    const { id } = await post("start");
    const now = Date.now();
    rec = { id, pieces: [], bytes: 0, saved: 0, peak: 0, lastPiece: now, lastSound: now, problem: "", sending: null, mic: null };
    try {
      rec.mic = await openMic();
    } catch (e) {
      rec = null;
      await post(`${id}/discard`).catch(() => {});
      throw e;
    }
    window.dajApp?.recording(true);
  }

  async function pause(text) {
    if (!rec?.mic) return;
    await closeMic();
    if (text) view.message = { error: true, text };
    render();
  }

  async function resumeRecording() {
    rec.mic = await openMic();
    rec.lastPiece = rec.lastSound = Date.now();
  }

  async function stopRecording() {
    await closeMic();
    await upload();
    if (rec.pieces.length) await upload();
    if (rec.pieces.length) throw new Error(`${rec.problem} Keep DAJ open and press Stop and save to try again.`);
    if (rec.bytes) {
      const saved = await post(`${rec.id}/finish`, { course: form.course, lecture: form.lecture, topic: form.topic });
      view.message = { text: `Saved to ${saved.audio}` };
    } else {
      await post(`${rec.id}/discard`);
      view.message = { error: true, text: "No sound came from the microphone, so there was nothing to save." };
    }
    rec = null;
    window.dajApp?.recording(false);
    form.touched = false;
    await refresh();
  }

  // ---------- data ----------
  async function refresh() {
    view.info = await api("/api/lectures");
    if (!rec && !form.touched) Object.assign(form, { course: view.info.now.course, lecture: view.info.now.lecture, topic: "" });
    clearTimeout(poll);
    if (view.info.lectures.some((m) => m.state === "waiting" || m.state === "transcribing")) poll = setTimeout(update, 1500);
  }

  /** Follow a transcript being made without disturbing typing or playback. */
  async function update() {
    try { await refresh(); } catch { poll = setTimeout(update, 5000); return; }
    if ($("lecList")) $("lecList").innerHTML = listHtml();
    const m = view.open && view.info.lectures.find((x) => x.id === view.open.id);
    if (!m) return;
    if (m.state === "done" && view.open.state !== "done") { await openLecture(m.id).catch(() => {}); render(); }
    else if ($("lecProgress")) $("lecProgress").textContent = stateText(m);
  }

  async function openLecture(id) {
    view.open = { ...(await api(`/api/lectures/${id}`)), related: null };
    if (view.open.state !== "done") return;
    api(`/api/lectures/${id}/related`).then((r) => r.files, () => []).then((files) => {
      if (view.open?.id !== id) return;
      view.open.related = files;
      if ($("lecRelated")) $("lecRelated").innerHTML = relatedHtml(view.open);
    });
  }

  // ---------- screen ----------
  function stateText(m) {
    if (m.state === "recording") return `Not saved yet · ${clock(m.seconds)}`;
    if (m.state === "waiting") return "Waiting to make the transcript";
    if (m.state === "transcribing") return `Making the transcript… ${m.progress || 0}%`;
    if (m.state === "failed") return `No transcript: ${m.error}`;
    if (m.state === "audio-only") return "Audio only";
    return "Transcript ready";
  }

  function recorderHtml() {
    const { classes, folder, canTranscribe } = view.info;
    const off = view.busy ? "disabled" : "";
    return `<div class="lec-card">
      <div class="org-two">
        <label class="field">Class
          <select id="lecCourse"><option value="">No class yet</option>${classes.map((c) => `<option value="${esc(c.code)}" ${c.code === form.course ? "selected" : ""}>${esc(c.code)}${c.name ? ` ${esc(c.name)}` : ""}</option>`).join("")}</select></label>
        <div class="org-two">
          <label class="field">Lecture <input type="text" id="lecNumber" inputmode="numeric" maxlength="3" value="${esc(form.lecture)}" /></label>
          <label class="field">Topic <input type="text" id="lecTopic" inputmode="numeric" maxlength="3" value="${esc(form.topic)}" /></label>
        </div>
      </div>
      ${classes.length ? "" : `<p class="hint">You haven't added classes yet. You can still record, and it goes in Unsorted Lectures. <button class="lec-link" data-act="setup">Add my classes</button></p>`}
      <div class="lec-live ${rec ? "" : "hidden"}">
        <span class="lec-dot ${rec?.mic ? "on" : ""}" aria-hidden="true"></span><b id="lecState"></b><span id="lecTime" class="lec-time"></span>
        <div class="lec-meter" aria-hidden="true"><div id="lecLevel"></div></div>
      </div>
      <p id="lecWarn" class="lec-warn" role="status"></p>
      <div class="org-actions">${rec
        ? `<button class="btn btn-primary" data-act="stop" ${off}>${view.busy ? "Working…" : "Stop and save"}</button><button class="btn btn-outline" data-act="${rec.mic ? "pause" : "resume"}" ${off}>${rec.mic ? "Pause" : "Resume"}</button>`
        : `<button class="btn btn-primary" data-act="start" ${off}>${view.busy ? "Working…" : "Start recording"}</button>`}</div>
      <p class="hint">${rec ? "Keep the laptop lid open. You can use the rest of DAJ while it records." : "Ask your professor before you record. Some classes and schools don't allow it."}</p>
      <p class="hint">Saves in ${esc(folder)}. About 115 MB an hour.${canTranscribe ? "" : " This copy of DAJ has no speech engine, so it saves audio only."}</p>
    </div>`;
  }

  // Busy lectures always show. Saved ones show for this semester unless cleared.
  const busy = (m) => !["done", "failed"].includes(m.state);
  // Before the semester starts, everything not cleared still shows.
  const thisTerm = (m) => { const start = view.info.semesterStart && new Date(`${view.info.semesterStart}T00:00:00`); return !start || start > Date.now() || new Date(m.startedAt) >= start; };
  function listHtml() {
    const all = view.info.lectures.filter((m) => m.id !== rec?.id);
    const items = all.filter((m) => busy(m) || (view.showCleared ? m.hidden : !m.hidden && (view.showOlder || thisTerm(m))));
    const older = all.filter((m) => !busy(m) && !m.hidden && !thisTerm(m)).length;
    const cleared = all.filter((m) => !busy(m) && m.hidden).length;
    const tools = `<div class="org-row lec-tools">${!view.showCleared && items.some((m) => !busy(m)) ? `<button class="btn btn-ghost sm" data-act="clearList">Clear this list</button>` : ""}
      ${!view.showCleared && older ? `<button class="btn btn-ghost sm" data-act="older">${view.showOlder ? "Hide earlier semesters" : `Show earlier semesters (${older})`}</button>` : ""}
      ${cleared ? `<button class="btn btn-ghost sm" data-act="cleared">${view.showCleared ? "Back to my list" : `Show cleared (${cleared})`}</button>` : ""}
      ${view.showCleared && cleared ? `<button class="btn btn-ghost sm" data-act="unclear">Put them all back</button>` : ""}</div>`;
    if (!items.length) return `${tools}<p class="hint">${all.length ? `Nothing here${view.info.semester ? ` for ${esc(view.info.semester)}` : ""}. Your recordings and transcripts are still in your class folders.` : "Your recordings will show up here."}</p>`;
    return `${tools}<ul class="lec-list">${items.map((m) => `<li>
      <div><b>${esc(titleOf(m))}</b> <span class="hint">${esc(dateOf(m))}${m.state === "recording" ? "" : ` · ${clock(m.seconds)}`}</span>
        <div class="hint ${m.state === "failed" ? "bad" : ""}">${esc(stateText(m))}${m.audioMissing ? " · audio was moved or deleted" : ""}</div></div>
      <div class="org-row">${m.state === "recording"
        ? `<button class="btn btn-outline" data-act="recover" data-id="${m.id}">Save it</button><button class="btn btn-ghost" data-act="discard" data-id="${m.id}">Delete</button>`
        : `${m.canRetry ? `<button class="btn btn-outline" data-act="retry" data-id="${m.id}">Try again</button>` : ""}<button class="btn btn-outline" data-act="open" data-id="${m.id}">Open</button>`}</div></li>`).join("")}</ul>`;
  }

  function relatedHtml(m) {
    if (!m.course) return `<p class="hint">Recordings without a class can't be matched to notes.</p>`;
    if (!m.related) return `<p class="hint">Looking through your ${esc(m.course)} folder…</p>`;
    if (!m.related.length) return `<p class="hint">Nothing in your ${esc(m.course)} folder matches yet. Organize some files for this class, then open this again.</p>`;
    return `<ul class="lec-list">${m.related.map((f, i) => `<li><div><b>${esc(f.path)}</b><div class="hint">${esc(f.why)}</div></div>${window.dajApp ? `<button class="btn btn-ghost" data-act="show" data-file="${i}" aria-label="Show ${esc(f.path)} in its folder">Show</button>` : ""}</li>`).join("")}</ul>`;
  }

  function lectureHtml(m) {
    const done = m.state === "done";
    return `<div class="org-actions"><button class="btn btn-ghost" data-act="back">← All lectures</button></div>
      <h2>${esc(titleOf(m))} <span class="hint">${esc(dateOf(m))} · ${clock(m.seconds)}</span></h2>
      <audio id="lecAudio" controls preload="metadata" src="/api/lectures/${m.id}/audio"></audio>
      <div class="org-actions">${m.text ? `<button class="btn btn-primary" data-act="ask">Ask DAJ about it</button>` : ""}${window.dajApp ? `<button class="btn btn-outline" data-act="show">Show in folder</button>` : ""}</div>
      <div class="lec-columns"><div><h3>Transcript</h3>${!done ? `<p class="hint" id="lecProgress">${esc(stateText(m))}</p>`
        : `<p class="hint">Typed by a computer, so names, numbers and equations can be wrong. Click a time to hear that part.</p>
          ${m.parts.map((p) => `<p class="lec-part"><button class="lec-link" data-act="jump" data-at="${Number(p.at)}">${clock(p.at)}</button> ${esc(p.text)}</p>`).join("") || `<p>No speech was found in this recording.</p>`}`}</div>
      <div><h3>Related notes</h3><div id="lecRelated">${done ? relatedHtml(m) : `<p class="hint">These show up after the transcript.</p>`}</div></div></div>`;
  }

  function render() {
    if (view.info) {
      root.innerHTML = `<div class="org-head"><div><h1>Lectures</h1><p class="lead">Record a class and get a transcript with your matching notes. Everything stays on this computer.</p></div><button class="btn btn-outline" data-act="close">Back to chat</button></div>
        ${view.message ? `<div class="org-msg ${view.message.error ? "error" : ""}" role="${view.message.error ? "alert" : "status"}">${esc(view.message.text)}</div>` : ""}
        ${view.open ? lectureHtml(view.open) : `${recorderHtml()}<h2 class="lec-h">Your lectures</h2><div id="lecList">${listHtml()}</div>`}`;
    }
    tick();
  }

  function tick() {
    const time = clock(recorded());
    $("openLectures").innerHTML = `<span aria-hidden="true"${rec?.mic ? ' class="rec-dot"' : ""}>${rec?.mic ? "🔴" : "🎤"}</span>${rec ? `${rec.mic ? "Recording" : "Paused"} ${esc(time)}` : "Lectures"}`;
    if (!rec || !$("lecTime")) return;
    $("lecState").textContent = rec.mic ? "Recording" : "Paused";
    $("lecTime").textContent = time;
    $("lecLevel").style.width = rec.mic ? `${Math.min(100, Math.round(Math.sqrt(rec.peak) * 100))}%` : "0";
    const now = Date.now();
    const warning = rec.problem || (!rec.mic ? "" : now - rec.lastPiece > 5000 ? "No audio is coming from the microphone. Try Pause, then Resume."
      : now - rec.lastSound > 15000 ? "DAJ can barely hear anything. Check that your microphone isn't muted." : "");
    if ($("lecWarn").textContent !== warning) $("lecWarn").textContent = warning;
  }
  setInterval(() => { if (rec) { upload(); tick(); } }, 2000);

  // ---------- events ----------
  root.addEventListener("input", (e) => {
    const key = { lecCourse: "course", lecNumber: "lecture", lecTopic: "topic" }[e.target.id];
    if (!key) return;
    form.touched = true;
    form[key] = e.target.value.trim();
    if (key === "course") {
      form.lecture = view.info.classes.find((c) => c.code === form.course)?.lecture || "";
      $("lecNumber").value = form.lecture;
    }
  });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const { act: name, id } = b.dataset;
    if (name === "close") return showScreen(null);
    if (name === "setup") return $("openOrganizer").click();
    if (name === "back") { view.open = null; return act(refresh); }
    if (name === "jump") { const a = $("lecAudio"); a.currentTime = Number(b.dataset.at); return a.play().catch(() => {}); }
    if (name === "start") return act(startRecording);
    if (name === "pause") return act(() => pause());
    if (name === "resume") return act(resumeRecording);
    if (name === "stop") return act(stopRecording);
    if (name === "open") return act(() => openLecture(id));
    if (name === "retry") return act(async () => { await post(`${id}/retry`); await refresh(); });
    if (name === "older") { view.showOlder = !view.showOlder; return render(); }
    if (name === "cleared") { view.showCleared = !view.showCleared; return render(); }
    if (name === "unclear") return act(async () => { await post("hide", { ids: view.info.lectures.filter((m) => m.hidden).map((m) => m.id), hidden: false }); view.showCleared = false; await refresh(); });
    if (name === "clearList") {
      if (!confirm("Clear these lectures from this list? Their recordings and transcripts stay in your class folders, and you can bring them back with Show cleared.")) return;
      return act(async () => { await post("hide", { ids: view.info.lectures.filter((m) => !busy(m) && !m.hidden && (view.showOlder || thisTerm(m))).map((m) => m.id) }); await refresh(); });
    }
    if (name === "recover") {
      return act(async () => {
        const saved = await post(`${id}/finish`, { course: form.course, lecture: form.lecture, topic: form.topic });
        view.message = { text: `Saved to ${saved.audio}` };
        await refresh();
      });
    }
    if (name === "discard") {
      if (confirm("Delete this unsaved recording? You can't get it back.")) act(async () => { await post(`${id}/discard`); await refresh(); });
      return;
    }
    if (name === "show") {
      const file = b.dataset.file === undefined ? "" : view.open.related[b.dataset.file].path;
      post(`${view.open.id}/show`, { path: file }).catch((err) => { view.message = { error: true, text: err.message }; render(); });
      return;
    }
    if (name === "ask") {
      const { text, transcript, course } = view.open;
      $("newChat").click();
      window.setCourse(course || "");
      state.attachments.push({ name: transcript.split(/[\\/]/).pop(), text: text.slice(0, MAX_FILE_CHARS), truncated: text.length > MAX_FILE_CHARS, totalChars: text.length, excerpt: false });
      renderAttachments();
      $("input").focus();
    }
  });

  document.addEventListener("daj-screen", async (e) => {
    if (e.detail !== "lectures") { $("lecAudio")?.pause(); return; } // recording carries on
    try {
      await refresh();
    } catch (err) {
      view.message = { error: true, text: err.message };
      if (!view.info) root.innerHTML = `<div class="org-msg error" role="alert">${esc(err.message)}</div>`;
    }
    render();
  });
  if (!window.dajApp) window.addEventListener("beforeunload", (e) => { if (rec) e.preventDefault(); });
})();
