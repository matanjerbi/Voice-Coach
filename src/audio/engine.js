// Microphone engine: opens the mic, streams analysis frames, optionally records audio.

export class MicEngine {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.node = null;
    this.recorder = null;
    this.chunks = [];
    this.onFrame = null;
    this.startedAt = 0;
  }

  get sampleRate() {
    return this.ctx ? this.ctx.sampleRate : 48000;
  }

  async start({ record = false } = {}) {
    // Create + resume the context synchronously inside the tap, before the permission
    // prompt; otherwise Android WebView may leave it "suspended" and no audio flows.
    this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const resumeP = this.ctx.resume().catch(() => {});
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    });
    await resumeP;
    if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {});
    this.ctx.onstatechange = () => {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    };
    this.frames = 0;
    await this.ctx.audioWorklet.addModule('./frame-processor.js');
    const src = this.ctx.createMediaStreamSource(this.stream);
    const frameSize = this.ctx.sampleRate > 30000 ? 2048 : 1024;
    this.node = new AudioWorkletNode(this.ctx, 'frame-processor', {
      processorOptions: { frameSize, hop: frameSize / 2 },
    });
    this.hopSec = frameSize / 2 / this.ctx.sampleRate;
    this.node.port.onmessage = (e) => {
      this.frames++;
      if (this.onFrame && this.ctx) this.onFrame(e.data, this.ctx.sampleRate);
    };
    src.connect(this.node);
    // Worklet must be pulled by the graph; route through a muted gain.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute).connect(this.ctx.destination);

    if (record && window.MediaRecorder) {
      this.chunks = [];
      const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const mimeType = types.find((t) => MediaRecorder.isTypeSupported?.(t));
      this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
      this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
      this.recorder.start(1000);
    }
    this.startedAt = performance.now();

    // Watchdog: make sure audio frames actually arrive.
    for (let i = 0; i < 25 && this.frames === 0; i++) {
      if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => {});
      await new Promise((r) => setTimeout(r, 100));
    }
    if (this.frames === 0) {
      const state = this.ctx.state;
      await this.stop();
      throw new Error(`המיקרופון נפתח אבל לא מגיע ממנו קול (מצב: ${state}). תסגור את האפליקציה לגמרי, תפתח אותה ותנסה שוב.`);
    }
  }

  async stop() {
    let blob = null;
    if (this.recorder && this.recorder.state !== 'inactive') {
      blob = await new Promise((resolve) => {
        this.recorder.onstop = () =>
          resolve(new Blob(this.chunks, { type: this.recorder.mimeType || 'audio/webm' }));
        this.recorder.stop();
      });
    }
    this.recorder = null;
    try { this.node && this.node.disconnect(); } catch {}
    this.stream && this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx) await this.ctx.close().catch(() => {});
    this.ctx = this.stream = this.node = null;
    this.onFrame = null;
    return blob;
  }
}
