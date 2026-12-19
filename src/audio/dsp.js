// Signal processing: downsampling, YIN pitch detection, loudness and MFCC features.
// All analysis runs at ~12 kHz to stay light on the phone's CPU.

export const TARGET_SR = 12000;

const firCache = new Map();
function lowpassTaps(factor, taps = 31) {
  if (firCache.has(factor)) return firCache.get(factor);
  const fc = 0.42 / factor; // cutoff as fraction of input sample rate (just under new Nyquist)
  const h = new Float32Array(taps);
  const M = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - M;
    const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
    const w = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  firCache.set(factor, h);
  return h;
}

/** Anti-aliased decimation to roughly TARGET_SR (windowed-sinc FIR low-pass). */
export function downsample(input, sr) {
  const factor = Math.max(1, Math.round(sr / TARGET_SR));
  if (factor === 1) return { data: input, sr };
  const h = lowpassTaps(factor);
  const T = h.length, M = (T - 1) >> 1;
  const n = Math.floor(input.length / factor);
  const out = new Float32Array(n);
  const L = input.length;
  for (let i = 0; i < n; i++) {
    const c = i * factor;
    let s = 0;
    for (let k = 0; k < T; k++) {
      const j = c + k - M;
      if (j >= 0 && j < L) s += h[k] * input[j];
    }
    out[i] = s;
  }
  return { data: out, sr: sr / factor };
}

export function rmsDb(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  const rms = Math.sqrt(s / buf.length);
  return 20 * Math.log10(rms + 1e-9);
}

/**
 * YIN fundamental-frequency estimator.
 * Returns { f0, clarity } where f0 = 0 when the frame is unvoiced.
 */
export function yin(buf, sr, minF = 60, maxF = 500, threshold = 0.2) {
  const W = Math.floor(buf.length / 2);
  const tauMin = Math.max(2, Math.floor(sr / maxF));
  const tauMax = Math.min(Math.floor(sr / minF), W - 1);
  const d = new Float32Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let sum = 0;
    for (let j = 0; j < W; j++) {
      const diff = buf[j] - buf[j + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }
  // cumulative mean normalized difference
  const c = new Float32Array(tauMax + 2);
  c[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    running += d[tau];
    c[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (c[t] < threshold) {
      while (t + 1 <= tauMax && c[t + 1] < c[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    // No dip under the threshold: accept the global minimum if it is still reasonably periodic
    // (real phone-mic speech is noisier than textbook signals).
    let best = tauMin;
    for (let t = tauMin + 1; t <= tauMax; t++) if (c[t] < c[best]) best = t;
    if (c[best] < 0.38) tau = best;
    else return { f0: 0, clarity: 1 - c[best] };
  }
  // parabolic interpolation
  const a = c[tau - 1], b = c[tau], e = c[tau + 1];
  const denom = a + e - 2 * b;
  const shift = denom !== 0 ? (0.5 * (a - e)) / denom : 0;
  const t = tau + Math.max(-1, Math.min(1, shift));
  return { f0: sr / t, clarity: 1 - b };
}

// ---------- FFT / MFCC ----------
const fftCache = new Map();

function getFftTables(n) {
  if (fftCache.has(n)) return fftCache.get(n);
  const rev = new Uint32Array(n);
  const bits = Math.log2(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float32Array(n / 2), sin = new Float32Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((-2 * Math.PI * i) / n);
    sin[i] = Math.sin((-2 * Math.PI * i) / n);
  }
  const win = new Float32Array(n);
  for (let i = 0; i < n; i++) win[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (n - 1));
  const t = { rev, cos, sin, win };
  fftCache.set(n, t);
  return t;
}

/** Power spectrum (n/2+1 bins) of a Hamming-windowed frame; n must be a power of two. */
export function powerSpectrum(frame) {
  let n = 1;
  while (n < frame.length) n <<= 1;
  const { rev, cos, sin, win } = getFftTables(n);
  const re = new Float32Array(n), im = new Float32Array(n);
  for (let i = 0; i < frame.length; i++) re[rev[i]] = frame[i] * (win[i] ?? 1);
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size;
    for (let i = 0; i < n; i += size) {
      for (let j = 0; j < half; j++) {
        const k = j * step;
        const tr = re[i + j + half] * cos[k] - im[i + j + half] * sin[k];
        const ti = re[i + j + half] * sin[k] + im[i + j + half] * cos[k];
        re[i + j + half] = re[i + j] - tr;
        im[i + j + half] = im[i + j] - ti;
        re[i + j] += tr;
        im[i + j] += ti;
      }
    }
  }
  const p = new Float32Array(n / 2 + 1);
  for (let i = 0; i <= n / 2; i++) p[i] = re[i] * re[i] + im[i] * im[i];
  return p;
}

const melCache = new Map();
const hzToMel = (f) => 2595 * Math.log10(1 + f / 700);
const melToHz = (m) => 700 * (10 ** (m / 2595) - 1);

function getMelBank(nfft, sr, nFilters = 26, fmin = 80, fmax = 5500) {
  const key = `${nfft}-${sr}`;
  if (melCache.has(key)) return melCache.get(key);
  fmax = Math.min(fmax, sr / 2);
  const mMin = hzToMel(fmin), mMax = hzToMel(fmax);
  const pts = [];
  for (let i = 0; i < nFilters + 2; i++) {
    const hz = melToHz(mMin + ((mMax - mMin) * i) / (nFilters + 1));
    pts.push(Math.floor(((nfft + 1) * hz) / sr));
  }
  const bank = [];
  for (let m = 1; m <= nFilters; m++) {
    const f = new Float32Array(nfft / 2 + 1);
    for (let k = pts[m - 1]; k < pts[m]; k++) f[k] = (k - pts[m - 1]) / Math.max(1, pts[m] - pts[m - 1]);
    for (let k = pts[m]; k <= pts[m + 1]; k++) f[k] = (pts[m + 1] - k) / Math.max(1, pts[m + 1] - pts[m]);
    bank.push(f);
  }
  melCache.set(key, bank);
  return bank;
}

/** 13 MFCCs (c0..c12). */
export function mfcc(frame, sr, nCoef = 13) {
  const p = powerSpectrum(frame);
  const nfft = (p.length - 1) * 2;
  const bank = getMelBank(nfft, sr);
  const logE = new Float32Array(bank.length);
  for (let m = 0; m < bank.length; m++) {
    let s = 0;
    const f = bank[m];
    for (let k = 0; k < f.length; k++) if (f[k]) s += f[k] * p[k];
    logE[m] = Math.log(s + 1e-10);
  }
  const out = new Float32Array(nCoef);
  const M = logE.length;
  for (let c = 0; c < nCoef; c++) {
    let s = 0;
    for (let m = 0; m < M; m++) s += logE[m] * Math.cos((Math.PI * c * (m + 0.5)) / M);
    out[c] = s;
  }
  return out;
}

// ---------- helpers ----------
export const hzToSt = (f, ref = 100) => 12 * Math.log2(f / ref);
export const stToHz = (st, ref = 100) => ref * 2 ** (st / 12);

export function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function percentile(arr, p) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, (s.length - 1) * p));
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

export const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
