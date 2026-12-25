// DAJ picks up what the phone sent to the phone box (phone/box.js): scans go into the class folder with
// organizer.fileInto, recordings become lectures that DAJ writes down. Only then does DAJ tell the box
// they're filed, so the box never drops something DAJ doesn't have. The box can be on a home server
// (reached over Tailscale) or run inside DAJ for students with only a laptop.
"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const organizer = require("./organizer");
const { saveJson } = require("./save");

const PIECE = 1024 * 1024;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const DATE = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/;

/** The address of a box: http or https, a host, maybe a port, nothing else. */
function cleanUrl(value) {
  let u;
  try { u = new URL(String(value || "").trim()); } catch { throw fail("Type the box's address, such as https://truenas.tailnet-name.ts.net:8790"); }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) throw fail("The box's address must start with http:// or https://");
  return `${u.protocol}//${u.host}`;
}

/** The sound inside a WAV file, if it is the 16 kHz, 16-bit, one-channel kind DAJ records. */
async function wavData(file) {
  const handle = await fsp.open(file, "r");
  try {
    const head = Buffer.alloc(12);
    await handle.read(head, 0, 12, 0);
    if (head.toString("latin1", 0, 4) !== "RIFF" || head.toString("latin1", 8, 12) !== "WAVE") throw fail("That recording isn't a WAV file.");
    const size = (await handle.stat()).size;
    let at = 12, fmt = null;
    while (at + 8 <= size) {
      const h = Buffer.alloc(8);
      await handle.read(h, 0, 8, at);
      const id = h.toString("latin1", 0, 4);
      let len = h.readUInt32LE(4);
      if (id === "fmt ") {
        const f = Buffer.alloc(16);
        await handle.read(f, 0, 16, at + 8);
        fmt = { format: f.readUInt16LE(0), channels: f.readUInt16LE(2), rate: f.readUInt32LE(4), bits: f.readUInt16LE(14) };
      } else if (id === "data") {
        if (!fmt || fmt.format !== 1 || fmt.channels !== 1 || fmt.rate !== 16000 || fmt.bits !== 16) throw fail("That recording isn't 16 kHz mono, so DAJ can't write it down.");
        if (len === 0xffffffff || at + 8 + len > size) len = size - at - 8; // a header that was never finished
        return { start: at + 8, bytes: len - (len % 2) };
      }
      at += 8 + len + (len % 2);
    }
    throw fail("That recording has no sound in it.");
  } finally { await handle.close(); }
}

/**
 * file: where the box address and DAJ's key are kept. getConfig: the organizer settings.
 * getLectures: DAJ's lectures (lectures.js), or null while they aren't ready.
 */
