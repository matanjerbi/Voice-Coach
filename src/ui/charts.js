// Canvas charts: live pitch graph, phrase contours, trend line, melody comparison.
import { hzToSt, stToHz } from '../audio/dsp.js';

const C = {
  grid: 'rgba(255,255,255,0.07)', text: 'rgba(255,255,255,0.45)', line: '#f5b942',
  good: '#3ddc97', bad: '#ff6b6b', mid: '#8ea0c0', band: 'rgba(61,220,151,0.10)', user: '#6cb6ff',
};

export function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  const w = Math.max(10, r.width), h = Math.max(10, r.height);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function arrow(ctx, x, y, dir, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = 'bold 18px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(dir === 'falling' ? '↘' : dir === 'rising' ? '↗' : '→', x, y);
  ctx.restore();
}

export const endingColor = (e) => (e === 'falling' ? C.good : e === 'rising' ? C.bad : C.mid);

/** Scrolling pitch graph of the last few seconds. */
export class LiveGraph {
  constructor(canvas, { windowSec = 6, centerSt = hzToSt(120), band = null } = {}) {
    this.canvas = canvas;
    this.windowSec = windowSec;
    this.centerSt = centerSt;
    this.band = band; // [loSt, hiSt]
    this.points = [];
    this.marks = [];
    this.now = 0;
    this.running = false;
  }
  push(fr) {
    this.now = fr.t;
    this.points.push({ t: fr.t, st: fr.f0 ? hzToSt(fr.f0) : null, speech: fr.speech });
    const cut = this.now - this.windowSec - 0.5;
    while (this.points.length && this.points[0].t < cut) this.points.shift();
    while (this.marks.length && this.marks[0].t < cut) this.marks.shift();
  }
  mark(t, ending, isMe = true) {
    this.marks.push({ t, ending, isMe });
  }
  start() {
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.draw();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  stop() { this.running = false; }
  draw() {
    const { ctx, w, h } = setupCanvas(this.canvas);
    const span = 24;
    const top = this.centerSt + span / 2;
    const y = (st) => ((top - st) / span) * h;
    const x = (t) => w - ((this.now - t) / this.windowSec) * w;
    if (this.band) {
      ctx.fillStyle = C.band;
      ctx.fillRect(0, y(this.band[1]), w, y(this.band[0]) - y(this.band[1]));
    }
    ctx.strokeStyle = C.grid;
    ctx.fillStyle = C.text;
    ctx.font = '11px system-ui';
    for (let s = Math.ceil(top - span); s <= top; s += 4) {
      ctx.beginPath(); ctx.moveTo(0, y(s)); ctx.lineTo(w, y(s)); ctx.stroke();
      ctx.fillText(`${Math.round(stToHz(s))}Hz`, 4, y(s) - 3);
    }
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.strokeStyle = C.line;
    ctx.beginPath();
    let prev = null;
    for (const p of this.points) {
      if (p.st === null) { prev = null; continue; }
      const px = x(p.t), py = y(p.st);
      if (prev && p.t - prev.t < 0.08) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
      prev = p;
    }
    ctx.stroke();
    for (const m of this.marks) {
      const pts = this.points.filter((p) => p.st !== null && p.t <= m.t + 0.05);
      const last = pts[pts.length - 1];
      if (last) arrow(ctx, x(m.t), Math.max(16, y(last.st) - 12), m.ending, m.isMe ? endingColor(m.ending) : C.text);
    }
  }
}

/** Phrase contours laid side by side, ending segment colored. */
export function drawContours(canvas, phrases) {
  const { ctx, w, h } = setupCanvas(canvas);
  const ps = phrases.filter((p) => p.contour && p.contour.length > 1);
  if (!ps.length) return;
  const all = ps.flatMap((p) => p.contour.map((c) => c[1]));
  const lo = Math.min(...all) - 1, hi = Math.max(...all) + 1;
  const gap = 0.25;
  const total = ps.reduce((a, p) => a + p.dur + gap, 0);
  const sx = (w - 8) / total;
  const y = (st) => h - 8 - ((st - lo) / (hi - lo)) * (h - 24);
  let off = 4;
  ctx.lineWidth = 2.5;
  for (const p of ps) {
    const col = endingColor(p.ending);
    ctx.strokeStyle = 'rgba(245,185,66,0.85)';
    ctx.beginPath();
    p.contour.forEach(([t, st], i) => {
      const px = off + t * sx;
      i ? ctx.lineTo(px, y(st)) : ctx.moveTo(px, y(st));
    });
    ctx.stroke();
    const tail = p.contour.slice(-Math.max(2, Math.ceil(p.contour.length * 0.2)));
    ctx.strokeStyle = col;
    ctx.beginPath();
    tail.forEach(([t, st], i) => (i ? ctx.lineTo(off + t * sx, y(st)) : ctx.moveTo(off + t * sx, y(st))));
    ctx.stroke();
    off += (p.dur + gap) * sx;
  }
}

/** Simple trend line of numbers 0..100. */
export function drawTrend(canvas, values) {
  const { ctx, w, h } = setupCanvas(canvas);
  ctx.strokeStyle = C.grid;
  ctx.fillStyle = C.text;
  ctx.font = '11px system-ui';
  for (const v of [25, 50, 75, 100]) {
    const yy = h - 6 - (v / 100) * (h - 18);
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(w, yy); ctx.stroke();
    ctx.fillText(v, 2, yy - 2);
  }
  if (values.length < 2) return;
  const x = (i) => 24 + (i / (values.length - 1)) * (w - 32);
  const y = (v) => h - 6 - (v / 100) * (h - 18);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, 'rgba(245,185,66,0.35)');
  grad.addColorStop(1, 'rgba(245,185,66,0)');
  ctx.beginPath();
  values.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
  ctx.lineTo(x(values.length - 1), h); ctx.lineTo(x(0), h); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();
  ctx.strokeStyle = C.line; ctx.lineWidth = 2.5;
  ctx.beginPath();
  values.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
  ctx.stroke();
  values.forEach((v, i) => { ctx.fillStyle = C.line; ctx.beginPath(); ctx.arc(x(i), y(v), 3, 0, 7); ctx.fill(); });
}

