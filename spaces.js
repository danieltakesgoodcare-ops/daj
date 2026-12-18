// Shared spaces: a class space you and classmates share, like a shared NotebookLM notebook, with no server and no account.
// Everyone picks the same folder, one you share in Google Drive, OneDrive or Dropbox (synced to each computer). Each person's
// DAJ keeps ONE file there, "<your name>.dajpack": the text of your chats and Studio items for that class. It reads everyone
// else's file and shows it under "Shared with you", read-only, with their name, and the class's chats read it too.
// DAJ writes only your own file (and space.json the first time). It never puts class files in the folder, and never changes
// anyone else's file: in DAJ, other people's chats and notes can be read, not edited.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const { tidy, FORMAT, fileName } = require("./shared");

const SPACE = "daj-space";
const MAX_FILE = 8 * 1024 * 1024; // bytes in one person's file
const MAX_MEMBERS = 60;
const MAX_ITEMS = 60; // as in a pack
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const short = (s) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 12);

/**
 * file: data/spaces.json. shared: from shared.js. chats(code): your chats in a class, [{ title, messages }].
 * studio(code): your Studio items in a class as [{ title, markdown }]. className(code): its name.
 */
function createSpaces({ file, shared, chats, studio = async () => [], className = async () => "" }) {
  let saved = null;
  const load = async () => (saved ||= await fsp.readFile(file, "utf8").then(JSON.parse).then((v) => ({ spaces: Array.isArray(v.spaces) ? v.spaces : [] })).catch(() => ({ spaces: [] })));
  const save = async () => { const tmp = `${file}.${process.pid}.tmp`; await fsp.writeFile(tmp, JSON.stringify(saved, null, 2)); await fsp.rename(tmp, file); };
  const mineName = (s) => `${fileName(s.me)}.dajpack`;
  let syncing = null;

  /** The spaces for a class (or all of them), with who's in each. */
  async function list(code = null) {
    const { spaces } = await load();
    const packs = await shared.list();
    return spaces.filter((s) => !code || s.code === code).map((s) => ({
      id: s.id, code: s.code, folder: s.folder, me: s.me, sharing: s.sharing !== false, last: s.last || "", problem: s.problem || "",
      members: packs.filter((p) => p.space?.id === s.id).map((p) => ({ name: p.from, items: (p.files || []).length, made: p.made })),
    }));
  }

  /** Join the space in a folder, or start one there if it's empty of DAJ spaces. You promise it's your own work, as with a pack. */
  async function join({ code, folder, me, promise }) {
    code = clean(code, 40); me = clean(me, 60); folder = String(folder || "").trim();
    if (!code) throw fail("Open a class first.");
    if (!me) throw fail("Type your name. Classmates see it next to your chats.");
    if (!promise) throw fail("Tick the box to say what you share is your own work or made by DAJ for you.");
    if (!folder || !path.isAbsolute(folder)) throw fail("Choose the folder you share with your classmates.");
    const st = await fsp.stat(folder).catch(() => null);
    if (!st?.isDirectory()) throw fail("DAJ can't find that folder. Check it's synced to this computer.");
    const info = path.join(folder, "space.json");
    const there = await fsp.readFile(info, "utf8").then(JSON.parse).catch((e) => (e.code === "ENOENT" ? null : { broken: true }));
    if (there && there.format !== SPACE) throw fail("That folder has a space.json that isn't DAJ's. Choose an empty folder or one a classmate made with DAJ.");
    if (there?.course?.code && there.course.code.toUpperCase() !== code.toUpperCase()) throw fail(`That folder is the shared space for ${clean(there.course.code, 40)}. Open that class, or choose another folder.`);
    if (!there) await fsp.writeFile(info, JSON.stringify({ format: SPACE, version: 1, course: { code, name: clean(await className(code), 120) }, made: new Date().toLocaleDateString("en-CA"), note: "A DAJ shared space. Each person's DAJ keeps only their own .dajpack file here. Don't put class files here." }, null, 2), { flag: "wx" }).catch((e) => { if (e.code !== "EEXIST") throw e; });
    const data = await load();
    const key = path.resolve(folder).toLowerCase();
    if (data.spaces.some((s) => path.resolve(s.folder).toLowerCase() === key)) throw fail("You're already in the space in that folder.");
    const others = (await fsp.readdir(folder)).filter((n) => n.toLowerCase().endsWith(".dajpack"));
    if (others.some((n) => n.toLowerCase() === `${fileName(me)}.dajpack`.toLowerCase())) throw fail(`Someone in this space already uses the name ${me}. Add your last initial.`);
    const space = { id: short(`${key}|${Date.now()}`), code, folder: path.resolve(folder), me, sharing: true, joined: new Date().toISOString() };
    data.spaces.push(space);
    await save();
    await sync(space.id);
    return list(code);
  }

  /** Turn sharing your own chats on or off. Off takes your file out of the space; you still see everyone else's. */
  async function setSharing(id, on) {
    const data = await load();
    const s = data.spaces.find((x) => x.id === id);
    if (!s) throw fail("That shared space isn't on this computer.", 404);
    s.sharing = !!on;
    await save();
    await sync(id);
    return list(s.code);
  }

  /** Leave: your own file comes out of the folder and the others' chats leave DAJ. Nothing else in the folder is touched. */
  async function leave(id) {
    const data = await load();
    const s = data.spaces.find((x) => x.id === id);
    if (!s) throw fail("That shared space isn't on this computer.", 404);
    await fsp.rm(path.join(s.folder, mineName(s)), { force: true }).catch(() => {});
    for (const p of await shared.list()) if (p.space?.id === id) await shared.remove(p.id);
    data.spaces = data.spaces.filter((x) => x !== s);
    await save();
    return list(s.code);
  }

  /** Your pack for a space: the text of your chats and Studio items in that class. No attached files, no class files. */
  async function myPack(s) {
    const answer = (m) => (m.answers || []).find((a) => a.state === "done" && a.content)?.content || m.content || "";
    const items = [];
    for (const c of (await chats(s.code)).slice(0, MAX_ITEMS)) {
      const text = (c.messages || []).map((m) => (m.role === "user" ? `**Question:** ${m.content || ""}` : answer(m))).filter(Boolean).join("\n\n");
      if (text.trim()) items.push({ kind: "chat", title: c.title || "Chat", text });
    }
    for (const i of await studio(s.code)) if (items.length < MAX_ITEMS && i.markdown) items.push({ kind: "guide", title: i.title, text: i.markdown });
    if (!items.length) return null;
    return tidy({ format: FORMAT, title: `${s.me}'s ${s.code} chats`, from: s.me, course: { code: s.code, name: await className(s.code) }, note: "From a DAJ shared space.", items });
  }

  /** Write your file (only if it changed) and read everyone else's. Runs for every space, or one. */
  async function sync(only = null) {
    if (syncing) await syncing.catch(() => {});
    syncing = (async () => {
      const data = await load();
      for (const s of data.spaces.filter((x) => !only || x.id === only)) {
        try {
          if (!fs.existsSync(s.folder)) throw fail("The shared folder isn't on this computer right now. Check Google Drive, OneDrive or Dropbox is running.");
          const mine = path.join(s.folder, mineName(s));
          if (s.sharing !== false) {
            const pack = await myPack(s);
            if (pack) {
              const text = JSON.stringify(pack, null, 1);
              const old = await fsp.readFile(mine, "utf8").catch(() => "");
              const same = (a, b) => { try { const x = JSON.parse(a), y = JSON.parse(b); delete x.made; delete y.made; return JSON.stringify(x) === JSON.stringify(y); } catch { return false; } };
              if (!same(old, text)) { const tmp = `${mine}.tmp`; await fsp.writeFile(tmp, text); await fsp.rename(tmp, mine); }
            }
          } else await fsp.rm(mine, { force: true });
          // Everyone else's, read-only in DAJ. A file someone broke or that isn't a pack is skipped, not fatal.
          const seen = new Set();
          const names = (await fsp.readdir(s.folder)).filter((n) => n.toLowerCase().endsWith(".dajpack") && n !== mineName(s)).slice(0, MAX_MEMBERS);
          for (const n of names) {
            const full = path.join(s.folder, n);
            const st = await fsp.stat(full).catch(() => null);
            if (!st?.isFile() || st.size > MAX_FILE) continue;
            let pack;
            try { pack = tidy(JSON.parse(await fsp.readFile(full, "utf8"))); } catch { continue; }
            const id = short(`${s.id}|${n.toLowerCase()}`);
            seen.add(id);
            const have = (await shared.list()).find((p) => p.id === id);
            if (have?.space?.mtime === st.mtimeMs) continue; // unchanged since last time
            await shared.put(id, pack, s.code, { id: s.id, mtime: st.mtimeMs });
          }
          for (const p of await shared.list()) if (p.space?.id === s.id && !seen.has(p.id)) await shared.remove(p.id); // they left
          s.last = new Date().toISOString();
          s.problem = "";
        } catch (e) { s.problem = String(e.message || e).slice(0, 200); }
      }
      await save();
    })();
    return syncing;
  }

  return { list, join, leave, setSharing, sync };
}

module.exports = { createSpaces, SPACE };
