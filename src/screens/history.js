// Progress: trend chart, session list, session detail with recording playback.
import { store, loadAudio } from '../data/store.js';
import { drawTrend } from '../ui/charts.js';
import { $, header, esc, fmtDate, fmtTime, scoreClass } from '../ui/dom.js';
import { reportHtml, mountReport } from '../ui/report.js';

const ICON = { practice: '📈', conversation: '🗣️', exercise: '🎯' };

export function renderList(root) {
  const sessions = store.getSessions();
  const scored = sessions.filter((s) => s.summary).slice(0, 25).reverse();
  const stats = store.getExerciseStats();
  root.innerHTML = `${header('התקדמות')}
  ${scored.length >= 2 ? `<section class="card"><h3>ציון סמכותיות לאורך זמן</h3><canvas id="trend" class="trend"></canvas></section>` : ''}
  ${scored.length >= 4 ? subTrends(scored) : ''}
  <section class="card"><h3>שיאים בתרגילים</h3>
    ${Object.keys(stats).length ? Object.entries(stats).map(([id, s]) => `<div class="kv"><span>${esc(titleOf(id, sessions))}</span><b>${s.best}</b></div>`).join('') : '<p class="muted">עוד אין</p>'}
  </section>
  <div class="list">${sessions.length ? sessions.map((s) => {
    const score = s.summary ? s.summary.authority : s.score;
    const link = s.summary ? `href="#session/${s.id}"` : '';
    return `<a class="card row" ${link}>
      <span class="exicon">${ICON[s.type] || '•'}</span>
      <div><b>${esc(s.title)}</b><small>${fmtDate(s.date)}${s.duration ? ' · ' + fmtTime(s.duration) : ''}${s.audioId ? ' · 🎧' : ''}</small></div>
      <span class="pill ${scoreClass(score)}">${score}</span></a>`;
  }).join('') : '<p class="muted center">עוד אין אימונים. תתחיל בתרגול חופשי!</p>'}</div>`;
  if (scored.length >= 2) requestAnimationFrame(() => drawTrend($('#trend'), scored.map((s) => s.summary.authority)));
}

function titleOf(id, sessions) {
  const map = { hum: 'זמזום', breath: 'נשיפה', endings: 'סוף משפט יורד', melody: 'מנגינה', pace: 'קצב', pauses: 'הפסקות', talk: 'דיבור חופשי' };
  return map[id] || id;
}

function subTrends(scored) {
  const first = scored.slice(0, Math.ceil(scored.length / 2));
  const second = scored.slice(Math.ceil(scored.length / 2));
  const avg = (arr, f) => arr.reduce((a, s) => a + f(s), 0) / arr.length;
  const rows = [
    ['סיום יורד', (s) => s.summary.metrics.fall * 100, '%'],
    ['קצב (הברות/שנ׳)', (s) => s.summary.metrics.rate, ''],
    ['"אממ" לדקה', (s) => s.summary.metrics.fillersPerMin, ''],
  ];
  return `<section class="card"><h3>לפני ואחרי</h3>${rows.map(([l, f, u]) => {
    const a = avg(first, f), b = avg(second, f);
    return `<div class="kv"><span>${l}</span><b>${a.toFixed(1)}${u} ← ${b.toFixed(1)}${u}</b></div>`;
  }).join('')}<p class="muted small">ממוצע החצי הראשון של האימונים מול החצי השני</p></section>`;
}

export function renderSession(root, { id }, nav) {
  const s = store.getSession(id);
  if (!s) return nav('#history');
  let url = null;
  root.innerHTML = `${header(s.title, '#history')}
    <p class="center muted">${fmtDate(s.date)}${s.duration ? ' · ' + fmtTime(s.duration) : ''}</p>
    ${s.prompt ? `<section class="card"><small class="muted">נושא:</small> ${esc(s.prompt)}</section>` : ''}
    ${s.audioId ? '<section class="card"><h3>🎧 ההקלטה</h3><audio id="aud" controls></audio></section>' : ''}
    ${reportHtml(s.summary)}
    <div class="btnrow"><a class="big" href="#practice">עוד תרגול</a><button class="ghost danger" id="del">מחק</button></div>`;
  mountReport(root, s.phrases || []);
  if (s.audioId) {
    loadAudio(s.audioId).then((blob) => {
      if (blob && $('#aud')) { url = URL.createObjectURL(blob); $('#aud').src = url; }
    });
  }
  $('#del').onclick = () => {
    if (confirm('למחוק את האימון?')) { store.deleteSession(id); nav('#history'); }
  };
  return () => url && URL.revokeObjectURL(url);
}
