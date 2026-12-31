// Talk to DAJ: turns a spoken question into text, and an answer into speech. Both engines run on this computer.
// The sound files are deleted as soon as they've been used.
"use strict";
const fs = require("fs");
const fsp = require("fs/promises");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { wavHeader, BYTES_PER_SECOND } = require("./lectures");
const { speakable, split, createPronouncer } = require("./speakable");

const MAX_TALK = 125 * BYTES_PER_SECOND; // the page stops at two minutes
const SPEAKER = "26"; // Kokoro's "George", the voice in the tour video
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

/** `speech` is the lecture speech engine, `folder` holds the voice. Either can be missing. */
function createVoice({ dir, speech, folder }) {
  const running = new Set();
  const file = (name) => path.join(folder || "", name);
  const exe = file(process.platform === "win32" ? "sherpa-onnx-offline-tts.exe" : "sherpa-onnx-offline-tts");
  const canListen = () => !!speech && [speech.exe, speech.model, speech.vad].every((f) => fs.existsSync(f));
  const canSpeak = () => !!folder && [exe, ...["model.onnx", "voices.bin", "tokens.txt", "lexicon-gb-en.txt"].map(file)].every((f) => fs.existsSync(f));

  /** Run one engine in its own small folder, then remove that folder. Stops early if `signal` fires. */
  async function inFolder(work) {
    const cwd = path.join(dir, crypto.randomUUID());
    await fsp.mkdir(cwd, { recursive: true });
    try {
      return await work(cwd);
    } finally {
      for (const name of await fsp.readdir(cwd).catch(() => [])) await fsp.rm(path.join(cwd, name), { force: true }).catch(() => {});
      await fsp.rmdir(cwd).catch(() => {});
    }
  }
  function run(program, args, cwd, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(fail("Stopped.", 499));
      const proc = spawn(program, args, { cwd, windowsHide: true, stdio: "ignore" });
      const stop = () => proc.kill();
      running.add(proc);
      signal?.addEventListener("abort", stop, { once: true });
      const end = () => { running.delete(proc); signal?.removeEventListener("abort", stop); };
      proc.once("error", () => { end(); reject(fail("DAJ's voice engine couldn't start.", 500)); });
      proc.once("close", (code) => { end(); code === 0 ? resolve() : reject(signal?.aborted ? fail("Stopped.", 499) : fail("DAJ's voice engine stopped early.", 500)); });
    });
  }
  const threads = String(Math.max(2, Math.min(8, Math.floor(os.cpus().length / 2))));

  /** 16-bit, 16 kHz microphone sound in, text out. */
  async function listen(sound, signal) {
    if (!canListen()) throw fail("DAJ's speech engine is missing from its folder.");
    if (!sound.length || sound.length % 2) throw fail("Nothing was recorded.");
    if (sound.length > MAX_TALK) throw fail("Questions can be up to two minutes long.", 413);
    return inFolder(async (cwd) => {
      const rel = (f) => path.relative(cwd, f); // relative paths also work when the user's name has accents
      await fsp.writeFile(path.join(cwd, "talk.wav"), Buffer.concat([wavHeader(sound.length), sound]));
      await run(speech.exe, ["-m", rel(speech.model), "-f", "talk.wav", "-t", threads, "--vad", "-vm", rel(speech.vad), "-sns", "-oj", "-of", "talk", "-np"], cwd, signal);
      const { transcription } = JSON.parse(await fsp.readFile(path.join(cwd, "talk.json"), "utf8"));
      return transcription.map((t) => t.text).join(" ").replace(/\[[^\]]*\]|\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    });
  }

  let words = null;
  /** A word's sounds from the voice's own list. It's one long text because that takes far less memory than a table. */
  function lookup(word) {
    words ||= `\n${fs.readFileSync(file("lexicon-gb-en.txt"), "utf8").replace(/\r/g, "")}\n`;
    const at = words.indexOf(`\n${word} `);
    return at < 0 ? "" : words.slice(at + word.length + 2, words.indexOf("\n", at + 1)).replace(/ /g, "");
  }
  const pronounce = createPronouncer(lookup);

  /** An answer as short pieces, ready for say(). */
  function read(text) {
    if (!canSpeak()) throw fail("DAJ's voice is missing from its folder.");
    return split(speakable(text, (w) => !!lookup(w)));
  }

  /** One piece from read() in, WAV sound out. */
  async function say(text, signal) {
    if (!canSpeak()) throw fail("DAJ's voice is missing from its folder.");
    if (typeof text !== "string" || text.length > 1200 || !/^[A-Za-z][A-Za-z' .,;:?!]*$/.test(text)) throw fail("DAJ can't read that aloud.");
    // The engine skips words it doesn't know, so it gets a word list made for exactly this text.
    const list = [...new Set(text.toLowerCase().match(/[a-z][a-z']*/g))].map((w) => [w, pronounce(w)]).filter(([, sounds]) => sounds);
    return inFolder(async (cwd) => {
      const rel = (name) => path.relative(cwd, file(name));
      await fsp.writeFile(path.join(cwd, "words.txt"), list.map(([w, sounds]) => `${w} ${[...sounds].join(" ")}\n`).join(""), "utf8");
      await run(exe, [`--kokoro-model=${rel("model.onnx")}`, `--kokoro-voices=${rel("voices.bin")}`, `--kokoro-tokens=${rel("tokens.txt")}`, "--kokoro-lexicon=words.txt",
        `--num-threads=${threads}`, `--sid=${SPEAKER}`, "--tts-silence-scale=0.6", "--output-filename=say.wav", text], cwd, signal);
      return fsp.readFile(path.join(cwd, "say.wav"));
    });
  }

  return { canListen, canSpeak, listen, read, say, close: () => { for (const p of running) p.kill(); } };
}

module.exports = { createVoice };
