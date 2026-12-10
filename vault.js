// Two separate things, both made of copies on this computer:
// 1. Your private Obsidian vault: organized files are copied into its "DAJ" folder, with a linked index note for each class or project.
// 2. A shared library folder: only files you pick, one by one, for you to put online yourself. DAJ never uploads anything.
"use strict";

const fsp = require("fs/promises");
const path = require("path");
const organizer = require("./organizer");
const site = require("./site");
const { textOf } = require("./lectures");

const FOLDER = "DAJ";
const START = "%% DAJ list: anything between these two lines is rewritten by DAJ %%";
const END = "%% end of DAJ list %%";
const AUDIO = new Set([".wav", ".mp3", ".m4a", ".flac", ".ogg"]);
const MAX_SIZE = 100 * 1024 * 1024;
const MAX_SHARED = 25 * 1024 * 1024; // the most GitHub accepts through its website
const PAGE_TEXT = 30000;
const SHAREABLE = { class: ["Notes", "Class Photos"], project: ["Notes", "Photos", "Other"] };
const SHARE_TEXT = new Set([".txt", ".md", ".pdf", ".docx"]);
const SHARE_IMAGE = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".bmp", ".tif", ".tiff"]);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const isFolder = (p) => fsp.stat(p).then((s) => s.isDirectory(), () => false);
const oneLine = (s, max) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const label = (s) => s.replace(/[\\[\]]/g, "\\$&").replace(/[<>]/g, "");
const link = (rel, text = path.basename(rel)) => `[${label(text)}](${rel.split(/[\\/]/).map(encodeURIComponent).join("/").replace(/\(/g, "%28").replace(/\)/g, "%29")})`;

