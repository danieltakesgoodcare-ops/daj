// Save a JSON file without ever leaving a half-written one: written beside the old file, then swapped in. Saves of the same file wait their turn.
"use strict";
const fsp = require("fs/promises");

const waiting = new Map();

/** `value` can be a function, so a save that had to wait writes what's true by then. */
function saveJson(file, value, space = 2) {
  const job = (waiting.get(file) || Promise.resolve()).then(async () => {
    const tmp = `${file}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(typeof value === "function" ? value() : value, null, space), "utf8");
    for (let tries = 0; ; tries++) {
      try { return await fsp.rename(tmp, file); } catch (err) { // Windows refuses while a virus scanner or a sync app has the file open
        if (tries >= 20 || !["EPERM", "EACCES", "EBUSY"].includes(err.code)) throw err;
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  });
  const settled = job.catch(() => {});
  waiting.set(file, settled);
  settled.then(() => { if (waiting.get(file) === settled) waiting.delete(file); });
  return job;
}

module.exports = { saveJson };
