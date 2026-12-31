// The Today screen: what's worth doing now, and why. today.js on this computer picks it with simple rules. Uses helpers from app.js.
"use strict";

(() => {
  if (new URLSearchParams(location.search).has("examples")) { window.dajToday = { sync() {} }; return; }
  const box = $("today");
  const t = { data: null, at: 0, loading: false };
  const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const time = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const app = document.querySelector(".app");
  const isHome = () => !state.course && !state.current;

  function dueWhen(e) {
    const [y, m, d, h, mi] = e.date.match(/\d+/g).map(Number);
    const at = new Date(y, m - 1, d, h ?? 23, mi ?? 59);
    const clock = h !== undefined ? ` ${time(at)}` : "";
    return e.days < 0 ? "Overdue" : e.days === 0 ? `Today${clock}` : e.days === 1 ? `Tomorrow${clock}` : e.days < 7 ? `${DAY[at.getDay()].slice(0, 3)}${clock}` : at.toLocaleDateString([], { month: "short", day: "numeric" });
  }
  const hello = (now) => { const h = new Date(now).getHours(); return h < 5 ? "Still up?" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };

  function planHtml(d) {
    if (!d.setUp) return `<div class="card today-start"><h2>Three steps to get going</h2>
      <ol><li><b>Add your classes.</b> Choose your schedule or syllabus and DAJ fills them in.</li><li><b>Sort your files.</b> DAJ copies them into a folder for each class. Your originals stay where they are.</li><li><b>Open a class and ask.</b> Answers come from your own notes, and this page starts telling you what to study.</li></ol>
      <button type="button" class="btn btn-primary" data-act="sort">Add my classes</button></div>`;
    if (!d.plan.length) return `<div class="card today-clear"><h2>You're all caught up</h2><p>${d.hasDates ? "Nothing is due soon and no flashcards are waiting." : "Add your due dates and make some flashcards or a practice exam, and this page tells you what to do each day."}</p><div class="study-buttons">${d.hasDates ? "" : `<button type="button" class="btn btn-primary" data-act="dates">Add due dates</button>`}<button type="button" class="btn btn-outline" data-act="ask">Ask something</button></div></div>`;
    return `<ol class="today-plan">${d.plan.map((p, i) => `<li><button type="button" data-plan="${i}"><span class="today-icon" aria-hidden="true">${p.icon}</span><span class="today-what"><b>${esc(p.title)}</b><span>${esc(p.why)}</span></span>${p.minutes ? `<span class="today-min">${p.minutes} min</span>` : ""}<span class="today-go" aria-hidden="true">→</span></button></li>`).join("")}</ol>`;
  }
  function heatHtml(d) {
    const top = Math.max(8, ...d.heat);
    const level = (n) => (!n ? 0 : n < top * 0.25 ? 1 : n < top * 0.5 ? 2 : n < top * 0.75 ? 3 : 4);
    const total = d.heat.reduce((a, b) => a + b, 0);
    const pad = (d.weekday + 1) % 7 ? Array((7 - ((d.heat.length - d.weekday - 1) % 7)) % 7).fill(null) : []; // rows are days of the week
    return `<section class="today-card"><h3>Studying</h3><p class="today-streak">${d.streak ? `<b>${d.streak}</b> day${d.streak === 1 ? "" : "s"} in a row` : total ? "Answer one card to start a new streak" : "Cards, exam questions and tutor steps you do show up here"}</p>
      <div class="heat" role="img" aria-label="${total} answers in the last 12 weeks">${[...pad, ...d.heat].map((n) => (n === null ? "<i class=\"none\"></i>" : `<i class="h${level(n)}"${n ? ` title="${n} answer${n === 1 ? "" : "s"}"` : ""}></i>`)).join("")}</div></section>`;
  }
  /** The semester as one small bar a week. It opens the Semester screen. */
  function semesterHtml(m) {
    const next = m.heavy ? `Week ${m.heavy.n} is ${m.heavy.n === m.current ? "a heavy one" : "the next heavy one"}` : "No heavy weeks ahead";
    return `<section class="today-card"><h3>Semester</h3><button type="button" class="today-weeks" data-act="semester"><span class="sem-strip" aria-hidden="true">${m.weeks.map((w) => `<i class="${w.level}${w.n === m.current ? " now" : ""}" style="height:${Math.round(12 + (88 * w.load) / m.most)}%"></i>`).join("")}</span>
      <span class="hint">${esc(`${m.current ? `Week ${m.current} of ${m.count}. ` : m.begins ? `Starts in ${m.begins} day${m.begins === 1 ? "" : "s"}. ` : ""}${next}.`)}</span></button></section>`;
  }
  function sideHtml(d) {
    const out = [];
    if (d.due.length) out.push(`<section class="today-card"><h3>Due soon</h3><ul class="today-due">${d.due.map((e) => `<li class="${e.days <= 1 ? "soon" : ""}">${e.can ? `<input type="checkbox" data-done="${esc(e.key)}" aria-label="Mark done: ${esc(e.title)}" />` : ""}<span><b>${esc(e.title)}</b><span class="hint">${esc([e.code, dueWhen(e)].filter(Boolean).join(" · "))}</span></span></li>`).join("")}</ul></section>`);
    if (d.classes.length) out.push(`<section class="today-card"><h3>${d.classes[0].tomorrow ? "Tomorrow" : "Classes"}</h3><ul class="today-classes">${d.classes.filter((c) => c.tomorrow === d.classes[0].tomorrow).map((c) => `<li><button type="button" class="lec-link" data-open-class="${esc(c.code)}">${esc(c.code)}</button><span class="hint">${esc(time(c.start))} to ${esc(time(c.end))}</span></li>`).join("")}</ul></section>`);
    if (d.semester) out.push(semesterHtml(d.semester));
    if (d.weak.length) out.push(`<section class="today-card"><h3>Weak spots</h3><ul class="today-weak">${d.weak.map((w, i) => `<li><button type="button" data-weak="${i}" title="Practice ${esc(w.topic)}"><span>${esc(w.topic)} <span class="hint">${esc(courseLabel(w.course))}</span></span><b>${w.percent}%</b><i><i style="width:${Math.max(3, w.percent)}%"></i></i></button></li>`).join("")}</ul></section>`);
    if (d.setUp) out.push(heatHtml(d));
    return out.join("");
  }
  function draw() {
    const d = t.data;
    if (!d) { box.innerHTML = `<p class="hint" role="status">Getting your day ready…</p>`; return; }
    const recent = state.chats.slice(0, 4);
    box.innerHTML = `<header class="today-head"><p>${esc(new Date(d.now).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }))}</p><h1>${hello(d.now)}</h1></header>
      <div class="today-grid"><div>${d.setUp && d.plan.length ? `<h2 class="today-h">Do this next</h2>` : ""}${planHtml(d)}
        ${recent.length ? `<h2 class="today-h">Pick up where you left off</h2><div class="today-recent">${recent.map((c) => `<button type="button" data-chat="${esc(c.id)}"><b>${esc(c.title)}</b><span class="hint">${esc(c.course ? courseLabel(c.course) : "Chat")}</span></button>`).join("")}</div>` : ""}</div>
      <div class="today-side">${sideHtml(d)}</div></div>`;
  }
  async function load() {
    if (t.loading) return;
    t.loading = true;
    try { t.data = await api("/api/today"); t.at = Date.now(); if (isHome()) draw(); } catch { if (!t.data) box.innerHTML = ""; } finally { t.loading = false; }
  }
  /** Called whenever the chat or the class changes: shows Today only when neither is open. */
  function sync(fresh = false) {
    const home = isHome();
    app.classList.toggle("home", home);
    $("openToday").setAttribute("aria-pressed", String(home && !app.classList.contains("organizing"))); // not while another screen is open
    box.classList.toggle("hidden", !home || !state.settings);
    if (!home) return;
    if (t.data) draw();
    if (fresh || Date.now() - t.at > 20000) load();
  }

  // ---------- what the buttons do ----------
  const enter = (course) => { state.current = null; renderMessages(); showScreen(null); window.setCourse(course); };
  const write = (text) => { $("input").value = text; $("input").dispatchEvent(new Event("input", { bubbles: true })); $("input").focus(); };
  function act(a) {
    if (a.do === "cards") return $("openDue").click();
    if (a.do === "sort") return showScreen("organizer");
    if (a.do === "exam" || a.do === "weak") { enter(a.course); return window.dajStudio.start(a.course, "exam", a.topic || "", a.do === "weak" ? "0" : "1"); }
    if (a.do === "warmup") { enter(a.course); write("Give me a five-minute warm-up for my next class: a short recap of the newest topic in my notes, then three quick questions to check I remember it."); return sendMessage(true); }
    if (a.do === "work") { if (a.course) enter(a.course); write(`Help me get started on "${a.title}". What does it need, and what should I do first?`); }
  }
  box.addEventListener("click", (e) => {
    const at = (s) => e.target.closest(s);
    if (at("[data-plan]")) return act(t.data.plan[at("[data-plan]").dataset.plan].act);
    if (at("[data-weak]")) { const w = t.data.weak[at("[data-weak]").dataset.weak]; return act({ do: "weak", course: w.course, topic: w.topic }); }
    if (at("[data-chat]")) return openChat(at("[data-chat]").dataset.chat);
    if (at("[data-open-class]")) return enter(at("[data-open-class]").dataset.openClass);
    const go = at("[data-act]")?.dataset.act;
    if (go === "sort") showScreen("organizer");
    if (go === "semester") showScreen("semester");
    if (go === "ask") $("input").focus();
    if (go === "dates") { const first = window.courseChoices?.()[0]?.[0]; if (first) { enter(first); setTimeout(() => $("courseFiles").querySelector("[data-due-add]")?.click(), 900); } }
  });
  box.addEventListener("change", async (e) => {
    const key = e.target.dataset.done;
    if (!key) return;
    e.target.closest("li").classList.add("done");
    try { await api("/api/calendar/done", { method: "POST", body: JSON.stringify({ key, done: true, code: "" }) }); } catch (err) { alert(err.message); }
    setTimeout(load, 700);
  });
  $("openToday").addEventListener("click", () => { state.current = null; showScreen(null); window.setCourse(""); renderMessages(); $("scroll").scrollTop = 0; sync(true); });
  document.addEventListener("daj-screen", () => sync());
  window.addEventListener("focus", () => { if (isHome()) sync(); });
  $("reviewDialog").addEventListener("close", () => { if (isHome()) load(); });
  $("studioDialog").addEventListener("close", () => { if (isHome()) load(); });
  window.dajToday = { sync, reload: load };
  sync();
})();
