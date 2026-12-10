// Runs on the browser's audio thread: turns microphone sound into 16-bit samples, sent one second at a time.
class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(sampleRate);
    this.n = 0;
    this.peak = 0;
    this.port.onmessage = () => { this.flush(); this.port.postMessage({ flushed: true }); };
  }
  flush() {
    if (!this.n) return;
    const samples = this.buffer.slice(0, this.n);
    this.port.postMessage({ samples, peak: this.peak }, [samples.buffer]);
    this.n = 0;
    this.peak = 0;
  }
  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    for (let i = 0; i < input.length; i++) {
      const v = Math.max(-1, Math.min(1, input[i]));
      this.peak = Math.max(this.peak, Math.abs(v));
      this.buffer[this.n++] = Math.round(v * 32767);
      if (this.n === this.buffer.length) this.flush();
    }
    return true;
  }
}
registerProcessor("daj-recorder", Recorder);
