// Online models: optional, and off until the user adds their own key. Only chat can use them, and only for messages
// sent while one is picked. Everything else in DAJ (sorting, photos, reviews, chat names) keeps using the local AI.
"use strict";
const fsp = require("fs/promises");

// Every service here speaks the same "chat completions" language, so one key is all DAJ needs for each.
// only: which of the service's models are for chat. fixed: services that don't list their models.
const PROVIDERS = {
  groq: { name: "Groq", base: "https://api.groq.com/openai/v1", check: "/models", limit: 200 },
  openrouter: { name: "OpenRouter", base: "https://openrouter.ai/api/v1", check: "/key", limit: 40 },
  openai: { name: "OpenAI (ChatGPT)", base: "https://api.openai.com/v1", check: "/models", limit: 100, only: /^(gpt-[45]|o\d|chatgpt-)/, skip: /realtime|transcribe|search|instruct|codex|-pro\b|audio|image|tts/ },
  anthropic: { name: "Anthropic (Claude)", base: "https://api.anthropic.com/v1", check: "/models", limit: 100, only: /^claude-/, maxTokens: 8000 },
  gemini: { name: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta/openai", check: "/models", limit: 100, only: /^gemini-/, skip: /embedding|image|tts|live|native-audio|computer-use/ },
  perplexity: { name: "Perplexity", base: "https://api.perplexity.ai", limit: 50, fixed: ["sonar", "sonar-pro", "sonar-reasoning-pro", "sonar-deep-research"] },
  mistral: { name: "Mistral", base: "https://api.mistral.ai/v1", check: "/models", limit: 100, skip: /embed|moderation|ocr|voxtral|codestral-embed/ },
  deepseek: { name: "DeepSeek", base: "https://api.deepseek.com", check: "/models", limit: 100 },
  xai: { name: "xAI (Grok)", base: "https://api.x.ai/v1", check: "/models", limit: 100, only: /^grok-/, skip: /image|vision-beta/ },
};
const MAX_LIMIT = 1000;
const PREFIX = "online:";
const NOT_CHAT = /whisper|orpheus|guard|tts|embed|compound|toolcall|image|audio|lyria/i;
const BIG_NAMES = /^(openai|anthropic|google|meta|meta-llama|mistralai|deepseek|qwen|x-ai|moonshotai|z-ai|nvidia|perplexity)\//;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const today = () => new Date().toLocaleDateString("en-CA");

/** `lock` hides keys with Windows' own protection: { lock(text), unlock(text) }. Without it, online models stay off. */
function createOnline({ file, lock, bases = {} }) {
  let saved = null;
  let queue = Promise.resolve();
  const lists = new Map();

  async function load() {
    if (!saved) saved = await fsp.readFile(file, "utf8").then(JSON.parse).catch(() => ({}));
    return saved;
  }
  /** Change one provider's saved details, one change at a time. */
  function change(id, edit) {
    const job = queue.then(async () => {
      const next = structuredClone(await load());
      const result = edit(next);
      await fsp.writeFile(`${file}.tmp`, JSON.stringify(next, null, 2), "utf8");
      await fsp.rename(`${file}.tmp`, file);
      saved = next;
      return result;
    });
    queue = job.catch(() => {});
    return job;
  }
  function provider(id) {
    if (!Object.hasOwn(PROVIDERS, id)) throw fail("DAJ doesn't know that service.");
    return { ...PROVIDERS[id], base: bases[id] || PROVIDERS[id].base };
  }
  const used = (entry) => (entry.day === today() ? entry.used : 0);

  function explain(p, status, said = "") {
    // Google Gemini and xAI answer a wrong key with 400 or 403 instead of 401; their message names the key.
    if (status === 401 || ((status === 400 || status === 403) && /api[ _-]?key|incorrect key|invalid key|unauthenticated/i.test(said))) return `${p.name} didn't accept your key. Check it in Settings and privacy.`;
    if (status === 402) return `${p.name} says this model needs credit on your account.`;
    if (status === 413) return `That's too long for this model on ${p.name}. Attach less, or start a new chat.`;
    if (status === 429) return `${p.name} says you've reached its limit. Wait a minute or try tomorrow, or switch to the AI on your computer.`;
    return `${p.name} couldn't answer (error ${status}). Try another model.`;
  }
  /** Keys only ever go to the service they belong to, so a redirect counts as a failure. */
  async function ask(p, key, route, options = {}) {
    let r;
    try {
      r = await fetch(p.base + route, { redirect: "error", signal: AbortSignal.timeout(15000), ...options, headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(p.name.startsWith("Anthropic") ? { "x-api-key": key, "anthropic-version": "2023-06-01" } : {}) } });
    } catch (err) {
      if (options.signal?.aborted) throw err;
      throw fail(`DAJ couldn't reach ${p.name}. Check your internet connection.`, 502);
    }
    if (!r.ok) {
      const said = await r.text().then((t) => t.slice(0, 2000), () => "");
      throw Object.assign(fail(explain(p, r.status, said), 502), { upstream: r.status });
    }
    return r;
  }

  async function models(id, entry) {
    const p = provider(id);
    const recent = lists.get(id);
    if (recent && recent.paid === !!entry.paid && Date.now() - recent.at < 10 * 60000) return recent.models;
    if (p.fixed) return p.fixed;
    const { data = [] } = await (await ask(p, lock.unlock(entry.key), "/models")).json();
    const found = data.map((m) => (typeof m.id === "string" ? { ...m, id: m.id.replace(/^models\//, "") } : m))
      .filter((m) => typeof m.id === "string" && !NOT_CHAT.test(m.id) && m.active !== false && (m.architecture?.output_modalities || ["text"]).includes("text") && (!p.only || p.only.test(m.id)) && !(p.skip && p.skip.test(m.id)));
    // OpenRouter also sells models. Those stay hidden unless the user asks for them.
    const list = (id !== "openrouter" ? found : found.filter((m) => m.id.endsWith(":free") || (entry.paid && BIG_NAMES.test(m.id)))).map((m) => m.id).sort();
    lists.set(id, { at: Date.now(), paid: !!entry.paid, models: list });
    return list;
  }

  /** What the page shows. Keys never leave this file. */
  async function view() {
    const all = await load();
    return {
      available: !!lock,
      providers: await Promise.all(Object.keys(PROVIDERS).map(async (id) => {
        const entry = all[id];
        const base = { id, name: PROVIDERS[id].name, connected: !!entry && !!lock };
        if (!base.connected) return base;
        const r = { ...base, limit: entry.limit, used: used(entry), paid: !!entry.paid, models: [], problem: "" };
        try { r.models = (await models(id, entry)).map((m) => `${PREFIX}${id}:${m}`); } catch (err) { r.problem = err.message; }
        return r;
      })),
    };
  }

  async function connect(id, key) {
    const p = provider(id);
    if (!lock) throw fail("Online models need the DAJ app on a computer that can protect your key.");
    key = String(key || "").trim();
    if (!/^[\x21-\x7e]{16,400}$/.test(key)) throw fail("That doesn't look like a key. Copy it again and paste the whole thing.");
    if (p.check) await ask(p, key, p.check);
    else await ask(p, key, "/chat/completions", { method: "POST", body: JSON.stringify({ model: p.fixed[0], messages: [{ role: "user", content: "Hi" }], max_tokens: 1 }) }); // a tiny test message
    lists.delete(id);
    await change(id, (all) => { all[id] = { limit: p.limit, used: 0, day: "", paid: false, ...all[id], key: lock.lock(key) }; });
    return view();
  }
  async function update(id, { limit, paid }) {
    provider(id);
    if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1 && limit <= MAX_LIMIT)) throw fail(`The daily limit must be a number from 1 to ${MAX_LIMIT}.`);
    await change(id, (all) => {
      if (!all[id]) throw fail("Add a key first.");
      if (limit !== undefined) all[id].limit = limit;
      if (typeof paid === "boolean") all[id].paid = paid;
    });
    return view();
  }
  async function remove(id) {
    provider(id);
    lists.delete(id);
    await change(id, (all) => { delete all[id]; });
    return view();
  }

  const isOnline = (model) => typeof model === "string" && model.startsWith(PREFIX);

  /** Send one chat request. Returns the service's streaming reply. */
  async function chat(model, messages, signal) {
    const [, id, name] = /^online:([a-z]+):(.+)$/.exec(model) || [];
    const p = provider(id);
    const entry = (await load())[id];
    if (!entry || !lock) throw fail(`Add your ${p.name} key in Settings and privacy first.`);
    if (!(await models(id, entry)).includes(name)) throw fail("That online model isn't available right now. Pick another one.");
    await change(id, (all) => {
      const e = all[id];
      if (!e) throw fail(`Add your ${p.name} key in Settings and privacy first.`);
      if (used(e) >= e.limit) throw fail(`You've used all ${e.limit} of today's ${p.name} messages. You can switch to the AI on your computer, or change the limit in Settings and privacy.`, 429);
      e.used = used(e) + 1;
      e.day = today();
    });
    const body = { model: name, messages, stream: true };
    if (id === "openrouter" && !name.endsWith(":free")) body.max_tokens = 8000; // keeps one answer from costing a lot
    if (p.maxTokens) body.max_tokens = p.maxTokens; // Anthropic needs a limit on each answer
    return ask(p, lock.unlock(entry.key), "/chat/completions", { method: "POST", body: JSON.stringify(body), signal });
  }

  return { view, connect, update, remove, chat, isOnline };
}

module.exports = { createOnline };
