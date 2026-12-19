import { store, levelFromXp } from '../data/store.js';
import { drawTrend } from '../ui/charts.js';
import { $ } from '../ui/dom.js';

export function render(root) {
  const profile = store.getProfile();
  const { level, progress, toNext } = levelFromXp(store.getXp());
  const streak = store.streak();
  const scored = store.getSessions().filter((s) => s.summary).slice(0, 15).reverse();
  const last = scored[scored.length - 1];

  root.innerHTML = `
  <header class="hero">
    <div class="brand"><span class="logo">◢</span> קול סמכותי</div>
    <a class="gear" href="#settings">⚙︎</a>
  </header>
  <section class="card levelcard">
    <div class="lvl"><b>רמה ${level}</b><small>עוד ${toNext} XP לרמה הבאה</small></div>
    <div class="xpbar"><i style="width:${Math.round(progress * 100)}%"></i></div>
    <div class="row3">
      <div><b>🔥 ${streak}</b><small>ימים ברצף</small></div>
      <div><b>${last ? last.summary.authority : '—'}</b><small>ציון אחרון</small></div>
      <div><b>${store.getSessions().length}</b><small>אימונים</small></div>
    </div>
  </section>
  ${profile ? '' : `<a class="card banner" href="#calibrate"><b>🎙️ קודם כל: כיול קול (30 שניות)</b>
     <small>האפליקציה לומדת את הטון הטבעי שלך ואת "טביעת הקול" שלך, כדי לזהות אותך במצב שיחה.</small></a>`}
  <nav class="grid">
    <a class="tile primary" href="#practice"><span>📈</span><b>תרגול חופשי</b><small>גרף טון חי ומשוב</small></a>
    <a class="tile" href="#conversation"><span>🗣️</span><b>מצב שיחה</b><small>משוב בשיחה אמיתית</small></a>
    <a class="tile" href="#exercises"><span>🎯</span><b>תרגילים</b><small>זמזום, נשימה, מנגינה</small></a>
    <a class="tile" href="#history"><span>📊</span><b>התקדמות</b><small>היסטוריה והקלטות</small></a>
  </nav>
  ${scored.length >= 2 ? `<section class="card"><h3>מגמת סמכותיות</h3><canvas id="trend" class="trend"></canvas></section>` : ''}
  `;
  if (scored.length >= 2) requestAnimationFrame(() => drawTrend($('#trend'), scored.map((s) => s.summary.authority)));
}
