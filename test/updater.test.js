"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createUpdater, compare } = require("../updater");

const ENGINES = "electron-1 llama-1";
const zipBytes = Buffer.from("pretend zip");
const sum = (b) => crypto.createHash("sha256").update(b).digest("hex");

/** A pretend GitHub: the latest release, its update.json, and the app zip. */
function github({ version = "0.3.0", engines = ENGINES, sha = sum(zipBytes), withManifest = true } = {}) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    const json = (v) => ({ ok: true, status: 200, json: async () => v });
    if (url.endsWith("/releases/latest")) return json({ tag_name: `v${version}`, html_url: "https://example.test/release", assets: [
      ...(withManifest ? [{ name: "update.json", browser_download_url: "https://example.test/update.json" }] : []),
      { name: `DAJ-${version}-app.zip`, browser_download_url: "https://example.test/app.zip" },
    ] });
    if (url.endsWith("/update.json")) return json({ version, engines, windows: { name: `DAJ-${version}-app.zip`, sha256: sha } });
    if (url.endsWith("/app.zip")) return { ok: true, status: 200, body: (async function* () { yield zipBytes; })() };
    return { ok: false, status: 404 };
  };
  return { fetch, asked };
}

function setup(t, gh, current = "0.2.4") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const appDir = path.join(dir, "resources", "app");
  fs.mkdirSync(appDir, { recursive: true });
  fs.writeFileSync(path.join(appDir, "package.json"), JSON.stringify({ version: current }));
  const spawned = [];
  const updater = createUpdater({
    current, engines: ENGINES, appDir, dataDir: path.join(dir, "data"), platform: "windows", exe: "DAJ.exe", pid: 1, fetch: gh.fetch,
    spawn: (...args) => { spawned.push(args); return { unref() {} }; },
    // Stands in for tar: "unpacks" by writing the new version's package.json.
    unzip: async (zip, to) => { assert.deepEqual(fs.readFileSync(zip), zipBytes); fs.writeFileSync(path.join(to, "package.json"), JSON.stringify({ version: "0.3.0" })); },
  });
  return { dir, appDir, updater, spawned };
}

test("versions compare by number", () => {
  assert.equal(compare("0.2.10", "0.2.9"), 1);
  assert.equal(compare("v0.3.0", "0.3.0"), 0);
  assert.equal(compare("0.2.4", "0.3"), -1);
});

test("a newer version is downloaded, checked, unpacked, and put in when DAJ closes", async (t) => {
  const { appDir, updater, spawned } = setup(t, github());
  const v = await updater.check();
  assert.equal(v.status, "ready");
  assert.equal(v.ready, "0.3.0");
  assert.equal(JSON.parse(fs.readFileSync(path.join(`${appDir}-next`, "package.json"))).version, "0.3.0");
  assert.equal(JSON.parse(fs.readFileSync(path.join(appDir, "package.json"))).version, "0.2.4", "the running copy isn't touched yet");
  assert.equal(updater.install({ restart: true }), true);
  assert.equal(spawned.length, 1);
  const line = spawned[0][1].join(" ");
  assert.match(line, /start "" \/b powershell\.exe .*-EncodedCommand /);
  const script = Buffer.from(line.split("-EncodedCommand ")[1], "base64").toString("utf16le");
  assert.match(script, /Rename-Item[\s\S]*app-next[\s\S]*Start-Process 'DAJ.exe'/);
  assert.equal(updater.install(), false, "it only goes in once");
});

test("nothing happens when DAJ is up to date", async (t) => {
  const gh = github({ version: "0.2.4" });
  const { updater } = setup(t, gh);
  assert.equal((await updater.check()).status, "current");
  assert.equal(gh.asked.length, 1, "only the release was asked about");
  assert.equal(updater.install(), false);
});

test("a download that doesn't match its checksum is thrown away", async (t) => {
  const { dir, updater } = setup(t, github({ sha: "0".repeat(64) }));
  const v = await updater.check();
  assert.equal(v.status, "error");
  assert.match(v.error, /checksum/);
  assert.deepEqual(fs.readdirSync(path.join(dir, "data", "updates")), []);
});

test("new AI programs, or a release without update.json, need the full download", async (t) => {
  assert.equal((await setup(t, github({ engines: "electron-2 llama-1" })).updater.check()).status, "full");
  const v = await setup(t, github({ withManifest: false })).updater.check();
  assert.equal(v.status, "full");
  assert.equal(v.page, "https://example.test/release");
});
