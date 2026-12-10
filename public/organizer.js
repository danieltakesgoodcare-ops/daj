// DAJ organizer screen. Uses $, api, esc and state from app.js.
"use strict";

(() => {
  const root = $("organizer");
  const STEPS = [["folders", "1. Folders"], ["classes", "2. Classes and projects"], ["names", "3. Names"], ["phone", "4. iPhone photos"], ["review", "5. Review and copy"]];
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const org = { config: null, kinds: {}, isSample: false, step: "folders", message: null, busy: "", scan: null, plan: null, results: null, summary: null, stopAi: false, vision: { models: [], model: "" }, looks: new Map(), phone: { from: "", to: "", found: null, all: false }, fresh: { watching: false, problem: "", files: [] }, onlyNew: false };

  const call = (name, body = {}) => api(`/api/organizer/${name}`, { method: "POST", body: JSON.stringify(body) });
  const plural = (n, word, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`;
  const take = (view) => { org.config = view.config; org.kinds = view.kinds; org.isSample = view.isSample; window.showCourses(view.config); };
  const save = async (patch) => take(await api("/api/organizer", { method: "PUT", body: JSON.stringify(patch) }));
  const forgetPhone = () => { org.phone = { from: "", to: "", found: null, all: false }; };
  const clearScan = () => { org.scan = org.plan = org.results = org.summary = null; };

  // ---------- pictures ----------
  const LONG_SIDE = 1280;
  const lookKey = (f) => `${f.path}|${f.size}|${f.date}`;
  const forgetLooks = () => org.looks.clear();
  const usesAi = (f) => !f.duplicateOf && !f.looked && (f.canLook ? !!org.vision.model && (!f.course || f.byTime) : !f.course && state.status.ok && !!state.settings.model);

  /** Replace a row's suggestion with what the AI saw, keeping the old one in case another model is chosen. */
  function applyLook(f, look) {
    const { course, kind, confidence, reason, lecture, topic, lectureEstimated, byTime, on } = f;
    f.before = { course, kind, confidence, reason, lecture, topic, lectureEstimated, byTime, on, looked: false, thumb: "" };
    const { lecture: seenLecture, lectureEstimated: estimated, topic: seenTopic, ...rest } = look;
    Object.assign(f, rest, { looked: true, byTime: false, on: false });
    if (seenLecture && (!f.lecture || f.lectureEstimated)) Object.assign(f, { lecture: seenLecture, lectureEstimated: !!estimated });
    if (seenTopic && !f.topic) f.topic = seenTopic;
    if (!f.course && f.lectureEstimated) Object.assign(f, { lecture: "", lectureEstimated: false });
  }

  async function firstPage(bytes) {
    const pdf = await openPdf(bytes);
    let timer;
    try {
      return await Promise.race([pdf.draw(1, LONG_SIDE), new Promise((_, no) => { timer = setTimeout(() => no(new Error("timeout")), 30000); })]);
    } finally {
      clearTimeout(timer);
      pdf.close();
    }
  }

  /** A small copy of a photo, or of a scanned PDF's first page. The original is only read. */
  async function pictureOf(f) {
    const r = await fetch("/api/organizer/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: f.path }) });
    if (!r.ok) throw new Error((await r.json()).error);
    try {
      const isPdf = r.headers.get("content-type") === "application/pdf";
      const source = isPdf ? await firstPage(new Uint8Array(await r.arrayBuffer())) : await createImageBitmap(await r.blob());
      const result = { image: shrink(source, source.width, source.height, LONG_SIDE, 0.85), thumb: shrink(source, source.width, source.height, 160, 0.7) };
      source.close?.();
      return result;
    } catch {
      throw new Error("DAJ couldn't open this picture. It may be damaged.");
    }
  }

  /** Run one action at a time and show any error on the page. */
  async function run(label, action) {
    if (org.busy) return;
    org.busy = label;
    org.message = null;
    render();
    try {
      await action();
    } catch (e) {
      org.message = { error: true, text: e.message };
    }
    org.busy = "";
    render();
  }

  // ---------- screens ----------
  function foldersHtml() {
    const c = org.config;
    return `<div class="org-form">
      ${c.inbox ? "" : `<div class="org-msg org-banner"><span>Want to see how it works first? Try it on made-up class files.</span><button class="btn btn-outline" data-act="sample">Use sample files</button></div>`}
      <label class="field">Folder to organize
        <input type="text" id="orgInbox" value="${esc(c.inbox)}" placeholder="C:\\Users\\you\\Downloads" /></label>
      <p class="hint">Subfolders are included. Originals stay exactly where they are. Downloads is a good choice, because that's where email attachments and Phone Link files usually land.</p>
      <label class="org-check"><input type="checkbox" id="orgWatch" ${c.watch ? "checked" : ""} /> Tell me when new files arrive in this folder</label>
      <label class="field">Where organized copies go
        <input type="text" id="orgDestination" value="${esc(c.destination)}" /></label>
      <label class="field">Reference folder (optional)
        <input type="text" id="orgReference" value="${esc(c.reference)}" placeholder="Notes or a course database to leave alone" /></label>
      <p class="hint">DAJ never organizes, copies, or changes anything in your reference folder. Each class's page shows the examples in it, and Find files searches it only when it's ticked.</p>
      <label class="field">Semester (only needed for classes)
        <input type="text" id="orgSemester" value="${esc(c.semester)}" placeholder="Spring Semester - 2027" /></label>
      <div class="org-two">
        <label class="field">First day <input type="date" id="orgStart" value="${esc(c.semesterStart)}" /></label>
        <label class="field">Last day <input type="date" id="orgEnd" value="${esc(c.semesterEnd)}" /></label>
      </div>
      <p class="hint">The dates let DAJ match photos to class times and estimate lecture numbers.</p>
      <div class="org-actions"><button class="btn btn-primary" data-act="saveFolders">Save and continue</button></div></div>`;
  }

  function classesHtml() {
    return `<div class="org-form">
      <div class="org-msg org-banner"><span>Add your class schedule or syllabi (PDF, Word, or text).</span>
        <input id="orgSyllabus" type="file" multiple class="sr-only" tabindex="-1" aria-hidden="true" accept=".pdf,.docx,.txt,.md,.csv" /><button class="btn btn-outline" data-act="pickSyllabus">Choose files</button></div>
      <label class="field">Or paste the text
        <textarea id="orgSchedule" placeholder="STG-242 Statics  MWF 10:00-11:15 AM"></textarea></label>
      <label class="field">Is this an older schedule? Type its semester first
        <input type="text" id="orgOld" placeholder="Leave blank for this semester" value="${esc(org.oldSemester || "")}" /></label>
      <div class="org-actions" style="margin-top:8px"><button class="btn btn-outline" data-act="findClasses">Find classes</button>
        <span class="hint" style="margin:0">You can also add classes by hand.</span></div>
      <div id="orgClasses">${org.config.classes.map(classHtml).join("")}</div>
      <div class="org-actions"><button class="btn btn-outline" data-act="addClass">Add a class</button>
        <button class="btn btn-outline" data-act="addProject">Add a project</button>
        <button class="btn btn-primary" data-act="saveClasses">Save and continue</button></div></div>`;
  }
  function classHtml(c) {
    if (c.project) {
      return `<div class="org-class" data-project><div class="org-row"><span class="hint" style="margin:0">Project</span><input type="text" data-f="code" aria-label="Project name" placeholder="Garden shed" value="${esc(c.code)}" />
        <input type="text" class="grow" data-f="name" aria-label="What the project is about" placeholder="What it's about (optional, helps the AI)" value="${esc(c.name)}" />
        <button class="btn btn-ghost sm" data-act="removeClass">Remove</button></div></div>`;
    }
    return `<div class="org-class">
      <div class="org-row"><input type="text" class="code" data-f="code" aria-label="Class code" placeholder="STG-242" value="${esc(c.code)}" />
        <input type="text" class="grow" data-f="name" aria-label="Class name" placeholder="Class name" value="${esc(c.name)}" />
        <button class="btn btn-ghost sm" data-act="removeClass">Remove</button></div>
      <div class="org-row"><div class="chips">${DAYS.map((d) => `<button type="button" class="chip ${c.days.includes(d) ? "on" : ""}" data-day="${d}" aria-pressed="${c.days.includes(d)}">${d}</button>`).join("")}</div>
        <input type="time" data-f="start" aria-label="Start time" value="${esc(c.start)}" /> to <input type="time" data-f="end" aria-label="End time" value="${esc(c.end)}" /></div>
      <div class="org-row"><label class="org-semester">Semester <input type="text" data-f="semester" placeholder="${esc(org.config.semester || "This semester")}" value="${esc(c.semester || "")}" /></label><span class="hint" style="margin:0">Only for older classes. Photos aren't matched to their times.</span></div></div>`;
  }
  const readClasses = () => [...root.querySelectorAll(".org-class")].map((el) => ({
    ...Object.fromEntries([...el.querySelectorAll("[data-f]")].map((i) => [i.dataset.f, i.value.trim()])),
    days: [...el.querySelectorAll(".chip.on")].map((b) => b.dataset.day),
    ...(el.dataset.project !== undefined ? { project: true } : {}),
  }));

  function namesHtml() {
    return `<div class="org-form">
      <p class="lead">Pieces you can use: <code>{course}</code> <code>{lecture}</code> <code>{topic}</code> <code>{yyyy}</code> <code>{mm}</code> <code>{dd}</code> <code>{original}</code>. Anything in [brackets] is left out when its number is blank.</p>
      ${Object.entries(org.kinds).map(([k, label]) => `<label class="field">${esc(label)}
        <input type="text" data-template="${k}" value="${esc(org.config.templates[k])}" />
        <span class="org-example" data-example="${k}"></span></label>`).join("")}
      <div class="org-actions"><button class="btn btn-primary" data-act="saveNames">Save and continue</button></div></div>`;
  }
  const readTemplates = () => Object.fromEntries([...root.querySelectorAll("[data-template]")].map((i) => [i.dataset.template, i.value]));
  async function showExamples() {
    const names = await call("names", { templates: readTemplates() }).catch(() => ({}));
    for (const el of root.querySelectorAll("[data-example]")) {
      const r = names[el.dataset.example];
      if (!r) continue;
      el.textContent = r.error || `Example: ${r.name}`;
      el.classList.toggle("error", !!r.error);
    }
  }

  // ---------- iPhone ----------
  const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  /** Start with the last two weeks, or the whole semester when today is outside it. */
  function phoneDates() {
    const { semesterStart: first, semesterEnd: last } = org.config;
    const today = isoDay(new Date());
    const ago = isoDay(new Date(Date.now() - 13 * 86400000));
    if (first && last && (today < first || today > last)) return { from: first, to: last };
    return { from: first && first > ago && first <= today ? first : ago, to: today };
  }
  const shownPhotos = () => org.phone.found.photos.map((f, i) => [f, i]).filter(([f]) => org.phone.all || f.course);
  const copyLabel = () => { const n = org.phone.found.photos.filter((f) => f.on).length; return `Copy ${plural(n, "photo")}`; };

  function phoneHtml() {
    const p = org.phone;
    if (!p.from) Object.assign(p, phoneDates());
    const others = p.found ? p.found.photos.filter((f) => !f.course).length : 0;
    const during = p.found ? p.found.photos.length - others : 0;
    return `<div class="org-form">
      <p class="lead">Bring in class photos with your charging cable. DAJ only copies: nothing on your iPhone is changed or deleted.</p>
      <ol class="org-list"><li>Plug your iPhone into this computer and unlock it.</li><li>If it asks, tap <b>Trust</b> or <b>Allow</b>.</li><li>Choose the dates, then look for photos. Keep the iPhone unlocked until it's done.</li></ol>
      <div class="org-two"><label class="field">From <input type="date" id="phoneFrom" value="${esc(p.from)}" /></label><label class="field">To <input type="date" id="phoneTo" value="${esc(p.to)}" /></label></div>
      <div class="org-actions"><button class="btn ${p.found ? "btn-outline" : "btn-primary"}" data-act="phoneLook">${p.found ? "Look again" : "Look for photos"}</button><button class="btn btn-ghost" data-act="phoneSkip">Skip this step</button></div></div>
      ${!p.found ? "" : `<h2 class="org-found">Found ${plural(p.found.total, "photo")}, ${during} taken during class</h2>
        <p class="hint">${p.found.total > p.found.photos.length ? "Only the newest 2,000 are shown. Pick fewer days to see the rest. " : ""}Ticked photos are copied to ${esc(p.found.folder)}. After that, DAJ's AI can check what's in them.</p>
        <div class="org-actions"><button class="btn btn-primary" data-act="phoneCopy" ${p.found.photos.some((f) => f.on) ? "" : "disabled"}>${copyLabel()}</button>
          ${others ? `<button class="btn btn-outline" data-act="phoneAll">${p.all ? "Show class photos only" : `Show ${plural(others, "other photo")}`}</button>` : ""}</div>
        ${shownPhotos().length ? `<div class="org-table-wrap"><table class="org-table"><thead><tr><th></th><th>Photo</th><th>Taken</th><th>Class</th></tr></thead><tbody>${shownPhotos().map(([f, i]) => `<tr>
          <td><input type="checkbox" data-photo="${i}" aria-label="Copy ${esc(f.name)}" ${f.on ? "checked" : ""} /></td><td class="name">${esc(f.name)} <span class="why">${fmtSize(f.size)}</span>${f.had ? `<div class="why dup">Already copied before</div>` : ""}</td>
          <td>${esc(new Date(f.taken).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</td><td>${f.course ? esc(f.course) : `<span class="why">Not during class</span>`}</td></tr>`).join("")}</tbody></table></div>` : ""}`}`;
  }

  /** Follow DAJ's updates from the iPhone until the result arrives. Stop ends it. */
  async function phoneCall(name, body, onUpdate) {
    const stop = new AbortController();
    org.stopper = () => stop.abort();
    render();
    try {
      const r = await fetch(`/api/phone/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: stop.signal });
      if (!r.ok) throw new Error((await r.json()).error);
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) throw new Error("The connection to the iPhone stopped. Try again.");
        const lines = (buffer + value).split("\n");
        buffer = lines.pop();
        for (const text of lines) {
          const m = JSON.parse(text);
          if (m.error) throw new Error(m.error);
          if (m.result) return m.result;
          onUpdate(m);
        }
      }
    } catch (e) {
      if (e.name === "AbortError") return null;
      throw e;
    } finally {
      org.stopper = null;
    }
  }

  // ---------- new files ----------
  /** Show new files without redrawing the page, so nothing being typed is lost. */
  function showNew() {
    const n = org.fresh.files.length;
    for (const id of ["openOrganizer", "openOrganizerSmall"]) $(id).innerHTML = `Organize files${n ? ` <span class="new-badge">${n > 99 ? "99+" : n} new</span>` : ""}`;
    const box = $("orgNew");
    if (!box) return;
    const inList = org.onlyNew && !org.results && org.scan && org.fresh.files.every((f) => org.scan.files.some((x) => x.path === f));
    const hide = !n || (org.step === "review" && (inList || org.plan || (org.results && org.busy)));
    const names = org.fresh.files.slice(0, 3).map((f) => f.split(/[\\/]/).pop()).join(", ");
    const html = hide ? "" : `<div class="org-msg org-banner"><span><b>${plural(n, "new file")}:</b> ${esc(names)}${n > 3 ? `, and ${n - 3} more` : ""}</span>
      <span class="org-new-buttons"><button class="btn btn-primary sm" data-act="scanNew" ${org.busy ? "disabled" : ""}>Sort new files</button><button class="btn btn-ghost sm" data-act="dismissNew" ${org.busy ? "disabled" : ""}>Dismiss</button></span></div>`;
    if (box.dataset.shown !== html) { box.innerHTML = html; box.dataset.shown = html; }
  }
  async function checkNew() {
    try { org.fresh = await api("/api/organizer/new"); } catch { return; }
    showNew();
  }

  async function scanNow(onlyNew = false) {
    clearScan();
    org.onlyNew = onlyNew;
    const [scan, vision] = await Promise.all([call("scan", { onlyNew }), api("/api/vision")]);
    org.vision = vision;
    for (const f of scan.files) {
      f.on = f.confidence === "sure" && !f.duplicateOf;
      const look = org.looks.get(lookKey(f)); // don't make the AI look at the same picture twice
      if (look && usesAi(f)) applyLook(f, look);
    }
    org.scan = scan;
  }

  function reviewHtml() {
    if (org.results) return resultsHtml();
    if (org.plan) return planHtml();
    if (!org.scan) {
      return `<p class="lead">DAJ will look through <b>${esc(org.config.inbox || "(no folder chosen)")}</b> and suggest a class and type for each file. Nothing is copied yet.</p>
        ${org.fresh.problem ? `<p class="hint">DAJ can't watch for new files right now. ${esc(org.fresh.problem)}</p>` : org.fresh.watching ? `<p class="hint">While DAJ is open, it also watches this folder and tells you when new files arrive.</p>` : ""}
        <div class="org-actions"><button class="btn btn-primary" data-act="scan">Scan files</button></div>`;
    }
    const { files, skipped, truncated } = org.scan;
    const ticked = files.filter((f) => f.on).length;
    const forAi = files.filter(usesAi);
    const pictures = forAi.filter((f) => f.canLook).length;
    const blind = !org.vision.model && files.some((f) => f.canLook && !f.duplicateOf && (!f.course || f.byTime));
    const notes = [
      truncated && "Only the first 2,000 files are shown. Organize these, or pick a smaller folder.",
      skipped.cloudOnly && `${plural(skipped.cloudOnly, "cloud-only file")} skipped because they aren't downloaded to this computer.`,
      skipped.unreadable && `${plural(skipped.unreadable, "item")} couldn't be read.`,
      skipped.tooDeep && `${plural(skipped.tooDeep, "deeply nested folder")} not searched.`,
      skipped.unsupported && `${plural(skipped.unsupported, "app, shortcut, or temporary file")} ignored.`,
    ].filter(Boolean);
    return `<p class="lead">${files.length ? `Found ${plural(files.length, org.onlyNew ? "new file" : "file")}. DAJ ticked the ones with a class code or project name in the filename or folder. Check the rest, then tick what you want copied.` : org.onlyNew ? "No new files right now." : "No files found in that folder."}</p>
      ${notes.length ? `<p class="hint">${notes.map(esc).join(" ")}</p>` : ""}
      <div class="org-actions">
        <button class="btn btn-primary" data-act="plan" ${ticked ? "" : "disabled"}>Review ${plural(ticked, "copy", "copies")}</button>
        <button class="btn btn-outline" data-act="tickMatched">Tick all with a class</button>
        <button class="btn btn-outline" data-act="untick">Untick all</button>
        ${forAi.length ? `<button class="btn btn-outline" data-act="askAi" title="Everything stays on this computer">Ask AI to check ${plural(forAi.length, "file")}</button>` : ""}
        ${org.onlyNew && org.fresh.files.length ? `<button class="btn btn-ghost" data-act="dismissNew">Dismiss new files</button>` : ""}
        <button class="btn btn-ghost" data-act="scan">${org.onlyNew ? "Show every file" : "Scan again"}</button>
      </div>
      ${org.vision.models.length && files.some((f) => f.canLook) ? `<div class="org-row org-vision"><label>AI for photos and scans <select id="orgVision">${org.vision.models.map((m) => `<option ${m === org.vision.model ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label>
        <span class="hint" style="margin:0">${pictures ? `${plural(pictures, "photo or scan", "photos and scans")} to look at. ` : ""}Runs on this computer. Larger models are slower but may be more accurate.</span></div>` : ""}
      ${blind ? `<p class="hint">To sort photos and scans by what's in them, DAJ needs its AI running with a model that can see pictures, such as qwen3.5 or gemma4.</p>` : ""}
      ${files.length ? `<div class="org-table-wrap"><table class="org-table"><thead><tr><th></th><th>File</th><th>Class or project</th><th>Type</th><th>Lecture</th><th>Topic</th><th>Date</th></tr></thead>
        <tbody>${files.map(rowHtml).join("")}</tbody></table></div>` : ""}`;
  }
  function rowHtml(f, i) {
    const options = (pairs, value) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(l)}</option>`).join("");
    const why = f.duplicateOf ? `${f.alreadyOrganized ? "Already organized as" : "Duplicate of"} ${f.duplicateOf}` : f.reason;
    const label = esc(f.path);
    return `<tr data-i="${i}">
      <td><input type="checkbox" data-e="on" aria-label="Copy ${label}" ${f.on ? "checked" : ""} ${f.course ? "" : "disabled title=\"Choose a class first\""} /></td>
      <td class="name">${f.thumb ? `<img class="thumb" src="${f.thumb}" alt="" />` : ""}${label} <span class="why">${fmtSize(f.size)}</span><div class="why ${f.duplicateOf ? "dup" : ""}">${esc(why)}</div></td>
      <td><select data-e="course" aria-label="Class for ${label}">${options([["", "Choose…"], ...org.config.classes.map((c) => [c.code, c.code])], f.course)}</select></td>
      <td><select data-e="kind" aria-label="Type for ${label}">${options(Object.entries(org.kinds), f.kind)}</select></td>
      <td><input type="text" inputmode="numeric" class="num" data-e="lecture" aria-label="Lecture for ${label}" value="${esc(f.lecture)}" />${f.lectureEstimated ? `<div class="why" title="Counted from the first day of the semester. Holidays aren't subtracted.">estimate</div>` : ""}</td>
      <td><input type="text" inputmode="numeric" class="num" data-e="topic" aria-label="Topic for ${label}" value="${esc(f.topic)}" /></td>
      <td><input type="date" data-e="date" aria-label="Date for ${label}" value="${esc(f.date)}" />${f.dateSource === "modified" ? `<div class="why">last changed</div>` : ""}</td></tr>`;
  }

  function planHtml() {
    const p = org.plan;
    return `<h2>Copy ${plural(p.entries.length, "file")} (${fmtSize(p.bytes)})?</h2>
      <p class="lead">Copies go to <b>${esc(p.destination)}</b>. Your originals stay put and nothing is overwritten.</p>
      <div class="org-table-wrap"><table class="org-table"><thead><tr><th>Original</th><th>New copy</th></tr></thead>
        <tbody>${p.entries.map((e) => `<tr><td class="name">${esc(e.from)}</td><td class="name">${esc(e.to)}</td></tr>`).join("")}</tbody></table></div>
      <div class="org-actions"><button class="btn btn-primary" data-act="apply">Copy ${plural(p.entries.length, "file")}</button><button class="btn btn-outline" data-act="backToScan">Back to edit</button></div>`;
  }

  function resultsHtml() {
    const s = org.summary;
    const heading = s ? `${plural(s.copied, "file")} copied and checked${s.failed ? `, ${s.failed} failed` : ""}${s.notStarted ? `, ${s.notStarted} not started` : ""}` : org.busy ? `Copying… ${org.results.length} done` : "Copying was interrupted";
    return `<h2 aria-live="polite">${heading}</h2>
      ${s || org.busy ? "" : `<p class="lead">Some files may not have been copied. Scan again to see what's left.</p>`}
      <div class="org-table-wrap"><table class="org-table"><thead><tr><th>Original</th><th>Result</th></tr></thead>
        <tbody>${org.results.map((r) => `<tr><td class="name">${esc(r.from)}</td><td class="name">${r.ok ? `<span class="good">Copied</span> to ${esc(r.to)}${r.warning ? `<div class="why dup">${esc(r.warning)}</div>` : ""}` : `<span class="bad">Not copied: ${esc(r.error)}</span>`}</td></tr>`).join("")}</tbody></table></div>
      ${org.busy ? "" : `<div class="org-actions"><button class="btn btn-primary" data-act="scan">Scan again</button></div>`}`;
  }

  function render() {
    if (!org.config) return;
    const screen = { folders: foldersHtml, classes: classesHtml, names: namesHtml, phone: phoneHtml, review: reviewHtml }[org.step];
    root.innerHTML = `<div class="org-head"><div><h1>Organize files</h1><p class="lead">DAJ makes named copies in class and project folders. It never moves, renames, or deletes your originals.</p></div>
        <div class="org-new-buttons">${org.config.inbox ? `<input id="orgAdd" type="file" multiple class="sr-only" tabindex="-1" aria-hidden="true" /><button class="btn btn-outline" data-act="addFiles" title="You can also drop files anywhere on this screen">Add files</button>` : ""}<button class="btn btn-outline" data-act="close">Back to chat</button></div></div>
      ${org.isSample ? `<div class="org-msg org-banner"><span>You're using sample files.</span><button class="btn btn-outline sm" data-act="reset">Set up my own files</button></div>` : ""}
      <nav class="org-steps" aria-label="Organizer steps">${STEPS.map(([id, label]) => `<button class="btn btn-outline" data-step="${id}" ${id === org.step ? 'aria-current="step"' : ""}>${label}</button>`).join("")}</nav>
      ${org.message ? `<div class="org-msg ${org.message.error ? "error" : ""}" role="${org.message.error ? "alert" : "status"}">${esc(org.message.text)}</div>` : ""}
      ${org.busy ? `<div class="org-msg org-banner" role="status"><span>${esc(org.busy)}</span>${org.aiRunning || org.stopper ? `<button class="btn btn-outline sm" data-act="stopAi">Stop</button>` : ""}</div>` : ""}
      <div id="orgNew"></div>
      <div>${screen()}</div>`;
    showNew();
    if (org.busy) for (const el of root.querySelectorAll("button, input, select, textarea")) if (el.dataset.act !== "stopAi") el.disabled = true;
    if (org.step === "names" && !org.busy) showExamples();
    if (org.step === "folders" && !org.busy) for (const id of ["orgInbox", "orgDestination", "orgReference"]) addBrowse($(id));
  }

  // ---------- actions ----------
  const go = (step) => { org.step = step; org.message = null; root.scrollTop = 0; };
  const older = (classes) => (org.oldSemester ? classes.map((c) => ({ ...c, semester: org.oldSemester })) : classes);
  const actions = {
    close: () => showScreen(null),
    addFiles: () => $("orgAdd").click(),
    sample: () => run("Making sample files…", async () => { take(await call("sample")); clearScan(); forgetPhone(); forgetLooks(); go("review"); }),
    reset: () => run("Clearing the sample setup…", async () => { take(await call("reset")); clearScan(); forgetPhone(); forgetLooks(); go("folders"); }),
    saveFolders: () => {
      const patch = { watch: $("orgWatch").checked, inbox: $("orgInbox").value, destination: $("orgDestination").value, reference: $("orgReference").value, semester: $("orgSemester").value, semesterStart: $("orgStart").value, semesterEnd: $("orgEnd").value };
      const before = org.config;
      // A new semester: keep last semester's classes, with their files where they are.
      if (before.semester && patch.semester.trim() && patch.semester.trim() !== before.semester && before.classes.some((c) => !c.project && !c.semester)
        && confirm(`Starting a new semester? Choose OK to keep your ${before.semester} classes as older classes. Choose Cancel if you're only fixing the name.`)) {
        patch.classes = before.classes.map((c) => (c.project || c.semester ? c : { ...c, semester: before.semester }));
      }
      org.config = { ...before, ...patch }; // keep what was typed if saving fails
      run("Checking folders…", async () => {
        await save(patch);
        clearScan();
        forgetPhone();
        forgetLooks();
        await call("check");
        go("classes");
      });
    },
    pickSyllabus: () => $("orgSyllabus").click(),
    readSyllabi: (input) => {
      const files = [...input.files];
      org.oldSemester = $("orgOld").value.trim();
      const classes = readClasses().filter((c) => c.code || c.name);
      org.config.classes = classes;
      if (files.length) run("Reading files…", async () => {
        const notes = [];
        for (const f of files) {
          try {
            const { text } = await readPickedFile(f);
            const found = older((await call("schedule", { text, document: true })).classes);
            const added = found.filter((c) => !classes.some((x) => x.code.toUpperCase() === c.code));
            // A syllabus can fill in what's missing for a class already listed, but never replaces what's there.
            for (const c of found) {
              const old = classes.find((x) => x.code.toUpperCase() === c.code);
              if (!old) continue;
              old.name ||= c.name;
              if (!old.days.length) old.days = c.days;
              if (!old.start && !old.end) Object.assign(old, { start: c.start, end: c.end });
            }
            classes.push(...added);
            notes.push(`${f.name}: ${added.length ? `added ${added.map((c) => c.code).join(", ")}` : found.length ? `${found.map((c) => c.code).join(", ")} already listed` : "no class code found"}.`);
          } catch (e) {
            notes.push(`${f.name}: ${e.message}`);
          }
        }
        org.message = { text: `${notes.join(" ")} Check names, days, and times before saving.` };
      });
    },
    findClasses: () => {
      const text = $("orgSchedule").value;
      org.oldSemester = $("orgOld").value.trim();
      const typed = readClasses().filter((c) => c.code || c.name);
      org.config.classes = typed;
      run("Looking for classes…", async () => {
        const classes = older((await call("schedule", { text })).classes);
        const known = new Set(typed.map((c) => c.code.toUpperCase()));
        const added = classes.filter((c) => !known.has(c.code));
        org.config.classes = [...typed, ...added];
        org.message = { text: added.length ? `Added ${plural(added.length, "class", "classes")}. Check the days and times before saving.` : "No new classes found. Add them by hand below." };
      });
    },
    addClass: () => {
      $("orgClasses").insertAdjacentHTML("beforeend", classHtml({ code: "", name: "", days: [], start: "", end: "" }));
      $("orgClasses").lastElementChild.querySelector("input").focus();
    },
    addProject: () => {
      $("orgClasses").insertAdjacentHTML("beforeend", classHtml({ project: true, code: "", name: "" }));
      $("orgClasses").lastElementChild.querySelector("input").focus();
    },
    removeClass: (el) => el.closest(".org-class").remove(),
    saveClasses: () => {
      const classes = readClasses().filter((c) => c.code || c.name);
      org.config.classes = classes;
      run("Saving classes…", async () => {
        if (!classes.length) throw new Error("Add at least one class or project.");
        if (classes.some((c) => !c.code)) throw new Error("Every class needs a code, such as STG-242, and every project needs a name.");
        if (!org.config.semester && classes.some((c) => !c.project && !c.semester)) throw new Error("Name the semester in step 1 first, for example Spring Semester - 2027.");
        await save({ classes });
        clearScan();
        forgetPhone();
        forgetLooks();
        go("names");
      });
    },
    saveNames: () => {
      const templates = readTemplates();
      org.config.templates = templates;
      run("Saving names…", async () => { await save({ templates }); org.plan = null; go("phone"); });
    },
    phoneSkip: () => { go("review"); render(); },
    phoneAll: () => { org.phone.all = !org.phone.all; render(); },
    phoneLook: () => run("Looking at the iPhone. Keep it unlocked…", async () => {
      org.phone.found = null;
      const found = await phoneCall("look", { from: org.phone.from, to: org.phone.to }, (m) => { org.busy = `Looking at the iPhone. Checked ${plural(m.seen, "item")}…`; render(); });
      if (!found) { org.message = { text: "Stopped. Nothing was copied." }; return; }
      for (const f of found.photos) f.on = !!f.course && !f.had;
      Object.assign(org.phone, { found, all: false });
    }),
    phoneCopy: () => run("Copying from the iPhone. Keep it unlocked…", async () => {
      const chosen = org.phone.found.photos.filter((f) => f.on);
      const failed = [];
      let done = 0;
      const result = await phoneCall("copy", { ids: chosen.map((f) => f.id) }, ({ photo }) => {
        done++;
        if (!photo.ok) failed.push(`${photo.name}: ${photo.error}.`);
        org.busy = `Copied ${done} of ${plural(chosen.length, "photo")}. Keep the iPhone unlocked…`;
        render();
      });
      forgetPhone();
      if (result && !result.copied && !result.already) throw new Error(`No photos were copied. ${failed[0] || ""}`);
      org.busy = "Scanning files…";
      go("review");
      render();
      await scanNow();
      org.message = { error: failed.length > 0, text: `${result ? `${plural(result.copied, "photo")} copied from your iPhone${result.already ? `, ${result.already} already here` : ""}` : `Stopped after ${plural(done, "photo")}`}.${failed.length ? ` ${failed.length} didn't copy. ${failed[0]}` : ""} They're in the list below.` };
    }),
    scan: () => run("Scanning files…", () => scanNow()),
    scanNew: () => run("Looking at new files…", async () => { go("review"); await scanNow(true); }),
    dismissNew: () => run("Updating the list…", async () => {
      org.fresh = await call("seen", { files: org.fresh.files });
      if (org.onlyNew) { clearScan(); org.onlyNew = false; }
    }),
    tickMatched: () => { for (const f of org.scan.files) f.on = !!f.course && !f.duplicateOf; render(); },
    untick: () => { for (const f of org.scan.files) f.on = false; render(); },
    askAi: () => {
      const list = org.scan.files.filter(usesAi).sort((a, b) => Number(!!a.canLook) - Number(!!b.canLook)); // one model at a time
      org.stopAi = false;
      org.aiRunning = true;
      run("Asking the AI…", async () => {
        let matched = 0;
        let asked = 0;
        let unopened = 0;
        try {
          for (const f of list) {
            if (org.stopAi) break;
            org.busy = `${f.canLook ? org.vision.model : state.settings.model} is checking file ${asked + 1} of ${list.length}: ${f.path}`;
            render();
            asked++;
            if (f.canLook) {
              let picture;
              try {
                picture = await pictureOf(f);
              } catch (e) {
                // One bad picture shouldn't stop the rest.
                unopened++;
                Object.assign(f, { looked: true, reason: `${f.reason}. ${e.message}` });
                continue;
              }
              const look = { ...(await call("look", { path: f.path, image: picture.image, date: f.date, timeCourse: f.byTime ? f.course : "" })), thumb: picture.thumb };
              org.looks.set(lookKey(f), look);
              applyLook(f, look);
            } else {
              Object.assign(f, await call("suggest", { path: f.path }), { looked: true });
            }
            if (f.course) matched++;
          }
        } finally {
          org.aiRunning = false;
        }
        org.message = { text: `The AI suggested a class for ${matched} of ${plural(asked, "file")}.${unopened ? ` ${plural(unopened, "picture")} couldn't be opened.` : ""} Its suggestions aren't ticked, so check each one first.` };
      });
    },
    stopAi: () => { org.stopAi = true; org.stopper?.(); },
    plan: () => run("Preparing the list…", async () => {
      const items = org.scan.files.filter((f) => f.on).map(({ path, course, kind, lecture, topic, date }) => ({ path, course, kind, lecture, topic, date }));
      org.plan = await call("plan", { items });
      root.scrollTop = 0;
    }),
    backToScan: () => { org.plan = null; render(); },
    apply: () => run("Copying files. Keep this page open…", async () => {
      const planId = org.plan.id;
      org.plan = null;
      const r = await fetch("/api/organizer/apply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planId }) });
      if (!r.ok) throw new Error((await r.json()).error);
      org.results = [];
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let last = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          const item = JSON.parse(line);
          if (item.summary) org.summary = item.summary;
          else if (item.error && !item.from) throw new Error(item.error);
          else org.results.push(item);
        }
        if (Date.now() - last > 200) { render(); last = Date.now(); }
      }
      await checkNew();
    }),
  };

  root.addEventListener("click", (e) => {
    const step = e.target.closest("[data-step]")?.dataset.step;
    if (step) { go(step); return render(); }
    const day = e.target.closest("[data-day]");
    if (day) return day.setAttribute("aria-pressed", String(day.classList.toggle("on")));
    const el = e.target.closest("[data-act]");
    if (el) actions[el.dataset.act](el);
  });
  root.addEventListener("change", (e) => {
    if (e.target.id === "orgSyllabus") return actions.readSyllabi(e.target);
    if (e.target.id === "orgAdd") return window.addToInbox([...e.target.files]);
    if (e.target.id === "phoneFrom" || e.target.id === "phoneTo") { org.phone[e.target.id === "phoneFrom" ? "from" : "to"] = e.target.value; return; }
    if (e.target.dataset.photo) {
      org.phone.found.photos[Number(e.target.dataset.photo)].on = e.target.checked;
      const b = root.querySelector('[data-act="phoneCopy"]');
      b.textContent = copyLabel();
      b.disabled = !org.phone.found.photos.some((f) => f.on);
      return;
    }
    if (e.target.id === "orgVision") {
      const model = e.target.value;
      return run("Switching models…", async () => {
        await saveSettings({ visionModel: model });
        org.vision.model = model;
        // Let the new model look again, except where the user already decided.
        forgetLooks();
        for (const f of org.scan.files) if (f.before && f.confidence !== "user" && !f.on) { Object.assign(f, f.before); delete f.before; }
      });
    }
    const key = e.target.dataset.e;
    const row = e.target.closest("tr[data-i]");
    if (!key || !row) return;
    const f = org.scan.files[Number(row.dataset.i)];
    f[key] = key === "on" ? e.target.checked : e.target.value.trim();
    if (key === "lecture") f.lectureEstimated = false;
    if (key === "date") f.dateSource = "user";
    if (key === "course") { f.byTime = false; f.on = !!f.course && !f.duplicateOf; f.confidence = f.course ? "user" : "none"; f.reason = f.course ? "You chose this class" : "No class chosen"; }
    // Update just this row and the button, so keyboard focus and scroll position survive.
    const focused = document.activeElement?.closest("tr") === row ? document.activeElement.dataset.e : "";
    row.outerHTML = rowHtml(f, Number(row.dataset.i));
    if (focused) root.querySelector(`tr[data-i="${row.dataset.i}"] [data-e="${focused}"]`)?.focus();
    const ticked = org.scan.files.filter((x) => x.on).length;
    const button = root.querySelector('[data-act="plan"]');
    button.disabled = !ticked;
    button.textContent = `Review ${plural(ticked, "copy", "copies")}`;
  });
  let typing;
  root.addEventListener("input", (e) => {
    if (!e.target.dataset.template) return;
    clearTimeout(typing);
    typing = setTimeout(showExamples, 250);
  });

  /** Files dropped on DAJ, or picked with Add files, are copied into the folder to organize and sorted right away. */
  window.addToInbox = (files) => run("Adding files…", async () => {
    if (!org.config?.inbox) throw new Error("Choose a folder to organize first, so DAJ knows where to keep added files.");
    const failed = [];
    let added = 0;
    for (const f of files) {
      org.busy = `Adding ${f.name}…`;
      render();
      try {
        await api("/api/organizer/add", { method: "POST", body: f, headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(f.name) } });
        added++;
      } catch (e) { failed.push(`${f.name}: ${e instanceof TypeError ? "DAJ can't add folders, only files." : e.message}`); }
    }
    await checkNew();
    if (added && org.config.classes.length) { go("review"); await scanNow(org.fresh.watching); }
    org.message = { error: !!failed.length, text: `${plural(added, "file")} added to ${org.config.inbox}.${failed.length ? ` Not added: ${failed.join(" ")}` : ""}` };
  });

  document.addEventListener("daj-screen", async (e) => {
    if (e.detail !== "organizer" || org.config) return;
    try {
      take(await api("/api/organizer"));
      if (org.config.inbox && org.config.classes.length) org.step = "review";
      await checkNew();
      render();
    } catch (err) {
      root.innerHTML = `<div class="org-msg error" role="alert">${esc(err.message)}</div>`;
    }
  });
  checkNew();
  setInterval(checkNew, 5000);
})();
