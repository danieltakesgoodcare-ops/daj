// Files other students shared are for looking at in DAJ. None gets into Strike Notes or another app, however its path is written.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");

test("a community file never leaves DAJ, a file of your own does", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-look-")), id = "0123456789ab", port = 20000 + Math.floor(Math.random() * 20000);
  fs.mkdirSync(path.join(dir, "shared", id, "files"), { recursive: true });
  fs.writeFileSync(path.join(dir, "shared", id, "files", "HW 1.pdf"), "%PDF-1.7 someone's homework");
  const made = path.join(dir, "Downloads", "DAJ"); fs.mkdirSync(made, { recursive: true }); fs.writeFileSync(path.join(made, "mine.pdf"), "%PDF-1.7 mine");
  const child = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), env: { ...process.env, DAJ_DATA: dir, DAJ_PORT: String(port), DAJ_COMMUNITY: "", USERPROFILE: dir, HOME: dir }, stdio: "ignore" });
  const gone = new Promise((r) => child.once("exit", r));
  t.after(async () => { child.kill(); await gone; fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const raw = (p, place) => fetch(`http://127.0.0.1:${port}/api/file/raw?path=${encodeURIComponent(p)}&place=${place}`);
  let up = false; for (let i = 0; i < 60 && !up; i++) { await new Promise((r) => setTimeout(r, 250)); up = await raw("x", "made").then(() => true, () => false); }
  assert.ok(up, "the server started");
  const own = await raw("mine.pdf", "made"); assert.equal(own.status, 200); assert.match(await own.text(), /mine/);
  for (const p of [`${id}/files/HW 1.pdf`, `./${id}/files/HW 1.pdf`, `${id}//files//HW 1.pdf`, `${id}\\files\\HW 1.pdf`, `x/../${id}/files/HW 1.pdf`, `${id}/./files/HW 1.pdf`, `${id.toUpperCase()}/FILES/hw 1.pdf`, `${id}/files./HW 1.pdf`]) {
    const r = await raw(p, "shared"), text = await r.text();
    assert.ok(r.status >= 400, `${p} was handed out`); assert.doesNotMatch(text, /homework/);
  }
});
