// A chat with a model in Ollama or LM Studio: answers start right away, and only the questions and models that need it think first.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("a chat doesn't let the model think in silence, unless the question or the model needs it", async (t) => {
  const asked = [];
  let stopped = false;
  const ai = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => { raw += d; }).on("end", () => {
      const body = JSON.parse(raw || "{}");
      asked.push(body);
      if (body.model === "ponders" && !body.reasoning_effort) { // argues with itself forever
        const more = setInterval(() => res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning: "But wait, the rules say something else. ".repeat(5) } }] })}\n\n`), 2);
        return res.on("close", () => { clearInterval(more); stopped = true; });
      }
      if (body.model === "old" && body.reasoning_effort) return res.writeHead(400).end("unknown field"); // some models don't accept it
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "Do this now" } }] })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  process.env.DAJ_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "daj-chat-"));
  fs.writeFileSync(path.join(process.env.DAJ_DATA, "settings.json"), JSON.stringify({ serverUrl: `http://127.0.0.1:${ai.address().port}` }));
  const { startServer, stopHelpers } = require("../server");
  const base = `http://127.0.0.1:${await startServer({ port: 0 })}`;
  t.after(() => { ai.close(); stopHelpers(); setTimeout(() => process.exit(), 100).unref(); });
  const chat = async (model, think) => {
    asked.length = 0;
    const r = await fetch(`${base}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, messages: [{ role: "user", content: "Where do I start?" }], think }) });
    assert.equal(await r.text(), "Do this now");
    return asked.map((b) => b.reasoning_effort);
  };
  assert.deepEqual(await chat("qwen3.5:4b"), ["none"]);
  assert.deepEqual(await chat("qwen3.5:4b", true), [undefined], "an engineering question still gets its thinking");
  assert.deepEqual(await chat("deepseek-r1:8b"), [undefined], "picked because it thinks");
  assert.deepEqual(await chat("old"), ["none", undefined], "asked again the plain way");
  assert.deepEqual(await chat("ponders", true), [undefined, "none"], "thinking that never ends is cut off, and the answer comes without it");
  assert.equal(stopped, true, "and the model isn't left thinking");
});