function createVault({ dir, getConfig, obsidianList = process.env.APPDATA ? path.join(process.env.APPDATA, "obsidian", "obsidian.json") : "" }) {
  const stateFile = path.join(dir, "vault.json");
  let queue = Promise.resolve();
  const only = (job) => { const r = queue.then(job); queue = r.catch(() => {}); return r; };

  async function load() {
    let s = {};
    try { s = JSON.parse(await fsp.readFile(stateFile, "utf8")) || {}; } catch { /* first run */ }
    return { folder: "", auto: true, synced: {}, last: null, shared: "", by: "", name: "", ...s };
  }
  const store = (s) => writeSafely(stateFile, JSON.stringify(s));
  async function writeSafely(file, text) {
    const tmp = `${file}.daj-tmp`;
    await fsp.writeFile(tmp, text, "utf8");
    await fsp.rename(tmp, file);
  }

  /** Vaults Obsidian already knows about, so you can pick one instead of hunting for it. */
  async function known() {
    try {
      const list = Object.values(JSON.parse(await fsp.readFile(obsidianList, "utf8")).vaults || {}).map((v) => v.path).filter((p) => typeof p === "string");
      const found = [];
      for (const p of list) if (await isFolder(p)) found.push(p);
      return found;
    } catch {
      return [];
    }
  }

  /** Check a chosen folder against the others, so private, shared, and incoming files never mix. */
  async function checkFolder(value, what, config, other) {
    const typed = String(value || "").trim().replace(/^"(.*)"$/, "$1");
    if (!typed) return "";
    if (!path.isAbsolute(typed) || !(await isFolder(typed))) throw fail(`The ${what} was not found: ${typed}`);
    const folder = await organizer.realish(typed);
    if (path.parse(folder).root === folder) throw fail(`Pick a specific folder for the ${what}, not a whole drive.`);
    const destination = config.destination ? await organizer.realish(config.destination) : "";
    if (destination && (organizer.within(destination, folder) || organizer.within(folder, destination))) throw fail(`The ${what} and your organized files need to be in separate folders.`);
    for (const source of [config.inbox, ...(config.sources || [])].filter(Boolean)) if (organizer.within(folder, await organizer.realish(source))) throw fail(`The ${what} can't be inside the folder you're organizing, or DAJ would see its own copies as new files.`);
    if (config.reference && organizer.within(folder, await organizer.realish(config.reference))) throw fail("Your reference folder is protected, so DAJ can't save files inside it.");
    if (other && (organizer.within(folder, other) || organizer.within(other, folder))) throw fail("Keep your private vault and the shared library in separate folders, so private notes are never shared by accident.");
    return folder;
  }

  const save = (patch) => only(async () => {
    const s = await load();
    const config = await getConfig();
    if (typeof patch.folder === "string") {
      const folder = await checkFolder(patch.folder, "vault", config, s.shared);
      if (folder !== s.folder) Object.assign(s, { folder, synced: {}, last: null });
    }
    if (typeof patch.shared === "string") s.shared = await checkFolder(patch.shared, "shared library folder", config, s.folder);
    if (typeof patch.auto === "boolean") s.auto = patch.auto;
    if (typeof patch.by === "string") s.by = oneLine(patch.by, 40);
    if (typeof patch.name === "string") s.name = oneLine(patch.name, 80);
    if (typeof patch.shared === "string" && s.shared) await writePage(s, await library(s));
    await store(s);
  });

  /** Rewrite only DAJ's own part of a note. A note whose markers were removed is left alone. */
  async function writeList(file, title, list) {
    const part = `${START}\n${list}\n${END}`;
    const st = await fsp.lstat(file).catch(() => null);
    if (!st) return writeSafely(file, `# ${title}\n\n${part}\n`);
    if (!st.isFile()) return;
    const old = await fsp.readFile(file, "utf8");
    const from = old.indexOf(START);
    const to = old.indexOf(END);
    if (from < 0 || to < from) return;
    const next = old.slice(0, from) + part + old.slice(to + END.length);
    if (next !== old) await writeSafely(file, next);
  }

  /** The class or project folder a path belongs to, such as "Spring 2027\STG-242" or "Projects\Shed". */
  const groupOf = (config, rel) => config.classes.map((c) => ({ code: c.code, project: !!c.project, folder: path.join(...organizer.folderFor(config, c.code)) }))
    .find((g) => rel.toLowerCase().startsWith(g.folder.toLowerCase() + path.sep));

  const sync = () => only(async () => {
    const s = await load();
    if (!s.folder) throw fail("Choose your Obsidian vault first.");
    const config = await getConfig();
    await checkFolder(s.folder, "vault", config, s.shared); // folders may have changed since it was chosen
    const source = await organizer.destinationRoot(config);
    const root = path.join(s.folder, FOLDER);
    const result = { at: Date.now(), copied: 0, audio: 0, large: 0, failed: [] };
    const walked = (await isFolder(source)) ? await organizer.walk(source, { maxFiles: 10000, maxDepth: 10 }) : { files: [] };
    for (const f of walked.files) {
      const rel = path.relative(source, f.full);
      const ext = path.extname(rel).toLowerCase();
      if (path.basename(rel) === organizer.LOG_NAME) continue;
      if (AUDIO.has(ext)) { result.audio++; continue; }
      if (f.size > MAX_SIZE) { result.large++; continue; }
      const mark = `${f.size}|${f.mtime.getTime()}`;
      if (s.synced[rel]?.mark === mark) continue; // already copied once, even if you moved or deleted it since
      try {
        const sha256 = await organizer.hashFile(f.full);
        const stem = rel.slice(0, rel.length - ext.length);
        const end = ext === ".txt" ? ".md" : ext; // Obsidian doesn't show .txt files
        let to = stem + end;
        for (let n = 2; ; n++) {
          const there = await fsp.lstat(path.join(root, to)).catch(() => null);
          if (!there) {
            const st = await fsp.lstat(f.full);
            await organizer.copyOne(root, { source: f.full, target: path.join(root, to), size: st.size, mtimeMs: st.mtimeMs, sha256 });
            result.copied++;
            break;
          }
          if (there.isFile() && there.size === f.size && (await organizer.hashFile(path.join(root, to))) === sha256) break;
          to = `${stem}-${n}${end}`; // never overwrite something different
        }
        s.synced[rel] = { mark, to };
      } catch (err) {
        result.failed.push(`${rel}: ${err.message}`);
      }
    }
    // One index note per class or project, plus a home note that links them.
    const groups = new Map();
    for (const { to } of Object.values(s.synced)) {
      const g = groupOf(config, to);
      if (!g || !(await fsp.lstat(path.join(root, to)).catch(() => null))) continue;
      if (!groups.has(g.folder)) groups.set(g.folder, { ...g, files: [] });
      groups.get(g.folder).files.push(to);
    }
    const home = [];
    for (const g of [...groups.values()].sort((a, b) => a.folder.localeCompare(b.folder))) {
      const kinds = new Map();
      for (const to of g.files.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
        const kind = path.relative(g.folder, to).split(path.sep)[0];
        kinds.set(kind, [...(kinds.get(kind) || []), `- ${link(path.relative(g.folder, to))}`]);
      }
      const note = path.join(g.folder, `${g.code} index.md`);
      await writeList(path.join(root, note), g.code, [...kinds].map(([k, l]) => `## ${k}\n${l.join("\n")}`).join("\n\n"));
      home.push(`- ${link(note, g.code)} (${g.files.length} ${g.files.length === 1 ? "file" : "files"})`);
    }
    if (home.length) await writeList(path.join(root, "DAJ home.md"), "DAJ", home.join("\n"));
    s.last = { ...result, failed: result.failed.slice(0, 20), total: Object.keys(s.synced).length };
    await store(s);
    return s.last;
  });

  /** After copies or at startup. Problems are shown on the vault screen instead of interrupting. */
  async function auto() {
    const s = await load();
    if (!s.folder || !s.auto) return;
    await sync().catch((err) => only(async () => store({ ...(await load()), last: { at: Date.now(), error: err.message } })).catch(() => {}));
  }

  // ---------- shared library ----------

  async function library(s) {
    const file = path.join(s.shared, "library.json");
    let raw;
    try { raw = await fsp.readFile(file, "utf8"); } catch (err) { if (err.code === "ENOENT") return []; throw err; }
    try {
      const items = JSON.parse(raw).items;
      if (Array.isArray(items)) return items.filter((i) => i && typeof i.file === "string");
    } catch { /* handled below */ }
    throw fail(`The shared library's list can't be read: ${file}`, 500);
  }
  async function storeLibrary(s, items) {
    await writeSafely(path.join(s.shared, "library.json"), JSON.stringify({ items }, null, 2));
    const groups = new Map();
    for (const i of items) groups.set(i.course, [...(groups.get(i.course) || []), `- ${link(i.file, i.title)}${i.about ? `: ${label(i.about)}` : ""}${i.by ? ` (shared by ${label(i.by)})` : ""}`]);
    await writeList(path.join(s.shared, "Start here.md"), "Shared library", [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([c, l]) => `## ${label(c)}\n${l.join("\n")}`).join("\n\n") || "Nothing shared yet.");
    await writePage(s, items);
  }

  /** The web page, README, and GitHub setting, all inside the library folder. Files DAJ didn't make are left alone. */
  async function writePage(s, items) {
    const name = s.name || "Shared library";
    const index = path.join(s.shared, "index.html");
    const st = await fsp.lstat(index).catch(() => null);
    if (st && !(st.isFile() && (await fsp.readFile(index, "utf8")).includes(site.MARK))) throw fail("The library folder already has a web page DAJ didn't make. Choose an empty folder.", 409);
    const full = [];
    for (const i of items) {
      const file = path.resolve(s.shared, i.file);
      const f = organizer.within(file, s.shared) ? await fsp.lstat(file).catch(() => null) : null;
      if (!f?.isFile()) continue; // removed by hand
      const text = await textOf({ full: file, size: f.size, mtime: f.mtime });
      full.push({ ...i, text: text.slice(0, PAGE_TEXT), cut: text.length > PAGE_TEXT });
    }
    await writeSafely(index, site.pageHtml(name, full));
    for (const [file, text] of [["README.md", site.readme(name)], [".nojekyll", ""]]) await fsp.writeFile(path.join(s.shared, file), text, { flag: "wx" }).catch((err) => { if (err.code !== "EEXIST") throw err; });
  }

  /** Bring the page up to date and return where it is. */
  const page = () => only(async () => {
    const s = await load();
    if (!s.shared) throw fail("Choose a folder for the shared library first.");
    await checkFolder(s.shared, "shared library folder", await getConfig(), s.folder);
    await writePage(s, await library(s));
    return path.join(s.shared, "index.html");
  });

  /** Organized files that may be shared: your notes and photos, never assignments, slides, or recordings. */
  async function shareable() {
    const config = await getConfig();
    const source = await organizer.destinationRoot(config);
    if (!(await isFolder(source))) return [];
    const files = [];
    for (const f of (await organizer.walk(source, { maxFiles: 10000, maxDepth: 10 })).files) {
      const rel = path.relative(source, f.full);
      const g = groupOf(config, rel);
      const ext = path.extname(rel).toLowerCase();
      const image = SHARE_IMAGE.has(ext);
      if (!g || f.size > MAX_SHARED || !(image || SHARE_TEXT.has(ext))) continue;
      if (!SHAREABLE[g.project ? "project" : "class"].includes(path.relative(g.folder, rel).split(path.sep)[0])) continue;
      files.push({ path: rel, full: f.full, size: f.size, course: g.code, image });
    }
    return files;
  }
  async function shareFile(rel) {
    const f = (await shareable()).find((x) => x.path === rel);
    if (!f) throw fail("That file can't be shared. Only your own notes and photos can.");
    return f;
  }

  const share = ({ path: rel, title, about, by, confirmed, image }) => only(async () => {
    const s = await load();
    if (!s.shared) throw fail("Choose a folder for the shared library first.");
    if (confirmed !== true) throw fail("Confirm that you made this, or have permission to share it.");
    await checkFolder(s.shared, "shared library folder", await getConfig(), s.folder);
    const f = await shareFile(rel);
    const items = await library(s);
    if (items.some((i) => s.sharedFrom?.[i.file] === rel)) throw fail("That file is already in the shared library.", 409);
    const { name: stem, ext } = path.parse(rel);
    const folder = path.join(s.shared, f.course);
    await organizer.safeMkdir(s.shared, folder);
    let bytes;
    let end = ext.toLowerCase() === ".txt" ? ".md" : ext.toLowerCase();
    if (f.image) {
      // DAJ's page redraws the picture first, which leaves out hidden details such as where it was taken.
      if (typeof image !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(image)) throw fail("DAJ couldn't prepare that picture.");
      bytes = Buffer.from(image.slice(image.indexOf(",") + 1), "base64");
      end = ".jpg";
    } else bytes = await fsp.readFile(f.full);
    let file = "";
    for (let n = 1; !file; n++) {
      const name = path.join(folder, `${stem}${n > 1 ? `-${n}` : ""}${end}`);
      try { await fsp.writeFile(name, bytes, { flag: "wx" }); file = name; } catch (err) { if (err.code !== "EEXIST" || n > 999) throw err; }
    }
    items.push({ file: path.relative(s.shared, file).split(path.sep).join("/"), title: oneLine(title, 100) || stem, about: oneLine(about, 300), by: typeof by === "string" ? oneLine(by, 40) : s.by, course: f.course, added: organizer.toIsoDate(new Date()), sha256: await organizer.hashFile(file) });
    await storeLibrary(s, items);
    s.sharedFrom = { ...s.sharedFrom, [items.at(-1).file]: rel }; // kept on this computer only
    await store(s);
  });

  /** Take back one shared copy. The organized file and your original aren't touched. */
  const unshare = (file) => only(async () => {
    const s = await load();
    const items = s.shared ? await library(s) : [];
    const item = items.find((i) => i.file === file);
    if (!item) throw fail("That file isn't in the shared library.", 404);
    const full = path.resolve(s.shared, item.file);
    if (!organizer.within(full, s.shared) || path.dirname(full) === s.shared) throw fail("That file is outside the shared library.");
    const real = await fsp.realpath(full).catch(() => "");
    if (real) {
      if (real !== full || (await organizer.hashFile(full)) !== item.sha256) throw fail("That copy was changed since DAJ shared it, so DAJ left it alone. You can delete it yourself.", 409);
      await fsp.unlink(full);
    }
    await storeLibrary(s, items.filter((i) => i !== item));
    if (s.sharedFrom) delete s.sharedFrom[item.file];
    await store(s);
  });

  async function view() {
    const s = await load();
    const config = await getConfig();
    let shared = [];
    let sharedProblem = "";
    if (s.shared) try { shared = await library(s); } catch (err) { sharedProblem = err.message; }
    const taken = new Set(Object.values(s.sharedFrom || {}));
    const files = await shareable().catch(() => []);
    return {
      folder: s.folder, auto: s.auto, last: s.last, vaults: await known(), destination: config.destination, sharedFolder: s.shared, by: s.by, name: s.name, sharedProblem,
      shared: shared.map(({ file, title, about, course, by }) => ({ file, title, about, course, by })),
      files: files.filter((f) => !taken.has(f.path)).map(({ full, ...f }) => f),
    };
  }

  return { view, save, sync, auto, share, unshare, shareFile, page };
}

module.exports = { createVault };
