// the microphone's sound at 8000 samples a second, handed on 20 ms at a time (webapps.js). It is made from whatever
// rate the browser records at: not every browser records at 8000 (Firefox refuses to).
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(160); this.n = 0; this.sum = 0; this.count = 0; this.phase = 0; }
  process(inputs) {
    const ch = inputs[0][0];
    if (ch) for (const v of ch) {
      this.sum += v;
      this.count++;
      this.phase += 8000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.buf[this.n++] = this.sum / this.count;       // the mean of the samples it stands for
      this.sum = this.count = 0;
      if (this.n === 160) { this.port.postMessage(this.buf.slice()); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('mic', Mic);
