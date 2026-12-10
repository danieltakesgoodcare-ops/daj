// Obsidian and sharing screen. Uses helpers from app.js.
"use strict";

(() => {
  const root = $("vault");
  const view = { info: null, message: null, busy: "", pick: "", title: "", about: "", by: "", sure: false };
  const post = async (name, body = {}) => { view.info = await api(`/api/vault/${name}`, { method: "POST", body: JSON.stringify(body) }); };
  const count = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

  function lastHtml(l) {
    if (!l) return "";
    const when = new Date(l.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    if (l.error) return `<p class="lec-warn">The last update (${esc(when)}) didn't work: ${esc(l.error)}</p>`;
    return `<p class="hint">Last updated ${esc(when)}: ${count(l.copied, "new file")} copied.${l.audio ? ` ${count(l.audio, "recording")} left out to save space; transcripts are included.` : ""}${l.large ? ` ${count(l.large, "file")} over 100 MB left out.` : ""}</p>
      ${l.failed?.length ? `<p class="lec-warn">Not copied: ${esc(l.failed.slice(0, 3).join("; "))}</p>` : ""}`;
  }

  function render() {
    const v = view.info;
    if (!v) return;
    const chosen = v.files.find((f) => f.path === view.pick);
    root.innerHTML = `<div class="org-head"><div><h1>Obsidian and sharing</h1><p class="lead">Keep a private copy of your organized files in Obsidian, and pick single files for a shared library.</p></div><button class="btn btn-outline" data-act="close">Back to chat</button></div>
      ${view.message ? `<div class="org-msg ${view.message.error ? "error" : ""}" role="${view.message.error ? "alert" : "status"}">${esc(view.message.text)}</div>` : ""}
      ${view.busy ? `<div class="org-msg" role="status">${esc(view.busy)}</div>` : ""}
      <div class="lec-card"><h2 class="vault-h">Your private vault</h2>
        <p class="hint">DAJ copies organized files into a <b>DAJ</b> folder in your vault and adds an index note with links for each class and project. It never changes your other notes, and files you delete there stay deleted.</p>
        ${v.vaults.length && !v.folder ? `<div class="org-row" style="margin-top:10px">${v.vaults.map((p) => `<button class="btn btn-outline sm" data-act="useVault" data-path="${esc(p)}">Use ${esc(p.split(/[\\/]/).pop())}</button>`).join("")}</div>` : ""}
        <label class="field">Vault folder <input type="text" id="vaultFolder" value="${esc(v.folder)}" placeholder="C:\\Users\\you\\Documents\\My Vault" /></label>
        <label class="org-check"><input type="checkbox" id="vaultAuto" ${v.auto ? "checked" : ""} /> Update it whenever I organize files, and when DAJ opens</label>
        <div class="org-actions"><button class="btn btn-primary" data-act="saveVault">${v.folder ? "Save and update now" : "Connect vault"}</button></div>
        ${lastHtml(v.last)}
        <p class="hint">If you use Obsidian Sync, iCloud, or another sync service, it will also sync these copies.</p></div>
      <div class="lec-card"><h2 class="vault-h">Shared library</h2>
        <p class="hint">A separate folder for notes you choose to share, such as with a Discord group. DAJ only fills the folder. Nothing goes online until you put it there.</p>
        <label class="field">Library folder <input type="text" id="sharedFolder" value="${esc(v.sharedFolder)}" placeholder="An empty folder, such as C:\\Users\\you\\Documents\\DAJ Shared" /></label>
        <label class="field">Library name <input type="text" id="sharedName" maxlength="80" value="${esc(v.name)}" placeholder="Shared library" /></label>
        <label class="field">Your name to show (optional) <input type="text" id="sharedBy" maxlength="40" value="${esc(v.by)}" placeholder="A nickname" /></label>
        <div class="org-actions"><button class="btn ${v.sharedFolder ? "btn-outline" : "btn-primary"}" data-act="saveShared">Save</button>${v.sharedFolder && window.dajApp ? `<button class="btn btn-outline" data-act="page">Preview the web page</button><button class="btn btn-outline" data-act="folder">Show in folder</button>` : ""}</div>
        ${v.sharedProblem ? `<p class="lec-warn">${esc(v.sharedProblem)}</p>` : ""}
        ${!v.sharedFolder ? "" : `<label class="field">Add one of your notes or photos <select id="sharePick"><option value="">${v.files.length ? "Choose a file…" : "No notes or photos organized yet"}</option>${v.files.map((f) => `<option value="${esc(f.path)}" ${f.path === view.pick ? "selected" : ""}>${esc(f.path)}</option>`).join("")}</select></label>
          <p class="hint">Assignments, slides, recordings, and files over 25 MB can't be shared here.</p>
          ${chosen ? `<label class="field">Title <input type="text" id="shareTitle" maxlength="100" value="${esc(view.title)}" /></label><label class="field">What it covers (optional) <input type="text" id="shareAbout" maxlength="300" value="${esc(view.about)}" /></label>
            <label class="field">Who made it (optional) <input type="text" id="shareBy" maxlength="40" value="${esc(view.by)}" /></label>
            <p class="hint">${chosen.image ? "Hidden photo details, such as where it was taken, are left out. Check that no people or private information are in the picture." : /\.(pdf|docx)$/i.test(chosen.path) ? "PDF and Word files can contain your real name in hidden details. Check the text for private information too." : "Check the text for names and private information."}</p>
            <label class="org-check"><input type="checkbox" id="shareSure" ${view.sure ? "checked" : ""} /> I made this, or I have permission to share it</label>
            <div class="org-actions"><button class="btn btn-primary" data-act="share">Add to shared library</button></div>` : ""}
          ${v.shared.length ? `<h3 class="vault-h">In the library</h3><ul class="lec-list">${v.shared.map((i) => `<li><div>${esc(i.title)}<p class="hint">${esc(i.course)}${i.about ? ` · ${esc(i.about)}` : ""}</p></div><button class="btn btn-ghost sm" data-act="unshare" data-file="${esc(i.file)}">Remove</button></li>`).join("")}</ul>` : ""}`}</div>`;
    if (view.busy) for (const el of root.querySelectorAll("button, input, select")) el.disabled = true;
    else for (const id of ["vaultFolder", "sharedFolder"]) addBrowse($(id));
  }

  async function run(label, action) {
    if (view.busy) return;
    view.busy = label;
    view.message = null;
    render();
    try { await action(); } catch (e) { view.message = { error: true, text: e.message }; }
    view.busy = "";
    render();
    root.scrollTop = view.message?.error ? 0 : root.scrollTop;
  }
  const connect = (folder, auto) => run("Copying to your vault…", async () => {
    await post("save", { folder, auto });
    if (!view.info.folder) { view.message = { text: "Vault disconnected. The copies already there stay." }; return; }
    await post("sync");
    view.message = { text: "Your vault is up to date. In Obsidian, open the DAJ folder, then DAJ home." };
  });

  /** Redraw a photo, which drops hidden details such as location. */
  async function cleanPicture(path) {
    const r = await fetch("/api/vault/open", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }) });
    if (!r.ok) throw new Error((await r.json()).error);
    const source = await createImageBitmap(await r.blob()).catch(() => { throw new Error("DAJ couldn't open this picture."); });
    return shrink(source, source.width, source.height, 2000, 0.88);
  }

  const actions = {
    close: () => showScreen(null),
    useVault: (b) => connect(b.dataset.path, $("vaultAuto").checked),
    saveVault: () => connect($("vaultFolder").value, $("vaultAuto").checked),
    saveShared: () => { const patch = { shared: $("sharedFolder").value, name: $("sharedName").value, by: $("sharedBy").value }; run("Saving…", () => post("save", patch)); },
    share: () => {
      const { pick: path, title, about, by, sure: confirmed } = view;
      const image = view.info.files.find((f) => f.path === path).image;
      run("Adding…", async () => {
        if (!confirmed) throw new Error("Tick the box to confirm you made this, or have permission to share it.");
        await post("share", { path, title, about, by, confirmed, image: image ? await cleanPicture(path) : undefined });
        Object.assign(view, { pick: "", title: "", about: "", sure: false, message: { text: "Added to the shared library folder. It isn't online." } });
      });
    },
    page: () => run("Updating the page…", async () => { await post("page"); view.message = { text: "Opened the page in your browser. It's only on this computer, not online." }; }),
    folder: () => run("Opening the folder…", () => post("folder")),
    unshare: (b) => { if (confirm("Delete this shared copy? Your own file stays. If you already put the copy online, remove it there too.")) run("Removing…", () => post("unshare", { file: b.dataset.file })); },
  };
  root.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b) actions[b.dataset.act](b); });
  root.addEventListener("input", (e) => {
    if (e.target.id === "shareTitle") view.title = e.target.value;
    if (e.target.id === "shareAbout") view.about = e.target.value;
    if (e.target.id === "shareBy") view.by = e.target.value;
    if (e.target.id === "shareSure") view.sure = e.target.checked;
    if (e.target.id === "sharePick") {
      Object.assign(view, { pick: e.target.value, title: e.target.value.split(/[\\/]/).pop().replace(/\.[^.]+$/, ""), about: "", by: view.info.by, sure: false });
      render();
    }
  });
  document.addEventListener("daj-screen", async (e) => {
    if (e.detail !== "vault" || view.busy) return;
    try { view.info = await api("/api/vault"); view.message = null; render(); } catch (err) { root.innerHTML = `<div class="org-msg error" role="alert">${esc(err.message)}</div>`; }
  });
})();
