// Screen switching.
import { stopRecallTimer } from './study.js';
import { clearLive } from '../store.js';
import { setIdleChrome } from './chrome.js';
import { showGarden } from './garden.js';
import { stopSession } from './session.js';
import { showHome } from './setup.js';
import { A, FLOWER_SCREENS, S, scene } from './state.js';
import { showToday } from './today.js';
import { $$, clearToast } from './ui.js';
// ---------- screens ----------
// Show one .screen section and remember which one (the draw loop and key handlers read A.screen).
export function showScreen(name) {
  A.screen = name;
  document.body.dataset.screen = name;
  clearToast();                                            // a toast never follows you to another screen
  if (name !== 'recall') stopRecallTimer();
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== name));
}
export function go(name) {
  if (A.screen === 'session' && name !== 'session' && S.active) {
    if (!confirm('Leave this session? Your progress will be lost.')) return;
    stopSession();
    clearLive();
  }
  if (!FLOWER_SCREENS.has(name)) scene.dim = 0;
  if (!S.active && name !== 'session') setIdleChrome();
  showScreen(name);
  if (name === 'home') showHome();
  if (name === 'garden') showGarden();
  if (name === 'today') showToday();
  scrollTo(0, 0);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-go]');
  if (t) { e.preventDefault(); go(t.dataset.go); }
});
