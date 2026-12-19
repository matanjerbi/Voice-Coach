// Real-time analyzer: turns mic frames into per-frame features and finished "phrases"
// (stretches of speech between pauses) with intonation, pace and fluency measures.
import { downsample, rmsDb, yin, mfcc, hzToSt, median, percentile, mean } from '../audio/dsp.js';

const PAUSE_SEC = 0.28; // silence longer than this ends a phrase
const MIN_PHRASE_SEC = 0.35;

export class Analyzer {
  constructor({ hopSec, vadMargin = 10, onFrame, onPhrase, onPause } = {}) {
    this.hopSec = hopSec || 1024 / 48000;
    this.vadMargin = vadMargin;
    this.onFrame = onFrame;
    this.onPhrase = onPhrase;
    this.onPause = onPause;
    this.t = 0;
    this.floor = null;
    this.warm = [];
    this.phrase = null;
    this.silence = 0;
    this.lastPhraseEnd = null;
    this.prevF0 = 0;
    this.f0Hist = [];
    this.totalSpeech = 0;
    this.speechLevel = null;
  }

  process(frame, sr) {
    // Voice-band loudness drives speech detection; full-band loudness (incl. "sss" hiss) is exposed too.
    const dbFull = rmsDb(frame);
    const { data, sr: dsr } = downsample(frame, sr);
    const db = rmsDb(data);
    const t = this.t;
    this.t += this.hopSec;

    // adaptive noise floor
    if (this.floor === null) {
      this.warm.push(db);
      if (this.warm.length >= 12) this.floor = percentile(this.warm, 0.2);
      else return;
    }
    if (db < this.floor) this.floor = this.floor * 0.8 + db * 0.2;
    else this.floor += 0.004;

    // Threshold adapts to how loud the user's voice is above the room: in a noisy room
    // (small gap between voice and noise) it drops so speech and pauses are still told apart.
    let thr = this.floor + this.vadMargin;
    if (this.speechLevel !== null) {
      const gap = this.speechLevel - this.floor;
      thr = Math.min(thr, this.floor + Math.max(3, gap * 0.45));
    }
    const loudEnough = db > thr;

    let f0 = 0;
    let coeffs = null;
    if (db > this.floor + 3) {
      const p = yin(data, dsr, 60, 450, 0.2);
      if (p.f0 > 0 && p.clarity > 0.6) {
        f0 = p.f0;
        // octave-jump correction against recent pitch
        if (this.prevF0) {
          const r = f0 / this.prevF0;
          if (r > 1.8 && r < 2.2) f0 /= 2;
          else if (r > 0.45 && r < 0.55) f0 *= 2;
        }
      }
    }
    // 3-point median filter on pitch
    this.f0Hist.push(f0);
    if (this.f0Hist.length > 3) this.f0Hist.shift();
    if (f0 && this.f0Hist.length === 3 && this.f0Hist.every((v) => v > 0)) f0 = median(this.f0Hist);
    if (f0) {
      this.prevF0 = f0;
      coeffs = mfcc(data, dsr);
      this.speechLevel = this.speechLevel === null ? db : this.speechLevel * 0.97 + db * 0.03;
    }
    // Speech = loud enough, or clearly voiced; but an unvoiced frame far below the user's
    // usual speaking level is treated as a pause (room noise, breath, reverb tail).
    const dropped = !f0 && this.speechLevel !== null && db < this.speechLevel - 15;
    const speech = (loudEnough || (f0 > 0 && db > this.floor + 4)) && !dropped;

    const fr = { t, db, dbFull, f0, speech, floor: this.floor, margin: this.vadMargin, mfcc: coeffs };
    this.onFrame && this.onFrame(fr);

    if (speech) {
      this.silence = 0;
      if (!this.phrase) {
        if (this.lastPhraseEnd !== null && this.onPause) this.onPause(t - this.lastPhraseEnd, t);
        this.phrase = { start: t, frames: [] };
      }
      this.phrase.frames.push(fr);
      this.phrase.lastSpeech = t;
    } else if (this.phrase) {
      this.silence += this.hopSec;
      this.phrase.frames.push(fr);
      if (this.silence >= PAUSE_SEC) this._closePhrase();
    }
  }

  flush() {
    if (this.phrase) this._closePhrase();
  }

  _closePhrase() {
    const p = this.phrase;
    this.phrase = null;
    const frames = p.frames.filter((f) => f.t <= p.lastSpeech);
    this.lastPhraseEnd = p.lastSpeech;
    const result = analyzePhrase(frames, this.hopSec);
    if (result) {
      this.totalSpeech += result.dur;
      this.onPhrase && this.onPhrase(result);
    }
  }
}

