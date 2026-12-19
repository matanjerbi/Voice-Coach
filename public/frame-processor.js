// AudioWorklet: collects mic samples in a ring buffer and posts overlapping analysis frames.
class FrameProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.frameSize = o.frameSize || 2048;
    this.hop = o.hop || 1024;
    this.ring = new Float32Array(this.frameSize);
    this.w = 0;
    this.total = 0;
    this.sinceHop = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const N = this.frameSize;
    for (let i = 0; i < ch.length; i++) {
      this.ring[this.w] = ch[i];
      this.w = (this.w + 1) % N;
      this.total++;
      this.sinceHop++;
      if (this.total >= N && this.sinceHop >= this.hop) {
        this.sinceHop = 0;
        const out = new Float32Array(N);
        const tail = N - this.w;
        out.set(this.ring.subarray(this.w), 0);
        out.set(this.ring.subarray(0, this.w), tail);
        this.port.postMessage(out, [out.buffer]);
      }
    }
    return true;
  }
}
registerProcessor('frame-processor', FrameProcessor);
