// Taking a practice exam in the Studio's viewer: a clock, one question at a time, then your marks with every answer explained.
// exams.js on this computer marks it. What you've written is kept until you finish, even if DAJ closes. Uses helpers from app.js.
"use strict";

window.dajExam = (box, d, item, { note, ask, model, restart, setKeys }) => {
  const qs = d.questions;
  const MINUTES = Math.max(5, Math.round(qs.reduce((n, q) => n + { choice: 1.5, number: 4, short: 3.5 }[q.type], 0) / 5) * 5);
  const worth = (n) => `${n} point${n === 1 ? "" : "s"}`;
  const kept = () => (Array.isArray(item.draft?.answers) && item.draft.answers.length === qs.length ? { flags: [], at: 0, spent: 0, ...item.draft } : null);
  box.dataset.exam = item.id; // marking can take minutes, and another exam may be open by then
  let run = null; // { answers, flags, at, began, spent, timed }
  let timer = null;
  const spent = () => Math.round(run.spent + (Date.now() - run.began) / 1000);
  let saving = 0;
  const send = () => api("/api/exam/draft", { method: "POST", body: JSON.stringify({ id: item.id, draft: item.draft }) }).catch((e) => note(`⚠️ Your answers aren't being saved: ${e.message}`));
  /** Kept with the exam in DAJ's data folder, so closing DAJ halfway loses nothing. */
  const keep = () => { item.draft = { ...run, spent: spent() }; clearTimeout(saving); saving = setTimeout(send, 600); };
  const clock = (s) => `${s < 0 ? "+" : ""}${Math.floor(Math.abs(s) / 60)}:${String(Math.abs(s) % 60).padStart(2, "0")}`;
  const answered = (i) => run.answers[i] !== null && String(run.answers[i]).trim() !== "";
  const alive = () => box.isConnected && box.dataset.exam === item.id && box.classList.contains("exam") && $("studioDialog").open;
  const stopClock = () => { clearInterval(timer); timer = null; };

  function intro() {
    stopClock();
    setKeys(null);
    const saved = kept();
    const tries = item.attempts || [];
    const count = (t, one, many) => { const n = qs.filter((q) => q.type === t).length; return n ? `${n} ${n === 1 ? one : many}` : ""; };
    box.innerHTML = `<div class="exam-intro"><p class="exam-size"><b>${qs.length}</b> questions · <b>${worth(qs.reduce((n, q) => n + q.worth, 0))}</b> · about <b>${MINUTES} minutes</b></p>
      <p class="hint">${[count("choice", "multiple choice", "multiple choice"), count("number", "calculation", "calculations"), count("short", "written answer", "written answers")].filter(Boolean).join(", ")}. Have paper and a calculator ready. DAJ marks it when you finish, and what you miss comes back as flashcards.</p>
      <div class="study-buttons">${saved ? `<button type="button" class="btn btn-primary" data-exam="resume">Keep going (${saved.answers.filter((a) => a !== null && String(a).trim()).length} of ${qs.length} answered)</button>` : ""}<button type="button" class="btn ${saved ? "btn-outline" : "btn-primary"}" data-exam="timed">${saved ? "Start over, timed" : "Start, timed"}</button><button type="button" class="btn btn-outline" data-exam="free">No clock</button></div>
      ${tries.length ? `<h3>Your tries</h3><ul class="exam-tries">${tries.map((a, i) => `<li><span class="exam-bar"><i style="width:${Math.max(2, a.percent)}%"></i></span><b>${a.percent}%</b><span class="hint">${new Date(a.at).toLocaleDateString([], { month: "short", day: "numeric" })}${a.seconds ? `, ${Math.max(1, Math.round(a.seconds / 60))} min` : ""}</span>${i === tries.length - 1 ? `<button type="button" class="lec-link" data-exam="results">See the answers</button>` : ""}</li>`).join("")}</ul>` : ""}</div>`;
  }
  function start(timed) {
    run = { answers: qs.map(() => null), flags: [], at: 0, began: Date.now(), spent: 0, timed };
    keep();
    begin();
  }
  function begin() {
    show();
    stopClock();
    timer = setInterval(() => { if (!alive()) return stopClock(); const c = box.querySelector(".exam-clock"); if (c && run) { const left = MINUTES * 60 - spent(); c.textContent = run.timed ? clock(left) : clock(spent()); c.classList.toggle("late", run.timed && left < 60); } if (spent() % 10 === 0) keep(); }, 1000);
    setKeys((k) => {
      const q = qs[run.at];
      const i = "abcd".indexOf(k.toLowerCase());
      if (k.length === 1 && i >= 0 && q.type === "choice" && q.choices[i]) { pick(i); return true; }
      if (k === "ArrowRight" || k === "ArrowLeft") { go(run.at + (k === "ArrowRight" ? 1 : -1)); return true; }
      return false;
    });
  }
  function go(n) { run.at = Math.max(0, Math.min(qs.length - 1, n)); keep(); show(); }
  function pick(i) { run.answers[run.at] = i; keep(); show(); }
  function show() {
    const q = qs[run.at];
    const a = run.answers[run.at];
    const left = MINUTES * 60 - spent();
    const open = qs.filter((_, i) => !answered(i)).length;
    box.innerHTML = `<div class="exam-top"><div class="exam-dots" role="group" aria-label="Questions">${qs.map((_, i) => `<button type="button" data-go="${i}" class="${i === run.at ? "on" : ""} ${answered(i) ? "full" : ""} ${run.flags.includes(i) ? "flag" : ""}" aria-label="Question ${i + 1}${answered(i) ? ", answered" : ""}${run.flags.includes(i) ? ", marked to check" : ""}">${i + 1}</button>`).join("")}</div><span class="exam-clock" title="${run.timed ? "Time left" : "Time so far"}">${run.timed ? clock(left) : clock(spent())}</span></div>
      <p class="hint">Question ${run.at + 1} of ${qs.length} · ${worth(q.worth)}</p><p class="quiz-q">${esc(q.question)}</p>
      ${q.type === "choice" ? `<div class="quiz-choices">${q.choices.map((c, i) => `<button type="button" data-pick="${i}" class="${a === i ? "picked" : ""}" aria-pressed="${a === i}"><b>${"ABCD"[i]}</b><span>${esc(c)}</span></button>`).join("")}</div>`
        : q.type === "number" ? `<label class="exam-number">Your answer${q.unit ? `, in ${esc(q.unit)} or any unit that fits` : ""}<input id="examAnswer" type="text" maxlength="100" autocomplete="off" placeholder="Such as ${q.unit ? `12.5 ${esc(q.unit)}` : "12.5"}" value="${esc(a ?? "")}" /></label>`
          : `<label class="exam-number">Your answer, in two to four sentences<textarea id="examAnswer" rows="6" maxlength="4000">${esc(a ?? "")}</textarea></label>`}
      <div class="exam-bottom"><button type="button" class="btn btn-outline" data-exam="back" ${run.at ? "" : "disabled"}>Back</button><button type="button" class="btn btn-ghost" data-exam="flag" aria-pressed="${run.flags.includes(run.at)}">${run.flags.includes(run.at) ? "⚑ Marked to check" : "⚐ Check later"}</button>
        ${run.at < qs.length - 1 ? `<button type="button" class="btn btn-primary" data-exam="next">Next</button>` : `<button type="button" class="btn btn-primary" data-exam="finish">Finish${open ? ` (${open} blank)` : ""}</button>`}</div>`;
    const field = $("examAnswer");
    if (!field) return;
    field.focus();
    field.addEventListener("input", () => { run.answers[run.at] = field.value; keep(); const dot = box.querySelector(`[data-go="${run.at}"]`); dot.classList.toggle("full", answered(run.at)); });
    if (q.type === "number") field.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (run.at < qs.length - 1) go(run.at + 1); } });
  }
  async function finish() {
    const open = qs.filter((_, i) => !answered(i)).length;
    if (open && !confirm(`${open} question${open === 1 ? " is" : "s are"} blank. Finish anyway?`)) return;
    keep();
    const seconds = spent();
    const mine = run;
    stopClock();
    clearTimeout(saving); // a late save must not bring the draft back once it's marked
    setKeys(null);
    box.innerHTML = `<div class="exam-intro"><p class="exam-size">Marking your exam…</p><p class="hint" id="examMarking" role="status">DAJ checks the choices and numbers itself.</p></div>`;
    try {
      const result = await streamLines("/api/exam/finish", { id: item.id, answers: mine.answers.map((a) => a ?? ""), seconds, model: await model() }, (v) => { const m = $("examMarking"); if (m && v.total) m.textContent = `Reading your written answers (${v.done + 1} of ${v.total})…`; });
      if (!result) throw new Error("Marking stopped.");
      delete item.draft;
      item.attempts = [...(item.attempts || []), result];
      window.dajDue?.refresh();
      if (alive()) results(true);
    } catch (e) {
      if (!alive()) return;
      run = { ...mine, began: Date.now(), spent: seconds };
      begin();
      note(`⚠️ ${e.message} Your answers are still here.`);
    }
  }
  function results(first = false) {
    stopClock();
    setKeys(null);
    const a = item.attempts.at(-1);
    const before = item.attempts.at(-2);
    const say = a.percent >= 90 ? "You're ready." : a.percent >= 75 ? "Solid. A little more on the weak spots." : a.percent >= 50 ? "Getting there. Work on the topics at the top." : "Good to find out now, not on exam day.";
    const n = (v) => String(Math.round(v * 100) / 100);
    const around = 2 * Math.PI * 52;
    const yours = (q, i) => { const g = a.answers[i]; return g === "" ? "<i>blank</i>" : q.type === "choice" ? esc(`${"ABCD"[g]}. ${q.choices[g] ?? ""}`) : esc(g); };
    const right = (q) => (q.type === "choice" ? esc(`${"ABCD"[q.answer]}. ${q.choices[q.answer]}`) : `${esc(window.dajGrade.tidyNumber(q.value))} ${esc(q.unit)}`);
    box.innerHTML = `<div class="exam-score"><svg viewBox="0 0 120 120" width="132" height="132" role="img" aria-label="${a.percent} percent"><circle cx="60" cy="60" r="52" class="ring"/><circle cx="60" cy="60" r="52" class="ring-in ${first ? "grow" : ""}" style="--full:${around};--at:${around * (1 - a.percent / 100)}"/><text x="60" y="69" text-anchor="middle">${a.percent}%</text></svg>
        <div><p class="score">${n(a.got)} of ${worth(a.max)}</p><p>${say}${before ? ` <span class="hint">${a.percent > before.percent ? `Up from ${before.percent}%.` : a.percent < before.percent ? `It was ${before.percent}% last time.` : "The same as last time."}</span>` : ""}</p>
        <div class="study-buttons"><button type="button" class="btn btn-primary" data-exam="weak">New exam on ${esc(a.topics[0].topic)}</button><button type="button" class="btn btn-outline" data-exam="again">Take it again</button></div></div></div>
      <h3>By topic</h3><ul class="exam-tries topics">${a.topics.map((t) => { const p = Math.round((100 * t.got) / t.max); return `<li><span>${esc(t.topic)}</span><span class="exam-bar ${p < 50 ? "low" : p < 75 ? "mid" : ""}"><i style="width:${Math.max(2, p)}%"></i></span><b>${n(t.got)}/${n(t.max)}</b></li>`; }).join("")}</ul>
      <h3>Every question</h3>${qs.map((q, i) => { const r = a.results[i]; const full = r.got >= q.worth; return `<details class="exam-q ${full ? "ok" : r.got ? "half" : "no"}" ${full ? "" : "open"}><summary><b>${full ? "✓" : r.got ? "◐" : "✗"} ${i + 1}.</b> <span>${esc(q.question)}</span> <em>${n(r.got)}/${q.worth}</em></summary>
        <p><b>You:</b> ${yours(q, i)}</p>${r.note ? `<p class="exam-note">${esc(r.note)}</p>` : ""}
        ${q.type === "short" ? `<p><b>A full answer has:</b></p><ul>${q.points.map((p, k) => `<li>${r.has ? (r.has[k] ? "✓ " : "✗ ") : ""}${esc(p)}</li>`).join("")}</ul>` : full ? "" : `<p><b>Right answer:</b> ${right(q)}</p>`}
        ${q.why ? `<p><b>${q.type === "short" ? "Model answer" : "Why"}:</b> ${esc(q.why)}</p>` : ""}${q.calc && !full ? `<p class="hint">Worked out by DAJ: <code>${esc(q.calc)}</code> = ${esc(window.dajGrade.tidyNumber(q.value))} ${esc(q.unit)}</p>` : ""}
        <div class="study-buttons">${q.type === "short" && a.answers[i] !== "" ? `<span class="hint">${r.yours ? "You marked this." : r.unmarked ? "Mark it yourself:" : "The AI marked this. Don't agree?"}</span>${[[q.worth, "Full"], [q.worth / 2, "Half"], [0, "None"]].map(([v, l]) => `<button type="button" class="btn btn-ghost sm" data-mark="${i}:${v}">${l}</button>`).join("")}` : ""}${full ? "" : `<button type="button" class="btn btn-ghost sm" data-explain="${i}">Explain this in chat</button>`}</div></details>`; }).join("")}`;
    box.scrollTop = 0;
  }
  box.onclick = async (e) => {
    const at = (s) => e.target.closest(s);
    if (at("[data-go]")) return go(Number(at("[data-go]").dataset.go));
    if (at("[data-pick]")) return pick(Number(at("[data-pick]").dataset.pick));
    if (at("[data-mark]")) {
      const [n, got] = at("[data-mark]").dataset.mark.split(":").map(Number);
      try { item.attempts[item.attempts.length - 1] = await api("/api/exam/mark", { method: "POST", body: JSON.stringify({ id: item.id, n, got }) }); const y = box.scrollTop; results(); box.scrollTop = y; } catch (err) { note(`⚠️ ${err.message}`); }
      return;
    }
    if (at("[data-explain]")) { const q = qs[at("[data-explain]").dataset.explain]; return ask(`Explain this exam question step by step: "${q.question}" ${q.type === "short" ? `A full answer has these facts: ${q.points.join("; ")}.` : `The right answer is ${q.type === "choice" ? q.choices[q.answer] : `${window.dajGrade.tidyNumber(q.value)} ${q.unit}`}. Check that it's right.`}`); }
    const a = at("[data-exam]")?.dataset.exam;
    note("");
    if (a === "timed" || a === "free") { if (kept() && !confirm("Start over? The answers you've given so far will go.")) return; return start(a === "timed"); }
    if (a === "resume") { run = { ...kept(), began: Date.now() }; return begin(); }
    if (a === "back") return go(run.at - 1);
    if (a === "next") return go(run.at + 1);
    if (a === "flag") { run.flags = run.flags.includes(run.at) ? run.flags.filter((x) => x !== run.at) : [...run.flags, run.at]; keep(); return show(); }
    if (a === "finish") return finish();
    if (a === "results") return results();
    if (a === "again") return intro();
    if (a === "weak") return restart(item.attempts.at(-1).topics[0].topic);
  };
  if (kept() || !item.attempts?.length) intro(); else results();
};
