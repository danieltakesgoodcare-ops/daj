// DAJ picks up what the phone sent to the phone box (phone/box.js): scans go into the class folder with
// organizer.fileInto, recordings become lectures that DAJ writes down. Only then does DAJ tell the box
// they're filed, so the box never drops something DAJ doesn't have. The box can be on a home server
// (reached over Tailscale) or run inside DAJ, for students with only a laptop and for a DAJ that lives on the home server itself.
// DAJ always asks the box, never the other way round, so nothing on the laptop has to be open to other devices.
"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { Readable } = require("stream");
const { pipeline } = require("stream/promises");
const organizer = require("./organizer");
const { saveJson } = require("./save");
const { createBox } = require("./phone/box");
const { trueNasApp } = require("./phone/truenas");

const PIECE = 1024 * 1024;
const OWN_PORT = 8790; // the box inside DAJ. Tailscale Serve is the only way to it from a phone.
// What the phone calls it: DAJ's own kind, and a plain name. DAJ names the file itself, and the word "notes" in it could land it in a folder such as "Prof Notes".
const WHAT = { notes: ["notes", "scan"], homework: ["assignment", "homework"], slides: ["slides", "slides"], handout: ["other", "handout"], lab: ["other", "lab"], photo: ["photo", "photo"] };
const print = (key) => crypto.createHash("sha256").update(key).digest("hex");
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const DATE = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/;
// These three end up in paths here. The box checks them too, but a box that somebody took over wouldn't.
const takes = ({ id, ext, name }) => /^[0-9a-f]{32}$/.test(id) && /^\.[a-z0-9]{2,5}$/.test(ext) && typeof name === "string" && !/[/\\\0]|^\.*$/.test(name);

