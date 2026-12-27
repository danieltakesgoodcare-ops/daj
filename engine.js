// DAJ's built-in AI: starts and stops the bundled llama.cpp server, which runs the models in DAJ's own folder.
// It listens on this computer only, works offline, and needs a random key that changes every time DAJ opens.
"use strict";
const fs = require("fs");
const net = require("net");
const path = require("path");
const crypto = require("crypto");
const { spawn, spawnSync } = require("child_process");

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

function createEngine({ exe, modelsDir, logFile }) {
  const key = crypto.randomBytes(24).toString("hex");
  let child = null;
  let url = "";
  let starting = null;
  let stopped = false;

  /** Installed models, smallest first, so the quickest one is the default. */
  const models = () => {
    const sizes = [];
    for (const name of fs.existsSync(modelsDir) ? fs.readdirSync(modelsDir) : []) {
      const dir = path.join(modelsDir, name);
      if (!fs.statSync(dir).isDirectory()) continue;
      const files = fs.readdirSync(dir).filter((f) => f.endsWith(".gguf"));
      const size = files.some((f) => !f.startsWith("mmproj")) && files.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0); // mmproj alone is only the part that sees pictures
      if (size) sizes.push({ name, size });
    }
    return sizes.sort((a, b) => a.size - b.size).map((m) => m.name);
  };

  async function launch() {
    if (!fs.existsSync(exe)) throw new Error("DAJ's AI engine is missing from its folder.");
    if (!models().length) throw new Error("DAJ's AI model isn't on this computer yet. Download it once on the Today page (3.3 GB). After that, DAJ works without internet.");
    const port = await freePort();
    const log = fs.openSync(logFile, "w");
    const proc = spawn(exe, [
      "--host", "127.0.0.1", "--port", String(port), "--models-dir", modelsDir, "--models-max", "1", "--offline", "--no-ui",
      "--ctx-size", "32768", "--parallel", "1", "--reasoning", "off", "--sleep-idle-seconds", "300", // frees the graphics card after 5 idle minutes
    ], { cwd: path.dirname(exe), windowsHide: true, stdio: ["ignore", log, log], env: { ...process.env, LLAMA_API_KEY: key } });
    fs.closeSync(log);
    let ended = false;
    const onEnd = () => { ended = true; if (child === proc) { child = null; url = ""; } };
    proc.once("exit", onEnd).once("error", onEnd);
    child = proc;
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 150 && !ended && !stopped; i++) {
      try {
        if ((await fetch(`${base}/health`, { signal: AbortSignal.timeout(1000) })).ok) { url = base; return; }
      } catch { /* not ready yet */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    kill();
    throw new Error("DAJ's AI engine didn't start.");
  }

  function kill() {
    const proc = child;
    child = null;
    url = "";
    if (!proc || proc.exitCode !== null || !proc.pid) return;
    // The engine runs each model in a second process, so end both.
    if (process.platform === "win32") spawnSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(proc.pid), "/T", "/F"], { windowsHide: true });
    else proc.kill();
  }

  return {
    models,
    dir: modelsDir,
    /** Stop the engine so the next question starts it again and finds newly added models. */
    reload() { if (!starting) kill(); },
    headers: { Authorization: `Bearer ${key}` },
    /** Start if needed (also after a crash) and return the address. */
    async ensure() {
      if (stopped) throw new Error("DAJ is closing.");
      if (url && child) return url;
      starting ||= launch().finally(() => { starting = null; });
      await starting;
      return url;
    },
    stop() { stopped = true; kill(); },
  };
}

module.exports = { createEngine };
