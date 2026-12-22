// A copy of your organized class folders in Google Drive, made by DAJ itself (no Drive app needed on this computer).
// Each file is uploaded once into a "DAJ School Folders" folder, keeping the same semester and class folders. DAJ never
// deletes or changes anything in Drive, and with the drive.file permission it can't see any other file there.
"use strict";
const fsp = require("fs/promises");
const path = require("path");
const { saveJson } = require("./save");

const ROOT_NAME = "DAJ School Folders";
const FOLDER = "application/vnd.google-apps.folder";

/** google: from google.js. file: where DAJ remembers what it uploaded. urls: only for tests. */
function createDrive({ google, file, urls = {} }) {
  const API = urls.api || "https://www.googleapis.com/drive/v3";
  const UPLOAD = urls.upload || "https://www.googleapis.com/upload/drive/v3";
  let saved = null;
  const load = async () => (saved ||= await fsp.readFile(file, "utf8").then(JSON.parse).catch(() => ({ folders: {}, files: {} })));
  const save = () => saveJson(file, () => saved, 0);

  /** The Drive folder for a folder path such as "Spring Semester - 2027/STG-242/Notes" ("" is DAJ School Folders itself). */
  async function folder(rel) {
    const s = await load();
    if (s.folders[rel]) return s.folders[rel];
    const parent = rel ? await folder(rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "") : null;
    const made = await google.json(`${API}/files?fields=id`, { method: "POST", body: JSON.stringify({ name: rel ? rel.split("/").pop() : ROOT_NAME, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) }) });
    s.folders[rel] = made.id;
    await save();
    return made.id;
  }

  async function upload(full, rel, size) {
    const dir = rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "";
    const parent = await folder(dir);
    const start = await google.api(`${UPLOAD}/files?uploadType=resumable&fields=id`, { method: "POST", headers: { "Content-Type": "application/json", "X-Upload-Content-Length": String(size) }, body: JSON.stringify({ name: path.basename(full), parents: [parent] }) });
    const where = start.headers.get("location");
    if (!start.ok || !where) throw new Error(`Google Drive said ${start.status}.`);
    const r = await google.api(where, { method: "PUT", body: await fsp.readFile(full) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || !body.id) throw new Error(`Google Drive said ${r.status}.`);
    return body.id;
  }

  /**
   * Upload every file that isn't in Drive yet. files: [{ full, rel, size, mtimeMs }] with rel using "/".
   * Returns { copied, already, failed: [{ path, error }] }.
   */
  async function sync(files, { shouldStop = () => false, onProgress = () => {} } = {}) {
    const s = await load();
    const result = { copied: 0, already: 0, failed: [] };
    for (const [i, f] of files.entries()) {
      if (shouldStop()) break;
      const known = s.files[f.rel];
      if (f.size > 200 * 1024 * 1024) { result.failed.push({ path: f.rel, error: "It's bigger than 200 MB, so DAJ leaves it on this computer." }); continue; }
      if (known && known.size === f.size) { result.already++; continue; }
      try {
        const id = await upload(f.full, f.rel, f.size);
        s.files[f.rel] = { id, size: f.size };
        await save();
        result.copied++;
      } catch (err) {
        if (err.status === 401) throw err; // signed out: stop and say so
        result.failed.push({ path: f.rel, error: err.message });
      }
      onProgress({ done: i + 1, total: files.length });
    }
    return result;
  }

  /** Forget what was uploaded (after disconnecting), so a new connection starts fresh. */
  async function forget() { saved = { folders: {}, files: {} }; await save(); }

  return { sync, forget, ROOT_NAME };
}

module.exports = { createDrive };
