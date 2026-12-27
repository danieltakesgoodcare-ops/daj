// Keeps an installed DAJ up to date by itself.
// Every few hours DAJ asks GitHub whether there's a newer version. If there is, it downloads only DAJ's own code
// (a few megabytes), checks it against the checksum posted with the release, and unpacks it next to the app.
// The new version goes in when DAJ closes, or right away if you click Restart. Your data folder is never touched.
// When a release also changes the AI engines, DAJ can't update in place; it tells you to get the full download instead.
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");
const { spawn: realSpawn, execFile } = require("node:child_process");

const REPO = "danieltakesgoodcare-ops/daj";
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const PAGE = `https://github.com/${REPO}/releases/latest`;
const EVERY = 6 * 60 * 60 * 1000;

/** 1 if a is newer than b, -1 if older, 0 if the same. "0.2.10" is newer than "0.2.9". */
function compare(a, b) {
  const pa = String(a).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  return 0;
}

/**
 * current: this version. engines: this build's engines tag (package.json "dajEngines"). appDir: the folder DAJ's code runs from.
 * dataDir: DAJ's data folder. platform: "windows", "mac" or "linux". exe and pid: to restart DAJ after the swap.
 * On Linux the installed DAJ (AppImage or .deb) can't be changed, so appDir is a folder in DAJ's data folder instead.
 * It doesn't exist until the first update, and pickCode below decides at startup whether to run it.
 */
