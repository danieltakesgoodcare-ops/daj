// Settings > Phone: connect DAJ to the phone box, see what it filed, and get the link that pairs the phone.
// The collecting itself is pickup.js, on this computer.
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const post = (route, body = {}) => api(route, { method: "POST", body: JSON.stringify(body) });
  const when = (t) => (t ? new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  let note = "";
  let busy = false;

  async function draw() {
    const box = document.getElementById("phoneBox");
    if (!box) return;
    const v = await api("/api/phone").catch(() => null);
    if (!v) { box.innerHTML = ""; return; }
    box.innerHTML = v.connected
      ? `<p class="hint">Connected to <b>${esc(v.url)}</b>. While DAJ is open, it collects new scans and recordings every minute, files them in their class and writes lectures down.${v.lastAt ? ` Last checked ${esc(when(v.lastAt))}.` : ""}</p>
        ${v.phoneLink ? `<p class="hint">To pair a phone, open this link on it, then choose <b>Add to Home Screen</b>:</p><p><input id="phonePairLink" type="text" readonly value="${esc(v.phoneLink)}" aria-label="Pairing link" /> <button type="button" class="btn btn-ghost sm" data-phone-copy>Copy</button></p>` : ""}
        <div class="dialog-row"><button type="button" class="btn btn-outline sm" data-phone-collect ${busy ? "disabled" : ""}>${busy ? "Collecting…" : "Collect now"}</button><button type="button" class="btn btn-ghost sm" data-phone-off>Disconnect</button></div>
        ${v.problem ? `<p class="hint warn">${esc(v.problem)}</p>` : ""}
        ${v.files.length ? `<ul class="hint">${v.files.slice(0, 8).map((f) => `<li>${esc(f.name)}: ${esc(f.how)}${f.partial ? " (the phone stopped early)" : ""}</li>`).join("")}</ul>` : ""}`
      : `<p class="hint">Scan pages and record lectures on your phone with the laptop closed. The phone sends them to the DAJ phone box on your home server, and DAJ files them here the next time it's open. Paste the box's address and DAJ's key, which the box shows with <code>node phone/server.js --keys</code>. Add the phone's key too, so DAJ can show you the pairing link.</p>
        <label class="field">Box address <input id="phoneUrl" type="text" placeholder="https://your-server.your-tailnet.ts.net:8790" autocomplete="off" /></label>
        <label class="field">DAJ key <input id="phoneDajKey" type="password" autocomplete="off" /></label>
        <label class="field">Phone key (optional) <input id="phoneKey" type="password" autocomplete="off" /></label>
        <button type="button" class="btn btn-outline sm" data-phone-connect ${busy ? "disabled" : ""}>${busy ? "Checking…" : "Connect"}</button>`;
    if (note) box.insertAdjacentHTML("beforeend", `<p class="hint" role="status">${esc(note)}</p>`);
  }

  document.addEventListener("click", async (e) => {
    if (!e.target.closest("#phoneBox")) return;
    if (e.target.closest("[data-phone-connect]")) {
      busy = true; note = ""; await draw();
      try {
        await post("/api/phone/connect", { url: document.getElementById("phoneUrl").value, key: document.getElementById("phoneDajKey").value, phoneKey: document.getElementById("phoneKey").value });
        note = "Connected. Your classes are now on the phone page.";
      } catch (err) { note = err.message; }
      busy = false; return draw();
    }
    if (e.target.closest("[data-phone-collect]")) {
      busy = true; await draw();
      try { const v = await post("/api/phone/collect"); note = v.problem ? "" : `Checked. ${v.filed ? `${v.filed} filed since DAJ opened.` : "Nothing new."}`; } catch (err) { note = err.message; }
      busy = false; return draw();
    }
    if (e.target.closest("[data-phone-off]")) {
      await post("/api/phone/disconnect").catch((err) => { note = err.message; });
      note = "Disconnected. The box keeps anything DAJ hasn't collected.";
      return draw();
    }
    if (e.target.closest("[data-phone-copy]")) {
      const input = document.getElementById("phonePairLink");
      await navigator.clipboard.writeText(input.value).catch(() => { input.select(); document.execCommand("copy"); });
      note = "Copied. Send it to your phone only.";
      return draw();
    }
  });
  const details = document.getElementById("phoneBoxDetails");
  if (details) details.addEventListener("toggle", () => { if (details.open) draw(); });
})();
