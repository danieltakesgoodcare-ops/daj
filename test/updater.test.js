"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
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

test("on Windows the old version stays when the new one can't be moved in", { skip: process.platform !== "win32" }, async (t) => {
  const { appDir, updater, spawned } = setup(t, github());
  await updater.check();
  updater.install();
  const swap = () => {
    spawnSync("powershell.exe", ["-NoProfile", "-EncodedCommand", spawned[0][1].join(" ").split("-EncodedCommand ")[1]]);
    return JSON.parse(fs.readFileSync(path.join(appDir, "package.json"))).version;
  };
  const held = fs.openSync(path.join(`${appDir}-next`, "package.json"), "r"); // stands in for a virus scanner
  try { assert.equal(swap(), "0.2.4"); } finally { fs.closeSync(held); }
  assert.equal(swap(), "0.3.0", "once the file is free, the new version goes in");
});

for (const [refused, then] of [[99, "is kept"], [3, "comes back"]]) {
  test(`when Windows refuses to move the new version in and the old one back ${refused} times, the old one ${then}`, { skip: process.platform !== "win32" }, async (t) => {
    const { appDir, updater, spawned } = setup(t, github());
    await updater.check();
    updater.install();
    const script = Buffer.from(spawned[0][1].join(" ").split("-EncodedCommand ")[1], "base64").toString("utf16le");
    const windows = `$n = ${refused}; function Start-Sleep {}; function Rename-Item { if ($args[0] -like '*-next' -or ($args[0] -like '*-old' -and $global:n-- -gt 0)) { if ($args -contains 'Stop') { throw 'held' }; return }; Microsoft.PowerShell.Management\\Rename-Item $args[0] $args[1] }; `;
    spawnSync("powershell.exe", ["-NoProfile", "-EncodedCommand", Buffer.from(windows + script, "utf16le").toString("base64")]);
    assert.equal(JSON.parse(fs.readFileSync(path.join(refused > 30 ? `${appDir}-old` : appDir, "package.json"))).version, "0.2.4");
  });
}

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

test("a download that can't be saved is an error to show, not a crash", async (t) => {
  const { dir, updater } = setup(t, github());
  fs.mkdirSync(path.join(dir, "data", "updates", "DAJ-0.3.0-app.zip.part"), { recursive: true }); // stands in for a full disk
  const v = await updater.check();
  assert.equal(v.status, "error");
  assert.equal(updater.install(), false);
});

test("new AI programs, or a release without update.json, need the full download", async (t) => {
  assert.equal((await setup(t, github({ engines: "electron-2 llama-1" })).updater.check()).status, "full");
  const v = await setup(t, github({ withManifest: false })).updater.check();
  assert.equal(v.status, "full");
  assert.equal(v.page, "https://example.test/release");
});

