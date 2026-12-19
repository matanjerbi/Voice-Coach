// Offline tests with synthetic "voices": pitch accuracy, endings, pace, speaker ID.
import { yin, downsample } from '../src/audio/dsp.js';
import { Analyzer } from '../src/analysis/analyzer.js';
import { buildProfile, classify } from '../src/analysis/speaker.js';
import { summarize } from '../src/analysis/score.js';
import { MELODY_ITEMS } from '../src/data/content.js';
import { melodyScore, userContour } from '../src/analysis/melody.js';

const SR = 48000;
let fails = 0;
const check = (name, ok, info = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${info}`);
  if (!ok) fails++;
};

// rng for reproducible noise
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** Synthesize a voiced phrase: harmonics with formant-ish weights, syllable AM. */
function voice({ dur, f0: f0fn, syl = 4.5, formants = [600, 1200, 2500], amp = 0.2 }) {
  const n = Math.floor(dur * SR);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f0 = f0fn(t / dur);
    phase += (2 * Math.PI * f0) / SR;
    let s = 0;
    for (let h = 1; h <= 25; h++) {
      const fh = f0 * h;
      if (fh > 5500) break;
      let w = 0;
      for (const F of formants) w += Math.exp(-(((fh - F) / 180) ** 2));
      s += (w + 0.05) * Math.sin(h * phase) / h ** 0.3;
    }
    const env = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * syl * t)) ** 2;
    const edge = Math.min(1, t / 0.03, (dur - t) / 0.03);
    out[i] = amp * 0.15 * s * env * edge;
  }
  return out;
}
const silence = (dur) => new Float32Array(Math.floor(dur * SR));

function concat(parts) {
  const len = parts.reduce((a, p) => a + p.length, 0);
  const out = new Float32Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  for (let i = 0; i < len; i++) out[i] += 0.0015 * rnd();
  return out;
}

function run(signal) {
  const phrases = [], pauses = [];
  const frame = 2048, hop = 1024;
  const a = new Analyzer({ hopSec: hop / SR, onPhrase: (p) => phrases.push(p), onPause: (s) => pauses.push(s) });
  for (let i = 0; i + frame <= signal.length; i += hop) a.process(signal.subarray(i, i + frame), SR);
  a.flush();
  return { phrases, pauses };
}

// 1. YIN accuracy
for (const f of [85, 120, 180, 260]) {
  const v = voice({ dur: 0.5, f0: () => f, syl: 0.001 }).subarray(9600);
  const { data, sr } = downsample(v.subarray(0, 2048), SR);
  const { f0 } = yin(data, sr, 60, 450);
  check(`yin ${f}Hz`, Math.abs(f0 - f) / f < 0.03, `→ ${f0.toFixed(1)}`);
}

// 2. Endings: falling statement vs rising question
const falling = voice({ dur: 2.0, f0: (x) => (x < 0.6 ? 130 + 15 * Math.sin(x * 5) : 130 - (x - 0.6) * 90) });
const rising = voice({ dur: 2.0, f0: (x) => (x < 0.75 ? 125 + 5 * Math.sin(x * 6) : 125 + (x - 0.75) * 220) });
const flatP = voice({ dur: 2.0, f0: () => 125 });
const sig = concat([silence(0.6), falling, silence(0.8), rising, silence(0.8), flatP, silence(0.6)]);
const { phrases, pauses } = run(sig);
check('3 phrases found', phrases.length === 3, `got ${phrases.length}`);
check('falling detected', phrases[0]?.ending === 'falling', phrases[0]?.ending + ' d=' + phrases[0]?.delta.toFixed(2));
check('rising detected', phrases[1]?.ending === 'rising', phrases[1]?.ending + ' d2=' + phrases[1]?.delta2.toFixed(2));
check('flat detected', phrases[2]?.ending === 'flat', phrases[2]?.ending);
check('pause ~0.8s', pauses.length === 2 && Math.abs(pauses[0] - 0.8) < 0.15, JSON.stringify(pauses.map((p) => p.toFixed(2))));
const rate = phrases[0]?.rate;
check('rate ~4.5 syl/s', rate > 3.5 && rate < 5.5, `→ ${rate?.toFixed(2)}`);

// 3. Filler detection: sustained flat "אממ"
const filler = voice({ dur: 0.8, f0: () => 115, syl: 0.001 });
const { phrases: fp } = run(concat([silence(0.5), voice({ dur: 1.2, f0: (x) => 130 - 20 * x }), filler, silence(0.6)]));
check('filler detected', fp.reduce((a, p) => a + p.fillers, 0) >= 1, JSON.stringify(fp.map((p) => p.fillers)));

// 4. Speaker ID: "me" (low pitch, darker formants) vs "friend" (higher pitch, brighter)
const me = (f, dur = 1.6) => voice({ dur, f0: (x) => f - 15 * x, formants: [550, 1100, 2400] });
const friend = (f, dur = 1.6) => voice({ dur, f0: (x) => f - 20 * x, formants: [750, 1500, 2900], amp: 0.12 });
const enroll = concat([silence(0.5), me(115), silence(0.5), me(125), silence(0.5), me(108), silence(0.5), me(120), silence(0.5), me(112), silence(0.5)]);
const prof = buildProfile(run(enroll).phrases);
const convo = concat([silence(0.5), me(118), silence(0.6), friend(200), silence(0.6), me(110), silence(0.6), friend(215), silence(0.6), friend(190), silence(0.5)]);
const labels = run(convo).phrases.map((p) => classify(p, prof).isMe);
check('speaker id', JSON.stringify(labels) === JSON.stringify([true, false, true, false, false]), JSON.stringify(labels));

// 5. Summary
const sum = summarize(phrases, pauses, prof);
check('summary score in range', sum.authority >= 0 && sum.authority <= 100, `authority=${sum.authority}`);
console.log(sum.tips);

// 6. Melody: a voice following the target scores high, a flat/inverted one low
const tgt = MELODY_ITEMS[0].target;
const interp = (x) => { for (let i = 1; i < tgt.length; i++) if (x <= tgt[i][0]) { const [a, va] = tgt[i - 1], [b, vb] = tgt[i]; return va + ((vb - va) * (x - a)) / (b - a); } return tgt[tgt.length - 1][1]; };
const follow = run(concat([silence(0.5), voice({ dur: 2.2, f0: (x) => 120 * 2 ** (interp(x) / 12) }), silence(0.6)])).phrases;
const inverse = run(concat([silence(0.5), voice({ dur: 2.2, f0: (x) => 120 * 2 ** (-interp(x) / 12) }), silence(0.6)])).phrases;
const ms1 = melodyScore(tgt, userContour(follow)), ms2 = melodyScore(tgt, userContour(inverse));
check('melody match high / inverse low', ms1 >= 75 && ms2 <= 30, `match=${ms1} inverse=${ms2}`);

// 7. Robustness: breathy, jittery, quiet "phone-mic" voice in room noise
function roughVoice(dur, f0base, amp) {
  const v = voice({ dur, f0: (x) => f0base * (1 + 0.03 * Math.sin(x * 37) + 0.02 * Math.sin(x * 91)), amp });
  for (let i = 0; i < v.length; i++) v[i] = v[i] * (1 + 0.25 * rnd()) + amp * 0.012 * rnd();
  return v;
}
for (const amp of [0.25, 0.03]) {
  const sig = concat([silence(0.8), roughVoice(2.5, 110, amp), silence(0.6), roughVoice(2.0, 120, amp), silence(0.6)]);
  for (let i = 0; i < sig.length; i++) sig[i] += 0.003 * rnd(); // room noise
  let fr = 0, vo = 0;
  const ph = [];
  const a = new Analyzer({ hopSec: 1024 / SR, onFrame: (f) => { if (f.speech) { fr++; if (f.f0) vo++; } }, onPhrase: (p) => ph.push(p) });
  for (let i = 0; i + 2048 <= sig.length; i += 1024) a.process(sig.subarray(i, i + 2048), SR);
  a.flush();
  check(`rough voice amp=${amp}: voiced & phrases`, fr > 0 && vo / fr > 0.6 && ph.length === 2, `speech=${fr} voiced=${(vo / Math.max(1, fr) * 100).toFixed(0)}% phrases=${ph.length} f0=${ph.map((p) => p.medHz.toFixed(0))}`);
}

// 8. Pauses in a noisy room (fan/AC hum + hiss only ~15 dB under the voice)
{
  const parts = [silence(0.8)];
  for (let k = 0; k < 5; k++) { parts.push(voice({ dur: 1.4, f0: (x) => 125 - 15 * x })); parts.push(silence(0.7)); }
  const sig = concat(parts);
  for (let i = 0; i < sig.length; i++) {
    const t = i / SR;
    sig[i] += 0.006 * rnd() + 0.006 * Math.sin(2 * Math.PI * 100 * t) * (1 + 0.5 * Math.sin(t * 3)) + 0.004 * Math.sin(2 * Math.PI * 7 * t) * rnd();
  }
  const { pauses: ps, phrases: ph } = run(sig);
  const good = ps.filter((s) => s >= 0.45 && s <= 2.2).length;
  check('pauses detected in noisy room', good >= 4, `good=${good} pauses=${JSON.stringify(ps.map((p) => +p.toFixed(2)))} phrases=${ph.length}`);
}

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
