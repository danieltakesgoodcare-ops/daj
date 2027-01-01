// DAJ - local-first research and project assistant.
// Zero dependencies: needs only Node.js 18 or newer.
// The server listens on 127.0.0.1 only and talks to model servers on this computer. The one exception is online.js,
// which stays off until the user adds their own key and picks an online model.

const http = require("http");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const os = require("os");
const organizer = require("./organizer");
const reader = require("./reader");
const { openPicture, hasPicture } = require("./photo");
const mplab = require("./mplab");
const { simulateText, graphs } = require("./simulate");
const { createLectures, keepTexts } = require("./lectures");
const { createInbox } = require("./inbox");
const search = require("./search");
const { SEMESTER, createCourses, titleRequest, readTitle } = require("./courses");
const overlap = require("./overlap");
const { createCatalog } = require("./catalog");
const { createVoice } = require("./voice");
const { createOnline } = require("./online");
const { createCalendars } = require("./calendar");
const { createGoogle } = require("./google");
const { createDrive } = require("./gdrive");
const { createCalSync } = require("./calsync");
const { saveJson } = require("./save");
const { createMemory } = require("./memory");
const { REASONING_MODEL } = require("./public/auto-model");
const { createShared } = require("./shared");
const { createClassLinks } = require("./classlink");
const { createCommunity } = require("./community");
const { createSpaces } = require("./spaces");
const makers = require("./makers");
const { createStudio, KINDS: STUDIO_KINDS, REPORTS, asMarkdown, noteFiles } = require("./studio");
const { createSpaced } = require("./spaced");
const { createExams } = require("./exams");
const { createTutor } = require("./tutor");
const { createToday } = require("./today");
const { createSemester } = require("./semester");
const { createScans } = require("./scans");
const { createPickup } = require("./pickup");
const { createPhoneAnswers } = require("./phone-answers");
const { sameSite } = require("./door");

let PORT = Number(process.env.DAJ_PORT || 4747);
let engine = null; // DAJ's built-in AI, when running as the desktop app
let catalog = null; // more models to download for it
let updater = null; // keeps the installed app up to date (updater.js)
let google = null; // Google sign-in (google.js), only in the desktop app
let gdrive = null; // class folders copied to Google Drive (gdrive.js)
let planners = null; // due dates to Google Calendar, Google Tasks and iCloud Calendar (calsync.js)
// The mirror folder (for example in Google Drive) gets a copy of every organized file: after each sort, and every 30 minutes.
const mirrored = { at: 0, copied: 0, total: 0, problem: "", running: false };
let mirrorTimer = null;
async function runMirror() {
  const config = await readOrganizer();
  const toDrive = !!gdrive && (await google.has("drive").catch(() => false));
  if ((!config.mirror && !toDrive) || mirrored.running) return;
  mirrored.running = true;
  try {
    const problems = [];
    if (config.mirror) {
      const r = await organizer.mirror(config);
      Object.assign(mirrored, { at: Date.now(), copied: r.copied, total: r.copied + r.already });
      if (r.failed.length) problems.push(`${r.failed.length} file(s) couldn't be copied, such as ${r.failed[0].path}: ${r.failed[0].error}`);
    }
    if (toDrive && config.destination) {
      // Google Drive, straight from DAJ: no Drive app needed on this computer.
      try {
        const r = await gdrive.sync((await organizer.mirrorList(config)).files);
        mirrored.drive = { at: Date.now(), copied: r.copied, total: r.copied + r.already };
        if (r.failed.length) problems.push(`${r.failed.length} file(s) couldn't go to Google Drive, such as ${r.failed[0].path}: ${r.failed[0].error}`);
      } catch (err) {
        problems.push(`Google Drive: ${err.message}`);
      }
    }
    mirrored.problem = problems.join(" ");
  } finally {
    mirrored.running = false;
  }
}
function mirrorSoon(ms = 15000) {
  clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(() => runMirror().catch((err) => { mirrored.problem = err.message; }), ms);
  mirrorTimer.unref?.();
}
let restartNow = null; // closes DAJ so an update can go in, then opens it again
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = process.env.DAJ_DATA || path.join(ROOT, "data");
const scans = createScans({ dir: path.join(DATA_DIR, "scans") }); // text read from scanned PDFs, so each is read once
reader.useScans(scans);
keepTexts(path.join(DATA_DIR, "text-cache"), scans);
const CONV_DIR = path.join(DATA_DIR, "conversations");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const ORGANIZER_FILE = path.join(DATA_DIR, "organizer.json");
const SAMPLE_DIR = path.join(DATA_DIR, "sample"); // made by DAJ 0.2 and older
let lectures = null;
const pickup = createPickup({ file: path.join(DATA_DIR, "phone.json"), workDir: path.join(DATA_DIR, "phone"), getConfig: () => readOrganizer(), getLectures: () => lectures, onScan: (f) => scanCopies.add(f), onScanRead: (f) => scanCopies.finish(f) });
const READ_PAGE = { timeoutMs: 10 * 60000, maxTokens: 3000 }; // a computer without a graphics card can take minutes a page
let chatting = 0; // answers going to DAJ's page right now
const phoneAnswers = createPhoneAnswers({
  pickup, status: async () => ({ ...(await aiStatus()), model: (await readSettings()).model, fixed: !!door }), vision: visionModels, context: (query, course) => classContext(query, course), busy: () => chatting > 0,
  chat: async (request, onText, signal) => {
    memory.stop();
    const { upstream, again } = await askLocal(request, signal);
    let text = "";
    await streamAnswer(upstream, { write: (t) => onText(text += t), end() {} }, signal, "local", again);
    return text;
  },
  extract: (bytes, name) => reader.extractText(bytes, name, { maxChars: MAX_FILE_CHARS }),
  readPage: (page, model, signal) => scans.read(page, model, (request, m) => askLocalJson(request, m, { ...READ_PAGE, signal })),
  load: async (id) => JSON.parse(await fsp.readFile(path.join(CONV_DIR, `${id}.json`), "utf8")),
  save: async (chat) => { await saveJson(path.join(CONV_DIR, `${chat.id}.json`), chat); memory.after(chat); },
});
const scanCopies = require("./scancopy").createScanCopies({
  folder: async () => ((await readSettings()).scanCopy === false ? "" : process.env.DAJ_SCAN_COPY || path.join(os.homedir(), "Downloads")),
  fileOf: async (rel) => { const c = await readOrganizer(); for (const root of [c.destination, c.inbox]) { const full = root && path.resolve(root, String(rel || "")); if (full && organizer.within(full, path.resolve(root)) && fs.existsSync(full)) return full; } return ""; },
  scans: () => scans,
});
let voice = createVoice({ dir: path.join(DATA_DIR, "voice") }); // the engines come with the desktop app
let online = createOnline({ file: path.join(DATA_DIR, "online.json") }); // off without the desktop app, which protects the keys
const REVIEW_DIR = path.join(DATA_DIR, "reviews");
let onNewFiles = null; // gets your attention, when running as the desktop app
const inbox = createInbox({ dir: DATA_DIR, getConfig: readOrganizer, protect: [ROOT, DATA_DIR], onNew: (n) => { autoSort().finally(() => { if (onNewFiles && sorted.left) onNewFiles(n); }); } });

// New files whose class is certain (its code in the name or folder, or a photo taken during class) are copied by themselves.
const sorted = { at: 0, files: [], left: 0, problem: "" };
let sorting = null;
function autoSort() {
  sorting ||= (async () => {
    try {
      const config = await readOrganizer();
      const fresh = (await inbox.view()).files;
      sorted.left = fresh.length;
      if (!config.autoSort || !config.classes.length || !fresh.length) return;
      const scan = await organizer.scan(config, { protect: [ROOT, DATA_DIR], only: fresh });
      const sure = scan.files.filter((f) => f.course && !f.duplicateOf && (f.confidence === "sure" || f.byTime));
      await inbox.seen(scan.files.filter((f) => f.alreadyOrganized).map((f) => f.path)); // copies of files already sorted
      if (sure.length) {
        const plan = await organizer.makePlan(config, sure.map((f) => ({ path: f.path, course: f.course, kind: f.kind, date: f.date, dateSource: f.dateSource, lecture: f.lecture || "", topic: f.topic || "" })));
        const copied = [];
        const to = new Map(plan.entries.map((e) => [e.from, e.to]));
        await organizer.applyPlan(plan.id, (r) => { if (r.ok) copied.push(r.from); }, () => false);
        await inbox.seen(copied);
        mirrorSoon();
        sorted.files = [...copied.map((c) => to.get(c) || c), ...(Date.now() - sorted.at < 60 * 60 * 1000 ? sorted.files : [])].slice(0, 50);
        sorted.at = Date.now();
      }
      sorted.problem = "";
      sorted.left = (await inbox.view()).files.length;
    } catch (err) {
      sorted.problem = err.message;
    }
  })().finally(() => { sorting = null; });
  return sorting;
}
let printPdf = null; // makes a PDF from a page, when running as the desktop app
let openFile = null; // opens DAJ's own library page in your browser, when running as the desktop app
let reveal = null; // shows a file in its folder, when running as the desktop app

// Known local runtimes. Both expose an OpenAI-compatible API under /v1.
// On a home server the AI runs beside DAJ (server/compose.yaml), so that one address counts as local too. Only the server's owner can set it.
const AI_URL = cleanBase(process.env.DAJ_AI_URL);
const AI_WAIT = "Your server gets its AI by itself. The first time that takes a while (about 3 GB), so try again later.";
const KNOWN_SERVERS = AI_URL ? [{ name: "Your server's AI", url: AI_URL }] : [
  { name: "LM Studio", url: "http://127.0.0.1:1234" },
  { name: "Ollama", url: "http://127.0.0.1:11434" },
];

// Plain-text formats DAJ can read. PDF and Word files go through reader.js.
const TEXT_EXTENSIONS = reader.TEXT_EXT;
const MAX_FILE_CHARS = 60000;
const MAX_LIST = 500;
// Documents DAJ may open in their usual app. Nothing here can run as a program, and files with macros are left out.
const OPENABLE = new Set([".pdf", ".docx", ".pptx", ".xlsx", ".txt", ".md", ".csv", ".jpg", ".jpeg", ".png", ".gif", ".webp", ".heic", ".bmp", ".m", ".mlx", ".slx", ".fig", ".ms14", ".ms13", ".ms12", ".ms11", ".ms10", ".cir", ".mat", ".asm", ".c", ".h", ".sldprt", ".sldasm", ".slddrw", ".step", ".stp", ".stl", ".dwg", ".dxf", ".lvproj", ".mcdx", ".kicad_pro", ".kicad_sch", ".kicad_pcb", ".asc", ".ino"]); // engineering files open in their own programs; scripts that run by themselves (.py, .vi) don't

const DEFAULT_SETTINGS = {
  serverUrl: "",
  model: "",
  autoModel: false, // Auto (best for this question) in the chat menu. model stays the last model picked by hand.
  councilOn: false,
  councilModels: [],
  workspaceFolder: "",
  visionModel: "",
  introSeen: false,
  introAlways: false,
  introSound: false,
  readAloud: false,
  autoUpdate: true, // the installed app checks GitHub for a newer DAJ every few hours and updates itself
};

// ---------- helpers ----------

/** Only loopback addresses are allowed, so a request can never leave this computer. */
function isLocalUrl(value) {
  if (AI_URL && cleanBase(value) === AI_URL) return true;
  try {
    const u = new URL(value);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.replace(/^\[|\]$/g, "");
    return host === "localhost" || host === "::1" || /^127\.\d+\.\d+\.\d+$/.test(host);
  } catch {
    return false;
  }
}

