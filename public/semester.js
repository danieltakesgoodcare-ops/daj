// The Semester screen: every week and class on one page, the heavy weeks, and when to start the big things.
// semester.js on this computer works it out with simple rules. Uses helpers from app.js.
"use strict";

(() => {
  if (new URLSearchParams(location.search).has("examples")) return; // the Examples window shows only examples
  const root = $("semester");
  const s = { data: null, open: new Set(), past: false, note: "", loading: false };
  const day = (key) => { const [y, m, d, h = 0, mi = 0] = key.match(/\d+/g).map(Number); return new Date(y, m - 1, d, h, mi); };
  const short = (key) => day(key).toLocaleDateString([], { month: "short", day: "numeric" });
  const full = (key) => `${day(key).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}${key.length > 10 ? `, ${day(key).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}`;
  const span = (w) => { const a = day(w.from), b = day(w.to); return `${short(w.from)} – ${a.getMonth() === b.getMonth() ? b.getDate() : short(w.to)}`; };
  const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
  /** Text with class codes that don't break in half at the end of a line. */
  const whole = (text) => esc(text).replace(/([A-Z])-(?=\d)/g, "$1\u2011");
  const LEVEL = { heavy: "Heavy", busy: "Busy", normal: "", light: "Light", free: "Nothing due", unknown: "No dates yet" };

  const when = (e) => (e.days === 0 ? "today" : e.days === 1 ? "tomorrow" : `in ${e.days} days`);
  function startsHtml(d) {
    const row = (e, now) => `<li><button type="button" data-start="${esc(e.key)}"><span class="sem-mark ${e.kind}" aria-hidden="true"></span><span class="today-what"><b>${esc(e.title)}</b><span>${whole(`${e.code ? `${e.code} · ` : ""}${now ? `due ${when(e)}, ${full(e.date)}` : `start ${full(e.start)}, due ${short(e.date)}`}`)}</span><span>${whole(e.why)}.</span></span><span class="today-go" aria-hidden="true">→</span></button></li>`;
    if (!d.startNow.length && !d.startNext.length) return "";
    return `<section class="sem-card"><h2>${d.startNow.length ? "Start now" : "Start next"}</h2><ul class="sem-starts">${(d.startNow.length ? d.startNow : d.startNext).map((e) => row(e, !!d.startNow.length)).join("")}</ul>
      ${d.startNow.length && d.startNext.length ? `<details><summary>Coming up next</summary><ul class="sem-starts">${d.startNext.map((e) => row(e, false)).join("")}</ul></details>` : ""}</section>`;
  }
  function heavyHtml(d) {
    const none = d.thin ? "None in the weeks DAJ knows about." : "None. Your exams and projects are spread out well.";
    return `<section class="sem-card"><h2>Heaviest weeks</h2>${d.heavy.length ? `<ul class="sem-heavy">${d.heavy.map((w) => `<li><button type="button" data-go="${w.n}"><b>Week ${w.n}</b> <span class="hint">${esc(span(w))}</span></button><p>${whole(w.reason)}.${w.tip ? ` ${esc(w.tip)}` : ""}</p></li>`).join("")}</ul>` : `<p class="hint">${none}</p>`}</section>`;
  }

  function weekHtml(d, w) {
    const codes = [...d.classes.map((c) => c.code), ...(d.other ? [""] : [])];
    const cell = (code) => {
      const mine = w.items.filter((e) => e.code === code);
      const small = mine.filter((e) => !e.big);
      return `<td data-class="${esc(code || "Other")}"${mine.length ? "" : ` class="none"`}>${mine.filter((e) => e.big).map((e) => `<span class="sem-big ${e.kind}${e.done ? " done" : ""}" title="${esc(`${e.title}, ${full(e.date)}`)}">${esc(e.title)}</span>`).join("")}${small.length ? `<span class="sem-dots" title="${esc(small.map((e) => `${e.title}, ${full(e.date)}`).join("\n"))}">${small.slice(0, 6).map((e) => `<i class="${e.done ? "done" : ""}"></i>`).join("")}${small.length > 6 ? "+" : ""}<span class="sr-only">${many(small.length, "smaller thing")}</span></span>` : ""}</td>`;
    };
    const open = s.open.has(w.n);
    const now = w.n === d.current;
    return `<tr class="${w.level}${now ? " now" : ""}${d.over || (d.current && w.n < d.current) ? " past" : ""}" id="semWeek${w.n}">
      <th scope="row"><button type="button" data-week="${w.n}" aria-expanded="${open}"${w.items.length ? "" : " disabled"}><b>Week ${w.n}${now ? ` <span class="sem-now">now</span>` : ""}</b><span>${esc(span(w))}</span></button></th>
      ${codes.map(cell).join("")}
      <td class="sem-load"><span class="sem-bar" aria-hidden="true"><i style="width:${Math.round((100 * w.load) / d.most)}%"></i></span><span>${LEVEL[w.level]}</span></td></tr>
      ${open ? `<tr class="sem-detail"><td colspan="${codes.length + 2}"><ul>${w.items.map((e) => `<li class="${e.done ? "done" : ""}">${e.key ? `<input type="checkbox" data-done="${esc(e.key)}"${e.done ? " checked" : ""}${e.can ? "" : " disabled"} aria-label="Done: ${esc(e.title)}" />` : ""}<span class="when">${esc(full(e.date))}</span><span>${e.code ? `<b>${esc(e.code)}</b> ` : ""}${esc(e.title)}${e.big && !e.done && !e.start.startsWith(e.date.slice(0, 10)) ? ` <span class="hint">Start ${esc(short(e.start))}. ${whole(e.why)}.</span>` : ""}</span></li>`).join("")}</ul></td></tr>` : ""}`;
  }
  /** What's missing for the whole picture, and the button that adds it. */
  function missingHtml(d) {
    const out = [];
    if (!d.classes.length) return `<div class="card today-start"><h2>Add your classes first</h2><p>Choose your schedule or syllabus in Organize files, and DAJ fills in your classes and the semester's dates.</p><button type="button" class="btn btn-primary" data-sem="classes">Add my classes</button></div>`;
    if (!d.hasDates) out.push(`Tell DAJ the first and last day of the semester. <button type="button" class="lec-link" data-sem="classes">Add them</button>`);
    if (!d.knownTo) out.push(`No due dates yet. Connect Halo or Canvas, or paste the schedule from a syllabus. <button type="button" class="lec-link" data-sem="dates">Add due dates</button>`);
    else if (d.thin && !d.over) out.push(`DAJ knows your due dates up to ${esc(short(d.knownTo))}. Paste the rest from each syllabus to see the whole semester. <button type="button" class="lec-link" data-sem="dates">Add due dates</button>`);
    return out.map((t) => `<p class="sem-missing">${t}</p>`).join("");
  }
  function headline(d) {
    if (d.over) return "This semester is over. Add the next one in Organize files.";
    const ahead = [d.ahead.exams && many(d.ahead.exams, "exam"), d.ahead.projects && many(d.ahead.projects, "project or paper", "projects or papers")].filter(Boolean).join(" and ");
    return `${d.current ? `Week ${d.current} of ${d.count}` : d.begins ? `Starts ${when({ days: d.begins })}` : ""}${ahead ? ` · ${ahead} ahead` : ""}`;
  }
  /** Weeks that are over fold into one line. Printed, they all show (styles.css). */
  function pastHtml(d) {
    const n = d.current - 1;
    return n > 0 && !d.over ? `<tr class="sem-fold"><td colspan="${d.classes.length + (d.other ? 3 : 2)}"><button type="button" class="lec-link" data-sem="past" aria-expanded="${s.past}">${s.past ? "Hide" : "Show"} ${n === 1 ? "week 1" : `weeks 1 to ${n}`}</button></td></tr>` : "";
  }
  function draw() {
    const d = s.data;
    if (!d) { root.innerHTML = `<h1>Your semester</h1><p class="hint" role="status">${s.loading ? "Putting your semester together…" : ""}</p>`; return; }
    const title = d.semester.replace(/\s+-\s+/g, " ") || "Your semester";
    const table = d.classes.length && d.knownTo ? `<div class="sem-scroll"><table class="sem-map"><caption class="sr-only">Every week of the semester, with what's due in each class</caption>
      <thead><tr><th scope="col">Week</th>${d.classes.map((c) => `<th scope="col" title="${esc(c.name)}">${esc(c.code)}</th>`).join("")}${d.other ? `<th scope="col">Other</th>` : ""}<th scope="col">How full</th></tr></thead>
      <tbody class="${s.past ? "" : "fold"}">${pastHtml(d)}${d.weeks.map((w) => weekHtml(d, w)).join("")}</tbody></table></div>
      <p class="sem-key"><span class="sem-mark exam"></span>exam <span class="sem-mark project"></span>project or paper <span class="sem-dots"><i></i></span>anything smaller<span class="screen-only">. Click a week for its list.</span></p>` : "";
    root.innerHTML = `<header class="sem-head"><div><h1>${esc(title)}</h1><p class="lead">${esc(headline(d))}</p></div>
      ${table ? `<div class="sem-actions"><button type="button" class="btn btn-outline" data-sem="file">Add start days to my calendar</button><button type="button" class="btn btn-outline" data-sem="print">Print</button></div>` : ""}</header>
      <p class="hint" id="semNote" role="status">${esc(s.note)}</p>${missingHtml(d)}
      ${table ? `<div class="sem-top">${startsHtml(d)}${heavyHtml(d)}</div>${table}` : ""}`;
  }
  async function load() {
    if (s.loading) return;
    s.loading = true;
    if (!s.data) draw();
    try { s.data = await api("/api/semester"); } catch (e) { s.note = e.message; }
    s.loading = false;
    if (!root.classList.contains("hidden")) draw();
  }

  // ---------- what the buttons do ----------
  const enter = (course) => { state.current = null; renderMessages(); showScreen(null); window.setCourse(course); };
  /** An exam opens a practice exam for that class. Anything else opens the class with a question to get going. */
  function start(key) {
    const e = s.data.weeks.flatMap((w) => w.items).find((x) => x.key === key && x.big);
    if (!e) return;
    if (e.code) enter(e.code); else showScreen(null);
    if (e.kind === "exam" && e.code) return window.dajStudio.start(e.code, "exam", "", "1");
    $("input").value = `Help me plan "${e.title}". It's due ${full(e.date)}. What are the steps, and what should I do first?`;
    $("input").dispatchEvent(new Event("input", { bubbles: true }));
    $("input").focus();
  }
  async function saveFile() {
    const { events, text } = await api("/api/semester/start-days");
    if (!events) { s.note = "Nothing to add: no exam or project with a start day ahead."; return draw(); }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
    a.download = "DAJ start days.ics";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    s.note = `Saved DAJ start days.ics with ${many(events, "start day")}. Open the file to add them to your calendar.`;
    draw();
  }
  root.addEventListener("click", async (e) => {
    const at = (q) => e.target.closest(q);
    const week = Number(at("[data-week]")?.dataset.week || at("[data-go]")?.dataset.go || 0);
    if (week) {
      if (at("[data-go]") || !s.open.has(week)) s.open.add(week); else s.open.delete(week);
      draw();
      const row = $(`semWeek${week}`);
      row.querySelector("button").focus({ preventScroll: true });
      if (at("[data-go]")) row.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return;
    }
    if (at("[data-start]")) return start(at("[data-start]").dataset.start);
    const what = at("[data-sem]")?.dataset.sem;
    if (what === "classes") return showScreen("organizer");
    if (what === "dates") { const first = s.data.classes[0]?.code; if (first) { enter(first); setTimeout(() => $("courseFiles").querySelector("[data-due-add]")?.click(), 900); } return; }
    if (what === "past") { s.past = !s.past; draw(); return root.querySelector('[data-sem="past"]').focus(); }
    if (what === "print") return window.print();
    if (what === "file") try { await saveFile(); } catch (err) { s.note = err.message; draw(); }
  });
  root.addEventListener("change", async (e) => {
    const key = e.target.dataset.done;
    if (!key) return;
    s.note = "";
    try { await api("/api/calendar/done", { method: "POST", body: JSON.stringify({ key, done: e.target.checked, code: "" }) }); } catch (err) { s.note = err.message; }
    await load();
    [...root.querySelectorAll("[data-done]")].find((b) => b.dataset.done === key)?.focus();
  });
  document.addEventListener("daj-screen", (e) => { if (e.detail === "semester") { s.note = ""; draw(); load(); } });
  window.addEventListener("focus", () => { if (!root.classList.contains("hidden") && !root.contains(document.activeElement)) load(); });
})();
