// Online models in Settings: add or remove a key and set a daily limit. Uses $, api, esc, state and renderStatus from app.js.
"use strict";

(() => {
  const box = $("onlineBox");
  const ABOUT = {
    groq: { link: "https://console.groq.com/keys", text: "Has a free plan. Runs open models such as OpenAI's gpt-oss. Groq says it doesn't keep your messages by default, except to fix problems or look into misuse." },
    openrouter: { link: "https://openrouter.ai/settings/keys", text: "One key for many companies' models. Some are free, with a small daily allowance. Free models may keep or learn from what you send, depending on your OpenRouter privacy settings." },
    openai: { link: "https://platform.openai.com/api-keys", text: "GPT models, the ones behind ChatGPT. Pay as you go: add credit on OpenAI's site first. A ChatGPT Plus subscription doesn't include this. OpenAI says it doesn't train on what you send this way." },
    anthropic: { link: "https://console.anthropic.com/settings/keys", text: "Claude models. Pay as you go: add credit on Anthropic's site first. A Claude Pro subscription doesn't include this. Anthropic says it doesn't train on what you send this way." },
    gemini: { link: "https://aistudio.google.com/apikey", text: "Google's Gemini models. Has a free plan with daily limits; on the free plan Google may use what you send to improve its products." },
    perplexity: { link: "https://www.perplexity.ai/account/api/keys", text: "Sonar models, which search the web and list their sources. Pay as you go, separate from a Perplexity Pro subscription. Connecting sends one tiny test message." },
    mistral: { link: "https://console.mistral.ai/api-keys", text: "Mistral's models, from France. Has a free plan with limits." },
    deepseek: { link: "https://platform.deepseek.com/api_keys", text: "DeepSeek's models, strong at math and step-by-step reasoning, and cheap. Pay as you go. Its servers are in China." },
    xai: { link: "https://console.x.ai", text: "xAI's Grok models. Pay as you go." },
  };
  let message = null;

  function draw() {
    const { available, providers } = state.onlineInfo;
    if (!available) { box.innerHTML = `<p class="hint">Online models need the DAJ app.</p>`; return; }
    box.innerHTML = `<p class="hint">Add a key from any of these, and its models show in the list at the top of the chat. Keys are kept locked on this computer and only go to their own company.</p>${providers.map((p) => `<div class="online-row" data-id="${p.id}">
      <b>${esc(p.name)}</b> ${p.connected ? `<span class="hint">Connected · ${p.used} of ${p.limit} messages used today</span>` : `<a href="${ABOUT[p.id].link}" target="_blank" rel="noopener">Get a key</a>`}
      <p class="hint">${esc(ABOUT[p.id].text)}</p>
      ${p.problem ? `<p class="warn">${esc(p.problem)}</p>` : ""}
      ${p.connected ? `<div class="online-controls"><label>Messages a day <input type="number" min="1" max="1000" value="${p.limit}" data-limit /></label>
        <button type="button" class="btn btn-outline sm" data-save>Save limit</button><button type="button" class="btn btn-ghost sm" data-remove>Remove key</button></div>
        ${p.id === "openrouter" ? `<label class="online-paid"><input type="checkbox" data-paid ${p.paid ? "checked" : ""} /> Also show paid models, such as Perplexity's Sonar (searches the web and lists its sources), GPT, Claude, and Gemini. These spend your OpenRouter credit.</label>` : ""}`
      : `<div class="folder-row"><input type="password" autocomplete="off" spellcheck="false" placeholder="Paste your ${esc(p.name)} key" aria-label="${esc(p.name)} key" data-key /><button type="button" class="btn btn-outline" data-connect>Connect</button></div>`}
    </div>`).join("")}<p class="${message?.error ? "warn" : "hint"}" role="status">${esc(message?.text || "")}</p>`;
  }
  async function act(route, body, text) {
    try {
      state.onlineInfo = await api(`/api/online/${route}`, { method: "POST", body: JSON.stringify(body) });
      message = { text };
    } catch (e) { message = { error: true, text: e.message }; }
    if (!onlineModels().includes(state.online)) state.online = "";
    draw();
    renderStatus();
  }

  box.addEventListener("click", (e) => {
    const row = e.target.closest("[data-id]");
    if (!row) return;
    const id = row.dataset.id;
    if (e.target.closest("[data-connect]")) act("connect", { id, key: row.querySelector("[data-key]").value }, "Connected. Pick an online model from the list at the top of the chat.");
    if (e.target.closest("[data-save]")) act("update", { id, limit: Number(row.querySelector("[data-limit]").value) }, "Limit saved.");
    if (e.target.closest("[data-remove]") && confirm("Remove this key from DAJ? To cancel the key itself, delete it on the service's website too.")) act("remove", { id }, "Key removed.");
  });
  box.addEventListener("change", (e) => {
    if (e.target.matches("[data-paid]")) act("update", { id: e.target.closest("[data-id]").dataset.id, paid: e.target.checked }, e.target.checked ? "Paid models are in the list now." : "Paid models are hidden.");
  });
  $("openSettings").addEventListener("click", async () => { message = null; await loadOnline(); draw(); });
})();
