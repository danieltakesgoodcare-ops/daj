// DAJ v0.1 checks. Run with: npm test  (needs DAJ running, and optionally a local model server)
// Usage: node test/run-tests.js [modelName]
const BASE = process.env.DAJ_URL || "http://127.0.0.1:4747";
const { isLocalUrl, insideWorkspace } = require("../server.js");
let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  - " + extra : ""}`); ok ? pass++ : fail++; };
const j = (p, o = {}) => fetch(BASE + p, { ...o, headers: { "Content-Type": "application/json", ...(o.headers || {}) } });

(async () => {
  // Pure checks
  check("localhost URL accepted", isLocalUrl("http://127.0.0.1:1234") && isLocalUrl("http://localhost:11434"));
  check("cloud URLs rejected", !isLocalUrl("https://api.openai.com") && !isLocalUrl("http://192.168.1.5:1234") && !isLocalUrl("http://127.0.0.1.evil.com"));
  check("path traversal blocked", insideWorkspace("/tmp/ws", "../etc/passwd") === null && insideWorkspace("/tmp/ws", "a/b.txt") !== null);

  const original = await (await j("/api/settings")).json();
  try {
    const r1 = await j("/api/settings", { method: "PUT", body: JSON.stringify({ serverUrl: "https://api.openai.com" }) });
    check("server refuses to save a cloud model URL", r1.status === 400);

    const r2 = await fetch(BASE + "/api/settings", { headers: { Origin: "https://evil.example" } });
    check("other websites blocked from DAJ API", r2.status === 403);

    const st = await (await j("/api/status")).json();
    check("status reports runtime and models", typeof st.ok === "boolean" && Array.isArray(st.models), `${st.runtime || "none"}: ${st.models.join(", ")}`);

    const model = process.argv[2] || st.models[0];
    if (st.ok && model) {
      const r3 = await j("/api/chat", { method: "POST", body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply with the single word: ready" }] }) });
      const text = await r3.text();
      check("real answer streamed from local model", r3.ok && text.trim().length > 0, `${model} said: ${text.trim().slice(0, 60)}`);
    } else {
      console.log("SKIP  real model answer (no local model running)");
    }

    // Point at a dead local port: nothing must be sent anywhere else.
    await j("/api/settings", { method: "PUT", body: JSON.stringify({ serverUrl: "http://127.0.0.1:9" }) });
    const r4 = await j("/api/chat", { method: "POST", body: JSON.stringify({ model: "x", messages: [{ role: "user", content: "hi" }] }) });
    const b4 = await r4.json().catch(() => ({}));
    check("no cloud fallback when local server is down", r4.status === 502, b4.error);
  } finally {
    await j("/api/settings", { method: "PUT", body: JSON.stringify(original) });
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
