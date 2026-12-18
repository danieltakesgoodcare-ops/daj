// Shared study packs: share what you made in DAJ (study guides, flashcards, quizzes, your chats, your own notes) with other
// DAJ users, instead of handing out your class files. A pack is one .dajpack file of plain text: no slides, PDFs or other
// people's files go in it. Someone who opens a pack sees it under "Shared with you" on a class page, read-only, with who
// made it, and that class's chats can read it.
"use strict";
const crypto = require("crypto");
const fsp = require("fs/promises");
const path = require("path");

const FORMAT = "daj-pack";
const MAX_ITEMS = 60;
const MAX_TEXT = 200000; // characters in one item
const MAX_PACK = 4 * 1024 * 1024; // characters in a whole pack
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const clean = (s, n) => String(s || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, n);
const fileName = (s) => clean(s, 80).replace(/[<>:"/\\|?*]+/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "") || "Item";

/** Check a pack (made here or opened from a file) and return a tidy copy. */
function tidy(pack) {
  if (!pack || pack.format !== FORMAT) throw fail("That isn't a DAJ shared pack.");
  const items = (Array.isArray(pack.items) ? pack.items : []).slice(0, MAX_ITEMS)
    .map((i) => ({ kind: ["chat", "note", "guide"].includes(i?.kind) ? i.kind : "note", title: clean(i?.title, 120) || "Untitled", text: clean(i?.text, MAX_TEXT) }))
    .filter((i) => i.text);
  if (!items.length) throw fail("This pack is empty.");
  const out = {
    format: FORMAT, version: 1,
    title: clean(pack.title, 120) || "Shared pack",
    from: clean(pack.from, 60),
    course: { code: clean(pack.course?.code, 20), name: clean(pack.course?.name, 120) },
    made: /^\d{4}-\d{2}-\d{2}/.test(pack.made || "") ? String(pack.made).slice(0, 10) : new Date().toLocaleDateString("en-CA"),
    note: clean(pack.note, 600),
    items,
  };
  if (JSON.stringify(out).length > MAX_PACK) throw fail("That pack is too big. Share fewer chats or notes.");
  return out;
}

/** dir: DAJ's data/shared folder. Each opened pack is a folder with pack.json and one .md file per item, so search can read them. */
function createShared({ dir }) {
  async function list() {
    const names = await fsp.readdir(dir).catch(() => []);
    const packs = [];
    for (const id of names) {
      const info = await fsp.readFile(path.join(dir, id, "pack.json"), "utf8").then(JSON.parse).catch(() => null);
      if (info) packs.push({ id, title: info.title, from: info.from, course: info.course, made: info.made, note: info.note, code: info.code, files: info.files, space: info.space || null });
    }
    return packs.sort((a, b) => a.title.localeCompare(b.title));
  }

  /** Make a pack to save as a .dajpack file. */
  const make = (pack) => tidy({ ...pack, format: FORMAT });

  /** Open a pack from a file and keep it with a class (code). Opening the same pack again replaces it. */
  async function open(raw, code) {
    let pack;
    try { pack = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { throw fail("That file isn't a DAJ shared pack."); }
    pack = tidy(pack);
    return put(crypto.createHash("sha1").update(JSON.stringify(pack)).digest("hex").slice(0, 12), pack, code);
  }

  /** Keep a tidy pack under a 12-letter id, replacing what was there. `space` marks one read from a shared space (spaces.js). */
  async function put(id, pack, code, space = null) {
    const at = path.join(dir, id);
    await fsp.rm(at, { recursive: true, force: true });
    await fsp.mkdir(at, { recursive: true });
    const files = [];
    for (const [n, item] of pack.items.entries()) {
      const name = `${String(n + 1).padStart(2, "0")} ${fileName(item.title)}.md`;
      await fsp.writeFile(path.join(at, name), `# ${item.title}\n\n_Shared by ${pack.from || "a DAJ user"}, in "${pack.title}"._\n\n${item.text}\n`, { flag: "wx" });
      files.push(name);
    }
    await fsp.writeFile(path.join(at, "pack.json"), JSON.stringify({ ...pack, items: undefined, code: clean(code, 40) || pack.course.code, files, ...(space ? { space } : {}) }, null, 2));
    return list();
  }

  async function remove(id) {
    if (!/^[0-9a-f]{12}$/.test(String(id))) throw fail("Unknown pack.");
    await fsp.rm(path.join(dir, id), { recursive: true, force: true });
    return list();
  }

  /** The files of the packs kept with these class codes (all of them when codes is null), for search and the class page. */
  async function filesFor(codes) {
    const out = [];
    for (const p of await list()) {
      if (codes && !codes.includes(p.code)) continue;
      for (const f of p.files || []) {
        const full = path.join(dir, p.id, f);
        const st = await fsp.stat(full).catch(() => null);
        if (st) out.push({ full, path: `${p.id}/${f}`, size: st.size, mtime: st.mtime, pack: p });
      }
    }
    return out;
  }

  return { list, make, open, put, remove, filesFor, dir };
}

module.exports = { createShared, tidy, FORMAT, fileName };
