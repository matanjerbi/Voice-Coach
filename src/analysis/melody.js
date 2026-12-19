// Melody comparison: user's pitch contour vs a target shape.
import { median, mean, clamp } from '../audio/dsp.js';

// ---------- melody helpers ----------
export function userContour(phrases) {
  const pts = phrases.flatMap((p) => p.contour.map(([t, st]) => [p.start + t, st]));
  if (pts.length < 4) return [];
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
  const med = median(pts.map((p) => p[1]));
  return pts.map(([t, st]) => [(t - t0) / Math.max(0.01, t1 - t0), clamp(st - med, -6, 6)]);
}

function resample(pts, n = 24) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    let j = pts.findIndex((p) => p[0] >= t);
    if (j <= 0) { out.push(pts[j === 0 ? 0 : pts.length - 1][1]); continue; }
    const [ta, a] = pts[j - 1], [tb, b] = pts[j];
    out.push(a + ((b - a) * (t - ta)) / Math.max(1e-6, tb - ta));
  }
  return out;
}

export function melodyScore(target, user) {
  if (user.length < 4) return 0;
  const a = resample(target), b = resample(user);
  const ma = mean(a), mb = mean(b);
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  const r = num / Math.sqrt(da * db || 1);
  const endFall = mean(b.slice(-3)) < mean(b) - 1.2;
  // real speech rarely correlates perfectly; r≈0.8 already sounds right
  return Math.round(clamp((r - 0.1) / 0.7, 0, 1) * 80 + (endFall ? 20 : 0));
}

/** Target value (st) at fraction x of the sentence. */
export function targetAt(target, x) {
  if (x <= target[0][0]) return target[0][1];
  for (let i = 1; i < target.length; i++) {
    if (x <= target[i][0]) {
      const [a, va] = target[i - 1], [b, vb] = target[i];
      return va + ((vb - va) * (x - a)) / Math.max(1e-6, b - a);
    }
  }
  return target[target.length - 1][1];
}

/** Expected spoken duration (s) of a melody item at a calm, deliberate pace. */
export const expectedDur = (item) => item.syl / 4.3 + (item.pauses || 0) * 0.4;
