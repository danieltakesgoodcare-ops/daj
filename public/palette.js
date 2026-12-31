// Find anything (Ctrl+K): jump to a class, a chat, something from the Studio, a file, or a thing DAJ can do. Uses helpers from app.js.
"use strict";

(() => {
  if (new URLSearchParams(location.search).has("examples")) return;
  const dialog = $("findAll");
  const input = $("findAllInput");
  const list = $("findAllList");
  let rows = [];
  let picked = 0;
  let turn = 0;
  let found = { chats: [], studio: [], files: [] };
  const mac = /mac/i.test(navigator.platform);
  const click = (id) => () => $(id).click();
  const ACTIONS = [
    ["🏠", "Today", "home what to study plan", click("openToday")], ["💬", "New chat", "ask question", click("newChat")], ["🃏", "Study flashcards due", "cards review spaced", click("openDue")],
    ["📅", "Semester", "weeks plan heavy busy exams projects schedule calendar start print", () => showScreen("semester")],
    ["📥", "Organize files", "sort downloads folders classes", () => showScreen("organizer")], ["🎤", "Lectures", "record transcript class audio", () => showScreen("lectures")], ["✎", "Review a draft", "essay paper feedback rubric", () => showScreen("review")],
    ["🎓", "Work a problem out with me", "tutor hints steps homework solve", () => { showScreen(null); $("input").focus(); $("sendNote").textContent = "Type, paste or attach the problem, then press Work it out with me."; }],
    ["🎯", "Make a practice exam", "test quiz midterm final", () => { if (state.course) return window.dajStudio.start(state.course, "exam", "", "1"); $("sendNote").textContent = "Open a class first, then press Practice exam in its Studio."; }],
    ["⚙", "Settings and privacy", "models keys updates online voice", click("openSettings")],
  ];
  const fits = (text, words) => { const t = text.toLowerCase(); return words.every((w) => t.includes(w)); };

  function draw() {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    const classes = (window.courseChoices?.() || []).filter(([code, label]) => fits(`${code} ${label}`, words)).slice(0, words.length ? 6 : 5);
    const groups = [
      ["Classes", classes.map(([code, label]) => ({ icon: "📘", title: label, go: () => { state.current = null; renderMessages(); showScreen(null); window.setCourse(code); } }))],
      ["Do", ACTIONS.filter(([, t, more]) => fits(`${t} ${more}`, words)).map(([icon, title, , go]) => ({ icon, title, go }))],
      ["Chats", (words.length ? found.chats : state.chats.slice(0, 5)).map((c) => ({ icon: "💬", title: c.title, more: c.snippet || (c.course ? courseLabel(c.course) : ""), go: () => { showScreen(null); openChat(c.id); } }))],
      ["Studio", found.studio.map((i) => ({ icon: "✨", title: i.title, more: `${i.label}, ${courseLabel(i.course)}`, go: () => { state.current = null; renderMessages(); showScreen(null); window.setCourse(i.course); window.dajStudio.open(i.id, i.course); } }))],
      ["Files", found.files.map((f) => ({ icon: "📄", title: f.name, more: f.path, go: () => { showScreen(null); openFound(f); } }))],
    ].filter(([, items]) => items.length);
    rows = groups.flatMap(([, items]) => items);
    picked = Math.min(picked, Math.max(0, rows.length - 1));
    let n = 0;
    list.innerHTML = groups.map(([name, items]) => `<li class="find-group" role="presentation">${name}</li>${items.map((r) => { const i = n++; return `<li role="option" id="find-${i}" data-n="${i}" aria-selected="${i === picked}"><span aria-hidden="true">${r.icon}</span><span><b>${esc(r.title)}</b>${r.more ? `<span class="hint">${esc(r.more)}</span>` : ""}</span></li>`; }).join("")}`).join("")
      || `<li class="find-group" role="presentation">Nothing found${words.length ? `. Press Enter to ask DAJ about it.` : ""}</li>`;
    input.setAttribute("aria-activedescendant", rows.length ? `find-${picked}` : "");
  }
  function move(by) {
    if (!rows.length) return;
    picked = (picked + by + rows.length) % rows.length;
    for (const li of list.querySelectorAll("[data-n]")) li.setAttribute("aria-selected", String(Number(li.dataset.n) === picked));
    input.setAttribute("aria-activedescendant", `find-${picked}`);
    $(`find-${picked}`)?.scrollIntoView({ block: "nearest" });
  }
  function go() {
    const row = rows[picked];
    const text = input.value.trim();
    dialog.close();
    if (row) return row.go();
    if (text) { showScreen(null); $("input").value = text; $("input").dispatchEvent(new Event("input", { bubbles: true })); $("input").focus(); }
  }
  let wait = 0;
  async function search() {
    const q = input.value.trim();
    const mine = ++turn;
    picked = 0;
    if (!q) { found = { chats: [], studio: [], files: [] }; return draw(); }
    draw();
    clearTimeout(wait);
    wait = setTimeout(async () => {
      const add = (part) => { if (mine === turn && dialog.open) { Object.assign(found, part); draw(); } };
      api(`/api/everything?q=${encodeURIComponent(q)}`).then(add, () => {});
      if (q.length > 2) api("/api/course/locate", { method: "POST", body: JSON.stringify({ query: q, course: "", names: true }) }).then((r) => add({ files: r.files.slice(0, 6) }), () => add({ files: [] })); else add({ files: [] });
    }, 160);
  }
  function open() {
    if (dialog.open) return dialog.close();
    if (document.querySelector("dialog[open]")) return;
    input.value = "";
    found = { chats: [], studio: [], files: [] };
    picked = 0;
    draw();
    dialog.showModal();
    input.focus();
  }
  input.addEventListener("input", search);
  input.addEventListener("keydown", (e) => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (by) { e.preventDefault(); move(by); } if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(); } });
  list.addEventListener("click", (e) => { const li = e.target.closest("[data-n]"); if (li) { picked = Number(li.dataset.n); go(); } });
  dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
  document.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); open(); } });
  $("openFindAll").addEventListener("click", open);
  $("openFindAll").querySelector("kbd").textContent = mac ? "⌘K" : "Ctrl K";
})();
