// Live microphone indicator: level bar + "hearing you" status + current pitch.
export const micMeterHtml = (id = 'mm') => `
  <div class="micmeter" id="${id}">
    <div class="mmrow"><span class="mmdot"></span><span class="mmtxt">המיקרופון כבוי</span><span class="mmhz"></span></div>
    <div class="mmbar"><i></i><b class="mmthr"></b></div>
  </div>`;

export class MicMeter {
  constructor(el) {
    this.el = el;
    this.txt = el.querySelector('.mmtxt');
    this.hz = el.querySelector('.mmhz');
    this.bar = el.querySelector('.mmbar i');
    this.thr = el.querySelector('.mmthr');
    this.dot = el.querySelector('.mmdot');
    this.last = null;
    this.pending = false;
    this.lastSpeechAt = 0;
  }
  on() {
    this.el.classList.add('live');
    this.txt.textContent = 'מאזין… תתחיל לדבר';
  }
  off() {
    this.el.classList.remove('live', 'speaking');
    this.txt.textContent = 'המיקרופון כבוי';
    this.hz.textContent = '';
    this.bar.style.width = '0%';
  }
  frame(fr) {
    this.last = fr;
    if (fr.speech) this.lastSpeechAt = performance.now();
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      const f = this.last;
      if (!f) return;
      // map -95..-10 dB to 0..100%
      const pct = (db) => Math.max(0, Math.min(100, ((db + 95) / 85) * 100));
      this.bar.style.width = pct(f.db) + '%';
      if (f.floor != null) this.thr.style.right = pct(f.floor + (f.margin ?? 10)) + '%';
      const speaking = performance.now() - this.lastSpeechAt < 400;
      this.el.classList.toggle('speaking', speaking);
      this.txt.textContent = speaking ? 'שומע אותך ✓' : 'שקט… דבר בקול רגיל';
      this.hz.textContent = f.f0 ? `${Math.round(f.f0)} Hz` : '';
    });
  }
}
