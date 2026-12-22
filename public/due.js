// Flashcards due: the cards from every class that are ready to study again, and the answer buttons the Studio's flashcards share.
// spaced.js on this computer decides when each card comes back. Uses helpers from app.js.
"use strict";

(() => {
  const GRADES = [[1, "Forgot"], [2, "Hard"], [3, "Got it"], [4, "Easy"]];
  const d = { total: 0, byCourse: {}, next: 0, queue: [], done: 0, back: false, course: "" };

  /** "10 min", "3 days", "2 weeks"… for how long a card waits after an answer. */
  function wait(n) {
    if (!n.days) return `${n.minutes} min`;
    if (n.days < 14) return `${n.days} day${n.days === 1 ? "" : "s"}`;
    if (n.days < 60) return `${Math.round(n.days / 7)} weeks`;
    if (n.days < 365) return `${Math.round(n.days / 30)} months`;
    const y = Math.round(n.days / 36.5) / 10;
    return `${y} year${y === 1 ? "" : "s"}`;
  }
  /** The four answer buttons, each saying when the card comes back. */
  const buttons = (next) => GRADES.map(([g, label], i) => `<button type="button" class="btn ${g === 3 ? "btn-primary" : "btn-outline"} grade" data-grade="${g}" title="Press ${g}"><b>${label}</b><span>${next ? esc(wait(next[i])) : ""}</span></button>`).join("");
  async function rate(item, n, grade) {
    const r = await api("/api/due/rate", { method: "POST", body: JSON.stringify({ item, n, grade }) });
    refresh();
    return r.card;
  }
  const when = (ms) => {
    const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
    return days <= 0 ? `today at ${new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : days === 1 ? "tomorrow" : new Date(ms).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  };

  // ---------- the count on the left and on class pages ----------
  async function refresh() {
    const r = await api("/api/due").catch(() => null);
    if (!r) return;
    const changed = JSON.stringify(r.byCourse) !== JSON.stringify(d.byCourse);
    Object.assign(d, { total: r.total, byCourse: r.byCourse, next: r.next });
    const due = Object.values(r.byCourse).reduce((a, b) => a + b, 0);
    const b = $("openDue");
    b.classList.toggle("hidden", !r.total);
    b.innerHTML = `<span aria-hidden="true">🃏</span>Flashcards${due ? ` <span class="due-count">${due}</span>` : ` <span class="nav-more">done for now</span>`}`;
    if (changed) window.dajStudio?.redraw?.(); // only then, so a box you're typing in isn't redrawn
  }
  /** The line on a class page's Studio. */
  function line(course) {
    const n = d.byCourse[course] || 0;
    return n ? `<p class="due-line">🃏 ${n} flashcard${n === 1 ? "" : "s"} due in this class <button type="button" class="btn btn-primary sm" data-due-course="${esc(course)}">Study them</button></p>` : "";
  }

  // ---------- studying the due cards ----------
  async function start(course = "") {
    const r = await api(`/api/due${course ? `?course=${encodeURIComponent(course)}` : ""}`).catch((e) => ({ error: e.message }));
    Object.assign(d, { queue: r.cards || [], done: 0, back: false, course, error: r.error || "" });
    show();
    if (!$("reviewDialog").open) $("reviewDialog").showModal();
  }
  function show() {
    const box = $("reviewBody");
    $("reviewTitle").textContent = d.course ? `Flashcards due in ${courseLabel(d.course)}` : "Flashcards due";
    const c = d.queue[0];
    const warn = d.error ? `<p class="hint" role="alert">⚠️ ${esc(d.error)}</p>` : "";
    d.error = "";
    if (warn && !c) { box.innerHTML = warn; return; }
    if (!c) {
      box.innerHTML = `<div class="card-done"><p><b>${d.done ? `Done for now: ${d.done} answer${d.done === 1 ? "" : "s"}.` : "Nothing is due right now."}</b></p><p class="hint">${d.next ? `The next card comes back ${esc(when(d.next))}.` : "Make flashcards or a quiz in a class's Studio. Cards you study there, and quiz questions you miss, come back here just before you'd forget them."}</p><div class="study-buttons"><button type="button" class="btn btn-primary" data-due="close">Close</button></div></div>`;
      return box.querySelector("button").focus();
    }
    box.innerHTML = `${warn}<p class="hint">${d.queue.length} to go · ${esc(courseLabel(c.course))} · ${esc(c.title)}${c.from === "quiz" ? " (a quiz question you missed)" : c.from === "exam" ? " (an exam question you missed)" : ""}</p>
      <button type="button" class="flip ${d.back ? "back" : ""}" data-due="flip" aria-live="polite"><span class="flip-side">${d.back ? "Answer" : "Question"}</span><span class="flip-text">${esc(d.back ? c.back : c.front)}</span></button>
      <div class="study-buttons grades">${d.back ? buttons(c.next) : `<button type="button" class="btn btn-primary" data-due="flip">Show answer</button>`}</div>
      ${d.back ? `<p class="hint">How well did you know it? DAJ brings the card back after the time on the button.</p>` : `<p class="hint">Say or write the answer first, then press space to check.</p>`}`;
    box.querySelector(".flip").focus(); // not a grade button: a second space must not answer for you
  }
  async function answer(grade) {
    const c = d.queue[0];
    if (!c || !d.back) return;
    d.queue.shift();
    d.back = false;
    try {
      const card = await rate(c.item, c.n, grade);
      d.done++;
      if (card && card.due < Date.now() + 20 * 60000) d.queue.push(card); // forgotten: once more before you finish
    } catch (e) { d.error = e.message; }
    if (!d.queue.length) d.next = (await api("/api/due").catch(() => ({}))).next || 0;
    show();
  }
  $("reviewBody").addEventListener("click", (e) => {
    const g = e.target.closest("[data-grade]");
    if (g) return answer(Number(g.dataset.grade));
    const a = e.target.closest("[data-due]")?.dataset.due;
    if (a === "flip") { d.back = !d.back; show(); }
    if (a === "close") $("reviewDialog").close();
  });
  $("reviewDialog").addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !d.queue.length) return;
    if (e.key === " " && e.target.closest?.("[data-grade]")) e.preventDefault(); // space never answers for you
    else if (e.key === " " && e.target.tagName !== "BUTTON") { d.back = !d.back; show(); e.preventDefault(); } // a button's own space press flips it
    else if (d.back && /^[1-4]$/.test(e.key)) { answer(Number(e.key)); e.preventDefault(); }
  });
  $("reviewClose").addEventListener("click", () => $("reviewDialog").close());
  $("openDue").addEventListener("click", () => start());
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-due-course]"); if (b) start(b.dataset.dueCourse); });
  if (new URLSearchParams(location.search).has("examples")) return; // the Examples window shows only examples
  window.addEventListener("focus", refresh);
  setInterval(refresh, 15 * 60000);
  refresh();

  window.dajDue = { refresh, line, buttons, rate, wait };
})();
