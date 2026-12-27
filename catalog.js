// AI models to download into DAJ's models folder: DAJ's own one first, then more from other companies. All free to use and run on this computer.
// Each file comes from Ollama's public library and is checked against a fixed fingerprint before DAJ uses it.
"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { once } = require("events");

const FROM = "https://registry.ollama.ai/v2/library/";
const MODELS = [
  { id: "qwen3.5-4b", own: true, name: "Qwen 3.5 4B", maker: "Alibaba", license: "Apache 2.0", about: "DAJ's own model. It answers from your files and can read photos and scans.", repo: "qwen3.5", size: 3324162336, files: [
    { name: "mmproj.gguf", size: 675569120, hash: "e56a899b1540860385465756dd308c84417410b94dbc1c380adffd20a921ca60" }, // the part that sees pictures
    { name: "qwen3.5-4b.gguf", size: 2648593216, hash: "a9d0a3e1d8c91732a3812becd31f8d4a8ff57414903f226306069f0437e2ac50" }, // last, so the model only counts as installed when it's complete
  ] },
  { id: "deepseek-r1-8b", name: "DeepSeek R1 8B", maker: "DeepSeek", license: "MIT", about: "Thinks step by step before it answers. Good for math and engineering problems, but slower.", repo: "deepseek-r1", size: 5225373760, hash: "e6a7edc1a4d7d9b2de136a221a57336b76316cfe53a252aeba814496c5ae439d" },
  { id: "nemotron-3-nano-4b", name: "Nemotron 3 Nano 4B", maker: "NVIDIA", license: "NVIDIA Open Model License", about: "NVIDIA's small model. Quick, with a different style from Qwen and Gemma.", repo: "nemotron-3-nano", size: 2837586496, hash: "527db2cf6c705d8fabb95693d038d9c06b4a2b0b8b0a4bbdbd01212d37242970" },
  { id: "phi4-mini", name: "Phi-4 mini", maker: "Microsoft", license: "MIT", about: "Microsoft's small model. Good at reasoning for its size.", repo: "phi4-mini", size: 2491874624, hash: "3c168af1dea0a414299c7d9077e100ac763370e5a98b3c53801a958a47f0a5db" },
  { id: "mistral-7b", name: "Mistral 7B", maker: "Mistral AI", license: "Apache 2.0", about: "A well-known all-rounder from France.", repo: "mistral", size: 4372811712, hash: "f5074b1221da0f5a2910d33b642efa5b9eb58cfdddca1c79e16d7ad28aa2b31f" },
  { id: "llama3.2-3b", name: "Llama 3.2 3B", maker: "Meta", license: "Llama 3.2 Community License", about: "Meta's small model. The fastest here.", repo: "llama3.2", size: 2019377376, hash: "dde5aa3fc5ffc17176b5e8bdc82f587b24b2678c6c66101bf7da77af9f7ccdff" },
];
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

function createCatalog({ dir, onChange = () => {} }) {
  const jobs = new Map(); // id -> { done, error, abort }
  const fileOf = (m) => path.join(dir, m.id, `${m.id}.gguf`);

  function view() {
    return MODELS.map(({ repo, hash, files, ...m }) => {
      const job = jobs.get(m.id);
      const installed = fs.existsSync(fileOf(m));
      return { ...m, installed, downloading: !!job && !job.error && !installed, done: job?.done || 0, error: job?.error || "" };
    });
  }

  async function download(m, job) {
    let before = 0; // what the finished files weigh, so the bar shows the whole model
    for (const f of m.files || [{ name: `${m.id}.gguf`, size: m.size, hash: m.hash }]) {
      const file = path.join(dir, m.id, f.name);
      if (!fs.existsSync(file)) await downloadFile(m.repo, f, file, job, before);
      before += f.size;
    }
  }

  async function downloadFile(repo, f, file, job, before) {
    const part = `${file}.part`;
    await fsp.mkdir(path.dirname(file), { recursive: true });
    for (let attempt = 0; attempt < 5; attempt++) {
      const have = (await fsp.stat(part).catch(() => null))?.size || 0;
      job.done = before + have;
      if (have >= f.size) break;
      try {
        const r = await fetch(FROM + repo + "/blobs/sha256:" + f.hash, { headers: have ? { Range: `bytes=${have}-` } : {}, signal: job.abort.signal });
        if (!r.ok || !r.body) throw new Error(`The download server said ${r.status}.`);
        if (have && r.status !== 206) await fsp.rm(part, { force: true }); // it started over, so the old piece goes
        const out = fs.createWriteStream(part, { flags: have && r.status === 206 ? "a" : "w" });
        out.on("error", () => {}); // read from out.errored below; without a listener a full disk would close DAJ
        try {
          for await (const chunk of r.body) {
            if (out.errored) throw out.errored;
            if (!out.write(chunk)) await once(out, "drain");
            job.done += chunk.length;
          }
        } finally {
          await new Promise((ok) => out.end(ok));
        }
        if (out.errored) throw out.errored;
      } catch (err) {
        if (job.abort.signal.aborted) throw fail("Stopped. Press Download again to carry on.");
        if (err.code === "ENOSPC") throw fail("Your disk is full. Free up some space, then press Download again to carry on.");
        if (attempt === 4) throw fail("The download stopped. Check your internet connection, then press Download again to carry on.");
      }
    }
    const hash = crypto.createHash("sha256");
    for await (const chunk of fs.createReadStream(part)) hash.update(chunk);
    if (hash.digest("hex") !== f.hash) {
      await fsp.rm(part, { force: true });
      throw fail("The file didn't download correctly, so it was removed. Try again.");
    }
    await fsp.rename(part, file);
  }

  return {
    view,
    /** Start downloading one model. Runs in the background; view() shows how far it got. */
    get(id) {
      const m = MODELS.find((x) => x.id === id);
      if (!m) throw fail("That model isn't in DAJ's list.", 404);
      if (fs.existsSync(fileOf(m)) || (jobs.get(id) && !jobs.get(id).error)) return view();
      const job = { done: 0, error: "", abort: new AbortController() };
      jobs.set(id, job);
      download(m, job).then(() => { jobs.delete(id); onChange(); }, (err) => { job.error = err.message; });
      return view();
    },
    stop(id) {
      jobs.get(id)?.abort.abort();
      return view();
    },
    /** Delete a downloaded model's folder. Only models from this list, by their own folder name. */
    async remove(id) {
      const m = MODELS.find((x) => x.id === id);
      if (!m) throw fail("That model isn't in DAJ's list.", 404);
      jobs.get(id)?.abort.abort();
      jobs.delete(id);
      await fsp.rm(path.join(dir, m.id), { recursive: true, force: true });
      onChange();
      return view();
    },
    stopAll() { for (const job of jobs.values()) job.abort.abort(); },
  };
}

module.exports = { createCatalog, MODELS };
