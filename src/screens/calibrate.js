// Voice calibration: learn the user's natural pitch range and voice fingerprint.
import { startListening } from '../session.js';
import { buildProfile } from '../analysis/speaker.js';
import { store } from '../data/store.js';
import { CALIBRATION_TEXT } from '../data/content.js';
import { $, header, toast, esc } from '../ui/dom.js';
import { stToHz } from '../audio/dsp.js';
import { keepAwake } from '../native.js';
import { MicMeter, micMeterHtml } from '../ui/micmeter.js';

const NEED = 15; // seconds of voiced speech

export function render(root, _p, nav) {
  let session = null, starting = false;
  const phrases = [];
  let voiced = 0, hop = 0, prevT = null;
  const hadProfile = !!store.getProfile();

  root.innerHTML = `${header('כיול קול')}
  <section class="card"><p class="muted">תשב בחדר שקט, תחזיק את הטלפון במרחק של כ-25 ס"מ ותקרא בקול את הטקסט, בטון הטבעי והרגוע שלך.
  ${hadProfile ? '<br><b>כיול חדש יחליף את הקודם.</b>' : ''}</p></section>
  ${micMeterHtml()}
  <section class="card readtext">${esc(CALIBRATION_TEXT)}</section>
  <div class="progress"><i id="pg"></i></div>
  <p class="center muted" id="st">נאסף 0 מתוך ${NEED} שניות קול</p>
  <button class="big" id="go">▶ התחל לקרוא</button>`;
  const meter = new MicMeter($('#mm'));

  async function start() {
    if (starting) return;
    starting = true;
    $('#go').textContent = 'פותח מיקרופון…';
    try {
      session = await startListening({
        onFrame: (fr) => {
          meter.frame(fr);
          if (prevT !== null) hop = fr.t - prevT;
          prevT = fr.t;
          if (fr.f0) {
            voiced += hop;
            $('#pg').style.width = Math.min(100, (voiced / NEED) * 100) + '%';
            $('#st').textContent = `נאסף ${Math.min(NEED, Math.round(voiced))} מתוך ${NEED} שניות קול`;
            if (voiced >= NEED) finish();
          }
        },
        onPhrase: (p) => phrases.push(p),
      });
    } catch (e) {
      starting = false;
      $('#go').textContent = '▶ התחל לקרוא';
      toast(e.message, 5000);
      return;
    }
    starting = false;
    meter.on();
    keepAwake(true);
    $('#go').textContent = '■ סיים';
    $('#go').classList.add('stop');
  }

  async function finish() {
    if (!session) return;
    const s = session;
    session = null;
    keepAwake(false);
    meter.off();
    await s.stop(); // flushes the last phrase
    if (voiced < 6 || !phrases.length) {
      toast(voiced < 1
        ? 'לא נקלט קול בכלל. תיכנס להגדרות ← בדיקת מיקרופון ותראה מה נקלט.'
        : `נאספו רק ${voiced.toFixed(0)} שניות קול. תקרא את כל הטקסט בקול רגיל ונסה שוב.`, 5000);
      return nav('#calibrate', true);
    }
    let profile;
    try {
      profile = buildProfile(phrases);
    } catch (e) {
      toast(e.message, 4000);
      return nav('#calibrate', true);
    }
    store.setProfile(profile);
    const r = profile.p90St - profile.p10St;
    const lo = Math.round(stToHz(profile.p10St + 0.15 * r)), hi = Math.round(stToHz(profile.p10St + 0.5 * r));
    root.innerHTML = `${header('הקול שלך')}
    <section class="card center"><div class="ring good" style="--p:100"><div><b dir="ltr">${Math.round(profile.medHz)}</b><small>Hz טון בית</small></div></div></section>
    <section class="card">
      <p>הטווח הטבעי שלך בדיבור: <b dir="ltr">${Math.round(stToHz(profile.p10St))}–${Math.round(stToHz(profile.p90St))} Hz</b></p>
      <p>האזור הסמכותי שלך: <b dir="ltr">${lo}–${hi} Hz</b>. זה החלק הנמוך-אמצעי של הטווח שלך, שבו הקול מלא ויציב בלי מאמץ.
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
