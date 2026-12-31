// The three build scripts name DAJ's files one by one. One that's forgotten there works here and breaks the installed app.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");

/** Every file of DAJ's own that the app loads, starting from what Electron and the workers open. */
function needed() {
  const seen = new Set(), todo = ["main.js", "preload.js", "server.js", "reader-worker.js", "simulate-worker.js"];
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    if (!file.endsWith(".js") || /^(vendor|public)\//.test(file)) continue;
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const [, name] of text.matchAll(/\brequire\("(\.{1,2}\/[^"]+)"\)/g)) {
      const at = path.join(path.dirname(file), name).replace(/\\/g, "/");
      const real = [at, `${at}.js`, `${at}/index.js`].find((f) => fs.existsSync(path.join(ROOT, f)) && fs.statSync(path.join(ROOT, f)).isFile());
      if (real) todo.push(real); // the others are optional parts that come with a build, such as DAJ's Google app ID
    }
  }
  return [...seen].map((f) => f.split("/")[0]);
}

test("every file DAJ loads is in the Windows, Mac and Linux builds", () => {
  const files = new Set(needed());
  assert.ok(files.size > 40 && files.has("phone-answers.js") && files.has("vendor"), "the search for them works");
  for (const script of ["build-windows.ps1", "build-mac.sh", "build-linux.sh"]) {
    const line = fs.readFileSync(path.join(ROOT, "tools", script), "utf8").split("\n").find((l) => /\bmain\.js\b.*\bserver\.js\b/.test(l));
    const has = new Set(line.match(/[\w.-]+/g));
    assert.deepEqual([...files].filter((f) => !has.has(f)), [], `${script} leaves these out`);
  }
});
