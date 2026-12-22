// Global keys (when not typing): N = new session with your last intent, ? = shortcut sheet. Session keys live in session.js.
import { go } from './nav.js';
import { focusMain } from './setup.js';
import { A, S } from './state.js';
import { $, $$, anyModalOpen, closeModal, openModal, toast } from './ui.js';

const GROUPS = [
  ['Anywhere', [['N', 'New session, last topic prefilled'], ['P', 'Play / pause music'], ['?', 'Show this help'], ['Esc', 'Close a dialog']]],
  ['Home', [['Enter', 'Start (from the main field)']]],
  ['In a session', [['Space', 'Pause / resume'], ['B', 'Take a break'], ['L', 'Away / lunch'], ['W', 'Pop-out widget'], ['C', 'Show / hide camera mirror'], ['K', 'Camera on / off (Timer only)']]],
  ['Work sessions', [['M', 'Meeting mode'], ['I', 'Log an interruption'], ['D', 'Mark current task done']]],
];
$('#keyGrid').innerHTML = GROUPS.map(([h, rows]) => `<section><h4>${h}</h4><dl>${rows.map(([k, d]) => `<dt><kbd>${k}</kbd></dt><dd>${d}</dd>`).join('')}</dl></section>`).join('');
const sheet = $('#keysSheet');
const openKeys = () => openModal(sheet, '#keysClose');
$('#keysClose').onclick = () => closeModal(sheet);
$('#helpNav').onclick = openKeys;
export async function replayTour() {
  closeModal(sheet);
  const { startTutorial } = await import('./tutorial.js');
  if (startTutorial() === false) toast('Finish your session first, then replay the tutorial.');
}
$('#keysTour').onclick = replayTour;
$$('.replayTour').forEach((b) => { b.onclick = replayTour; });

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  const t = e.target;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || anyModalOpen()) return;
  if (e.key === '?') { e.preventDefault(); openKeys(); }
  else if (e.key === 'n' || e.key === 'N') {
    if (S.active && A.screen === 'session') return;                  // never throws a running session away by accident
    e.preventDefault(); go('home'); focusMain();
  }
});