/** The address of a box: http or https, a host, maybe a port, nothing else. */
function cleanUrl(value) {
  let u;
  try { u = new URL(String(value || "").trim()); } catch { throw fail("Type the address, such as https://daj-phone.your-tailnet.ts.net"); }
  if (!["http:", "https:"].includes(u.protocol) || u.username || u.password) throw fail("The address must start with http:// or https://");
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
function createPickup({ file, workDir, getConfig, getLectures = () => null, fetchImpl = globalThis.fetch, every = 30000, ownPort = OWN_PORT, onScan, onScanRead }) {
  let state = null;
  let running = null;
  let timer = null;
  let lock = null; // Windows' own protection for the key: { lock(text), unlock(text) }, from the desktop app
  let own = null; // the box inside DAJ, while it's open: { url, handle, close }
  let home = false; // DAJ runs on a home server: phones find the box inside it at DAJ's own address, under /phone/
  let classesSent = "";
  const last = { at: 0, filed: 0, problem: "", files: [] };

  let loading = null;
  const load = () => (loading ||= readState().catch((err) => { loading = null; throw err; }));
  async function readState() {
    for (let tries = 0; !state; tries++) {
      try { state = JSON.parse(await fsp.readFile(file, "utf8")); } catch (err) {
        if (err.code === "ENOENT" || err instanceof SyntaxError) state = {};
        else if (tries >= 20) throw err; // another program has the file open. Never start over because of that: DAJ's key is in it
        else await new Promise((go) => setTimeout(go, 50));
      }
    }
    if (!state.collected || typeof state.collected !== "object") state.collected = {};
    if (lock && state.key && !state.locked) { Object.assign(state, { key: lock.lock(state.key), locked: true }); await save(); } // made before the desktop app could protect it
    return state;
  }
  const save = () => saveJson(file, () => state);
  const keyOf = (s) => { try { return s.locked ? lock.unlock(s.key) : s.key || ""; } catch { return ""; } };
  /** DAJ's key is made here and stays here. The box only gets its fingerprint. */
  async function ownKey() {
    const s = await load();
    if (!keyOf(s)) { const key = crypto.randomBytes(32).toString("base64url"); Object.assign(s, lock ? { key: lock.lock(key), locked: true } : { key, locked: false }); await save(); }
    return keyOf(s);
  }
  /** The text to paste into TrueNAS: Apps, Discover Apps, the three dots, Install via YAML. */
  const app = async () => ({ yaml: await trueNasApp({ dajHash: print(await ownKey()) }) });

  async function call(route, { method = "GET", body, raw = false, seconds = 20 } = {}) {
    const s = await load();
    if (!s.url || !keyOf(s)) throw fail("Connect DAJ to your phone box first.");
    const r = await fetchImpl(`${s.own && own ? own.url : s.url}${route}`, {
      method,
      headers: { authorization: `Bearer ${keyOf(s)}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(raw ? 30 * 60 * 1000 : seconds * 1000),
    }).catch(() => { throw Object.assign(fail("DAJ can't reach the phone box. Is Tailscale on?", 502), { away: true }); });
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
    const scans = Object.entries(s.collected).filter(([, f]) => f.sentAt);
    return { connected: !!(s.url && keyOf(s)), own: !!s.own, home, address: s.address || s.url || "", lastAt: last.at, filed: last.filed, problem: last.problem, files: last.files.slice(0, 20), running: !!running, unread: scans.filter(([, f]) => f.unread).map(([id, f]) => ({ id, name: path.basename(f.filedAs) })), recent: scans.slice(-50).map(([id, f]) => ({ id, name: path.basename(f.filedAs), course: f.course, sentAt: f.sentAt })) };
  }

  /** Try the address with DAJ's key, keep it, and send the class list so the phone has buttons. With own, the box runs inside DAJ and address is what Tailscale Serve gives. */
  async function connect({ url, own: inside = false }) {
    const s = await load();
    const address = cleanUrl(url);
    if (inside && !address.startsWith("https://")) throw fail(home ? "Phones need DAJ's https address. Open DAJ there, such as https://daj.your-tailnet.ts.net, and turn it on again." : "Paste the https address that the tailscale command printed.");
    await ownKey();
    const old = { url: s.url, own: s.own, address: s.address };
    Object.assign(s, { url: inside ? `http://127.0.0.1:${ownPort}` : address, own: !!inside, address: inside && home ? `${address}/phone` : address });
    try {
      if (inside) await openOwn();
      const st = await call("/api/status").catch((e) => {
        if (e.away && !inside) throw fail("DAJ can't reach that address. Check the spelling, that Tailscale is on here, and that HTTPS Certificates are on in Tailscale's DNS page.", 502);
        throw e.status === 401 ? fail("That box was made for another DAJ. Copy the app again and put it on the server.") : e;
      });
      if (st.role !== "daj") throw fail("That isn't a DAJ phone box.");
    } catch (err) { Object.assign(s, old); throw err; }
    await save();
    classesSent = "";
    await sendClasses();
    start();
    return view();
  }
  /** Stop asking the box. The key stays, so the same box can be connected again. */
  async function disconnect() {
    const s = await load();
    for (const k of ["url", "own", "address"]) delete s[k];
    await save();
    stop();
    return view();
  }
  async function openOwn() {
    if (own) return;
    const box = createBox({ dir: path.join(workDir, "box"), dajHash: print(await ownKey()), ffmpeg: "ffmpeg" });
    const server = http.createServer(box.handle);
    await new Promise((ok, no) => server.once("error", no).listen(home ? 0 : ownPort, "127.0.0.1", ok)).catch((e) => { throw fail(e.code === "EADDRINUSE" ? `Another program uses port ${ownPort} on this computer.` : e.message, 502); });
    const sweeping = setInterval(() => box.sweep().catch(() => {}), 5 * 60000);
    sweeping.unref?.();
    own = { url: `http://127.0.0.1:${server.address().port}`, handle: box.handle, close: () => { clearInterval(sweeping); server.close(); server.closeAllConnections?.(); } };
  }

  /** A code that you type on your phones, for the next few minutes. */
  const pair = async (minutes) => ({ ...(await call("/api/pair", { method: "POST", body: { minutes } })), address: (await view()).address });
  const phones = () => call("/api/phones");
  const forget = (id) => call(`/api/phones/${encodeURIComponent(id)}`, { method: "DELETE" });

  // Questions from the phone. phone-answers.js answers them.
  const questions = (wait = 25) => call(`/api/questions/open?wait=${wait}`, { seconds: wait + 15 });
  const answer = (id, body) => call(`/api/questions/${encodeURIComponent(id)}/answer`, { method: "POST", body });
  /** DAJ has read this scan, or can't. */
  async function read(id) {
    const s = await load();
    if (Object.hasOwn(s.collected, id)) { const f = s.collected[id]; if (f.unread && onScanRead) Object.assign(f, await onScanRead({ ...f }).catch(() => ({}))); delete f.unread; await save(); }
    return view();
  }
  const picture = async (id) => Buffer.from(await (await call(`/api/files/${encodeURIComponent(id)}`, { raw: true })).arrayBuffer());

  /** Sent when they change, and now and then in case the box was set up anew. */
  async function sendClasses() {
    const config = await getConfig();
    const classes = config.classes.filter((c) => !c.project && (!c.semester || c.pinned)).map((c) => ({ code: c.code, name: c.name || "", days: c.days || [], start: c.start || "", end: c.end || "" }));
    const now = JSON.stringify([classes, new Date().getHours()]);
    if (now === classesSent) return;
    await call("/api/classes", { method: "PUT", body: { classes } });
    classesSent = now;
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
          const date = dateOf(item.takenAt), [kind, word] = WHAT[item.label] || WHAT.notes;
          const name = `${["notes", "photo"].includes(kind) ? word : `${word} ${date}`}${item.ext}`;
          const r = await organizer.fileInto(config, item.course, name, fs.createReadStream(target), undefined, { date, kind });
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
          return { filedAs: path.relative(meta.root, meta.audio), how: meta.state === "waiting" ? "DAJ writes it down" : "audio only" };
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
      if (!s.url || !keyOf(s)) return view();
      last.problem = "";
      try {
        if (s.own) await openOwn();
        await sendClasses().catch(() => {});
        const config = await getConfig();
        const { files } = await call("/api/inbox");
        files.sort((a, b) => (a.kind === "lecture") - (b.kind === "lecture")); // pages first: they are small, and a question may be about them
        for (const item of files) {
          try {
            if (!takes(item)) throw fail("The phone box sent a file name that DAJ doesn't take.");
            let done = s.collected[item.id];
            if (!done || done.sha256 !== item.sha256) {
              done = { ...(await fileOne(config, item)), sha256: item.sha256, at: Date.now(), name: item.name };
              if (item.kind === "scan" && item.ext === ".pdf") Object.assign(done, { unread: true, course: item.course, sentAt: item.createdAt, ...(onScan ? await onScan({ ...done, takenAt: item.takenAt }).catch(() => ({})) : {}) }); // DAJ reads it in a quiet moment, and brings it along to a question asked right after (phone-answers.js)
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
  function stop() { if (timer) clearInterval(timer); timer = null; own?.close(); own = null; }

  return { view, app, connect, disconnect, collect, sendClasses, pair, phones, forget, questions, answer, picture, read, start, stop, setLock: (l) => { lock = l; }, atHome: (yes) => { home = yes; }, box: () => own?.handle };
}

module.exports = { createPickup, cleanUrl, wavData };
