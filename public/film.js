// Turns a drawing and some sounds into a video file. The quick way hands every picture straight to the computer's video encoder, so a two-minute
// video is done in seconds, even while the window is hidden. Where a browser can't do that, it records in real time instead.
(function (root) {
  "use strict";

  // ---------- the MP4 file ----------
  /** Numbers (as bytes), words and byte arrays in one byte array. */
  function join(list) {
    const parts = list.map((p) => (typeof p === "string" ? Uint8Array.from(p, (c) => c.charCodeAt(0)) : p instanceof Uint8Array ? p : Uint8Array.from(p)));
    const out = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  const u16 = (v) => [(v >> 8) & 255, v & 255];
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const box = (type, ...content) => { const body = join(content); return join([u32(body.length + 8), type, body]); };
  const NONE = [0, 0, 0, 0];
  const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);
  /** The same value many times in a row is written once, with how often it comes. */
  const runs = (list) => { const out = []; for (const v of list) if (out.at(-1)?.v === v) out.at(-1).n++; else out.push({ v, n: 1 }); return out; };

  /**
   * An MP4 file from encoded pictures and sound, as a list of byte arrays. The table of contents comes first, so a phone can start playing right away.
   * Each track: { scale, samples: [{ data, length, key }], setup } with lengths in 1/scale of a second. `setup` is what the decoder needs to know.
   */
  function mp4({ video, audio }) {
    const tracks = [{ ...video, kind: "vide" }, ...(audio ? [{ ...audio, kind: "soun" }] : [])];
    // Pictures and sound take turns, one second each.
    const chunks = [];
    for (const t of tracks) {
      t.total = t.samples.reduce((sum, x) => sum + x.length, 0);
      t.chunks = [];
      let at = 0;
      for (const x of t.samples) {
        const second = Math.floor(at / t.scale);
        if (t.chunks.at(-1)?.second !== second) { t.chunks.push({ second, samples: [], t }); chunks.push(t.chunks.at(-1)); }
        t.chunks.at(-1).samples.push(x);
        at += x.length;
      }
    }
    chunks.sort((a, b) => a.second - b.second || tracks.indexOf(a.t) - tracks.indexOf(b.t));
    const seconds = Math.max(...tracks.map((t) => t.total / t.scale));
    const ms = Math.round(seconds * 1000);
    const ftyp = box("ftyp", "isom", u32(512), "isomiso2avc1mp41");

    const entry = (t) => {
      if (t.kind === "vide") {
        const color = t.color ? box("colr", "nclx", ...t.color.slice(0, 3).map(u16), [t.color[3] ? 128 : 0]) : [];
        return box("avc1", [0, 0, 0, 0, 0, 0], u16(1), Array(16).fill(0), u16(t.width), u16(t.height), u32(0x480000), u32(0x480000), NONE, u16(1), Array(32).fill(0), u16(24), u16(0xffff), box("avcC", t.setup), color);
      }
      const head = [[0, 0, 0, 0, 0, 0], u16(1), Array(8).fill(0), u16(t.channels), u16(16), NONE, u16(t.scale), u16(0)];
      if (t.codec === "opus") { // the browser's description is an "OpusHead", with its numbers the other way round
        const d = t.setup;
        const skip = d?.length > 18 ? d[10] | (d[11] << 8) : 312;
        return box("Opus", ...head, box("dOps", [0, t.channels], u16(skip), u32(t.scale), u16(0), [0]));
      }
      const part = (tag, ...content) => { const body = join(content); return join([[tag, body.length], body]); };
      return box("mp4a", ...head, box("esds", NONE, part(3, u16(0), [0], part(4, [0x40, 0x15, 0, 0, 0], u32(t.bitrate), u32(t.bitrate), part(5, t.setup)), part(6, [2]))));
    };
    const track = (t, n) => {
      const picture = t.kind === "vide";
      const keys = t.samples.flatMap((x, i) => (x.key ? [i + 1] : []));
      const lengths = runs(t.samples.map((x) => x.length));
      const sizes = [];
      t.chunks.forEach((c, i) => { if (sizes.at(-1)?.n !== c.samples.length) sizes.push({ first: i + 1, n: c.samples.length }); });
      const table = box("stbl",
        box("stsd", NONE, u32(1), entry(t)),
        box("stts", NONE, u32(lengths.length), lengths.flatMap((r) => [...u32(r.n), ...u32(r.v)])),
        picture ? box("stss", NONE, u32(keys.length), keys.flatMap(u32)) : [],
        box("stsc", NONE, u32(sizes.length), sizes.flatMap((s) => [...u32(s.first), ...u32(s.n), ...u32(1)])),
        box("stsz", NONE, NONE, u32(t.samples.length), t.samples.flatMap((x) => u32(x.data.length))),
        box("stco", NONE, u32(t.chunks.length), t.chunks.flatMap((c) => u32(c.at || 0))));
      return box("trak",
        box("tkhd", [0, 0, 0, 7], NONE, NONE, u32(n + 1), NONE, u32(Math.round((t.total / t.scale) * 1000)), Array(8).fill(0), u16(0), u16(picture ? 0 : 1), u16(picture ? 0 : 0x100), u16(0), MATRIX, u32((t.width || 0) * 65536), u32((t.height || 0) * 65536)),
        box("mdia",
          box("mdhd", NONE, NONE, NONE, u32(t.scale), u32(t.total), u16(0x55c4), u16(0)),
          box("hdlr", NONE, NONE, t.kind, Array(12).fill(0), picture ? "Pictures\0" : "Sound\0"),
          box("minf", picture ? box("vmhd", [0, 0, 0, 1], Array(8).fill(0)) : box("smhd", NONE, NONE), box("dinf", box("dref", NONE, u32(1), box("url ", [0, 0, 0, 1]))), table)));
    };
    const contents = () => box("moov", box("mvhd", NONE, NONE, NONE, u32(1000), u32(ms), u32(0x10000), u16(0x100), Array(10).fill(0), MATRIX, Array(24).fill(0), u32(tracks.length + 1)), ...tracks.map(track));
    // Its size doesn't depend on the places, so once to measure and once for real.
    let at = ftyp.length + contents().length + 8;
    const data = [];
    for (const c of chunks) { c.at = at; for (const x of c.samples) { data.push(x.data); at += x.data.length; } }
    const moov = contents();
    return [ftyp, moov, join([u32(at - ftyp.length - moov.length), "mdat"]), ...data];
  }
  if (typeof module === "object") { module.exports = { mp4 }; return; } // the tests need only this

  // ---------- the quick way ----------
  const stop = () => new DOMException("Stopped", "AbortError");
  const COLORS = { bt709: 1, bt470bg: 5, smpte170m: 6, "iec61966-2-1": 13, rgb: 0 };
  /** Let the page breathe. Timers would sleep in a hidden window, this doesn't. */
  const breathe = () => new Promise((ok) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { port1.close(); ok(); }; port2.postMessage(0); });
  /** Wait until an encoder has caught up. */
  const room = (encoder) => new Promise((ok) => { if (!("ondequeue" in encoder)) return setTimeout(ok, 5); encoder.addEventListener("dequeue", ok, { once: true }); });
  const supported = async (Encoder, list) => { for (const c of list) { const r = await Encoder.isConfigSupported(c).catch(() => null); if (r?.supported) return c; } return null; };

  async function sound({ seconds, sounds }) {
    if (!sounds.length) return null;
    if (typeof AudioEncoder !== "function") throw new Error("no sound encoder");
    const rate = 48000;
    const bitrate = 96000;
    const config = await supported(AudioEncoder, [{ codec: "mp4a.40.2", sampleRate: rate, numberOfChannels: 1, bitrate }, { codec: "opus", sampleRate: rate, numberOfChannels: 1, bitrate: 64000 }]);
    if (!config) throw new Error("no sound encoder");
    const mix = new OfflineAudioContext(1, Math.ceil(seconds * rate), rate);
    for (const { buffer, at } of sounds) { const src = mix.createBufferSource(); src.buffer = buffer; src.connect(mix.destination); src.start(at); }
    const wave = (await mix.startRendering()).getChannelData(0);
    const samples = [];
    let setup = null;
    let failed = null;
    const encoder = new AudioEncoder({
      output: (chunk, meta) => { const d = meta?.decoderConfig?.description; if (d) setup ||= new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); samples.push({ data, length: Math.round(((chunk.duration || 0) * rate) / 1e6) || (config.codec === "opus" ? 960 : 1024), key: true }); },
      error: (e) => { failed = e; },
    });
    encoder.configure(config);
    for (let i = 0; i < wave.length && !failed; i += rate) {
      const data = wave.slice(i, i + rate);
      const a = new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: data.length, numberOfChannels: 1, timestamp: Math.round((i / rate) * 1e6), data });
      encoder.encode(a);
      a.close();
    }
    if (!failed) await encoder.flush();
    if (encoder.state !== "closed") encoder.close();
    if (failed) throw failed;
    if (config.codec !== "opus" && !setup) throw new Error("no sound setup");
    return { scale: rate, channels: 1, bitrate, codec: config.codec === "opus" ? "opus" : "aac", setup, samples };
  }

  async function quick(job, canvas) {
    if (typeof VideoEncoder !== "function" || typeof VideoFrame !== "function") return null;
    const { width, height, fps, seconds, draw, onProgress, stopped } = job;
    const bitrate = Math.round(width * height * fps * 0.05);
    const big = width * height > 1280 * 720;
    const config = await supported(VideoEncoder, (big ? ["avc1.640028", "avc1.4d0028", "avc1.42e028"] : ["avc1.64001f", "avc1.4d001f", "avc1.42e01f"]).map((codec) => ({ codec, width, height, bitrate, framerate: fps, avc: { format: "avc" } })));
    if (!config) return null;
    const audio = await sound(job);
    const samples = [];
    let setup = null;
    let color = null;
    let failed = null;
    let last = -1;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const d = meta?.decoderConfig?.description;
        if (d) setup ||= new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
        const c = meta?.decoderConfig?.colorSpace;
        if (c && !color && [c.primaries, c.transfer, c.matrix].every((x) => x in COLORS)) color = [COLORS[c.primaries], COLORS[c.transfer], COLORS[c.matrix], c.fullRange];
        if (chunk.timestamp <= last) failed ||= new Error("pictures out of order");
        last = chunk.timestamp;
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        samples.push({ data, length: 1000, key: chunk.type === "key" });
      },
      error: (e) => { failed = e; },
    });
    encoder.configure(config);
    const frames = Math.max(1, Math.round(seconds * fps));
    try {
      for (let f = 0; f < frames; f++) {
        if (stopped()) throw stop();
        if (failed) throw failed;
        draw(canvas, f / fps);
        const frame = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
        frame.close();
        while (encoder.encodeQueueSize > 12 && !failed) await room(encoder);
        if (f % 6 === 0) { onProgress(f / frames); await breathe(); }
      }
      await encoder.flush();
      if (failed) throw failed;
    } finally { if (encoder.state !== "closed") encoder.close(); }
    if (!setup || samples.length !== frames) throw new Error("the encoder left pictures out");
    return { blob: new Blob(mp4({ video: { scale: fps * 1000, width, height, setup, color, samples }, audio }), { type: "video/mp4" }), ext: ".mp4", seconds: 0 };
  }

  // ---------- in real time ----------
  const TYPES = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4;codecs=avc1,opus", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm"];
  async function slow({ width, height, fps, seconds, draw, sounds, onProgress, stopped }, canvas) {
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const ctx = new AudioContext();
    try {
      await ctx.resume();
      draw(canvas, 0);
      const stream = canvas.captureStream(fps);
      if (sounds.length) {
        const out = ctx.createMediaStreamDestination();
        stream.addTrack(out.stream.getAudioTracks()[0]);
        const still = ctx.createConstantSource(); // silence is sound too: without it the sound track ends with the last word
        still.offset.value = 0;
        still.connect(out);
        still.start();
        const zero = ctx.currentTime + 0.1;
        for (const { buffer, at } of sounds) { const src = ctx.createBufferSource(); src.buffer = buffer; src.connect(out); src.start(zero + at); }
      }
      const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Math.round(width * height * Math.max(fps, 24) * 0.06), audioBitsPerSecond: 96000 });
      const bits = [];
      rec.ondataavailable = (e) => e.data.size && bits.push(e.data);
      const ended = new Promise((ok) => { rec.onstop = ok; });
      rec.start(1000);
      const zero = ctx.currentTime + (sounds.length ? 0.1 : 0);
      await new Promise((ok) => {
        const timer = setInterval(() => {
          const now = Math.max(0, ctx.currentTime - zero);
          draw(canvas, Math.min(now, seconds - 0.001));
          onProgress(Math.min(1, now / seconds), true);
          if (now >= seconds || stopped()) { clearInterval(timer); ok(); }
        }, 1000 / fps);
      });
      rec.stop();
      await ended;
      if (stopped()) throw stop();
      return { blob: new Blob(bits, { type }), ext: type.startsWith("video/mp4") ? ".mp4" : ".webm", seconds };
    } finally { ctx.close().catch(() => {}); }
  }

  /**
   * Make the video. `draw(canvas, t)` paints the moment t, and `sounds` are [{ buffer, at }]. `onProgress(done, live)` gets 0 to 1, and live is true
   * while it records in real time. Returns { blob, ext, seconds }, where seconds is set only when the file doesn't know its own length yet.
   */
  async function make({ width, height, fps = 30, seconds, draw, sounds = [], onProgress = () => {}, stopped = () => false }) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const job = { width, height, fps, seconds, draw, sounds, onProgress, stopped };
    let done = null;
    try { done = await quick(job, canvas); } catch (e) { if (e.name === "AbortError") throw e; console.warn("Recording in real time instead:", e.message); }
    return done || slow(job, canvas);
  }
  root.dajFilm = { make, mp4 };
})(typeof self === "object" ? self : this);
