// Online model checks against a pretend service on this computer. No real service or key is used.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createOnline } = require("../online");

const KEY = "pretend-key-for-tests-only";
const lock = { lock: (s) => Buffer.from(s).reverse().toString("base64"), unlock: (s) => Buffer.from(s, "base64").reverse().toString() };

async function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-online-"));
  const s = { asked: [], status: 200 };
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; }).on("end", () => {
      s.asked.push({ url: req.url, key: req.headers.authorization, body: body && JSON.parse(body) });
      if (s.redirect) return res.writeHead(302, { Location: s.redirect }).end();
      const code = req.headers.authorization !== `Bearer ${KEY}` ? 401 : req.url.endsWith("completions") ? s.status : 200;
      res.writeHead(code, { "Content-Type": "application/json" });
      if (req.url.endsWith("/models")) return res.end(JSON.stringify({ data: ["openai/gpt-oss-120b", "whisper-large-v3", "google/gemma:free", "anthropic/claude", "tiny/unknown"].map((id) => ({ id })) }));
      res.end("data: {}\n\n");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const file = path.join(dir, "online.json");
  const make = () => createOnline({ file, lock, bases: { groq: `${base}/groq`, openrouter: `${base}/openrouter` }, ...options });
  return { s, file, base, make, online: make() };
}
const of = (view, id) => view.providers.find((p) => p.id === id);
const GPT = "online:groq:openai/gpt-oss-120b";

test("nothing goes online until a key is added", async (t) => {
  const { s, online } = await setup(t);
  assert.ok((await online.view()).providers.every((p) => !p.connected));
  await assert.rejects(online.chat(GPT, []), /Add your Groq key/);
  assert.equal(s.asked.length, 0);
});

test("a key is checked, saved locked, and never shown again", async (t) => {
  const { online, file, make } = await setup(t);
  await assert.rejects(online.connect("groq", "wrong-key-wrong-key"), /didn't accept/);
  await assert.rejects(online.connect("groq", "short"), /doesn't look like a key/);
  await assert.rejects(online.connect("__proto__", KEY), /doesn't know/);
  const view = await online.connect("groq", ` ${KEY}\n`);
  assert.deepEqual(of(view, "groq").models.includes(GPT), true);
  assert.ok(!of(view, "groq").models.some((m) => /whisper/.test(m)));
  assert.ok(!JSON.stringify(view).includes(KEY) && !fs.readFileSync(file, "utf8").includes(KEY));
  assert.equal(of(await make().view(), "groq").connected, true); // still there next time
  assert.equal(of(await online.remove("groq"), "groq").connected, false);
  assert.ok(!fs.readFileSync(file, "utf8").includes("key"));
});

test("the daily limit stops messages, even several at once", async (t) => {
  const { s, online, file, make } = await setup(t);
  await online.connect("groq", KEY);
  await online.update("groq", { limit: 3 });
  for (const limit of [0, 1001, 2.5, "5"]) await assert.rejects(online.update("groq", { limit }), /1 to 1000/);
  const results = await Promise.allSettled(Array.from({ length: 5 }, () => online.chat(GPT, [{ role: "user", content: "hi" }])));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 3);
  assert.match(results.find((r) => r.status === "rejected").reason.message, /all 3 of today's/);
  assert.equal(s.asked.filter((a) => a.url.endsWith("completions")).length, 3);
  assert.equal(of(await make().view(), "groq").used, 3); // closing DAJ doesn't reset it
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  saved.groq.day = "2020-01-01";
  fs.writeFileSync(file, JSON.stringify(saved));
  assert.equal(of(await make().view(), "groq").used, 0); // a new day does
});

test("paid models stay out of reach unless the user turns them on", async (t) => {
  const { s, online } = await setup(t);
  const paid = "online:openrouter:anthropic/claude";
  assert.deepEqual(of(await online.connect("openrouter", KEY), "openrouter").models, ["online:openrouter:google/gemma:free"]);
  await assert.rejects(online.chat(paid, []), /isn't available/);
  assert.ok(of(await online.update("openrouter", { paid: true }), "openrouter").models.includes(paid));
  await online.chat(paid, []);
  assert.equal(s.asked.at(-1).body.max_tokens, 8000);
  await online.update("openrouter", { paid: false });
  await assert.rejects(online.chat(paid, []), /isn't available/);
});

test("problems are explained, and a key never follows a redirect", async (t) => {
  const { s, online, base } = await setup(t);
  await online.connect("groq", KEY);
  for (const [status, words] of [[429, /reached its limit/], [413, /too long/], [402, /needs credit/], [500, /error 500/]]) {
    s.status = status;
    await assert.rejects(online.chat(GPT, []), words);
  }
  s.redirect = `${base}/elsewhere`;
  await assert.rejects(online.chat(GPT, []), /couldn't reach/);
  assert.ok(!s.asked.some((a) => a.url.includes("elsewhere")));
});

test("without a safe place for keys, online models can't be turned on", async (t) => {
  const { online, s } = await setup(t, { lock: null });
  await assert.rejects(online.connect("groq", KEY), /need the DAJ app/);
  assert.equal(s.asked.length, 0);
});

test("OpenAI, Anthropic, Gemini and Perplexity keys work the same way, showing only chat models", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-online-"));
  const asked = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; }).on("end", () => {
      asked.push({ url: req.url, key: req.headers.authorization, xkey: req.headers["x-api-key"], body: body && JSON.parse(body) });
      res.writeHead(req.headers.authorization === `Bearer ${KEY}` ? 200 : 401, { "Content-Type": "application/json" });
      const lists = {
        "/openai/models": ["gpt-5", "gpt-4o-realtime-preview", "dall-e-3", "o4-mini", "text-embedding-3-small", "whisper-1"],
        "/anthropic/models": ["claude-sonnet-4-5", "claude-haiku-4-5"],
        "/gemini/models": ["models/gemini-2.5-flash", "models/gemini-embedding-001", "models/imagen-4.0"],
      };
      if (lists[req.url]) return res.end(JSON.stringify({ data: lists[req.url].map((id) => ({ id })) }));
      res.end("data: {}\n\n");
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const online = createOnline({ file: path.join(dir, "online.json"), lock, bases: Object.fromEntries(["openai", "anthropic", "gemini", "perplexity"].map((id) => [id, `${base}/${id}`])) });
  for (const id of ["openai", "anthropic", "gemini", "perplexity"]) await online.connect(id, KEY);
  const v = await online.view();
  assert.deepEqual(of(v, "openai").models, ["online:openai:gpt-5", "online:openai:o4-mini"]);
  assert.deepEqual(of(v, "anthropic").models, ["online:anthropic:claude-haiku-4-5", "online:anthropic:claude-sonnet-4-5"]);
  assert.deepEqual(of(v, "gemini").models, ["online:gemini:gemini-2.5-flash"]);
  assert.ok(of(v, "perplexity").models.includes("online:perplexity:sonar"));
  assert.equal(asked.find((a) => a.url === "/perplexity/chat/completions").body.max_tokens, 1, "Perplexity's key is checked with one tiny message");
  assert.equal(asked.find((a) => a.url === "/anthropic/models").xkey, KEY);
  await online.chat("online:anthropic:claude-sonnet-4-5", [{ role: "user", content: "hi" }]);
  assert.equal(asked.at(-1).body.max_tokens, 8000);
  await online.chat("online:openai:gpt-5", [{ role: "user", content: "hi" }]);
  assert.equal(asked.at(-1).body.max_tokens, undefined);
});

test("a wrong key is called a wrong key even when Gemini or xAI answer 400", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-online-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const server = http.createServer((req, res) => {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify(req.url.startsWith("/gemini") ? { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } } : req.url.startsWith("/xai") ? { code: "Client specified an invalid argument", error: "Incorrect API key provided: te***23." } : { error: { message: "Bad model" } }));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const online = createOnline({ file: path.join(dir, "online.json"), lock: { lock: (x) => `L${x}`, unlock: (x) => x.slice(1) }, bases: { gemini: `${base}/gemini`, xai: `${base}/xai`, mistral: `${base}/mistral` } });
  await assert.rejects(online.connect("gemini", "test-not-a-real-key-123"), /didn't accept your key/);
  await assert.rejects(online.connect("xai", "test-not-a-real-key-123"), /didn't accept your key/);
  await assert.rejects(online.connect("mistral", "test-not-a-real-key-123"), /couldn't answer \(error 400\)/);
});
