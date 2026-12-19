import { store } from '../data/store.js';
import { $, $$, header, toast } from '../ui/dom.js';
import { hapticCue } from '../native.js';
import { stToHz } from '../audio/dsp.js';

export function render(root, _p, nav) {
  const s = store.getSettings();
  const profile = store.getProfile();
  const hap = [
    ['rising', 'סוף משפט עולה (שני רטטים קצרים)'],
    ['fast', 'דיבור מהיר מדי (רטט ארוך)'],
    ['filler', '"אממ/אהה" (רטט קטן)'],
    ['trailing', 'קול שנחלש בסוף (שלושה רטטים)'],
  ];
  root.innerHTML = `${header('הגדרות')}
  <section class="card"><h3>רטט משוב</h3>
    ${hap.map(([k, l]) => `<div class="kv"><label class="switch"><input type="checkbox" data-h="${k}" ${s.haptics[k] ? 'checked' : ''}> ${l}</label>
      <button class="mini" data-try="${k}">נסה</button></div>`).join('')}
  </section>
  <section class="card"><h3>זיהוי הקול שלך במצב שיחה</h3>
    <input type="range" id="sens" min="0.6" max="1.6" step="0.05" value="${s.sensitivity}">
    <div class="kv small"><span>מחמיר (פחות טעויות "אני")</span><span>מקל (יותר משפטים נחשבים שלך)</span></div>
    ${profile ? `<p class="muted small">כיול מ-${new Date(profile.created).toLocaleDateString('he-IL')} · טון בית ${Math.round(profile.medHz)}Hz · טווח ${Math.round(stToHz(profile.p10St))}–${Math.round(stToHz(profile.p90St))}Hz</p>` : ''}
    <a class="ghost" href="#calibrate">${profile ? 'כיול מחדש' : 'כיול קול'}</a>
  </section>
  <a class="card banner" href="#mictest"><b>🎙️ בדיקת מיקרופון</b><small>תראה בדיוק מה האפליקציה שומעת</small></a>
  <section class="card"><h3>רגישות מיקרופון</h3>
    <input type="range" id="vad" min="6" max="16" step="1" value="${s.vadMargin}">
    <div class="kv small"><span>רגיש (חדר שקט)</span><span>פחות רגיש (רעש רקע)</span></div>
  </section>
  <section class="card"><button class="ghost danger" id="reset">מחק את כל הנתונים</button></section>
  <p class="center muted small">קול סמכותי · כל העיבוד נעשה על הטלפון</p>`;

  const save = () => store.setSettings(s);
  $$('[data-h]', root).forEach((c) => (c.onchange = () => { s.haptics[c.dataset.h] = c.checked; save(); }));
  $$('[data-try]', root).forEach((b) => (b.onclick = () => hapticCue(b.dataset.try)));
  $('#sens').oninput = (e) => { s.sensitivity = +e.target.value; save(); };
  $('#vad').oninput = (e) => { s.vadMargin = +e.target.value; save(); };
  $('#reset').onclick = () => {
    if (confirm('למחוק כיול, היסטוריה והקלטות?')) { store.resetAll(); toast('הנתונים נמחקו'); nav('#home'); }
  };
}