function cleanBase(url) {
  return String(url || "").trim().replace(/\/+$/, "").replace(/\/v1$/, "");
}

async function ensureDirs() {
  await fsp.mkdir(CONV_DIR, { recursive: true });
}

async function readSettings() {
  try {
    const raw = JSON.parse(await fsp.readFile(SETTINGS_FILE, "utf8"));
    return { ...DEFAULT_SETTINGS, ...raw };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function send(res, status, body, headers = {}) {
  const isString = typeof body === "string";
  res.writeHead(status, {
    "Content-Type": isString ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(isString ? body : JSON.stringify(body));
}

async function readRaw(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("Request too large"), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readBody(req, limit = 20 * 1024 * 1024) {
  const text = (await readRaw(req, limit)).toString("utf8");
  return text ? JSON.parse(text) : {};
}

async function fetchWithTimeout(url, options = {}, ms = 4000, stop = null) {
  const controller = new AbortController();
  stop?.addEventListener("abort", () => controller.abort(), { once: true });
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** The model server to use: the one saved in Settings, or DAJ's built-in AI when that is blank. */
async function modelServer(settings) {
  const base = cleanBase(settings.serverUrl);
  if (base || !engine) return { base, headers: {}, builtIn: false };
  return { base: await engine.ensure(), headers: engine.headers, builtIn: true };
}

/** For engineering questions DAJ's own AI thinks first, which gets more of them right. The limit keeps it from going in circles. */
const THINK = { chat_template_kwargs: { enable_thinking: true }, thinking_budget_tokens: 1200 };
const THINK_LETTERS = 5000; // about the same, for Ollama and LM Studio, which have no such limit: a small model can argue with itself for many minutes
const THINK_LOOK = Number(process.env.DAJ_THINK_LOOK) || 8;
/** Has it thought long enough? After a few seconds the speed shows: a computer without a graphics card would need minutes, so there the answer starts right away. */
const thoughtEnough = (letters, seconds, most) => letters > most || (seconds > THINK_LOOK && (letters / seconds) * 60 < THINK_LETTERS);

/** Pass on the words of a streaming answer as plain text. */
/** again: { ask, letters }: stops this answer and asks once more without thinking, for when the thinking goes on and on before the first word. */
async function streamAnswer(upstream, res, signal, where, again = null) {
  const decoder = new TextDecoder();
  let buffer = "", thought = 0, began = 0, cut = false;
  const sources = new Map(); // web pages an online model (such as Perplexity's Sonar) searched, listed under its answer
  const addSource = (url, title) => { if (typeof url === "string" && /^https?:\/\//.test(url) && !sources.has(url)) sources.set(url, String(title || "").replace(/[\[\]\n]/g, " ").trim().slice(0, 120)); };
  try {
    for await (const chunk of upstream.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") continue;
        try {
          const json = JSON.parse(data);
          const { content: delta, reasoning, reasoning_content } = json.choices?.[0]?.delta || {};
          if (delta) { res.write(delta); again = null; }
          thought += (reasoning || reasoning_content || "").length;
          if (thought) began ||= Date.now();
          for (const url of Array.isArray(json.citations) ? json.citations : []) addSource(url);
          for (const a of json.choices?.[0]?.delta?.annotations || json.choices?.[0]?.message?.annotations || []) if (a?.type === "url_citation") addSource(a.url_citation?.url, a.url_citation?.title);
        } catch {
          /* ignore partial lines */
        }
      }
      if ((cut = !!again && thought > 0 && thoughtEnough(thought, (Date.now() - began) / 1000, again.letters))) break; // this closes the connection, and that stops the model
    }
    if (cut) return await streamAnswer(await again.ask(), res, signal, where);
  } catch (err) {
    if (!signal.aborted) res.write(`\n\n[DAJ: the stream from the ${where} model was interrupted.]`);
  }
  if (sources.size) res.write("\n\n**Sources from the web**\n" + [...sources].slice(0, 12).map(([url, title], i) => `${i + 1}. [${title || new URL(url).hostname}](${url})`).join("\n"));
  return res.end();
}

/** Ask a local server which models it has. Returns { ok, models, detail }. */
async function probe(baseUrl) {
  const base = cleanBase(baseUrl);
  if (!isLocalUrl(base)) {
    return { ok: false, models: [], detail: "DAJ only connects to servers on this computer (localhost / 127.0.0.1)." };
  }
  try {
    const r = await fetchWithTimeout(`${base}/v1/models`);
    if (!r.ok) return { ok: false, models: [], detail: `The server at ${base} answered with HTTP ${r.status}.` };
    const json = await r.json();
    const models = (json.data || [])
      .map((m) => m.id)
      .filter((id) => typeof id === "string" && !/embed/i.test(id));
    return { ok: true, models, detail: models.length ? "" : base === AI_URL ? AI_WAIT : "The server is running but has no chat models loaded or downloaded." };
  } catch (err) {
    return { ok: false, models: [], detail: base === AI_URL ? AI_WAIT : `Nothing is answering at ${base}. Start LM Studio's local server or Ollama, then try again.` };
  }
}

function runtimeName(base) {
  const known = KNOWN_SERVERS.find((s) => s.url === cleanBase(base));
  return known ? known.name : "Local server";
}

function safeId(id) {
  return typeof id === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(id) ? id : null;
}

/** Resolve a path and make sure it stays inside the chosen workspace folder. */
function insideWorkspace(workspace, rel) {
  const rootDir = path.resolve(workspace);
  const target = path.resolve(rootDir, rel || ".");
  const relative = path.relative(rootDir, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
  return target;
}

// ---------- organizer ----------

async function readOrganizer() {
  let raw;
  try {
    raw = await fsp.readFile(ORGANIZER_FILE, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return organizer.normalizeConfig({});
    throw err;
  }
  try {
    const config = organizer.normalizeConfig(JSON.parse(raw));
    // DAJ used to offer made-up files to try. A setup still using them starts fresh.
    return config.inbox && insideWorkspace(SAMPLE_DIR, config.inbox) !== null ? organizer.normalizeConfig({}) : config;
  } catch {
    throw Object.assign(new Error(`DAJ's saved organizer setup can't be read. Fix or remove ${ORGANIZER_FILE}.`), { status: 500 });
  }
}

const shared = createShared({ dir: path.join(DATA_DIR, "shared") });
// Class links (classlink.js): a class's real files behind one link.
const classLinks = createClassLinks({ shared, file: path.join(DATA_DIR, "class-links.json"), read: async (file) => (reader.DOC_EXT.has(path.extname(file).toLowerCase()) ? (await reader.extractFile(file, { maxChars: 2000000 })).text : "") });
/** Files from a class link can only be looked at inside DAJ. */
/** Files other students shared (a class link or the community) are for looking at in DAJ. This checks the real file on the disk, so no
 * way of writing the path gets one into Strike Notes, another app, a folder window or a new link. */
async function viewOnly(rel, place) {
  const root = await fsp.realpath(shared.dir).catch(() => ""), real = root && (await workspaceFile(rel, place, true).catch(() => ""));
  return !!real && /^[0-9a-f]{12}[\\/]+files[\\/]/i.test(path.relative(root, real));
}
const courses = createCourses({ getConfig: readOrganizer, shared });
const spaces = createSpaces({
  file: path.join(DATA_DIR, "spaces.json"), shared,
  chats: async (code) => {
    const out = [];
    for (const n of (await fsp.readdir(CONV_DIR).catch(() => [])).filter((x) => x.endsWith(".json"))) {
      const c = await fsp.readFile(path.join(CONV_DIR, n), "utf8").then(JSON.parse).catch(() => null);
      if (c && c.course === code) out.push(c);
    }
    return out.sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
  },
  studio: async (code) => { const out = []; for (const b of await studio.list(code)) { const i = await studio.get(b.id).catch(() => null); if (i) out.push({ title: i.title, markdown: asMarkdown(i) }); } return out; },
  className: async (code) => ((await readOrganizer()).classes.find((c) => c.code === code)?.name || ""),
});
// The DAJ community (community.js). Hidden until it has an address, and off until you turn it on.
const community = createCommunity({
  file: path.join(DATA_DIR, "community.json"), address: String(process.env.DAJ_COMMUNITY ?? require("./package.json").dajCommunity ?? "").replace(/\/$/, ""), shared, screen: classLinks.screen,
  classes: async () => { const c = await readOrganizer(); return c.classes.filter((x) => !x.project).map((x) => ({ code: x.code, name: x.name, year: /\b(20\d\d)\b/.exec(x.semester || c.semester || "")?.[1] || "" })); },
  // Only your own class files. Files classmates gave you (your reference folders) aren't yours to pass on.
  list: async (code) => { const out = []; for (const f of (await courses.view(code)).mine) out.push({ full: await workspaceFile(f.path, f.place), path: f.path }); return out; },
  made: async (code) => { const out = []; for (const b of await studio.list(code)) { const i = await studio.get(b.id).catch(() => null), markdown = i && asMarkdown(i); if (markdown) out.push({ title: i.title, markdown }); } return out; },
});
setInterval(() => community.sync().catch(() => {}), 30 * 60000).unref();
setInterval(() => spaces.sync().catch(() => {}), 10 * 60000).unref(); // classmates' chats come in, and yours go out, every 10 minutes
const papers = require("./papers").createPapers({
  files: async (code) => {
    const v = await courses.view(code), at = async (f, whose) => ({ path: f.path, place: f.place || "shared", name: path.basename(f.path), size: f.size, whose, full: await workspaceFile(f.path, f.place || "shared").catch(() => "") });
    const list = [...v.mine.map((f) => [f, "Yours"]), ...v.examples.map((f) => [f, "Example"]), ...v.shared.filter((p) => p.viewOnly).flatMap((p) => p.files.map((f) => [f, p.community ? "Community" : p.from || "Shared"]))];
    return (await Promise.all(list.map(([f, whose]) => at(f, whose)))).filter((f) => f.full);
  },
  read: async (full) => (await reader.extractFile(full, { maxPages: 60, maxChars: 200000, timeoutMs: 30000 })).text,
});
const studio = createStudio({ dir: path.join(DATA_DIR, "studio"), context: courses.context, ask: (request, model, options) => askLocalJson(request, model, { ...options, timeoutMs: 15 * 60000 }) }); // a computer without a graphics card needs minutes for the long ones
const spaced = createSpaced({ file: path.join(DATA_DIR, "review.json"), item: studio.get }); // Flashcards due
const longAsk = (request, model, options) => askLocalJson(request, model, { ...options, timeoutMs: 15 * 60000 });
const exams = createExams({ studio, spaced, ask: longAsk, onStudied: (n) => today.studied(n) }); // practice exams: marking
const tutor = createTutor({ ask: longAsk, context: courses.context, onStudied: (n) => today.studied(n) }); // Work it out with me
organizer.setLogDir(DATA_DIR); // DAJ_Copy_Log.csv: a record of every copy, kept out of your folders
// Due dates from Halo (pasted), Canvas (its private calendar link) or .ics files. Kept only in DAJ's data folder.
const calendars = createCalendars({ file: path.join(DATA_DIR, "calendars.json"), getConfig: readOrganizer });

// "What DAJ remembers" about each class. DAJ_QUIET_MS is only for tests.
const memory = createMemory({ file: path.join(DATA_DIR, "memory.json"), ask: askLocalJson, ...(process.env.DAJ_QUIET_MS ? { wait: Number(process.env.DAJ_QUIET_MS) } : {}) });
const today = createToday({ file: path.join(DATA_DIR, "activity.json"), getConfig: readOrganizer, calendars, spaced, studio, inbox: async () => (await inbox.view()).files.length });

const semester = createSemester({ getConfig: readOrganizer, calendars }); // the Semester screen

const organizerView = (config) => ({ config, kinds: organizer.KINDS });

/** Which local models can look at pictures, and which one DAJ will use. */
async function visionModels() {
  const settings = await readSettings();
  const { base, headers, builtIn } = await modelServer(settings).catch(() => ({ base: "" }));
  if (!base || !isLocalUrl(base)) return { models: [], model: "" };
  const get = (route) => fetchWithTimeout(base + route, { headers }).then((r) => (r.ok ? r.json() : {}), () => ({})).catch(() => ({}));
  const pick = (models) => ({ models, model: [settings.visionModel, settings.model, models[0]].find((m) => models.includes(m)) || "" });
  if (builtIn) {
    const seeing = new Set(((await get("/v1/models")).data || []).filter((m) => m.architecture?.input_modalities?.includes("image")).map((m) => m.id));
    return pick(engine.models().filter((m) => seeing.has(m)));
  }
  const ollama = ((await get("/api/tags")).models || []).filter((m) => m.capabilities?.includes("vision")).sort((a, b) => a.size - b.size).map((m) => m.name);
  const models = ollama.length ? ollama : ((await get("/api/v0/models")).data || []).filter((m) => m.type === "vlm").map((m) => m.id); // LM Studio
  return pick(models);
}

/** Status of the configured model server, or the one found on this computer if none is configured. */
async function aiStatus() {
  const settings = await readSettings();
  if (!settings.serverUrl && engine) {
    const view = { runtime: "DAJ's built-in AI", builtIn: true, detail: "" };
    try {
      const { base } = await modelServer(settings);
      return { ...view, serverUrl: base, ok: true, models: engine.models() };
    } catch (err) {
      return { ...view, serverUrl: "", ok: false, models: [], detail: err.message };
    }
  }
  if (settings.serverUrl) {
    const r = await probe(settings.serverUrl);
    return { serverUrl: settings.serverUrl, runtime: runtimeName(settings.serverUrl), ...r };
  }
  for (const s of KNOWN_SERVERS) {
    const r = await probe(s.url);
    if (r.ok) {
      const next = { ...settings, serverUrl: s.url };
      if (!next.model && r.models[0]) next.model = r.models[0];
      await saveJson(SETTINGS_FILE, next);
      return { serverUrl: s.url, runtime: s.name, autoDetected: true, ...r };
    }
  }
  return {
    serverUrl: "",
    runtime: "",
    ok: false,
    models: [],
    detail: AI_URL ? AI_WAIT : "No local model server found on port 1234 (LM Studio) or 11434 (Ollama).",
  };
}

/** Start a chat answer from a model on this computer. An error says in plain words what's wrong. */
async function askLocal({ model, messages, think }, signal) {
  const problem = (message, status = 502) => Object.assign(new Error(message), { status });
  const { base, headers, builtIn } = await modelServer(await readSettings()).catch((err) => { throw problem(err.message); });
  if (!base || !isLocalUrl(base)) throw problem("No local model server is connected. DAJ never falls back to a cloud model.", 400);
  if (typeof model !== "string" || !Array.isArray(messages)) throw problem("model and messages are required.", 400);
  const ask = (extra) => fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ model, messages, stream: true, ...extra }),
    signal,
  });
  let upstream, again = null;
  try {
    if (builtIn) {
      upstream = await ask(think === true ? THINK : {});
      if (think === true) again = { ask: () => ask({}), letters: Infinity }; // it ends its thinking by itself, but not soon enough on a slow computer
    } else {
      // In Ollama and LM Studio, models such as Qwen think for minutes before the first word unless they're told not to.
      const quiet = think !== true && !REASONING_MODEL.test(model);
      upstream = await ask(quiet ? { reasoning_effort: "none" } : {});
      if (think === true && !REASONING_MODEL.test(model)) again = { ask: async () => { const r = await ask({ reasoning_effort: "none" }); return r.ok ? r : ask({}); }, letters: THINK_LETTERS };
      if (quiet && upstream.status === 400) upstream = await ask({}); // some models don't accept reasoning_effort
    }
  } catch {
    throw problem(`Could not reach the local model server at ${base}.`);
  }
  if (!upstream.ok || !upstream.body) throw problem(`The local server returned HTTP ${upstream.status}. ${(await upstream.text().catch(() => "")).slice(0, 300)}`);
  return { upstream, again, base };
}

/** Ask a local model for one JSON answer: the selected chat model unless another is named. */
async function askLocalJson(request, model, { signal, temperature = 0, timeoutMs = 180000, maxTokens = 0, think = false } = {}) {
  const settings = await readSettings();
  const { base, headers, builtIn } = await modelServer(settings).catch((err) => { throw Object.assign(err, { status: 502 }); });
  model ||= settings.model;
  if (!base || !isLocalUrl(base) || !model) {
    throw Object.assign(new Error("No local model is connected. DAJ never falls back to a cloud model."), { status: 400 });
  }
  const call = (extra) => fetchWithTimeout(`${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ model, messages: request.messages, temperature, stream: false, ...(maxTokens ? { max_tokens: maxTokens } : {}), ...extra }),
  }, timeoutMs, signal);
  const format = request.schema ? { response_format: { type: "json_schema", json_schema: { name: "suggestion", strict: true, schema: request.schema } } } : {};
  try {
    let r = await call({ ...format, ...(think ? (builtIn ? THINK : {}) : { reasoning_effort: "none" }) });
    if (r.status === 400) r = await call(format); // some models don't accept reasoning_effort
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const json = await r.json();
    return json.choices?.[0]?.message?.content || "";
  } catch (err) {
    throw Object.assign(new Error(`The local model didn't answer: ${err.name === "AbortError" ? "timed out" : err.message}`), { status: 502 });
  }
}

async function handleOrganizer(req, res, p) {
  if (p === "/api/organizer" && req.method === "GET") return send(res, 200, organizerView(await readOrganizer()));
  if (p === "/api/organizer" && req.method === "PUT") {
    const config = organizer.normalizeConfig(await readBody(req), await readOrganizer());
    await saveJson(ORGANIZER_FILE, config);
    inbox.check();
    return send(res, 200, organizerView(config));
  }
  if (p === "/api/organizer/new" && req.method === "GET") return send(res, 200, { ...(await inbox.view()), sorted: { at: sorted.at, files: sorted.files, problem: sorted.problem } });
  if (req.method !== "POST") return send(res, 404, { error: "Not found" });
  if (p === "/api/organizer/add") {
    const rel = await organizer.addFile(await readOrganizer(), fileNameOf(req), req);
    await inbox.arrived(rel);
    return send(res, 200, { path: rel });
  }
  const body = await readBody(req);

  if (p === "/api/organizer/seen") {
    await inbox.seen(body.files);
    return send(res, 200, await inbox.view());
  }
  if (p === "/api/organizer/check") {
    const { missing } = await organizer.resolveRoots(await readOrganizer());
    if (missing.length) return send(res, 400, { error: `This folder was not found: ${missing.join(", ")}. If it's a cloud folder, make sure its app is running.` });
    return send(res, 200, { ok: true });
  }
  if (p === "/api/organizer/names") return send(res, 200, organizer.exampleNames(await readOrganizer(), body.templates));
  if (p === "/api/organizer/schedule") {
    const text = String(body.text || "").slice(0, 200000);
    const terms = organizer.parseTerms(text);
    return send(res, 200, { terms, classes: terms.length ? [] : body.document ? organizer.classesFromDocument(text) : organizer.parseSchedule(text) });
  }
  if (p === "/api/organizer/scan") return send(res, 200, await organizer.scan(await readOrganizer(), { protect: [ROOT, DATA_DIR], only: body.onlyNew ? (await inbox.view()).files : null }));
  if (p === "/api/organizer/suggest") {
    const config = await readOrganizer();
    const model = typeof body.model === "string" && (engine ? engine.models() : []).includes(body.model) ? body.model : "";
    return send(res, 200, organizer.readSuggestion(config, body.path, await askLocalJson(await organizer.suggestRequest(config, body.path), model)));
  }
  if (p === "/api/organizer/open") {
    const { full } = await organizer.inboxFile(await organizer.resolveRoots(await readOrganizer()), body.path);
    const { bytes, type } = await openPicture(full);
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    return res.end(bytes);
  }
  if (p === "/api/organizer/look") {
    const config = await readOrganizer();
    const request = await organizer.lookRequest(config, body.path, body.image);
    const { model } = await visionModels();
    if (!model) return send(res, 400, { error: "None of your local models can look at pictures." });
    return send(res, 200, organizer.readLook(config, body, await askLocalJson(request, model)));
  }
  if (p === "/api/organizer/plan") return send(res, 200, await organizer.makePlan(await readOrganizer(), body.items));
  if (p === "/api/organizer/apply") {
    // One JSON line per file as it finishes, then a summary line.
    let closed = false;
    res.on("close", () => { closed = true; });
    const line = (value) => {
      if (!res.headersSent) res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
      if (!closed) res.write(JSON.stringify(value) + "\n");
    };
    const copied = [];
    const summary = await organizer.applyPlan(body.planId, (r) => { if (r.ok) copied.push(r.from); line(r); }, () => closed);
    await inbox.seen(copied).catch(() => {}); // the copies are fine either way
    mirrorSoon();
    line({ summary });
    return res.end();
  }
  return send(res, 404, { error: "Not found" });
}

/** For the search box that finds anything (Ctrl+K): words inside your chats, and things made in the Studio. Files are found by /api/course/locate. */
async function searchEverything(query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { chats: [], studio: [] };
  const fits = (text) => { const t = text.toLowerCase(); return words.every((w) => t.includes(w)); };
  const chats = [];
  for (const n of (await fsp.readdir(CONV_DIR).catch(() => [])).filter((x) => x.endsWith(".json"))) {
    const c = await fsp.readFile(path.join(CONV_DIR, n), "utf8").then(JSON.parse).catch(() => null);
    if (!c || !Array.isArray(c.messages)) continue;
    const said = c.messages.flatMap((m) => (m.role === "user" ? [m.content] : (m.answers || []).map((a) => a.content))).filter((t) => typeof t === "string");
    const inTitle = fits(c.title || "");
    const hit = said.find(fits);
    if (!inTitle && hit === undefined) continue;
    const at = hit === undefined ? 0 : Math.max(0, hit.toLowerCase().indexOf(words[0]) - 40);
    chats.push({ id: c.id, title: c.title || "Chat", course: c.course || "", updatedAt: c.updatedAt || 0, inTitle, snippet: hit === undefined ? "" : `${at ? "…" : ""}${hit.slice(at, at + 120).replace(/\s+/g, " ")}` });
  }
  chats.sort((a, b) => b.inTitle - a.inTitle || b.updatedAt - a.updatedAt);
  const made = (await studio.list(null)).filter((i) => fits(`${i.title} ${i.label} ${i.course} ${i.topic || ""}`));
  return { chats: chats.slice(0, 12), studio: made.slice(0, 8).map(({ id, kind, title, course, label }) => ({ id, kind, title, course, label })) };
}

// ---------- finding files and reviewing drafts ----------

const fileNameOf = (req) => { try { return decodeURIComponent(req.headers["x-file-name"] || ""); } catch { return ""; } };

/** The folders DAJ may search, and only the ones ticked. Your reference folder is left out unless it's ticked. */
async function searchPlaces({ organized, workspace, reference, course }) {
  const config = await readOrganizer();
  const settings = await readSettings();
  const real = async (p) => (p && path.isAbsolute(p) && (await fsp.stat(p).then((s) => s.isDirectory(), () => false)) ? fsp.realpath(p) : "");
  const refs = (await Promise.all([config.reference, ...(config.references || [])].map(real))).filter(Boolean);
  const own = [ROOT, DATA_DIR];
  const places = [];
  const add = (label, root, leaveOut = []) => { if (root) places.push({ label, root, exclude: [...own.filter((p) => !organizer.within(root, p)), ...leaveOut.filter(Boolean)] }); };
  const group = course && (config.classes.some((c) => c.code === course) || String(course).startsWith(SEMESTER)) ? course : "";
  if (organized && !group) add("Organized files", await real(config.destination), refs);
  const work = workspace ? await real(settings.workspaceFolder) : "";
  if (work && !refs.some((r) => organizer.within(work, r))) add("Workspace folder", work, refs);
  if (group) {
    const found = await courses.gather(config, courses.groupOf(config, group));
    for (const p of courses.placesOf(found)) if (p.label === "organized" ? organized : reference) places.push({ ...p, label: p.label === "organized" ? "Organized files" : group === "@*" ? "Reference folders" : `${group.replace(SEMESTER, "")} examples` });
  } else if (reference) refs.forEach((r, i) => add(i ? `Reference folder ${i + 1}` : "Reference folder", r));
  return places;
}

async function handleFind(req, res) {
  const body = await readBody(req);
  const query = String(body.query || "").slice(0, 2000).trim();
  if (!query) return send(res, 400, { error: "Type what you're working on." });
  const places = await searchPlaces(body);
  if (!places.length) return send(res, 400, { error: "There's nothing to search yet. Tick a place that has files in it." });
  let closed = false;
  res.on("close", () => { closed = true; });
  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
  const line = (value) => { if (!closed) res.write(JSON.stringify(value) + "\n"); };
  try {
    line({ result: await search.find(query, places, { onProgress: (done, total) => line({ done, total }), shouldStop: () => closed }) });
  } catch (err) {
    line({ error: err.message });
  }
  return res.end();
}

async function handleReviews(req, res, p) {
  if (p === "/api/reviews/overlap" && req.method === "POST") {
    const body = await readBody(req);
    return send(res, 200, overlap.compare(String(body.draft || "").slice(0, 200000), String(body.sample || "").slice(0, 200000)));
  }
  await fsp.mkdir(REVIEW_DIR, { recursive: true });
  if (p === "/api/reviews" && req.method === "GET") {
    const list = [];
    for (const n of (await fsp.readdir(REVIEW_DIR)).filter((x) => x.endsWith(".json"))) {
      try {
        const r = JSON.parse(await fsp.readFile(path.join(REVIEW_DIR, n), "utf8"));
        list.push({ id: r.id, title: r.title, createdAt: r.createdAt, reviewers: r.seats.length });
      } catch { /* skip unreadable file */ }
    }
    return send(res, 200, list.sort((a, b) => b.createdAt - a.createdAt));
  }
  const id = safeId(p.slice("/api/reviews/".length));
  if (!id) return send(res, 404, { error: "Not found" });
  const file = path.join(REVIEW_DIR, `${id}.json`);
  if (req.method === "GET") {
    try { return send(res, 200, JSON.parse(await fsp.readFile(file, "utf8"))); } catch { return send(res, 404, { error: "That review wasn't found." }); }
  }
  if (req.method === "PUT") {
    const body = await readBody(req);
    if (!Array.isArray(body.seats)) return send(res, 400, { error: "Bad review." });
    await saveJson(file, { ...body, id });
    return send(res, 200, { ok: true });
  }
  if (req.method === "DELETE") {
    await fsp.rm(file, { force: true });
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: "Not found" });
}

/** A real file inside the workspace, organized, or reference folder, for previews. Links that lead outside are refused. */
async function workspaceFile(rel, place = "", project = false) {
  const config = place ? await readOrganizer() : null;
  const extra = /^reference-(\d{1,2})$/.exec(place);
  const workspaceFolder = place === "shared" ? shared.dir : place === "made" ? MADE_DIR : place === "organized" ? config.destination : place === "reference" ? config.reference : extra ? (config.references || [])[extra[1] - 1] : (await readSettings()).workspaceFolder;
  const file = workspaceFolder && insideWorkspace(workspaceFolder, rel || "");
  const real = file && (await fsp.realpath(file).catch(() => ""));
  const st = real && organizer.within(real, await fsp.realpath(workspaceFolder)) && (await fsp.stat(real));
  if (!st || !(st.isFile() || (project && (await mplab.isProject(real))))) throw Object.assign(new Error("That file isn't in your chosen folder."), { status: 400 });
  return real;
}

// ---------- lectures ----------

function openLectures(speech) {
  lectures = createLectures({ dir: path.join(DATA_DIR, "lectures"), getConfig: readOrganizer, speech });
  lectures.resume().catch(() => {});
}

/** Read an audio overview script aloud with DAJ's voice and save it as one .wav in the class's "Study tools" folder. */
async function saveAudioOverview(body, onProgress, shouldStop) {
  if (!voice.canSpeak()) throw Object.assign(new Error("DAJ's voice isn't installed in this copy of DAJ."), { status: 400 });
  const text = String(body.text || "").slice(0, 20000);
  const code = String(body.course || "");
  const parts = voice.read(text);
  if (!parts.length) throw Object.assign(new Error("There's nothing to read."), { status: 400 });
  await madeFolder(code); // says so now if the folder is missing, not after all the reading
  const sounds = [];
  let format = null;
  for (const [i, part] of parts.entries()) {
    if (shouldStop()) throw new Error("Stopped.");
    onProgress(i, parts.length);
    const wav = await voice.say(part);
    const at = wav.indexOf("data", 12);
    if (at < 0) continue;
    format ||= wav.subarray(0, at + 8);
    sounds.push(wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4)));
  }
  if (!format) throw new Error("DAJ's voice didn't make any sound.");
  const pcm = Buffer.concat(sounds);
  const head = Buffer.from(format);
  head.writeUInt32LE(head.length - 8 + pcm.length, 4);
  head.writeUInt32LE(pcm.length, head.length - 4);
  const saved = await saveMade(code, `Audio overview - ${madeName(code, body.title)} ${organizer.toIsoDate(new Date())}`, ".wav", Buffer.concat([head, pcm]));
  return { ...saved, seconds: Math.round(pcm.length / head.readUInt32LE(28)) };
}
const MADE_DIR = path.join(os.homedir(), "Downloads", "DAJ"); // only until you choose where organized files go
/** "EEE-202 - filters": the class and topic part of a made file's name. */
const madeName = (code, topic) => [courseTitle(code), String(topic || "").replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60)].filter(Boolean).join(" - ");
/** MATLAB only runs scripts whose names are letters, numbers and underscores. */
const matlabName = (title) => { const n = title.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60); return /^[A-Za-z]/.test(n) ? n : `script_${n || "from_DAJ"}`; };
/** Where DAJ saves what it makes: the class's own "Study tools" folder. Before a destination is chosen, Downloads\DAJ. */
async function madeFolder(code) {
  const config = await readOrganizer();
  if (!config.destination) return { root: MADE_DIR, dir: MADE_DIR, place: "made" };
  const root = await organizer.destinationRoot(config);
  const known = config.classes.some((c) => c.code === code);
  return { root, dir: path.join(root, ...(known ? organizer.folderFor(config, code) : []), "Study tools"), place: "organized" };
}
/** Linked notes as a folder of .md files in the class's "Study tools". Like saveMade, it never overwrites: a second one gets "(2)". */
async function saveNotes(item) {
  const { root, dir, place } = await madeFolder(item.course);
  if (place === "made") await fsp.mkdir(root, { recursive: true });
  await organizer.safeMkdir(root, dir);
  const [home, ...rest] = noteFiles(item);
  const stem = home.name.replace(/^All notes - |\.md$/g, "");
  for (let n = 1; n < 100; n++) {
    const folder = path.join(dir, `${stem} - linked notes${n > 1 ? ` (${n})` : ""}`);
    try { await fsp.mkdir(folder); } catch (err) { if (err.code === "EEXIST") continue; throw err; }
    for (const f of [home, ...rest]) await fsp.writeFile(path.join(folder, f.name), f.text, { flag: "wx" });
    const full = path.join(folder, home.name);
    return { path: path.relative(root, full).split(path.sep).join("/"), name: home.name, place, size: Buffer.byteLength(home.text) };
  }
  throw Object.assign(new Error("There are already too many folders with that name."), { status: 409 });
}
/** Save something DAJ made. It never overwrites: a second one with the same name gets "(2)". */
async function saveMade(code, stem, ext, data) {
  const { root, dir, place } = await madeFolder(code);
  if (place === "made") await fsp.mkdir(root, { recursive: true });
  await organizer.safeMkdir(root, dir);
  stem = stem.replace(/[<>:"/\\|?*\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120).replace(/[. ]+$/, "") || "Made by DAJ";
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)) stem = `${stem} file`;
  for (let n = 1; n < 100; n++) {
    const full = path.join(dir, `${stem}${n > 1 ? ` (${n})` : ""}${ext}`);
    try {
      await fsp.writeFile(full, data, { flag: "wx" });
      return { path: path.relative(root, full).split(path.sep).join("/"), name: path.basename(full), place, size: data.length };
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
  throw Object.assign(new Error("There are too many files with that name. Delete or rename some."), { status: 400 });
}
const courseTitle = (code) => (code === "@*" ? "General inquiries" : String(code).replace(/^@/, "")).replace(/[<>:"/\\|?*]/g, " ");

/** Which files DAJ reads and opens: for its page, and for the questions from your phone. */
const FILE_TYPES = { text: [...TEXT_EXTENSIONS].filter((e) => !reader.NETLIST.has(e)), docs: [...reader.DOC_EXT, ...reader.NETLIST], openable: [...OPENABLE], engineering: [...reader.ENGINEERING, ...reader.NETLIST] };
require("./public/wire").useTypes(FILE_TYPES);

/** Send a sound file, or the part the player asks for when skipping around. */
function sendAudio(req, res, { full, size }) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  const partial = !!m && !!(m[1] || m[2]);
  let start = 0;
  let end = size - 1;
  if (partial && m[1]) {
    start = Number(m[1]);
    if (m[2]) end = Math.min(end, Number(m[2]));
  } else if (partial) {
    start = Math.max(0, size - Number(m[2]));
  }
  if (start > end) return send(res, 416, "", { "Content-Range": `bytes */${size}` });
  res.writeHead(partial ? 206 : 200, {
    "Content-Type": "audio/wav", "Accept-Ranges": "bytes", "Content-Length": end - start + 1, "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin",
    ...(partial ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
  });
  const file = fs.createReadStream(full, { start, end });
  file.on("error", () => res.destroy());
  res.on("close", () => file.destroy());
  file.pipe(res);
}

async function handleLectures(req, res, url) {
  const [id = "", action = ""] = url.pathname.slice("/api/lectures".length).split("/").filter(Boolean);
  if (req.method === "GET") {
    if (!id) {
      const config = await readOrganizer();
      const today = organizer.toIsoDate(new Date());
      const classes = config.classes.filter((c) => !c.semester).map((c) => ({ code: c.code, name: c.name, lecture: organizer.estimateLecture(config, c, today) }));
      const course = organizer.classNow(config);
      return send(res, 200, {
        lectures: await lectures.list(), classes, canTranscribe: lectures.canTranscribe(), folder: config.destination, semester: config.semester, semesterStart: config.semesterStart,
        now: { course, lecture: classes.find((c) => c.code === course)?.lecture || "" },
      });
    }
    if (!action) return send(res, 200, await lectures.details(id));
    if (action === "related") return send(res, 200, await lectures.related(id));
    if (action === "audio") return sendAudio(req, res, await lectures.locate(id));
  }
  if (req.method === "POST") {
    if (action === "audio") return send(res, 200, await lectures.append(id, Number(url.searchParams.get("offset")), await readRaw(req, 4 * 1024 * 1024)));
    const body = await readBody(req);
    if (id === "start" && !action) return send(res, 200, await lectures.start());
    if (action === "finish") return send(res, 200, await lectures.finish(id, body));
    if (action === "discard") return send(res, 200, await lectures.discard(id));
    if (id === "hide" && !action) return send(res, 200, await lectures.hide(body.ids, body.hidden !== false));
    if (action === "retry") return send(res, 200, await lectures.retry(id));
    if (action === "show" && reveal) {
      reveal((await lectures.locate(id, body.path)).full);
      return send(res, 200, { ok: true });
    }
  }
  return send(res, 404, { error: "Not found" });
}

/** Your phone: DAJ collects scans and recordings from the phone box (phone/box.js), files them, and answers the questions you ask there. */
async function handlePhone(req, res, p, url) {
  const id = url.searchParams.get("id") || "";
  if (req.method === "GET") {
    if (p === "/api/phone") return send(res, 200, { ...(await pickup.view()), ...phoneAnswers.view(), scanCopy: (await readSettings()).scanCopy !== false });
    if (p === "/api/phone/phones") return send(res, 200, await pickup.phones());
    if (p === "/api/phone/picture") { res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store" }); return res.end(await pickup.picture(id)); }
  }
  if (req.method === "POST") {
    const body = await readBody(req);
    if (p === "/api/phone/app") return send(res, 200, await pickup.app());
    if (p === "/api/phone/connect") return send(res, 200, await pickup.connect(body));
    if (p === "/api/phone/disconnect") return send(res, 200, await pickup.disconnect());
    if (p === "/api/phone/collect") return send(res, 200, await pickup.collect());
    if (p === "/api/phone/pair") return send(res, 200, await pickup.pair(15));
    if (p === "/api/phone/forget") return send(res, 200, await pickup.forget(String(body.id || "")));
    if (p === "/api/phone/copy") { const s = await readSettings(); await saveJson(SETTINGS_FILE, { ...s, scanCopy: body.on === true }); return send(res, 200, { on: body.on === true }); }
    if (p === "/api/phone/read") { phoneAnswers.drawn(id); return send(res, 200, await pickup.read(id)); }
  }
  return send(res, 404, { error: "Not found." });
}

async function handleVoice(req, res, p) {
  if (p === "/api/voice" && req.method === "GET") return send(res, 200, { listen: voice.canListen(), speak: voice.canSpeak() });
  const gone = new AbortController();
  res.on("close", () => gone.abort()); // Stop on the page stops the engine too
  if (req.method === "POST" && p === "/api/voice/listen") return send(res, 200, { text: await voice.listen(await readRaw(req, 5 * 1024 * 1024), gone.signal) });
  if (req.method === "POST" && p === "/api/voice/read") return send(res, 200, { parts: voice.read(String((await readBody(req)).text || "")) });
  if (req.method === "POST" && p === "/api/voice/say") {
    const sound = await voice.say((await readBody(req)).text, gone.signal);
    res.writeHead(200, { "Content-Type": "audio/wav", "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin" });
    return res.end(sound);
  }
  return send(res, 404, { error: "Not found" });
}

async function handleOnline(req, res, p) {
  if (p === "/api/online" && req.method === "GET") return send(res, 200, await online.view());
  if (req.method === "POST") {
    const body = await readBody(req);
    if (p === "/api/online/connect") return send(res, 200, await online.connect(body.id, body.key));
    if (p === "/api/online/update") return send(res, 200, await online.update(body.id, body));
    if (p === "/api/online/remove") return send(res, 200, await online.remove(body.id));
  }
  return send(res, 404, { error: "Not found" });
}

// ---------- API handlers ----------

/** What the AI gets to read for one question in a class chat: the parts of the files that fit, due dates, and what DAJ remembers. */
const classContext = async (query, course, how = { onProgress() {}, shouldStop: () => false }) => ({ ...(await courses.context(query, course, how)), dueDates: await calendars.forChat(course).catch(() => ""), memory: await memory.forChat(course) });

async function handleApi(req, res, url) {
  const p = url.pathname;

  if (p === "/api/organizer" || p.startsWith("/api/organizer/")) return handleOrganizer(req, res, p);
  if (p === "/api/voice" || p.startsWith("/api/voice/")) return handleVoice(req, res, p);
  if (p === "/api/online" || p.startsWith("/api/online/")) return handleOnline(req, res, p);
  if (p === "/api/phone" || p.startsWith("/api/phone/")) return handlePhone(req, res, p, url);
  if (p === "/api/find" && req.method === "POST") return handleFind(req, res);
  if (p === "/api/reviews" || p.startsWith("/api/reviews/")) return handleReviews(req, res, p);
  if (p === "/api/picture/taken" && req.method === "POST") {
    // When a photo picked for chat was taken, so DAJ can tell which class it's from. Nothing is kept.
    return send(res, 200, organizer.photoDate(await readRaw(req, 50 * 1024 * 1024), path.extname(fileNameOf(req))) || {});
  }
  if (p === "/api/picture" && req.method === "POST") {
    // An iPhone or TIFF picture picked for chat. The browser can't open these, so a JPEG copy is made and the temporary file removed.
    const ext = path.extname(fileNameOf(req)).toLowerCase();
    if (![".heic", ".heif", ".tif", ".tiff"].includes(ext)) return send(res, 415, { error: "Only iPhone and TIFF pictures need this." });
    const temp = path.join(os.tmpdir(), `daj-picture-${crypto.randomUUID()}${ext}`);
    try {
      await fsp.writeFile(temp, await readRaw(req, 50 * 1024 * 1024));
      const { bytes, type } = await openPicture(temp);
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(bytes);
    } finally {
      await fsp.rm(temp, { force: true });
    }
  }
  if (p === "/api/file/picture" && req.method === "GET") {
    const shown = await workspaceFile(url.searchParams.get("path"), url.searchParams.get("place") || "");
    const { size } = await fsp.stat(shown);
    if (/\.pdf$/i.test(shown) && size > reader.MAX_BYTES && size <= reader.MAX_FILE) { // a big PDF goes out piece by piece
      res.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": size, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" });
      return require("stream").pipeline(fs.createReadStream(shown), res, () => {});
    }
    const { bytes, type } = await openPicture(shown);
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" });
    return res.end(bytes);
  }
  // The file itself, for Strike Notes (public/strike.js): PDFs and pictures only.
  if (p === "/api/file/raw" && req.method === "GET") {
    if (await viewOnly(url.searchParams.get("path"), url.searchParams.get("place"))) return send(res, 403, { error: "This file was shared to look at in DAJ. It can't be handed to another app." });
    const file = await workspaceFile(url.searchParams.get("path"), url.searchParams.get("place") || "");
    if (!/\.(pdf|png|jpe?g|webp|heic)$/i.test(file)) return send(res, 415, { error: "Only PDFs and pictures can be opened this way." });
    if ((await fsp.stat(file)).size > 200 * 1024 * 1024) return send(res, 413, { error: "That file is too big to hand over." });
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Disposition": "attachment", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin" });
    return res.end(await fsp.readFile(file));
  }
  // Shared packs (shared.js): make one from your own chats and notes, or open one someone sent you.
  if (p === "/api/shared" && req.method === "GET") return send(res, 200, await shared.list());
  // Shared spaces (spaces.js): one folder you and classmates share; everyone's chats for the class, read-only to the others.
  if (p === "/api/spaces" && req.method === "GET") return send(res, 200, await spaces.list(url.searchParams.get("code") || null));
  if (p === "/api/spaces/join" && req.method === "POST") return send(res, 200, await spaces.join(await readBody(req)));
  if (p === "/api/spaces/leave" && req.method === "POST") return send(res, 200, await spaces.leave(String((await readBody(req)).id || "")));
  if (p === "/api/spaces/sharing" && req.method === "POST") { const b = await readBody(req); return send(res, 200, await spaces.setSharing(String(b.id || ""), b.on !== false)); }
  if (p === "/api/spaces/sync" && req.method === "POST") { const b = await readBody(req); await spaces.sync(b.id ? String(b.id) : null); return send(res, 200, await spaces.list(b.code ? String(b.code) : null)); }
  if (p === "/api/shared/make" && req.method === "POST") return send(res, 200, shared.make(await readBody(req)));
  if (p === "/api/shared/open" && req.method === "POST") { const b = await readBody(req); return send(res, 200, await shared.open(b.pack, b.code)); }
  if (p === "/api/class/make" && req.method === "POST") {
    const b = await readBody(req);
    const files = [];
    for (const f of (Array.isArray(b.files) ? b.files : []).slice(0, 600)) {
      if (!/^(?:organized|reference(?:-\d{1,2})?)$/.test(f?.place || "")) return send(res, 400, { error: "Pick files from your class." });
      if (await viewOnly(f.path, f.place)) throw Object.assign(new Error("Files other students shared can't go into your own link."), { status: 403 });
      files.push({ full: await workspaceFile(f.path, f.place), path: String(f.name || f.path) });
    }
    const m = await classLinks.make({ title: b.title, code: b.code, name: b.name, note: b.note, hideNames: b.hideNames !== false, names: String(b.names || "").split(/[,;\n]/), files });
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-DAJ-Class": encodeURIComponent(JSON.stringify({ key: m.key, link: m.link, files: m.files, left: m.left.slice(0, 40), leftTotal: m.left.length })) });
    return res.end(m.file);
  }
  if (p === "/api/class/link" && req.method === "POST") return send(res, 200, { link: await classLinks.link(await readBody(req)) });
  if (p === "/api/class/open" && req.method === "POST") { const b = await readBody(req); return send(res, 200, await classLinks.open(b.link, b.code)); }
  if (p === "/api/class/update" && req.method === "POST") return send(res, 200, await classLinks.update(String((await readBody(req)).id || "")));
  if (p === "/api/community" && req.method === "GET") return send(res, 200, { ...(await community.state()), classes: (await readOrganizer()).classes.filter((c) => !c.project).map((c) => ({ code: c.code, name: c.name })) });
  if (p === "/api/community" && req.method === "POST") return send(res, 200, await community.set(await readBody(req)));
  if (p === "/api/community/sync" && req.method === "POST") return send(res, 200, await community.sync());
  if (p === "/api/shared/remove" && req.method === "POST") return send(res, 200, await shared.remove((await readBody(req)).id));
  // A class's own folder, to add to NotebookLM, ChatGPT, Claude and the like (see docs/diy.html).
  if (p === "/api/course/folder" && req.method === "POST") {
    const body = await readBody(req);
    const code = String(body.code || "");
    const config = await readOrganizer();
    if (!config.destination) return send(res, 400, { error: "Choose where organized files go first, in Organize files." });
    const root = await organizer.destinationRoot(config);
    const known = config.classes.some((c) => c.code === code);
    const dir = path.join(root, ...(known ? organizer.folderFor(config, code) : []));
    const exists = await fsp.stat(dir).then((s) => s.isDirectory(), () => false);
    const copy = config.mirror ? path.join(path.resolve(config.mirror), path.relative(root, dir)) : "";
    if (exists && reveal && body.show) reveal(dir);
    return send(res, 200, { folder: dir, exists, driveCopy: copy });
  }
  if (p === "/api/file/show" && req.method === "POST" && reveal) {
    const body = await readBody(req);
    if (await viewOnly(body.path, body.place)) return send(res, 403, { error: "This file was shared to look at in DAJ only." });
    reveal(await workspaceFile(body.path, body.place, true));
    return send(res, 200, { ok: true });
  }
  if (p === "/api/file/open" && req.method === "POST" && openFile) {
    const body = await readBody(req);
    if (await viewOnly(body.path, body.place)) return send(res, 403, { error: "This file was shared to look at in DAJ only." });
    const file = await workspaceFile(body.path, body.place);
    if (!OPENABLE.has(path.extname(file).toLowerCase())) return send(res, 400, { error: "DAJ only opens documents and pictures in other apps. Use Show in folder for this one." });
    await openFile(file);
    return send(res, 200, { ok: true });
  }
  // The kinds of files DAJ can read and open, so the page never keeps its own list.
  if (p === "/api/types" && req.method === "GET") return send(res, 200, FILE_TYPES);
  // The circuit simulator (simulate.js): for a netlist in an answer, or a circuit file in one of your folders.
  if (p === "/api/simulate" && req.method === "POST") {
    const body = await readBody(req);
    if (body.path) return send(res, 200, await reader.graphFile(await workspaceFile(body.path, body.place)));
    const r = await simulateText(String(body.netlist || "").slice(0, 200000));
    return send(res, 200, { text: r.text, ok: r.ok, graphs: r.ok ? graphs(r.result) : [] });
  }
  if (p === "/api/course" && req.method === "GET") return send(res, 200, await courses.view(url.searchParams.get("code")));
  if (p === "/api/course/examples" && req.method === "POST") {
    const body = await readBody(req);
    const classes = await courses.withExamples(body.code, body);
    await saveJson(ORGANIZER_FILE, organizer.normalizeConfig({ classes }, await readOrganizer()));
    return send(res, 200, await courses.view(body.code));
  }
  if (p === "/api/course/pin" && req.method === "POST") {
    const { code, pinned } = await readBody(req);
    const config = await readOrganizer();
    if (!config.classes.some((c) => c.code === code && !c.project)) return send(res, 404, { error: "That class isn't in your list any more." });
    const next = organizer.normalizeConfig({ classes: config.classes.map((c) => (c.code === code ? { ...c, pinned: !!pinned } : c)) }, config);
    await saveJson(ORGANIZER_FILE, next);
    return send(res, 200, { config: next });
  }
  if (p === "/api/course/guess" && req.method === "POST") {
    // A picture or document added in a general chat: which class is it from? The page asks you before anything is saved there.
    const { image, size, ...file } = await readBody(req);
    const config = await readOrganizer();
    let found = organizer.guessCourse(config, file);
    const { model } = found.course || !image || !config.classes.length ? {} : await visionModels();
    if (model) {
      const gone = new AbortController();
      res.on("close", () => gone.abort()); // you chose a class yourself, or sent your message, which comes first
      const answer = await askLocalJson(organizer.pictureRequest(config, image), model, { signal: gone.signal, timeoutMs: 60000 });
      found = organizer.readLook(config, { path: file.name, date: file.taken?.date }, answer);
    }
    return send(res, 200, { course: found.course, reason: found.reason, filed: !!found.course && await organizer.isFiled(config, found.course, file.name, size) });
  }
  if (p === "/api/course/keep" && req.method === "POST") {
    let code = "";
    try { code = decodeURIComponent(String(req.headers["x-course"] || "")); } catch { /* not a class */ }
    return send(res, 200, await organizer.fileInto(await readOrganizer(), code, fileNameOf(req), req));
  }
  // Google sign-in (Drive copy, and Calendar and Tasks for due dates), and Apple's iCloud Calendar.
  if (p === "/api/google" && req.method === "GET") return send(res, 200, google ? await google.view() : { available: false });
  if (p === "/api/google/connect" && req.method === "POST") {
    if (!google) return send(res, 400, { error: "Google sign-in isn't set up in this copy of DAJ yet." });
    const what = String((await readBody(req)).what || "");
    const v = await google.connect(what);
    if (what === "drive") mirrorSoon(0);
    if (what === "calendar") await planners.setGoogle(true);
    if (what === "calendarRead") await calendars.connectGoogle();
    return send(res, 200, v);
  }
  if (p === "/api/google/disconnect" && req.method === "POST") {
    if (!google) return send(res, 200, { available: false });
    const v = await google.disconnect();
    await gdrive.forget();
    await planners.disconnect("google");
    await calendars.disableGoogle();
    return send(res, 200, v);
  }
  if (p === "/api/planners" && req.method === "GET") {
    const v = planners ? await planners.view() : {};
    if (v.google) v.google.read = await calendars.googleState();
    if (v.icloud) v.icloud.read = await calendars.icloudState();
    return send(res, 200, v);
  }
  if (p === "/api/calendar/google" && req.method === "POST") {
    const b = await readBody(req);
    if (b.enabled) await calendars.connectGoogle();
    else await calendars.disableGoogle();
    return send(res, 200, await calendars.googleState());
  }
  if (p === "/api/planners/icloud" && req.method === "POST") {
    const b = await readBody(req);
    const v = await planners.connectIcloud(b.appleId, b.password);
    await calendars.connectIcloud().catch(() => {});
    return send(res, 200, v);
  }
  if (p === "/api/planners/icloud/calendars" && req.method === "GET") return send(res, 200, await planners.listIcloudCalendars());
  if (p === "/api/planners/icloud-calendar" && req.method === "POST") return send(res, 200, await planners.setIcloudCalendar(String((await readBody(req)).calendar || "")));
  if (p === "/api/planners/disconnect" && req.method === "POST") {
    const which = String((await readBody(req)).which || "");
    const v = await planners.disconnect(which);
    if (which === "icloud") await calendars.disableIcloud();
    return send(res, 200, v);
  }
  if (p === "/api/planners/run" && req.method === "POST") { await planners.run(); return send(res, 200, await planners.view()); }
  if (p === "/api/organizer/mirror" && req.method === "GET") return send(res, 200, mirrored);
  if (p === "/api/organizer/mirror" && req.method === "POST") {
    try { await runMirror(); } catch (err) { mirrored.problem = err.message; }
    return send(res, 200, mirrored);
  }
  if (p === "/api/course/copy-examples" && req.method === "POST") {
    let closed = false;
    res.on("close", () => { closed = true; });
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
    const line = (value) => { if (!closed) res.write(JSON.stringify(value) + "\n"); };
    try {
      line({ result: await courses.copyExamples({ onProgress: (done, total) => { if (done % 5 === 0) line({ done, total }); }, shouldStop: () => closed }) });
    } catch (err) {
      line({ error: err.message });
    }
    return res.end();
  }
  if (p === "/api/course/context" && req.method === "POST") {
    const body = await readBody(req);
    let closed = false;
    res.on("close", () => { closed = true; });
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
    const line = (value) => { if (!closed) res.write(JSON.stringify(value) + "\n"); };
    try {
      line({ result: await classContext(String(body.query || ""), String(body.course || ""), { onProgress: (done, total) => line({ done, total }), shouldStop: () => closed, overview: body.overview === true }) });
    } catch (err) {
      line({ error: err.message });
    }
    return res.end();
  }
  if (p === "/api/calendar/done" && req.method === "POST") {
    const body = await readBody(req);
    await calendars.setDone(String(body.key || ""), body.done !== false);
    planners?.run().catch(() => {}); // off (or back on) your Google and iCloud planners too
    return send(res, 200, await calendars.view(String(body.code || "")));
  }
  if (p === "/api/calendar" && req.method === "GET") return send(res, 200, await calendars.view(url.searchParams.get("code") || ""));
  if (p === "/api/calendar" && req.method === "POST") {
    const body = await readBody(req, 4 * 1024 * 1024);
    await calendars.add({ text: body.text, code: String(body.code || ""), name: body.name });
    planners?.run().catch(() => {}); // new due dates go on to your planners too
    return send(res, 200, await calendars.view(String(body.code || "")));
  }
  if (p === "/api/calendar/remove" && req.method === "POST") {
    const body = await readBody(req);
    await calendars.remove(String(body.id || ""));
    return send(res, 200, await calendars.view(String(body.code || "")));
  }
  if (p === "/api/calendar/halo" && req.method === "POST") {
    const body = await readBody(req);
    await calendars.connectHalo();
    planners?.run().catch(() => {});
    return send(res, 200, await calendars.view(String(body.code || "")));
  }
  if (p === "/api/calendar/refresh" && req.method === "POST") {
    const body = await readBody(req);
    await calendars.refresh(true);
    planners?.run().catch(() => {});
    return send(res, 200, await calendars.view(String(body.code || "")));
  }
  // Make a file from an answer or a Studio item: Word, PowerPoint, Excel, PDF, MATLAB and so on (makers.js), saved with the class.
  if (p === "/api/make" && req.method === "GET") return send(res, 200, { formats: [...makers.FORMATS].filter((f) => f !== ".pdf" || printPdf) });
  if (p === "/api/make" && req.method === "POST") {
    const body = await readBody(req, 4 * 1024 * 1024);
    const item = body.item ? await studio.get(body.item) : null;
    const text = item ? asMarkdown(item) : String(body.text || "");
    const ext = String(body.format || "").toLowerCase();
    if (ext === "notes" && item?.kind === "wiki") { const saved = await saveNotes(item); await studio.savedAs(item.id, saved); return send(res, 200, saved); }
    const course = item ? item.course : String(body.course || "");
    const title = String(item?.title || makers.titled(text, "").title || body.title || "From DAJ").slice(0, 120);
    const subtitle = [course && courseTitle(course), new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })].filter(Boolean).join(" · ");
    const data = await makers.make(ext, text, title, { subtitle, printPdf });
    const saved = await saveMade(course, ext === ".m" ? matlabName(title) : title, ext, data);
    if (item) await studio.savedAs(item.id, saved);
    return send(res, 200, saved);
  }
  // A picture or video the page drew itself (mind map, diagram, infographic, video overview).
  if (p === "/api/make/raw" && req.method === "POST") {
    const name = fileNameOf(req);
    const ext = path.extname(name).toLowerCase();
    if (![".png", ".mp4", ".webm"].includes(ext)) return send(res, 415, { error: "DAJ can't save that kind of file." });
    const item = await studio.get(url.searchParams.get("item"));
    const data = await readRaw(req, 600 * 1024 * 1024);
    const saved = await saveMade(item.course, path.basename(name, path.extname(name)), ext, ext === ".mp4" ? makers.stampLength(data, Number(req.headers["x-seconds"])) : data);
    await studio.savedAs(item.id, saved);
    return send(res, 200, saved);
  }
  // The Studio (studio.js): flashcards, quiz, mind map, diagram, slides, infographic, table, report and video, made from a class's files.
  if (p === "/api/studio" && req.method === "GET") {
    return send(res, 200, { items: await studio.list(String(url.searchParams.get("course") || "")), kinds: Object.fromEntries(Object.entries(STUDIO_KINDS).map(([k, v]) => [k, v.label])), reports: Object.fromEntries(Object.entries(REPORTS).map(([k, v]) => [k, v[0]])) });
  }
  /** Long work: progress lines while it goes, then { result } or { error }. Stop on the page stops the AI too. */
  const working = async (work) => {
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
    const line = (value) => { if (!gone.signal.aborted) res.write(JSON.stringify(value) + "\n"); };
    try { line({ result: await work({ onProgress: line, signal: gone.signal }) }); } catch (err) { line({ error: err.message }); }
    return res.end();
  };
  if (p === "/api/memory" && req.method === "GET") return send(res, 200, await memory.view(url.searchParams.get("code") || ""));
  if (p === "/api/memory" && req.method === "PUT") {
    const body = await readBody(req);
    if (typeof body.code !== "string" || !body.code) return send(res, 400, { error: "Which class?" });
    return send(res, 200, await memory.save(body.code, body));
  }
  if (p === "/api/today" && req.method === "GET") return send(res, 200, await today.view());
  if (p === "/api/semester" && req.method === "GET") return send(res, 200, await semester.view());
  if (p === "/api/semester/start-days" && req.method === "GET") return send(res, 200, await semester.file()); // { events, text }: a calendar file
  if (p === "/api/exam/finish" && req.method === "POST") { const body = await readBody(req); return working((o) => exams.finish(body, o)); }
  if (p === "/api/exam/draft" && req.method === "POST") return send(res, 200, await exams.draft(await readBody(req)));
  if (p === "/api/exam/mark" && req.method === "POST") return send(res, 200, await exams.mark(await readBody(req)));
  if (p === "/api/tutor/plan" && req.method === "POST") { const body = await readBody(req); return working((o) => tutor.plan({ ...body, course: String(body.course || "") }, o)); }
  if (p === "/api/tutor/check" && req.method === "POST") { const body = await readBody(req); return working((o) => tutor.check(body, o)); }
  if (p === "/api/everything" && req.method === "GET") return send(res, 200, await searchEverything(String(url.searchParams.get("q") || "").slice(0, 200)));
  if (p === "/api/studio/make" && req.method === "POST") {
    const body = await readBody(req);
    return working(async (o) => {
      const cls = (await readOrganizer()).classes.find((c) => c.code === body.course);
      return studio.make({ ...body, course: String(body.course || ""), model: typeof body.model === "string" ? body.model : "", courseName: cls ? `${cls.code} ${cls.name}` : courseTitle(String(body.course || "")) }, o);
    });
  }
  if (p.startsWith("/api/studio/") && req.method === "GET") {
    const item = await studio.get(p.slice("/api/studio/".length));
    return send(res, 200, { ...item, markdown: asMarkdown(item) });
  }
  if (p === "/api/studio/remove" && req.method === "POST") { const { id } = await readBody(req); await studio.remove(id); await spaced.forget(String(id)); return send(res, 200, { ok: true }); }
  // Flashcards due (spaced.js): Studio cards and missed quiz questions come back just before you'd forget them.
  if (p === "/api/due" && req.method === "GET") return send(res, 200, await spaced.due(String(url.searchParams.get("course") || "")));
  if (p === "/api/due/item" && req.method === "GET") return send(res, 200, { cards: await spaced.forItem(String(url.searchParams.get("id") || "")) });
  if (p === "/api/due/rate" && req.method === "POST") { const card = await spaced.rate(await readBody(req)); today.studied(1).catch(() => {}); return send(res, 200, { card }); }
  // Audio overview (study tools): DAJ's voice reads the script, and the sound is saved in the class's "Study tools" folder.
  if (p === "/api/course/audio" && req.method === "POST") {
    let closed = false;
    res.on("close", () => { closed = true; });
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
    const line = (value) => { if (!closed) res.write(JSON.stringify(value) + "\n"); };
    try {
      line({ result: await saveAudioOverview(await readBody(req), (done, total) => line({ done, total }), () => closed) });
    } catch (err) {
      line({ error: err.message });
    }
    return res.end();
  }
  if (p === "/api/course/audio" && req.method === "GET") {
    const config = await readOrganizer();
    const root = await organizer.destinationRoot(config);
    const full = path.resolve(root, String(url.searchParams.get("path") || ""));
    if (!organizer.within(full, root) || path.extname(full).toLowerCase() !== ".wav") return send(res, 404, { error: "Not found" });
    const [realRoot, realFull] = await Promise.all([fsp.realpath(root).catch(() => null), fsp.realpath(full).catch(() => null)]);
    if (!realRoot || !realFull || !organizer.within(realFull, realRoot)) return send(res, 404, { error: "Not found" });
    const st = await fsp.stat(realFull).catch(() => null);
    if (!st?.isFile()) return send(res, 404, { error: "That sound file was moved or deleted." });
    return sendAudio(req, res, { full: realFull, size: st.size });
  }
  // Paper plan (papers.js): how finished papers for a class are laid out, and the sources they used.
  if (p === "/api/papers" && req.method === "POST") {
    const body = await readBody(req);
    return send(res, 200, await papers.find(String(body.course || ""), String(body.about || "").slice(0, 200)));
  }
  if (p === "/api/course/locate" && req.method === "POST") {
    const body = await readBody(req);
    return send(res, 200, await courses.locate(String(body.query || "").slice(0, 300), body.course, { names: body.names === true }));
  }
  if (p === "/api/title" && req.method === "POST") {
    const body = await readBody(req);
    return send(res, 200, { title: readTitle(await askLocalJson(titleRequest(body), typeof body.model === "string" ? body.model : "")) });
  }
  if (p === "/api/lectures" || p.startsWith("/api/lectures/")) return handleLectures(req, res, url);

  // Updates: only in the installed app. Checking asks GitHub for the newest release and sends nothing about you.
  if (p === "/api/update" && req.method === "GET") return send(res, 200, updater ? { available: true, on: (await readSettings()).autoUpdate !== false, ...updater.view() } : { available: false });
  if (p === "/api/update/check" && req.method === "POST") return send(res, 200, updater ? { available: true, on: (await readSettings()).autoUpdate !== false, ...(await updater.check()) } : { available: false });
  if (p === "/api/update/restart" && req.method === "POST") {
    if (!updater || !restartNow || !updater.view().ready) return send(res, 409, { error: "There's no update ready yet." });
    send(res, 200, { ok: true });
    setTimeout(restartNow, 300);
    return;
  }
  if (p === "/api/settings" && req.method === "GET") return send(res, 200, { ...(await readSettings()), home: !!door }); // home: the page says "server" where it's one

  if (p === "/api/settings" && req.method === "PUT") {
    const body = await readBody(req);
    const current = await readSettings();
    const next = { ...current };
    if (typeof body.serverUrl === "string") {
      const base = cleanBase(body.serverUrl);
      if (base && !isLocalUrl(base)) return send(res, 400, { error: "Only localhost model servers are allowed." });
      next.serverUrl = base;
    }
    if (typeof body.model === "string") next.model = body.model;
    if (typeof body.visionModel === "string") next.visionModel = body.visionModel;
    for (const key of ["autoModel", "councilOn", "introSeen", "introAlways", "introSound", "readAloud", "autoUpdate"]) if (typeof body[key] === "boolean") next[key] = body[key];
    if (updater && typeof body.autoUpdate === "boolean") { if (body.autoUpdate) updater.start(5000); else updater.stop(); }
    if (Array.isArray(body.councilModels)) next.councilModels = body.councilModels.filter((m) => typeof m === "string");
    if (typeof body.workspaceFolder === "string") next.workspaceFolder = body.workspaceFolder.trim().replace(/^"(.*)"$/, "$1");
    await saveJson(SETTINGS_FILE, next);
    return send(res, 200, { ...next, home: !!door });
  }

  if (p === "/api/status" && req.method === "GET") return send(res, 200, await aiStatus());

  if (p === "/api/vision" && req.method === "GET") return send(res, 200, await visionModels());
  if (p === "/api/models/more") {
    if (!catalog) return send(res, 200, { available: false, models: [] });
    if (req.method === "GET") return send(res, 200, { available: true, models: catalog.view() });
    const body = await readBody(req);
    const id = String(body.id || "");
    const models = body.action === "get" ? catalog.get(id) : body.action === "stop" ? catalog.stop(id) : body.action === "remove" ? await catalog.remove(id) : null;
    if (!models) return send(res, 400, { error: "Unknown action." });
    return send(res, 200, { available: true, models });
  }

  // Stream a chat answer from one model. Body: { model, messages }
  if (p === "/api/chat" && req.method === "POST") {
    memory.stop();
    const body = await readBody(req);
    // Only a model the user picked from the online list goes online. Local models never end up here.
    if (online.isOnline(body.model) && Array.isArray(body.messages)) {
      const gone = new AbortController();
      res.on("close", () => gone.abort());
      const upstream = await online.chat(body.model, body.messages, gone.signal);
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
      return streamAnswer(upstream, res, gone.signal, "online");
    }
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    chatting++;
    try {
      const { upstream, again, base } = await askLocal(body, gone.signal);
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-DAJ-Server": base, "X-DAJ-Model": body.model });
      return await streamAnswer(upstream, res, gone.signal, "local", again);
    } finally { chatting--; }
  }

  // ----- conversations (saved as JSON files in data/conversations) -----
  if (p === "/api/conversations" && req.method === "GET") {
    const names = (await fsp.readdir(CONV_DIR)).filter((n) => n.endsWith(".json"));
    const list = [];
    for (const n of names) {
      try {
        const c = JSON.parse(await fsp.readFile(path.join(CONV_DIR, n), "utf8"));
        list.push({ id: c.id, title: c.title, updatedAt: c.updatedAt, course: c.course || "" });
      } catch {
        /* skip unreadable file */
      }
    }
    list.sort((a, b) => b.updatedAt - a.updatedAt);
    return send(res, 200, list);
  }

  const convMatch = p.match(/^\/api\/conversations\/([^/]+)$/);
  if (convMatch) {
    const id = safeId(convMatch[1]);
    if (!id) return send(res, 400, { error: "Bad conversation id." });
    const file = path.join(CONV_DIR, `${id}.json`);
    if (req.method === "GET") {
      try {
        return send(res, 200, JSON.parse(await fsp.readFile(file, "utf8")));
      } catch {
        return send(res, 404, { error: "Conversation not found." });
      }
    }
    if (req.method === "PUT") {
      const body = await readBody(req);
      body.id = id;
      await saveJson(file, body);
      memory.after(body);
      return send(res, 200, { ok: true });
    }
    if (req.method === "DELETE") {
      await fsp.rm(file, { force: true });
      await memory.forget(id);
      return send(res, 200, { ok: true });
    }
  }

  // Text of a PDF or Word file picked in the browser. The file itself isn't saved.
  if (p === "/api/extract" && req.method === "POST") {
    if (!(Number(req.headers["content-length"]) > reader.MAX_BYTES)) return send(res, 200, await reader.extractText(await readRaw(req, reader.MAX_BYTES), fileNameOf(req), { maxChars: MAX_FILE_CHARS }));
    // A big file goes to the disk first, is read there, and the copy is removed again.
    if (Number(req.headers["content-length"]) > reader.MAX_FILE) return send(res, 413, { error: "This file is over 5 GB, the most DAJ takes." });
    const temp = path.join(os.tmpdir(), `daj-big-${crypto.randomUUID()}${path.extname(fileNameOf(req)).toLowerCase()}`);
    try {
      let size = 0;
      await require("stream/promises").pipeline(req, async function* (parts) { for await (const c of parts) { size += c.length; if (size > reader.MAX_FILE) throw Object.assign(new Error("This file is over 5 GB, the most DAJ takes."), { status: 413 }); yield c; } }, fs.createWriteStream(temp));
      return send(res, 200, await reader.extractFile(temp, { name: fileNameOf(req), maxChars: MAX_FILE_CHARS }));
    } catch (e) {
      if (e.code === "ENOSPC") return send(res, 507, { error: "There isn't enough free space on this computer to read this file." });
      throw e;
    } finally { await fsp.rm(temp, { force: true }); }
  }

  // One page of a scanned PDF, drawn by DAJ's page, read by a model on this computer that can look at pictures.
  if (p === "/api/scan/page" && req.method === "POST") {
    const body = await readBody(req);
    const done = await scans.page(body.hash, Number(body.page));
    if (done) return send(res, 200, { ...done, saved: true });
    const { model } = await visionModels();
    return send(res, 200, await scans.read(body, model, (request, m) => askLocalJson(request, m, READ_PAGE)));
  }

  // ----- workspace folder: read-only listing and preview of ONE user-chosen folder -----
  if (p === "/api/files" && req.method === "GET") {
    const settings = await readSettings();
    if (!settings.workspaceFolder) return send(res, 200, { folder: "", entries: [] });
    const dir = insideWorkspace(settings.workspaceFolder, url.searchParams.get("path") || ".");
    if (!dir) return send(res, 400, { error: "That path is outside your chosen folder." });
    try {
      const dirents = await fsp.readdir(dir, { withFileTypes: true });
      const entries = [];
      for (const d of dirents.slice(0, MAX_LIST)) {
        if (d.name.startsWith(".")) continue;
        const full = path.join(dir, d.name);
        let size = 0;
        try {
          size = d.isFile() ? (await fsp.stat(full)).size : 0;
        } catch {
          /* ignore */
        }
        const ext = path.extname(d.name).toLowerCase();
        entries.push({
          name: d.name,
          path: path.relative(path.resolve(settings.workspaceFolder), full).split(path.sep).join("/"),
          dir: d.isDirectory(),
          size,
          readable: d.isFile() && (TEXT_EXTENSIONS.has(ext) || reader.DOC_EXT.has(ext)),
          picture: d.isFile() && hasPicture(d.name),
        });
      }
      if (await mplab.isProject(dir)) entries.unshift({ name: `Whole MPLAB X project: ${path.basename(dir)}`, path: path.relative(path.resolve(settings.workspaceFolder), dir).split(path.sep).join("/") || ".", dir: false, size: 0, readable: true, first: true });
      entries.sort((a, b) => (a.first ? -1 : b.first ? 1 : a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
      return send(res, 200, {
        folder: settings.workspaceFolder,
        path: path.relative(path.resolve(settings.workspaceFolder), dir).split(path.sep).join("/"),
        entries,
        truncated: dirents.length > MAX_LIST,
      });
    } catch (err) {
      return send(res, 400, { error: err.code === "ENOENT" ? "This folder was moved, renamed, or deleted. Press Browse to choose another, or Open my organized files." : err.code === "EPERM" || err.code === "EACCES" ? "Windows won't let DAJ open this folder. Choose another one." : `DAJ could not open that folder: ${err.code || err.message}` });
    }
  }

  if (p === "/api/file" && req.method === "GET") {
    const file = await workspaceFile(url.searchParams.get("path"), url.searchParams.get("place") || "", true);
    if ((await fsp.stat(file)).isDirectory()) { // an MPLAB X project is a folder
      const text = await mplab.readProjectFolder(file);
      return send(res, 200, { name: path.basename(file), text: text.slice(0, MAX_FILE_CHARS), truncated: text.length > MAX_FILE_CHARS, totalChars: text.length });
    }
    const ext = path.extname(file).toLowerCase();
    if (reader.DOC_EXT.has(ext)) {
      try {
        return send(res, 200, { name: path.basename(file), ...(await reader.extractFile(file, { maxChars: MAX_FILE_CHARS })) });
      } catch (err) {
        return send(res, err.status || 400, { error: err.status ? err.message : `DAJ could not read that file: ${err.code || err.message}`, ...(err.scanned ? { scanned: true } : {}) });
      }
    }
    if (!TEXT_EXTENSIONS.has(ext)) {
      return send(res, 415, { error: `DAJ can read documents, slides, spreadsheets, code, and engineering files such as Multisim, SolidWorks, MATLAB and MPLAB X. ${ext || "This file type"} can't be read yet.` });
    }
    try {
      const text = await reader.readPlain(file);
      return send(res, 200, {
        name: path.basename(file),
        text: text.slice(0, MAX_FILE_CHARS),
        truncated: text.length > MAX_FILE_CHARS,
        totalChars: text.length,
      });
    } catch (err) {
      return send(res, 400, { error: `DAJ could not read that file: ${err.code || err.message}` });
    }
  }

  return send(res, 404, { error: "Not found" });
}

// ---------- static files ----------

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".woff2": "font/woff2",
};

