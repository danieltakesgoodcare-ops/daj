// Paper plan: see how finished papers for a class are laid out, then start your own outline with your own words. See papers.js.
(() => {
  /** Where a source can be opened: its own link, its DOI, or a search for its title. */
  function linkOf(t) {
    const doi = /\b10\.\d{4,9}\/[^\s"<>]+/.exec(t), url = /https?:\/\/[^\s"<>]+/.exec(t), end = (s) => s.replace(/[.,;)\]]+$/, "");
    return doi ? `https://doi.org/${end(doi[0])}` : url ? end(url[0]) : "";
  }
  const searchFor = (t) => `https://scholar.google.com/scholar?q=${encodeURIComponent((/["“]([^"”]{12,})["”]/.exec(t)?.[1] || t).slice(0, 200))}`;
  /** The outline: headings and questions to answer. Nothing from anybody's paper goes in it, only section names. */
  function outline(about, sections) {
    return [`# ${about || "My paper"}`, ...sections.flatMap((s) => [`## ${s.name}`, `*${s.ask}*`, ""])].join("\n\n");
  }
  if (typeof module === "object") { module.exports = { linkOf, searchFor, outline }; return; }

  const s = { course: "", about: "", found: null, note: "", busy: false };
  const box = () => $("paperBody");
  const count = (n, one) => (n ? `${n} ${one}${n === 1 ? "" : "s"}` : "");
  function draw() {
    const f = s.found;
    box().innerHTML = `<form id="paperForm" class="studio-options"><input id="paperAbout" type="text" maxlength="200" placeholder="What are you writing? Such as: lab report on RC filters" aria-label="What are you writing?" value="${esc(s.about)}" /><button class="btn btn-primary sm" ${s.busy ? "disabled" : ""}>${s.busy ? "Looking…" : "Find examples"}</button></form>
      ${s.note ? `<p class="hint" role="status">${esc(s.note)}</p>` : ""}
      ${!f ? "" : `<h3>Papers in this class</h3>${f.papers.length ? `<ul class="file-list">${f.papers.map((p, i) => `<li><button type="button" data-paper="${i}"><span>📄 ${esc(p.name)}</span><span class="sz">${esc(p.whose)}</span></button><p class="hint">${esc(p.sections.join(" → "))}<br>${esc([`about ${Math.max(1, Math.round(p.words / 100)) * 100} words`, count(p.figures, "figure"), count(p.tables, "table"), count(p.sources.length, "source"), p.style && `cites with ${p.style}`].filter(Boolean).join(" · "))}</p></li>`).join("")}</ul>`
        : `<p class="hint">No finished papers here yet, so this is the usual layout. To see real ones, get your courses' files from other students (Settings, DAJ community), or add a reference folder in Organize files.</p>`}
      <h3>Your outline</h3><p class="hint">Tick what your teacher asks for. The rubric always comes first.</p>
      <div class="paper-plan">${f.plan.map((x, i) => `<label class="check"><input type="checkbox" data-part="${i}" ${x.on ? "checked" : ""} /><span><b>${esc(x.name)}</b>${f.papers.length && x.papers ? ` <span class="hint">in ${x.papers} of ${f.papers.length}</span>` : ""}<br><span class="hint">${esc(x.ask)}</span></span></label>`).join("")}</div>
      <p><button type="button" class="btn btn-primary" id="paperMake">Make my outline in Word</button> <span id="paperMade" class="hint" role="status"></span></p>
      ${sources(f)}`}`;
  }
  function sources(f) {
    const all = [...new Map(f.papers.flatMap((p) => p.sources).map((x) => [x.text.toLowerCase().slice(0, 60), x])).values()].slice(0, 20);
    return all.length ? `<details><summary>Sources these papers used (${all.length})</summary><p class="hint">Open and read a source yourself before you cite it. A link can be old, and a student can have made a mistake.</p><ul class="paper-sources">${all.map((x) => `<li>${esc(x.text)} <a href="${esc(x.link || searchFor(x.text))}" target="_blank" rel="noopener noreferrer">${x.link ? "Open" : "Search for it"}</a></li>`).join("")}</ul></details>` : "";
  }
  async function find() {
    s.about = $("paperAbout")?.value.trim() ?? s.about; s.busy = true; s.note = "Reading the papers in this class. The first time can take a minute."; draw();
    const mine = s.course;
    try { const r = await api("/api/papers", { method: "POST", body: JSON.stringify({ course: s.course, about: s.about }) }); if (mine !== s.course) return; s.found = r; s.note = ""; } catch (e) { s.note = `⚠ ${e.message}`; }
    s.busy = false; draw();
  }
  function open(course) {
    Object.assign(s, { course, about: "", found: null, note: "", busy: false }); $("paperTitle").textContent = `Paper plan for ${courseLabel(course)}`;
    draw(); $("paperDialog").showModal(); $("paperAbout").focus();
  }
  document.addEventListener("submit", (e) => { if (e.target.id === "paperForm") { e.preventDefault(); find(); } });
  document.addEventListener("click", async (e) => {
    const p = e.target.closest?.("[data-paper]"), f = p && s.found?.papers[p.dataset.paper];
    if (f) { $("paperDialog").close(); return previewFile(f.path, false, f.place); }
    if (e.target.id === "paperClose") return $("paperDialog").close();
    if (e.target.id !== "paperMake") return;
    const parts = [...document.querySelectorAll("[data-part]:checked")].map((c) => s.found.plan[c.dataset.part]), say = $("paperMade");
    if (!parts.length) { say.textContent = "Tick at least one part."; return; }
    e.target.disabled = true; say.textContent = "Making it…";
    try { const r = await api("/api/make", { method: "POST", body: JSON.stringify({ text: outline(s.about, parts), format: ".docx", course: s.course, title: s.about || "My paper" }) }); say.textContent = `Saved: ${r.name || r.path || "in your class folder"}`; } catch (err) { say.textContent = `⚠ ${err.message}`; }
    e.target.disabled = false;
  });
  window.dajPaper = { open };
})();
