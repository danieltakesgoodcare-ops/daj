// The DAJ community's switches: asked once at the start, and in Settings any time. community.js does the work.
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const say = (t) => { $("comStatus").textContent = t; };
  let was = null;
  const more = () => { $("comMore").hidden = !$("comSend").checked; $("comCourses").hidden = $("comAll").value === "all"; };
  async function show() {
    was = await api("/api/community");
    $("comReceive").checked = was.receive; $("comSend").checked = was.send;
    $("comAll").value = was.all ? "all" : "some"; $("comNames").value = was.names; $("comAgree").checked = was.agreed && was.send;
    $("comCourses").innerHTML = was.classes.map((c) => `<label><input type="checkbox" value="${esc(c.code)}"${was.courses.includes(c.code) ? " checked" : ""} /> ${esc(c.code)} <span class="hint">${esc(c.name || "")}</span></label>`).join("");
    say(was.last ? `Last time: ${was.last.sent} sent, ${was.last.got} new files here, ${was.last.left.length} left out.` : "");
    more();
    if (!$("communityDialog").open) $("communityDialog").showModal();
  }
  for (const id of ["comSend", "comAll"]) $(id).addEventListener("change", more);
  $("comBoth").addEventListener("click", () => { $("comReceive").checked = $("comSend").checked = true; more(); });
  $("comClose").addEventListener("click", () => $("communityDialog").close());
  $("communityOpen").addEventListener("click", () => { $("settingsDialog").close(); show().catch((e) => alert(e.message)); });
  $("communityForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const sending = $("comSend").checked;
    if (sending && !$("comAgree").checked) return say("Read the terms and tick the box under them first.");
    const courses = [...document.querySelectorAll("#comCourses input:checked")].map((x) => x.value);
    if (sending && $("comAll").value === "some" && !courses.length) return say("Pick at least one class.");
    $("comSave").disabled = true;
    say(was.send && !sending ? "Taking your files out…" : "Saving…");
    try {
      await api("/api/community", { method: "POST", body: JSON.stringify({ receive: $("comReceive").checked, send: sending, all: $("comAll").value === "all", courses, names: $("comNames").value, ...(sending ? { agree: true } : {}) }) });
      say("Saved. Getting everything up to date…");
      const r = await api("/api/community/sync", { method: "POST", body: "{}" });
      say(sending || $("comReceive").checked ? `Done: ${r.sent} files sent, ${r.got} new files here.${r.left.length ? ` Left out: ${r.left.slice(0, 5).map((x) => `${x.path} (${x.why})`).join("; ")}${r.left.length > 5 ? ` and ${r.left.length - 5} more` : ""}.` : ""}` : was.send ? "Done. Your files are out of the community." : "Done. Both are off.");
      $("comClose").textContent = "Close";
      was = await api("/api/community");
      window.reloadCourse?.();
    } catch (err) { say(err.message); }
    $("comSave").disabled = false;
  });
  // Ask once, after the first start's other steps, and only when the community is open.
  api("/api/community").then((s) => {
    $("communityRow").hidden = !s.on;
    if (!s.on || s.send || s.receive || localStorage.getItem("daj.communityAsked") || !s.classes.length) return;
    const wait = setInterval(() => { if (document.querySelector("dialog[open]") || !$("intro")?.hidden && $("intro")?.offsetParent) return; clearInterval(wait); localStorage.setItem("daj.communityAsked", "1"); show().catch(() => {}); }, 1500);
  }).catch(() => {});
})();
