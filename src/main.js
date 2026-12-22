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
import './app/share.js';
import './app/eod.js';
import './app/keys.js';
import './app/reminder.js';
import './app/musicui.js';
import * as music from './music/player.js';
import { S, A, scene } from './app/state.js';
import * as eod from './app/eod.js';
import * as share from './app/share.js';
import * as study from './app/study.js';
import * as reminder from './app/reminder.js';
import { replayTour } from './app/keys.js';
import { tick } from './app/session.js';
import { showHome } from './app/setup.js';
import { startLoop } from './app/render.js';
import { Q, bootQuality } from './app/quality.js';
import { toast } from './app/ui.js';
import { setNotifier, autoBackup } from './store.js';

// Test / debug hook: only in dev builds or with ?debug in the URL.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  window.__ff = { S, scene, tick, quality: Q, get detector() { return A.detector; }, get widget() { return A.widget; }, eod, share, study, reminder, music };
}
setNotifier((msg) => toast(msg, 7000));      // storage problems (corrupt data, full disk) are never silent
autoBackup();                                  // first start of the day: snapshot the data as it was
const measured = bootQuality();                // pick the drawing / detection tier for this machine
showHome();
measured.then(startLoop);                      // the flower appears once, at the right level
// first visit: interactive tutorial (loaded only when needed), skippable, remembered
let toured = true; try { toured = localStorage.getItem('ff.onboardDone') === '1'; } catch { /* storage blocked */ }
if (!toured) replayTour();

// Offline support: the service worker (built by vite.config.js) caches the app, the wasm and the AI models.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch((e) => console.warn('Service worker not registered', e)));
}
