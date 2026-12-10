// Course pages: pick a class or project and chat shows its chats, your files, and its examples together. Uses helpers from app.js.
"use strict";

(() => {
  const panel = $("courseFiles");
  const view = { classes: [], info: null, error: "", filter: "", semester: "" };
  const classOf = (code) => view.classes.find((c) => c.code === code);

  // ---------- sidebar ----------
  function renderList() {
    const item = (c) => `<li class="${c.code === state.course ? "active" : ""}"><button class="open" data-course="${esc(c.code)}" aria-pressed="${c.code === state.course}" title="${esc(c.name || c.code)}">${esc(c.code)}${c.name ? ` <span class="hint">${esc(c.name)}</span>` : ""}</button></li>`;
    const older = view.classes.filter((c) => c.semester);
    const open = $("courseList").querySelector("details")?.open || older.some((c) => c.code === state.course);
    $("courseList").innerHTML = view.classes.length
      ? `<ul>${view.classes.filter((c) => !c.semester).map(item).join("")}</ul>${older.length ? `<details ${open ? "open" : ""}><summary>Other semesters</summary>${[...new Set(older.map((c) => c.semester))].map((s) => `<p class="hint">${esc(s)}</p><ul>${older.filter((c) => c.semester === s).map(item).join("")}</ul>`).join("")}</details>` : ""}`
      : `<p class="hint">Add classes in Organize files and they show up here.</p>`;
  }

  // ---------- files ----------
  function groups(files, place) {
    const words = view.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = files.filter((f) => words.every((w) => f.path.toLowerCase().includes(w)));
    if (!shown.length) return `<p class="hint">${files.length ? "No names match." : ""}</p>`;
    return [...new Set(shown.map((f) => f.group))].map((g) => `<h4>${esc(g)}</h4><ul class="file-list">${shown.filter((f) => f.group === g).map((f) => `<li><button data-open="${esc(f.path)}" data-place="${place}" ${f.picture ? "data-picture" : ""} title="${esc(f.path)}"><span>${f.picture && extOf(f.name) !== ".pdf" ? "🖼️" : "📄"} ${esc(f.name)}</span><span class="sz">${fmtSize(f.size)}</span></button></li>`).join("")}</ul>`).join("");
  }
  function renderLists() {
    const v = view.info;
    $("courseMine").innerHTML = v.mine.length ? groups(v.mine, "organized") : `<p class="hint">Nothing here yet. Sort some files for ${esc(v.code)} in Organize files.</p>`;
    $("courseExamples").innerHTML = v.examples.length ? groups(v.examples, "reference")
      : `<p class="hint">${!v.hasReference ? "To see examples, choose a reference folder in Organize files, step 1." : v.examplesFolder ? "That folder is empty or was moved." : `Nothing in your reference folder has ${esc(v.code)} in its name. Pick its folder above.`}</p>`;
  }
  function renderPanel() {
    $("filesPanel").classList.toggle("in-course", !!state.course);
    panel.classList.toggle("hidden", !state.course);
    if (!state.course) return;
    const v = view.info;
    if (!v) { panel.innerHTML = `<p class="hint" role="status">${esc(view.error || "Looking for files…")}</p>`; return; }
    panel.innerHTML = `<div class="course-head"><b>${esc(v.code)} files</b><button class="btn btn-ghost sm" data-refresh>Refresh</button></div>
      <input id="courseFilter" type="search" placeholder="Filter by name" aria-label="Filter files by name" value="${esc(view.filter)}" />
      <h3>My files <span class="hint">${v.mineTotal}</span></h3><div id="courseMine"></div>
      <h3>Examples <span class="hint">${v.examplesTotal}</span></h3>
      ${v.hasReference ? `<select id="courseFolder" aria-label="Where this course's examples are"><option value="">Match by course name</option>${[...new Set([...v.folders, v.examplesFolder])].filter(Boolean).map((f) => `<option value="${esc(f)}" ${f === v.examplesFolder ? "selected" : ""}>${esc(f)}</option>`).join("")}</select>` : ""}
      <div id="courseExamples"></div>
      ${v.truncated || v.mineTotal > v.mine.length || v.examplesTotal > v.examples.length ? `<p class="hint">There are too many files to list them all. You can still ask for one by name in chat.</p>` : ""}`;
    renderLists();
  }
  async function load(code) {
    view.error = "";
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
    $("emptyTitle").textContent = c ? `${c.code}${c.name ? ` ${c.name}` : ""}` : "What are you working on?";
    $("emptyText").textContent = c ? `Chats you start here are kept with ${c.code}. Ask a question, or ask for a file, such as "open my example for lab 2".` : "Ask a question, plan a project, or attach a file. Answers come from a model running on your own computer, unless you pick an online one.";
    $("chatsLabel").textContent = c ? `${c.code} chats` : "Chats";
    $("allChats").classList.toggle("hidden", !c);
  }
  /** Go to a course ("" for everything). The open chat is left to the caller. */
  window.setCourse = (code) => {
    const next = classOf(code) ? code : "";
    if (next !== state.course) { state.course = next; view.info = null; view.filter = ""; closePreview(); }
    renderList();
    heading();
    renderChatList();
    renderPanel();
    if (next) load(next);
  };
  /** The organizer calls this whenever the class list changes. */
  window.showCourses = (config) => {
    view.classes = config.classes;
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
    const f = e.target.closest("[data-open]");
    if (f) previewFile(f.dataset.open, f.dataset.picture !== undefined, f.dataset.place);
  });
  panel.addEventListener("input", (e) => { if (e.target.id === "courseFilter") { view.filter = e.target.value; renderLists(); } });
  panel.addEventListener("change", async (e) => {
    if (e.target.id !== "courseFolder") return;
    const code = state.course;
    try {
      const info = await api("/api/course/examples", { method: "POST", body: JSON.stringify({ code, folder: e.target.value }) });
      if (state.course === code) { view.info = info; renderPanel(); }
    } catch (err) { alert(err.message); renderPanel(); }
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
    $("chatCourse").innerHTML = `<option value="">None</option>${view.classes.map((c) => `<option ${c.code === chat.course ? "selected" : ""}>${esc(c.code)}</option>`).join("")}`;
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
