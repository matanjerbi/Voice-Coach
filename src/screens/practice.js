// Free practice: live pitch graph, per-phrase cues, live score, optional recording.
import { startListening } from '../session.js';
import { LiveGraph } from '../ui/charts.js';
import { summarize, phraseCue } from '../analysis/score.js';
import { store, saveAudio, uid } from '../data/store.js';
import { $, header, toast, fmtTime } from '../ui/dom.js';
import { lightPhrase } from '../ui/report.js';
import { hzToSt } from '../audio/dsp.js';
import { hapticCue, keepAwake } from '../native.js';
import { MicMeter, micMeterHtml } from '../ui/micmeter.js';

export const CUE_TEXT = {
  rising: '↗ זה נשמע כמו שאלה. תוריד את הסוף',
  fast: '🐇 תאט קצת',
  filler: '"אממ"… עדיף לשתוק שנייה',
  trailing: 'הקול נחלש בסוף המשפט',
  good: '↘ מצוין, סוף החלטי',
};

export function zoneFor(profile) {
  if (!profile) return { center: hzToSt(120), band: null };
  const r = profile.p90St - profile.p10St;
  return { center: profile.medSt, band: [profile.p10St + 0.15 * r, profile.p10St + 0.5 * r] };
}

export function render(root, _p, nav) {
  const profile = store.getProfile();
  const settings = store.getSettings();
  let session = null, graph = null, timer = null;
  const phrases = [], pauses = [], rates = [];

  root.innerHTML = `${header('תרגול חופשי')}
  <section class="card">
    <p class="muted">תדבר על כל נושא או תקרא בקול. הקו הצהוב הוא הטון שלך,
    ${profile ? 'והפס הירוק הוא האזור הסמכותי שלך.' : 'ואחרי כיול קול יופיע גם האזור הסמכותי שלך.'}
    בסוף כל משפט יופיע חץ: ↘ ירוק הוא סוף החלטי, ↗ אדום נשמע כמו שאלה.</p>
  </section>
  ${micMeterHtml()}
  <canvas id="live" class="live"></canvas>
  <div class="cue" id="cue">&nbsp;</div>
  <div class="row3 livestats">
    <div><b id="tm">0:00</b><small>זמן</small></div>
    <div><b id="sc">—</b><small>ציון חי</small></div>
    <div><b id="ph">0</b><small>משפטים</small></div>
  </div>
  <label class="switch"><input type="checkbox" id="rec"> שמור הקלטה להאזנה אחר כך</label>
  <button class="big" id="go">▶ התחל</button>`;

  const zone = zoneFor(profile);
  graph = new LiveGraph($('#live'), { centerSt: zone.center, band: zone.band });
  graph.draw();
  const meter = new MicMeter($('#mm'));
  const cueEl = $('#cue');
  const showCue = (k) => {
    cueEl.textContent = CUE_TEXT[k];
    cueEl.className = 'cue ' + (k === 'good' ? 'good' : 'bad');
  };

  async function start() {
    try {
      session = await startListening({
        record: $('#rec').checked,
        onFrame: (fr) => { graph.push(fr); meter.frame(fr); },
        onPause: (s) => pauses.push(s),
        onPhrase: (p) => {
          phrases.push(p);
          rates.push(p.rate);
          graph.mark(p.end, p.ending);
          const cue = phraseCue(p, rates);
          if (cue) {
            showCue(cue);
            if (settings.haptics[cue]) hapticCue(cue);
          } else if (p.ending === 'falling') showCue('good');
          $('#ph').textContent = phrases.length;
          const s = summarize(phrases, pauses, profile);
          if (s) $('#sc').textContent = s.authority;
        },
      });
    } catch (e) {
      toast(e.message, 4000);
      return;
    }
    keepAwake(true);
    meter.on();
    graph.start();
    const t0 = Date.now();
    timer = setInterval(() => ($('#tm').textContent = fmtTime((Date.now() - t0) / 1000)), 500);
    $('#go').textContent = '■ סיים';
    $('#go').classList.add('stop');
    $('#rec').disabled = true;
  }

  async function stop() {
    clearInterval(timer);
    graph.stop();
    keepAwake(false);
    const { blob, duration } = await session.stop();
    session = null;
    const summary = summarize(phrases, pauses, profile);
    if (!summary) {
      toast('לא זוהה מספיק דיבור');
      nav('#home');
      return;
    }
    const id = uid();
    let audioId = null;
    if (blob && blob.size > 1000) {
      audioId = 'a' + id;
      await saveAudio(audioId, blob).catch(() => (audioId = null));
    }
    store.addSession({
      id, date: Date.now(), type: 'practice', title: 'תרגול חופשי', duration,
      summary, phrases: phrases.map(lightPhrase), audioId,
    });
    nav('#session/' + id);
  }

  $('#go').onclick = () => (session ? stop() : start());

  return () => {
    clearInterval(timer);
    graph && graph.stop();
    keepAwake(false);
    session && session.stop();
  };
}