function createPickup({ file, workDir, getConfig, getLectures = () => null, fetchImpl = globalThis.fetch, every = 60000 }) {
  let state = null;
  let running = null;
  let timer = null;
  const last = { at: 0, filed: 0, problem: "", files: [] };

  async function load() {
    if (state) return state;
    try { state = JSON.parse(await fsp.readFile(file, "utf8")); } catch { state = {}; }
    if (!state.collected || typeof state.collected !== "object") state.collected = {};
    return state;
  }
  const save = () => saveJson(file, () => state);

  async function call(route, { method = "GET", body, raw = false } = {}) {
    const s = await load();
    if (!s.url || !s.key) throw fail("Connect DAJ to your phone box first.");
    const r = await fetchImpl(`${s.url}${route}`, {
      method,
      headers: { authorization: `Bearer ${s.key}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(raw ? 30 * 60 * 1000 : 20000),
    }).catch(() => { throw fail("DAJ can't reach the phone box. Is Tailscale on?", 502); });
    if (raw) {
      if (!r.ok) throw fail((await r.json().catch(() => ({}))).error || `The box answered ${r.status}.`, r.status);
      return r;
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw fail(data.error || `The box answered ${r.status}.`, r.status);
    return data;
  }

  async function view() {
    const s = await load();
    return { connected: !!(s.url && s.key), url: s.url || "", phoneLink: s.url && s.phoneKey ? `${s.url}/#key=${s.phoneKey}` : "", lastAt: last.at, filed: last.filed, problem: last.problem, files: last.files.slice(0, 20), running: !!running };
  }

  /** Check the address and key, keep them, and send the class list so the phone has buttons. */
  async function connect({ url, key, phoneKey = "" }) {
    const s = await load();
    const clean = cleanUrl(url);
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(String(key || ""))) throw fail("Paste DAJ's key from the box.");
    const old = { url: s.url, key: s.key };
    Object.assign(s, { url: clean, key: String(key) });
    try {
      const st = await call("/api/status");
      if (st.role !== "daj") throw fail("That's the phone's key. DAJ needs its own key from the box.");
    } catch (err) { Object.assign(s, old); throw err; }
    if (/^[A-Za-z0-9_-]{16,128}$/.test(String(phoneKey || ""))) s.phoneKey = String(phoneKey);
    await save();
    await sendClasses();
    return view();
  }
  async function disconnect() {
    const s = await load();
    for (const k of ["url", "key", "phoneKey"]) delete s[k];
    await save();
    stop();
    return view();
  }

  async function sendClasses() {
    const config = await getConfig();
    return call("/api/classes", { method: "PUT", body: { classes: config.classes.filter((c) => !c.project).map((c) => ({ code: c.code, name: c.name || "" })) } });
  }

  /** Download one file from the box into DAJ's work folder and check it arrived whole. */
  async function download(item, asWav) {
    await fsp.mkdir(workDir, { recursive: true });
    const target = path.join(workDir, `${item.id}${asWav ? ".wav" : item.ext || ""}.part`);
    const r = await call(`/api/files/${item.id}${asWav ? "?as=wav" : ""}`, { raw: true });
    const hash = crypto.createHash("sha256");
    await pipeline(Readable.fromWeb(r.body), async function* (src) { for await (const c of src) { hash.update(c); yield c; } }, fs.createWriteStream(target));
    const sha = hash.digest("hex");
    const want = asWav ? item.wavSha256 : item.sha256;
    if (sha !== want) { await fsp.rm(target, { force: true }); throw fail("A file from the box arrived damaged. DAJ tries again later."); }
    return { target, sha };
  }

  const dateOf = (takenAt) => { const m = DATE.exec(takenAt || ""); return m ? `${m[1]}-${m[2]}-${m[3]}` : organizer.toIsoDate(new Date()); };
  const timeOf = (takenAt) => { const m = DATE.exec(takenAt || ""); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime() : Date.now(); };

  /** File one item. Returns where it went, as DAJ tells the box. */
  async function fileOne(config, item) {
    const known = item.course && config.classes.some((c) => c.code === item.course);
    if (item.kind === "scan") {
      const { target } = await download(item, false);
      try {
        if (known) {
          const r = await organizer.fileInto(config, item.course, item.name, fs.createReadStream(target), dateOf(item.takenAt));
          return { filedAs: r.path, how: r.already ? "already there" : "filed" };
        }
        // No class chosen on the phone: it goes to the folder DAJ organizes, to sort like any new file.
        if (!config.inbox) throw fail("A scan with no class needs the folder to organize. Choose it in DAJ's Organize settings.");
        return { filedAs: await organizer.addFile(config, item.name, fs.createReadStream(target)), how: "to sort" };
      } finally { await fsp.rm(target, { force: true }); }
    }
    const lectures = getLectures();
    if (item.wav && lectures) {
      const { target } = await download(item, true);
      try {
        const { start, bytes } = await wavData(target);
        if (!bytes) throw fail("That recording has no sound in it.");
        const rec = await lectures.start({ startedAt: timeOf(item.takenAt) });
        try {
          const handle = await fsp.open(target, "r");
          try {
            for (let at = 0; at < bytes; at += PIECE) {
              const n = Math.min(PIECE, bytes - at);
              const buf = Buffer.alloc(n);
              await handle.read(buf, 0, n, start + at);
              await lectures.append(rec.id, at, buf);
            }
          } finally { await handle.close(); }
          const meta = await lectures.finish(rec.id, { course: known ? item.course : "" });
          return { filedAs: path.relative(meta.root, meta.audio), how: meta.state === "waiting" ? "writing it down" : "audio only" };
        } catch (err) {
          await lectures.discard(rec.id).catch(() => {});
          throw err;
        }
      } finally { await fsp.rm(target, { force: true }); }
    }
    // The box couldn't turn it into WAV (no ffmpeg there): keep the recording itself in the class's Lectures folder.
    const { target } = await download(item, false);
    try {
      const root = await organizer.destinationRoot(config);
      const dir = path.join(root, ...(known ? organizer.folderFor(config, item.course) : []), known ? "Lectures" : "Unsorted Lectures", "Audio");
      await organizer.safeMkdir(root, dir);
      const ext = path.extname(item.name);
      const stem = path.basename(item.name, ext);
      let out = path.join(dir, item.name);
      for (let n = 2; fs.existsSync(out); n++) out = path.join(dir, `${stem}-${n}${ext}`);
      await fsp.copyFile(target, out, fs.constants.COPYFILE_EXCL);
      return { filedAs: path.relative(root, out), how: "audio only" };
    } finally { await fsp.rm(target, { force: true }); }
  }

  /** Ask the box for new files, file each one, then confirm it. One run at a time. */
  function collect() {
    if (running) return running;
    running = (async () => {
      const s = await load();
      if (!s.url || !s.key) return view();
      last.problem = "";
      try {
        await sendClasses().catch(() => {});
        const config = await getConfig();
        const { files } = await call("/api/inbox");
        for (const item of files) {
          try {
            let done = s.collected[item.id];
            if (!done || done.sha256 !== item.sha256) {
              done = { ...(await fileOne(config, item)), sha256: item.sha256, at: Date.now(), name: item.name };
              s.collected[item.id] = done; // remembered before confirming, so a lost answer never files it twice
              await save();
              last.filed++;
              last.files.unshift({ name: item.name, filedAs: done.filedAs, how: done.how, partial: !!item.partial, at: done.at });
            }
            await call(`/api/files/${item.id}/confirm`, { method: "POST", body: { sha256: item.sha256, filedAs: done.filedAs } });
          } catch (err) {
            last.problem = `${item.name}: ${err.message}`;
            if (err.status === 502 || err.status === 401) break;
          }
        }
        // Forget what DAJ filed long ago; the box has dropped it by then.
        for (const [id, v] of Object.entries(s.collected)) if (Date.now() - v.at > 60 * 86400000) delete s.collected[id];
        await save();
      } catch (err) {
        last.problem = err.message;
      } finally {
        last.at = Date.now();
        last.files = last.files.slice(0, 50);
      }
      return view();
    })().finally(() => { running = null; });
    return running;
  }

  function start() {
    if (timer || !every) return;
    timer = setInterval(() => { collect().catch(() => {}); }, every);
    timer.unref?.();
    setTimeout(() => collect().catch(() => {}), 3000).unref?.();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }

  return { view, connect, disconnect, collect, sendClasses, start, stop };
}

module.exports = { createPickup, cleanUrl, wavData };
