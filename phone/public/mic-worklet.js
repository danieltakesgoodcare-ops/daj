// Runs on the phone's audio thread: microphone sound at the phone's own rate becomes 16,000 samples a second, 16 bit,
// the kind DAJ writes down. Its own rate, because iPhones don't reliably record at another one.
"use strict";
const RATE = 16000;

/** Any rate to 16 kHz. Tones above 7.2 kHz are taken out first, or they would come back as noise. */
class Down {
  constructor(rate) {
    this.step = rate / RATE;
    this.half = Math.ceil(16 * Math.max(1, this.step));
    const cut = Math.min(0.45, 7200 / rate);
    this.table = Array.from({ length: 65 }, (_, p) => {
      const taps = new Float32Array(2 * this.half);
      let sum = 0;
      for (let k = 0; k < taps.length; k++) {
        const t = k - this.half + 1 - p / 64, x = 2 * Math.PI * cut * t;
        taps[k] = (Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x) * (0.5 + 0.5 * Math.cos(Math.PI * Math.max(-1, Math.min(1, t / this.half))));
        sum += taps[k];
      }
      return taps.map((v) => v / sum);
    });
    this.kept = new Float32Array(this.half - 1); // silence before the first sample
    this.pos = this.half - 1;
  }
  push(input, out) {
    const all = new Float32Array(this.kept.length + input.length);
    all.set(this.kept);
    all.set(input, this.kept.length);
    while (Math.floor(this.pos) + this.half < all.length) {
      const i = Math.floor(this.pos), taps = this.table[Math.round((this.pos - i) * 64)];
      let v = 0;
      for (let k = 0, at = i - this.half + 1; k < taps.length; k++) v += all[at + k] * taps[k];
      out(v);
      this.pos += this.step;
    }
    const from = Math.max(0, Math.floor(this.pos) - this.half + 1);
    this.kept = all.slice(from);
    this.pos -= from;
  }
}

class PhoneRecorder extends (typeof AudioWorkletProcessor === "undefined" ? class {} : AudioWorkletProcessor) {
  constructor() {
    super();
    this.down = new Down(sampleRate);
    this.buffer = new Int16Array(RATE);
    this.n = 0; this.peak = 0; this.heard = 0;
    this.port.onmessage = () => { this.flush(); this.port.postMessage({ flushed: true }); };
  }
  flush() {
    if (!this.n) return;
    const samples = this.buffer.slice(0, this.n);
    this.port.postMessage({ samples }, [samples.buffer]);
    this.n = 0;
  }
  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    this.down.push(input, (v) => {
      v = Math.max(-1, Math.min(1, v));
      this.peak = Math.max(this.peak, Math.abs(v));
      this.buffer[this.n++] = Math.round(v * 32767);
      if (this.n === RATE) this.flush();
    });
    this.heard += input.length;
    if (this.heard >= sampleRate / 12) { this.port.postMessage({ peak: this.peak }); this.heard = 0; this.peak = 0; } // the moving picture of the sound
    return true;
  }
}
if (typeof registerProcessor === "function") registerProcessor("daj-phone-recorder", PhoneRecorder);
if (typeof module !== "undefined") module.exports = { Down };
