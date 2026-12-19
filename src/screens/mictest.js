// Microphone diagnostics: shows exactly what the app receives.
import { startListening } from '../session.js';
import { $, header, toast } from '../ui/dom.js';
import { MicMeter, micMeterHtml } from '../ui/micmeter.js';

export function render(root) {
  let session = null;
  let n = 0, speechN = 0, voicedN = 0, phrases = 0, last = null, maxDb = -200;
  root.innerHTML = `${header('בדיקת מיקרופון', '#settings')}
  <section class="card"><p class="muted">תלחץ התחל ותדבר כמה משפטים. הנתונים יראו אם האפליקציה מקבלת קול, אם היא מזהה דיבור ואם היא מזהה את הטון שלך.</p></section>
  ${micMeterHtml()}
  <section class="card diag" id="dg">—</section>
  <button class="big" id="go">▶ התחל</button>`;
  const meter = new MicMeter($('#mm'));
  let raf = false;
  const paint = () => {
    raf = false;
    const pct = (x) => (n ? Math.round((x / n) * 100) : 0);
    $('#dg').innerHTML = `
      <div class="kv"><span>פריימים שהתקבלו</span><b dir="ltr">${n}</b></div>
      <div class="kv"><span>עוצמה נוכחית</span><b dir="ltr">${last ? last.db.toFixed(1) : '—'} dB</b></div>
      <div class="kv"><span>רעש רקע</span><b dir="ltr">${last ? last.floor.toFixed(1) : '—'} dB</b></div>
      <div class="kv"><span>הכי חזק שנקלט</span><b dir="ltr">${maxDb > -199 ? maxDb.toFixed(1) : '—'} dB</b></div>
      <div class="kv"><span>זוהה כדיבור</span><b dir="ltr">${pct(speechN)}%</b></div>
      <div class="kv"><span>טון זוהה</span><b dir="ltr">${pct(voicedN)}%</b></div>
      <div class="kv"><span>טון נוכחי</span><b dir="ltr">${last && last.f0 ? Math.round(last.f0) + ' Hz' : '—'}</b></div>
      <div class="kv"><span>משפטים שזוהו</span><b dir="ltr">${phrases}</b></div>`;
  };
  $('#go').onclick = async () => {
    if (session) {
      await session.stop();
      session = null;
      meter.off();
      $('#go').textContent = '▶ התחל';
      $('#go').classList.remove('stop');
      return;
    }
    try {
      session = await startListening({
        onFrame: (fr) => {
          n++;
          if (fr.speech) speechN++;
          if (fr.f0) voicedN++;
          maxDb = Math.max(maxDb, fr.db);
          last = fr;
          meter.frame(fr);
          if (!raf) { raf = true; requestAnimationFrame(paint); }
        },
        onPhrase: () => phrases++,
      });
    } catch (e) {
      toast(e.message, 5000);
      return;
    }
    meter.on();
    $('#go').textContent = '■ עצור';
    $('#go').classList.add('stop');
  };
  return () => session && session.stop();
}
