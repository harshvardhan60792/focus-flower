// First-run walkthrough: 3 short steps, skippable, remembered. Step 1 sets Study / Work and what you're doing.
import { Flower } from '../flower.js';
import { saveSettings } from '../store.js';
import { applyAppMode, typeChips, updateSummaries, wModeChips } from './setup.js';
import { A, settings } from './state.js';
import { $, $$ } from './ui.js';

const KEY = 'ff.onboardDone';
const SUBS = {
  study: { label: 'What are you doing?', items: [['screen', '💻 Screen'], ['paper', '📝 Paper'], ['lecture', '🎧 Lecture'], ['coding', '⌨️ Coding']] },
  work: { label: 'How do you like to work?', items: [['open', '⏱ Open'], ['flowtime', '🌊 Flowtime'], ['pomodoro', '🍅 Pomodoro']] },
};
let step = 1, opener = null, drawn = false;
export const onboardingDone = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } };

function renderSub() {
  const mode = settings.appMode, sub = SUBS[mode];
  $('#obSubLbl').textContent = sub.label;
  const cur = mode === 'study' ? settings.type : settings.work.timer;
  $('#obSub').innerHTML = sub.items.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${v === cur}" class="${v === cur ? 'on' : ''}">${t}</button>`).join('');
  $$('#obMode button').forEach((b) => { const on = b.dataset.v === mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
function show(n) {
  step = n;
  $$('#onboard .obStep').forEach((el) => el.classList.toggle('hidden', +el.dataset.step !== n));
  $$('#onboard .obDots i').forEach((el, i) => el.classList.toggle('on', i === n - 1));
  $('#obBack').style.visibility = n === 1 ? 'hidden' : 'visible';
  $('#obNext').textContent = n === 3 ? 'Let\'s start' : 'Next';
  if (n === 3 && !drawn) drawFlower();
  $('#obNext').focus();
}
function drawFlower() {                                     // one static frame of a finished flower with words, so step 3 shows what the end result is
  drawn = true;
  const c = $('#obFlower'), g = c.getContext('2d');
  const f = new Flower({ seed: 7, palette: 0, petals: 7, density: 0.5, words: ['SYN-ACK', 'ports', 'UDP', 'TCP', 'ACK', 'handshake', 'SYN'] });
  f.draw(g, c.width, c.height, 2, { growth: 1, health: 1, bloomWords: 1, scale: 0.78, cx: c.width / 2, baseY: c.height * 1.02, spin: false, twinkle: false });
}
export function startOnboarding() {
  opener = document.activeElement;
  renderSub(); show(1);
  $('#onboard').classList.remove('hidden');
}
function close(done = true) {
  $('#onboard').classList.add('hidden');
  if (done) { try { localStorage.setItem(KEY, '1'); } catch { /* ignore */ } }
  saveSettings(settings);
  applyAppMode(); updateSummaries();
  if (A.screen === 'home') $(settings.appMode === 'work' ? '#wIntent' : '#topic').focus(); else opener?.focus?.();
}
$('#obMode').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  settings.appMode = b.dataset.v; applyAppMode(); renderSub();
});
$('#obSub').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (settings.appMode === 'study') { settings.type = b.dataset.v; typeChips.set(b.dataset.v); }
  else { settings.work.timer = b.dataset.v; wModeChips.set(b.dataset.v); }
  saveSettings(settings); renderSub(); updateSummaries();
});
$('#obNext').onclick = () => { if (step < 3) show(step + 1); else close(true); };
$('#obBack').onclick = () => show(Math.max(1, step - 1));
$('#obSkip').onclick = () => close(true);
$('#onboard').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.stopPropagation(); close(true); }
  else if (e.key === 'Tab') {                              // keep focus inside the dialog
    const f = $$('#onboard button').filter((b) => b.offsetParent !== null && getComputedStyle(b).visibility !== 'hidden');
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
