// Class links: share a class's real files with one link, like a NotebookLM notebook. The files go into one locked file
// (.dajclass) that you keep in Google Drive or Dropbox. The link holds where that file is and the key that unlocks it. The
// part of a link after # never reaches the web page's server, and Google only stores the locked file. Whoever has the link can
// open it in the DAJ app, read the files there and ask about them. DAJ gives them no button to save, print or copy a file.
"use strict";
const crypto = require("crypto");
const fsp = require("fs/promises");
const path = require("path");
const zlib = require("zlib");
const { withoutNames } = require("./shared");

const MAGIC = Buffer.from("DAJCLASS1\n");
const MAX_FILES = 600;
const MAX_BYTES = 400 * 1024 * 1024; // the locked file, and everything in it once opened
const KINDS = new Set([".pdf", ".docx", ".pptx", ".xlsx", ".txt", ".md", ".csv", ".m", ".c", ".h", ".asm", ".ino", ".v", ".py", ".png", ".jpg", ".jpeg", ".webp"]);
const PLAIN = new Set([".txt", ".md", ".csv", ".m", ".c", ".h", ".asm", ".ino", ".v", ".py"]);
const PAGE = "https://danieltakesgoodcare-ops.github.io/daj/class.html";
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

/** A safe path inside the class, "Homework/HW 1.pdf", or "" for one DAJ won't keep. */
function safePath(p) {
  const parts = String(p || "").split(/[\\/]+/).map((x) => clean(x, 90).replace(/[<>:"|?*]+/g, " ").replace(/^[. ]+|[. ]+$/g, "")).filter(Boolean).slice(-5);
  if (!parts.length || parts.some((x) => /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(x))) return "";
  return KINDS.has(path.extname(parts.at(-1)).toLowerCase()) ? parts.join("/") : "";
}

/** files: [{ path, bytes }]. Returns the locked file and its key. oldKey: the class's key from last time, so its link stays good. */
function lock({ title, code, name, note, made, oldKey }, files) {
  const list = [], blobs = [], used = new Set();
  let at = 0;
  for (const f of files.slice(0, MAX_FILES)) {
    const p = safePath(f.path);
    if (!p || used.has(p.toLowerCase())) continue;
    used.add(p.toLowerCase());
    list.push({ path: p, at, size: f.bytes.length });
    blobs.push(f.bytes);
    at += f.bytes.length;
  }
  if (!list.length) throw fail("Pick at least one file DAJ can share.");
  if (at > MAX_BYTES) throw fail("That's more than 400 MB. Share fewer files.");
  const head = Buffer.from(JSON.stringify({ title: clean(title, 120) || "Shared class", code: clean(code, 40), name: clean(name, 120), note: clean(note, 600), made: made || new Date().toLocaleDateString("en-CA"), files: list }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  const key = /^[\w-]{43}$/.test(oldKey || "") ? Buffer.from(oldKey, "base64url") : crypto.randomBytes(32), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(MAGIC);
  const body = [c.update(zlib.gzipSync(Buffer.concat([size, head, ...blobs]), { level: 5 })), c.final()];
  return { file: Buffer.concat([MAGIC, iv, c.getAuthTag(), ...body]), key: key.toString("base64url"), files: list.length };
}

function unlock(file, key) {
  const n = MAGIC.length;
  if (file.length < n + 28 || !file.subarray(0, n).equals(MAGIC)) throw fail("That file isn't a DAJ class. If it's in Google Drive, set it to \"Anyone with the link\" first.");
  let all;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", Buffer.from(String(key), "base64url"), file.subarray(n, n + 12), { authTagLength: 16 });
    d.setAAD(MAGIC);
    d.setAuthTag(file.subarray(n + 12, n + 28));
    all = zlib.gunzipSync(Buffer.concat([d.update(file.subarray(n + 28)), d.final()]), { maxOutputLength: MAX_BYTES + 1024 * 1024 });
  } catch { throw fail("This link doesn't open that class. Ask for a new link."); }
  const h = all.readUInt32LE(0), data = all.subarray(4 + h);
  const info = JSON.parse(all.subarray(4, 4 + h).toString("utf8"));
  const files = [];
  for (const f of (Array.isArray(info.files) ? info.files : []).slice(0, MAX_FILES)) {
    const p = safePath(f.path);
    if (p && Number.isInteger(f.at) && Number.isInteger(f.size) && f.at >= 0 && f.size >= 0 && f.at + f.size <= data.length) files.push({ path: p, bytes: data.subarray(f.at, f.at + f.size) });
  }
  if (!files.length) throw fail("This class is empty.");
  return { title: clean(info.title, 120), code: clean(info.code, 40), name: clean(info.name, 120), note: clean(info.note, 600), made: /^\d{4}-\d{2}-\d{2}$/.test(info.made) ? info.made : "", files };
}

/** Where the locked file is: a Google Drive or Dropbox share link. Nothing else is ever fetched. */
function place(link) {
  let u;
  try { u = new URL(String(link || "").trim()); } catch { return null; }
  if (u.protocol !== "https:") return null;
  if (/^(?:drive|docs)\.google\.com$|^drive\.usercontent\.google\.com$/.test(u.hostname)) {
    const id = /\/d\/([\w-]{20,80})/.exec(u.pathname)?.[1] || (/^[\w-]{20,80}$/.test(u.searchParams.get("id") || "") ? u.searchParams.get("id") : "");
    return id ? { g: id } : null;
  }
  if (/^(?:www\.)?dropbox\.com$/.test(u.hostname) && /^\/scl\/fi\/|^\/s\//.test(u.pathname)) return { d: u.pathname + (u.searchParams.get("rlkey") ? `?rlkey=${encodeURIComponent(u.searchParams.get("rlkey"))}` : "") };
  return null;
}
const addressOf = (p) => (p.g ? `https://drive.usercontent.google.com/download?id=${encodeURIComponent(p.g)}&export=download&confirm=t` : `https://www.dropbox.com${p.d}${p.d.includes("?") ? "&" : "?"}dl=1`);

function makeLink({ at, key, title }) {
  const p = place(at);
  if (!p) throw fail("Paste the share link of the file from Google Drive or Dropbox.");
  if (!/^[\w-]{43}$/.test(String(key))) throw fail("Make the class file first.");
  return `${PAGE}#${Buffer.from(JSON.stringify({ ...p, k: key, t: clean(title, 120) })).toString("base64url")}`;
}
function readLink(link) {
  const raw = String(link || "").trim().replace(/^daj:\/\/class\/?/i, "").split("#").pop().replace(/\/+$/, "");
  try {
    const v = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    const ok = /^[\w-]{43}$/.test(v.k) && (/^[\w-]{20,80}$/.test(v.g || "") || /^\/(?:scl\/fi|s)\/[\w./%-]+(?:\?rlkey=[\w%-]+)?$/.test(v.d || ""));
    if (ok) return { ...(v.g ? { g: v.g } : { d: v.d }), key: v.k, title: clean(v.t, 120) };
  } catch {}
  throw fail("That isn't a DAJ class link. Copy the whole link and try again.");
}

async function download(where, get) {
  const r = await get(addressOf(where), { redirect: "follow", signal: AbortSignal.timeout(600000) }).catch(() => { throw fail("DAJ couldn't reach the class. Check your internet.", 502); });
  if (!r.ok) throw fail(r.status === 404 || r.status === 403 ? "This class isn't shared any more." : `The download failed (${r.status}). Try again later.`, 502);
  if (Number(r.headers.get("content-length")) > MAX_BYTES) throw fail("That class is too big for DAJ.");
  const parts = [];
  let size = 0;
  for await (const b of r.body) { size += b.length; if (size > MAX_BYTES) throw fail("That class is too big for DAJ."); parts.push(Buffer.from(b)); }
  return Buffer.concat(parts);
}

/** shared: from shared.js. read(file): the text in a file (reader.js). get: fetch, replaced in tests. inApp: the DAJ app, not a browser. */
function createClassLinks({ shared, read, file = "", get = fetch, inApp = !!process.versions.electron }) {
  // The key and link of every class you shared, by class code, so a newer file opens with the link you already sent.
  const saved = () => (file ? fsp.readFile(file, "utf8").then(JSON.parse, () => ({})) : {});
  const remember = async (code, v) => { const all = await saved(); all[clean(code, 40)] = { ...all[clean(code, 40)], ...v }; if (file) await fsp.writeFile(file, JSON.stringify(all, null, 2)); };
  async function link({ at, key, title, code }) {
    const made = makeLink({ at, key, title });
    if (code) await remember(code, { key, link: made });
    return made;
  }

  const idOf = (where) => crypto.createHash("sha1").update(`class|${where.g || where.d}`).digest("hex").slice(0, 12);

  /** Which files may leave this computer, and with which bytes. With hideNames, plain text files get their names taken out; any other file with a name in it is left out and
   *  listed, because DAJ doesn't change your documents. files: [{ full, path }]. */
  async function screen({ files, names = [], hideNames = true }) {
    const keep = [], left = [];
    for (const f of files) {
      const ext = path.extname(f.full).toLowerCase();
      if (!KINDS.has(ext)) { left.push({ path: f.path, why: "DAJ can't share this kind of file" }); continue; }
      let bytes = await fsp.readFile(f.full);
      if (hideNames) {
        if (PLAIN.has(ext)) bytes = Buffer.from(withoutNames([bytes.toString("utf8")], names)[0]);
        else {
          const text = await read(f.full).catch(() => "");
          if (!text.trim()) { left.push({ path: f.path, why: "DAJ can't read it, so it can't check for names" }); continue; }
          if (withoutNames([text], names)[0] !== text) { left.push({ path: f.path, why: "it has a name, email or phone number in it" }); continue; }
        }
        if (withoutNames([f.path], names)[0] !== f.path) { left.push({ path: f.path, why: "its file name has a name in it" }); continue; }
      }
      keep.push({ path: f.path, bytes });
    }
    return { keep, left };
  }

  /** Lock real files into one class file. */
  async function make({ files, names, hideNames, ...info }) {
    const { keep, left } = await screen({ files, names, hideNames });
    if (!keep.length) throw fail(`No file is left to share. ${left.length ? `The first one: ${left[0].path}: ${left[0].why}.` : ""}`);
    const old = (await saved())[clean(info.code, 40)] || {}, m = lock({ ...info, oldKey: old.key }, keep);
    if (info.code) await remember(info.code, { key: m.key });
    return { ...m, left, link: old.key === m.key ? old.link || "" : "" };
  }

  async function open(link, code) {
    if (!inApp) throw fail("Class links open in the DAJ app on a computer, not in the browser.");
    const where = readLink(link);
    const got = unlock(await download(where, get), where.key);
    const id = idOf(where), dir = path.join(shared.dir, id), tmp = `${dir}.new`;
    await fsp.rm(tmp, { recursive: true, force: true });
    const files = [];
    for (const f of got.files) {
      const full = path.join(tmp, "files", ...f.path.split("/"));
      await fsp.mkdir(path.dirname(full), { recursive: true });
      await fsp.writeFile(full, f.bytes, { flag: "wx" });
      files.push(`files/${f.path}`);
    }
    const keep = clean(code, 40) || got.code;
    await fsp.writeFile(path.join(tmp, "pack.json"), JSON.stringify({ title: got.title, from: "a class link", course: { code: got.code, name: got.name }, made: got.made, note: got.note, code: keep, files, viewOnly: true, link: { ...where } }, null, 2));
    await fsp.rm(dir, { recursive: true, force: true });
    await fsp.rename(tmp, dir);
    return { id, title: got.title, code: keep, files: files.length };
  }

  /** Get the newest files of a class opened by link. */
  async function update(id) {
    const p = (await shared.list()).find((x) => x.id === id && x.viewOnly);
    if (!p) throw fail("That class isn't on this computer.", 404);
    const l = p.link;
    return open(Buffer.from(JSON.stringify({ ...(l.g ? { g: l.g } : { d: l.d }), k: l.key, t: l.title })).toString("base64url"), p.code);
  }
  return { screen, make, link, open, update };
}

module.exports = { createClassLinks, lock, unlock, makeLink, readLink, safePath, PAGE };
