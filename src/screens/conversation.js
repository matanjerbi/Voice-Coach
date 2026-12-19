// Conversation mode: listen during a real conversation, tell the user apart from others,
// give eyes-free haptic cues on the user's phrases only, then a review. No audio is stored.
import { startListening } from '../session.js';
import { classify, refineProfile } from '../analysis/speaker.js';
import { summarize, phraseCue } from '../analysis/score.js';
import { store, uid } from '../data/store.js';
import { $, $$, header, toast, fmtTime } from '../ui/dom.js';
import { reportHtml, mountReport, lightPhrase } from '../ui/report.js';
import { hapticCue, keepAwake } from '../native.js';
import { CUE_TEXT } from './practice.js';

export function render(root, _p, nav) {
  let profile = store.getProfile();
  const settings = store.getSettings();
  let session = null, timer = null;
  let all = []; // { phrase, isMe, conf }
  let lastBuzz = 0;

  if (!profile) {
    root.innerHTML = `${header('מצב שיחה')}
      <section class="card"><p>כדי לזהות אותך בתוך שיחה, האפליקציה צריכה להכיר קודם את הקול שלך.</p>
      <a class="big" href="#calibrate">🎙️ לכיול קול (30 שניות)</a></section>`;
    return;
  }

  root.innerHTML = `${header('מצב שיחה')}
  <section class="card">
    <p>תניח את הטלפון על השולחן, קרוב אליך יותר מאשר לבן השיח, ותדבר כרגיל.
    האפליקציה מזהה מתי <b>אתה</b> מדבר ונותנת לך משוב ברטט, בלי שתצטרך להסתכל.</p>
    <ul class="legendlist">
      <li><b>· ·</b> שני רטטים קצרים: המשפט נגמר בעלייה, כמו שאלה</li>
      <li><b>━</b> רטט ארוך: אתה מדבר מהר מדי</li>
      <li><b>·</b> רטט אחד קטן: "אממ/אהה"</li>
    </ul>
    <p class="muted small">🔒 שום שמע לא נשמר. מנותחים רק מדדים של המשפטים שלך, והקול של בן השיח לא נשמר בכלל.
    המסך יישאר דלוק אבל כהה.</p>
  </section>
  <button class="big" id="go">▶ התחל להאזין</button>
  <div id="dark" class="dark hidden">
    <div class="pulse"></div>
    <div class="dstat"><span id="dt">0:00</span> · אתה: <b id="dm">0</b> · אחרים: <b id="do">0</b></div>
    <div class="dcue" id="dc"></div>
    <button class="dstop" id="ds">■ סיים שיחה</button>
  </div>`;

  async function start() {
    try {
      session = await startListening({
        onPhrase: (p) => {
          const c = classify(p, profile, settings.sensitivity);
          all.push({ phrase: p, isMe: c.isMe, conf: c.confidence });
          $('#dm').textContent = all.filter((x) => x.isMe).length;
          $('#do').textContent = all.filter((x) => !x.isMe).length;
          if (!c.isMe) return;
          const mine = all.filter((x) => x.isMe).map((x) => x.phrase.rate);
          const cue = phraseCue(p, mine);
          if (cue) {
            $('#dc').textContent = CUE_TEXT[cue];
            const now = Date.now();
            if (settings.haptics[cue] && now - lastBuzz > 6000) {
              lastBuzz = now;
              hapticCue(cue);
            }
          } else if (p.ending === 'falling') $('#dc').textContent = CUE_TEXT.good;
        },
      });
    } catch (e) {
      toast(e.message, 4000);
      return;
    }
    keepAwake(true);
    $('#dark').classList.remove('hidden');
    document.body.classList.add('noscroll');
    const t0 = Date.now();
    timer = setInterval(() => ($('#dt').textContent = fmtTime((Date.now() - t0) / 1000)), 1000);
    $('#ds').onclick = stop;
  }

  async function stop() {
    clearInterval(timer);
    keepAwake(false);
    document.body.classList.remove('noscroll');
    const { duration } = await session.stop();
    session = null;
    review(duration);
  }

  function mineAndPauses() {
    const mine = all.filter((x) => x.isMe).map((x) => x.phrase);
    const pauses = [];
    for (let i = 1; i < all.length; i++) {
      if (all[i].isMe && all[i - 1].isMe) {
        const gap = all[i].phrase.start - all[i - 1].phrase.end;
        if (gap < 2.5) pauses.push(gap);
      }
    }
    return { mine, pauses };
  }

  function review(duration) {
    const changed = new Set();
    const draw = () => {
      const { mine, pauses } = mineAndPauses();
      const summary = summarize(mine, pauses, profile);
      root.innerHTML = `${header('סיכום שיחה')}
      <section class="card"><p>זוהו <b>${mine.length}</b> משפטים שלך ו-<b>${all.length - mine.length}</b> של אחרים.
      אם הזיהוי טעה, תלחץ על משפט כדי להחליף בין "אני" ל"אחר". ככה האפליקציה תלמד ותזהה טוב יותר בפעם הבאה.</p>
      <div class="timeline">${all.map((x, i) => `<button class="seg ${x.isMe ? 'me' : 'other'} ${changed.has(i) ? 'fixed' : ''}" data-i="${i}"
        style="flex:${Math.max(0.6, x.phrase.dur)}">${x.isMe ? 'אני' : 'אחר'}</button>`).join('')}</div></section>
      ${reportHtml(summary)}
      <div class="btnrow"><button class="big" id="save">💾 שמור${changed.size ? ' ושפר זיהוי' : ''}</button>
      <button class="ghost" id="drop">בטל</button></div>`;
      mountReport(root, mine);
      $$('.seg', root).forEach((b) => (b.onclick = () => {
        const i = +b.dataset.i;
        all[i].isMe = !all[i].isMe;
        changed.has(i) ? changed.delete(i) : changed.add(i);
        draw();
      }));
      $('#drop').onclick = () => nav('#home');
      $('#save').onclick = () => {
        if (changed.size) {
          const fixed = [...changed].map((i) => all[i]);
          profile = refineProfile(profile, fixed.filter((x) => x.isMe).map((x) => x.phrase), true);
          profile = refineProfile(profile, fixed.filter((x) => !x.isMe).map((x) => x.phrase), false);
          store.setProfile(profile);
        }
        if (!summary) return nav('#home');
        const id = uid();
        store.addSession({
          id, date: Date.now(), type: 'conversation', title: 'שיחה אמיתית', duration,
          summary, phrases: mine.map(lightPhrase),
        });
        toast(changed.size ? 'נשמר, והזיהוי עודכן' : 'נשמר');
        nav('#session/' + id);
      };
    };
    draw();
  }

  $('#go').onclick = start;
  return () => {
    clearInterval(timer);
    keepAwake(false);
    document.body.classList.remove('noscroll');
    session && session.stop();
  };
}