function createUpdater({ current, engines, appDir, dataDir, platform, exe, pid = process.pid, fetch = globalThis.fetch, spawn = realSpawn, unzip, log = () => {}, onChange = () => {} }) {
  const dir = path.join(dataDir, "updates");
  const next = `${appDir}-next`;
  const state = { checked: "", latest: "", ready: "", status: "", error: "", full: false, page: PAGE, busy: false };
  const set = (patch) => { Object.assign(state, patch); onChange(view()); };
  const view = () => ({ current, latest: state.latest, ready: state.ready, status: state.status, error: state.error, full: state.full, page: state.page, checked: state.checked });

  const getJson = async (url) => {
    const res = await fetch(url, { headers: { "User-Agent": "DAJ-updater", Accept: "application/vnd.github+json" } });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}.`);
    return res.json();
  };
  const sha256 = (file) => new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    fs.createReadStream(file).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
  });
  const defaultUnzip = (zip, to) => new Promise((resolve, reject) => {
    // Windows 10 and later, and every Mac, come with tar, which unpacks zip files. Linux has tar too; its update is a .tar.gz.
    const tar = process.platform === "win32" ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : process.platform === "darwin" ? "/usr/bin/tar" : "tar";
    execFile(tar, ["-x", "-f", zip, "-C", to], (err) => (err ? reject(new Error("Couldn't unpack the update.")) : resolve()));
  });

  /** Ask GitHub for the newest release. Downloads and unpacks it when it's an in-place update. */
  async function check() {
    if (state.busy) return view();
    state.busy = true;
    try {
      const release = await getJson(LATEST);
      const latest = String(release.tag_name || "").replace(/^v/, "");
      state.checked = new Date().toISOString();
      state.page = release.html_url || PAGE;
      if (!latest || compare(latest, current) <= 0) { set({ latest, status: "current", error: "" }); return view(); }
      if (state.ready === latest) return view();
      const asset = (name) => (release.assets || []).find((a) => a.name === name);
      const info = asset("update.json");
      if (!info) { set({ latest, status: "full", full: true, error: "" }); return view(); }
      const manifest = await getJson(info.browser_download_url);
      const pkg = manifest[platform];
      // A different engines tag means the AI programs changed too: that needs the full download.
      if (!pkg || manifest.engines !== engines || !/^[\w.-]+\.(zip|tar\.gz)$/.test(pkg.name || "") || !/^[0-9a-f]{64}$/.test(pkg.sha256 || "")) { set({ latest, status: "full", full: true, error: "" }); return view(); }
      const zipAsset = asset(pkg.name);
      if (!zipAsset) throw new Error("The update's file is missing from the release.");
      set({ latest, status: "downloading", full: false, error: "" });
      await fsp.mkdir(dir, { recursive: true });
      const zip = path.join(dir, pkg.name);
      const res = await fetch(zipAsset.browser_download_url, { headers: { "User-Agent": "DAJ-updater" } });
      if (!res.ok || !res.body) throw new Error(`The download stopped (${res.status}).`);
      const part = `${zip}.part`;
      await pipeline(res.body, fs.createWriteStream(part)); // a full disk is an error to show, not a crash
      if ((await sha256(part)) !== pkg.sha256) { await fsp.rm(part, { force: true }); throw new Error("The download didn't match its checksum, so DAJ threw it away."); }
      await fsp.rename(part, zip);
      await fsp.rm(next, { recursive: true, force: true });
      await fsp.mkdir(next, { recursive: true });
      await (unzip || defaultUnzip)(zip, next);
      const unpacked = JSON.parse(await fsp.readFile(path.join(next, "package.json"), "utf8"));
      if (unpacked.version !== latest) throw new Error("The update holds a different version than expected.");
      await fsp.rm(zip, { force: true });
      log(`Update ${latest} is ready.`);
      set({ ready: latest, status: "ready" });
    } catch (err) {
      log(`Update check: ${err.message}`);
      set({ status: "error", error: err.message });
    } finally {
      state.busy = false;
    }
    return view();
  }

  /**
   * Put the unpacked update in place once DAJ has closed. A small helper waits for DAJ to exit,
   * moves the old code aside, moves the new code in, and (if restart) opens DAJ again.
   */
  function install({ restart = false } = {}) {
    if (!state.ready || !fs.existsSync(next)) return false;
    const old = `${appDir}-old`;
    if (platform === "windows") {
      const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
      const script = [
        `$p = ${Number(pid)}`,
        "while (Get-Process -Id $p -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 300 }",
        "Start-Sleep -Milliseconds 500",
        `if (Test-Path ${q(old)}) { Remove-Item -Recurse -Force ${q(old)} }`,
        `Rename-Item ${q(appDir)} ${q(path.basename(old))}`,
        // Without Stop, PowerShell doesn't count a failed rename as an error, and the old version below would be deleted.
        `try { Rename-Item ${q(next)} ${q(path.basename(appDir))} -ErrorAction Stop } catch { foreach ($i in 1..30) { if (Test-Path -LiteralPath ${q(appDir)}) { break }; Rename-Item ${q(old)} ${q(path.basename(appDir))}; Start-Sleep 1 } }`,
        `if (Test-Path -LiteralPath ${q(appDir)}) { Remove-Item -Recurse -Force ${q(old)} -ErrorAction SilentlyContinue }`,
        restart ? `Start-Process ${q(exe)}` : "",
      ].filter(Boolean).join("; ");
      // PowerShell started straight from DAJ never runs (detached) or is closed along with DAJ (attached), so the
      // helper is handed to Windows' command prompt, which starts it on its own. The script travels base64-encoded,
      // so nothing in a folder name (& ^ % and so on) can confuse the command prompt.
      const encoded = Buffer.from(script, "utf16le").toString("base64");
      spawn(process.env.ComSpec || "cmd.exe", ["/d", "/c", `start "" /b powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand ${encoded}`], { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true }).unref();
    } else if (platform === "linux") {
      const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
      // The first update has no earlier copy to move aside. If the new copy can't go in, the old one comes back.
      const script = [
        `while kill -0 ${Number(pid)} 2>/dev/null; do sleep 0.3; done`,
        `rm -rf ${q(old)}`,
        `if [ -e ${q(appDir)} ]; then mv ${q(appDir)} ${q(old)} || exit 1; fi`,
        `if mv ${q(next)} ${q(appDir)}; then rm -rf ${q(old)}; elif [ -e ${q(old)} ]; then mv ${q(old)} ${q(appDir)}; fi`,
        restart ? `nohup ${q(exe)} >/dev/null 2>&1 &` : "",
      ].filter(Boolean).join("; ");
      spawn("/bin/sh", ["-c", script], { detached: true, stdio: "ignore" }).unref();
    } else {
      const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
      const script = [
        `while kill -0 ${Number(pid)} 2>/dev/null; do sleep 0.3; done`,
        `rm -rf ${q(old)}`,
        `mv ${q(appDir)} ${q(old)} && (mv ${q(next)} ${q(appDir)} || mv ${q(old)} ${q(appDir)})`,
        `[ ! -e ${q(appDir)} ] || rm -rf ${q(old)}`,
        restart ? `open ${q(exe)}` : "",
      ].filter(Boolean).join("; ");
      spawn("/bin/sh", ["-c", script], { detached: true, stdio: "ignore" }).unref();
    }
    state.ready = "";
    return true;
  }

  let timer = null;
  return {
    view,
    check,
    install,
    /** Check now, then every few hours. */
    start(first = 60 * 1000) {
      if (timer) return;
      const run = () => check().catch(() => {});
      timer = setTimeout(function tick() { run(); timer = setTimeout(tick, EVERY); }, first);
      timer.unref?.();
    },
    stop() { clearTimeout(timer); timer = null; },
  };
}

/**
 * Linux only: which copy of DAJ's code to run. builtIn is the code inside the AppImage or .deb; updated is the copy
 * the updater keeps in DAJ's data folder. The updated copy runs only when it's newer and made for the same engines,
 * so installing a newer full download always wins over an older update.
 */
function pickCode(builtIn, updated) {
  const read = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")); } catch { return null; } };
  const mine = read(builtIn);
  const theirs = read(updated);
  if (!mine || !theirs || !fs.existsSync(path.join(updated, "main.js"))) return builtIn;
  return theirs.dajEngines === mine.dajEngines && compare(theirs.version, mine.version) > 0 ? updated : builtIn;
}

module.exports = { createUpdater, compare, pickCode };
