// Settings, then Phone: set up the phone box, pair phones, and see what DAJ filed from them. The collecting itself is pickup.js, on this computer.
(() => {
  const post = (route, body = {}) => api(`/api/phone/${route}`, { method: "POST", body: JSON.stringify(body) });
  const when = (t) => (t ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  const SERVE = "tailscale serve --bg --https=8443 http://127.0.0.1:8790";
  let note = "", busy = "", code = null, phones = [];

  /** On a home server the phone part is built in, so the first phone turns it on. */
  const setUpAtHome = () => `<p class="hint">Scan pages, record lectures and ask DAJ from your phone or tablet. DAJ files everything and answers day and night, with no other computer on.</p>
    <p class="hint">Your phone needs the free Tailscale app, signed in to the same account as this server.</p>
    <button type="button" class="btn btn-primary sm" data-phone="home" ${busy ? "disabled" : ""}>${busy === "home" ? "Turning it on…" : "Add a phone"}</button>`;

  const setUp = () => `<p class="hint">Scan pages, record lectures and ask DAJ from your phone or tablet. Your phone needs the free Tailscale app, signed in to the same account as this computer.</p>
    <h4>With a home server, it works while this laptop is closed</h4>
    <ol class="hint">
      <li>On Tailscale's <a href="https://login.tailscale.com/admin/dns" target="_blank" rel="noopener">DNS page</a>, turn on <b>MagicDNS</b> and <b>HTTPS Certificates</b>.</li>
      <li>Copy the app. On TrueNAS: Apps, Discover Apps, the three dots, Install via YAML. Name it <b>daj-phone</b>, paste, and save. On another server with Docker: save it as <b>compose.yaml</b> and run <code>docker compose up -d</code> there.</li>
      <li>Open the log of its part called <b>door</b> (<code>docker compose logs door</code>) and click the link there once, so Tailscale lets it in.</li>
      <li>In Tailscale's <a href="https://login.tailscale.com/admin/machines" target="_blank" rel="noopener">list of machines</a>, choose <b>Disable key expiry</b> for daj-phone, or it stops after about 6 months. Its full name is there too. Type it below.</li>
    </ol>
    <div class="dialog-row"><button type="button" class="btn btn-outline sm" data-phone="app">Copy the app</button></div>
    <label class="field">Its address <input id="phoneUrl" type="text" placeholder="https://daj-phone.your-tailnet.ts.net" autocomplete="off" /></label>
    <button type="button" class="btn btn-primary sm" data-phone="connect" ${busy ? "disabled" : ""}>${busy === "connect" ? "Checking…" : "Connect"}</button>
    <h4>With only this laptop, it works while DAJ is open</h4>
    <p class="hint">Run this once in a terminal, then paste the https address it prints:</p>
    <p><code>${SERVE}</code> <button type="button" class="btn btn-ghost sm" data-phone="serve">Copy</button></p>
    <label class="field">The address it prints <input id="phoneOwnUrl" type="text" placeholder="https://your-laptop.your-tailnet.ts.net:8443" autocomplete="off" /></label>
    <button type="button" class="btn btn-outline sm" data-phone="own" ${busy ? "disabled" : ""}>${busy === "own" ? "Starting…" : "Turn it on"}</button>`;

  const connected = (v) => `<p class="hint">${v.home && v.own ? `Your phones open <b>${esc(v.address)}/</b>. DAJ collects` : `Connected to <b>${esc(v.address)}</b>. While DAJ is open, it collects`} new scans and recordings every 30 seconds, files them in their class and week, writes lectures down, and answers what you ask there.${v.lastAt ? ` Last checked ${esc(when(v.lastAt))}.` : ""}</p>
    ${code ? `<div class="phone-code">${window.dajQr.svg(`${code.address}/`)}<div><p>1. On the phone, open <b>${esc(code.address)}/</b></p><p>2. On an iPhone, tap Share, then Add to Home Screen, and open DAJ from there.</p><p>3. Type this code:</p><p class="phone-digits">${esc(code.code)}</p><p class="hint">It works on up to 5 of your devices, until ${esc(when(code.until))}.</p></div></div>` : ""}
    <div class="dialog-row"><button type="button" class="btn btn-primary sm" data-phone="pair">Add a phone</button><button type="button" class="btn btn-outline sm" data-phone="collect" ${busy ? "disabled" : ""}>${busy === "collect" ? "Collecting…" : "Collect now"}</button><button type="button" class="btn btn-ghost sm" data-phone="off">${v.home && v.own ? "Turn it off" : "Disconnect"}</button></div>
    <label class="hint"><input id="phoneCopy" type="checkbox" ${v.scanCopy ? "checked" : ""}> Also put a copy of each scan in Downloads, named like "DAJ Scan Dec 29, 2026.pdf"</label>
    ${phones.length ? `<ul class="hint">${phones.map((p) => `<li>${esc(p.name)}, paired ${esc(when(p.at))} <button type="button" class="btn btn-ghost sm" data-phone="forget" data-id="${esc(p.id)}">Forget</button></li>`).join("")}</ul>` : ""}
    ${v.problem ? `<p class="hint warn">${esc(v.problem)}</p>` : ""}
    ${v.files.length ? `<p class="hint">Filed since DAJ opened:</p><ul class="hint">${v.files.slice(0, 8).map((f) => `<li>${esc(f.filedAs || f.name)}${f.how === "filed" ? "" : ` (${esc(f.how)})`}${f.partial ? " (the phone stopped early)" : ""}</li>`).join("")}</ul>` : ""}`;

  async function draw() {
    const box = document.getElementById("phoneBox");
    const v = await api("/api/phone").catch(() => null);
    if (!box || !v) return;
    if (v.connected) phones = (await api("/api/phone/phones").catch(() => ({ phones }))).phones;
    box.innerHTML = v.connected ? connected(v) : v.home ? setUpAtHome() : setUp();
    if (note) box.insertAdjacentHTML("beforeend", `<p class="hint" role="status">${esc(note)}</p>`);
  }
  const DO = {
    app: async () => { const { yaml } = await post("app"); await copyText(yaml); return "Copied. Paste it on your server, then come back and type its address."; },
    serve: async () => { await copyText(SERVE); return "Copied."; },
    connect: async () => { await post("connect", { url: document.getElementById("phoneUrl").value }); return "Connected. Now add your phone."; },
    own: async () => { await post("connect", { url: document.getElementById("phoneOwnUrl").value, own: true }); return "It's on. Now add your phone."; },
    home: async () => { await post("connect", { url: location.origin, own: true }); code = await post("pair"); return ""; },
    pair: async () => { code = await post("pair"); return ""; },
    forget: async (b) => { if (!confirm("Forget this phone? It can't send anything until you pair it again. What it already sent stays.")) return note; await post("forget", { id: b.dataset.id }); return "Forgotten."; },
    collect: async () => { const v = await post("collect"); return v.problem ? "" : v.filed ? `Checked. ${v.filed} filed since DAJ opened.` : "Checked. Nothing new."; },
    off: async () => { await post("disconnect"); code = null; return "It's off. What your phones sent is still here, and it goes on when you turn it on again."; },
  };
  document.addEventListener("change", (e) => { if (e.target.id === "phoneCopy") post("copy", { on: e.target.checked }).catch(() => {}); });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("#phoneBox [data-phone]");
    if (!b || busy) return;
    const typed = Object.fromEntries(["phoneUrl", "phoneOwnUrl"].map((id) => [id, document.getElementById(id)?.value || ""]));
    const work = DO[b.dataset.phone](b);
    busy = b.dataset.phone; note = "";
    if (["connect", "own", "collect", "home"].includes(busy)) { b.disabled = true; b.textContent = busy === "collect" ? "Collecting…" : "Checking…"; }
    try { note = await work; } catch (err) { note = err.message; }
    busy = "";
    await draw();
    for (const [id, v] of Object.entries(typed)) { const el = document.getElementById(id); if (el) el.value = v; }
  });
  document.getElementById("phoneBoxDetails")?.addEventListener("toggle", (e) => { if (e.target.open) draw(); else code = null; });
})();
