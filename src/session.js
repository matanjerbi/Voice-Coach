// Glue between the mic engine and the analyzer.
import { MicEngine } from './audio/engine.js';
import { Analyzer } from './analysis/analyzer.js';
import { store } from './data/store.js';

export async function startListening({ record = false, vadMargin, onFrame, onPhrase, onPause } = {}) {
  const engine = new MicEngine();
  const settings = store.getSettings();
  let analyzer = null;
  engine.onFrame = (frame, sr) => {
    if (!analyzer) {
      analyzer = new Analyzer({
        hopSec: frame.length / 2 / sr,
        vadMargin: vadMargin ?? settings.vadMargin,
        onFrame, onPhrase, onPause,
      });
    }
    analyzer.process(frame, sr);
  };
  try {
    await engine.start({ record });
  } catch (e) {
    await engine.stop().catch(() => {});
    throw new Error(
      e && e.name === 'NotAllowedError'
        ? 'אין גישה למיקרופון. תאשר הרשאת מיקרופון בהגדרות האפליקציה.'
        : 'לא הצלחתי לפתוח את המיקרופון: ' + (e?.message || e)
    );
  }
  const t0 = performance.now();
  return {
    /** Close the phrase in progress right now (e.g. when the user taps "next"). */
    flush() {
      analyzer && analyzer.flush();
    },
    async stop() {
      analyzer && analyzer.flush();
      const blob = await engine.stop();
      return { blob, duration: (performance.now() - t0) / 1000 };
    },
  };
}
