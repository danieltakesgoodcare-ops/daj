// Record: the phone's microphone, sent to the box a few seconds at a time, so a locked screen or a lost
// connection only loses the last seconds. The box turns it into a WAV that DAJ writes down like its own recordings.
// iPhones stop sound in web pages when the screen locks, so this asks to keep the screen on.
"use strict";
(function (root) {
  const RATE = 16000;

  async function openMic(onSamples) {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) throw new Error("The microphone only works when the box page opens over https. Use Send a recording for Voice Memos instead.");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    let context;
    try { context = new AudioContext({ sampleRate: RATE }); } catch { context = new AudioContext(); }
    try {
      await context.audioWorklet.addModule("/mic-worklet.js");
      const node = new AudioWorkletNode(context, "daj-phone-recorder", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      const mic = { stream, context, node, flushed: null };
      node.port.onmessage = ({ data }) => { if (data.flushed) mic.flushed?.(); else onSamples(data.samples, data.peak); };
      context.createMediaStreamSource(stream).connect(node);
      await context.resume();
      return mic;
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      context.close();
      throw e;
    }
  }
  async function closeMic(mic) {
    if (!mic) return;
    await new Promise((done) => { mic.flushed = done; mic.node.port.postMessage("flush"); setTimeout(done, 1000); });
    mic.stream.getTracks().forEach((t) => t.stop());
    await mic.context.close().catch(() => {});
  }

  /** Keep the screen on while recording. Returns a function that says whether it's held. */
  function keepAwake() {
    let lock = null, wanted = true;
    const take = async () => {
      if (!wanted || lock || document.visibilityState !== "visible" || !navigator.wakeLock) return;
      try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } catch { lock = null; }
    };
    const onVisible = () => take();
    document.addEventListener("visibilitychange", onVisible);
    take();
    return { held: () => !!lock, supported: !!navigator.wakeLock, release: () => { wanted = false; document.removeEventListener("visibilitychange", onVisible); lock?.release().catch(() => {}); lock = null; } };
  }

  /**
   * Start a recording. send(offset, bytes) delivers one piece to the box and resolves when it's there.
   * Pieces that fail are kept and sent again, in order, until they arrive.
   */
  async function record({ send, onTick = () => {}, onProblem = () => {}, every = 5 }) {
    const rec = { bytes: 0, sent: 0, waiting: [], peak: 0, sending: false, stopped: false, startedAt: Date.now() };
    const pump = async () => {
      if (rec.sending) return;
      rec.sending = true;
      try {
        while (rec.waiting.length) {
          const batch = rec.waiting.splice(0, rec.waiting.length);
          const size = batch.reduce((n, s) => n + s.byteLength, 0);
          const bytes = new Uint8Array(size);
          let at = 0;
          for (const s of batch) { bytes.set(new Uint8Array(s.buffer, s.byteOffset, s.byteLength), at); at += s.byteLength; }
          try {
            await send(rec.sent, bytes);
            rec.sent += size;
            rec.problem = "";
          } catch (e) {
            rec.waiting.unshift(new Int16Array(bytes.buffer));
            rec.problem = e.message || "Can't reach the box";
            onProblem(rec.problem);
            await new Promise((r) => setTimeout(r, 3000));
            if (rec.stopped && rec.giveUp) break;
          }
        }
      } finally { rec.sending = false; }
    };
    let since = 0;
    rec.mic = await openMic((samples, peak) => {
      rec.waiting.push(samples);
      rec.bytes += samples.byteLength;
      rec.peak = peak;
      since += samples.length / RATE;
      if (since >= every) { since = 0; pump(); }
      onTick(rec);
    });
    rec.awake = keepAwake();
    // A locked screen pauses the page. When it comes back, send what was kept.
    rec.onVisible = () => { if (document.visibilityState === "visible") pump(); };
    document.addEventListener("visibilitychange", rec.onVisible);
    rec.seconds = () => rec.bytes / (RATE * 2);
    rec.stop = async () => {
      rec.stopped = true;
      await closeMic(rec.mic);
      rec.awake.release();
      document.removeEventListener("visibilitychange", rec.onVisible);
      for (let tries = 0; rec.waiting.length && tries < 40; tries++) { await pump(); if (rec.waiting.length) await new Promise((r) => setTimeout(r, 1500)); }
      return { sent: rec.sent, unsent: rec.waiting.reduce((n, s) => n + s.byteLength, 0) };
    };
    return rec;
  }

  const api = { record, keepAwake, RATE };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DajMic = api;
})(typeof self !== "undefined" ? self : this);
