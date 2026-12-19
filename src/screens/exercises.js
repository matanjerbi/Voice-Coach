// Guided exercises: list + a runner per exercise kind.
import { EXERCISES, ENDING_SENTENCES, PACE_TEXTS, PAUSE_TEXTS, MELODY_ITEMS, TALK_PROMPTS, pick } from '../data/content.js';
import { store, uid } from '../data/store.js';
import { startListening } from '../session.js';
import { LiveGraph, drawContours, drawMelody, drawMeter, drawMelodyLive } from '../ui/charts.js';
import { playMelody } from '../audio/tone.js';
import { summarize } from '../analysis/score.js';
import { hzToSt, mean, clamp, median } from '../audio/dsp.js';
import { $, header, toast, esc, rich, fmtTime } from '../ui/dom.js';
import { lightPhrase, ring } from '../ui/report.js';
import { keepAwake, tap } from '../native.js';
import { zoneFor } from './practice.js';
import { userContour, melodyScore, targetAt, expectedDur } from '../analysis/melody.js';
import { MicMeter, micMeterHtml } from '../ui/micmeter.js';

const stars = (score) => (score >= 90 ? 3 : score >= 75 ? 2 : score >= 60 ? 1 : 0);
const starStr = (n) => '★'.repeat(n) + '☆'.repeat(3 - n);
const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);

export function renderList(root) {
  const stats = store.getExerciseStats();
  root.innerHTML = `${header('תרגילים')}
  <div class="list">${EXERCISES.map((e) => {
    const s = stats[e.id];
    return `<a class="card ex" href="#ex/${e.id}">
      <span class="exicon">${e.icon}</span>
      <div><b>${esc(e.title)}</b><small>${esc(e.desc)}</small></div>
      <span class="stars">${s ? starStr(stars(s.best)) : '☆☆☆'}</span></a>`;
  }).join('')}</div>`;
}

export function renderRunner(root, { id }, nav) {
  const ex = EXERCISES.find((e) => e.id === id);
  if (!ex) return nav('#exercises');
  const ctx = { root, ex, nav, session: null, cleanup: [], done: false };
  root.innerHTML = `${header(ex.title, '#exercises')}
    <section class="card"><p>${esc(ex.desc)}</p></section>
    ${micMeterHtml()}
    <div id="area"></div>`;
  ctx.meter = new MicMeter($('#mm', root));
  RUNNERS[ex.kind](ctx, $('#area', root));
  return () => {
    ctx.done = true;
    keepAwake(false);
    ctx.cleanup.forEach((f) => f());
    ctx.session && ctx.session.stop();
  };
}

/** Open the mic; every runner gets the live "hearing you" meter for free. */
async function listen(ctx, handlers) {
  const userFrame = handlers.onFrame;
  try {
    ctx.session = await startListening({
      ...handlers,
      onFrame: (fr) => {
        ctx.meter.frame(fr);
        userFrame && userFrame(fr);
      },
    });
    ctx.meter.on();
    keepAwake(true);
    return true;
  } catch (e) {
    toast(e.message, 5000);
    return false;
  }
}

async function finish(ctx, score, detailHtml = '', extra = {}) {
  if (ctx.done) return;
  ctx.done = true;
  if (ctx.session) {
    const s = ctx.session;
    ctx.session = null;
    await s.stop();
  }
  ctx.meter.off();
  keepAwake(false);
  score = Math.round(clamp(score, 0, 100));
  const prev = store.getExerciseStats()[ctx.ex.id]?.best ?? 0;
  store.recordExercise(ctx.ex.id, score);
  const sid = uid();
  store.addSession({ id: sid, date: Date.now(), type: 'exercise', title: ctx.ex.title, score, ...extra });
  const area = $('#area', ctx.root);
  if (!area) return;
  area.innerHTML = `
    <section class="card center">${ring(score, 'ציון')}
      <div class="bigstars">${starStr(stars(score))}</div>
      ${score > prev && prev > 0 ? '<p class="good">🏆 שיא אישי חדש!</p>' : ''}
    </section>
    ${detailHtml}
    <div class="btnrow">
      ${extra.summary ? `<a class="big" href="#session/${sid}">ניתוח מלא</a>` : `<button class="big" id="again">↻ שוב</button>`}
      <a class="ghost" href="#exercises">לתרגילים</a>
    </div>`;
  const again = $('#again', area);
  if (again) again.onclick = () => ctx.nav('#ex/' + ctx.ex.id, true);
}

