// DAJ lectures: save a recording to disk as it happens, put it in the class folder, then turn it into text.
// Audio goes into DAJ's own data folder about once a second, so a crash loses almost nothing.
// Nothing is uploaded: whisper.cpp runs on this computer.
"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const organizer = require("./organizer");
const { DOC_EXT, ENGINEERING, TEXT_EXT: PLAIN_EXT, extractFile, readPlain } = require("./reader");

const RATE = 16000; // samples per second, 16-bit mono: about 115 MB an hour
const BYTES_PER_SECOND = RATE * 2;
const HEADER = 44;
const MAX_SECONDS = 8 * 3600;
const MIN_FREE = 500 * 1024 * 1024;
const NAME_RULE = "{course}[L{lecture}][T{topic}]-Lecture-{mm}-{dd}";
const FOLDER = "Lectures";
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp"]);
const TEXT_EXT = new Set([".txt", ".md", ".markdown", ".csv", ".tex", ".html", ".htm"]);

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const pad = (n) => String(n).padStart(2, "0");
const clock = (seconds) => {
  const s = Math.floor(seconds);
  return `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};

function wavHeader(bytes) {
  const h = Buffer.alloc(HEADER);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + bytes, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(BYTES_PER_SECOND, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(bytes, 40);
  return h;
}

/** Join whisper's short pieces into timed paragraphs of roughly half a minute, ending at a sentence when possible. */
function paragraphs(segments) {
  const out = [];
  let current = null;
  const add = (at, end, text) => {
    if (current && (at - current.end > 4 || (at - current.at >= 30 && /[.?!]["')]?$/.test(current.text)) || at - current.at >= 90)) current = null;
    if (!current) out.push(current = { at, text: "", end });
    current.text += (current.text ? " " : "") + text;
    current.end = end;
  };
  for (const s of segments || []) {
    const text = String(s.text || "").trim();
    if (!text) continue;
    const at = (s.offsets?.from || 0) / 1000;
    const end = (s.offsets?.to || 0) / 1000;
    const sentence = text.match(/^(.*?[.?!])\s+(\S.*)$/s);
    if (current && sentence && end - current.at >= 30) { // a sentence ends partway through, so estimate when
      const middle = at + (end - at) * (sentence[1].length / text.length);
      add(at, middle, sentence[1]);
      add(middle, end, sentence[2]);
    } else {
      add(at, end, text);
    }
  }
  return out.map((p) => ({ at: Math.round(p.at * 10) / 10, text: p.text }));
}

const transcriptText = (title, parts) => `${title}
Typed by a computer from the recording, so names, numbers and equations can be wrong. Check important parts against the audio.

${parts.map((p) => `[${clock(p.at)}] ${p.text}`).join("\n\n") || "(No speech was found in this recording.)"}
`;

// ---------- related notes ----------

const COMMON = new Set(("about above after again also always another around back because been before being below between both came cannot come could does doing done down during each even every everyone example first from give goes going good have having here homework into just kind know last lecture like little look made make many maybe more most much must need next note okay only other over page part people please point problem quiz really remember right said same second should show slide some something start still such sure take than thank that their them then there these they thing think this those three through time today topic under until used uses using very want monday tuesday wednesday thursday friday week well were what when where which while will with without work would yeah year your class course professor student chapter").split(" "));

/** Word counts with plurals folded together, leaving out short and everyday words. */
function keywords(text) {
  const counts = new Map();
  for (const w of String(text).toLowerCase().match(/\p{L}{4,}/gu) || []) {
    const key = w.replace(/(ss|sh|ch|x)es$/, "$1").replace(/([^s])s$/, "$1");
    if (!COMMON.has(w) && !COMMON.has(key)) counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

/** Rank files by shared words that few other files have, plus the same day or lecture number. */
function rankRelated(lecture, files) {
  const said = keywords(lecture.text);
  const docs = files.map((f) => ({ ...f, words: keywords(f.text) }));
  const inFiles = new Map();
  for (const d of docs) for (const w of d.words.keys()) inFiles.set(w, (inFiles.get(w) || 0) + 1);
  return docs.map((d) => {
    const shared = [...d.words.keys()].filter((w) => said.has(w))
      .map((w) => ({ w, n: Math.log(1 + said.get(w)) * Math.log(1 + (docs.length + 1) / inFiles.get(w)) })).sort((a, b) => b.n - a.n);
    const sameDay = !!lecture.date && d.date === lecture.date;
    const sameLecture = !!lecture.lecture && d.lecture === lecture.lecture;
    const why = [];
    if (sameDay) why.push("same day");
    if (sameLecture) why.push(`lecture ${lecture.lecture}`);
    if (shared.length >= 2) why.push(`both mention ${shared.slice(0, 4).map((s) => s.w).join(", ")}`);
    const score = (shared.length >= 2 ? shared.slice(0, 12).reduce((n, s) => n + s.n, 0) : 0) + (sameDay ? 4 : 0) + (sameLecture ? 4 : 0);
    return { path: d.path, why: why.join("; "), score };
  }).filter((d) => d.why).sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, 8).map(({ path: p, why }) => ({ path: p, why }));
}

const texts = new Map();
const emptyAt = new Map(); // a PDF with no text: which scans.js generation it was last checked at
let cacheDir = ""; // text already read from files, kept on disk so each file is read only once
let scanGeneration = () => 0;
/** Keep the text DAJ reads from files in this folder. `scans` (scans.js) supplies text read from scanned PDFs. */
const keepTexts = (dir, scans) => { cacheDir = dir; if (scans) scanGeneration = scans.generation; };
async function textOf(f) {
  const ext = path.extname(f.full).toLowerCase();
  const isDoc = DOC_EXT.has(ext);
  if (!isDoc && (!(TEXT_EXT.has(ext) || PLAIN_EXT.has(ext)) || f.size > 2e6)) return "";
  const key = `${f.full}|${f.size}|${f.mtime.getTime()}${ENGINEERING.has(ext) ? "|3" : ""}`; // the number goes up when DAJ reads these files better
  const rescan = ext === ".pdf" && texts.get(key) === "" && emptyAt.get(key) !== scanGeneration(); // a scan may have been read since
  if (!texts.has(key) || rescan) {
    if (texts.size > 4000) { texts.clear(); emptyAt.clear(); }
    const saved = cacheDir && path.join(cacheDir, crypto.createHash("sha1").update(key).digest("hex") + ".txt");
    let text = saved ? await fsp.readFile(saved, "utf8").catch(() => null) : null;
    if (text === "" && ext === ".pdf") text = null; // 0.3.0 kept "" for scans: read again, so a scan read since shows up
    if (text === null) {
      const read = isDoc ? extractFile(f.full, { maxPages: 60, maxChars: 80000 }).then((r) => r.text) : readPlain(f.full).then((t) => t.slice(0, 80000));
      text = await read.catch(() => "");
      if (!text && ext === ".pdf") emptyAt.set(key, scanGeneration()); // not kept on disk, so a scan read later shows up
      else if (saved) await fsp.mkdir(cacheDir, { recursive: true }).then(() => fsp.writeFile(saved, text, "utf8")).catch(() => {});
    }
    texts.set(key, text);
  }
  return texts.get(key);
}

// ---------- recordings ----------

function createLectures({ dir, getConfig, speech = null }) {
  const locks = new Map();
  const progress = new Map();
  let child = null;
  let closing = false;
  let queue = Promise.resolve();

  const canTranscribe = () => !!speech && [speech.exe, speech.model, speech.vad].every((f) => fs.existsSync(f));
  const folder = (id) => {
    if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) throw fail("Recording not found.", 404);
    return path.join(dir, id);
  };
  const working = (id) => path.join(folder(id), "audio.wav");

  /** One change at a time per recording. */
  function locked(id, action) {
    const next = (locks.get(id) || Promise.resolve()).then(action);
    const settled = next.catch(() => {});
    locks.set(id, settled);
    settled.then(() => { if (locks.get(id) === settled) locks.delete(id); });
    return next;
  }
  async function load(id) {
    const file = path.join(folder(id), "lecture.json");
    try {
      return JSON.parse(await fsp.readFile(file, "utf8"));
    } catch {
      throw fail("Recording not found.", 404);
    }
  }
  async function store(meta) {
    const file = path.join(folder(meta.id), "lecture.json");
    await fsp.writeFile(`${file}.tmp`, JSON.stringify(meta, null, 2), "utf8");
    for (let tries = 0; ; tries++) {
      try {
        await fsp.rename(`${file}.tmp`, file);
        return meta;
      } catch (err) { // Windows refuses while something else is reading the file
        if (tries >= 20 || !["EPERM", "EACCES", "EBUSY"].includes(err.code)) throw err;
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  }
  const audioBytes = async (id) => {
    const size = Math.max(0, (await fsp.stat(working(id))).size - HEADER);
    return size - (size % 2);
  };
  const readParts = async (id) => JSON.parse(await fsp.readFile(path.join(folder(id), "parts.json"), "utf8").catch(() => "[]"));

  async function list() {
    const out = [];
    for (const id of await fsp.readdir(dir).catch(() => [])) {
      const meta = await load(id).catch(() => null);
      if (!meta) continue;
      if (meta.state === "recording") meta.seconds = (await audioBytes(id).catch(() => 0)) / BYTES_PER_SECOND;
      out.push({ ...meta, progress: progress.get(id) || 0, audioMissing: !!meta.audio && !fs.existsSync(meta.audio), canRetry: meta.state === "failed" && fs.existsSync(working(id)) });
    }
    return out.sort((a, b) => b.startedAt - a.startedAt);
  }

  /** startedAt: when a recording made elsewhere (DAJ's phone page) began, so it gets that day's name. */
  async function start({ startedAt } = {}) {
    const began = Number.isSafeInteger(startedAt) && startedAt > Date.now() - 366 * 86400000 && startedAt < Date.now() + 86400000 ? startedAt : Date.now();
    await fsp.mkdir(dir, { recursive: true });
    const disk = await fsp.statfs(dir);
    if (disk.bavail * disk.bsize < MIN_FREE) throw fail("There isn't enough free space to record. Free up at least 500 MB first.");
    const id = crypto.randomUUID();
    await fsp.mkdir(folder(id));
    await fsp.writeFile(working(id), wavHeader(0), { flag: "wx" });
    return store({ id, startedAt: began, state: "recording", seconds: 0 });
  }

  /** Write one piece at its place in the recording. Sending the same piece twice is harmless. */
  const append = (id, offset, bytes) => locked(id, async () => {
    if ((await load(id)).state !== "recording") throw fail("That recording already ended.", 409);
    const size = await audioBytes(id);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset % 2 || bytes.length % 2 || offset > size) throw fail("That piece of audio is out of order.", 409);
    if (offset + bytes.length > MAX_SECONDS * BYTES_PER_SECOND) throw fail("Recordings can be up to 8 hours long.", 413);
    const handle = await fsp.open(working(id), "r+");
    try {
      let done = 0;
      while (done < bytes.length) done += (await handle.write(bytes, done, bytes.length - done, HEADER + offset + done)).bytesWritten;
    } finally {
      await handle.close();
    }
    return { bytes: Math.max(size, offset + bytes.length) };
  });

  /** End a recording and put a checked copy in the class folder. Also used to recover one after a crash. */
  const finish = (id, details = {}) => locked(id, async () => {
    const meta = await load(id);
    if (meta.state !== "recording") throw fail("That recording was already saved.", 409);
    const config = await getConfig();
    const course = String(details.course || "");
    const cls = config.classes.find((c) => c.code === course);
    if (course && !cls) throw fail("Choose one of your classes.");
    for (const key of ["lecture", "topic"]) if (details[key] && !/^\d{1,3}$/.test(details[key])) throw fail(`The ${key} must be a number.`);
    const bytes = await audioBytes(id);
    if (!bytes) throw fail("Nothing was recorded.");
    const handle = await fsp.open(working(id), "r+");
    try {
      await handle.truncate(HEADER + bytes);
      await handle.write(wavHeader(bytes), 0, HEADER, 0);
      await handle.sync();
    } finally {
      await handle.close();
    }

    const root = await organizer.destinationRoot(config);
    const item = { course: course || "Unsorted", lecture: String(details.lecture || ""), topic: String(details.topic || ""), date: organizer.toIsoDate(new Date(meta.startedAt)) };
    const target = path.join(root, ...(course ? organizer.folderFor(config, course) : []), course ? FOLDER : `Unsorted ${FOLDER}`);
    const stem = path.parse(organizer.buildName(NAME_RULE, item, "audio.wav")).name;
    // Recordings go in Audio and their transcripts in Transcripts, so the AI only ever reads the transcripts.
    let name = stem;
    for (let n = 2; fs.existsSync(path.join(target, "Audio", `${name}.wav`)) || fs.existsSync(path.join(target, "Transcripts", `${name}.txt`)); n++) name = `${stem}-${n}`;
    const audio = path.join(target, "Audio", `${name}.wav`);
    const st = await fsp.lstat(working(id));
    await organizer.copyOne(root, { source: working(id), target: audio, size: st.size, mtimeMs: st.mtimeMs, sha256: await organizer.hashFile(working(id)) });
    Object.assign(meta, {
      course, className: cls?.name || "", lecture: item.lecture, topic: item.topic, date: item.date, seconds: bytes / BYTES_PER_SECOND,
      root, audio, transcript: "", error: "", state: canTranscribe() ? "waiting" : "audio-only",
    });
    await store(meta);
    if (meta.state === "waiting") enqueue(id);
    else await fsp.unlink(working(id)).catch(() => {});
    return meta;
  });

  /** Remove a recording that was never saved. Saved ones are the user's files, so DAJ leaves them alone. */
  const discard = (id) => locked(id, async () => {
    if ((await load(id)).state !== "recording") throw fail("That recording is already saved in your class folder.", 409);
    // Only the files DAJ made, by name, so this can never reach anything else.
    for (const name of ["audio.wav", "lecture.json", "lecture.json.tmp"]) await fsp.rm(path.join(folder(id), name), { force: true });
    await fsp.rmdir(folder(id));
    return { ok: true };
  });

  /** Hide saved lectures from the list, or show them again. Their audio and transcripts stay in the class folders. */
  async function hide(ids, hidden = true) {
    let changed = 0;
    for (const id of Array.isArray(ids) ? ids.slice(0, 5000) : []) {
      if (typeof id !== "string" || !/^[0-9a-f-]{36}$/.test(id)) continue;
      await locked(id, async () => {
        const meta = await load(id).catch(() => null);
        if (!meta || !["done", "failed"].includes(meta.state) || !!meta.hidden === hidden) return;
        if (hidden) meta.hidden = true; else delete meta.hidden;
        await store(meta);
        changed++;
      });
    }
    return { changed };
  }

  // ---------- speech to text ----------

  function runWhisper(id, meta) {
    const cwd = folder(id);
    const rel = (f) => path.relative(cwd, f); // relative paths also work when the user's name has accents
    const threads = Math.max(2, Math.min(12, Math.floor(os.cpus().length / 2)));
    const args = ["-m", rel(speech.model), "-f", "audio.wav", "-t", String(threads), "--vad", "-vm", rel(speech.vad), "-sns", "-mc", "64",
      "-oj", "-of", "speech", "-np", "-pp", "--prompt", `Class lecture. ${`${meta.course} ${meta.className}`.trim() || "Notes"}.`];
    return new Promise((resolve, reject) => {
      const proc = spawn(speech.exe, args, { cwd, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
      child = proc;
      proc.once("spawn", () => { try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not important */ } });
      proc.stderr.setEncoding("utf8").on("data", (d) => {
        const last = [...d.matchAll(/progress\s*=\s*(\d+)%/g)].pop();
        if (last) progress.set(id, Math.min(100, Number(last[1])));
      });
      proc.once("error", () => { child = null; reject(new Error("The speech engine couldn't start.")); });
      proc.once("close", (code) => { child = null; code === 0 ? resolve() : reject(new Error("The speech engine stopped early.")); });
    });
  }

  async function transcribe(id) {
    if (closing) return;
    const meta = await load(id);
    if (meta.state !== "waiting" && meta.state !== "transcribing") return;
    try {
      await store(Object.assign(meta, { state: "transcribing", error: "" }));
      const output = path.join(folder(id), "speech.json");
      await fsp.rm(output, { force: true });
      await runWhisper(id, meta);
      const parts = paragraphs(JSON.parse(await fsp.readFile(output, "utf8")).transcription);
      const title = `${meta.course || "Lecture"}${meta.className ? ` ${meta.className}` : ""}${meta.lecture ? `, lecture ${meta.lecture}` : ""}${meta.topic ? `, topic ${meta.topic}` : ""} (${meta.date})`;
      const inAudio = path.basename(path.dirname(meta.audio)) === "Audio"; // older recordings have their transcript beside them
      const stem = path.join(path.dirname(meta.audio), ...(inAudio ? ["..", "Transcripts"] : []), path.basename(meta.audio, ".wav"));
      await organizer.safeMkdir(meta.root, path.dirname(stem));
      let file = `${stem}.txt`;
      for (let n = 2; fs.existsSync(file); n++) file = `${stem}-transcript-${n}.txt`;
      await fsp.writeFile(path.join(folder(id), "parts.json"), JSON.stringify(parts), "utf8");
      await fsp.writeFile(file, transcriptText(title, parts), { encoding: "utf8", flag: "wx" });
      await store(Object.assign(meta, { state: "done", transcript: file }));
      await Promise.all([working(id), output].map((f) => fsp.unlink(f).catch(() => {}))); // the class folder has the checked copy
    } catch (err) {
      if (closing) return; // picked up again next time DAJ opens
      await store(Object.assign(meta, { state: "failed", error: err.message })).catch(() => {});
    } finally {
      progress.delete(id);
    }
  }
  function enqueue(id) { queue = queue.then(() => transcribe(id)).catch(() => {}); }

  const retry = (id) => locked(id, async () => {
    const meta = await load(id);
    if (meta.state !== "failed" || !fs.existsSync(working(id))) throw fail("That recording can't be retried.", 409);
    if (!canTranscribe()) throw fail("DAJ's speech engine is missing from its folder.");
    await store(Object.assign(meta, { state: "waiting", error: "" }));
    enqueue(id);
    return meta;
  });

  /** Continue any transcripts that were interrupted when DAJ last closed. */
  async function resume() {
    if (!canTranscribe()) return;
    for (const m of (await list()).reverse()) if (m.state === "waiting" || m.state === "transcribing") enqueue(m.id);
  }

  async function details(id) {
    const meta = await load(id);
    return { ...meta, progress: progress.get(id) || 0, parts: await readParts(id), text: meta.transcript ? await fsp.readFile(meta.transcript, "utf8").catch(() => "") : "" };
  }

  /** Files in the same class folder that go with this lecture. The reference folder is never read. */
  async function related(id) {
    const meta = await load(id);
    if (!meta.course || !meta.audio) return { files: [] };
    const base = path.dirname(path.dirname(meta.audio));
    const { reference } = await getConfig();
    const exclude = [path.dirname(meta.audio), ...(reference ? [await organizer.realish(reference)] : [])];
    const files = [];
    for (const f of (await organizer.walk(base, { exclude, maxFiles: 400 })).files) {
      if (meta.transcript && !path.relative(meta.transcript, f.full)) continue; // its own words
      const name = path.basename(f.full);
      // Organized copies have the class date in their name, such as -01-22. For other photos, use the file's own date.
      const named = name.match(/-(\d\d)-(\d\d)(?:-\d+)?\.[^.]+$/);
      const isImage = IMAGE_EXT.has(path.extname(name).toLowerCase());
      const date = named ? `${meta.date.slice(0, 4)}-${named[1]}-${named[2]}` : isImage ? organizer.toIsoDate(f.mtime) : "";
      files.push({ path: path.relative(base, f.full), date, lecture: organizer.guessNumbers(name).lecture, text: await textOf(f) });
    }
    return { files: rankRelated({ text: (await readParts(id)).map((p) => p.text).join(" "), date: meta.date, lecture: meta.lecture }, files) };
  }

  /** The full path of a lecture's audio, or of one file in its class folder. */
  async function locate(id, rel) {
    const meta = await load(id);
    if (!meta.audio) throw fail("That recording isn't saved yet.");
    const base = path.dirname(path.dirname(meta.audio));
    const full = rel ? path.resolve(base, String(rel)) : meta.audio;
    if (rel && !organizer.within(full, base)) throw fail("That file is outside the class folder.", 403);
    const st = await fsp.lstat(full).catch(() => null);
    if (!st || !st.isFile()) throw fail("That file was moved or deleted.", 404);
    return { full, size: st.size };
  }

  function close() {
    closing = true;
    if (child) child.kill();
  }

  return { list, hide, start, append, finish, discard, retry, resume, details, related, locate, close, canTranscribe };
}

module.exports = { createLectures, wavHeader, paragraphs, transcriptText, rankRelated, keywords, COMMON, textOf, keepTexts, clock, BYTES_PER_SECOND };
