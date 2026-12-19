// Voice calibration: learn the user's natural pitch range and voice fingerprint.
import { startListening } from '../session.js';
import { buildProfile } from '../analysis/speaker.js';
import { store } from '../data/store.js';
import { CALIBRATION_TEXT } from '../data/content.js';
import { $, header, toast, esc } from '../ui/dom.js';
import { stToHz } from '../audio/dsp.js';
import { keepAwake } from '../native.js';

const NEED = 22; // seconds of speech

export function render(root, _p, nav) {
  let session = null;
  const phrases = [];
  let speech = 0;
  const hadProfile = !!store.getProfile();

  root.innerHTML = `${header('כיול קול')}
  <section class="card"><p class="muted">תשב בחדר שקט, תחזיק את הטלפון במרחק של כ-25 ס"מ ותקרא בקול את הטקסט, בטון הטבעי והרגוע שלך.
  ${hadProfile ? '<br><b>כיול חדש יחליף את הקודם.</b>' : ''}</p></section>
  <section class="card readtext">${esc(CALIBRATION_TEXT)}</section>
  <div class="progress"><i id="pg"></i></div>
  <p class="center muted" id="st">0 / ${NEED} שניות דיבור</p>
  <button class="big" id="go">▶ התחל לקרוא</button>`;

  async function start() {
    try {
      session = await startListening({
        onPhrase: (p) => {
          phrases.push(p);
          speech += p.dur;
          $('#pg').style.width = Math.min(100, (speech / NEED) * 100) + '%';
          $('#st').textContent = `${Math.round(speech)} / ${NEED} שניות דיבור`;
          if (speech >= NEED) finish();
        },
      });
    } catch (e) {
      toast(e.message, 4000);
      return;
    }
    keepAwake(true);
    $('#go').textContent = '■ סיים';
    $('#go').classList.add('stop');
  }

  async function finish() {
    if (!session) return;
    const s = session;
    session = null;
    keepAwake(false);
    await s.stop();
    if (speech < 12) {
      toast('לא נאסף מספיק דיבור. נסה שוב ותקרא את כל הטקסט.', 3500);
      return nav('#home');
    }
    let profile;
    try {
      profile = buildProfile(phrases);
    } catch (e) {
      toast(e.message, 3500);
      return nav('#home');
    }
    store.setProfile(profile);
    const r = profile.p90St - profile.p10St;
    const lo = Math.round(stToHz(profile.p10St + 0.15 * r)), hi = Math.round(stToHz(profile.p10St + 0.5 * r));
    root.innerHTML = `${header('הקול שלך')}
    <section class="card center"><div class="ring good" style="--p:100"><div><b>${Math.round(profile.medHz)}</b><small>Hz טון בית</small></div></div></section>
    <section class="card">
      <p>הטווח הטבעי שלך בדיבור: <b>${Math.round(stToHz(profile.p10St))}–${Math.round(stToHz(profile.p90St))} Hz</b></p>
      <p>האזור הסמכותי שלך: <b>${lo}–${hi} Hz</b>. זה החלק הנמוך-אמצעי של הטווח שלך, שבו הקול מלא ויציב בלי מאמץ.
      בתרגול הוא יופיע כפס ירוק.</p>
      <p class="muted small">"טביעת הקול" נשמרה, ומצב שיחה יזהה אותך לפיה. אם הזיהוי טועה, אפשר לתקן אחרי שיחה והוא ישתפר.</p>
    </section>
    <div class="btnrow"><a class="big" href="#practice">לתרגול</a><a class="ghost" href="#conversation">למצב שיחה</a></div>`;
  }

  $('#go').onclick = () => (session ? finish() : start());
  return () => {
    keepAwake(false);
    session && session.stop();
  };
}
