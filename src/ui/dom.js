// Tiny DOM helpers.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Escape, then turn **word** into an emphasized span. */
export const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b class="em">$1</b>');

export function toast(msg, ms = 2600) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}

export const fmtTime = (sec) => {
  sec = Math.max(0, Math.round(sec));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

export const fmtDate = (ts) =>
  new Date(ts).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' }) +
  ' ' + new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });

export const scoreClass = (v) => (v >= 80 ? 'good' : v >= 55 ? 'mid' : 'bad');

export function header(title, back = '#home') {
  return `<header class="top"><a class="back" href="${back}">→</a><h1>${esc(title)}</h1><span></span></header>`;
}
