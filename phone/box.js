// DAJ phone box: takes scans and lecture recordings from a phone and keeps them until DAJ has filed them.
// One small Node program with no packages. It runs on an always-on home server (or inside DAJ),
// so the phone never needs DAJ to be open. DAJ collects new files when it opens, then confirms.
// It also carries questions to DAJ and the answers back: DAJ asks the box, so nothing has to reach your computer.
// Rules: a key for each phone and one for DAJ, and the box only knows their fingerprints; size and type limits;
// nothing is deleted before DAJ confirms it, and confirmed files stay 30 more days. Never put this on the
// public internet (no Tailscale Funnel).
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
const IDLE_LECTURE = 3 * 3600 * 1000; // a recording that stops sending is saved as it is. The phone keeps its own copy, and can still go on.
const MAX_PIECE = 8 * 1024 * 1024;
const LIMITS = { scan: 300 * 1024 * 1024, lecture: 2 * 1024 * 1024 * 1024 };
const MIN_FREE = 1024 * 1024 * 1024;
const HEADER = 44; // a WAV header, for recordings made in the page
const PCM_RATE = 16000;
const TYPES = {
  scan: { ".pdf": "pdf", ".jpg": "jpeg", ".jpeg": "jpeg", ".png": "png", ".heic": "ftyp", ".heif": "ftyp" },
  lecture: { ".wav": "wav", ".m4a": "ftyp", ".mp4": "ftyp", ".aac": "aac", ".mp3": "mp3", ".webm": "webm", ".ogg": "ogg" },
};
const LABELS = new Set(["notes", "homework", "slides", "handout", "lab", "photo"]);
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // none that look alike
const CODE_TRIES = 5;
const CODE_USES = 5; // an iPhone needs two: Safari and the app on the Home Screen don't share what they know
const ID = /^[0-9a-f]{32}$/;
const COURSE = /^[A-Za-z0-9][A-Za-z0-9 &-]{0,19}$/;
const TAKEN = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/;

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const hashKey = (k) => crypto.createHash("sha256").update(String(k)).digest();
const newKey = () => crypto.randomBytes(32).toString("base64url");
const newCode = () => Array.from({ length: 8 }, () => CODE_LETTERS[crypto.randomInt(CODE_LETTERS.length)]).join("");
const plainCode = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");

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

/**
 * dir: where files, phones and questions are kept. dajHash: the SHA-256 of DAJ's key, which only DAJ has.
 * now: a clock, for tests. freeBytes: how much room is left, for tests.
 */
