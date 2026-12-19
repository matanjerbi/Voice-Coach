// Persistence: small JSON in localStorage, audio recordings in IndexedDB.

const K = (k) => `vc.${k}`;

function read(k, fallback) {
  try {
    const v = localStorage.getItem(K(k));
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}
function write(k, v) {
  try { localStorage.setItem(K(k), JSON.stringify(v)); } catch (e) { console.warn('save failed', e); }
}

export const DEFAULT_SETTINGS = {
  haptics: { rising: true, fast: true, filler: true, trailing: false },
  sensitivity: 1.0,
  vadMargin: 10,
};

export const store = {
  getProfile: () => read('profile', null),
  setProfile: (p) => write('profile', p),

  getSettings: () => {
    const s = read('settings', {});
    return { ...DEFAULT_SETTINGS, ...s, haptics: { ...DEFAULT_SETTINGS.haptics, ...(s.haptics || {}) } };
  },
  setSettings: (s) => write('settings', s),

  getSessions: () => read('sessions', []),
  getSession: (id) => read('sessions', []).find((s) => s.id === id),
  addSession(s) {
    const all = read('sessions', []);
    all.unshift(s);
    write('sessions', all.slice(0, 300));
    this.addXp(Math.round((s.summary?.authority ?? s.score ?? 50) / 10) + 2);
    this.markDay();
  },
  updateSession(id, patch) {
    const all = read('sessions', []).map((s) => (s.id === id ? { ...s, ...patch } : s));
    write('sessions', all);
  },
  deleteSession(id) {
    const s = this.getSession(id);
    if (s?.audioId) deleteAudio(s.audioId);
    write('sessions', read('sessions', []).filter((x) => x.id !== id));
  },

  getExerciseStats: () => read('exercises', {}),
  recordExercise(id, score) {
    const all = read('exercises', {});
    const cur = all[id] || { best: 0, plays: 0, level: 0 };
    cur.best = Math.max(cur.best, score);
    cur.plays++;
    cur.last = score;
    all[id] = cur;
    write('exercises', all);
    return cur;
  },
  setExerciseLevel(id, level) {
    const all = read('exercises', {});
    all[id] = { best: 0, plays: 0, ...(all[id] || {}), level };
    write('exercises', all);
  },

  getXp: () => read('xp', 0),
  addXp(n) { write('xp', read('xp', 0) + n); },

  markDay() {
    const days = read('days', []);
    const today = new Date().toISOString().slice(0, 10);
    if (!days.includes(today)) days.push(today);
    write('days', days.slice(-400));
  },
  streak() {
    const days = new Set(read('days', []));
    let n = 0;
    const d = new Date();
    if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
    while (days.has(d.toISOString().slice(0, 10))) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  },

  resetAll() {
    Object.keys(localStorage).filter((k) => k.startsWith('vc.')).forEach((k) => localStorage.removeItem(k));
    indexedDB.deleteDatabase('vc-audio');
  },
};

export const levelFromXp = (xp) => {
  const level = Math.floor(Math.sqrt(xp / 15)) + 1;
  const cur = 15 * (level - 1) ** 2, next = 15 * level ** 2;
  return { level, progress: (xp - cur) / (next - cur), toNext: next - xp };
};

// ---------- IndexedDB audio ----------
function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('vc-audio', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('audio');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function saveAudio(id, blob) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('audio', 'readwrite');
    tx.objectStore('audio').put(blob, id);
    tx.oncomplete = res;
    tx.onerror = () => rej(tx.error);
  });
}
export async function loadAudio(id) {
  const d = await db();
  return new Promise((res, rej) => {
    const r = d.transaction('audio').objectStore('audio').get(id);
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
}
export async function deleteAudio(id) {
  const d = await db();
  d.transaction('audio', 'readwrite').objectStore('audio').delete(id);
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
