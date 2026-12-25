// Record: the phone's microphone, given out in pieces of a few seconds that app.js keeps on the phone and sends.
// An iPhone stops the sound of a web page when the screen locks or a call comes in, so this keeps the screen on,
// notices a silence, and goes on in the same recording as soon as the phone allows it.
"use strict";
(function (root) {
  const RATE = 16000;

  async function openMic(hear) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("The microphone only works at DAJ's https address. A Voice Memos recording works too.");
    const context = new AudioContext(); // made inside your tap, or an iPhone keeps it silent
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } })
        .catch((e) => { throw new Error(e.name === "NotAllowedError" ? "DAJ may not use the microphone. Allow it in the phone's settings for this page, then try again." : "The phone didn't give DAJ the microphone. Is another app using it?"); });
      const mic = { context, stream, track: stream.getAudioTracks()[0], flushed: null };
      await context.audioWorklet.addModule("/mic-worklet.js");
      mic.node = new AudioWorkletNode(context, "daj-phone-recorder", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      mic.node.port.onmessage = ({ data }) => (data.flushed ? mic.flushed?.() : hear(data));
      context.createMediaStreamSource(stream).connect(mic.node);
      await context.resume();
      return mic;
    } catch (e) { context.close().catch(() => {}); throw e; }
  }
  async function closeMic(mic) {
    if (mic.context.state === "running") await new Promise((done) => { mic.flushed = done; mic.node.port.postMessage("flush"); setTimeout(done, 1000); });
    mic.stream.getTracks().forEach((t) => t.stop());
    await mic.context.close().catch(() => {});
  }

  /** Keep the screen on. held() says whether the phone agreed. */
  function keepAwake() {
    let lock = null, wanted = true;
    const take = async () => {
      if (!wanted || lock || document.visibilityState !== "visible" || !navigator.wakeLock) return;
      try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } catch { lock = null; }
    };
    document.addEventListener("visibilitychange", take);
    take();
    return { held: () => !!lock, again: take, release: () => { wanted = false; document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); lock = null; } };
  }

  /** onPiece(bytes) gets about 5 seconds of sound at a time. onLevel(0 to 1) draws it. onSilence(true/false): the phone stopped the sound, or it's back. */
  async function record({ onPiece, onLevel = () => {}, onSilence = () => {}, every = 5 }) {
    let batch = [], size = 0, heardAt = Date.now(), silent = false, waking = false;
    const rec = { bytes: 0, seconds: () => rec.bytes / (RATE * 2) };
    const flush = () => {
      if (!size) return;
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const s of batch) { bytes.set(new Uint8Array(s.buffer), at); at += s.byteLength; }
      batch = []; size = 0;
      onPiece(bytes);
    };
    const hear = ({ samples, peak }) => {
      heardAt = Date.now();
      if (silent) { silent = false; onSilence(false); }
      if (!samples) return onLevel(peak);
      batch.push(samples); size += samples.byteLength; rec.bytes += samples.byteLength;
      if (size >= every * RATE * 2) flush();
    };
    let mic = await openMic(hear);
    rec.awake = keepAwake();
    const check = async () => {
      if (Date.now() - heardAt < 2500 || waking) return;
      if (!silent) { silent = true; flush(); onSilence(true); }
      if (document.visibilityState !== "visible") return;
      waking = true;
      try {
        if (mic.track.readyState === "live" && !mic.track.muted) await mic.context.resume();
        else { await closeMic(mic); mic = await openMic(hear); }
      } catch { /* the next second tries again */ } finally { waking = false; }
    };
    const timer = setInterval(check, 1000);
    document.addEventListener("visibilitychange", check);
    rec.stop = async () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      await closeMic(mic);
      flush();
      rec.awake.release();
    };
    return rec;
  }
  root.DajMic = { record, RATE };
})(self);
