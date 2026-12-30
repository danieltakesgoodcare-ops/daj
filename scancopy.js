// A scan from the phone, finished like other scanner apps do it: text inside the PDF that any program can search, and a copy in Downloads
// called "DAJ Scan Dec 29, 2026.pdf". A file you changed yourself in the meantime is never touched.
"use strict";
const fs = require("fs"), fsp = require("fs/promises"), path = require("path"), crypto = require("crypto");
const { addText } = require("./searchable"), { scanName } = require("./phone/public/scan.js");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

/** folder() -> where copies go, "" for none. fileOf(filedAs) -> the filed scan. scans() -> what DAJ read. */
function createScanCopies({ folder, fileOf, scans }) {
  /** Right after a scan is filed. Returns { copy } with its place. */
  async function add({ filedAs, takenAt }) {
    const dir = await folder(), from = await fileOf(filedAs);
    if (!dir || !from || !fs.existsSync(dir)) return {};
    const ext = ".pdf", stem = scanName(takenAt).slice(0, -ext.length);
    for (let n = 0; n < 500; n++) {
      const copy = path.join(dir, `${stem}${n ? ` (${n})` : ""}${ext}`);
      try { await fsp.copyFile(from, copy, fs.constants.COPYFILE_EXCL); return { copy }; } catch (e) { if (e.code !== "EEXIST") return {}; }
    }
    return {};
  }
  /** When the AI has read it: the text goes into the filed scan and its copy. */
  async function finish({ filedAs, copy, sha256 }) {
    const full = await fileOf(filedAs), read = await scans().pagesOf(sha256);
    if (!full || !read) return {};
    const old = await fsp.readFile(full), better = sha(old) === sha256 ? addText(old, read.pages) : null;
    if (!better) return {};
    await scans().same(sha256, sha(better)); // DAJ knows the new file's text too, so it isn't read a second time
    for (const f of [full, copy].filter(Boolean)) {
      const now = await fsp.readFile(f).catch(() => null);
      if (!now || sha(now) !== sha256) continue;
      const tmp = `${f}.${process.pid}.tmp`;
      try { await fsp.writeFile(tmp, better); await fsp.rename(tmp, f); } catch { await fsp.rm(tmp, { force: true }); } // open in another program: it stays as it is
    }
    return { searchable: true };
  }
  return { add, finish };
}
module.exports = { createScanCopies };
