// Record: the phone's microphone, given out in pieces of a few seconds that app.js keeps on the phone and sends.
// An iPhone stops the sound of a web page when the screen locks or a call comes in, so this keeps the screen on,
// notices a silence, and goes on in the same recording as soon as the phone allows it.
"use strict";
(function (root) {
  const RATE = 16000;
  const inTime = (promise, seconds) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error("The phone doesn't answer.")), seconds * 1000))]); // during a call an iPhone can leave a promise hanging

  async function openMic(hear) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("The microphone only works at DAJ's https address. A Voice Memos recording works too.");
    const context = new AudioContext(); // made inside your tap, or an iPhone keeps it silent
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } })
        .catch((e) => { throw new Error(e.name === "NotAllowedError" ? "DAJ may not use the microphone. Allow it in the phone's settings for this page, then try again." : "The phone didn't give DAJ the microphone. Is another app using it?"); });
      const mic = { context, stream, track: stream.getAudioTracks()[0], flushed: null };
      await context.audioWorklet.addModule("/mic-worklet.js");
      mic.node = new AudioWorkletNode(context, "daj-phone-recorder", { channelCount: 1, channelCountMode: "explicit" });
      mic.node.port.onmessage = ({ data }) => (data.flushed ? mic.flushed?.() : hear(data));
      context.createMediaStreamSource(stream).connect(mic.node).connect(context.destination); // it plays nothing, but Safari may skip a node that leads nowhere
      await context.resume();
      return mic;
    } catch (e) { context.close().catch(() => {}); throw e; }
  }
  async function closeMic(mic) {
    if (mic.context.state === "running") await new Promise((done) => { mic.flushed = done; mic.node.port.postMessage("flush"); setTimeout(done, 1000); });
    mic.stream.getTracks().forEach((t) => t.stop());
    await inTime(mic.context.close(), 2).catch(() => {});
  }

  /** Keep the screen on. held() says whether the phone agreed. */
  function keepAwake() {
    let lock = null, wanted = true;
    const take = async () => {
      if (!wanted || lock || document.visibilityState !== "visible" || !navigator.wakeLock) return;
      try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } catch { lock = null; }
    };
    document.addEventListener("visibilitychange", take);
    return { ready: take(), held: () => !!lock, again: take, release: () => { wanted = false; document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); lock = null; } };
  }

  /** onPiece(bytes) gets about 5 seconds of sound at a time. onLevel(0 to 1) draws it. onSilence(true/false): the phone stopped the sound, or it's back. */
  async function record({ onPiece, onLevel = () => {}, onSilence = () => {}, every = 5 }) {
    let batch = [], size = 0, heardAt = Date.now(), silent = false, waking = false, tries = 0, nextTry = 0, turn = 0;
    const rec = { bytes: 0, seconds: () => rec.bytes / (RATE * 2) };
    const flush = () => {
      if (!size) return;
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const s of batch) { bytes.set(new Uint8Array(s.buffer), at); at += s.byteLength; }
      batch = []; size = 0;
      onPiece(bytes);
    };
    const gone = () => Date.now() - heardAt > 4000;
    const hear = ({ samples, peak }) => {
      if (peak > 0) heardAt = Date.now(); // a real microphone always has a little noise. One that ended, is muted or is stuck gives zeros
      if (gone()) return;
      if (silent) { silent = false; onSilence(false); }
      if (!samples) return onLevel(peak);
      batch.push(samples); size += samples.byteLength; rec.bytes += samples.byteLength;
      if (size >= every * RATE * 2) flush();
    };
    const open = () => { const mine = ++turn; return openMic((data) => { if (mine === turn) hear(data); }); }; // only the newest microphone counts
    let mic = await open();
    rec.awake = keepAwake();
    await inTime(rec.awake.ready, 1).catch(() => {});
    const check = async () => {
      if (!gone() || waking) return;
      if (!silent) { silent = true; tries = nextTry = 0; flush(); onSilence(true); }
      if (document.visibilityState !== "visible" || Date.now() < nextTry) return;
      waking = true;
      try {
        if (mic.track.readyState === "live" && !mic.track.muted && tries % 3 < 2) await inTime(mic.context.resume(), 2);
        else {
          await closeMic(mic);
          const fresh = open();
          try { mic = await inTime(fresh, 8); } catch (e) { fresh.then(closeMic, () => {}); throw e; }
        }
      } catch { /* tried again below */ } finally { waking = false; nextTry = Date.now() + Math.min(5000, 500 * 2 ** tries++); }
    };
    const back = () => { nextTry = 0; check(); };
    const timer = setInterval(check, 1000);
    document.addEventListener("visibilitychange", back);
    rec.stop = async () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
      await closeMic(mic);
      flush();
      rec.awake.release();
    };
    return rec;
  }
  root.DajMic = { record, RATE };
})(self);
