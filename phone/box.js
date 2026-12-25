// DAJ phone box: takes scans and lecture recordings from a phone and keeps them until DAJ has filed them.
// One small Node program with no packages. It runs on an always-on home server (or inside DAJ),
// so the phone never needs the laptop to be open. DAJ collects new files when it opens, then confirms.
// Rules: a key for the phone and a key for DAJ; size and type limits; nothing is deleted before DAJ
// confirms it, and confirmed files stay 30 more days. Never put this on the public internet (no Tailscale Funnel).
"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { pipeline } = require("stream/promises");
const { spawn } = require("child_process");

const VERSION = "1";
const DAY = 24 * 3600 * 1000;
const KEEP_CONFIRMED = 30 * DAY;
const IDLE_LECTURE = 20 * 60 * 1000; // a phone recording that stops sending (screen locked) is saved as it is
const MAX_PIECE = 8 * 1024 * 1024;
const LIMITS = { scan: 300 * 1024 * 1024, lecture: 2 * 1024 * 1024 * 1024 };
const MIN_FREE = 1024 * 1024 * 1024;
const HEADER = 44; // a WAV header, for recordings made in the page
const PCM_RATE = 16000;
const TYPES = {
  scan: { ".pdf": "pdf", ".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png", ".heic": "ftyp", ".heif": "ftyp" },
  lecture: { ".wav": "wav", ".m4a": "ftyp", ".mp4": "ftyp", ".aac": "aac", ".mp3": "mp3", ".webm": "webm", ".ogg": "ogg" },
};
const LABELS = new Set(["notes", "homework", "slides", "handout", "lab"]);
const ID = /^[0-9a-f]{32}$/;
const COURSE = /^[A-Za-z0-9][A-Za-z0-9 &-]{0,19}$/;
const TAKEN = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const hashKey = (k) => crypto.createHash("sha256").update(String(k)).digest();
const newKey = () => crypto.randomBytes(24).toString("base64url");

/** Does a file start the way its kind of file should? */
function looksLike(head, kind) {
  const at = (s, i = 0) => head.length >= i + s.length && head.subarray(i, i + s.length).toString("latin1") === s;
  switch (kind) {
    case "pdf": return at("%PDF-");
    case "jpeg": return head[0] === 0xff && head[1] === 0xd8;
    case "png": return at("\x89PNG");
    case "ftyp": return at("ftyp", 4);
    case "wav": return at("RIFF") && at("WAVE", 8);
    case "mp3": return at("ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
    case "aac": return head[0] === 0xff && (head[1] & 0xf6) === 0xf0;
    case "webm": return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    case "ogg": return at("OggS");
    default: return false;
  }
}

function wavHeader(bytes, rate = PCM_RATE) {
  const h = Buffer.alloc(HEADER);
  h.write("RIFF", 0); h.writeUInt32LE(36 + bytes, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(bytes, 40);
  return h;
}

/** The file name the phone's upload gets, such as "EEE-302 notes 2027-01-13 1430.pdf". */
function nameFor({ kind, course, label, takenAt, ext }) {
  const [, y, mo, d, h, mi] = TAKEN.exec(takenAt);
  return `${course || "Unsorted"} ${kind === "lecture" ? "lecture" : label} ${y}-${mo}-${d} ${h}${mi}${ext}`;
}

/**
 * dir: where files and keys are kept. keys: { phone, daj } (made and saved in dir/keys.json when missing).
 * now: a clock, for tests. freeBytes: how much room is left, for tests.
 */
/**
 * Turn a phone recording (Voice Memos .m4a and the like) into the 16 kHz mono WAV that DAJ writes down.
 * Needs ffmpeg on the server. Without it DAJ still gets the original file.
 */
function toWav(ffmpeg, input, output, timeoutMs = 30 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpeg, ["-nostdin", "-hide_banner", "-loglevel", "error", "-y", "-i", input, "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-f", "wav", output], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let err = "";
    const timer = setTimeout(() => proc.kill(), timeoutMs);
    proc.stderr.setEncoding("utf8").on("data", (d) => { err = (err + d).slice(-400); });
    proc.once("error", () => { clearTimeout(timer); reject(new Error("ffmpeg isn't installed on the box.")); });
    proc.once("close", (code) => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`ffmpeg couldn't read the recording${err ? `: ${err.trim().split("\n").pop()}` : ""}.`)); });
  });
}

