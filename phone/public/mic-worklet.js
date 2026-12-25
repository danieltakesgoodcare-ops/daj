// Runs on the phone's audio thread: microphone sound becomes 16 kHz, 16-bit samples, sent one second at a time.
// If the phone won't run audio at 16 kHz, this averages down from its own rate.
class PhoneRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000; // input samples per output sample
    this.buffer = new Int16Array(16000);
    this.n = 0; this.peak = 0; this.acc = 0; this.count = 0; this.pos = 0;
    this.port.onmessage = () => { this.flush(); this.port.postMessage({ flushed: true }); };
  }
  flush() {
    if (!this.n) return;
    const samples = this.buffer.slice(0, this.n);
    this.port.postMessage({ samples, peak: this.peak }, [samples.buffer]);
    this.n = 0; this.peak = 0;
  }
  out(v) {
    v = Math.max(-1, Math.min(1, v));
    this.peak = Math.max(this.peak, Math.abs(v));
    this.buffer[this.n++] = Math.round(v * 32767);
    if (this.n === this.buffer.length) this.flush();
  }
  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    if (this.step === 1) { for (let i = 0; i < input.length; i++) this.out(input[i]); return true; }
    for (let i = 0; i < input.length; i++) {
      this.acc += input[i]; this.count++; this.pos += 1;
      if (this.pos >= this.step) { this.out(this.acc / this.count); this.acc = 0; this.count = 0; this.pos -= this.step; }
    }
    return true;
  }
}
registerProcessor("daj-phone-recorder", PhoneRecorder);
