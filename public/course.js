// Course pages: pick a class or project and chat shows its chats, your files, and its examples together. Uses helpers from app.js.
"use strict";

(() => {
  const panel = $("courseFiles");
  const view = { classes: [], info: null, error: "", filter: "", semester: "", show: localStorage.getItem("daj.semester") || "", due: null, dueAll: false };
  // A semester chat is "@" and the semester's name. It reads the files of every class in it. "@*" is General inquiries: every file.
  const GENERAL = "@*";
  // Newest first: "Spring Semester - 2027" before "Fall Semester - 2026".
  const order = (s) => { const y = +(/(\d{4})/.exec(s) || [])[1] || 0; const t = /spring|winter/i.test(s) ? 1 : /summer/i.test(s) ? 2 : /fall|autumn/i.test(s) ? 3 : 0; return y * 10 + t; };
  const semesters = () => [...new Set(view.classes.filter((c) => !c.project).map((c) => c.semester || view.semester))].filter(Boolean).sort((a, b) => order(b) - order(a));
  const semesterOf = (c) => (c.project ? "" : c.semester || view.semester);
  const classOf = (code) => view.classes.find((c) => c.code === code)
    || (code === GENERAL && view.classes.length ? { code, name: "", semester: "", whole: true, general: true } : undefined)
    || (String(code).startsWith("@") && semesters().includes(code.slice(1)) ? { code, name: "", semester: code.slice(1), whole: true } : undefined);

  // ---------- sidebar ----------
  function renderList() {
    const item = (c) => `<li class="${c.code === state.course ? "active" : ""}"><button class="open" data-course="${esc(c.code)}" aria-pressed="${c.code === state.course}" title="${esc(c.name || c.code)}">${esc(c.code)}${c.name ? ` <span class="hint">${esc(c.name)}</span>` : ""}</button></li>`;
    const whole = (s) => `<li class="semester-chat ${`@${s}` === state.course ? "active" : ""}"><button class="open" data-course="${esc(`@${s}`)}" aria-pressed="${`@${s}` === state.course}" title="Questions about all your ${esc(s)} classes">🗂 All classes <span class="hint">${esc(s)}</span></button></li>`;
    if (!view.classes.length) { $("courseList").innerHTML = `<p class="hint">Add classes in Organize files and they show up here.</p>`; return; }
    const all = semesters();
    // The menu shows the semester of the open class, or the one you picked, or this semester.
    const open = classOf(state.course);
    const shown = open && !open.general && !open.pinned && (open.semester || semesterOf(open)) ? (open.semester || semesterOf(open)) : all.includes(view.show) ? view.show : view.semester || all[0] || "";
    const general = `<li class="semester-chat ${state.course === GENERAL ? "active" : ""}"><button class="open" data-course="${GENERAL}" aria-pressed="${state.course === GENERAL}" title="Questions about any of your files, every class and every semester">🌐 General inquiries <span class="hint">every file</span></button></li>`;
    const menu = all.length > 1 ? `<label class="semester-pick"><span class="hint">Semester</span><select id="semesterPick">${all.map((s) => `<option value="${esc(s)}" ${s === shown ? "selected" : ""}>${esc(s.replace(/\s*semester\s*-?\s*/i, " ").trim())}${s === view.semester ? " (now)" : ""}</option>`).join("")}</select></label>` : "";
    const classes = view.classes.filter((c) => !c.project && semesterOf(c) === shown);
    const projects = view.classes.filter((c) => c.project);
    const kept = view.classes.filter((c) => c.pinned && !classes.includes(c)); // classes from other semesters you chose to always see
    $("courseList").innerHTML = `<ul>${general}</ul>${kept.length ? `<p class="hint">Always shown</p><ul>${kept.map(item).join("")}</ul>` : ""}${menu}<ul>${classes.length && shown ? whole(shown) : ""}${classes.map(item).join("")}</ul>${projects.length ? `<p class="hint">Projects</p><ul>${projects.map(item).join("")}</ul>` : ""}`;
  }
  $("courseList").addEventListener("change", (e) => {
    if (e.target.id !== "semesterPick") return;
    view.show = e.target.value;
    localStorage.setItem("daj.semester", view.show);
    // Leave a class of another semester, so the menu shows the one you picked.
    if (state.course && state.course !== GENERAL) window.setCourse(`@${view.show}`); else renderList();
  });

  // ---------- files ----------
  function groups(files, place) {
    const words = view.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = files.filter((f) => words.every((w) => f.path.toLowerCase().includes(w)));
    if (!shown.length) return `<p class="hint">${files.length ? "No names match." : ""}</p>`;
    return [...new Set(shown.map((f) => f.group))].map((g) => `<h4>${esc(g)}</h4><ul class="file-list">${shown.filter((f) => f.group === g).map((f) => `<li><button data-open="${esc(f.path)}" data-place="${f.place || place}" ${f.picture ? "data-picture" : ""} title="${esc(f.path)}"><span>${f.picture && extOf(f.name) !== ".pdf" ? "🖼" : "📄"} ${esc(f.name)}</span><span class="sz">${fmtSize(f.size)}</span></button></li>`).join("")}</ul>`).join("");
  }
  function renderLists() {
    const v = view.info;
    $("courseMine").innerHTML = v.mine.length ? groups(v.mine, "organized") : `<p class="hint">Nothing here yet. Sort some files for ${esc(v.code)} in Organize files.</p>`;
    $("courseExamples").innerHTML = v.examples.length ? groups(v.examples, "reference")
      : `<p class="hint">${!v.hasReference ? "To see examples, choose a reference folder in Organize files, step 1." : v.examplesFolder ? "That folder is empty or was moved." : `Nothing in your reference folder has ${esc(v.code)} in its name. Pick its folder above.`}</p>`;
  }
  // Packs other DAJ users shared (shared.js): read-only, with who made them.
  function renderShared() {
    const box = $("courseShared");
    if (!box) return;
    const packs = view.info.shared || [];
    box.innerHTML = packs.length ? packs.map((p) => `<div class="shared-pack"><b>${esc(p.title)}</b> <span class="hint">${p.space ? "👥 shared space, " : ""}from ${esc(p.from || "a DAJ user")}, ${esc(p.made)}</span>
        ${p.note ? `<p class="hint">${esc(p.note)}</p>` : ""}
        ${p.viewOnly ? [...new Set(p.files.map((f) => f.group))].map((g) => `<details class="class-link-group"><summary>${esc(g || "Files")} <span class="hint">${p.files.filter((f) => f.group === g).length}</span></summary><ul class="file-list">${p.files.filter((f) => f.group === g).map((f) => `<li><button data-open="${esc(f.path)}" data-place="shared"${f.picture ? ' data-picture="1"' : ""}><span>📄 ${esc(f.name)}</span></button></li>`).join("")}</ul></details>`).join("")
          : `<ul class="file-list">${p.files.map((f) => `<li><button data-open="${esc(f.path)}" data-place="shared"><span>📘 ${esc(f.name)}</span></button></li>`).join("")}</ul>`}
        ${p.space ? `<p class="hint">Read-only: only ${esc(p.from || "they")} can change these. They update by themselves.</p>` : `${p.community ? "" : p.viewOnly ? `<p class="hint">For looking at in DAJ. This class's chats answer from these files too.</p><button class="btn btn-ghost sm" data-class-update="${esc(p.id)}">Get the newest files</button> ` : ""}${p.community ? `<p class="hint">From students in the DAJ community. For looking at and asking about in DAJ. It updates by itself.</p>` : `<button class="btn btn-ghost sm" data-pack-remove="${esc(p.id)}">Remove</button>`}`}</div>`).join("")
      : `<p class="hint">Study packs other DAJ users made: their study guides, flashcards, quizzes and notes, not their class files. This class's chats read them too. To share yours, press Share.</p>`;
  }
  window.reloadCourse = () => state.course && load(state.course);
  function renderPanel() {
    $("filesPanel").classList.toggle("in-course", !!state.course);
    panel.classList.toggle("hidden", !state.course);
    if (!state.course) return;
    const v = view.info;
    if (!v) { panel.innerHTML = `<p class="hint" role="status">${esc(view.error || "Looking for files…")}</p>`; return; }
    const listed = view.classes.find((c) => c.code === v.code);
    const isProject = listed?.project;
    panel.innerHTML = `<div class="course-head"><b>${esc(courseLabel(v.code))} files</b><button class="btn btn-ghost sm" data-refresh>Refresh</button></div>
      ${listed && !isProject && (listed.pinned || semesterOf(listed) !== view.semester) ? `<label class="keep-class"><input type="checkbox" id="courseKeep" ${listed.pinned ? "checked" : ""} /> Always show this class in my list</label>` : ""}
      ${isProject ? "" : `<div class="course-head"><h3>Due dates</h3><button class="btn btn-ghost sm" data-due-add>Add</button></div><div id="courseDue"></div>`}
      <div class="course-head"><h3>DAJ remembers</h3><button class="btn btn-ghost sm" data-memory="${esc(v.code)}">Open</button></div>
      <div id="studioPanel"></div>
      ${isProject ? "" : `<details class="other-ai"><summary>Use these files in other AI tools</summary>
        <p class="hint">Want ${esc(courseLabel(v.code))}'s files in NotebookLM, Perplexity, ChatGPT, Claude, Codex or Gemini too? Add this class's folder there yourself. It's optional; DAJ's own chats already read these files.</p>
        <div class="study-buttons"><button class="btn btn-outline sm" data-class-folder>📂 Show the class folder</button><a class="btn btn-ghost sm" href="https://danieltakesgoodcare-ops.github.io/daj/diy.html" target="_blank" rel="noopener">How to add it to each AI tool</a></div>
        <p class="hint" id="classFolderNote"></p></details>`}
      ${isProject || v.code.startsWith("@") ? "" : `<div class="course-head wraps"><h3>Shared with you <span class="hint">${(v.shared || []).length}</span></h3><span><button class="btn btn-outline sm" data-class-share>🔗 Share by link</button><button class="btn btn-outline sm" data-class-open>Open a link</button><button class="btn btn-ghost sm" data-share-make>Share a pack</button><button class="btn btn-ghost sm" data-share-open>Open a pack</button><button class="btn btn-ghost sm" data-space-open>👥 Shared space</button></span></div>
      <div id="courseShared"></div>`}
      <input id="courseFilter" type="search" placeholder="Filter by name" aria-label="Filter files by name" value="${esc(view.filter)}" />
      <h3>My files <span class="hint">${v.mineTotal}</span></h3><div id="courseMine"></div>
      <h3>Examples <span class="hint">${v.examplesTotal}</span></h3>
      ${v.hasReference && !v.whole ? `<select id="courseFolder" aria-label="Where this course's examples are"><option value="">Match by course name</option>${[...new Set([...v.folders, v.examplesFolder])].filter(Boolean).map((f) => `<option value="${esc(f)}" ${f === v.examplesFolder ? "selected" : ""}>${esc(f)}</option>`).join("")}</select>
      <div class="also-use">${v.also.map((f) => `<span>📁 ${esc(f.split("/").slice(-2).join(" › "))}<button type="button" data-also-remove="${esc(f)}" aria-label="Stop using ${esc(f)}" title="Stop using this folder here">✕</button></span>`).join("")}
        <select id="courseAlso" aria-label="Also use another reference folder for this class"><option value="">Also use another folder…</option>${v.folders.filter((f) => !v.also.includes(f)).map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join("")}</select></div>` : ""}
      <div id="courseExamples"></div>
      ${v.truncated || v.mineTotal > v.mine.length || v.examplesTotal > v.examples.length ? `<p class="hint">There are too many files to list them all. You can still ask for one by name in chat.</p>` : ""}`;
    renderLists();
    renderShared();
    renderDue();
    window.dajStudio?.render(v.code);
  }

  // ---------- due dates (from Halo, Canvas or a calendar file; see calendar.js) ----------
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const toDate = (key) => { const [y, m, d, h = 0, mi = 0] = key.match(/\d+/g).map(Number); return new Date(y, m - 1, d, h, mi); };
  const whenText = (key) => {
    const d = toDate(key);
    return `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}${key.length > 10 ? ` ${(d.getHours() % 12) || 12}:${String(d.getMinutes()).padStart(2, "0")}${d.getHours() < 12 ? "am" : "pm"}` : ""}`;
  };
  function renderDue() {
    const box = $("courseDue");
    if (!box) return;
    const due = view.due;
    if (!due) { box.innerHTML = `<p class="hint">Looking for due dates…</p>`; return; }
    const whole = state.course.startsWith("@");
    const soon = Date.now() + 3 * 86400000;
    // A checkbox on each one: check it when you've handed it in, and it leaves this list and your planners. Halo's "Submitted" checks it by itself.
    const check = (e) => e.key ? `<input type="checkbox" class="due-check" data-due-done="${esc(e.key)}"${e.done ? " checked" : ""}${e.doneBy === "halo" ? ` disabled title="Halo shows it handed in"` : e.doneBy === "classes" ? ` disabled title="Checked off in each class"` : ""} aria-label="${e.done ? "Done" : "Mark done"}: ${esc(e.title)}" />` : "";
    const who = (e) => e.codes ? `<b>All classes</b> ` : whole && e.code ? `<b>${esc(e.code)}</b> ` : "";
    const item = (e, past) => `<li class="${e.done ? "done" : past ? "past" : toDate(e.end || e.date) < soon ? "soon" : ""}"${e.parts ? ` title="${esc(e.parts.join("\n"))}"` : ""}>${check(e)}<span class="when">${esc(e.from ? `${whenText(e.from)} –` : "")} ${esc(whenText(e.date))}${e.end ? ` – ${esc(whenText(e.end))}` : ""}</span><span>${who(e)}${esc(e.title)}</span></li>`;
    const shown = view.dueAll ? due.upcoming : due.upcoming.slice(0, 8);
    const broken = due.sources.filter((s) => s.error);
    const done = due.done || [];
    box.innerHTML = (due.upcoming.length || due.recent.length || done.length
      ? `<ul class="due-list">${due.recent.slice(-3).map((e) => item(e, true)).join("")}${shown.map((e) => item(e, false)).join("")}</ul>${due.upcoming.length > shown.length ? `<button class="btn btn-ghost sm" data-due-more>Show all ${due.upcoming.length}</button>` : ""}`
        + (done.length ? `<details class="due-done"><summary>✓ ${done.length} done</summary><ul class="due-list">${done.map((e) => item(e, false)).join("")}</ul></details>` : "")
      : `<p class="hint">${due.sources.length ? "Nothing due for this one. Ask \"what's due this week\" in chat any time." : "Click Add to bring in due dates from Halo or Canvas. Then ask \"what's due this week\" in chat."}</p>`)
      + broken.map((s) => `<p class="hint">⚠ ${esc(s.name)}: ${esc(s.error)}</p>`).join("");
  }
  async function markDone(key, on) {
    const code = state.course;
    try {
      const due = await api("/api/calendar/done", { method: "POST", body: JSON.stringify({ key, done: on, code }) });
      if (state.course === code) { view.due = due; renderDue(); }
    } catch (e) { alert(e.message); loadDue(code); }
  }
  document.addEventListener("change", (e) => { // the list is drawn again on every class page, so listen above it
    const box = e.target.closest?.("#courseDue [data-due-done]");
    if (box) markDone(box.dataset.dueDone, box.checked);
  });
  async function loadDue(code) {
    if (code.startsWith("@") ? false : view.classes.find((c) => c.code === code)?.project) return;
    try {
      const due = await api(`/api/calendar?code=${encodeURIComponent(code)}`);
      if (state.course === code) { view.due = due; renderDue(); }
    } catch (e) {
      if (state.course === code) { view.due = { upcoming: [], recent: [], sources: [] }; renderDue(); }
    }
  }
  function renderSources() {
    const all = view.due?.sources || [];
    const what = { link: "calendar link", pasted: "pasted", file: "calendar file", halo: "read by itself from Halo" };
    const halo = view.due?.halo || {};
    $("dueHalo").textContent = halo.connected ? "Check Halo now" : "Connect Halo";
    $("dueHalo").disabled = halo.available === false;
    $("dueHaloNote").textContent = halo.available === false ? "Connecting Halo works in the DAJ app. Open DAJ from its desktop shortcut."
      : halo.connected ? "Halo is connected. DAJ reads it every few hours while it's open." : "Sign in to Halo once, on Halo's own sign-in page. DAJ then reads all your classes' due dates by itself every few hours.";
    $("dueSources").innerHTML = all.length
      ? `<h3>Added so far</h3><ul class="due-sources">${all.map((s) => `<li><span>${esc(s.name)} <span class="hint">${esc(what[s.kind] || "")}${s.code ? `, for ${esc(s.code)}` : ""}, ${s.count} dates${s.error ? ` ⚠ ${esc(s.error)}` : ""}</span></span><button type="button" class="btn btn-ghost sm" data-due-remove="${esc(s.id)}">Remove</button></li>`).join("")}</ul>${all.some((s) => s.kind === "link") ? `<button type="button" class="btn btn-ghost sm" data-due-refresh>Check links now</button>` : ""}`
      : "";
  }
  function openDue() {
    $("dueText").value = "";
    $("dueFile").value = "";
    const c = classOf(state.course);
    $("dueTitle").textContent = c?.general ? "Add due dates for your classes" : c?.whole ? `Add due dates for your ${c.semester} classes` : `Add due dates for ${state.course}`;
    $("dueNote").textContent = c?.whole ? "Dates are matched to classes by their code or a nickname." : `Dates that don't name another class are kept with ${state.course}.`;
    renderSources();
    $("dueDialog").showModal();
    $("dueText").focus();
  }
  async function sendDue(path, body, note) {
    const code = state.course;
    $("dueNote").textContent = note;
    $("dueAdd").disabled = true;
    try {
      view.due = await api(path, { method: "POST", body: JSON.stringify({ code: code.startsWith("@") ? "" : code, ...body }) });
      if (!code.startsWith("@")) renderDue(); else loadDue(code);
      renderSources();
      return true;
    } catch (e) {
      $("dueNote").textContent = e.message;
      return false;
    } finally { $("dueAdd").disabled = false; }
  }
  $("dueCancel").addEventListener("click", () => $("dueDialog").close());
  $("dueHalo").addEventListener("click", async () => {
    const connected = view.due?.halo?.connected;
    $("dueHalo").disabled = true;
    const ok = connected
      ? await sendDue("/api/calendar/refresh", {}, "Reading Halo. This takes a minute or two…")
      : await sendDue("/api/calendar/halo", {}, "A Halo window opened. Sign in there; it closes by itself once your calendar shows. Then DAJ reads it, which takes a minute or two…");
    $("dueHalo").disabled = false;
    const problem = view.due?.sources.find((s) => s.kind === "halo")?.error;
    if (ok) $("dueNote").textContent = problem || "Done. Your Halo due dates are on each class page.";
  });
  $("dueForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = $("dueText").value;
    const link = /^\s*(https|webcals?):\/\/\S+\s*$/i.test(text);
    if (await sendDue("/api/calendar", { text }, link ? "Reading the calendar link…" : "Reading the dates…")) {
      $("dueText").value = "";
      $("dueNote").textContent = "Added. Add more, or close this.";
    }
  });
  $("dueFile").addEventListener("change", async () => {
    const file = $("dueFile").files[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { $("dueNote").textContent = "That file is too big for a calendar."; return; }
    if (await sendDue("/api/calendar", { text: await file.text(), name: file.name.replace(/\.ics$/i, "") }, "Reading the calendar file…")) $("dueNote").textContent = "Added. Add more, or close this.";
    $("dueFile").value = "";
  });
  $("dueSources").addEventListener("click", async (e) => {
    const id = e.target.closest("[data-due-remove]")?.dataset.dueRemove;
    if (id && confirm("Remove these due dates from DAJ? You can add them again later.")) await sendDue("/api/calendar/remove", { id }, "Removing…");
    if (e.target.closest("[data-due-refresh]")) await sendDue("/api/calendar/refresh", {}, "Checking your calendar links…");
  });
  async function load(code) {
    view.error = "";
    loadDue(code);
    try {
      const info = await api(`/api/course?code=${encodeURIComponent(code)}`);
      if (state.course !== code) return;
      view.info = info;
    } catch (e) {
      if (state.course !== code) return;
      view.info = null;
      view.error = e.message;
    }
    renderPanel();
  }

  // ---------- switching ----------
  function heading() {
    const c = classOf(state.course);
    $("emptyTitle").textContent = c?.general ? "General inquiries" : c?.whole ? `${c.semester}: all classes` : c ? `${c.code}${c.name ? ` ${c.name}` : ""}` : "What are you working on?";
    $("emptyText").textContent = c?.general ? "Ask about anything in your files: every class, every semester, your projects and your reference folders. DAJ reads the parts that fit each question."
      : c?.whole ? `Ask about any of your ${c.semester} classes. DAJ reads the parts of their files that fit each question.`
      : c ? `Chats you start here are kept with ${c.code}. Ask about the class and DAJ reads the parts of its files that fit, or ask for a file, such as "open my example for lab 2".` : "Ask a question, plan a project, or attach a file. Answers come from a model running on your own computer, unless you pick an online one.";
    $("chatsLabel").textContent = c?.general ? "General inquiries chats" : c?.whole ? `${c.semester} chats` : c ? `${c.code} chats` : "Chats";
    $("allChats").classList.toggle("hidden", !c);
  }
  /** Go to a course ("" for everything). The open chat is left to the caller. */
  window.setCourse = (code) => {
    const next = classOf(code) ? code : "";
    if (next !== state.course) { state.course = next; view.info = null; view.filter = ""; view.due = null; view.dueAll = false; closePreview(); }
    renderList();
    heading();
    renderChatList();
    renderPanel();
    renderNote();
    window.dajToday?.sync();
    if (next) load(next);
  };
  /** Classes and projects for pickers on other screens: [code, label]. */
  window.courseChoices = () => view.classes.map((c) => [c.code, `${c.code}${c.name ? ` · ${c.name}` : ""}`]);
  /** The organizer calls this whenever the class list changes. */
  window.showCourses = (config) => {
    view.classes = config.classes;
    view.semester = config.semester || "";
    if (state.course && !classOf(state.course)) return window.setCourse("");
    renderList();
    heading();
  };

  $("courseList").addEventListener("click", (e) => {
    const code = e.target.closest("[data-course]")?.dataset.course;
    if (!code) return;
    state.current = null;
    renderMessages();
    showScreen(null);
    window.setCourse(code);
    $("input").focus();
  });
  $("allChats").addEventListener("click", () => { if (state.current?.course) state.current = null; renderMessages(); window.setCourse(""); });
  panel.addEventListener("click", (e) => {
    if (e.target.closest("[data-refresh]")) return load(state.course);
    if (e.target.closest("[data-class-folder]")) {
      api("/api/course/folder", { method: "POST", body: JSON.stringify({ code: state.course, show: true }) }).then((r) => {
        $("classFolderNote").textContent = !r.exists ? "This class has no folder yet. Sort some files for it first." : `It's here: ${r.folder}${r.driveCopy ? `. Its Google Drive copy is ${r.driveCopy}` : ""}`;
      }).catch((err) => { $("classFolderNote").textContent = err.message; });
      return;
    }
    const drop = e.target.closest("[data-also-remove]")?.dataset.alsoRemove;
    if (drop) return setExamples({ also: view.info.also.filter((f) => f !== drop) });
    if (e.target.closest("[data-due-add]")) return openDue();
    if (e.target.closest("[data-class-share]")) return window.openClassShare?.(view.info);
    if (e.target.closest("[data-class-open]")) return window.dajClassLink?.("", state.course);
    if (e.target.closest("[data-share-make]")) return window.openShare?.(view.info);
    if (e.target.closest("[data-share-open]")) return window.openPack?.(state.course);
    if (e.target.closest("[data-space-open]")) return window.openSpace?.(view.info);
    const gone = e.target.closest("[data-pack-remove]");
    if (gone) { if (confirm("Remove this shared pack from DAJ?")) api("/api/shared/remove", { method: "POST", body: JSON.stringify({ id: gone.dataset.packRemove }) }).then(() => load(state.course)); return; }
    if (e.target.closest("[data-due-more]")) { view.dueAll = true; return renderDue(); }
    const f = e.target.closest("[data-open]");
    if (f) previewFile(f.dataset.open, f.dataset.picture !== undefined, f.dataset.place);
  });
  panel.addEventListener("input", (e) => { if (e.target.id === "courseFilter") { view.filter = e.target.value; renderLists(); } });
  async function setExamples(change) {
    const code = state.course;
    try {
      const info = await api("/api/course/examples", { method: "POST", body: JSON.stringify({ code, ...change }) });
      if (state.course === code) { view.info = info; renderPanel(); }
    } catch (err) { alert(err.message); renderPanel(); }
  }
  panel.addEventListener("change", (e) => {
    if (e.target.id === "courseKeep") api("/api/course/pin", { method: "POST", body: JSON.stringify({ code: state.course, pinned: e.target.checked }) }).then((r) => window.showCourses(r.config)).catch((err) => { alert(err.message); renderPanel(); });
    if (e.target.id === "courseFolder") setExamples({ folder: e.target.value });
    if (e.target.id === "courseAlso" && e.target.value) setExamples({ also: [...view.info.also, e.target.value] });
  });
  // Coming back to chat after organizing or recording: the course may have new files.
  document.addEventListener("daj-screen", (e) => { if (!e.detail && state.course) load(state.course); });
  api("/api/organizer").then((v) => window.showCourses(v.config), () => renderList());

  // ---------- renaming and moving chats ----------
  let editing = null;
  $("chatList").addEventListener("click", async (e) => {
    const id = e.target.closest("[data-rename]")?.dataset.rename;
    if (!id) return;
    if (state.busy) return alert("Wait until the answer is finished, then try again.");
    const chat = state.chats.find((c) => c.id === id);
    editing = id;
    $("chatName").value = chat.title;
    $("chatCourse").innerHTML = `<option value="">None</option><option value="${GENERAL}" ${chat.course === GENERAL ? "selected" : ""}>General inquiries</option>${semesters().map((s) => `<option value="${esc(`@${s}`)}" ${`@${s}` === chat.course ? "selected" : ""}>All ${esc(s)} classes</option>`).join("")}${view.classes.map((c) => `<option ${c.code === chat.course ? "selected" : ""}>${esc(c.code)}</option>`).join("")}`;
    $("chatDialog").showModal();
    $("chatName").select();
  });
  $("chatCancel").addEventListener("click", () => $("chatDialog").close());
  $("chatForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = $("chatName").value.trim().slice(0, 100);
    if (!title) return;
    try {
      const chat = state.current?.id === editing ? state.current : await api(`/api/conversations/${editing}`);
      Object.assign(chat, { title, course: $("chatCourse").value, named: true });
      await api(`/api/conversations/${editing}`, { method: "PUT", body: JSON.stringify(chat) });
      $("chatDialog").close();
      await loadChats();
      if (chat === state.current) window.setCourse(chat.course);
    } catch (err) { alert(err.message); }
  });
})();
