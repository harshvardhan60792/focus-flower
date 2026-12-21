// Gap prompt: what to do with time the computer slept / the page was suspended.
import { dur } from '../worklog.js';
import { notify } from './chrome.js';
import { persist, refresh } from './session.js';
import { A, S, closeEvent, freeze } from './state.js';
import { $, announce, focusBack, hideNudge, toast } from './ui.js';
// ----- gaps (sleep / long hidden stretches) -----
// The missing time is removed from the session right away (default = discard). The card lets the user change that.
export function registerGap(from, to) {
  const ms = to - from;
  freeze(ms);                                              // the phase clock holds still: that time never happened
  if (S.eyeEnd) S.eyeEnd += ms;
  closeEvent(); hideNudge();
  S.sinceEye = 0;
  S.gapSec += ms / 1000;
  S.gap = S.gap ? { from: S.gap.from, to, ms: S.gap.ms + ms } : { from, to, ms };
  showGapCard();
  notify('Welcome back', `You were away ${dur(ms / 1000)}. Open Focus Flower to say what to do with that time.`, 'gap');
}
let gapOpener = null;                                      // what had focus when the card appeared: focus goes back there when it is answered
export function showGapCard() {
  const g = S.gap, el = $('#gapCard'); if (!g) { el.classList.add('hidden'); return; }
  if (el.classList.contains('hidden') && !el.contains(document.activeElement)) gapOpener = document.activeElement;
  el.innerHTML = `<b>You were away ${dur(g.ms / 1000)}</b>
    <span>That time isn't counted unless you choose. What was it?</span>
    <div class="row"><button type="button" class="ghost" data-gap="break">Count as break</button>
    <button type="button" class="ghost on" data-gap="discard">Discard (remove from session)</button>
    <button type="button" class="ghost" data-gap="focus">Keep as focused</button></div>`;
  el.classList.remove('hidden');
  announce(`You were away ${dur(g.ms / 1000)}. Choose count as break, discard, or keep as focused.`);
}
export function resolveGap(choice) {
  const g = S.gap; if (!g) return;
  S.gap = null;
  const sec = g.ms / 1000;
  if (choice === 'break') { S.lunchSec += sec; S.total += sec; S.gapSec -= sec; }
  else if (choice === 'focus') {
    S.focused += sec; S.total += sec; S.gapSec -= sec;
    S.phaseStart -= g.ms; if (S.phaseEnd) S.phaseEnd -= g.ms;      // the clock gets that time back
    if (S.eyeEnd) S.eyeEnd -= g.ms;
  }
  S.gaps.push({ from: g.from, to: g.to, ms: g.ms, choice });
  $('#gapCard').classList.add('hidden');
  const back = gapOpener; gapOpener = null; focusBack(back, '#pauseBtn');
  toast(choice === 'break' ? 'Counted as break' : choice === 'focus' ? 'Kept as focused time' : 'Removed from the session', 1800);
  refresh(); A.widget?.update(); persist();
}
$('#gapCard').addEventListener('click', (e) => { const b = e.target.closest('[data-gap]'); if (b) resolveGap(b.dataset.gap); });
