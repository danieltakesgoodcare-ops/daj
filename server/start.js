// Runs first inside the container: gets the newest DAJ from GitHub, checks it against its published checksum, and starts it.
// Without internet the copy from last time runs. A folder mounted at /code is used as it is (for trying your own changes).
const fs = require("fs"), path = require("path"), crypto = require("crypto"), { spawnSync } = require("child_process");
const RELEASES = "https://github.com/danieltakesgoodcare-ops/daj/releases/", APP = "/data/app";
(async () => {
  let dir = "/code";
  if (!fs.existsSync("/code/homeserver.js")) {
    dir = APP;
    process.env.DAJ_UPDATE = "on";
    let have = "";
    try { have = JSON.parse(fs.readFileSync(path.join(APP, "package.json"), "utf8")).version; } catch { /* the first time */ }
    const update = async (from) => {
      const get = async (f) => { const r = await fetch(`${RELEASES}${from}/${f}`); if (!r.ok) throw new Error(`${f}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
      const { version, linux } = JSON.parse(await get("update.json"));
      if (version !== have) {
        console.log(`Getting DAJ ${version}`);
        const pack = await get(path.basename(linux.name));
        if (crypto.createHash("sha256").update(pack).digest("hex") !== linux.sha256) throw new Error("the download isn't the expected file");
        fs.rmSync(`${APP}-new`, { recursive: true, force: true });
        fs.mkdirSync(`${APP}-new`, { recursive: true });
        const { status, stderr } = spawnSync("tar", ["-xz", "-C", `${APP}-new`], { input: pack, maxBuffer: 1e8 });
        // Some shares don't let a program set file permissions. tar calls that a failure, but every file is there.
        if (status !== 0 && !(status === 2 && String(stderr).trim().split("\n").every((l) => /Cannot change mode to|Exiting with failure status/.test(l)))) throw new Error(`it couldn't be unpacked: ${String(stderr).slice(-300)}`);
        if (!fs.existsSync(`${APP}-new/homeserver.js`)) throw new Error(`DAJ ${version} can't run on a server yet`);
        fs.rmSync(`${APP}-old`, { recursive: true, force: true });
        if (have) fs.renameSync(APP, `${APP}-old`);
        fs.renameSync(`${APP}-new`, APP);
      }
    };
    try {
      // shortcut: 0.4.1 and older can't run on a server, so the preview fills in, but only when there's nothing here yet:
      // on a bad day at GitHub it would replace a newer DAJ. Take it out once 0.5.0 is released.
      await update("latest/download").catch((e) => { if (have) throw e; return update("download/home-server-preview"); });
    } catch (e) { console.log(`No update: ${e.message}`); if (!have) { setTimeout(() => process.exit(1), 30000); return; } }
  }
  process.chdir(dir);
  require(path.join(dir, "homeserver.js")).main();
})();