test("Linux gets its own .tar.gz update, kept in DAJ's data folder, and the first one has nothing to move aside", async (t) => {
  const tgz = Buffer.from("pretend tar.gz");
  const fetch = async (url) => {
    const json = (v) => ({ ok: true, status: 200, json: async () => v });
    if (url.endsWith("/releases/latest")) return json({ tag_name: "v0.3.0", assets: [
      { name: "update.json", browser_download_url: "https://example.test/update.json" },
      { name: "DAJ-0.3.0-linux-app.tar.gz", browser_download_url: "https://example.test/linux.tar.gz" },
    ] });
    if (url.endsWith("/update.json")) return json({ version: "0.3.0", engines: ENGINES, windows: { name: "DAJ-0.3.0-app.zip", sha256: sum(zipBytes) }, linux: { name: "DAJ-0.3.0-linux-app.tar.gz", sha256: sum(tgz) } });
    if (url.endsWith("/linux.tar.gz")) return { ok: true, status: 200, body: (async function* () { yield tgz; })() };
    return { ok: false, status: 404 };
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-update-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const appDir = path.join(dir, "data", "app"); // doesn't exist yet
  const spawned = [];
  const updater = createUpdater({
    current: "0.2.4", engines: ENGINES, appDir, dataDir: path.join(dir, "data"), platform: "linux", exe: "/home/me/DAJ's.AppImage", pid: 7, fetch,
    spawn: (...args) => { spawned.push(args); return { unref() {} }; },
    unzip: async (file, to) => { assert.deepEqual(fs.readFileSync(file), tgz); assert.match(file, /linux-app\.tar\.gz$/); fs.writeFileSync(path.join(to, "package.json"), JSON.stringify({ version: "0.3.0" })); },
  });
  assert.equal((await updater.check()).status, "ready");
  assert.equal(updater.install({ restart: true }), true);
  const [shell, [, script]] = spawned[0];
  assert.equal(shell, "/bin/sh");
  assert.match(script, /kill -0 7/);
  assert.match(script, /if \[ -e '[^']*app' \]; then mv /, "the move aside only happens when there's an earlier copy");
  assert.match(script, /nohup '\/home\/me\/DAJ'\\''s\.AppImage' /, "it restarts the AppImage, quoted");
});

test("Linux runs the updated copy only when it's newer and made for the same engines", (t) => {
  const { pickCode } = require("../updater");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-pick-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const make = (name, pkg, main = true) => {
    const d = path.join(dir, name);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "package.json"), JSON.stringify(pkg));
    if (main) fs.writeFileSync(path.join(d, "main.js"), "");
    return d;
  };
  const builtIn = make("built-in", { version: "0.2.11", dajEngines: ENGINES });
  assert.equal(pickCode(builtIn, path.join(dir, "missing")), builtIn, "no update yet");
  assert.equal(pickCode(builtIn, make("newer", { version: "0.2.12", dajEngines: ENGINES })), path.join(dir, "newer"));
  assert.equal(pickCode(builtIn, make("older", { version: "0.2.10", dajEngines: ENGINES })), builtIn, "a newer full download wins");
  assert.equal(pickCode(builtIn, make("same", { version: "0.2.11", dajEngines: ENGINES })), builtIn);
  assert.equal(pickCode(builtIn, make("engines", { version: "0.3.0", dajEngines: "electron-2 llama-1" })), builtIn, "made for other AI programs");
  assert.equal(pickCode(builtIn, make("half", { version: "0.3.0", dajEngines: ENGINES }, false)), builtIn, "a half-unpacked copy is ignored");
});

test("every file DAJ needs is on the list of all three installers", () => {
  const root = path.join(__dirname, "..");
  const files = fs.readdirSync(root).filter((f) => /\.js(on)?$/.test(f));
  const needed = new Set(["main.js"]); // and every file whose name is written in one that is needed
  const folders = new Set(["public"]); // and every folder one of them loads code from, such as phone
  for (const f of needed) {
    const text = fs.readFileSync(path.join(root, f), "utf8");
    for (const [, folder] of text.matchAll(/require\("\.\/([\w-]+)\//g)) folders.add(folder);
    const words = new Set(text.match(/[\w-]+(\.js(on)?)?(?=["'`])/g));
    for (const file of files) if (words.has(file) || words.has(file.replace(/\.js$/, ""))) needed.add(file);
  }
  assert.ok(needed.size > 40, "it finds DAJ's files");
  for (const script of ["build-windows.ps1", "build-mac.sh", "build-linux.sh"]) {
    const line = fs.readFileSync(path.join(root, "tools", script), "utf8").split("\n").find((l) => /^for(each)? .*server\.js/.test(l)), list = line.match(/[\w-]+\.js(on)?/g);
    assert.deepEqual([...folders].filter((d) => !new RegExp(`[ '"]${d}['";) ]`).test(line)), [], `${script} misses a folder, so an installed DAJ would not start`);
    assert.deepEqual([...needed].filter((f) => !list.includes(f)), [], `${script} misses files, so an installed DAJ would not start`);
  }
});
