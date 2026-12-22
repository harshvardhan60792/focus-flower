// Pop-out (Document Picture-in-Picture) widget wiring.
import { current, playing, toggle } from '../music/player.js';
import { openWidget, widgetSupported } from '../widget.js';
import { endBreak, startBreak } from './breaks.js';
import { notify } from './chrome.js';
import { endSession, logInterruption, persist, setAway, setCamera, setMeeting, togglePause } from './session.js';
import { A, GOOD, NEUTRAL, S, clockText, currentTask, focusClockText, growthNow, offLabel, scoreNow, seedGrowth, statusKey, statusLabel, tasksDone } from './state.js';
import { goalSec, todayFocused } from './today.js';
import { $, REDUCED, clamp, setIcon, toast } from './ui.js';
import { completeTask } from './work.js';
// ----- pop-out A.widget (Document Picture-in-Picture) -----
export const widgetActions = {
  togglePause, toggleCamera: () => setCamera(),
  takeBreak: () => startBreak(), endBreak: () => endBreak(),
  completeTask, toggleMusic: () => toggle(), toggleMeeting: () => setMeeting(), toggleAway: () => setAway(), interrupt: () => logInterruption(),
  finish: () => {
    const work = S.kind === 'work';
    endSession();
    window.focus();                                          // may be ignored by the browser
    notify(work ? 'Open Focus Flower to wrap up' : 'Open Focus Flower to recall', work ? 'Your work session is finished. Log what you got done.' : 'Your session is finished. Write down what you remember.', 'finish', true);
  },
};
export function widgetModel() {
  if (!S.active) return null;
  const brk = S.phase === 'break';
  const k = statusKey();
  const work = S.kind === 'work';
  const t = work ? currentTask() : null;
  return {
    work: work ? { task: t ? t.text : S.tasks.length ? 'All tasks done 🎉' : 'No task set', canDone: !!t, done: tasksDone(), total: S.tasks.length, ints: S.interruptions.length, meeting: !!S.meeting && S.offKind === 'meeting' } : null,
    away: !!S.meeting && S.offKind === 'lunch', offBusy: !!S.meeting, reduced: REDUCED,
    goal: { done: todayFocused(), target: goalSec() },
    phaseLabel: brk ? 'Break' : S.meeting ? offLabel() : (S.mode === 'pomodoro' ? 'Focus' : work && S.mode === 'open' ? 'Open' : 'Flow'), isBreak: brk,
    music: { playing: playing(), title: playing() ? current()?.title || '' : '' },
    cam: !!S.cam, clock: clockText(), state: k, statusText: statusLabel(k), paused: S.paused,
    note: S.meeting ? `Focus clock paused at ${focusClockText()}` : '',
    score: scoreNow(), grown: Math.round(clamp(S.focused / S.target) * 100),
    seed: S.seed, palette: S.palette, growth: seedGrowth(growthNow()),
    healthy: S.paused || brk || GOOD.has(S.state) || NEUTRAL.has(S.state),
  };
}
export function initWidgetUi() {
  const ok = widgetSupported();
  $('#popBtn').classList.toggle('hidden', !ok);
  const tip = $('#widgetTip');
  tip.classList.toggle('hidden', ok);
  tip.textContent = ok ? '' : 'The always-on-top widget needs Chrome or Edge 116+. The tab title and icon still show your timer.';
  tip.title = tip.textContent;
  syncWidgetUi();
}
export async function toggleWidget() {
  if (A.widget) { closeWidget(); return; }
  if (!widgetSupported() || !S.active) return;
  try {
    A.widget = await openWidget({ model: widgetModel, actions: widgetActions, onClose: () => { A.widget = null; syncWidgetUi(); } });
    syncWidgetUi();
  } catch (e) { toast('Could not open the widget: ' + e.message); }
}
export function closeWidget() { const w = A.widget; A.widget = null; w?.close(); syncWidgetUi(); }
export function syncWidgetUi() {
  setIcon($('#popBtn'), 'popout', A.widget ? 'Close the pop-out widget (W)' : 'Always-on-top mini widget (W)');
  $('#popBtn').classList.toggle('on', !!A.widget);
  if (A.widget) { $('#widgetTip').classList.add('hidden'); $('#firstTip').classList.add('hidden'); }      // no tips about the widget while it is open
}
$('#popBtn').onclick = toggleWidget;
// First time the user switches away: leave a hint (opening needs a click, so we can't auto-open).
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { persist(); if (S.active) S.hiddenOnce = true; return; }
  if (S.active && S.hiddenOnce && !S.tipShown && widgetSupported() && !A.widget) {
    S.tipShown = true;
    const tip = $('#widgetTip');
    tip.textContent = 'Tip: pop out the widget to keep it on top while you work (press W).';
    tip.classList.remove('hidden');
  }
});
