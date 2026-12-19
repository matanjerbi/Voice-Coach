// Native bridges (haptics, keep screen awake, back button) with browser fallbacks.
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { App } from '@capacitor/app';

const native = Capacitor.isNativePlatform();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function buzz(ms) {
  try {
    if (native) await Haptics.vibrate({ duration: ms });
    else navigator.vibrate?.(ms);
  } catch {}
}

/** Distinct, eyes-free patterns for each coaching cue. */
export async function hapticCue(kind) {
  switch (kind) {
    case 'rising': await buzz(70); await sleep(140); await buzz(70); break; // two short: "that sounded like a question"
    case 'fast': await buzz(400); break; // one long: "slow down"
    case 'filler': await buzz(45); break; // one tick: "um"
    case 'trailing': await buzz(70); await sleep(120); await buzz(70); await sleep(120); await buzz(70); break;
    default: break;
  }
}

export async function tap() {
  try { if (native) await Haptics.impact({ style: ImpactStyle.Light }); } catch {}
}

export async function keepAwake(on) {
  try {
    if (!native) return;
    on ? await KeepAwake.keepAwake() : await KeepAwake.allowSleep();
  } catch {}
}

export function onBackButton(handler) {
  if (native) App.addListener('backButton', handler);
}
export const exitApp = () => native && App.exitApp();
