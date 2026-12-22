// Work it out with me: a problem becomes a card in the chat with one small step at a time. tutor.js on this computer solves it first,
// in private, and checks your steps. Nothing is given away until you ask. Uses helpers from app.js.
"use strict";

(() => {
  const FRESH = () => ({ tries: [], help: 0, done: "" }); // done: "you" (you got it) or "shown" (you asked to see it)
  const md = (s) => renderMarkdown(s);
  const line = (s) => md(s).replace(/^<p>|<\/p>$/g, "");
  let checking = null;

  /** What the chat remembers, so you can ask about it afterwards. It never holds a step you haven't reached. */
  function summary(t) {
    const done = t.steps.filter((_, i) => t.work[i].done);
    return `We worked on this problem together, one step at a time${done.length === t.steps.length ? ", and finished it" : ""}.\n\n${done.map((s, i) => `${i + 1}. ${s.ask}\n   ${result(s) || s.answer}`).join("\n")}${done.length < t.steps.length ? `\n\nThe student is now on this step and hasn't solved it yet, so don't give its answer away: ${t.steps[done.length].ask}` : ""}`;
  }
  /** The number DAJ worked out itself. The AI's own arithmetic can be slightly off. */
  const result = (s) => (s.value !== undefined ? `${window.dajGrade.tidyNumber(s.value)}${s.unit ? ` ${s.unit}` : ""}` : "");
  const at = (t) => t.work.findIndex((w) => !w.done);

  function html(m, mi) {
    const t = m.tutor;
    const head = `<div class="answer-head"><span>🧑‍🏫 Work it out with me${t.title ? ` · <b>${esc(t.title)}</b>` : ""}</span>${t.steps ? `<span>${t.work.filter((w) => w.done).length} of ${t.steps.length} steps</span>` : ""}</div>`;
    if (t.state === "making") return `<div class="msg"><div class="answer tutor">${head}<p class="tutor-wait" role="status"><i></i>${esc(t.note || "Reading the problem…")}</p></div></div>`;
    if (t.state !== "ready") return `<div class="msg"><div class="answer error">${head}<div class="answer-body">${esc(t.error || "It stopped before the steps were ready.")}</div><button type="button" class="btn btn-outline sm" data-tutor="${mi}:retry">Try again</button></div></div>`;
    const now = at(t);
    const steps = t.steps.map((s, i) => {
      const w = t.work[i];
      if (w.done) return `<li class="done ${w.done}"><details><summary><span>${w.done === "you" ? "✓" : "👁"}</span><span>${line(s.ask)}</span></summary><div class="answer-body">${md(s.work || s.answer)}${s.value !== undefined ? `<p class="hint">DAJ worked it out: <code>${esc(s.calc)}</code> = <b>${esc(result(s))}</b></p>` : ""}</div></details></li>`;
      if (i !== now) return "";
      const helps = [["nudge", "Nudge"], ["hint", "Hint"]].filter(([k]) => s[k]);
      return `<li class="now"><p class="tutor-ask">${line(s.ask)}</p>
        ${w.tries.map((x) => `<div class="tutor-try ${x.verdict}"><p>${esc(x.text)}</p><p>${x.verdict === "right" ? "✓" : x.verdict === "close" ? "◐" : "✗"} ${line(x.say)}</p></div>`).join("")}
        ${helps.slice(0, w.help).map(([k, l]) => `<p class="tutor-help"><b>${l}</b> ${line(s[k])}</p>`).join("")}
        <div class="tutor-write"><textarea rows="1" id="tutorBox" data-tutor-box="${mi}" placeholder="${s.value !== undefined ? "Your number, with its unit" : "Your answer for this step"}" aria-label="Your answer for this step" ${checking === m ? "disabled" : ""}>${esc(t.draft || "")}</textarea><button type="button" class="btn btn-primary" data-tutor="${mi}:check" ${checking === m ? "disabled" : ""}>${checking === m ? "Checking…" : "Check"}</button></div>
        <div class="study-buttons">${w.help < helps.length ? `<button type="button" class="btn btn-outline sm" data-tutor="${mi}:help">${w.help ? "A bigger hint" : "Give me a nudge"}</button>` : ""}<button type="button" class="btn btn-ghost sm" data-tutor="${mi}:show">Show me this step</button></div>${t.warn ? `<p class="hint" role="alert">⚠️ ${esc(t.warn)}</p>` : ""}</li>`;
    }).join("");
    const mine = t.work.filter((w) => w.done === "you").length;
    return `<div class="msg"><div class="answer tutor">${head}<div class="tutor-bar">${t.work.map((w, i) => `<i class="${w.done || (i === now ? "now" : "")}"></i>`).join("")}</div><ol class="tutor-steps">${steps}</ol>
      ${now < 0 ? `<div class="tutor-end"><p><b>${mine === t.steps.length ? "You did every step yourself." : mine ? `Done. You did ${mine} of ${t.steps.length} steps yourself.` : "That's the whole solution."}</b> ${mine < t.steps.length ? "Try it again from the top without looking, or do a similar one." : "Try one with new numbers while it's fresh."}</p><div class="study-buttons"><button type="button" class="btn btn-primary sm" data-tutor="${mi}:similar">A similar problem</button><button type="button" class="btn btn-outline sm" data-tutor="${mi}:over">Start over</button></div></div>` : ""}
      ${t.files?.length ? `<p class="hint">With your notes: ${t.files.map((f, i) => `<button type="button" class="lec-link" data-tutor-file="${mi}:${i}">${esc(f.name)}</button>`).join(", ")}. The AI can be wrong, so check the result.</p>` : `<p class="hint">The AI worked this out on this computer. It can be wrong, so check the result.</p>`}</div></div>`;
  }
  /** Draw the chat again and keep the cursor in the answer box. */
  function redraw(focus = true) { renderMessages(); if (focus) { const b = $("tutorBox"); if (b) { b.focus({ preventScroll: true }); b.setSelectionRange(b.value.length, b.value.length); } } }

  /** The words in a photo of a problem, read by a model on this computer that can see. */
  async function readPhoto(f, signal) {
    const { model } = await api("/api/vision").catch(() => ({}));
    if (!model) throw new Error("None of the models on this computer can look at pictures. Type the problem instead.");
    const r = await fetch("/api/chat", { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, messages: [{ role: "user", content: [{ type: "text", text: "Copy out the problem in this picture exactly, with every number, unit and label. If there's a diagram, describe what it shows in words. Don't solve it." }, { type: "image_url", image_url: { url: f.image } }] }] }) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "The picture couldn't be read.");
    return (await r.text()).trim();
  }
  async function make(chat, m, user) {
    const t = m.tutor;
    Object.assign(t, { state: "making", note: "Reading the problem…", error: "" });
    setBusy(true);
    state.answering = chat;
    state.abort = new AbortController();
    const { signal } = state.abort;
    const say = (note) => { t.note = note; if (state.current === chat) renderMessages(); };
    redraw(false);
    scrollToEnd(true);
    try {
      let problem = user.content;
      for (const f of (user.files || []).filter((x) => x.image)) { say(`Reading ${f.name}…`); problem += `\n\nFrom the picture ${f.name}:\n${await readPhoto(f, signal)}`; }
      const plan = await streamLines("/api/tutor/plan", { problem, course: state.classFiles ? chat.course : "", files: (user.files || []).filter((f) => !f.image).map((f) => ({ name: f.name, text: f.text })), model: t.model }, (v) => {
        if (v.step === "files") say(v.total ? `Looking through your notes (${v.done} of ${v.total})…` : "Looking through your notes…");
        if (v.step === "solving") say("Solving it in private first, so the hints lead somewhere…");
        if (v.step === "planning") say("Splitting it into steps…");
      }, signal);
      if (!plan) throw new Error("The AI stopped.");
      Object.assign(t, plan, { state: "ready", work: plan.steps.map(FRESH), draft: "" });
      m.answers[0].content = summary(t);
    } catch (e) { Object.assign(t, { state: "error", error: e.name === "AbortError" ? "Stopped." : e.message }); }
    state.answering = null;
    setBusy(false);
    await persist(chat);
    if (state.current === chat) { redraw(); $("tutorBox")?.scrollIntoView({ block: "nearest" }); }
    await loadChats();
    if (t.state === "ready" && !chat.named) nameChat(chat, user, t.model).catch(() => {});
  }
  /** Start from what's typed or attached. The tutor always runs on this computer, even when chat is set to an online model. */
  async function start(text = $("input").value.trim()) {
    if (state.busy) return;
    if (!text && !state.attachments.length) { $("input").focus(); $("sendNote").textContent = "Type, paste or attach a problem first, then press Work it out with me."; return; }
    const picked = targets()[0];
    const model = picked && picked !== AUTO && !isOnline(picked) ? picked : (await autoPick(`solve step by step: ${text}`)).model || state.settings.model;
    if (!model) { $("sendNote").textContent = "Pick a model at the top first."; return; }
    const now = startChat(text || state.attachments[0].name);
    const chat = state.current;
    const user = { id: uid(), role: "user", content: text || "Solve the problem in the attached file.", files: state.attachments, createdAt: now };
    const m = { id: uid(), role: "assistant", council: false, comparison: null, createdAt: now, answers: [{ model, state: "done", content: "", error: null }], tutor: { state: "making", model } };
    chat.messages.push(user, m);
    state.attachments = [];
    $("input").value = "";
    renderAttachments();
    await make(chat, m, user);
  }
  async function check(chat, m) {
    const t = m.tutor;
    const i = at(t);
    const text = (t.draft || "").trim();
    if (!text || checking || i < 0) return $("tutorBox")?.focus();
    checking = m;
    t.warn = "";
    redraw(false);
    try {
      const r = await streamLines("/api/tutor/check", { step: t.steps[i], problem: t.problem, attempt: text, model: t.model }, () => {});
      if (!r) throw new Error("The check stopped.");
      t.work[i].tries.push({ text, verdict: r.verdict, say: r.say });
      if (r.verdict === "right") t.work[i].done = "you";
      t.draft = "";
    } catch (e) { t.warn = e.message; }
    checking = null;
    await save(chat, m);
  }
  async function save(chat, m) { m.answers[0].content = summary(m.tutor); if (state.current === chat) redraw(); await persist(chat); }

  $("messages").addEventListener("input", (e) => { const mi = e.target.dataset?.tutorBox; if (mi === undefined) return; state.current.messages[mi].tutor.draft = e.target.value; e.target.style.height = "auto"; e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`; });
  $("messages").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.target.dataset?.tutorBox !== undefined) { e.preventDefault(); check(state.current, state.current.messages[e.target.dataset.tutorBox]); } });
  $("messages").addEventListener("click", (e) => {
    const file = e.target.closest("[data-tutor-file]")?.dataset.tutorFile;
    if (file) { const [mi, i] = file.split(":").map(Number); return openFound(state.current.messages[mi].tutor.files[i]); }
    const b = e.target.closest("[data-tutor]")?.dataset.tutor;
    if (!b) return;
    const [mi, what] = b.split(":");
    const chat = state.current;
    const m = chat.messages[mi];
    const t = m.tutor;
    const user = chat.messages.slice(0, mi).findLast((x) => x.role === "user");
    if (what === "retry") return state.busy ? null : make(chat, m, user);
    if (what === "check") return check(chat, m);
    if (what === "similar") return start(`Make up one new problem like this one, with different numbers and a small twist, state it clearly, and solve that new problem instead:\n\n${t.problem}`);
    if (what === "over") { t.work = t.steps.map(FRESH); t.draft = ""; return save(chat, m); }
    const w = t.work[at(t)];
    if (!w || checking === m) return;
    if (what === "help") w.help++;
    if (what === "show") w.done = "shown";
    save(chat, m);
  });
  $("tutorBtn").addEventListener("click", () => start());
  window.dajTutor = { html, start };
})();