async function serveStatic(req, res, url) {
  const rel = url.pathname === "/" ? "/index.html" : url.pathname;
  const vendor = ["/vendor/pdfjs/", "/vendor/katex/"].find((v) => rel.startsWith(v)) || "";
  const dir = vendor ? path.join(ROOT, "vendor", vendor.split("/")[2]) : PUBLIC_DIR;
  const file = insideWorkspace(dir, "./" + decodeURIComponent(rel.slice(vendor.length)));
  if (!file) return send(res, 403, "Forbidden");
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
    res.end(data);
  } catch {
    send(res, 404, "Not found");
  }
}

// ---------- server ----------

const server = http.createServer(async (req, res) => {
  if (door) {
    const at = new URL(req.url, "http://daj");
    if (at.pathname === "/phone" || at.pathname.startsWith("/phone/")) return phonePage(req, res, at);
    try { if (!(await door(req, res, at))) return; } catch (err) { return res.headersSent ? res.end() : send(res, err.status || 500, { error: err.message }); }
  }
  // Only answer to DAJ's own address, so a website can't reach it under another name. (On a home server, the door checks this and asks for the password.)
  else if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) {
    return send(res, 403, { error: "Unknown host." });
  }
  // Block other websites in your browser from calling DAJ's API.
  const origin = req.headers.origin;
  if (!door && origin && origin !== `http://127.0.0.1:${PORT}` && origin !== `http://localhost:${PORT}`) {
    return send(res, 403, { error: "Cross-site requests are not allowed." });
  }
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  try {
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    return await serveStatic(req, res, url);
  } catch (err) {
    if (!res.headersSent) send(res, err.status || 500, { error: err.message || "Server error", ...(err.scanned ? { scanned: true } : {}) });
    else res.end();
  }
});

