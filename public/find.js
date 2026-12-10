// "Find files" in chat: search your own files for passages that fit what you're working on, then attach the ones you pick.
"use strict";

(() => {
  const dialog = $("findDialog");
  const view = { results: null, busy: "", error: "", note: "", abort: null, chosen: new Set(), classes: [], config: null, course: "", organized: true, workspace: true, reference: false };

  function render() {
    const c = view.config;
    $("findPlaces").innerHTML = `<label><input type="checkbox" data-place="organized" ${view.organized ? "checked" : ""} /> Organized files</label>
      ${c?.classes.length ? `<select id="findCourse" aria-label="Class or project"><option value="">All classes and projects</option>${c.classes.map((x) => `<option ${x.code === view.course ? "selected" : ""}>${esc(x.code)}</option>`).join("")}</select>` : ""}
      ${state.settings.workspaceFolder ? `<label><input type="checkbox" data-place="workspace" ${view.workspace ? "checked" : ""} /> Workspace folder</label>` : ""}
      ${c?.reference ? `<label><input type="checkbox" data-place="reference" ${view.reference ? "checked" : ""} /> ${view.course ? "Examples" : "Reference folder"} (read only)</label>` : ""}`;
    $("findGo").textContent = view.busy ? "Stop" : "Search";
    $("findStatus").textContent = view.busy || view.error || view.note;
    $("findStatus").classList.toggle("warn", !!view.error);
    $("findResults").innerHTML = (view.results || []).map((r, i) => `<li><label><input type="checkbox" data-pick="${i}" ${view.chosen.has(i) ? "checked" : ""} />
      <span><b>${esc(r.path.split(/[\\/]/).pop())}</b> <span class="hint">${esc(r.place)} · ${esc(r.path)}</span><span class="find-text">${esc(r.best)}${r.best.length >= 400 ? "…" : ""}</span><span class="hint">Matches: ${esc(r.matched.join(", "))}</span></span></label></li>`).join("");
    $("findAttach").disabled = !view.chosen.size;
    $("findAttach").textContent = view.chosen.size ? `Attach ${view.chosen.size} file${view.chosen.size === 1 ? "" : "s"}` : "Attach";
  }

  async function search() {
    if (view.abort) return view.abort.abort();
    const query = $("findQuery").value.trim();
    if (!query) { view.error = "Type what you're working on."; return render(); }
    Object.assign(view, { results: null, error: "", note: "", busy: "Searching…", abort: new AbortController() });
    view.chosen.clear();
    render();
    try {
      const { organized, workspace, reference, course } = view;
      const r = await fetch("/api/find", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query, organized, workspace, reference: reference && !!view.config?.reference, course }), signal: view.abort.signal });
      if (!r.ok) throw new Error((await r.json()).error);
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      while (!view.results) {
        const { done, value } = await reader.read();
        if (done) throw new Error("The search stopped early. Try again.");
        const lines = (buffer + value).split("\n");
        buffer = lines.pop();
        for (const text of lines) {
          const m = JSON.parse(text);
          if (m.error) throw new Error(m.error);
          if (m.result) {
            view.results = m.result.results;
            view.note = `${m.result.results.length ? "Best matches first." : "Nothing matched. Try other words."} Read ${m.result.searched.toLocaleString()} files${m.result.skipped ? `; ${m.result.skipped.toLocaleString()} had no readable text, such as photos` : ""}.${m.result.truncated ? " There were too many files to search them all." : ""}`;
          } else { view.busy = `Reading ${m.done} of ${m.total} files. The first search takes longest…`; render(); }
        }
      }
    } catch (e) {
      if (e.name === "AbortError") view.note = "Stopped."; else view.error = e.message;
    }
    Object.assign(view, { busy: "", abort: null });
    render();
  }

  $("findBtn").addEventListener("click", async () => {
    view.config = (await api("/api/organizer").catch(() => ({}))).config || null;
    // In a course, start with that course and its examples.
    if (state.course !== view.from) Object.assign(view, { from: state.course, course: state.course, reference: !!state.course, workspace: !state.course, results: null, note: "", error: "" });
    view.chosen.clear();
    if ($("input").value.trim()) $("findQuery").value = $("input").value.trim();
    render();
    dialog.showModal();
    $("findQuery").focus();
  });
  $("findForm").addEventListener("submit", (e) => { e.preventDefault(); search(); });
  $("findClose").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => view.abort?.abort());
  dialog.addEventListener("change", (e) => {
    if (e.target.dataset.place) view[e.target.dataset.place] = e.target.checked;
    if (e.target.id === "findCourse") { view.course = e.target.value; render(); }
    if (e.target.dataset.pick) {
      const i = Number(e.target.dataset.pick);
      if (e.target.checked) view.chosen.add(i); else view.chosen.delete(i);
      $("findAttach").disabled = !view.chosen.size;
      $("findAttach").textContent = view.chosen.size ? `Attach ${view.chosen.size} file${view.chosen.size === 1 ? "" : "s"}` : "Attach";
    }
  });
  $("findAttach").addEventListener("click", () => {
    for (const i of view.chosen) {
      const r = view.results[i];
      state.attachments.push({ name: r.path.split(/[\\/]/).pop(), text: r.excerpt, truncated: false, totalChars: r.totalChars, excerpt: !r.whole });
    }
    dialog.close();
    renderAttachments();
    $("input").focus();
  });
})();