export function analyzePhrase(frames, hopSec) {
  if (!frames.length) return null;
  const start = frames[0].t;
  const end = frames[frames.length - 1].t + hopSec;
  const dur = end - start;
  const vf = frames.filter((f) => f.f0 > 0);
  if (dur < MIN_PHRASE_SEC || vf.length < 6) return null;

  const st = vf.map((f) => hzToSt(f.f0));
  const medSt = median(st);
  const range = percentile(st, 0.9) - percentile(st, 0.1);

  // --- ending contour ---
  const lastT = vf[vf.length - 1].t;
  const tail = vf.filter((f) => f.t >= lastT - 0.25).map((f) => hzToSt(f.f0));
  const pre = vf.filter((f) => f.t < lastT - 0.25 && f.t >= lastT - 0.75).map((f) => hzToSt(f.f0));
  const endSt = mean(tail);
  const delta = endSt - medSt;
  const delta2 = pre.length >= 3 ? endSt - mean(pre) : delta;
  let ending = 'flat';
  if (delta2 > 1.5 || (delta > 1.5 && delta2 > 0.5)) ending = 'rising';
  else if (delta < -1.0 && delta2 <= 0.8) ending = 'falling';

  // --- syllable nuclei from the loudness envelope ---
  const sf = frames.map((f, i) => {
    const a = frames[Math.max(0, i - 1)].db, c = frames[Math.min(frames.length - 1, i + 1)].db;
    return (a + f.db + c) / 3;
  });
  const floor = frames[0].floor;
  const peaks = [];
  let lastMin = sf[0];
  for (let i = 2; i < sf.length - 2; i++) {
    lastMin = Math.min(lastMin, sf[i]);
    const isPeak = sf[i] >= sf[i - 1] && sf[i] >= sf[i + 1] && sf[i] >= sf[i - 2] && sf[i] >= sf[i + 2];
    if (!isPeak || sf[i] < floor + 12) continue;
    if (sf[i] - lastMin < 2.5 && peaks.length) continue;
    if (peaks.length && frames[i].t - frames[peaks[peaks.length - 1]].t < 0.1) continue;
    peaks.push(i);
    lastMin = sf[i];
  }
  const syll = Math.max(1, peaks.length);
  const rate = syll / dur;

  // --- filled pauses ("אממ", "אההה"): long, flat, steady voiced runs ---
  let fillers = 0;
  let run = [];
  const flushRun = () => {
    const runDur = run.length * hopSec;
    if (runDur >= 0.35) {
      const rs = run.map((f) => hzToSt(f.f0));
      const sd = Math.sqrt(mean(rs.map((x) => (x - mean(rs)) ** 2)));
      const ds = run.map((f) => f.db);
      const dsd = Math.sqrt(mean(ds.map((x) => (x - mean(ds)) ** 2)));
      const t0 = run[0].t, t1 = run[run.length - 1].t;
      const innerPeaks = peaks.filter((i) => frames[i].t > t0 + 0.08 && frames[i].t < t1).length;
      if (sd < 0.7 && dsd < 2.0 && innerPeaks <= 1) fillers++;
    }
    run = [];
  };
  for (const f of frames) {
    if (f.f0 > 0) run.push(f);
    else flushRun();
  }
  flushRun();

  // --- trailing off: losing volume at the end ---
  const speechFr = frames.filter((f) => f.speech);
  const cut = Math.floor(speechFr.length * 0.8);
  const body = speechFr.slice(0, cut).map((f) => f.db);
  const endDb = speechFr.slice(cut).map((f) => f.db);
  const trailing = body.length > 3 && endDb.length > 1 && mean(body) - mean(endDb) > 10;

  // --- voice fingerprint (MFCC c1..c12) ---
  const sum = new Float64Array(12), sq = new Float64Array(12);
  let n = 0;
  for (const f of vf) {
    if (!f.mfcc) continue;
    for (let c = 0; c < 12; c++) {
      sum[c] += f.mfcc[c + 1];
      sq[c] += f.mfcc[c + 1] ** 2;
    }
    n++;
  }
  const mf = Array.from(sum, (s) => (n ? s / n : 0));

  const loud = median(speechFr.map((f) => f.db)) - floor;
  const contour = [];
  for (let i = 0; i < vf.length; i += 2) contour.push([+(vf[i].t - start).toFixed(2), +hzToSt(vf[i].f0).toFixed(2)]);

  return {
    start, end, dur,
    medHz: median(vf.map((f) => f.f0)),
    medSt, range, delta, delta2, ending,
    syll, rate, fillers, trailing,
    mfcc: mf, mfccStats: { sum: Array.from(sum), sq: Array.from(sq), n },
    loud, contour,
  };
}
