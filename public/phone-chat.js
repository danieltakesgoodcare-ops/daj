// Questions from your phone (Settings, then Phone): DAJ answers them like any class chat, with the AI on this computer, never an online one,
// and sends the answer back through the box. They're kept as chats, so they're in the list on the laptop too.
(() => {
  const nap = (ms) => new Promise((go) => setTimeout(go, ms));
  const GOES_ON = 3 * 3600000; // a question within 3 hours goes on in the same chat
  const threads = (() => { try { return JSON.parse(localStorage.getItem("phoneChats")) || {}; } catch { return {}; } })();
  const reply = (q, body) => api(`/api/phone/answer?id=${q.id}`, { method: "POST", body: JSON.stringify(body) });

  async function chatFor(q) {
    const spot = `${q.phone} ${q.course}`, t = threads[spot];
    const old = t && q.at - t.at < GOES_ON ? await api(`/api/conversations/${t.id}`).catch(() => null) : null;
    const chat = old || { id: uid(), title: `Phone: ${q.text.slice(0, 50)}`, named: true, course: q.course, createdAt: q.at, updatedAt: q.at, messages: [] };
    threads[spot] = { id: chat.id, at: q.at };
    localStorage.setItem("phoneChats", JSON.stringify(threads));
    return state.current?.id === chat.id ? state.current : chat;
  }

  /** Pages scanned for the class in the quarter of an hour before the question go along with it: "what's on the page I just scanned" has no word that a search in the class files could find. */
  async function pagesFor(q, chat) {
    const { recent = [] } = await api("/api/phone").catch(() => ({})), had = chat.messages.flatMap((m) => m.files || []).map((f) => f.name), files = [];
    for (const { id, name } of recent.filter((s) => s.course === q.course && s.sentAt <= q.at && q.at - s.sentAt < 15 * 60000 && !had.includes(s.name)).slice(-3)) {
      const page = await fetch(`/api/phone/picture?id=${id}`).then((r) => r.blob()).catch(() => null);
      const r = page && await api("/api/extract", { method: "POST", body: page, headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(name) } }).catch(() => null); // what DAJ has read of it
      files.push({ name, text: r?.text || "[A page scanned on the phone. DAJ couldn't read the writing on it. Say so, and suggest a brighter, closer photo.]", truncated: !!r?.truncated, totalChars: r?.totalChars || 0 });
    }
    return files;
  }

  async function answer(q) {
    await reply(q, { html: "" }); // the phone can say that DAJ is at it: an engineering question gets a minute of thinking first
    hurry = true; // the page you scanned a moment ago belongs to the answer
    await Promise.race([api("/api/phone/collect", { method: "POST", body: "{}" }).catch(() => {}).then(readScans), nap(150000)]); // many pages, or a long recording on a slow connection, don't hold it up for ever
    hurry = false;
    const files = q.picture ? [{ name: "photo.jpg", ...(await pictureOf(await (await fetch(`/api/phone/picture?id=${q.picture}`)).blob())) }] : [];
    const chat = await chatFor(q);
    files.push(...await pagesFor(q, chat));
    const user = { id: uid(), role: "user", content: q.text, files, createdAt: q.at };
    const history = [...chat.messages, user];
    if (q.course) {
      const before = history.filter((m) => m.role === "user").slice(-2, -1).map((m) => m.content);
      const r = await streamLines("/api/course/context", { course: q.course, query: [q.text, ...before].join("\n") }, () => {}).catch(() => null);
      if (r && (r.total || r.dueDates || r.memory)) user.context = { course: q.course, classes: r.classes, files: r.files, list: r.list, total: r.total, dueDates: r.dueDates || "", memory: r.memory || "" };
    }
    const vision = q.picture ? (await api("/api/vision").catch(() => ({}))).model || "" : "";
    const { model, note } = window.dajAuto.chooseModel({ text: q.text, pictures: files.filter((f) => f.image).length, fileChars: files.reduce((n, f) => n + f.text.length, 0), classFiles: !!q.course, installed: state.status.models, visionModel: vision, fallback: state.settings.model });
    if (!model) throw new Error("No AI is running on your laptop. Open DAJ there and pick one.");
    const a = { model, auto: note, content: "", state: "streaming", error: null };
    const r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, messages: wireFor(model, history), think: isEngineering(history) }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "The AI on your laptop didn't answer.");
    const reader = r.body.getReader(), dec = new TextDecoder();
    const html = () => window.dajMarkdown.toHtml(a.content, { math: true, mathml: true });
    for (let sent = 0; ;) {
      const { done, value } = await reader.read();
      if (done) break;
      a.content += dec.decode(value, { stream: true });
      if (Date.now() - sent > 900) { sent = Date.now(); await reply(q, { html: html() }).catch(() => {}); }
    }
    if (!a.content.trim()) throw new Error("The AI on your laptop gave an empty answer. Ask again.");
    a.state = "done";
    await reply(q, { html: html(), done: true });
    chat.messages.push(user, { id: uid(), role: "assistant", council: false, answers: [a], comparison: null, createdAt: Date.now() });
    await persist(chat);
    await loadChats();
    if (state.current === chat) renderMessages();
  }

  async function run() {
    for (;;) {
      const v = await api("/api/phone").catch(() => null);
      if (!v?.connected) { await nap(20000); continue; }
      try {
        const { questions } = await api("/api/phone/questions"); // waits up to 25 seconds for one
        for (const q of questions) {
          while (state.busy || !state.settings) await nap(700); // your chat on the laptop goes first
          for (let n = 0; !state.status.ok && n < 7; n++) { if (n) await nap(10000); await refreshStatus(); } // right after the laptop starts, Ollama or LM Studio can still be on its way
          try { await answer(q); } catch (e) { await reply(q, { html: `<p>${esc(e.message)}</p>`, done: true }); }
        }
      } catch { await nap(15000); } // the box is out of reach
    }
  }

  /** Pages scanned on the phone are pictures. A model on this computer that can look at pictures copies out their writing, so class chats find it. */
  let reading = null, hurry = false; // hurry: a question waits for them
  const readScans = () => (reading ||= (async () => {
    const { unread = [] } = await api("/api/phone").catch(() => ({}));
    if (!unread.length || !(await api("/api/vision").catch(() => ({}))).model) return;
    for (const { id, name } of unread.reverse()) { // the newest first: that's the one a question is about
      for (let calm = 0; !hurry && calm < 15; calm = state.busy ? 0 : calm + 1) await nap(1000); // else when nobody is chatting on the laptop
      const r = await fetch(`/api/phone/picture?id=${id}`).catch(() => ({}));
      if (r.ok) await readPickedFile(new File([await r.blob()], name), () => {}).catch(() => {}); // DAJ remembers the text by the file's fingerprint
      if (r.ok || r.status === 404) await api(`/api/phone/read?id=${id}`, { method: "POST", body: "{}" }).catch(() => {});
    }
  })().finally(() => { reading = null; }));
  const readOn = async () => { for (;;) { await readScans(); await nap(15000); } };
  setTimeout(() => navigator.locks.request("phone-questions", () => Promise.all([run(), readOn()])), 4000); // with DAJ open in two tabs, only one does this
})();