function createBox({ dir, dajHash, now = () => Date.now(), freeBytes = null, limits = LIMITS, log = () => {}, ffmpeg = "" }) {
  if (!/^[0-9a-f]{64}$/.test(String(dajHash || ""))) throw new Error("The box needs the fingerprint of DAJ's key. DAJ makes it: Settings, then Phone.");
  const dajPrint = Buffer.from(dajHash, "hex");
  const items = path.join(dir, "items");
  fs.mkdirSync(items, { recursive: true });
  const classesFile = path.join(dir, "classes.json");
  const read = (file, empty) => { try { return JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")); } catch { return empty; } };
  const write = (file, value) => { fs.writeFileSync(path.join(dir, `${file}.tmp`), JSON.stringify(value), { mode: 0o600 }); fs.renameSync(path.join(dir, `${file}.tmp`), path.join(dir, file)); };
  let phones = read("phones.json", []); // { id, name, print, at }
  let questions = read("questions.json", []); // { id, phone, course, text, picture, at, state, html, answeredAt }
  let pairing = null; // the code that is open right now: { print, until, tries }
  let dajAt = 0; // when DAJ last asked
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
  /** Is there room? The server's other apps need some too, so the last 5% of the disk stays free. */
  async function room(bytes = 0, share = 1) {
    const s = freeBytes ? { free: await freeBytes(), size: 0 } : await fsp.statfs(dir).then((d) => ({ free: d.bavail * d.bsize, size: d.blocks * d.bsize }));
    if (s.free - bytes < Math.max(MIN_FREE, s.size * 0.05) * share) throw fail("The box is almost full. Free up space on the server first.", 507);
    return s.free;
  }
  const dataBytes = async (m) => Math.max(0, (await fsp.stat(dataFile(m.id))).size - (m.pcm ? HEADER : 0));

  // ---------- who is asking ----------
  // Keys are 32 random bytes, so guessing one is hopeless and nobody gets locked out for trying. Only the short pairing code has a limit.
  function who(req) {
    const m = /^Bearer (.+)$/.exec(String(req.headers.authorization || ""));
    if (m) {
      const print = hashKey(m[1].trim());
      if (crypto.timingSafeEqual(print, dajPrint)) { dajAt = now(); return { daj: true }; }
      const phone = phones.find((p) => crypto.timingSafeEqual(print, Buffer.from(p.print, "hex")));
      if (phone) return { daj: false, phone: phone.id };
    }
    throw fail("Pair this phone again: DAJ doesn't know it.", 401);
  }

  // ---------- pairing: DAJ opens a code for a few minutes, you type it on each phone ----------
  function openPairing(minutes) {
    const code = newCode();
    pairing = { print: hashKey(code), until: now() + Math.min(24 * 60, Math.max(1, Number(minutes) || 15)) * 60000, tries: 0, uses: 0 };
    return { code: `${code.slice(0, 4)}-${code.slice(4)}`, until: pairing.until };
  }
  function pair({ code, name }) {
    if (!pairing || now() > pairing.until) { pairing = null; throw fail("That code has run out. Make a new one in DAJ: Settings, then Phone.", 403); }
    if (!crypto.timingSafeEqual(hashKey(plainCode(code)), pairing.print)) {
      if (++pairing.tries >= CODE_TRIES) pairing = null;
      throw fail(pairing ? "That isn't the code. Check it in DAJ." : "Too many wrong tries. Make a new code in DAJ.", 403);
    }
    if (++pairing.uses >= CODE_USES) pairing = null;
    const key = newKey();
    const phone = { id: crypto.randomBytes(8).toString("hex"), name: String(name || "Phone").replace(/[^\p{L}\p{N} .'-]/gu, "").trim().slice(0, 40) || "Phone", print: hashKey(key).toString("hex"), at: now() };
    write("phones.json", [...phones, phone]);
    phones = [...phones, phone];
    log(`paired ${phone.name}`);
    return { key, name: phone.name };
  }
  const listPhones = () => ({ phones: phones.map(({ id, name, at }) => ({ id, name, at })) });
  function forget(id) {
    const left = phones.filter((p) => p.id !== id);
    write("phones.json", left);
    phones = left; // what it sent stays until DAJ has it
    return listPhones();
  }

  // ---------- classes, sent by DAJ so the phone has buttons while DAJ is closed ----------
  async function classes() {
    try { return JSON.parse(await fsp.readFile(classesFile, "utf8")); } catch { return { classes: [] }; }
  }
  async function setClasses(list) {
    if (!Array.isArray(list) || list.length > 60) throw fail("Send up to 60 classes.");
    const clean = [];
    for (const c of list) {
      const code = String(c?.code || "").trim();
      if (!COURSE.test(code)) continue;
      const time = (v) => (/^\d\d:\d\d$/.test(String(v || "")) ? v : "");
      clean.push({ code, name: String(c.name || "").slice(0, 60), days: (Array.isArray(c.days) ? c.days : []).filter((d) => /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/.test(d)), start: time(c.start), end: time(c.end) });
    }
    const value = { classes: clean, at: now() };
    await fsp.writeFile(`${classesFile}.tmp`, JSON.stringify(value, null, 2), "utf8");
    await fsp.rename(`${classesFile}.tmp`, classesFile);
    return value;
  }

  // ---------- uploads ----------
  /** The phone makes the ID, so asking twice for the same item never makes two of it. */
  const create = (body, phone = "") => locked(ID.test(String(body.id)) ? body.id : "", async () => {
    if (!ID.test(String(body.id))) throw fail("That upload has no ID.");
    const before = await load(body.id).catch(() => null);
    if (before) { owned(before, phone); return received(before.id); }
    const kind = body.kind === "lecture" ? "lecture" : body.kind === "scan" ? "scan" : "";
    if (!kind) throw fail("Choose Scan or Record.");
    const course = String(body.course || "").trim();
    if (course && !COURSE.test(course)) throw fail("That isn't a class."); // one DAJ no longer has goes to its folder to sort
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
    await room(size || 0);
    const { id } = body;
    await fsp.mkdir(folder(id), { recursive: true });
    await fsp.writeFile(dataFile(id), pcm ? wavHeader(0) : Buffer.alloc(0));
    const meta = { id, kind, course, label, takenAt, ext, pcm, size, name: nameFor({ kind, course, label, takenAt, ext }), state: "receiving", createdAt: now(), lastPiece: now(), partial: false, phone };
    await store(meta);
    log(`new ${kind} ${meta.name}`);
    return { ...view(meta), received: 0 };
  });
  const owned = (meta, phone) => { if ((meta.phone || "") !== phone) throw fail("Not found.", 404); return meta; };

  const append = (id, offset, bytes, phone = "") => locked(id, async () => {
    const meta = owned(await load(id), phone);
    if (meta.state === "ready" && meta.partial && meta.pcm) Object.assign(meta, { state: "receiving", partial: false }); // saved after a long silence, but the phone is back
    if (meta.state !== "receiving") throw fail("That upload is already finished.", 409);
    const have = await dataBytes(meta);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > have || (meta.pcm && (offset % 2 || bytes.length % 2))) throw fail("That piece is out of order.", 409);
    const end = offset + bytes.length;
    if (end > (meta.size ?? limits[meta.kind])) throw fail("That's more than the file's size.", 413);
    if (end > have) await room(0, 0.5);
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
  const done = (id, body = {}, phone = "") => locked(id, async () => {
    const meta = owned(await load(id), phone);
    if (meta.state === "ready" && meta.partial && !body.partial && body.bytes === (await dataBytes(meta))) return view(await store(Object.assign(meta, { partial: false }))); // saved after a silence, but it was all there
    if (meta.state === "ready" || meta.state === "confirmed") return view(meta); // said twice: fine
    if (meta.state !== "receiving") throw fail(meta.error || "That upload can't be finished.", 409);
    const have = await dataBytes(meta);
    const all = meta.size ?? body.bytes ?? have;
    if (have !== all) throw fail(`Only ${have} of ${all} bytes arrived. Keep sending.`, 409);
    if (body.sha256) {
      const sha = await hashFile(dataFile(id), meta.pcm ? HEADER : 0);
      if (sha !== String(body.sha256).toLowerCase()) throw fail("The file changed on the way. Send it again.", 422);
    }
    return view(await seal(meta, !!body.partial));
  });

  async function received(id, phone = null) {
    const meta = await load(id);
    if (phone !== null) owned(meta, phone);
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

  // ---------- questions to DAJ ----------
  // DAJ holds a request open until there's a question, and the phone until there's more of an answer, so both are quick without knocking all the time.
  let rev = Math.max(now(), ...questions.map((q) => q.rev || 0)); // grows with every change and never counts back, so a phone gets only what's new since it last asked
  const waiting = new Set();
  const changed = () => { for (const go of waiting) go(); waiting.clear(); };
  async function until(test, seconds, gone) {
    const end = Date.now() + Math.min(25, Math.max(0, Number(seconds) || 0)) * 1000;
    while (!test() && Date.now() < end && !gone?.()) {
      await new Promise((go) => { waiting.add(go); setTimeout(() => { waiting.delete(go); go(); }, Math.min(5000, end - Date.now())); });
    }
  }
  const openQuestions = () => questions.filter((q) => q.state !== "done");
  function ask(body, phone) {
    const text = String(body.text || "").trim();
    if (!ID.test(String(body.id)) || !text || text.length > 8000) throw fail("Type a question first (up to 8,000 characters).");
    if (!questions.some((q) => q.id === body.id)) {
      if (openQuestions().length >= 50) throw fail("50 questions are waiting for DAJ already. Open DAJ first.", 429);
      const course = COURSE.test(String(body.course || "")) ? body.course : "";
      const q = { id: body.id, phone, course, text, picture: ID.test(String(body.picture)) ? body.picture : "", at: now(), state: "waiting", html: "", rev: ++rev };
      write("questions.json", [...questions, q]);
      questions.push(q);
      changed();
    }
    return { ok: true };
  }
  const answers = (phone, seen = 0) => ({ rev, dajAt, questions: questions.filter((q) => q.phone === phone).slice(-40).filter((q) => !(q.rev <= seen)).map(({ phone: _, rev: __, ...q }) => q) });
  /** DAJ sends the answer as it grows. Only a finished one is written to the disk. */
  function answer(id, body) {
    const q = questions.find((x) => x.id === id);
    if (!q) throw fail("Not found.", 404);
    if (q.state === "done" && !body.done) return { ok: true }; // a piece that comes late doesn't open a finished answer again
    Object.assign(q, { html: String(body.html || "").slice(0, 400000), state: body.done ? "done" : "answering", rev: ++rev, ...(body.done ? { answeredAt: now() } : {}) });
    if (body.done) write("questions.json", questions);
    changed();
    return { ok: true };
  }

  /** Save stopped phone recordings, and remove what DAJ confirmed or answered more than 30 days ago. Nothing else is ever deleted, except uploads that never got a single byte. */
  async function sweep() {
    let removed = 0, sealed = 0;
    const kept = questions.filter((q) => !(q.answeredAt && now() - q.answeredAt > KEEP_CONFIRMED));
    if (kept.length < questions.length) { write("questions.json", kept); questions = kept; }
    for (const m of await all()) {
      if (m.state === "confirmed" && now() - m.confirmedAt > KEEP_CONFIRMED) {
        await locked(m.id, () => fsp.rm(folder(m.id), { recursive: true, force: true }));
        removed++;
      } else if (m.state === "receiving" && now() - m.lastPiece > DAY && !(await dataBytes(m).catch(() => 0))) {
        await locked(m.id, () => fsp.rm(folder(m.id), { recursive: true, force: true }));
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
    for (const k of ["size", "bytes", "sha256", "readyAt", "confirmedAt", "filedAs", "error", "ext", "wavSha256", "wavBytes", "wavError"]) if (m[k] != null) out[k] = m[k];
    if (m.pcm || m.wav) out.wav = true; // DAJ can ask for it as 16 kHz WAV
    if (m.pcm) { out.wavSha256 = m.sha256; out.wavBytes = m.bytes; }
    return out;
  }
  async function mine(phone) {
    const list = (await all()).filter((m) => m.phone === phone && !m.wiped).slice(-30).reverse();
    return { dajAt, files: list.map(({ id, kind, course, label, takenAt, state, partial, error, filedAs }) => ({ id, kind, course, label, takenAt, state, partial, error, filedAs })) };
  }
  /** The phone's Wipe button. What DAJ has filed or answered is gone from that phone, and the box keeps its spare copies for the 30 days. What DAJ doesn't have yet goes only when the person says so. */
  async function wipe(phone, everything) {
    for (const { id, state } of (await all()).filter((m) => m.phone === phone && !m.wiped)) {
      if (state === "confirmed" || state === "rejected") await locked(id, async () => store(Object.assign(await load(id), { wiped: true })));
      else if (everything) await locked(id, () => fsp.rm(folder(id), { recursive: true, force: true }));
    }
    questions = questions.filter((q) => q.phone !== phone || !(everything || q.state === "done"));
    write("questions.json", questions);
    return mine(phone);
  }
  async function status() {
    const list = await all();
    const count = (s) => list.filter((m) => m.state === s).length;
    return { ok: true, version: VERSION, receiving: count("receiving"), waiting: count("ready"), filed: count("confirmed"), freeMB: Math.floor((await room(0, 0)) / 1048576), classes: (await classes()).classes.length };
  }

  // ---------- the web side ----------
  const PUBLIC = path.join(__dirname, "public");
  const PAGES = { "/": "index.html", "/index.html": "index.html", "/app.js": "app.js", "/outbox.js": "outbox.js", "/scan.js": "scan.js", "/mic.js": "mic.js", "/mic-worklet.js": "mic-worklet.js", "/sha256.js": "sha256.js", "/style.css": "style.css", "/sw.js": "sw.js", "/manifest.webmanifest": "manifest.webmanifest", "/icon.png": "icon.b64" }; // the picture is kept as text, because the TrueNAS app is one text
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
  async function readJson(req, limit = 64 * 1024) {
    const raw = await readRaw(req, limit);
    if (!raw.length) return {};
    let value;
    try { value = JSON.parse(raw.toString("utf8")); } catch { throw fail("That request wasn't JSON."); }
    return value && typeof value === "object" ? value : {};
  }

  async function handle(req, res) {
    try {
      // Tailscale Funnel marks requests that come from the internet. This box is for your own devices only.
      if (req.headers["tailscale-funnel-request"]) throw fail("This box isn't meant to be on the internet. Turn Funnel off.", 403);
      const url = new URL(req.url, "http://box");
      const p = url.pathname;
      if (req.method === "GET" && Object.hasOwn(PAGES, p)) {
        const file = path.join(PUBLIC, PAGES[p]);
        let body = await fsp.readFile(file).catch(() => null);
        if (!body) return send(res, 404, { error: "Not found." });
        if (file.endsWith(".b64")) body = Buffer.from(body.toString("latin1"), "base64");
        res.writeHead(200, {
          "content-type": MIME[path.extname(PAGES[p] === "icon.b64" ? p : file)], ...SAFE,
          "content-security-policy": "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
          "permissions-policy": "camera=(self), microphone=(self)",
        });
        return res.end(body);
      }
      if (!p.startsWith("/api/")) return send(res, 404, { error: "Not found." });
      if (p === "/api/pair/use" && req.method === "POST") return send(res, 200, pair(await readJson(req)));
      const { daj, phone } = who(req);
      const [part, id, verb] = p.split("/").slice(2); // ["uploads", id, "done"]
      const is = (method, ...shape) => req.method === method && shape.length === p.split("/").length - 2 && shape.every((s, i) => s === "*" || s === [part, id, verb][i]);
      if (is("GET", "status")) return send(res, 200, { ...(await status()), role: daj ? "daj" : "phone" });
      if (is("GET", "classes")) return send(res, 200, await classes());
      if (!daj) {
        if (is("GET", "mine")) return send(res, 200, await mine(phone));
        if (is("POST", "wipe")) return send(res, 200, await wipe(phone, (await readJson(req)).everything === true));
        if (is("POST", "uploads")) return send(res, 200, await create(await readJson(req), phone));
        if (is("GET", "uploads", "*")) return send(res, 200, await received(id, phone));
        if (is("PUT", "uploads", "*")) return send(res, 200, await append(id, Number(url.searchParams.get("offset")), await readRaw(req, MAX_PIECE), phone));
        if (is("POST", "uploads", "*", "done")) return send(res, 200, await done(id, await readJson(req), phone));
        if (is("POST", "questions")) return send(res, 200, ask(await readJson(req), phone));
        if (is("GET", "questions")) {
          const seen = Number(url.searchParams.get("rev"));
          await until(() => rev !== seen, url.searchParams.get("wait"), () => res.destroyed);
          return send(res, 200, answers(phone, seen));
        }
        return send(res, 403, { error: "Only DAJ can do that." });
      }
      if (is("PUT", "classes")) return send(res, 200, await setClasses((await readJson(req)).classes));
      if (is("POST", "pair")) return send(res, 200, openPairing((await readJson(req)).minutes));
      if (is("GET", "phones")) return send(res, 200, listPhones());
      if (is("DELETE", "phones", "*")) return send(res, 200, forget(id));
      if (is("GET", "questions", "open")) {
        await until(() => openQuestions().length, url.searchParams.get("wait"), () => res.destroyed);
        return send(res, 200, { questions: openQuestions() });
      }
      if (is("POST", "questions", "*", "answer")) return send(res, 200, answer(id, await readJson(req, 1024 * 1024)));
      if (is("GET", "inbox")) return send(res, 200, await inbox());
      if (is("GET", "files", "*")) {
        const meta = await load(id);
        if (!["ready", "confirmed"].includes(meta.state)) throw fail("That file isn't ready.", 409);
        const asWav = url.searchParams.get("as") === "wav" && meta.wav;
        const file = asWav ? path.join(folder(meta.id), "file.wav") : dataFile(meta.id);
        const st = await fsp.stat(file);
        res.writeHead(200, { "content-type": "application/octet-stream", "content-length": st.size, "x-sha256": asWav ? meta.wavSha256 : meta.sha256, ...SAFE });
        return await pipeline(fs.createReadStream(file), res);
      }
      if (is("POST", "files", "*", "confirm")) return send(res, 200, await confirm(id, await readJson(req)));
      return send(res, 404, { error: "Not found." });
    } catch (err) {
      if (res.headersSent) { res.destroy(); return; }
      const status = err.status || 500;
      if (status === 500) log(`error: ${err.message}`);
      send(res, status, { error: status === 500 ? "The box had a problem. Try again." : err.message });
    }
  }

  return { handle, create, append, done, received, inbox, confirm, sweep, classes, setClasses, status, mine, openPairing, pair, listPhones, forget, ask, answers, answer };
}

async function hashFile(file, start = 0) {
  const h = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(file, { start }), async function* (src) { for await (const c of src) h.update(c); });
  return h.digest("hex");
}

module.exports = { createBox, toWav, nameFor, looksLike, wavHeader, hashFile, LIMITS, KEEP_CONFIRMED, IDLE_LECTURE, VERSION };
