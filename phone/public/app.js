// The phone page of the DAJ box: pick a class, scan pages, record a lecture, ask DAJ.
// It works while DAJ is closed and without a connection. What waits is in outbox.js.
"use strict";
(() => {
  const $ = (id) => document.getElementById(id);
  const store = window.localStorage;
  const read = (name, empty) => { try { return JSON.parse(store.getItem(name)) ?? empty; } catch { return empty; } };
  const KINDS = { notes: "Notes", homework: "Homework", handout: "Handout", slides: "Slides", lab: "Lab" };
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const { stamp } = DajScan;
  let key = store.getItem("daj-key") || "";
  let box = read("daj-lately", { dajAt: 0, files: [] }); // what the box said last, so it can be read without a connection
  let checkedAt = 0;

  async function api(route, { method = "GET", body, seconds = 12 } = {}) {
    const raw = body instanceof Uint8Array;
    let r;
    try {
      r = await fetch(`.${route}`, { // the page is at / on its own, and at /phone/ on a DAJ that runs on a home server
        method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body && !raw ? { "content-type": "application/json" } : {}) }, body: raw || !body ? body : JSON.stringify(body), signal: AbortSignal.timeout(seconds * 1000) });
    } catch { throw new Error("Not connected."); }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || `The box answered ${r.status}.`), { status: r.status });
    return data;
  }
  const make = (tag, props = {}, ...children) => { const el = Object.assign(document.createElement(tag), props); el.append(...children); return el; };
  const icon = (name) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", `#i-${name}`); s.append(u); return s; };
  const iconButton = (name, label, onclick) => { const b = make("button", { type: "button", onclick }, icon(name)); b.setAttribute("aria-label", label); return b; };
  const clock = (s) => { s = Math.floor(s); const two = (n) => String(n).padStart(2, "0"); return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
  const when = (d) => { d = new Date(d); return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" }); };

  // ---------- one line that says how things stand ----------
  let flash = null; // { text, bad, until }
  function say(text, bad = false) { flash = { text, bad, until: Date.now() + (bad ? 12000 : 6000) }; showState(); setTimeout(showState, bad ? 12100 : 6100); }
  let waiting = [];
  const dajOpen = () => Date.now() - box.dajAt < 45000; // DAJ calls every 30 seconds while it's open
  function showState() {
    const n = waiting.filter((i) => !i.problem && !i.open).length, things = n === 1 ? "1 thing is" : `${n} things are`, e = DajOutbox.error;
    const [text, bad] = flash && Date.now() < flash.until ? [flash.text, flash.bad]
      : e && e.status && e.status !== 401 ? [e.message, true]
      : e ? [n ? `Not connected. ${things} safe on this phone and will go out when Tailscale is on.` : "Not connected. You can still scan and record.", true]
      : DajOutbox.busy() && n ? [`Sending, ${n} to go. Keep DAJ open.`, false]
      : checkedAt ? [dajOpen() ? "Connected to DAJ." : "Connected. DAJ files everything the next time it's open.", false] : ["", false];
    $("state").textContent = text;
    $("state").classList.toggle("bad", bad);
  }

  // ---------- the class: the one that's on now, until you pick another ----------
  let classes = read("daj-classes", []), course = store.getItem("daj-course") || "", pickedAt = 0;
  function classNow(d = new Date()) {
    const t = (v) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3)), m = d.getHours() * 60 + d.getMinutes();
    return classes.find((c) => c.start && c.end && c.days?.includes(DAYS[d.getDay()]) && m >= t(c.start) - 10 && m <= t(c.end) + 10)?.code || "";
  }
  function choose(code, byHand = false) {
    if (byHand) pickedAt = Date.now();
    course = code;
    store.setItem("daj-course", code);
    showClasses();
  }
  function showClasses() {
    if (course && classes.length && !classes.some((c) => c.code === course)) course = "";
    $("classes").replaceChildren(...[...classes, { code: "", name: "DAJ asks you where it goes" }].map((c) => {
      const b = make("button", { type: "button", textContent: c.code || "Sort later", title: c.name || "", onclick: () => choose(c.code, true) });
      b.setAttribute("aria-pressed", String(c.code === course));
      return b;
    }));
    showPages();
  }
  async function loadClasses() {
    try { classes = (await api("/api/classes")).classes || []; store.setItem("daj-classes", JSON.stringify(classes)); } catch { /* the ones from last time */ }
    const now = classNow();
    if (now && Date.now() - pickedAt > 3600000 && !rec) choose(now); else showClasses();
    if (!classes.length) say("No classes yet. They come from DAJ: add them there, then open it once.");
  }

  // ---------- what was sent, and where DAJ put it ----------
  const place = (f) => { const parts = String(f.filedAs || "").split(/[\\/]/).slice(0, -1), i = parts.lastIndexOf(f.course); return (i < 0 ? parts.slice(-2) : parts.slice(i)).join(", "); };
  const title = (m) => `${m.course || "Sort later"}: ${m.kind === "lecture" ? "recording" : m.label || "question"}`;
  function row(name, time, text, bad = false, ...buttons) {
    return make("li", {}, make("b", { textContent: name }), make("time", { textContent: when(time) }), make("span", { textContent: text, className: bad ? "bad" : "" }), ...buttons);
  }
  async function showLately() {
    waiting = (await DajOutbox.list().catch(() => [])).filter((i) => !i.open);
    const mine = waiting.filter((i) => i.meta.kind !== "question").map((i) => {
      const sent = DajOutbox.sent.get(i.id) || 0;
      if (!i.problem) return row(title(i.meta), i.at, sent ? `Sending, ${Math.round(100 * sent / i.bytes)}%` : "Waiting on this phone");
      return row(title(i.meta), i.at, i.problem, true, make("button", { type: "button", textContent: "Try again", onclick: () => DajOutbox.retry(i.id) }), make("button", { type: "button", textContent: "Delete", onclick: () => { if (confirm("Delete this from the phone? DAJ doesn't have it.")) DajOutbox.drop(i.id).then(showLately); } }));
    });
    const sorted = box.files.filter((f) => f.state === "confirmed"); // these are off the list by themselves
    const there = box.files.filter((f) => f.state !== "confirmed" && !waiting.some((i) => i.up === f.id)).slice(0, 12).map((f) => row(title(f), f.takenAt,
      f.state === "ready" ? `Safe${f.partial ? ", but it stopped early" : ""}. DAJ files it ${dajOpen() ? "in a moment" : "when it's open"}.` : f.state === "rejected" ? f.error : "On its way", f.state === "rejected"));
    $("recent").replaceChildren(...mine, ...there);
    $("sorted").textContent = sorted.length ? `Sorted by DAJ: ${sorted.length}. The newest is in ${place(sorted[0]) || "DAJ"}.` : "";
    $("lately").hidden = !box.files.length && !waiting.length && !talk.length;
    showState();
  }
  async function refresh() {
    if (!key) return;
    try { box = await api("/api/mine"); checkedAt = Date.now(); store.setItem("daj-lately", JSON.stringify(box)); if (DajOutbox.error && !waiting.length) DajOutbox.error = null; }
    catch (e) { if (e.status === 401) return unpaired(); if (!DajOutbox.error) DajOutbox.error = e; }
    showLately();
  }

  $("wipe").onclick = async () => {
    const open = new Set([...waiting.map((i) => i.up), ...box.files.filter((f) => !["confirmed", "rejected"].includes(f.state)).map((f) => f.id), ...talk.filter((q) => q.state !== "done").map((q) => q.id)]).size;
    if (!confirm("Wipe what DAJ has sorted and answered from here? It stays in DAJ.")) return;
    const everything = open > 0 && !item && confirm(`DAJ doesn't have ${open === 1 ? "1 thing" : `${open} things`} yet. Delete ${open === 1 ? "it" : "them"} for good too? Cancel keeps ${open === 1 ? "it" : "them"}.`);
    try {
      box = await api("/api/wipe", { method: "POST", body: { everything } });
      if (everything) for (const i of waiting) await DajOutbox.drop(i.id);
      talk = everything ? [] : talk.filter((q) => q.state !== "done");
      store.setItem("daj-lately", JSON.stringify(box)); store.setItem("daj-talk", JSON.stringify(talk));
      say("Wiped.");
    } catch (e) { say(e.message, true); }
    showLately(); showTalk();
  };

  // ---------- Scan ----------
  const pages = []; // { file, turns, corners, jpeg, url, taken }. corners: undefined = DAJ looks for the page, null = the whole photo
  let kind = "notes";
  async function develop(page) {
    Object.assign(page, await DajScan.scanPhoto(page.file, { clean: $("clean").checked, turns: page.turns, corners: page.corners }));
    if (page.url) URL.revokeObjectURL(page.url);
    page.url = URL.createObjectURL(new Blob([page.jpeg], { type: "image/jpeg" }));
  }
  function showPages() {
    const some = pages.length > 0;
    $("pages").replaceChildren(...pages.map((p, i) => make("figure", {}, make("img", { src: p.url, alt: `Page ${i + 1}` }), make("figcaption", {}, make("span", { textContent: `Page ${i + 1}` }),
      iconButton("crop", `Edges of page ${i + 1}`, () => edges(p)),
      iconButton("turn", `Turn page ${i + 1}`, async () => { p.turns = (p.turns + 1) % 4; await develop(p); showPages(); }),
      iconButton("x", `Remove page ${i + 1}`, () => { URL.revokeObjectURL(p.url); pages.splice(i, 1); showPages(); })))));
    $("scan-kind").hidden = $("clean-row").hidden = $("scan-send").hidden = $("scan-save").hidden = !some;
    $("scan-hint").hidden = some;
    $("scan-take").classList.toggle("second", some);
    $("scan-take").lastElementChild.textContent = some ? "Add a page" : "Take a picture";
    $("scan-send").textContent = `Send ${pages.length === 1 ? "1 page" : `${pages.length} pages`}${course ? ` to ${course}` : ""}`;
    $("scan-kind").replaceChildren(...Object.entries(KINDS).map(([id, name]) => { const b = make("button", { type: "button", textContent: name, onclick: () => { kind = id; showPages(); } }); b.setAttribute("aria-pressed", String(id === kind)); return b; }));
  }
  /** The photo with the page's four corners, to move by finger or with the arrow keys. */
  function edges(page) {
    const box = $("edges"), url = URL.createObjectURL(page.file), spots = (page.corners || [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]]).map((p) => [...p]);
    const draw = () => {
      $("edges-line").setAttribute("points", spots.map(([x, y]) => `${x * 100},${y * 100}`).join(" "));
      [...$("edges-photo").querySelectorAll("button")].forEach((b, i) => { b.style.left = `${spots[i][0] * 100}%`; b.style.top = `${spots[i][1] * 100}%`; });
    };
    const put = (i, x, y) => { spots[i] = [x, y].map((v) => Math.min(1, Math.max(0, v))); draw(); };
    const dots = ["Top left", "Top right", "Bottom right", "Bottom left"].map((name, i) => {
      const b = make("button", { type: "button" }); b.setAttribute("aria-label", `${name} corner`);
      b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); e.preventDefault(); };
      b.onpointermove = (e) => { if (!b.hasPointerCapture(e.pointerId)) return; const r = $("edges-img").getBoundingClientRect(); put(i, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); };
      b.onkeydown = (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d) { e.preventDefault(); put(i, spots[i][0] + d[0] / 100, spots[i][1] + d[1] / 100); } };
      return b;
    });
    $("edges-photo").querySelectorAll("button").forEach((b) => b.remove()); $("edges-photo").append(...dots);
    $("edges-img").src = url; draw();
    const close = async (corners) => {
      box.close();
      if (corners === undefined) return;
      const before = page.corners; page.corners = corners;
      try { await develop(page); } catch (e) { page.corners = before; say(e.message, true); }
      showPages();
    };
    box.onclose = () => URL.revokeObjectURL(url);
    $("edges-all").onclick = () => close(null);
    $("edges-done").onclick = () => close(spots);
    $("edges-stop").onclick = () => close();
    box.showModal();
  }
  async function takeIn(files, fromCamera) {
    for (const file of files) {
      try {
        if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) { await DajOutbox.add({ kind: "scan", course, label: kind, takenAt: stamp(new Date(file.lastModified || Date.now())), name: "scan.pdf" }, file); say("The PDF is safe on this phone."); continue; }
        const bytes = await file.arrayBuffer(); // an own copy: an iPhone can take a picked file away again after a minute, and you may turn the page later
        const page = { file: new Blob([bytes], { type: file.type }), turns: 0, taken: DajScan.takenAt(new Uint8Array(bytes).subarray(0, 131072), fromCamera ? Date.now() : file.lastModified) };
        await develop(page);
        pages.push(page);
      } catch (e) { say(e.message, true); }
    }
    showPages();
  }
  const picker = (button, input, take) => { $(button).onclick = () => $(input).click(); $(input).onchange = async (e) => { const files = [...e.target.files]; await take(files); e.target.value = ""; }; };
  picker("scan-take", "camera", (files) => takeIn(files, true));
  picker("scan-pick", "photos", (files) => takeIn(files, false));
  $("clean").onchange = async () => { for (const p of pages) await develop(p).catch(() => {}); showPages(); };
  $("scan-send").onclick = async () => {
    $("scan-send").disabled = true;
    try {
      const pdf = DajScan.makePdf(pages.map((p) => p.jpeg));
      await DajOutbox.add({ kind: "scan", course, label: kind, takenAt: pages[0].taken, name: "scan.pdf" }, new Blob([pdf]));
      say(pages.length === 1 ? "The page is safe on this phone." : "The pages are safe on this phone.");
      pages.splice(0).forEach((p) => URL.revokeObjectURL(p.url));
    } catch (e) { say(e.message, true); } finally { $("scan-send").disabled = false; }
    showPages();
    showLately();
  };

  $("scan-save").onclick = async () => {
    const name = DajScan.scanName(pages[0].taken), file = new File([DajScan.makePdf(pages.map((p) => p.jpeg))], name, { type: "application/pdf" });
    try {
      if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] }); // the phone's own sheet: Save to Files, print, send
    } catch (e) { if (e.name === "AbortError") return; }
    const a = make("a", { href: URL.createObjectURL(file), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };

  // ---------- Record ----------
  let rec = null, item = null, dark = 0;
  const levels = [];
  function drawWave() {
    const c = $("rec-wave"), g = c.getContext("2d"), n = 120, w = c.width / n;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = getComputedStyle(c).color;
    for (let i = 0; i < n; i++) { const v = levels[levels.length - n + i] || 0, h = Math.max(3, Math.sqrt(v) * c.height); g.fillRect(i * w + 1, (c.height - h) / 2, w - 2, h); }
  }
  const darkLater = () => { clearTimeout(dark); $("night").hidden = true; if (rec) dark = setTimeout(() => { $("night").hidden = !rec; }, 10000); };
  const recHint = (text, bad = false) => { $("rec-hint").textContent = text; $("rec-hint").style.color = bad ? "var(--warn)" : ""; };
  async function startRecording() {
    $("record").disabled = true;
    try {
      const takenAt = stamp();
      const pieces = []; // sound can come in before the phone has made room for it
      let keep = (bytes) => pieces.push(bytes);
      rec = await DajMic.record({
        onPiece: (bytes) => keep(bytes),
        onLevel: (v) => { levels.push(v); if (levels.length > 240) levels.splice(0, 120); if ($("night").hidden) drawWave(); $("rec-time").textContent = $("night-time").textContent = clock(rec?.seconds() || 0); },
        onSilence: (silent) => { if (silent) { darkLater(); recHint("The phone stopped the sound, because of a call, another app or the lock. What you have is safe. DAJ goes on as soon as it can.", true); } else { recHint("Recording again, in the same file."); rec?.awake.again(); } },
      });
      navigator.storage?.persist?.().catch(() => {});
      const mine = item = await DajOutbox.begin({ kind: "lecture", type: "pcm", course, label: "lecture", takenAt });
      keep = (bytes) => DajOutbox.grow(mine, bytes).catch((e) => recHint(e.message, true));
      pieces.forEach(keep);
      $("record").lastElementChild.textContent = "Stop and save";
      recHint(rec.awake.held() || !navigator.wakeLock ? "Lay the phone near the front, with DAJ open. The screen goes dark after 10 seconds." : "This phone may lock by itself, for example in Low Power Mode. Touch the screen now and then.");
      darkLater();
    } catch (e) { const r = rec; rec = null; recHint(e.message, true); await r?.stop(); } // never leave the microphone on
    $("record").disabled = false;
  }
  async function stopRecording() {
    const r = rec, i = item, length = clock(r.seconds());
    $("record").disabled = true;
    await r.stop();
    rec = item = null;
    darkLater();
    await DajOutbox.end(i);
    $("record").disabled = false;
    $("record").lastElementChild.textContent = "Record";
    $("rec-time").textContent = "00:00"; levels.length = 0; drawWave();
    recHint(`${length} is saved. DAJ writes it down ${dajOpen() ? "soon" : "the next time it's open"}.`);
    showLately();
  }
  $("record").onclick = () => (rec ? stopRecording() : startRecording());
  $("night").onclick = darkLater;
  addEventListener("pointerdown", (e) => { if (rec && !e.target.closest("#night")) darkLater(); });
  addEventListener("beforeunload", (e) => { if (rec) e.preventDefault(); });
  picker("rec-pick", "sounds", async (files) => {
    for (const f of files) {
      const ext = (f.name.match(/\.[a-z0-9]+$/i) || [".m4a"])[0].toLowerCase();
      try { await DajOutbox.add({ kind: "lecture", course, label: "lecture", takenAt: stamp(new Date(f.lastModified || Date.now())), name: `recording${ext}` }, f); say("The recording is safe on this phone."); } catch (e) { say(e.message, true); }
    }
    showLately();
  });

  // ---------- Ask: DAJ answers, with your class files ----------
  let talk = read("daj-talk", []), rev = 0, listening = false, photo = null;
  async function showTalk() {
    const here = (await DajOutbox.list().catch(() => [])).filter((i) => i.meta.kind === "question").map((i) => ({ ...i.meta, at: i.at, state: i.problem ? "problem" : "here", problem: i.problem }));
    const all = [...talk, ...here], end = innerHeight + scrollY > document.body.scrollHeight - 160;
    const out = [];
    let day = "";
    for (const q of all) {
      const d = when(q.at).match(/\d:/) ? "" : when(q.at);
      if (d !== day && d) out.push(make("p", { className: "day", textContent: d }));
      day = d;
      out.push(make("div", { className: "you", textContent: `${q.picture ? "[Photo] " : ""}${q.text}` }));
      if (q.html) out.push(make("div", { className: "daj", innerHTML: q.html })); // DAJ's own page made it, and this page's rules let no script run
      if (q.state !== "done") out.push(make("p", { className: "wait", textContent: { here: "Waiting on this phone for a connection.", problem: q.problem, answering: q.html ? "DAJ is writing…" : "DAJ is thinking about it. That can take a minute or two.", waiting: talk.some((x) => x.state === "answering") ? "DAJ answers this one next." : dajOpen() ? "DAJ gets to it in a moment." : "DAJ answers as soon as it's open." }[q.state] }));
    }
    $("talk").replaceChildren(...(out.length ? out : [make("p", { className: "hint", textContent: "Ask about a class. DAJ answers with your class files, on your own computer. To talk instead of typing, tap the microphone on your keyboard." })]));
    if (end && tab === "ask") scrollTo(0, document.body.scrollHeight);
  }
  async function listen() {
    if (listening || !key) return;
    listening = true;
    try {
      while (tab === "ask" && document.visibilityState === "visible") {
        const r = await api(`/api/questions?rev=${rev}&wait=20`, { seconds: 35 });
        const news = r.rev !== rev;
        const all = new Map(rev ? talk.map((q) => [q.id, q]) : []); // the first time the box sends all of them, then only what changed
        for (const q of r.questions) all.set(q.id, q);
        ({ rev } = r); talk = [...all.values()].sort((a, b) => a.at - b.at).slice(-40); box.dajAt = r.dajAt;
        if (news) store.setItem("daj-talk", JSON.stringify(talk.slice(-20)));
        if (news || talk.some((q) => q.state === "waiting")) showTalk(); // what a waiting question says changes with time
      }
    } catch (e) { if (e.status === 401) unpaired(); else setTimeout(listen, 8000); } finally { listening = false; }
  }
  const grow = () => { const t = $("ask-text"); t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; };
  $("ask-text").oninput = grow;
  $("ask-text").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("ask").requestSubmit(); } };
  picker("ask-camera", "ask-photo", async ([file]) => {
    if (!file) return;
    try {
      const head = new Uint8Array(await file.slice(0, 131072).arrayBuffer());
      photo = { jpeg: await DajScan.pageFromPhoto(file, { clean: false }), taken: DajScan.takenAt(head, file.lastModified) };
      const url = URL.createObjectURL(new Blob([photo.jpeg], { type: "image/jpeg" }));
      $("ask-picture").replaceChildren(make("img", { src: url, alt: "Your photo" }), iconButton("x", "Remove the photo", () => { photo = null; $("ask-picture").hidden = true; URL.revokeObjectURL(url); }));
      $("ask-picture").hidden = false;
    } catch (e) { say(e.message, true); }
  });
  $("ask").onsubmit = async (e) => {
    e.preventDefault();
    const text = $("ask-text").value.trim() || (photo ? "What is on this photo?" : "");
    if (!text) return;
    try {
      let picture = "";
      if (photo) { picture = (await DajOutbox.add({ kind: "scan", course, label: "photo", takenAt: photo.taken, name: "photo.jpg" }, new Blob([photo.jpeg]))).up; photo = null; $("ask-picture").hidden = true; } // it's filed in the class too
      await DajOutbox.add({ kind: "question", course, text, picture });
      $("ask-text").value = "";
      grow();
      await showTalk();
      scrollTo(0, document.body.scrollHeight);
    } catch (err) { say(err.message, true); }
  };

  // ---------- tabs, pairing, start ----------
  let tab = "scan";
  function open(name) {
    tab = name;
    for (const t of ["scan", "record", "ask"]) $(`tab-${t}`).hidden = t !== name;
    for (const b of document.querySelectorAll("nav button")) { if (b.dataset.tab === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }
    document.body.dataset.tab = name;
    scrollTo(0, 0);
    if (name === "record") drawWave();
    if (name === "ask") { showTalk().then(() => scrollTo(0, document.body.scrollHeight)); listen(); }
  }
  for (const b of document.querySelectorAll("nav button")) b.onclick = () => open(b.dataset.tab);

  const atHome = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  function unpaired() {
    talk = []; box = { dajAt: 0, files: [] }; store.removeItem("daj-talk"); store.removeItem("daj-lately"); // so a lost phone shows nothing after Forget in DAJ. What it hasn't sent yet stays
    $("pair").hidden = false; $("app").hidden = true; $("pair-home").hidden = atHome || !/iPhone|iPad/.test(navigator.userAgent);
  }
  $("pair-form").onsubmit = async (e) => {
    e.preventDefault();
    $("pair-note").textContent = "Pairing…";
    const device = /iPad/.test(navigator.userAgent) ? "iPad" : /iPhone/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) && /Mobile/.test(navigator.userAgent) ? "Android phone" : /Android|Linux/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 ? "Android tablet" : "Browser"; // a big tablet asks for the desktop page and then calls itself Linux
    try {
      ({ key } = await api("/api/pair/use", { method: "POST", body: { code: $("pair-code").value, name: device } }));
      store.setItem("daj-key", key);
      $("pair-note").textContent = "";
      navigator.storage?.persist?.().catch(() => {});
      start();
    } catch (err) { $("pair-note").textContent = err.status ? err.message : "Can't reach DAJ. Is Tailscale on, on this phone?"; }
  };

  DajOutbox.api = api;
  DajOutbox.onChange = () => { if (DajOutbox.error?.status === 401) return unpaired(); showLately(); if (tab === "ask") showTalk(); if (!DajOutbox.busy() && !DajOutbox.error) refreshSoon(); };
  let soon = 0;
  const refreshSoon = () => { clearTimeout(soon); soon = setTimeout(refresh, 400); };
  let beat = 0;
  function start() {
    if (!key) return unpaired();
    $("pair").hidden = true; $("app").hidden = false;
    showClasses(); showLately(); loadClasses(); refresh(); listen();
    DajOutbox.recover().catch((e) => say(e.message, true)).then(() => DajOutbox.send());
    clearInterval(beat);
    beat = setInterval(() => { if (document.visibilityState !== "visible") return; if (waiting.length) DajOutbox.send(); refresh(); }, 20000);
  }
  const back = () => { if (key && document.visibilityState === "visible" && !$("app").hidden) { DajOutbox.send(); loadClasses(); refresh(); listen(); } };
  document.addEventListener("visibilitychange", back);
  addEventListener("online", back);
  navigator.serviceWorker?.register("sw.js").catch(() => {});
  open(location.search.includes("record") ? "record" : location.search.includes("ask") ? "ask" : "scan");
  start();
})();
