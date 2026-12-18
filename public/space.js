// A class's shared space (spaces.js on this computer): one folder you and classmates share in Google Drive, OneDrive or
// Dropbox. Your chats for the class go there as your own file; everyone else's show under "Shared with you", read-only.
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let info = null;
  const status = (t) => { $("spaceStatus").textContent = t; };
  const when = (iso) => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "not yet");

  function draw(spaces) {
    const joined = spaces.map((s) => `<div class="space" data-space="${esc(s.id)}">
        <p><b>📁 ${esc(s.folder)}</b></p>
        <p class="hint">You're in it as <b>${esc(s.me)}</b>. Last checked ${esc(when(s.last))}.${s.problem ? ` ⚠️ ${esc(s.problem)}` : ""}</p>
        <label><input type="checkbox" data-space-sharing${s.sharing ? " checked" : ""} /> Share my ${esc(info.code)} chats and Studio items here (text only, never class files)</label>
        <p class="hint">${s.members.length ? `In this space: ${s.members.map((m) => `${esc(m.name || "a classmate")} (${m.items})`).join(", ")}. Their chats are under Shared with you, read-only.` : "No one else's chats here yet. Send your classmates the folder, and ask them to press Shared space and choose it."}</p>
        <span><button type="button" class="btn btn-ghost sm" data-space-sync>Check now</button> <button type="button" class="btn btn-ghost sm" data-space-leave>Leave</button></span>
      </div>`).join("");
    const name = esc(localStorage.getItem("daj.shareFrom") || "");
    const join = `<div class="space">
        <h3>${spaces.length ? "Join another" : "Start or join one"}</h3>
        <p class="hint">Like a shared NotebookLM notebook, with no account. Make a folder in Google Drive, OneDrive or Dropbox and share it with your classmates (they need to be able to add files), or use the one a classmate shared with you. It has to be synced to this computer. Everyone's DAJ keeps their own chats for ${esc(info.code)} there. You see everyone's, but only they can change theirs, and only you can change yours. Class files never go in.</p>
        <label>Your name <input id="spaceMe" type="text" maxlength="60" value="${name}" placeholder="Shown next to your chats" /></label>
        <div class="folder-row"><input id="spaceFolder" type="text" placeholder="The shared folder" aria-label="The shared folder" /><button type="button" class="btn btn-ghost sm" id="spacePick">Choose…</button></div>
        <label><input id="spacePromise" type="checkbox" /> What I share is my own work or made by DAJ for me. No slides, answer keys, tests, or other people's work.</label>
        <button type="button" class="btn btn-primary" id="spaceJoin">Join</button>
      </div>`;
    $("spaceBody").innerHTML = joined + join;
  }

  async function refresh() { draw(await api(`/api/spaces?code=${encodeURIComponent(info.code)}`)); }

  window.openSpace = async (v) => {
    info = v;
    $("spaceTitle").textContent = `Shared space for ${v.code}`;
    status("");
    try { await refresh(); } catch (e) { status(e.message); }
    $("spaceDialog").showModal();
  };
  $("spaceClose").addEventListener("click", () => { $("spaceDialog").close(); window.reloadCourse?.(); });
  $("spaceForm").addEventListener("submit", (e) => e.preventDefault());

  $("spaceBody").addEventListener("click", async (e) => {
    const id = e.target.closest("[data-space]")?.dataset.space;
    const post = async (url, body, note) => {
      status(note);
      try { draw(await api(url, { method: "POST", body: JSON.stringify(body) })); status("Done."); window.reloadCourse?.(); } catch (err) { status(err.message); }
    };
    if (e.target.id === "spacePick") {
      const folder = await window.dajApp?.pickFolder?.($("spaceFolder").value);
      if (folder) $("spaceFolder").value = folder;
      else if (!window.dajApp) status("Type the folder's full path; choosing one works in the DAJ app.");
    }
    if (e.target.id === "spaceJoin") {
      localStorage.setItem("daj.shareFrom", $("spaceMe").value.trim());
      await post("/api/spaces/join", { code: info.code, folder: $("spaceFolder").value, me: $("spaceMe").value, promise: $("spacePromise").checked }, "Joining and sharing your chats…");
    }
    if (id && e.target.closest("[data-space-sync]")) await post("/api/spaces/sync", { id, code: info.code }, "Checking for new chats…");
    if (id && e.target.closest("[data-space-leave]") && confirm("Leave this shared space? Your chats come out of the folder, and your classmates' chats leave DAJ. Nothing else in the folder changes.")) await post("/api/spaces/leave", { id }, "Leaving…");
  });
  $("spaceBody").addEventListener("change", async (e) => {
    const id = e.target.closest("[data-space]")?.dataset.space;
    if (!id || !e.target.matches("[data-space-sharing]")) return;
    status(e.target.checked ? "Sharing your chats…" : "Taking your chats out…");
    try { draw(await api("/api/spaces/sharing", { method: "POST", body: JSON.stringify({ id, on: e.target.checked }) })); status("Done."); } catch (err) { status(err.message); }
  });
})();
