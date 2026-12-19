// Turns a list of phrases into the "authority" report: sub-scores, overall score and tips.
import { median, mean, clamp } from '../audio/dsp.js';

const band = (x, lo, hi, falloffLo, falloffHi) => {
  if (x >= lo && x <= hi) return 100;
  if (x < lo) return clamp(100 - ((lo - x) / falloffLo) * 100, 0, 100);
  return clamp(100 - ((x - hi) / falloffHi) * 100, 0, 100);
};

export const METRIC_LABELS = {
  endings: 'סופי משפטים',
  melody: 'מנגינה',
  pace: 'קצב',
  fluency: 'רציפות והפסקות',
  steadiness: 'עוצמה יציבה',
  pitch: 'גובה קול',
};

/**
 * phrases: analyzer phrases; pauses: array of seconds between the user's phrases;
 * profile: optional calibration (for pitch-level scoring).
 */
export function summarize(phrases, pauses = [], profile = null) {
  if (!phrases.length) return null;
  const n = phrases.length;
  const speakTime = phrases.reduce((a, p) => a + p.dur, 0);
  const totalMin = Math.max(speakTime + pauses.reduce((a, b) => a + Math.min(b, 3), 0), 1) / 60;
  const fall = phrases.filter((p) => p.ending === 'falling').length / n;
  const rise = phrases.filter((p) => p.ending === 'rising').length / n;
  const flat = 1 - fall - rise;
  const range = median(phrases.map((p) => p.range));
  const rate = phrases.reduce((a, p) => a + p.syll, 0) / speakTime;
  const fillers = phrases.reduce((a, p) => a + p.fillers, 0);
  const fillersPerMin = fillers / totalMin;
  const goodPauses = pauses.filter((s) => s >= 0.5 && s <= 2.2).length;
  const pausesPerMin = goodPauses / totalMin;
  const trailing = phrases.filter((p) => p.trailing).length / n;
  const medHz = median(phrases.map((p) => p.medHz));
  const medSt = median(phrases.map((p) => p.medSt));

  const sub = {
    endings: clamp((fall * 1.2 + flat * 0.4 - rise * 0.6) * 100, 0, 100),
    melody: band(range, 3, 8, 2.5, 6),
    pace: band(rate, 3.8, 5.0, 1.8, 1.8),
    fluency: clamp(0.5 * band(pausesPerMin, 4, 14, 4, 12) + 0.5 * (100 - fillersPerMin * 15), 0, 100),
    steadiness: clamp(100 - trailing * 150, 0, 100),
  };
  let pitchPos = null;
  if (profile && profile.p90St > profile.p10St) {
    pitchPos = (medSt - profile.p10St) / (profile.p90St - profile.p10St);
    sub.pitch = band(pitchPos, 0.15, 0.6, 0.3, 0.4);
  }
  const weights = { endings: 0.3, melody: 0.2, pace: 0.15, fluency: 0.15, steadiness: 0.1, pitch: 0.1 };
  let wsum = 0, total = 0;
  for (const k in sub) {
    total += sub[k] * weights[k];
    wsum += weights[k];
  }
  const authority = Math.round(total / wsum);

  const metrics = {
    phrases: n, speakTime, fall, rise, flat, range, rate, fillers, fillersPerMin,
    pausesPerMin, trailing, medHz, pitchPos,
  };
  return { authority, sub, metrics, tips: makeTips(sub, metrics) };
}

function makeTips(sub, m) {
  const tips = [];
  const order = Object.entries(sub).sort((a, b) => a[1] - b[1]);
  for (const [k, v] of order) {
    if (v >= 80 || tips.length >= 3) continue;
    if (k === 'endings')
      tips.push(m.rise > 0.25
        ? `${Math.round(m.rise * 100)}% מהמשפטים שלך הסתיימו בעלייה, וזה נשמע כמו שאלה. תוריד את הטון במילה האחרונה כאילו אתה שם נקודה.`
        : 'הרבה משפטים נגמרים שטוח. תוריד במכוון את המילה האחרונה, זה נשמע החלטי יותר.');
    if (k === 'melody')
      tips.push(m.range < 3
        ? `המנגינה מונוטונית מדי (טווח ${m.range.toFixed(1)} חצאי טונים). תרים את הטון על המילה החשובה במשפט ותרד אחריה.`
        : 'המנגינה קופצנית מדי. סמכותיות היא תנועה מתונה: שיא אחד במשפט, ואז ירידה.');
    if (k === 'pace')
      tips.push(m.rate > 5
        ? `אתה מדבר מהר (${m.rate.toFixed(1)} הברות בשנייה). תאט לכ-4.5. מי שלא ממהר נשמע בטוח בעצמו.`
        : `הקצב איטי מדי (${m.rate.toFixed(1)} הברות בשנייה). קצת יותר זרימה תשמור על הקשב.`);
    if (k === 'fluency')
      tips.push(m.fillersPerMin > 2
        ? `זוהו בערך ${m.fillersPerMin.toFixed(1)} "אממ/אהה" בדקה. במקום למלא את השקט, פשוט תשתוק לשנייה.`
        : 'כמעט אין הפסקות מכוונות. עצירה של חצי שנייה לפני נקודה חשובה מושכת תשומת לב.');
    if (k === 'steadiness')
      tips.push('הקול נחלש בסופי משפטים. תשאיר אוויר עד המילה האחרונה ותגיד אותה באותה עוצמה.');
    if (k === 'pitch')
      tips.push(m.pitchPos > 0.6
        ? 'אתה מדבר בחלק הגבוה של הטווח שלך. תנשום מהבטן ותן לקול לשבת נמוך יותר, בלי לדחוף.'
        : 'אתה דוחף את הקול נמוך מדי, וזה מאמץ את הגרון. תחזור לטון הנוח שלך.');
  }
  if (!tips.length) tips.push('מעולה! הדיבור שלך נשמע סמכותי. תמשיך לתרגל כדי שזה יהפוך לטבעי.');
  return tips;
}

/** Live coaching cue for a single phrase (used for haptics/visual flashes). */
export function phraseCue(phrase, recentRates) {
  if (phrase.ending === 'rising') return 'rising';
  if (phrase.fillers > 0) return 'filler';
  if (recentRates.length >= 3 && mean(recentRates.slice(-3)) > 5.8) return 'fast';
  if (phrase.trailing) return 'trailing';
  return null;
}
