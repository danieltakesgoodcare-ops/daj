// Notices files that arrive in the folders you're organizing, while DAJ is open or since it was last open.
// It only looks at names, sizes, and dates here. Nothing is opened, moved, or copied until you review it.
"use strict";

const fsp = require("fs/promises");
const path = require("path");
const organizer = require("./organizer");

const MAX_FILES = 20000;

/** onNew(count) is called when files arrive. Set `every` to 0 to check only when asked (for tests). */
function createInbox({ dir, getConfig, protect = [], onNew = () => {}, every = 10000 }) {
  const stateFile = path.join(dir, "inbox.json");
  let state = null; // { inbox, sources: folders seen before, known: Set of paths, fresh: Set of paths }
  let settling = new Map(); // files seen once, which may still be downloading
  let problem = "";
  let timer = null;
  let closed = false;
  let queue = Promise.resolve();

  /** Run one job at a time, so a check and a click can't overwrite each other. */
  const only = (job) => {
    const result = queue.then(job);
    queue = result.catch(() => {});
    return result;
  };

  async function load() {
    if (state) return;
    let saved = {};
    try { saved = JSON.parse(await fsp.readFile(stateFile, "utf8")); } catch { /* first run, or damaged: start over */ }
    const list = (v) => new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
    const inbox = typeof saved?.inbox === "string" ? saved.inbox : "";
    state = { inbox, sources: Array.isArray(saved?.sources) ? [...list(saved.sources)] : [inbox], known: list(saved?.known), fresh: list(saved?.fresh) };
  }
  async function store() {
    const tmp = `${stateFile}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ inbox: state.inbox, sources: state.sources, known: [...state.known], fresh: [...state.fresh] }), "utf8");
    await fsp.rename(tmp, stateFile);
  }

  async function look() {
    const config = await getConfig();
    await load();
    problem = "";
    if (!config.inbox || !config.watch) {
      // Forget the old list, so turning this on later doesn't call everything new.
      if (state.inbox) { state = { inbox: "", sources: [], known: new Set(), fresh: new Set() }; await store(); }
      settling.clear();
      return;
    }
    const roots = await organizer.resolveRoots(config);
    const found = await organizer.walkSources(roots, { protect, maxFiles: MAX_FILES });
    const now = new Map(found.files.map((f) => [organizer.idOf(roots, f.full), f]));

    if (state.inbox !== roots.inbox) {
      // A newly chosen folder: what's already there isn't "new".
      state = { inbox: roots.inbox, sources: roots.sources, known: new Set(now.keys()), fresh: new Set() };
      settling.clear();
      return store();
    }
    let changed = false;
    let arrived = 0;
    const added = roots.sources.filter((s) => !state.sources.includes(s));
    for (const [rel, f] of now) if (added.some((s) => organizer.within(f.full, s))) { state.known.add(rel); changed = true; }
    const sources = [...roots.sources, ...roots.missing.filter((s) => state.sources.includes(s))];
    if (sources.join("|") !== state.sources.join("|")) { state.sources = sources; changed = true; }
    const waiting = new Map();
    for (const [rel, f] of now) {
      if (state.known.has(rel)) continue;
      const mark = `${f.size}|${f.mtime.getTime()}`;
      if (f.size > 0 && settling.get(rel) === mark) { // unchanged since the last check, so it has finished arriving
        state.known.add(rel);
        state.fresh.add(rel);
        arrived++;
        changed = true;
      } else waiting.set(rel, mark);
    }
    settling = waiting;
    // Drop files that are gone, unless part of the folder couldn't be read this time.
    if (!found.truncated && !found.skipped.unreadable && !roots.missing.length) {
      for (const rel of state.known) if (!now.has(rel)) { state.known.delete(rel); state.fresh.delete(rel); changed = true; }
    }
    if (roots.missing.length) problem = `Not found right now: ${roots.missing.join(", ")}.`;
    if (changed) await store();
    if (arrived) onNew(arrived);
  }

  const check = () => only(async () => {
    try { await look(); } catch (err) { problem = err.message; }
  });

  async function loop() {
    const started = Date.now();
    await check();
    if (closed) return;
    timer = setTimeout(loop, Math.max(every, (Date.now() - started) * 20)); // a huge or slow folder is checked less often
    timer.unref();
  }

  return {
    check,
    start: () => { if (every) loop(); },
    close: () => { closed = true; clearTimeout(timer); },
    /** What's new, for the page. */
    view: () => only(async () => {
      await load();
      const config = await getConfig();
      const watching = !!config.inbox && config.watch;
      return { watching, problem: watching ? problem : "", files: watching ? [...state.fresh] : [] };
    }),
    /** A file DAJ just saved here itself, so there's no need to wait for the next check. */
    arrived: (rel) => only(async () => {
      await load();
      if (!state.inbox) return;
      state.known.add(rel);
      state.fresh.add(rel);
      await store();
    }),
    /** These files were copied or dismissed, so stop calling them new. */
    seen: (paths) => only(async () => {
      await load();
      let changed = false;
      for (const p of Array.isArray(paths) ? paths : []) changed = state.fresh.delete(p) || changed;
      if (changed) await store();
    }),
  };
}

module.exports = { createInbox };
