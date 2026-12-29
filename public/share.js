// Share a study pack (shared.js on this computer): the text of chats you pick and notes you wrote, never your class files.
// And open a pack someone sent you, which then shows under "Shared with you" on the class page.
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  let info = null;
  const status = (t) => { $("shareStatus").textContent = t; };

  window.openShare = async (v) => {
    info = v;
    $("shareName").value = `${v.code}${v.name ? ` ${v.name}` : ""} study pack`;
    $("shareFrom").value = localStorage.getItem("daj.shareFrom") || "";
    $("shareNote").value = "";
    $("sharePromise").checked = false;
    status("");
    const chats = state.chats.filter((c) => c.course === v.code);
    $("shareChats").innerHTML = chats.length ? chats.map((c) => `<label><input type="checkbox" data-chat="${esc(c.id)}" /> ${esc(c.title || "Untitled chat")}</label>`).join("")
      : `<p class="hint">No chats in this class yet. Try a study guide, flashcards or a practice quiz first.</p>`;
    const made = window.dajStudio?.items() || [];
    if (made.length) $("shareChats").insertAdjacentHTML("beforeend", made.map((i) => `<label><input type="checkbox" data-made-item="${esc(i.id)}" /> ${esc(i.title)} <span class="hint">${esc(i.label)}</span></label>`).join(""));
    // Only text files in a Notes folder are offered, and none are ticked: you choose the ones you wrote.
    const notes = (v.mine || []).filter((f) => /(^|\/)notes\//i.test(f.path) && /\.(txt|md|docx|rtf|odt)$/i.test(f.path));
    $("shareNotes").innerHTML = notes.length ? notes.map((f) => `<label><input type="checkbox" data-note="${esc(f.path)}" /> ${esc(f.name)}</label>`).join("")
      : `<p class="hint">No typed notes in this class's Notes folder.</p>`;
    $("shareDialog").showModal();
  };
  $("shareCancel").addEventListener("click", () => $("shareDialog").close());

  const answerOf = (m) => (m.answers || []).find((a) => a.state === "done" && a.content)?.content || m.content || "";
  async function chatText(id) {
    const c = await api(`/api/conversations/${encodeURIComponent(id)}`);
    const parts = [];
    for (const m of c.messages || []) {
      if (m.role === "user") parts.push(`**Question:** ${m.content || ""}`);
      else { const a = answerOf(m); if (a) parts.push(a); }
    }
    return { kind: "chat", title: c.title || "Chat", text: parts.join("\n\n") };
  }

  $("shareHide").addEventListener("change", () => { $("shareNamesRow").hidden = !$("shareHide").checked; });
  $("shareForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const chats = [...document.querySelectorAll("#shareChats [data-chat]:checked")].map((x) => x.dataset.chat);
    const notes = [...document.querySelectorAll("#shareNotes [data-note]:checked")].map((x) => x.dataset.note);
    const made = [...document.querySelectorAll("#shareChats [data-made-item]:checked")].map((x) => x.dataset.madeItem);
    if (!chats.length && !notes.length && !made.length) return status("Tick at least one chat or note.");
    if (!$("sharePromise").checked) return status("Tick the box to say it's all your own work or made by DAJ for you.");
    status("Making the pack…");
    try {
      const items = [];
      for (const id of chats) items.push(await chatText(id));
      for (const id of made) { const i = await api(`/api/studio/${id}`); items.push({ kind: "chat", title: i.title, text: i.markdown }); }
      for (const p of notes) { const f = await api(`/api/file?path=${encodeURIComponent(p)}&place=organized`); items.push({ kind: "note", title: f.name.replace(/\.[^.]+$/, ""), text: f.text }); }
      localStorage.setItem("daj.shareFrom", $("shareFrom").value.trim());
      const pack = await api("/api/shared/make", { method: "POST", body: JSON.stringify({ title: $("shareName").value, from: $("shareFrom").value, note: $("shareNote").value, hideNames: $("shareHide").checked, names: $("shareNames").value, course: { code: info.code, name: info.name }, items }) });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 1)], { type: "application/json" }));
      a.download = `${pack.title.replace(/[<>:"/\\|?*]+/g, " ").trim() || "study pack"}.dajpack`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      status(`Saved ${a.download}. Send it to your classmates on Discord or by email. They open it in DAJ with Open a pack.`);
    } catch (err) { status(err.message); }
  });

  let target = "";
  window.openPack = (code) => { target = code; $("packFile").value = ""; $("packFile").click(); };
  $("packFile").addEventListener("change", async () => {
    const file = $("packFile").files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) return alert("That file is too big to be a DAJ pack.");
    try {
      await api("/api/shared/open", { method: "POST", body: JSON.stringify({ pack: await file.text(), code: target }) });
      window.reloadCourse?.();
    } catch (err) { alert(err.message); }
  });
})();