function createBox({ dir, keys = {}, now = () => Date.now(), freeBytes = null, minFree = MIN_FREE, limits = LIMITS, log = () => {}, ffmpeg = "" }) {
  const items = path.join(dir, "items");
  fs.mkdirSync(items, { recursive: true });
  const keyFile = path.join(dir, "keys.json");
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(keyFile, "utf8")); } catch { /* first start */ }
  const phoneKey = keys.phone || saved.phone || newKey();
  const dajKey = keys.daj || saved.daj || newKey();
  if (phoneKey === dajKey) throw new Error("The phone key and the DAJ key must be different.");
  if (!keys.phone || !keys.daj) {
    if (saved.phone !== phoneKey || saved.daj !== dajKey) fs.writeFileSync(keyFile, JSON.stringify({ phone: phoneKey, daj: dajKey }, null, 2), { mode: 0o600 });
  }
  const phoneHash = hashKey(phoneKey);
  const dajHash = hashKey(dajKey);
  const classesFile = path.join(dir, "classes.json");
  const fails = new Map(); // address -> { n, since }
  const locks = new Map();

  const locked = (id, job) => {
    const next = (locks.get(id) || Promise.resolve()).then(job);
    const settled = next.catch(() => {});
    locks.set(id, settled);
    settled.then(() => { if (locks.get(id) === settled) locks.delete(id); });
    return next;
  };
  const folder = (id) => { if (!ID.test(String(id))) throw fail("Not found.", 404); return path.join(items, id); };
  const dataFile = (id) => path.join(folder(id), "file");
  async function load(id) {
    try { return JSON.parse(await fsp.readFile(path.join(folder(id), "meta.json"), "utf8")); } catch { throw fail("Not found.", 404); }
  }
  async function store(meta) {
    meta.updatedAt = now();
    const file = path.join(folder(meta.id), "meta.json");
    await fsp.writeFile(`${file}.tmp`, JSON.stringify(meta, null, 2), "utf8");
    await fsp.rename(`${file}.tmp`, file);
    return meta;
  }
  async function all() {
    const out = [];
    for (const id of await fsp.readdir(items).catch(() => [])) {
      if (!ID.test(id)) continue;
      const m = await load(id).catch(() => null);
      if (m) out.push(m);
    }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  }
  async function room() {
    if (freeBytes) return freeBytes();
    const s = await fsp.statfs(dir);
    return s.bavail * s.bsize;
  }
  const dataBytes = async (m) => Math.max(0, (await fsp.stat(dataFile(m.id))).size - (m.pcm ? HEADER : 0));

  // ---------- who is asking ----------
  function who(req) {
    const address = req.socket.remoteAddress || "";
    const f = fails.get(address);
    if (f && now() - f.since > 10 * 60 * 1000) fails.delete(address);
    if ((fails.get(address)?.n || 0) >= 30) throw fail("Too many wrong keys. Wait 10 minutes.", 429);
    const m = /^Bearer (.+)$/.exec(String(req.headers.authorization || ""));
    if (m) {
      const h = hashKey(m[1].trim());
      if (crypto.timingSafeEqual(h, dajHash)) return "daj";
      if (crypto.timingSafeEqual(h, phoneHash)) return "phone";
    }
    const e = fails.get(address) || { n: 0, since: now() };
    e.n++;
    fails.set(address, e);
    throw fail("Pair this phone again: the key is missing or wrong.", 401);
  }

  // ---------- classes, sent by DAJ so the phone has buttons while the laptop is closed ----------
  async function classes() {
    try { return JSON.parse(await fsp.readFile(classesFile, "utf8")); } catch { return { classes: [] }; }
  }
  async function setClasses(list) {
    if (!Array.isArray(list) || list.length > 60) throw fail("Send up to 60 classes.");
    const clean = [];
    for (const c of list) {
      const code = String(c?.code || "").trim();
      if (!COURSE.test(code)) continue;
      clean.push({ code, name: String(c.name || "").slice(0, 60) });
    }
    const value = { classes: clean, at: now() };
    await fsp.writeFile(`${classesFile}.tmp`, JSON.stringify(value, null, 2), "utf8");
    await fsp.rename(`${classesFile}.tmp`, classesFile);
    return value;
  }

  // ---------- uploads ----------
  async function create(body) {
    const kind = body.kind === "lecture" ? "lecture" : body.kind === "scan" ? "scan" : "";
    if (!kind) throw fail("Choose Scan or Record.");
    const course = String(body.course || "").trim();
    if (course) {
      const known = (await classes()).classes;
      if (!COURSE.test(course) || (known.length && !known.some((c) => c.code === course))) throw fail("That class isn't in DAJ's list. Open DAJ once so the phone gets your classes.");
    }
    const label = kind === "scan" ? (LABELS.has(body.label) ? body.label : "notes") : "lecture";
    const takenAt = String(body.takenAt || "");
    const t = TAKEN.exec(takenAt);
    if (!t || Number(t[2]) > 12 || Number(t[3]) > 31 || Number(t[4]) > 23 || Number(t[5]) > 59) throw fail("The phone's time is missing.");
    const pcm = kind === "lecture" && body.type === "pcm";
    const ext = pcm ? ".wav" : String(path.extname(String(body.name || "")) || "").toLowerCase();
    if (!Object.hasOwn(TYPES[kind], ext)) throw fail(kind === "scan" ? "Scans can be PDF, JPEG, PNG or HEIC." : "Recordings can be M4A (Voice Memos), WAV, MP3, AAC, WebM or OGG.", 415);
    const size = body.size == null || pcm ? null : Number(body.size);
    if (size != null && (!Number.isSafeInteger(size) || size <= 0)) throw fail("The file size is missing.");
    if ((size || 0) > limits[kind]) throw fail(`That file is too big. The limit is ${Math.round(limits[kind] / 1048576)} MB.`, 413);
    if ((await room()) < minFree + (size || 0)) throw fail("The box is almost full. Free up space on the server first.", 507);
    const id = crypto.randomBytes(16).toString("hex");
    await fsp.mkdir(folder(id));
    await fsp.writeFile(dataFile(id), pcm ? wavHeader(0) : Buffer.alloc(0), { flag: "wx" });
    const meta = { id, kind, course, label, takenAt, ext, pcm, size, name: nameFor({ kind, course, label, takenAt, ext }), state: "receiving", createdAt: now(), lastPiece: now(), partial: false };
    if (body.client && /^[A-Za-z0-9_-]{1,64}$/.test(body.client)) meta.client = body.client;
    await store(meta);
    log(`new ${kind} ${meta.name}`);
    return view(meta);
  }

  const append = (id, offset, bytes) => locked(id, async () => {
    const meta = await load(id);
    if (meta.state !== "receiving") throw fail("That upload is already finished.", 409);
    const have = await dataBytes(meta);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > have || (meta.pcm && (offset % 2 || bytes.length % 2))) throw fail("That piece is out of order.", 409);
    const end = offset + bytes.length;
    if (end > (meta.size ?? limits[meta.kind])) throw fail("That's more than the file's size.", 413);
    if (end > have && (await room()) < minFree / 2) throw fail("The box is almost full.", 507);
    const handle = await fsp.open(dataFile(id), "r+");
    try {
      let done = 0;
      const base = meta.pcm ? HEADER : 0;
      while (done < bytes.length) done += (await handle.write(bytes, done, bytes.length - done, base + offset + done)).bytesWritten;
    } finally { await handle.close(); }
    meta.lastPiece = now();
    await store(meta);
    return { received: Math.max(have, end) };
  });

  async function seal(meta, partial) {
    const have = await dataBytes(meta);
    if (!have) throw fail("Nothing arrived.", 400);
    const handle = await fsp.open(dataFile(meta.id), "r+");
    try {
      if (meta.pcm) {
        const bytes = have - (have % 2);
        await handle.truncate(HEADER + bytes);
        await handle.write(wavHeader(bytes), 0, HEADER, 0);
      }
      const head = Buffer.alloc(16);
      await handle.read(head, 0, 16, 0);
      await handle.sync();
      if (!looksLike(head, TYPES[meta.kind][meta.ext])) {
        Object.assign(meta, { state: "rejected", error: `That isn't a real ${meta.ext} file.` });
        await store(meta);
        throw fail(meta.error, 415);
      }
    } finally { await handle.close(); }
    const sha256 = await hashFile(dataFile(meta.id));
    Object.assign(meta, { sha256, bytes: (await fsp.stat(dataFile(meta.id))).size, partial: !!partial });
    if (meta.kind === "lecture" && !meta.pcm && ffmpeg) {
      const wav = path.join(folder(meta.id), "file.wav");
      try {
        await toWav(ffmpeg, dataFile(meta.id), wav);
        Object.assign(meta, { wav: true, wavSha256: await hashFile(wav), wavBytes: (await fsp.stat(wav)).size });
      } catch (err) {
        await fsp.rm(wav, { force: true });
        meta.wavError = err.message;
      }
    }
    Object.assign(meta, { state: "ready", readyAt: now() });
    log(`ready ${meta.name}${partial ? " (recording stopped early)" : ""}`);
    return store(meta);
  }

  /** The phone says it sent everything. The box checks the size and the fingerprint before DAJ can see it. */
  const done = (id, body = {}) => locked(id, async () => {
    const meta = await load(id);
    if (meta.state === "ready" || meta.state === "confirmed") return view(meta); // said twice: fine
    if (meta.state !== "receiving") throw fail(meta.error || "That upload can't be finished.", 409);
    const have = await dataBytes(meta);
    if (meta.size != null && have !== meta.size) throw fail(`Only ${have} of ${meta.size} bytes arrived. Keep sending.`, 409);
    if (!meta.pcm && body.sha256) {
      const sha = await hashFile(dataFile(id));
      if (sha !== String(body.sha256).toLowerCase()) throw fail("The file changed on the way. Send it again.", 422);
    }
    return view(await seal(meta, !!body.partial));
  });

  async function received(id) {
    const meta = await load(id);
    return { ...view(meta), received: meta.state === "receiving" ? await dataBytes(meta) : meta.size ?? (await dataBytes(meta)) };
  }

  // ---------- DAJ's side ----------
  const inbox = async () => ({ files: (await all()).filter((m) => m.state === "ready").map(view) });

  const confirm = (id, body = {}) => locked(id, async () => {
    const meta = await load(id);
    if (meta.state === "confirmed") return view(meta);
    if (meta.state !== "ready") throw fail("That file isn't ready.", 409);
    if (String(body.sha256 || "").toLowerCase() !== meta.sha256) throw fail("DAJ's copy doesn't match. Collect it again.", 422);
    Object.assign(meta, { state: "confirmed", confirmedAt: now(), filedAs: String(body.filedAs || "").slice(0, 300) });
    log(`filed by DAJ: ${meta.name}`);
    return view(await store(meta));
  });

  /** Save stopped phone recordings, and remove files DAJ confirmed more than 30 days ago. Nothing else is ever deleted. */
  async function sweep() {
    let removed = 0, sealed = 0;
    for (const m of await all()) {
      if (m.state === "confirmed" && now() - m.confirmedAt > KEEP_CONFIRMED) {
        await locked(m.id, () => fsp.rm(folder(m.id), { recursive: true, force: true }));
        removed++;
      } else if (m.state === "receiving" && m.kind === "lecture" && (m.pcm || m.size == null) && now() - m.lastPiece > IDLE_LECTURE) {
        await locked(m.id, async () => {
          const cur = await load(m.id);
          if (cur.state !== "receiving" || !(await dataBytes(cur))) return;
          await seal(cur, true).catch(() => {});
          sealed++;
        });
      }
    }
    return { removed, sealed };
  }

  function view(m) {
    const out = { id: m.id, kind: m.kind, course: m.course, label: m.label, takenAt: m.takenAt, name: m.name, state: m.state, partial: !!m.partial, createdAt: m.createdAt };
    for (const k of ["size", "bytes", "sha256", "readyAt", "confirmedAt", "error", "client", "ext", "wavSha256", "wavBytes", "wavError"]) if (m[k] != null) out[k] = m[k];
    if (m.pcm || m.wav) out.wav = true; // DAJ can ask for it as 16 kHz WAV
    if (m.pcm) { out.wavSha256 = m.sha256; out.wavBytes = m.bytes; }
    return out;
  }
  async function mine(client) {
    const list = (await all()).filter((m) => !client || m.client === client).slice(-30).reverse();
    return { files: list.map((m) => ({ id: m.id, name: m.name, state: m.state, partial: !!m.partial, error: m.error })) };
  }
  async function status() {
    const list = await all();
    const count = (s) => list.filter((m) => m.state === s).length;
    return { ok: true, version: VERSION, receiving: count("receiving"), waiting: count("ready"), filed: count("confirmed"), freeMB: Math.floor((await room()) / 1048576), classes: (await classes()).classes.length };
  }

  // ---------- the web side ----------
  const PUBLIC = path.join(__dirname, "public");
  const PAGES = { "/": "index.html", "/index.html": "index.html", "/app.js": "app.js", "/scan.js": "scan.js", "/mic.js": "mic.js", "/mic-worklet.js": "mic-worklet.js", "/sha256.js": "sha256.js", "/style.css": "style.css", "/manifest.webmanifest": "manifest.webmanifest", "/icon.png": "icon.png" };
  const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".webmanifest": "application/manifest+json", ".png": "image/png" };
  const SAFE = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY", "cache-control": "no-store" };

  function send(res, status, body) {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...SAFE });
    res.end(JSON.stringify(body));
  }
  function readRaw(req, limit) {
    return new Promise((resolve, reject) => {
      const parts = []; let size = 0;
      req.on("data", (c) => { size += c.length; if (size > limit) { reject(fail("That piece is too big.", 413)); req.destroy(); } else parts.push(c); });
      req.on("end", () => resolve(Buffer.concat(parts)));
      req.on("error", reject);
    });
  }
  async function readJson(req) {
    const raw = await readRaw(req, 64 * 1024);
    if (!raw.length) return {};
    try { return JSON.parse(raw.toString("utf8")); } catch { throw fail("That request wasn't JSON."); }
  }

  async function handle(req, res) {
    try {
      // Tailscale Funnel marks requests that come from the internet. This box is for your own devices only.
      if (req.headers["tailscale-funnel-request"]) throw fail("This box isn't meant to be on the internet. Turn Funnel off.", 403);
      const url = new URL(req.url, "http://box");
      const p = url.pathname;
      if (req.method === "GET" && Object.hasOwn(PAGES, p)) {
        const file = path.join(PUBLIC, PAGES[p]);
        const body = await fsp.readFile(file).catch(() => null);
        if (!body) return send(res, 404, { error: "Not found." });
        res.writeHead(200, {
          "content-type": MIME[path.extname(file)] || "application/octet-stream", ...SAFE,
          "content-security-policy": "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          "permissions-policy": "camera=(self), microphone=(self)",
        });
        return res.end(body);
      }
      if (!p.startsWith("/api/")) return send(res, 404, { error: "Not found." });
      const role = who(req);
      const parts = p.split("/").slice(2); // ["uploads", id, "done"]
      const daj = role === "daj";
      if (p === "/api/status" && req.method === "GET") return send(res, 200, { ...(await status()), role });
      if (p === "/api/classes" && req.method === "GET") return send(res, 200, await classes());
      if (p === "/api/classes" && req.method === "PUT" && daj) return send(res, 200, await setClasses((await readJson(req)).classes));
      if (p === "/api/mine" && req.method === "GET") return send(res, 200, await mine(url.searchParams.get("client") || ""));
      if (parts[0] === "uploads") {
        if (parts.length === 1 && req.method === "POST") return send(res, 200, await create(await readJson(req)));
        const id = parts[1];
        if (parts.length === 2 && req.method === "GET") return send(res, 200, await received(id));
        if (parts.length === 2 && req.method === "PUT") return send(res, 200, await append(id, Number(url.searchParams.get("offset")), await readRaw(req, MAX_PIECE)));
        if (parts.length === 3 && parts[2] === "done" && req.method === "POST") return send(res, 200, await done(id, await readJson(req)));
      }
      if (!daj) return send(res, 403, { error: "Only DAJ can do that." });
      if (p === "/api/inbox" && req.method === "GET") return send(res, 200, await inbox());
      if (parts[0] === "files" && parts.length === 2 && req.method === "GET") {
        const meta = await load(parts[1]);
        if (!["ready", "confirmed"].includes(meta.state)) throw fail("That file isn't ready.", 409);
        const asWav = url.searchParams.get("as") === "wav" && meta.wav;
        const file = asWav ? path.join(folder(meta.id), "file.wav") : dataFile(meta.id);
        const st = await fsp.stat(file);
        res.writeHead(200, { "content-type": "application/octet-stream", "content-length": st.size, "x-sha256": asWav ? meta.wavSha256 : meta.sha256, ...SAFE });
        return await pipeline(fs.createReadStream(file), res);
      }
      if (parts[0] === "files" && parts.length === 3 && parts[2] === "confirm" && req.method === "POST") return send(res, 200, await confirm(parts[1], await readJson(req)));
      if (p === "/api/sweep" && req.method === "POST") return send(res, 200, await sweep());
      return send(res, 404, { error: "Not found." });
    } catch (err) {
      if (res.headersSent) { res.destroy(); return; }
      const status = err.status || 500;
      if (status === 500) log(`error: ${err.message}`);
      send(res, status, { error: status === 500 ? "The box had a problem. Try again." : err.message });
    }
  }

  return { handle, create, append, done, received, inbox, confirm, sweep, classes, setClasses, status, mine, keys: { phone: phoneKey, daj: dajKey } };
}

async function hashFile(file) {
  const h = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(file), async function* (src) { for await (const c of src) h.update(c); });
  return h.digest("hex");
}

module.exports = { createBox, toWav, nameFor, looksLike, wavHeader, hashFile, LIMITS, KEEP_CONFIRMED, IDLE_LECTURE, VERSION };
