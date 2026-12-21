// Bootstrap: loads every module (each one wires up its own buttons / listeners), then shows Home and starts drawing.
import './app/ui.js';
import './app/state.js';
import './app/render.js';
import './app/nav.js';
import './app/setup.js';
import './app/session.js';
import './app/work.js';
import './app/study.js';
import './app/garden.js';
import './app/today.js';
import './app/backup.js';
import { S, A, scene } from './app/state.js';
import { tick } from './app/session.js';
import { showHome } from './app/setup.js';
import { startLoop } from './app/render.js';
import { toast } from './app/ui.js';
import { setNotifier, autoBackup } from './store.js';

// Test / debug hook: only in dev builds or with ?debug in the URL.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  window.__ff = { S, scene, tick, get detector() { return A.detector; }, get widget() { return A.widget; } };
}
setNotifier((msg) => toast(msg, 7000));      // storage problems (corrupt data, full disk) are never silent
autoBackup();                                  // first start of the day: snapshot the data as it was
showHome();
startLoop();

// Offline support: the service worker (built by vite.config.js) caches the app, the wasm and the AI models.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch((e) => console.warn('Service worker not registered', e)));
}
