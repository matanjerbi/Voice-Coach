import './style.css';
import * as home from './screens/home.js';
import * as practice from './screens/practice.js';
import * as conversation from './screens/conversation.js';
import * as calibrate from './screens/calibrate.js';
import * as exercises from './screens/exercises.js';
import * as historyScreen from './screens/history.js';
import * as settings from './screens/settings.js';
import * as mictest from './screens/mictest.js';
import { onBackButton, exitApp } from './native.js';

const routes = [
  [/^#?(home)?$/, home.render],
  [/^#practice$/, practice.render],
  [/^#conversation$/, conversation.render],
  [/^#calibrate$/, calibrate.render],
  [/^#exercises$/, exercises.renderList],
  [/^#ex\/(?<id>\w+)$/, exercises.renderRunner],
  [/^#history$/, historyScreen.renderList],
  [/^#session\/(?<id>\w+)$/, historyScreen.renderSession],
  [/^#settings$/, settings.render],
  [/^#mictest$/, mictest.render],
];

const root = document.getElementById('app');
let cleanup = null;

function nav(hash, force = false) {
  if (location.hash === hash && force) route();
  else location.hash = hash;
}

function route() {
  if (typeof cleanup === 'function') {
    try { cleanup(); } catch (e) { console.error(e); }
  }
  cleanup = null;
  const h = location.hash || '#home';
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) {
      window.scrollTo(0, 0);
      try {
        cleanup = fn(root, m.groups || {}, nav);
      } catch (e) {
        console.error(e);
        root.innerHTML = `<p class="card">שגיאה: ${e.message}</p><a class="big" href="#home">לדף הבית</a>`;
      }
      return;
    }
  }
  nav('#home');
}

window.addEventListener('hashchange', route);
route();

onBackButton(() => {
  const h = location.hash || '#home';
  if (h === '#home' || h === '#') exitApp();
  else window.history.back();
});
