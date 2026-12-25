// Download AI models to run on this computer: DAJ's own one on the first page, and more from other companies in Settings. Uses $, api, esc and refreshStatus helpers from app.js.
"use strict";

(() => {
  const box = $("moreModels"), first = $("firstModel");
  let list = [];
  let message = null;
  let timer = null;
  const gb = (n) => `${(n / 1e9).toFixed(1)} GB`;

  const row = (m, look = "btn-outline") => `<div class="online-row" data-id="${esc(m.id)}">
      <b>${esc(m.name)}</b> <span class="hint">${esc(m.maker)} · ${gb(m.size)} · ${esc(m.license)}</span>
      <p class="hint">${esc(m.about)}</p>
      ${m.error ? `<p class="warn">${esc(m.error)}</p>` : ""}
      ${m.installed ? `<p class="hint">Installed. Pick it in the model list at the top.</p>${m.own ? "" : `<button type="button" class="btn btn-ghost sm" data-model-act="remove">Delete it</button>`}`
        : m.downloading ? `<div class="rev-bar"><div style="width:${Math.min(100, (100 * m.done) / m.size).toFixed(1)}%"></div></div><span class="hint">${gb(m.done)} of ${gb(m.size)}</span> <button type="button" class="btn btn-ghost sm" data-model-act="stop">Stop</button>`
        : `<button type="button" class="btn ${look} sm" data-model-act="get">Download (${gb(m.size)})</button>`}
    </div>`;

  function draw() {
    const own = list.find((m) => m.own && !m.installed);
    first.innerHTML = own ? row(own, "btn-primary") : "";
    $("retry").classList.toggle("hidden", !!own);
    box.innerHTML = list.length ? `${list.map((m) => row(m)).join("")}<p class="${message?.error ? "warn" : "hint"}" role="status">${esc(message?.text || "")}</p>` : `<p class="hint">More models need the DAJ app.</p>`;
  }
  async function load() {
    const installed = () => list.filter((m) => m.installed).length;
    const was = list.length ? installed() : null; // null: the first look, so nothing changed yet
    try { list = (await api("/api/models/more")).models; } catch (e) { message = { error: true, text: e.message }; }
    if (was !== null && installed() !== was && typeof refreshStatus === "function") refreshStatus();
    draw();
    clearTimeout(timer);
    if (list.some((m) => m.downloading)) timer = setTimeout(load, 1500);
  }
  const press = async (e) => {
    const b = e.target.closest("[data-model-act]");
    if (!b) return;
    const id = b.closest("[data-id]").dataset.id;
    const action = b.dataset.modelAct;
    const m = list.find((x) => x.id === id);
    if (action === "get" && !confirm(`Download ${m.name} by ${m.maker}? It's ${gb(m.size)}, from Ollama's public library, and runs on this computer. Its license: ${m.license}.`)) return;
    if (action === "remove" && !confirm(`Delete ${m.name} from DAJ? You can download it again later.`)) return;
    message = null;
    try { list = (await api("/api/models/more", { method: "POST", body: JSON.stringify({ id, action }) })).models; } catch (err) { message = { error: true, text: err.message }; }
    await load();
  };
  box.addEventListener("click", press);
  first.addEventListener("click", press);
  $("moreModelsBox").addEventListener("toggle", (e) => { if (e.target.open) load(); });
  load();
})();
