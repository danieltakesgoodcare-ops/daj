// DAJ organizer screen. Uses $, api, esc and state from app.js.
"use strict";

(() => {
  const root = $("organizer");
  const STEPS = [["folders", "1. Folders"], ["classes", "2. Classes and projects"], ["names", "3. Names"], ["review", "4. Review and copy"]];
  const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const org = { config: null, kinds: {}, step: "folders", message: null, busy: "", scan: null, plan: null, results: null, summary: null, stopAi: false, vision: { models: [], model: "" }, looks: new Map(), terms: null, fresh: { watching: false, problem: "", files: [] }, onlyNew: false };

  const call = (name, body = {}) => api(`/api/organizer/${name}`, { method: "POST", body: JSON.stringify(body) });
  const plural = (n, word, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`;
  const take = (view) => { org.config = view.config; org.kinds = view.kinds; window.showCourses(view.config); };
  const save = async (patch) => take(await api("/api/organizer", { method: "PUT", body: JSON.stringify(patch) }));
  const clearScan = () => { org.scan = org.plan = org.results = org.summary = null; };

  // ---------- pictures ----------
  const LONG_SIDE = 1280;
  const lookKey = (f) => `${f.path}|${f.size}|${f.date}`;
  const forgetLooks = () => org.looks.clear();
  const textModel = () => (state.status.models.includes(org.textModel) ? org.textModel : state.settings.model);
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
  const sourceHtml = (folder) => `<div class="org-source"><input type="text" data-source aria-label="Another folder to organize" value="${esc(folder)}" placeholder="C:\\Users\\you\\My Drive\\Notes" /><button type="button" class="btn btn-ghost" data-act="removeSource">Remove</button></div>`;
  const referenceHtml = (folder) => `<div class="org-source"><input type="text" data-reference aria-label="Another reference folder" value="${esc(folder)}" placeholder="C:\\Users\\you\\Documents\\Junior Year" /><button type="button" class="btn btn-ghost" data-act="removeSource">Remove</button></div>`;
  const allSources = () => [org.config.inbox, ...org.config.sources].filter(Boolean);
  function foldersHtml() {
    const c = org.config;
    return `<div class="org-form">
      <label class="field">Folder to organize
        <input type="text" id="orgInbox" value="${esc(c.inbox)}" placeholder="C:\\Users\\you\\Downloads" /></label>
      <div id="orgSources">${c.sources.map(sourceHtml).join("")}</div>
      <div class="org-add-source"><button type="button" class="btn btn-outline" data-act="addSource">Add another folder</button></div>
      <p class="hint">You can add cloud folders that sync to this computer, such as Google Drive or OneDrive. Files you drop on DAJ go in the first folder.</p>
      <p class="hint">Subfolders are included. Originals stay exactly where they are. Downloads is a good choice, because that's where email attachments and Phone Link files usually land.</p>
      <label class="org-check"><input type="checkbox" id="orgWatch" ${c.watch ? "checked" : ""} /> Tell me when new files arrive in these folders</label>
      <label class="org-check"><input type="checkbox" id="orgAuto" ${c.autoSort ? "checked" : ""} /> Sort new files by themselves when DAJ is sure of the class</label>
      <p class="hint">Sure means the class code or a nickname is in the file or folder name, or it's a photo taken during that class, such as photos Phone Link sends to your computer. Other new files wait for you to check them.</p>
      <label class="field">Where organized copies go
        <input type="text" id="orgDestination" value="${esc(c.destination)}" /></label>
      <label class="field">Also keep a copy in (optional)
        <input type="text" id="orgMirror" value="${esc(c.mirror || "")}" placeholder="A folder in Google Drive, such as My Drive\\DAJ School Folders" /></label>
      <p class="hint">DAJ copies every organized file here too, with the same folders, after each sort and every 30 minutes. Recordings are left out, because their transcripts are copied. Pick a folder in Google Drive and you can add each class's folder to a Perplexity project or a NotebookLM notebook. DAJ never deletes anything there.</p>
      <div id="orgGdrive"></div>
      <label class="field">Reference folder (optional)
        <input type="text" id="orgReference" value="${esc(c.reference)}" placeholder="Notes or a course database to leave alone" /></label>
      <div id="orgReferences">${(c.references || []).map(referenceHtml).join("")}</div>
      <div class="org-add-source"><button type="button" class="btn btn-outline" data-act="addReference">Add another reference folder</button></div>
      <p class="hint">DAJ never organizes, copies, or changes anything in your reference folders. Each class's page and chat use the files whose folder or name has the class's code, name, or nickname (the reference folder's own name counts too), such as your past semesters or a classmate's examples.</p>
      <label class="field">Semester (only needed for classes)
        <input type="text" id="orgSemester" value="${esc(c.semester)}" placeholder="Spring Semester - 2027" /></label>
      <div class="org-two">
        <label class="field">First day <input type="date" id="orgStart" value="${esc(c.semesterStart)}" /></label>
        <label class="field">Last day <input type="date" id="orgEnd" value="${esc(c.semesterEnd)}" /></label>
      </div>
      <p class="hint">The dates let DAJ match photos to class times, estimate lecture numbers, and sort files by week.</p>
      <label class="field">Inside each class folder
        <select id="orgLayout"><option value="types" ${c.layout !== "weeks" ? "selected" : ""}>A folder for each type: Notes, Assignments, Slides…</option><option value="weeks" ${c.layout === "weeks" ? "selected" : ""}>A folder for each week: Week 1, Week 2…</option></select></label>
      <p class="hint">By week, each file goes in the week of the semester it's dated. Files from before or after the semester, and projects, go in type folders.</p>
      <div class="org-actions"><button class="btn btn-primary" data-act="saveFolders">Save and continue</button></div></div>`;
  }

  // ---------- a schedule with several semesters ----------
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const isNow = (t) => !!t.start && t.start <= today() && today() <= t.end;
  const SEASONS = { Winter: "01", Spring: "02", Summer: "06", Fall: "09", Autumn: "09" };
  const termOrder = (t) => t.start || `${t.semester.slice(-4)}-${SEASONS[t.semester.split(" ")[0]]}`;
  /** The semester you're in: the one going on today, or else the next one, or else the latest. */
  const mainTerm = (terms) => {
    const sorted = [...terms].sort((a, b) => termOrder(a).localeCompare(termOrder(b)));
    return sorted.find(isNow) || sorted.find((t) => termOrder(t) > today()) || sorted.at(-1);
  };
  function offerTerms(terms) {
    const main = mainTerm(terms);
    const soon = (t) => t.start > today() && new Date(t.start) - Date.now() < 45 * 86400000;
    org.terms = terms.map((t) => ({ ...t, on: t === main || soon(t) }));
  }
  function termsHtml() {
    const had = org.config.classes.filter((c) => !c.project).length;
    const main = mainTerm(org.terms.filter((t) => t.on));
    return `<div class="org-msg org-terms"><b>${org.terms.length > 1 ? `This schedule has ${org.terms.length} semesters. Which ones do you want?` : "Add this semester?"}</b>
      ${org.terms.map((t, i) => `<label class="org-check"><input type="checkbox" data-term="${i}" ${t.on ? "checked" : ""} /> <span><b>${esc(t.semester)}</b>${t === main ? " (your main semester)" : ""}<br /><span class="hint">${esc(t.classes.map((c) => c.code).join(", "))}</span></span></label>`).join("")}
      ${had ? `<label class="org-check org-replace"><input type="checkbox" id="orgReplace" ${org.replace ? "checked" : ""} /> <span>Remove the ${plural(had, "class", "classes")} already listed first. Projects and files stay.</span></label>` : ""}
      <div class="org-actions"><button class="btn btn-primary" data-act="useTerms" ${main ? "" : "disabled"}>Use ${plural(org.terms.filter((t) => t.on).length, "semester")}</button><button class="btn btn-ghost" data-act="dropTerms">Cancel</button></div></div>`;
  }

  function classesHtml() {
    return `<div class="org-form">
      ${org.terms ? termsHtml() : ""}
      <div class="org-msg org-banner"><span>Add your class schedule or syllabi (PDF, Word, or text).</span>
        <input id="orgSyllabus" type="file" multiple class="sr-only" tabindex="-1" aria-hidden="true" accept=".pdf,.docx,.txt,.md,.csv" /><button class="btn btn-outline" data-act="pickSyllabus">Choose files</button></div>
      <label class="field">Or paste the text
        <textarea id="orgSchedule" placeholder="STG-242 Statics  MWF 10:00-11:15 AM"></textarea></label>
      <label class="field">Is this for another semester? Type its name first
        <input type="text" id="orgOld" placeholder="Leave blank for this semester" value="${esc(org.oldSemester || "")}" /></label>
      <div class="org-actions" style="margin-top:8px"><button class="btn btn-outline" data-act="findClasses">Find classes</button>
        <span class="hint" style="margin:0">You can also add classes by hand.</span></div>
      <div id="orgClasses">${org.config.classes.map(classHtml).join("")}</div>
      <div class="org-actions"><button class="btn btn-outline" data-act="addClass">Add a class</button>
        <button class="btn btn-outline" data-act="addProject">Add a project</button>
        <button class="btn btn-primary" data-act="saveClasses">Save and continue</button></div></div>`;
  }
  const akaHtml = (c) => `<div class="org-row"><label class="org-aka">Also called <input type="text" data-f="aka" placeholder="Nicknames or folder names, with commas between" value="${esc(c.aka || "")}" /></label></div>`;
  function classHtml(c) {
    if (c.project) {
      return `<div class="org-class" data-project><div class="org-row"><span class="hint" style="margin:0">Project</span><input type="text" data-f="code" aria-label="Project name" placeholder="Garden shed" value="${esc(c.code)}" />
        <input type="text" class="grow" data-f="name" aria-label="What the project is about" placeholder="What it's about (optional, helps the AI)" value="${esc(c.name)}" />
        <button class="btn btn-ghost sm" data-act="removeClass">Remove</button></div>${akaHtml(c)}</div>`;
    }
    return `<div class="org-class">
      <div class="org-row"><input type="text" class="code" data-f="code" aria-label="Class code" placeholder="STG-242" value="${esc(c.code)}" />
        <input type="text" class="grow" data-f="name" aria-label="Class name" placeholder="Class name" value="${esc(c.name)}" />
        <button class="btn btn-ghost sm" data-act="removeClass">Remove</button></div>
      <div class="org-row"><div class="chips">${DAYS.map((d) => `<button type="button" class="chip ${c.days.includes(d) ? "on" : ""}" data-day="${d}" aria-pressed="${c.days.includes(d)}">${d}</button>`).join("")}</div>
        <input type="time" data-f="start" aria-label="Start time" value="${esc(c.start)}" /> to <input type="time" data-f="end" aria-label="End time" value="${esc(c.end)}" /></div>
      <div class="org-row"><label class="org-semester">Semester <input type="text" data-f="semester" placeholder="${esc(org.config.semester || "This semester")}" value="${esc(c.semester || "")}" /></label><span class="hint" style="margin:0">Only if it's a different semester. Photos aren't matched to its times.</span></div>${akaHtml(c)}</div>`;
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
    const auto = org.fresh.sorted;
    const recent = auto?.files.length && Date.now() - auto.at < 10 * 60 * 1000 && auto.at > (org.seenSorted || 0);
    const sortedHtml = recent ? `<div class="org-msg org-banner" role="status"><span><b>Sorted ${plural(auto.files.length, "new file")} by itself:</b> ${esc(auto.files.slice(0, 3).map((f) => f.split(/[\\/]/).slice(-3).join("/")).join(", "))}${auto.files.length > 3 ? `, and ${auto.files.length - 3} more` : ""}</span><button class="btn btn-ghost sm" data-act="okSorted">OK</button></div>`
      : auto?.problem && org.config?.autoSort ? `<p class="hint">New files couldn't be sorted by themselves: ${esc(auto.problem)}</p>` : "";
    const html = sortedHtml + (hide ? "" : `<div class="org-msg org-banner"><span><b>${plural(n, "new file")}:</b> ${esc(names)}${n > 3 ? `, and ${n - 3} more` : ""}</span>
      <span class="org-new-buttons"><button class="btn btn-primary sm" data-act="scanNew" ${org.busy ? "disabled" : ""}>Sort new files</button><button class="btn btn-ghost sm" data-act="dismissNew" ${org.busy ? "disabled" : ""}>Dismiss</button></span></div>`);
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
      return `<p class="lead">DAJ will look through <b>${esc(allSources().join(" and ") || "(no folder chosen)")}</b> and suggest a class and type for each file. Nothing is copied yet.</p>
        ${org.fresh.problem ? `<p class="hint">DAJ can't watch every folder right now. ${esc(org.fresh.problem)}</p>` : org.fresh.watching ? `<p class="hint">While DAJ is open, it also watches for new files and tells you when new files arrive.</p>` : ""}
        <div class="org-actions"><button class="btn btn-primary" data-act="scan">Scan files</button></div>
        ${org.config.reference || org.config.references?.length ? `<div class="org-examples"><h3>Your reference folders</h3>
          <p class="hint">Copy each class's files from your reference folders into an <b>Examples</b> folder inside that class, keeping their folders. Each class's chat and page use them, and your originals stay where they are. Recordings and videos are left out to save space, and nothing is overwritten. Matching uses each class's code, name, and nicknames, or the folder you picked on its page.</p>
          <div class="org-actions"><button class="btn btn-outline" data-act="copyExamples">Copy examples into class folders</button></div></div>` : ""}`;
    }
    const { files, skipped, truncated } = org.scan;
    const ticked = files.filter((f) => f.on).length;
    const forAi = files.filter(usesAi);
    const pictures = forAi.filter((f) => f.canLook).length;
    const blind = !org.vision.model && files.some((f) => f.canLook && !f.duplicateOf && (!f.course || f.byTime));
    const notes = [
      org.scan.missing.length && `Not found, so not checked: ${org.scan.missing.join(", ")}. If it's a cloud folder, make sure its app is running.`,
      truncated && "Only the first 2,000 files are shown. Organize these, or pick a smaller folder.",
      skipped.cloudOnly && `${plural(skipped.cloudOnly, "cloud-only file")} skipped because they aren't downloaded to this computer.`,
      skipped.unreadable && `${plural(skipped.unreadable, "item")} couldn't be read.`,
      skipped.tooDeep && `${plural(skipped.tooDeep, "deeply nested folder")} not searched.`,
      skipped.software.length && `${plural(skipped.software.length, "app or code folder")} skipped: ${skipped.software.slice(0, 3).join(", ")}${skipped.software.length > 3 ? ", and more" : ""}. To sort one, choose it as the folder in step 1.`,
      skipped.unsupported && `${plural(skipped.unsupported, "app, shortcut, or temporary file")} ignored.`,
    ].filter(Boolean);
    return `<p class="lead">${files.length ? `Found ${plural(files.length, org.onlyNew ? "new file" : "file")}. DAJ ticked the ones with a class code or project name in the filename or folder. Check the rest, then tick what you want copied.` : org.onlyNew ? "No new files right now." : allSources().length > 1 ? "No files found in those folders." : "No files found in that folder."}</p>
      ${notes.length ? `<p class="hint">${notes.map(esc).join(" ")}</p>` : ""}
      <div class="org-actions">
        <button class="btn btn-primary" data-act="plan" ${ticked ? "" : "disabled"}>Review ${plural(ticked, "copy", "copies")}</button>
        <button class="btn btn-outline" data-act="tickMatched">Tick all with a class</button>
        <button class="btn btn-outline" data-act="untick">Untick all</button>
        ${forAi.length ? `<button class="btn btn-outline" data-act="askAi" title="Everything stays on this computer">Ask AI to check ${plural(forAi.length, "file")}</button>` : ""}
        ${org.onlyNew && org.fresh.files.length ? `<button class="btn btn-ghost" data-act="dismissNew">Dismiss new files</button>` : ""}
        <button class="btn btn-ghost" data-act="scan">${org.onlyNew ? "Show every file" : "Scan again"}</button>
      </div>
      ${state.status.models.length > 1 && files.some((f) => !f.canLook && !f.course) ? `<div class="org-row org-vision"><label>AI for names and text <select id="orgText">${state.status.models.map((m) => `<option ${m === textModel() ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label>
        <span class="hint" style="margin:0">Used by Ask AI for files without a class code. Runs on this computer.</span></div>` : ""}
      ${org.vision.models.length && files.some((f) => f.canLook) ? `<div class="org-row org-vision"><label>AI for photos and scans <select id="orgVision">${org.vision.models.map((m) => `<option ${m === org.vision.model ? "selected" : ""}>${esc(m)}</option>`).join("")}</select></label>
        <span class="hint" style="margin:0">${pictures ? `${plural(pictures, "photo or scan", "photos and scans")} to look at. ` : ""}Runs on this computer. Larger models are slower but may be more accurate.</span></div>` : ""}
      ${blind ? `<p class="hint">To sort photos and scans by what's in them, DAJ needs its AI running with a model that can see pictures, such as qwen3.5 or gemma4.</p>` : ""}
      ${files.length ? `<div class="org-table-wrap"><table class="org-table"><thead><tr><th></th><th>File</th><th>Class or project</th><th>Type</th><th>Lecture</th><th>Topic</th><th>Date</th></tr></thead>
        <tbody>${files.map(rowHtml).join("")}</tbody></table></div>` : ""}`;
  }
  /** A box to type a class or folder that isn't in the list above it. */
  const ownHtml = (what, i, placeholder, label) => `<span class="own-row"><input type="text" maxlength="100" data-own="${what}" data-i="${i}" placeholder="${placeholder}" aria-label="${label}" /><button class="btn btn-outline sm" data-act="useOwn" data-what="${what}" data-i="${i}">Use</button><button class="btn btn-ghost sm" data-act="cancelOwn" data-what="${what}" data-i="${i}">Cancel</button></span>`;
  function rowHtml(f, i) {
    const options = (pairs, value) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(l)}</option>`).join("");
    const why = f.duplicateOf ? `${f.alreadyOrganized ? "Already organized as" : "Duplicate of"} ${f.duplicateOf}` : f.reason;
    const label = esc(f.shown);
    return `<tr data-i="${i}">
      <td><input type="checkbox" data-e="on" aria-label="Copy ${label}" ${f.on ? "checked" : ""} ${f.course ? "" : "disabled title=\"Choose a class first\""} /></td>
      <td class="name">${f.thumb ? `<img class="thumb" src="${f.thumb}" alt="" />` : ""}${label} <span class="why">${fmtSize(f.size)}</span><div class="why ${f.duplicateOf ? "dup" : ""}">${esc(why)}</div></td>
      <td><select data-e="course" aria-label="Class for ${label}">${options([["", "Choose…"], ...org.config.classes.map((c) => [c.code, c.code])], f.course)}</select>${f.typing ? ownHtml("class", i, "Class code or project name", `Your own class or project for ${label}`) : `<button class="own-btn" data-act="ownClass" data-i="${i}" aria-label="Choose your own class for ${label}">Choose your own</button>`}</td>
      <td><select data-e="kind" aria-label="Type for ${label}">${options(Object.entries(org.kinds), f.kind)}</select></td>
      <td><input type="text" inputmode="numeric" class="num" data-e="lecture" aria-label="Lecture for ${label}" value="${esc(f.lecture)}" />${f.lectureEstimated ? `<div class="why" title="Counted from the first day of the semester. Holidays aren't subtracted.">estimate</div>` : ""}</td>
      <td><input type="text" inputmode="numeric" class="num" data-e="topic" aria-label="Topic for ${label}" value="${esc(f.topic)}" /></td>
      <td><input type="date" data-e="date" aria-label="Date for ${label}" value="${esc(f.date)}" />${f.dateSource === "modified" ? `<div class="why">last changed</div>` : ""}</td></tr>`;
  }

  function planHtml() {
    const p = org.plan;
    return `<h2>Copy ${plural(p.entries.length, "file")} (${fmtSize(p.bytes)})?</h2>
      <p class="lead">Copies go to <b>${esc(p.destination)}</b>. Your originals stay put and nothing is overwritten. DAJ uses the folders already in each class folder. To change one, pick another in the list, or choose your own.</p>
      <div class="org-table-wrap"><table class="org-table"><thead><tr><th>Original</th><th>Folder</th><th>New copy</th></tr></thead>
        <tbody>${p.entries.map((e, i) => `<tr><td class="name">${esc(e.shown)}</td><td><select data-folder="${i}" aria-label="Folder for ${esc(e.shown)}">${p.folders[e.course].map((f) => `<option value="${esc(f)}" ${f === e.folder ? "selected" : ""}>${f ? esc(f) : "In the class folder itself"}</option>`).join("")}</select>${org.typingFolder === i ? ownHtml("folder", i, "Folder name", `Your own folder for ${esc(e.shown)}`) : `<button class="own-btn" data-act="ownFolder" data-i="${i}" aria-label="Choose your own folder for ${esc(e.shown)}">Choose your own</button>`}${e.why ? `<div class="why">${esc(e.why)}</div>` : ""}</td><td class="name">${esc(e.to)}</td></tr>`).join("")}</tbody></table></div>
      <div class="org-actions"><button class="btn btn-primary" data-act="apply">Copy ${plural(p.entries.length, "file")}</button><button class="btn btn-outline" data-act="backToScan">Back to edit</button></div>`;
  }

  function resultsHtml() {
    const s = org.summary;
    const heading = s ? `${plural(s.copied, "file")} copied and checked${s.failed ? `, ${s.failed} failed` : ""}${s.notStarted ? `, ${s.notStarted} not started` : ""}` : org.busy ? `Copying… ${org.results.length} done` : "Copying was interrupted";
    return `<h2 aria-live="polite">${heading}</h2>
      ${s || org.busy ? "" : `<p class="lead">Some files may not have been copied. Scan again to see what's left.</p>`}
      <div class="org-table-wrap"><table class="org-table"><thead><tr><th>Original</th><th>Result</th></tr></thead>
        <tbody>${org.results.map((r) => `<tr><td class="name">${esc(r.shown)}</td><td class="name">${r.ok ? `<span class="good">Copied</span> to ${esc(r.to)}${r.warning ? `<div class="why dup">${esc(r.warning)}</div>` : ""}` : `<span class="bad">Not copied: ${esc(r.error)}</span>`}</td></tr>`).join("")}</tbody></table></div>
      ${org.busy ? "" : `<div class="org-actions"><button class="btn btn-primary" data-act="scan">Scan again</button></div>`}`;
  }

  function render() {
    if (!org.config) return;
    const screen = { folders: foldersHtml, classes: classesHtml, names: namesHtml, review: reviewHtml }[org.step];
    root.innerHTML = `<div class="org-head"><div><h1>Organize files</h1><p class="lead">DAJ makes named copies in class and project folders. It never moves, renames, or deletes your originals.</p></div>
        <div class="org-new-buttons">${org.config.inbox ? `<input id="orgAdd" type="file" multiple class="sr-only" tabindex="-1" aria-hidden="true" /><button class="btn btn-outline" data-act="addFiles" title="You can also drop files anywhere on this screen">Add files</button>` : ""}<button class="btn btn-outline" data-act="close">Back to chat</button></div></div>
      <nav class="org-steps" aria-label="Organizer steps">${STEPS.map(([id, label]) => `<button class="btn btn-outline" data-step="${id}" ${id === org.step ? 'aria-current="step"' : ""}>${label}</button>`).join("")}</nav>
      ${org.message ? `<div class="org-msg ${org.message.error ? "error" : ""}" role="${org.message.error ? "alert" : "status"}">${esc(org.message.text)}</div>` : ""}
      ${org.busy ? `<div class="org-msg org-banner" role="status"><span>${esc(org.busy)}</span>${org.aiRunning ? `<button class="btn btn-outline sm" data-act="stopAi">Stop</button>` : ""}</div>` : ""}
      <div id="orgNew"></div>
      <div>${screen()}</div>`;
    showNew();
    if (org.busy) for (const el of root.querySelectorAll("button, input, select, textarea")) if (el.dataset.act !== "stopAi") el.disabled = true;
    if (org.step === "names" && !org.busy) showExamples();
    if (org.step === "folders") window.drawGdrive?.($("orgGdrive"));
    if (org.step === "folders" && !org.busy) for (const input of [$("orgInbox"), $("orgDestination"), $("orgMirror"), $("orgReference"), ...root.querySelectorAll("[data-source], [data-reference]")]) addBrowse(input);
  }

  // ---------- actions ----------
  const go = (step) => { org.step = step; org.message = null; root.scrollTop = 0; };
  const older = (classes) => (org.oldSemester ? classes.map((c) => ({ ...c, semester: org.oldSemester })) : classes);
  const actions = {
    close: () => showScreen(null),
    addFiles: () => $("orgAdd").click(),
    addSource: () => {
      $("orgSources").insertAdjacentHTML("beforeend", sourceHtml(""));
      const input = $("orgSources").lastElementChild.querySelector("input");
      addBrowse(input);
      input.focus();
    },
    removeSource: (el) => el.closest(".org-source").remove(),
    okSorted: () => { org.seenSorted = org.fresh.sorted?.at || Date.now(); showNew(); },
    copyExamples: async () => {
      if (org.busy) return;
      org.busy = "Copying examples into your class folders…";
      org.message = null;
      render();
      try {
        const r = await streamLines("/api/course/copy-examples", {}, (v) => { org.busy = `Copying examples into your class folders (${v.done} of ${v.total})…`; render(); });
        org.message = { text: `${plural(r.copied, "example")} copied.${r.already ? ` ${plural(r.already, "file was", "files were")} already there.` : ""}${r.left ? ` ${plural(r.left, "recording or video", "recordings and videos")} left where they are.` : ""}${r.failed.length ? ` ${plural(r.failed.length, "file")} couldn't be copied: ${r.failed.slice(0, 3).join("; ")}` : ""}` };
      } catch (e) { org.message = { error: true, text: e.message }; }
      org.busy = "";
      render();
    },
    addReference: () => {
      $("orgReferences").insertAdjacentHTML("beforeend", referenceHtml(""));
      const input = $("orgReferences").lastElementChild.querySelector("input");
      addBrowse(input);
      input.focus();
    },
    saveFolders: () => {
      const patch = { watch: $("orgWatch").checked, autoSort: $("orgAuto").checked, inbox: $("orgInbox").value, sources: [...root.querySelectorAll("[data-source]")].map((i) => i.value.trim()).filter(Boolean), destination: $("orgDestination").value, mirror: $("orgMirror").value, reference: $("orgReference").value, references: [...root.querySelectorAll("[data-reference]")].map((i) => i.value.trim()).filter(Boolean), layout: $("orgLayout").value, semester: $("orgSemester").value, semesterStart: $("orgStart").value, semesterEnd: $("orgEnd").value };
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
            const read = await call("schedule", { text, document: true });
            if (read.terms.length) {
              offerTerms(read.terms);
              notes.push(`${f.name}: found ${plural(read.terms.length, "semester")}. Choose which to use below.`);
              continue;
            }
            const found = older(read.classes);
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
        org.message = { text: `${notes.join(" ")}${org.terms ? "" : " Check names, days, and times before saving."}` };
      });
    },
    findClasses: () => {
      const text = $("orgSchedule").value;
      org.oldSemester = $("orgOld").value.trim();
      const typed = readClasses().filter((c) => c.code || c.name);
      org.config.classes = typed;
      run("Looking for classes…", async () => {
        const read = await call("schedule", { text });
        if (read.terms.length) return offerTerms(read.terms);
        const classes = older(read.classes);
        const known = new Set(typed.map((c) => c.code.toUpperCase()));
        const added = classes.filter((c) => !known.has(c.code));
        org.config.classes = [...typed, ...added];
        org.message = { text: added.length ? `Added ${plural(added.length, "class", "classes")}. Check the days and times before saving.` : "No new classes found. Add them by hand below." };
      });
    },
    dropTerms: () => { org.config.classes = readClasses().filter((c) => c.code || c.name); org.terms = null; org.message = null; render(); },
    useTerms: () => {
      const before = org.config;
      const listed = readClasses().filter((c) => c.code || c.name);
      const chosen = org.terms.filter((t) => t.on);
      const main = mainTerm(chosen);
      const added = new Map(); // each code once: your main semester first, then the newest
      for (const t of [main, ...chosen.filter((t) => t !== main).sort((a, b) => termOrder(b).localeCompare(termOrder(a)))]) {
        for (const c of t.classes) if (!added.has(c.code)) added.set(c.code, t === main ? c : { ...c, semester: t.semester });
      }
      for (const [code, c] of added) { const aka = listed.find((x) => x.code.toUpperCase() === code)?.aka; if (aka) added.set(code, { ...c, aka }); }
      const kept = listed.filter((c) => c.project || (!org.replace && !added.has(c.code.toUpperCase())))
        .map((c) => (c.project || c.semester || !before.semester || before.semester === main.semester ? c : { ...c, semester: before.semester }));
      const classes = [...added.values(), ...kept];
      org.config = { ...before, classes: listed }; // keep what was typed if saving fails
      run("Saving classes…", async () => {
        await save({ classes, semester: main.semester, semesterStart: main.start, semesterEnd: main.end });
        org.terms = null;
        org.replace = false;
        clearScan();
        forgetLooks();
        org.message = { text: `Saved ${plural(added.size, "class", "classes")}. ${main.semester} is your main semester. Check the days and times below.` };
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
        forgetLooks();
        go("names");
      });
    },
    saveNames: () => {
      const templates = readTemplates();
      org.config.templates = templates;
      run("Saving names…", async () => { await save({ templates }); org.plan = null; go("review"); });
    },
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
            org.busy = `${f.canLook ? org.vision.model : textModel()} is checking file ${asked + 1} of ${list.length}: ${f.shown}`;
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
              Object.assign(f, await call("suggest", { path: f.path, model: textModel() }), { looked: true });
            }
            if (f.course) matched++;
          }
        } finally {
          org.aiRunning = false;
        }
        org.message = { text: `The AI suggested a class for ${matched} of ${plural(asked, "file")}.${unopened ? ` ${plural(unopened, "picture")} couldn't be opened.` : ""} Its suggestions aren't ticked, so check each one first.` };
      });
    },
    stopAi: () => { org.stopAi = true; },
    plan: () => run("Preparing the list…", async () => {
      const items = org.scan.files.filter((f) => f.on).map(({ path, course, kind, lecture, topic, date, dateSource, pick }) => ({ path, course, kind, lecture, topic, date, dateSource, ...(pick?.course === course ? { [pick.own ? "newFolder" : "folder"]: pick.folder } : {}) }));
      org.plan = await call("plan", { items });
      org.typingFolder = null;
      root.scrollTop = 0;
    }),
    ownClass: (b) => { org.scan.files[Number(b.dataset.i)].typing = true; redraw(`[data-own="class"][data-i="${b.dataset.i}"]`); },
    ownFolder: (b) => { org.typingFolder = Number(b.dataset.i); redraw(`[data-own="folder"]`); },
    cancelOwn: ({ dataset: { what, i } }) => {
      if (what === "class") org.scan.files[Number(i)].typing = false; else org.typingFolder = null;
      redraw(`[data-act="${what === "class" ? "ownClass" : "ownFolder"}"][data-i="${i}"]`);
    },
    useOwn: ({ dataset: { what, i } }) => {
      const box = root.querySelector(`[data-own="${what}"][data-i="${i}"]`);
      const typed = box.value.trim();
      if (!typed) return box.focus();
      if (what === "folder") return pickFolder(Number(i), typed, true);
      const f = org.scan.files[Number(i)];
      const top = root.scrollTop;
      run("Adding it to your classes…", async () => {
        chooseClass(f, await classFor(typed));
        f.typing = false;
      }).then(() => { root.scrollTop = top; root.querySelector(`tr[data-i="${i}"] [data-e="course"]`)?.focus(); });
    },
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

  const redraw = (focus) => { const top = root.scrollTop; render(); root.scrollTop = top; root.querySelector(focus)?.focus(); };
  function chooseClass(f, code) {
    Object.assign(f, { course: code, byTime: false, on: !!code && !f.duplicateOf, confidence: code ? "user" : "none", reason: code ? "You chose this class" : "No class chosen" });
  }
  /** The class or project someone typed: one already in the list, or a new one. "BIO-181" makes a class, and other names make a project. */
  async function classFor(typed) {
    const plain = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const known = org.config.classes.find((c) => [c.code, c.name, ...String(c.aka || "").split(",")].some((n) => plain(n) && plain(n) === plain(typed)));
    if (known) return known.code;
    const code = /^([a-z]{2,4})[\s-]?(\d{3}[a-z]?)$/i.exec(typed);
    if (code && !org.config.semester) throw new Error("Name the semester in step 1 first, for example Spring Semester - 2027.");
    const before = org.config.classes.map((c) => c.code);
    await save({ classes: [...org.config.classes, code ? { code: `${code[1]}-${code[2]}`.toUpperCase(), name: "" } : { code: typed, name: "", project: true }] });
    const added = org.config.classes.find((c) => !before.includes(c.code));
    if (!added) throw new Error("Type a class code, such as BIO-181, or a project name.");
    org.message = { text: `Added ${added.code} to your ${added.project ? "projects" : `${org.config.semester} classes`}. You can change it in step 2.` };
    return added.code;
  }
  function pickFolder(i, folder, own) {
    const entry = org.plan.entries[i];
    const file = org.scan.files.find((f) => f.path === entry.from);
    const before = file.pick;
    file.pick = { course: entry.course, folder, own };
    const top = root.scrollTop;
    return actions.plan().then(() => {
      if (org.message?.error) file.pick = before; // the list is still the one from before
      root.scrollTop = top;
      root.querySelector(`[data-folder="${i}"]`)?.focus();
    });
  }
  root.addEventListener("keydown", (e) => {
    if (!e.target.dataset.own || !["Enter", "Escape"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    actions[e.key === "Enter" ? "useOwn" : "cancelOwn"]({ dataset: { what: e.target.dataset.own, i: e.target.dataset.i } });
  });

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
    if (e.target.id === "orgText") { org.textModel = e.target.value; return; }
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
    if (e.target.dataset.term || e.target.id === "orgReplace") {
      if (e.target.id === "orgReplace") org.replace = e.target.checked;
      else org.terms[Number(e.target.dataset.term)].on = e.target.checked;
      const focus = e.target.id ? "#orgReplace" : `[data-term="${e.target.dataset.term}"]`;
      root.querySelector(".org-terms").outerHTML = termsHtml(); // only this box, so typed classes stay
      return root.querySelector(focus).focus();
    }
    if (e.target.dataset.folder !== undefined) {
      const i = Number(e.target.dataset.folder);
      const { course } = org.plan.entries[i];
      const folder = e.target.value;
      // A folder typed for another file isn't on the disk yet, so it's sent as a new one here too.
      return pickFolder(i, folder, org.plan.entries.some((x) => x.course === course && x.folder === folder && org.scan.files.find((f) => f.path === x.from).pick?.own));
    }
    const key = e.target.dataset.e;
    const row = e.target.closest("tr[data-i]");
    if (!key || !row) return;
    const f = org.scan.files[Number(row.dataset.i)];
    f[key] = key === "on" ? e.target.checked : e.target.value.trim();
    if (key === "lecture") f.lectureEstimated = false;
    if (key === "date") f.dateSource = "user";
    if (key === "course") chooseClass(f, f.course);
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
