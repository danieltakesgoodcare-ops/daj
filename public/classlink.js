// Share a class by link and open one (classlink.js on this computer does the work).
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const KINDS = /\.(pdf|docx|pptx|xlsx|txt|md|csv|m|c|h|asm|ino|v|py|png|jpe?g|webp)$/i;
  // Names that say a file is a test or an answer key start unticked.
  const NOT_FIRST = /solution|answer|\bkey\b|quiz|\bexam|midterm|\btests?\b|textbook/i;
  let info = null, made = null, files = [];
  const say = (id, t) => { $(id).textContent = t; };
  const picked = () => [...document.querySelectorAll("#classShareFiles input:checked")].map((x) => files[Number(x.dataset.n)]);
  const count = () => say("classShareCount", `${picked().length} of ${files.length}`);

  window.openClassShare = (v) => {
    info = v; made = null;
    files = [...(v.mine || []), ...(v.examples || [])].filter((f) => KINDS.test(f.name));
    $("classShareName").value = `${v.code}${v.name ? ` ${v.name}` : ""}`;
    $("classShareNote").value = "";
    $("classShareNames").value = localStorage.getItem("daj.shareNames") || "";
    $("classSharePromise").checked = false;
    $("classShareStep2").hidden = $("classShareDone").hidden = true;
    $("classShareLeft").innerHTML = "";
    say("classShareStatus", "");
    $("classShareFiles").innerHTML = files.length ? files.map((f, n) => `<label><input type="checkbox" data-n="${n}"${NOT_FIRST.test(f.path) ? "" : " checked"} /> ${esc(f.name)} <span class="hint">${esc(f.group || "")}</span></label>`).join("") : `<p class="hint">No files in this class that DAJ can share yet.</p>`;
    count();
    $("classShare").showModal();
  };
  $("classShareFiles").addEventListener("change", count);
  for (const [id, on] of [["classShareAll", true], ["classShareNone", false]]) $(id).addEventListener("click", () => { for (const x of document.querySelectorAll("#classShareFiles input")) x.checked = on; count(); });
  $("classShareHide").addEventListener("change", () => { $("classShareNamesRow").hidden = !$("classShareHide").checked; });
  $("classShareClose").addEventListener("click", () => $("classShare").close());

  $("classShareForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!picked().length) return say("classShareStatus", "Tick at least one file.");
    if (!$("classSharePromise").checked) return say("classShareStatus", "Tick the box to say you're allowed to share these.");
    localStorage.setItem("daj.shareNames", $("classShareNames").value);
    $("classShareMake").disabled = true;
    say("classShareStatus", "Checking the files and locking them…");
    try {
      const title = $("classShareName").value.trim();
      const r = await fetch("/api/class/make", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, code: info.code, name: info.name, note: $("classShareNote").value, hideNames: $("classShareHide").checked, names: $("classShareNames").value, files: picked().map((f) => ({ path: f.path, place: f.place, name: [f.group && f.group !== "Other" ? f.group.replace(/ \/ /g, "/") : "", f.name].filter(Boolean).join("/") })) }) });
      if (!r.ok) throw new Error((await r.json()).error);
      const d = JSON.parse(decodeURIComponent(r.headers.get("X-DAJ-Class")));
      made = { key: d.key, title, code: info.code };
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download = `${title.replace(/[<>:"/\\|?*]+/g, " ").trim() || "class"}.dajclass`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      say("classShareStatus", `Saved ${a.download} with ${d.files} file${d.files === 1 ? "" : "s"}.`);
      $("classShareLeft").innerHTML = d.leftTotal ? `<details open><summary>${d.leftTotal} left out</summary><ul class="hint">${d.left.map((x) => `<li>${esc(x.path)}: ${esc(x.why)}</li>`).join("")}</ul></details>` : "";
      $("classShareStep2").hidden = false;
      $("classShareDone").hidden = !d.link;
      $("classShareOut").value = d.link || "";
      if (d.link) say("classShareStatus", `${$("classShareStatus").textContent} You shared this class before. In Google Drive, open File information, Manage versions, and upload this file as the new version. Then the link you already sent opens the new files.`);
      $("classShareAt").focus();
    } catch (err) { say("classShareStatus", err.message); }
    $("classShareMake").disabled = false;
  });
  $("classShareLink").addEventListener("click", async () => {
    try {
      const r = await api("/api/class/link", { method: "POST", body: JSON.stringify({ at: $("classShareAt").value, ...made }) });
      $("classShareOut").value = r.link;
      $("classShareDone").hidden = false;
      say("classShareStatus", "This is your link. Anyone who has it can open the class, so send it only to people you mean. To stop sharing, delete the file in Drive or Dropbox.");
    } catch (err) { say("classShareStatus", err.message); }
  });
  $("classShareCopy").addEventListener("click", async () => { $("classShareOut").select(); await navigator.clipboard.writeText($("classShareOut").value).then(() => say("classShareStatus", "Copied."), () => {}); });

  /** Open the dialog, empty or with a link that came from the web page. Nothing is added before you press Open it. */
  window.dajClassLink = (link = "", code = "") => {
    $("classOpenLink").value = link;
    say("classOpenStatus", "");
    const classes = (window.courseChoices?.() || []).filter(([c]) => c && !c.startsWith("@"));
    $("classOpenCourse").innerHTML = `<option value="">the class it was made for</option>${classes.map(([c, label]) => `<option value="${esc(c)}"${c === code ? " selected" : ""}>${esc(label)}</option>`).join("")}`;
    if (!$("classOpen").open) $("classOpen").showModal();
  };
  $("classOpenClose").addEventListener("click", () => $("classOpen").close());
  $("classOpenForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("classOpenGo").disabled = true;
    say("classOpenStatus", "Downloading and unlocking the class…");
    try {
      const r = await api("/api/class/open", { method: "POST", body: JSON.stringify({ link: $("classOpenLink").value, code: $("classOpenCourse").value }) });
      say("classOpenStatus", `Done: ${r.files} files are under Shared with you in ${r.code || "your class"}.`);
      window.reloadCourse?.();
    } catch (err) { say("classOpenStatus", err.message); }
    $("classOpenGo").disabled = false;
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-class-update]");
    if (!b) return;
    b.disabled = true; b.textContent = "Getting them…";
    try { await api("/api/class/update", { method: "POST", body: JSON.stringify({ id: b.dataset.classUpdate }) }); window.reloadCourse?.(); } catch (err) { alert(err.message); b.disabled = false; b.textContent = "Get the newest files"; }
  });
})();
