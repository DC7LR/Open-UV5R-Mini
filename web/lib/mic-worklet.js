// the microphone's sound, handed on 20 ms at a time (webapps.js)
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(160); this.n = 0; }
  process(inputs) {
    const ch = inputs[0][0];
    if (ch) for (const v of ch) {
      this.buf[this.n++] = v;
      if (this.n === 160) { this.port.postMessage(this.buf.slice()); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('mic', Mic);
