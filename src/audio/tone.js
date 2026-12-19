// Plays a target melody as a soft hum so the user can hear the shape before imitating it.
import { stToHz } from './dsp.js';

let ctx = null;
export function playMelody(target, refSt, durSec) {
  ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
  ctx.resume?.();
  const now = ctx.currentTime + 0.05;
  const osc = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const lp = ctx.createBiquadFilter();
  const g = ctx.createGain();
  osc.type = 'sawtooth';
  osc2.type = 'triangle';
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  osc.connect(lp); osc2.connect(lp); lp.connect(g); g.connect(ctx.destination);
  for (const o of [osc, osc2]) {
    o.frequency.setValueAtTime(stToHz(refSt + target[0][1]), now);
    for (const [t, st] of target) o.frequency.linearRampToValueAtTime(stToHz(refSt + st), now + t * durSec);
  }
  g.gain.setValueAtTime(0, now);
  g.gain.linearRampToValueAtTime(0.18, now + 0.06);
  g.gain.setValueAtTime(0.18, now + durSec - 0.15);
  g.gain.linearRampToValueAtTime(0, now + durSec);
  osc.start(now); osc2.start(now);
  osc.stop(now + durSec + 0.05); osc2.stop(now + durSec + 0.05);
  return durSec;
}