/** Leave without a score when nothing was recorded. */
async function abort(ctx, msg) {
  ctx.done = true;
  if (ctx.session) { const s = ctx.session; ctx.session = null; await s.stop(); }
  ctx.meter.off();
  keepAwake(false);
  if (msg) toast(msg, 4000);
  ctx.nav('#exercises');
}

/** Detect "user finished speaking": silence for `sec` after at least one phrase. */
function silenceWatcher(sec, cb) {
  let lastSpeech = 0, armed = false;
  return {
    frame(fr) {
      if (fr.speech) lastSpeech = fr.t;
      if (armed && fr.t - lastSpeech > sec) {
        armed = false;
        cb();
      }
    },
    arm() { armed = true; },
    disarm() { armed = false; },
  };
}

// ---------------------------------------------------------------------------
const RUNNERS = {
  // Steady humming inside the low comfortable band.
  hum(ctx, area) {
    const profile = store.getProfile();
    const center = profile ? profile.medSt - 2 : hzToSt(105);
    const band = [center - 2.5, center + 2.5];
    const { reps, seconds } = ctx.ex;
    area.innerHTML = `
      <canvas id="live" class="live"></canvas>
      <div class="bigcount" id="cnt">${seconds}</div>
      <p class="center" id="msg">תכניס את הקו הצהוב לפס הירוק ותחזיק אותו שם</p>
      <div class="dots" id="dots">${'<i></i>'.repeat(reps)}</div>
      <button class="big" id="go">▶ התחל</button>`;
    const graph = new LiveGraph($('#live'), { centerSt: center, band, windowSec: 5 });
    graph.draw();
    ctx.cleanup.push(() => graph.stop());
    let rep = 0, state = 'wait', repFrames = [], repStart = 0, restUntil = 0;
    const scores = [];
    const end = () => {
      graph.stop();
      if (!scores.length) return abort(ctx, 'לא נקלט זמזום. נסה לזמזם קצת יותר חזק.');
      finish(ctx, (scores.reduce((a, b) => a + b, 0)) / reps,
        `<section class="card"><p>${scores.map((s, i) => `חזרה ${i + 1}: <b>${Math.round(s)}</b>`).join(' · ')}</p>
        <p class="muted small">ציון גבוה = הרבה זמן בתוך האזור הנמוך, בטון יציב.</p></section>`);
    };
    $('#go').onclick = async () => {
      if (ctx.session) return end();
      if (!(await listen(ctx, { onFrame }))) return;
      $('#go').textContent = '■ סיים';
      $('#go').classList.add('stop');
      graph.start();
    };
    function onFrame(fr) {
      graph.push(fr);
      if (state === 'wait' && fr.f0 && fr.t > restUntil) {
        state = 'hum'; repStart = fr.t; repFrames = [];
        $('#msg').textContent = 'תחזיק… יציב ונמוך';
      }
      if (state === 'hum') {
        repFrames.push(fr);
        const left = seconds - (fr.t - repStart);
        $('#cnt').textContent = Math.max(0, Math.ceil(left));
        if (left <= 0) {
          const sts = repFrames.filter((f) => f.f0).map((f) => hzToSt(f.f0));
          const inBand = sts.filter((s) => s >= band[0] && s <= band[1]).length / repFrames.length;
          const sd = Math.sqrt(mean(sts.map((s) => (s - mean(sts)) ** 2)));
          const sc = clamp(inBand * 100 * (sd < 1 ? 1 : clamp(1.5 - sd / 2, 0.4, 1)), 0, 100);
          scores.push(sc);
          $('#dots').children[rep].className = sc >= 70 ? 'ok' : 'meh';
          rep++;
          tap();
          if (rep >= reps) { state = 'done'; end(); }
          else {
            state = 'wait'; restUntil = fr.t + 1.5;
            $('#msg').textContent = 'נשום… ושוב';
            $('#cnt').textContent = seconds;
          }
        }
      }
    }
  },

  // Long steady "sss" exhale.
  breath(ctx, area) {
    const st = store.getExerciseStats()[ctx.ex.id];
    const level = st?.level ?? 0;
    const target = ctx.ex.levels[level];
    area.innerHTML = `
      <p class="center">שלב ${level + 1}: יעד <b>${target}</b> שניות</p>
      <div class="bigcount" id="cnt">0.0</div>
      <div class="progress"><i id="pg"></i></div>
      <p class="center muted" id="msg">תלחץ התחל, תשאף עמוק מהבטן ותתחיל "ססססס"</p>
      <button class="big" id="go">▶ התחל</button>`;
    let floor = null, runStart = null, lastNoise = 0, best = 0, frames = 0;
    const judge = () => {
      if (best < 1) return abort(ctx, 'לא נקלטה נשיפה. תחזיק את הטלפון קרוב יותר לפה ותגיד "ססס" חזק יותר.');
      const score = Math.min(100, (best / target) * 100);
      let msg = `החזקת <b>${best.toFixed(1)}</b> שניות.`;
      if (best >= target && level < ctx.ex.levels.length - 1) {
        store.setExerciseLevel(ctx.ex.id, level + 1);
        msg += ` 🎉 עלית לשלב ${level + 2} (${ctx.ex.levels[level + 1]} שניות)!`;
      }
      finish(ctx, score, `<section class="card"><p>${msg}</p><p class="muted small">שליטה בנשיפה היא הבסיס לקול יציב שלא נחלש בסוף משפט.</p></section>`);
    };
    $('#go').onclick = async () => {
      if (ctx.session) return judge();
      if (!(await listen(ctx, { vadMargin: 6, onFrame }))) return;
      $('#go').textContent = '■ סיים';
      $('#go').classList.add('stop');
    };
    function onFrame(fr) {
      if (ctx.done) return;
      frames++;
      // learn the room's noise from the first ~0.4 s, then freeze it
      if (frames <= 20) { floor = floor === null ? fr.dbFull : Math.min(floor, fr.dbFull); return; }
      const noisy = fr.dbFull > floor + 6;
      if (noisy) {
        if (runStart === null) { runStart = fr.t; $('#msg').textContent = 'תמשיך… אחיד ושקט'; }
        lastNoise = fr.t;
      }
      if (runStart !== null) {
        const dur = lastNoise - runStart;
        best = Math.max(best, dur);
        $('#cnt').textContent = dur.toFixed(1);
        $('#pg').style.width = Math.min(100, (dur / target) * 100) + '%';
        if (fr.t - lastNoise > 0.4) {
          runStart = null;
          if (best >= 2) judge();
        }
      }
    }
  },

  // Statements that must end with a fall.
  endings(ctx, area) {
    const items = shuffle(ENDING_SENTENCES).slice(0, ctx.ex.count);
    let i = 0, cur = [], busy = false;
    const results = [];
    area.innerHTML = `
      <div class="dots" id="dots">${'<i></i>'.repeat(items.length)}</div>
      <section class="card sentence" id="sent">${esc(items[0])}</section>
      <canvas id="cv" class="contours"></canvas>
      <p class="center" id="fb">תלחץ התחל ותקרא את המשפט</p>
      <button class="big" id="go">▶ התחל</button>
      <div class="btnrow hidden" id="ctl"><button class="big" id="next">הבא ←</button><button class="ghost" id="stopx">סיים עכשיו</button></div>`;
    const watcher = silenceWatcher(1.2, () => evaluate());
    $('#go').onclick = async () => {
      if (!(await listen(ctx, {
        onFrame: (fr) => watcher.frame(fr),
        onPhrase: (p) => { cur.push(p); watcher.arm(); drawContours($('#cv'), cur); },
      }))) return;
      $('#go').classList.add('hidden');
      $('#ctl').classList.remove('hidden');
      $('#fb').textContent = 'קרא בקול…';
    };
    $('#next').onclick = () => { ctx.session && ctx.session.flush(); setTimeout(() => evaluate(true), 30); };
    $('#stopx').onclick = () => done();
    const done = () => {
      if (!results.length) return abort(ctx);
      finish(ctx, mean(results.map((r) => r.sc)), `<section class="card"><ul class="reslist">${results.map((r) =>
        `<li><span class="${r.ending === 'falling' ? 'good' : r.ending === 'rising' ? 'bad' : 'mid'}">${r.ending === 'falling' ? '↘' : r.ending === 'rising' ? '↗' : r.ending === 'flat' ? '→' : '–'}</span> ${esc(r.text)}</li>`).join('')}</ul></section>`);
    };
    function evaluate(manual = false) {
      if (busy || ctx.done) return;
      if (!cur.length) {
        if (!manual) return;
        // nothing caught for this sentence: skip it
        results.push({ text: items[i], ending: 'none', sc: 0 });
        $('#dots').children[i].className = 'bad';
        $('#fb').innerHTML = '<span class="mid">לא קלטתי את המשפט, דילגתי. נסה לדבר קצת יותר חזק.</span>';
        return advance();
      }
      watcher.disarm();
      const last = cur[cur.length - 1];
      const sc = last.ending === 'falling' ? 100 : last.ending === 'flat' ? 50 : 0;
      results.push({ text: items[i], ending: last.ending, sc });
      $('#dots').children[i].className = sc === 100 ? 'ok' : sc ? 'meh' : 'bad';
      $('#fb').innerHTML = last.ending === 'falling'
        ? `<span class="good">↘ מצוין! ירדת ${Math.abs(last.delta).toFixed(1)} חצאי טונים</span>`
        : last.ending === 'rising'
          ? '<span class="bad">↗ זה נשמע כמו שאלה. תוריד את המילה האחרונה</span>'
          : '<span class="mid">→ שטוח. תוריד עוד את המילה האחרונה</span>';
      tap();
      advance();
    }
    function advance() {
      busy = true;
      setTimeout(() => {
        if (!area.isConnected || ctx.done) return;
        i++; cur = []; busy = false;
        if (i >= items.length) return done();
        $('#sent').textContent = items[i];
        $('#fb').textContent = 'המשפט הבא…';
        drawContours($('#cv'), []);
      }, 1500);
    }
  },

  // Imitate a target melody contour, with live pitch drawn over the target.
  melody(ctx, area) {
    const items = MELODY_ITEMS;
    const profile = store.getProfile();
    let i = 0, cur = [], busy = false;
    const scores = [];
    // live state for the current sentence
    let live = [], t0 = null, refSt = profile ? profile.medSt : null, warm = [], lastVoiced = 0;
    let muteUntil = 0, raf = false;
    area.innerHTML = `
      <div class="dots" id="dots">${'<i></i>'.repeat(items.length)}</div>
      <section class="card sentence" id="sent"></section>
      <p class="center muted" id="hint"></p>
      <button class="ghost" id="play">🔊 שמע איך זה צריך להישמע</button>
      <canvas id="cv" class="melody"></canvas>
      <p class="legend center"><span class="y">- - - יעד</span> <span class="b">━ אתה (בזמן אמת)</span></p>
      <div class="livehint" id="lh">&nbsp;</div>
      <p class="center" id="fb">&nbsp;</p>
      <button class="big" id="go">▶ התחל</button>
      <div class="btnrow hidden" id="ctl"><button class="big" id="next">בדוק ←</button><button class="ghost" id="stopx">סיים עכשיו</button></div>`;
    const cv = $('#cv');
    const exp = () => expectedDur(items[i]);
    const redraw = () => {
      if (raf) return;
      raf = true;
      requestAnimationFrame(() => {
        raf = false;
        if (busy) return;
        const el = live.length ? live[live.length - 1][0] : 0;
        drawMelodyLive(cv, items[i].target, live, Math.max(exp(), el + 0.15), t0 === null ? null : el);
      });
    };
    const resetLive = () => { live = []; t0 = null; $('#lh').innerHTML = '&nbsp;'; };
    const show = () => {
      $('#sent').innerHTML = rich(items[i].text);
      $('#hint').textContent = items[i].hint;
      resetLive();
      requestAnimationFrame(() => drawMelodyLive(cv, items[i].target, [], exp(), null));
    };
    show();
    $('#play').onclick = () => {
      const ref = refSt ?? hzToSt(120);
      const d = playMelody(items[i].target, ref, exp());
      muteUntil = performance.now() + (d + 0.4) * 1000;
      cur = []; resetLive();
    };
    const watcher = silenceWatcher(1.2, () => evaluate());

    function onFrame(fr) {
      if (performance.now() < muteUntil || busy) return;
      watcher.frame(fr);
      if (!fr.f0) return;
      const st = hzToSt(fr.f0);
      if (refSt === null) {           // no calibration: learn a reference from the first voiced frames
        warm.push(st);
        if (warm.length < 15) return;
        refSt = median(warm);
      }
      if (t0 === null) t0 = fr.t;
      // a long silence before speaking again = new attempt at the same sentence
      if (live.length && fr.t - lastVoiced > 1.0 && !cur.length) { live = []; t0 = fr.t; }
      lastVoiced = fr.t;
      const el = fr.t - t0;
      live.push([el, st - refSt]);
      // live guidance: compare my recent pitch with where the target is now
      const recent = live.slice(-4).map((p) => p[1]);
      const mine = recent.reduce((a, b) => a + b, 0) / recent.length;
      const frac = Math.min(1, el / Math.max(exp(), el + 0.15));
      const want = targetAt(items[i].target, frac);
      const diff = mine - want;
      $('#lh').innerHTML = diff < -1.8 ? '<span class="bad">↑ תעלה</span>'
        : diff > 1.8 ? '<span class="bad">↓ תוריד</span>' : '<span class="good">✓ בכיוון</span>';
      redraw();
    }

    $('#go').onclick = async () => {
      if (!(await listen(ctx, {
        onFrame,
        onPhrase: (p) => { if (performance.now() < muteUntil || busy) return; cur.push(p); watcher.arm(); },
      }))) return;
      $('#go').classList.add('hidden');
      $('#ctl').classList.remove('hidden');
      $('#fb').textContent = 'קרא את המשפט ועקוב אחרי הקו…';
    };
    $('#next').onclick = () => { ctx.session && ctx.session.flush(); setTimeout(() => evaluate(true), 30); };
    $('#stopx').onclick = () => (scores.length ? finish(ctx, mean(scores)) : abort(ctx));
    function evaluate(manual = false) {
      if (busy || ctx.done) return;
      if (!cur.length) {
        if (!manual) return;
        scores.push(0);
        $('#dots').children[i].className = 'bad';
        $('#fb').innerHTML = '<span class="mid">לא קלטתי, דילגתי. נסה לדבר קצת יותר חזק.</span>';
        return advance(1500);
      }
      watcher.disarm();
      const user = userContour(cur);
      const sc = melodyScore(items[i].target, user);
      scores.push(sc);
      busy = true;
      drawMelody(cv, items[i].target, user);
      $('#lh').innerHTML = '&nbsp;';
      $('#dots').children[i].className = sc >= 70 ? 'ok' : sc >= 45 ? 'meh' : 'bad';
      $('#fb').innerHTML = sc >= 70 ? `<span class="good">התאמה ${sc}%, מעולה</span>`
        : sc >= 45 ? `<span class="mid">התאמה ${sc}%. תדגיש יותר את המילה המודגשת</span>`
          : `<span class="bad">התאמה ${sc}%. תלחץ 🔊, תקשיב ותנסה שוב</span>`;
      tap();
      if (sc < 45) {
        // weak attempt: offer a retry of the same sentence instead of moving on
        $('#fb').innerHTML += '<div class="btnrow" style="margin-top:8px"><button class="ghost" id="retry">↻ נסה שוב את המשפט</button><button class="ghost" id="skip">הבא ←</button></div>';
        $('#retry').onclick = () => { scores.pop(); $('#dots').children[i].className = ''; cur = []; busy = false; show(); $('#fb').innerHTML = '&nbsp;'; };
        $('#skip').onclick = () => advance(0);
        return;
      }
      advance(2600);
    }
    function advance(ms) {
      busy = true;
      setTimeout(() => {
        if (!area.isConnected || ctx.done) return;
        i++; cur = []; busy = false;
        if (i >= items.length) finish(ctx, mean(scores));
        else { show(); $('#fb').innerHTML = '&nbsp;'; }
      }, ms);
    }
  },

  // Read a paragraph at a controlled pace.
  pace(ctx, area) {
    const text = pick(PACE_TEXTS);
    const phrases = [], pauses = [];
    area.innerHTML = `
      <section class="card readtext">${esc(text)}</section>
      <canvas id="meter" class="meter"></canvas>
      <p class="center muted">הברות בשנייה. היעד הוא האזור הירוק.</p>
      <button class="big" id="go">▶ התחל</button>`;
    const meter = $('#meter');
    requestAnimationFrame(() => drawMeter(meter, null, { min: 2, max: 7, lo: 3.8, hi: 5 }));
    $('#go').onclick = async () => {
      if (ctx.session) {
        ctx.session.flush();
        const s = summarize(phrases, pauses, store.getProfile());
        if (!s) return abort(ctx, 'לא זוהה דיבור. נסה לדבר קצת יותר חזק.');
        return finish(ctx, s.sub.pace * 0.75 + s.sub.steadiness * 0.25,
          `<section class="card"><p>הקצב הממוצע שלך: <b>${s.metrics.rate.toFixed(1)}</b> הברות בשנייה (יעד: 3.8–5).</p></section>`);
      }
      if (!(await listen(ctx, {
        onPause: (s) => pauses.push(s),
        onPhrase: (p) => {
          phrases.push(p);
          const recent = phrases.slice(-3);
          const r = recent.reduce((a, x) => a + x.syll, 0) / recent.reduce((a, x) => a + x.dur, 0);
          drawMeter(meter, r, { min: 2, max: 7, lo: 3.8, hi: 5 });
        },
      }))) return;
      $('#go').textContent = '■ סיימתי';
      $('#go').classList.add('stop');
    };
  },

  // Deliberate pauses at marked points.
  pauses(ctx, area) {
    const text = pick(PAUSE_TEXTS);
    const markers = (text.match(/‖/g) || []).length;
    const pauses = [], phrases = [];
    area.innerHTML = `
      <section class="card readtext">${esc(text).replace(/‖/g, '<span class="pmark">‖</span>')}</section>
      <p class="center">הפסקות טובות: <b id="pc">0</b> / ${markers}</p>
      <p class="center pausefb" id="pfb">&nbsp;</p>
      <button class="big" id="go">▶ התחל</button>`;
    $('#go').onclick = async () => {
      if (ctx.session) {
        ctx.session.flush();
        if (!phrases.length) return abort(ctx, 'לא זוהה דיבור. נסה לדבר קצת יותר חזק.');
        const good = pauses.filter((s) => s >= 0.4 && s <= 2.5).length;
        const fillers = phrases.reduce((a, p) => a + p.fillers, 0);
        const score = Math.min(1, good / markers) * 100 - fillers * 8 - Math.max(0, good - markers - 2) * 5;
        return finish(ctx, score, `<section class="card"><p>עשית <b>${good}</b> הפסקות מכוונות מתוך ${markers}${fillers ? `, ו-${fillers} "אממ"` : ''}.</p>
          <p class="muted small">הפסקה טובה היא באורך חצי שנייה עד שתי שניות, שקטה לגמרי.</p></section>`);
      }
      if (!(await listen(ctx, {
        onPhrase: (p) => phrases.push(p),
        onPause: (s) => {
          pauses.push(s);
          $('#pc').textContent = pauses.filter((x) => x >= 0.4 && x <= 2.5).length;
          const ok = s >= 0.4 && s <= 2.5;
          $('#pfb').innerHTML = ok
            ? `<span class="good">⏸ הפסקה של ${s.toFixed(1)} שנ' ✓</span>`
            : s < 0.4 ? `<span class="mid">הפסקה קצרה (${s.toFixed(1)} שנ'). תעצור עוד רגע</span>`
              : `<span class="mid">הפסקה ארוכה מדי (${s.toFixed(1)} שנ')</span>`;
          if (ok) tap();
        },
      }))) return;
      $('#go').textContent = '■ סיימתי';
      $('#go').classList.add('stop');
    };
  },

  // One minute of free talk with full analysis.
  talk(ctx, area) {
    const prompt = pick(TALK_PROMPTS);
    const profile = store.getProfile();
    const zone = zoneFor(profile);
    const phrases = [], pauses = [];
    area.innerHTML = `
      <section class="card sentence">${esc(prompt)}</section>
      <canvas id="live" class="live"></canvas>
      <div class="bigcount" id="cnt">${fmtTime(ctx.ex.seconds)}</div>
      <button class="big" id="go">▶ התחל</button>`;
    const graph = new LiveGraph($('#live'), { centerSt: zone.center, band: zone.band });
    graph.draw();
    let timer = null, t0 = 0;
    ctx.cleanup.push(() => { clearInterval(timer); graph.stop(); });
    const end = () => {
      clearInterval(timer);
      graph.stop();
      ctx.session && ctx.session.flush();
      const s = summarize(phrases, pauses, profile);
      if (!s) return abort(ctx, 'לא זוהה מספיק דיבור. נסה לדבר קצת יותר חזק.');
      finish(ctx, s.authority, '', { summary: s, phrases: phrases.map(lightPhrase), duration: (Date.now() - t0) / 1000, prompt });
    };
    $('#go').onclick = async () => {
      if (ctx.session) return end();
      if (!(await listen(ctx, {
        onFrame: (fr) => graph.push(fr),
        onPause: (s) => pauses.push(s),
        onPhrase: (p) => { phrases.push(p); graph.mark(p.end, p.ending); },
      }))) return;
      graph.start();
      t0 = Date.now();
      timer = setInterval(() => {
        const left = ctx.ex.seconds - (Date.now() - t0) / 1000;
        $('#cnt').textContent = fmtTime(left);
        if (left <= 0) end();
      }, 250);
      $('#go').textContent = '■ סיים מוקדם';
      $('#go').classList.add('stop');
    };
  },
};
