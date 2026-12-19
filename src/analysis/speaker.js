// Speaker identification: a lightweight "voice fingerprint" (MFCC timbre + pitch + loudness)
// learned from a short calibration, used to tell the user's phrases apart from others'.
import { median, percentile, mean, clamp } from '../audio/dsp.js';

function statsToModel(st) {
  const mu = st.sum.map((s) => s / st.n);
  const sd = st.sq.map((q, i) => Math.max(0.6, Math.sqrt(Math.max(0, q / st.n - mu[i] ** 2))));
  return { mu, sd };
}

function mergeStats(a, b) {
  if (!a) return { sum: [...b.sum], sq: [...b.sq], n: b.n };
  return { sum: a.sum.map((v, i) => v + b.sum[i]), sq: a.sq.map((v, i) => v + b.sq[i]), n: a.n + b.n };
}

export function distance(mf, model) {
  let s = 0;
  for (let i = 0; i < 12; i++) s += ((mf[i] - model.mu[i]) / model.sd[i]) ** 2;
  return Math.sqrt(s / 12);
}

/** Build a profile from calibration phrases (all spoken by the user). */
export function buildProfile(phrases) {
  const ok = phrases.filter((p) => p.mfccStats.n > 4);
  const frames = ok.reduce((a, p) => a + p.mfccStats.n, 0);
  if (!ok.length || frames < 120) throw new Error('צריך עוד דיבור כדי ללמוד את הקול שלך. תקרא את כל הטקסט ונסה שוב.');
  let stats = null;
  for (const p of ok) stats = mergeStats(stats, p.mfccStats);
  const model = statsToModel(stats);
  const d = ok.map((p) => distance(p.mfcc, model));
  const sdD = Math.sqrt(mean(d.map((x) => (x - mean(d)) ** 2)));
  const allSt = ok.flatMap((p) => p.contour.map((c) => c[1]));
  return {
    created: Date.now(),
    meStats: stats,
    otherStats: null,
    thr: Math.max(1.0, mean(d) + 2.5 * sdD),
    medHz: median(ok.map((p) => p.medHz)),
    medSt: median(allSt),
    p10St: percentile(allSt, 0.1),
    p90St: percentile(allSt, 0.9),
    pitchSpread: Math.max(2.5, percentile(ok.map((p) => p.medSt), 0.9) - percentile(ok.map((p) => p.medSt), 0.1)),
    loud: median(ok.map((p) => p.loud)),
  };
}

/** Returns { isMe, score, confidence }. sensitivity > 1 accepts more phrases as "me". */
export function classify(phrase, profile, sensitivity = 1) {
  const me = statsToModel(profile.meStats);
  const dMe = distance(phrase.mfcc, me);
  const dn = dMe / profile.thr;
  const pz = Math.abs(phrase.medSt - profile.medSt) / profile.pitchSpread;
  const loudGap = profile.loud - phrase.loud;
  let score = dn + 0.5 * Math.max(0, pz - 1) + 0.5 * Math.max(0, (loudGap - 6) / 8);
  let isMe = score < sensitivity;
  if (profile.otherStats && profile.otherStats.n > 30) {
    const dOther = distance(phrase.mfcc, statsToModel(profile.otherStats));
    isMe = dMe < dOther && score < sensitivity * 1.3;
    score = Math.min(score, (dMe / Math.max(0.1, dOther)) * sensitivity);
  }
  const confidence = clamp(Math.abs(score - sensitivity) / 0.5, 0, 1);
  return { isMe, score, confidence };
}

/** Teach the profile from user corrections in the conversation review. */
export function refineProfile(profile, phrases, isMe) {
  const p = { ...profile };
  for (const ph of phrases) {
    if (!ph.mfccStats || ph.mfccStats.n < 3) continue;
    if (isMe) p.meStats = mergeStats(p.meStats, ph.mfccStats);
    else p.otherStats = mergeStats(p.otherStats, ph.mfccStats);
  }
  return p;
}
