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

// Test / debug hook: only in dev builds or with ?debug in the URL.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  window.__ff = { S, scene, tick, get detector() { return A.detector; }, get widget() { return A.widget; } };
}
showHome();
startLoop();
