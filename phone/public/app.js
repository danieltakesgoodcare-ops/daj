// The DAJ phone page: pick a class, then Scan pages or Record a lecture. Everything goes to the box,
// which keeps it until DAJ on the laptop has filed it. Files wait on the phone until the box has them.
"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const PIECE = 4 * 1024 * 1024;
  const store = window.localStorage;
  let key = store.getItem("daj-box-key") || "";
  let client = store.getItem("daj-box-client") || "";
  if (!client) { client = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join(""); store.setItem("daj-box-client", client); }

  // Pairing: DAJ shows a link with the key after #, which never reaches any server's logs.
  const pair = /(?:^|[#&])key=([A-Za-z0-9_-]{16,128})/.exec(location.hash);
  if (pair) { key = pair[1]; store.setItem("daj-box-key", key); history.replaceState(null, "", location.pathname); }

  async function api(route, { method = "GET", body, json = true } = {}) {
    const headers = { authorization: `Bearer ${key}` };
    if (json && body !== undefined) headers["content-type"] = "application/json";
    const r = await fetch(route, { method, headers, body: json && body !== undefined ? JSON.stringify(body) : body });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || `The box answered ${r.status}.`), { status: r.status });
    return data;
  }

  const pad = (n) => String(n).padStart(2, "0");
  const localStamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const clock = (s) => { s = Math.floor(s); return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
  const say = (text, bad = false) => { const el = $("note"); el.textContent = text; el.className = bad ? "note bad" : "note"; };

  // ---------- the class ----------
  let course = store.getItem("daj-box-course") || "";
  function showClasses(list) {
    const box = $("classes");
    box.replaceChildren();
    const choices = [...list, { code: "", name: "No class" }];
    if (!choices.some((c) => c.code === course)) course = "";
    for (const c of choices) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = c.code === course ? "class on" : "class";
      b.textContent = c.code || "No class";
      if (c.name) b.title = c.name;
      b.onclick = () => { course = c.code; store.setItem("daj-box-course", course); showClasses(list); };
      box.append(b);
    }
    if (!list.length) say("Open DAJ on your laptop once, so your classes show up here.");
  }

  // ---------- files waiting on the phone (IndexedDB), sent one at a time ----------
  const db = new Promise((resolve, reject) => {
    const open = indexedDB.open("daj-phone", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("outbox", { keyPath: "local" });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  const tx = async (mode, fn) => {
    const d = await db;
    return new Promise((resolve, reject) => {
      const t = d.transaction("outbox", mode);
      const req = fn(t.objectStore("outbox"));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
    });
  };
  const outbox = { all: () => tx("readonly", (s) => s.getAll()), put: (item) => tx("readwrite", (s) => s.put(item)), drop: (local) => tx("readwrite", (s) => s.delete(local)) };

  async function queue(blob, meta) {
    await outbox.put({ local: `${Date.now()}-${Math.random().toString(36).slice(2)}`, blob, meta: { ...meta, size: blob.size, client }, uploadId: "" });
    send();
  }

  async function fingerprint(blob) {
    const h = new DajSha256.Sha256();
    for (let at = 0; at < blob.size; at += PIECE) h.update(new Uint8Array(await blob.slice(at, at + PIECE).arrayBuffer()));
    return h.hex();
  }

  let sending = false;
  async function send() {
    if (sending || !key) return;
    sending = true;
    try {
      for (const item of await outbox.all()) {
        if (!item.uploadId) { item.uploadId = (await api("/api/uploads", { method: "POST", body: item.meta })).id; await outbox.put(item); }
        let { received, state } = await api(`/api/uploads/${item.uploadId}`);
        while (state === "receiving" && received < item.blob.size) {
          const part = item.blob.slice(received, received + PIECE);
          ({ received } = await api(`/api/uploads/${item.uploadId}?offset=${received}`, { method: "PUT", body: part, json: false }));
          say(`Sending ${item.meta.kind === "scan" ? "scan" : "recording"}: ${Math.round((100 * received) / item.blob.size)}%`);
        }
        if (state === "receiving") await api(`/api/uploads/${item.uploadId}/done`, { method: "POST", body: { sha256: await fingerprint(item.blob) } });
        await outbox.drop(item.local);
        say("Sent. DAJ files it the next time it's open.");
      }
    } catch (e) {
      say(`${e.message} It stays on this phone and goes when the box can be reached.`, true);
      if (e.status === 401) showPairing();
    } finally {
      sending = false;
      refresh();
    }
  }

  async function refresh() {
    const waiting = (await outbox.all().catch(() => [])).length;
    $("waiting").textContent = waiting ? `${waiting} waiting on this phone` : "";
    if (!key) return;
    try {
      const { files } = await api(`/api/mine?client=${client}`);
      const list = $("recent");
      list.replaceChildren();
      for (const f of files.slice(0, 12)) {
        const li = document.createElement("li");
        const state = { receiving: "sending", ready: "waiting for DAJ", confirmed: "in DAJ", rejected: f.error || "refused" }[f.state] || f.state;
        li.textContent = `${f.name}: ${state}${f.partial ? " (stopped early)" : ""}`;
        list.append(li);
      }
    } catch { /* shown by send */ }
  }

  // ---------- Scan ----------
  const pages = [];
  function showPages() {
    const strip = $("pages");
    strip.replaceChildren();
    pages.forEach((p, i) => {
      const img = document.createElement("img");
      img.src = p.url;
      img.alt = `Page ${i + 1}`;
      img.onclick = () => { if (confirm(`Remove page ${i + 1}?`)) { URL.revokeObjectURL(p.url); pages.splice(i, 1); showPages(); } };
      strip.append(img);
    });
    $("scan-done").hidden = !pages.length;
    $("scan-count").textContent = pages.length ? `${pages.length} page${pages.length > 1 ? "s" : ""}` : "";
  }
  $("scan-take").onclick = () => $("scan-input").click();
  $("scan-input").onchange = async (e) => {
    for (const file of e.target.files) {
      try {
        const jpeg = await DajScan.pageFromPhoto(file);
        pages.push({ jpeg, url: URL.createObjectURL(new Blob([jpeg], { type: "image/jpeg" })) });
      } catch (err) { say(err.message, true); }
    }
    e.target.value = "";
    showPages();
  };
  $("scan-done").onclick = async () => {
    try {
      const pdf = DajScan.makePdf(pages.map((p) => p.jpeg));
      await queue(new Blob([pdf], { type: "application/pdf" }), { kind: "scan", course, label: $("scan-label").value, takenAt: localStamp(), name: "scan.pdf" });
      pages.splice(0).forEach((p) => URL.revokeObjectURL(p.url));
      showPages();
    } catch (err) { say(err.message, true); }
  };
  $("file-input").onchange = async (e) => {
    for (const file of e.target.files) {
      const audio = /^audio\//.test(file.type) || /\.(m4a|mp3|wav|aac|webm|ogg)$/i.test(file.name);
      const ext = (file.name.match(/\.[A-Za-z0-9]+$/) || [audio ? ".m4a" : ".pdf"])[0];
      const taken = file.lastModified ? localStamp(new Date(file.lastModified)) : localStamp();
      await queue(file, { kind: audio ? "lecture" : "scan", course, label: $("scan-label").value, takenAt: taken, name: `file${ext}` });
    }
    e.target.value = "";
  };
  $("file-pick").onclick = () => $("file-input").click();

  // ---------- Record ----------
  let rec = null;
  $("record").onclick = async () => {
    if (rec) return stopRecording();
    try {
      const up = await api("/api/uploads", { method: "POST", body: { kind: "lecture", type: "pcm", course, takenAt: localStamp(), client } });
      rec = await DajMic.record({
        send: (offset, bytes) => api(`/api/uploads/${up.id}?offset=${offset}`, { method: "PUT", body: bytes, json: false }),
        onTick: (r) => {
          $("rec-time").textContent = clock(r.seconds());
          $("rec-level").style.width = `${Math.min(100, Math.round(r.peak * 140))}%`;
          $("rec-awake").textContent = r.awake?.held() ? "Screen stays on. Don't lock the phone." : "Keep the screen on: a locked iPhone stops the recording.";
        },
        onProblem: (m) => say(`${m}. Recording continues and catches up.`, true),
      });
      rec.uploadId = up.id;
      $("record").textContent = "Stop and save";
      $("record").classList.add("on");
      say(`Recording ${course || "with no class"}.`);
    } catch (e) { rec = null; say(e.message, true); }
  };
  async function stopRecording() {
    const r = rec;
    rec = null;
    $("record").textContent = "Record";
    $("record").classList.remove("on");
    say("Saving the recording...");
    const { unsent } = await r.stop();
    try {
      await api(`/api/uploads/${r.uploadId}/done`, { method: "POST", body: { partial: unsent > 0 } });
      say(unsent ? "Saved, but the last seconds didn't reach the box." : "Saved. DAJ writes it down the next time it's open.", !!unsent);
    } catch (e) { say(`${e.message} The box saves it by itself within 20 minutes.`, true); }
    refresh();
  }
  window.addEventListener("beforeunload", (e) => { if (rec) { e.preventDefault(); e.returnValue = ""; } });

  // ---------- start ----------
  function showPairing() { $("pairing").hidden = false; $("main").hidden = true; }
  async function start() {
    if (!key) return showPairing();
    $("pairing").hidden = true; $("main").hidden = false;
    try { showClasses((await api("/api/classes")).classes || []); } catch (e) { say(e.message, true); if (e.status === 401) return showPairing(); showClasses([]); }
    if (!window.isSecureContext) $("rec-awake").textContent = "Recording needs the https address of the box. Voice Memos files work anyway.";
    send();
    setInterval(send, 30000);
    window.addEventListener("online", send);
  }
  start();
})();
