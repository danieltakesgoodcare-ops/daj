// DAJ on a home server (TrueNAS, or any computer with Docker): no window, open day and night, used from the browser of any device.
// server/compose.yaml sets it up. Settings come from the environment:
//   DAJ_DATA    chats and settings            DAJ_FILES    your class folders and the folder for new files
//   DAJ_HOST    address to listen on          DAJ_PORT     port (4747)
//   DAJ_AI_URL  the AI beside it (Ollama)     DAJ_ENGINES  where the speech programs go (leave out for no lectures or voice)
//   DAJ_UPDATE  "on" when start.js got DAJ from GitHub: it then starts again at night when there's a newer version
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const { spawn } = require("child_process");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");

const RELEASE = "https://github.com/danieltakesgoodcare-ops/daj/releases/latest/download";
const { DAJ_DATA: DATA, DAJ_FILES: FILES, DAJ_ENGINES: ENGINES = "" } = process.env;
const log = (m) => console.log(`${new Date().toISOString().replace("T", " ").slice(0, 19)} ${m}`);
// Some shares (TrueNAS SMB ones) don't let a program set file permissions. tar calls that a failure, but every file is there.
const onlyModes = (text) => /\S/.test(text) && text.trim().split("\n").every((l) => /^tar: .*: Cannot change mode to \S+: Operation not permitted$|^tar: Exiting with failure status|^dpkg-deb: error: tar subprocess returned/.test(l));
const run = (cmd, args) => new Promise((ok, no) => {
  let said = "";
  const p = spawn(cmd, args, { stdio: ["ignore", "inherit", "pipe"] });
  p.stderr.on("data", (d) => { said += d; });
  p.once("error", no).once("close", (code) => (!code || onlyModes(said) ? ok() : no(new Error(`${cmd} ended with ${code}: ${said.slice(-300)}`))));
});

/** The first time, DAJ knows its folders already, so all that's left is adding classes. */
async function firstSetup() {
  const file = path.join(DATA, "organizer.json");
  const config = { inbox: path.join(FILES, "New files"), destination: path.join(FILES, "Classes") };
  await fsp.mkdir(DATA, { recursive: true });
  if (fs.existsSync(file)) return;
  for (const dir of Object.values(config)) await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(file, JSON.stringify(config), { flag: "wx" });
}

/** Whisper (lectures to text) and the voice come from the same release's Linux package. About 600 MB, once. */
async function getEngines() {
  const find = async (which) => { const r = await fetch(`https://api.github.com/repos/danieltakesgoodcare-ops/daj/releases/${which}`, { headers: { "User-Agent": "DAJ" } }); return r.ok ? r.json() : null; };
  const release = (await find(`tags/v${require("./package.json").version}`)) || (await find("latest"));
  const { name, browser_download_url: from, digest } = release?.assets?.find((a) => a.name.endsWith("-linux.deb")) || {};
  if (!name || !/^sha256:[0-9a-f]{64}$/.test(digest || "")) throw new Error("GitHub doesn't list the Linux package");
  await fsp.mkdir(ENGINES, { recursive: true });
  const deb = path.join(ENGINES, path.basename(name));
  const open = path.join(ENGINES, "opened");
  const r = await fetch(from);
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(deb));
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(deb), hash);
  if (hash.digest("hex") !== digest.slice(7)) { await fsp.rm(deb, { force: true }); throw new Error(`${name} isn't the expected file`); }
  await fsp.rm(open, { recursive: true, force: true });
  await run("dpkg-deb", ["-x", deb, open]);
  for (const part of ["voice", "speech"]) await fsp.rename(path.join(open, "opt", "DAJ", "resources", part), path.join(ENGINES, part)); // speech last: it says "all here"
  await fsp.rm(open, { recursive: true, force: true });
  await fsp.rm(deb, { force: true });
}

async function main() {
  if (!DATA || !FILES) throw new Error("Set DAJ_DATA and DAJ_FILES.");
  await firstSetup();
  const { startServer, stopHelpers } = require("./server");
  const { createDoor } = require("./door");
  const speech = (f) => path.join(ENGINES, "speech", f);
  const ready = !!ENGINES && fs.existsSync(speech("whisper-cli"));
  const port = await startServer({
    host: process.env.DAJ_HOST || "127.0.0.1", port: Number(process.env.DAJ_PORT || 4747), door: createDoor({ file: path.join(DATA, "door.json") }),
    speech: ready ? { exe: speech("whisper-cli"), model: speech("ggml-small.en-q5_1.bin"), vad: speech("ggml-silero-v6.2.0.bin") } : null,
    voice: ready ? path.join(ENGINES, "voice") : undefined,
  });
  log(`DAJ ${require("./package.json").version} is open on port ${port}. Lectures and voice: ${ready ? "ready" : ENGINES ? "being fetched" : "off"}.`);
  // Docker starts DAJ again after it ends, with the new parts in place.
  const again = (why) => { log(why); stopHelpers(); process.exit(0); };
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => again("Closing."));
  if (ENGINES && !ready) getEngines().then(() => again("Lectures and voice are here. Starting again to use them."), (e) => log(`Lectures and voice couldn't be fetched: ${e.message}. DAJ tries again the next time it starts.`));
  // A Voice Memos file from your phone has to become a WAV before DAJ can write it down (phone/box.js). Docker's plain Node image doesn't have ffmpeg.
  if (ENGINES && process.platform === "linux" && process.getuid() === 0) run("sh", ["-c", "command -v ffmpeg >/dev/null || (apt-get update -qq && apt-get install -y -qq --no-install-recommends ffmpeg) >/dev/null"]).catch(() => log("ffmpeg couldn't be fetched. Voice Memos files are kept, but not written down. DAJ tries again the next time it starts."));
  if (process.env.DAJ_UPDATE === "on") setInterval(async () => {
    if (new Date().getHours() !== 4) return;
    const latest = await fetch(`${RELEASE}/update.json`).then((r) => r.json()).catch(() => null);
    if (latest?.linux && require("./updater").compare(latest.version, require("./package.json").version) > 0) again(`DAJ ${latest.version} is out. Starting again to get it.`);
  }, 3600000).unref();
}

module.exports = { onlyModes, main: () => main().catch((e) => { console.error(`DAJ couldn't start: ${e.message}`); process.exit(1); }), firstSetup };
if (require.main === module) module.exports.main();