/**
 * On a home server your phone finds its page at DAJ's own address, under /phone/, so there's no second app to install. It's the phone box (phone/box.js):
 * every phone has its own key and never gets to the rest of DAJ, which is why this part doesn't ask for DAJ's password.
 */
function phonePage(req, res, url) {
  const handle = pickup.box();
  if (!sameSite(req)) return send(res, 403, { error: "Cross-site requests are not allowed." });
  if (!handle) return send(res, 404, { error: "The phone part is off. Turn it on in DAJ: Settings, then Phone." });
  if (url.pathname === "/phone") { res.writeHead(303, { Location: "/phone/" }); return res.end(); }
  req.url = url.pathname.slice("/phone".length) + url.search;
  return handle(req, res);
}

let door = null; // the password in front of DAJ on a home server (door.js)
/** Used by the desktop app and homeserver.js. Port 0 picks any free port. Returns the port in use. */
async function startServer(options) {
  door = options.door || null;
  if (options.host && !isLocalUrl(`http://${options.host}`) && !door) throw new Error("DAJ only opens to other devices behind a password.");
  engine = options.engine || null;
  catalog = engine?.dir ? createCatalog({ dir: engine.dir, onChange: () => engine.reload() }) : null;
  reveal = options.reveal || null;
  openFile = options.openFile || null;
  printPdf = options.printPdf || null;
  onNewFiles = options.onNewFiles || null;
  updater = options.updater || null;
  restartNow = options.restartNow || null;
  await ensureDirs();
  if (updater && (await readSettings()).autoUpdate !== false) updater.start();
  openLectures(options.speech);
  pickup.setLock(options.lock || null);
  pickup.atHome(!!door);
  pickup.view().then((v) => { if (v.connected) pickup.start(); }).catch(() => {}); // collects every 30 seconds while DAJ is open
  phoneAnswers.start();
  voice = createVoice({ dir: path.join(DATA_DIR, "voice"), speech: options.speech, folder: options.voice });
  const test = process.env.DAJ_ONLINE_TEST; // only for tests, and only on this computer
  online = createOnline({ file: path.join(DATA_DIR, "online.json"), lock: options.lock, bases: test && isLocalUrl(test) ? { groq: `${test}/groq`, openrouter: `${test}/openrouter` } : {} });
  inbox.start();
  mirrorSoon(60 * 1000);
  setInterval(() => mirrorSoon(0), 30 * 60 * 1000).unref?.();
  // Due dates: Halo (in the desktop app) and calendar links are read again every few hours while DAJ is open.
  calendars.setHalo(options.halo);
  if (options.googleClient?.id && options.lock && options.openBrowser) {
    google = createGoogle({ file: path.join(DATA_DIR, "google.json"), lock: options.lock, client: options.googleClient, openBrowser: options.openBrowser });
    gdrive = createDrive({ google, file: path.join(DATA_DIR, "google-drive.json") });
    calendars.setGoogle(google);
  }
  planners = createCalSync({ file: path.join(DATA_DIR, "planners.json"), google, lock: options.lock || null, items: () => calendars.itemsFor("@*") });
  calendars.setIcloud(planners);
  setTimeout(() => planners.run().catch(() => {}), 60 * 1000).unref();
  setInterval(() => planners.run().catch(() => {}), 2 * 60 * 60 * 1000).unref();
  setTimeout(() => calendars.refresh().catch(() => {}), 15000).unref();
  setInterval(() => calendars.refresh().catch(() => {}), 60 * 60 * 1000).unref();
  await new Promise((resolve, reject) => server.once("error", reject).listen(options.port, options.host || "127.0.0.1", resolve));
  PORT = server.address().port;
  return PORT;
}

if (require.main === module) {
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.log(`DAJ seems to be running already. Open http://127.0.0.1:${PORT} in your browser.`);
    } else {
      console.error("DAJ could not start:", err.message);
    }
    process.exit(1);
  });
  ensureDirs().then(() => {
    openLectures(null); // the speech engine comes with the desktop app
    inbox.start();
    pickup.view().then((v) => { if (v.connected) pickup.start(); }).catch(() => {});
    phoneAnswers.start();
    server.listen(PORT, "127.0.0.1", () => {
      console.log(`DAJ is running at http://127.0.0.1:${PORT}`);
      console.log("It only listens on this computer and only talks to local model servers.");
      console.log("Press Ctrl+C to stop.");
    });
  });
}

module.exports = { isLocalUrl, insideWorkspace, startServer, stopHelpers: () => { phoneAnswers.stop(); pickup.stop(); catalog?.stopAll(); inbox.close(); voice.close(); if (lectures) lectures.close(); } };
