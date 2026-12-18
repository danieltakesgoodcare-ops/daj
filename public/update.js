// Updates: a banner when a new DAJ is ready, and the "Keep DAJ up to date by itself" switch in Settings. Uses helpers from app.js.
"use strict";

(() => {
  let info = { available: false };
  function render() {
    const bar = $("updateBar");
    const show = info.available && info.on && (info.status === "ready" || info.status === "full");
    bar.classList.toggle("hidden", !show);
    if (info.status === "ready") bar.innerHTML = `<span>DAJ ${esc(info.ready)} is ready. It goes in when you close DAJ.</span> <button type="button" class="btn btn-primary" data-update="restart">Restart now</button>`;
    else if (info.status === "full") bar.innerHTML = `<span>DAJ ${esc(info.latest)} is out. This one needs the full download, because the AI programs changed too.</span> <a class="btn btn-outline" href="${esc(info.page)}" target="_blank" rel="noopener">Get it</a>`;
    $("updateSetting").classList.toggle("hidden", !info.available);
    $("autoUpdate").checked = info.on !== false;
    $("updateNote").textContent = !info.available ? "" : info.status === "downloading" ? `Downloading DAJ ${info.latest}…`
      : info.status === "ready" ? `DAJ ${info.ready} is downloaded and goes in when you close DAJ.`
      : info.status === "current" ? `You have the newest DAJ (${info.current}).`
      : info.status === "error" ? `Couldn't check for updates: ${info.error}` : `This is DAJ ${info.current}.`;
  }
  async function load(path = "/api/update", method = "GET") {
    try { info = await api(path, { method }); } catch { info = { available: false }; }
    render();
  }
  $("updateBar").addEventListener("click", async (e) => {
    if (e.target.closest("[data-update=restart]")) {
      if (window.lectureRecording?.()) return alert("A lecture is recording. Stop it first, then restart.");
      e.target.disabled = true;
      e.target.textContent = "Restarting…";
      try { await api("/api/update/restart", { method: "POST" }); } catch (err) { alert(err.message); e.target.disabled = false; e.target.textContent = "Restart now"; }
    }
  });
  $("autoUpdate").addEventListener("change", (e) => saveSettings({ autoUpdate: e.target.checked }).then(() => load()).catch((err) => { e.target.checked = !e.target.checked; alert(err.message); }));
  $("updateCheck").addEventListener("click", async () => { $("updateNote").textContent = "Checking…"; await load("/api/update/check", "POST"); });
  $("openSettings").addEventListener("click", () => load());
  if (new URLSearchParams(location.search).has("examples")) return; // the Examples window shows only examples
  load();
  setInterval(load, 10 * 60 * 1000);
})();