/** Target melody (dashed) vs user's (solid); both [[t 0..1, st rel]]. */
export function drawMelody(canvas, target, user) {
  const { ctx, w, h } = setupCanvas(canvas);
  const y = (st) => h / 2 - (st / 12) * h;
  ctx.strokeStyle = C.grid;
  ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
  const path = (pts, color, dash) => {
    ctx.setLineDash(dash);
    ctx.strokeStyle = color; ctx.lineWidth = 3;
    ctx.beginPath();
    pts.forEach(([t, st], i) => (i ? ctx.lineTo(12 + t * (w - 24), y(st)) : ctx.moveTo(12 + t * (w - 24), y(st))));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  path(target, 'rgba(245,185,66,0.9)', [8, 6]);
  if (user && user.length > 1) path(user, C.user, []);
}

/** Horizontal meter with target zone (for pace). */
export function drawMeter(canvas, value, { min, max, lo, hi, label }) {
  const { ctx, w, h } = setupCanvas(canvas);
  const x = (v) => ((Math.max(min, Math.min(max, v)) - min) / (max - min)) * w;
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(0, h / 2 - 8, w, 16);
  ctx.fillStyle = 'rgba(61,220,151,0.35)';
  ctx.fillRect(x(lo), h / 2 - 8, x(hi) - x(lo), 16);
  if (value != null) {
    const ok = value >= lo && value <= hi;
    ctx.fillStyle = ok ? C.good : C.bad;
    ctx.beginPath(); ctx.arc(x(value), h / 2, 11, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(label ?? value.toFixed(1), x(value), h / 2 - 16);
  }
}

/**
 * Live melody view: target (dashed, stretched over the sentence) + the user's pitch so far.
 * pts: [[sec, stRel]], scale: seconds mapped to full width, cursor: current sec (or null).
 */
export function drawMelodyLive(canvas, target, pts, scale, cursor) {
  const { ctx, w, h } = setupCanvas(canvas);
  const y = (st) => h / 2 - (st / 12) * h;
  const X = (frac) => 12 + frac * (w - 24);
  ctx.strokeStyle = C.grid;
  ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
  ctx.setLineDash([8, 6]);
  ctx.strokeStyle = 'rgba(245,185,66,0.9)'; ctx.lineWidth = 3;
  ctx.beginPath();
  target.forEach(([t, st], i) => (i ? ctx.lineTo(X(t), y(st)) : ctx.moveTo(X(t), y(st))));
  ctx.stroke();
  ctx.setLineDash([]);
  if (cursor != null) {
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X(cursor / scale), 0); ctx.lineTo(X(cursor / scale), h); ctx.stroke();
  }
  ctx.strokeStyle = C.user; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
  ctx.beginPath();
  let prev = null;
  for (const [t, st] of pts) {
    const px = X(t / scale), py = y(Math.max(-6, Math.min(6, st)));
    if (prev !== null && t - prev < 0.12) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    prev = t;
  }
  ctx.stroke();
  const last = pts[pts.length - 1];
  if (last) {
    ctx.fillStyle = C.user;
    ctx.beginPath(); ctx.arc(X(last[0] / scale), y(Math.max(-6, Math.min(6, last[1]))), 6, 0, 7); ctx.fill();
  }
}
