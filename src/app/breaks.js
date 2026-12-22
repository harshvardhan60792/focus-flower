// Breaks and 20-20-20 eye breaks.
import { dur } from '../worklog.js';
import { chime } from '../audio.js';
import { setBreak } from '../music/player.js';
import { notify } from './chrome.js';
import { endSession, refresh, setOffline } from './session.js';
import { A, S, closeEvent, resetStretch } from './state.js';
import { $, clamp, closeOverlay, fmt, hideNudge, overlay, restoreOverlayFocus } from './ui.js';
// ----- breaks -----
export function startBreak(at = Date.now(), auto = false) {
  if (S.phase === 'break') return;
  if (S.meeting) setOffline(S.offKind, false);
  closeEvent();
  S.eyeEnd = 0; resetStretch();
  const worked = (at - S.phaseStart) / 1000;
  S.phase = 'break'; S.phaseStart = at; S.breaks++;
  S.breakLen = S.mode === 'pomodoro'
    ? (S.round % 4 === 0 ? S.breakSec * 3 : S.breakSec)
    : clamp(Math.round(worked / 5 / 60), 3, 20) * 60;
  S.phaseEnd = at + S.breakLen * 1000;
  setBreak(true);
  S.tiredT = 0; S.tiredOffered = false;
  hideNudge();
  if (S.sound) chime('soft');
  if (auto) notify('Focus block done 🌸', `Break started: ${dur(S.breakLen)}. Step away from the screen.`, 'phase');
  showBreakOverlay();
}
export function showBreakOverlay() {
  const tips = [
    'Stand up and walk around for a minute',
    'Drink some water',
    'Look out of a window, far away',
    'Stretch your neck and shoulders',
    'Don\'t open social media: it makes coming back harder',
  ].sort(() => Math.random() - 0.5).slice(0, 3);
  overlay(`
    <p class="eyebrow" style="color:var(--good)">Break</p>
    <h3>Rest your brain</h3>
    <div class="big" id="breakClock">${fmt(Math.ceil((S.phaseEnd - S.lastTick) / 1000))}</div>
    <ul>${tips.map((t) => `<li>${t}</li>`).join('')}</ul>
    <p class="small">Quick self-test while you rest: what's one thing you just learned? Say it out loud.</p>
    <div class="row center"><button class="primary" id="skipBreak">Back to focus</button><button class="ghost" id="finishBreak">Finish session</button></div>`);
  $('#skipBreak').onclick = () => endBreak();
  $('#finishBreak').onclick = () => endSession();       // finishing during a break is one step
}

export function endBreak(at = Date.now(), auto = false) {
  if (S.phase !== 'break') return;
  closeOverlay(true);
  setBreak(false);
  S.phase = 'focus'; S.phaseStart = at;
  if (S.mode === 'pomodoro') S.round++;
  if (S.mode === 'pomodoro' && S.round > S.rounds) { endSession(); return; }
  S.phaseEnd = S.mode === 'pomodoro' ? at + S.focusSec * 1000 : null;
  if (S.sound) chime(auto ? 'done' : 'soft');
  if (auto) notify('Break over', 'Back to it. Your flower is waiting 🌱', 'phase');
  if (S.kind === 'work') A.detector?.clearTimers(); else A.detector?.reset();
  refresh(); restoreOverlayFocus();                    // the Break button is enabled again: focus goes back to it
}

export function startEyeBreak() {
  S.sinceEye = 0;
  S.eyeEnd = Date.now() + 20000;
  showEyeOverlay();
  notify('20-20-20 eye break', 'Look at something 20 feet away for 20 seconds.', 'eye');
}
export function showEyeOverlay() {
  overlay(`
    <p class="eyebrow" style="color:var(--sleep)">20-20-20</p>
    <h3>Look 20 feet away</h3>
    <div class="big" id="eyeClock">${Math.max(0, Math.ceil((S.eyeEnd - S.lastTick) / 1000))}</div>
    <p>Look at something far away for 20 seconds and blink slowly. Your eyes have been working hard.</p>
    <button class="ghost" id="skipEye">Skip</button>`);
  $('#skipEye').onclick = () => endEyeBreak(false);
}
export function endEyeBreak(chimeToo = true) {
  S.eyeEnd = 0; closeOverlay();
  if (chimeToo && S.sound) chime('soft');
}
