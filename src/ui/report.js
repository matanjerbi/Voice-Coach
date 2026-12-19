// Shared "authority report" view.
import { METRIC_LABELS } from '../analysis/score.js';
import { drawContours } from './charts.js';
import { esc, scoreClass } from './dom.js';

export function ring(score, label = 'סמכותיות') {
  return `<div class="ring ${scoreClass(score)}" style="--p:${score}">
    <div><b>${score}</b><small>${label}</small></div></div>`;
}

export function reportHtml(summary) {
  if (!summary) return '<p class="muted">לא זוהה מספיק דיבור לניתוח.</p>';
  const m = summary.metrics;
  const bars = Object.entries(summary.sub)
    .map(([k, v]) => `<div class="bar"><span>${METRIC_LABELS[k]}</span>
      <div class="track"><i class="${scoreClass(v)}" style="width:${Math.round(v)}%"></i></div><em>${Math.round(v)}</em></div>`)
    .join('');
  const pct = (x) => `${Math.round(x * 100)}%`;
  return `
  <section class="card center">${ring(summary.authority)}</section>
  <section class="card"><h3>פירוט</h3>${bars}</section>
  <section class="card"><h3>מה לשפר</h3><ul class="tips">${summary.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></section>
  <section class="card"><h3>מנגינת המשפטים</h3>
    <canvas class="contours"></canvas>
    <p class="legend"><span class="g">↘ ירידה</span> <span class="m">→ שטוח</span> <span class="r">↗ עלייה</span></p>
  </section>
  <section class="card stats">
    <div><b>${m.phrases}</b><small>משפטים</small></div>
    <div><b>${pct(m.fall)}</b><small>סיום יורד</small></div>
    <div><b>${pct(m.rise)}</b><small>סיום עולה</small></div>
    <div><b>${m.rate.toFixed(1)}</b><small>הברות/שנייה</small></div>
    <div><b>${m.range.toFixed(1)}</b><small>טווח מנגינה</small></div>
    <div><b>${Math.round(m.medHz)}Hz</b><small>טון ממוצע</small></div>
    <div><b>${m.fillersPerMin.toFixed(1)}</b><small>"אממ" לדקה</small></div>
    <div><b>${m.pausesPerMin.toFixed(1)}</b><small>הפסקות לדקה</small></div>
  </section>`;
}

export function mountReport(root, phrases) {
  const c = root.querySelector('canvas.contours');
  if (c) requestAnimationFrame(() => drawContours(c, phrases));
}

/** Strip heavy fields before saving phrases. */
export const lightPhrase = (p) => ({
  start: +p.start.toFixed(2), dur: +p.dur.toFixed(2), ending: p.ending, rate: p.rate,
  range: p.range, medHz: p.medHz, medSt: p.medSt, syll: p.syll, fillers: p.fillers,
  trailing: p.trailing, delta: p.delta, contour: p.contour,
});
