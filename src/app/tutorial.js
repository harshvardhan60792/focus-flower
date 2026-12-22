// Interactive first-run tutorial: a spotlight on the real control, one short tip, and you do the thing to move on.
// It runs in a sandbox (store.setSandbox): the demo session is fast-forwarded and nothing it creates is saved.
import { saveSettings, setSandbox } from '../store.js';
import { setIdleChrome } from './chrome.js';
import { go, showScreen } from './nav.js';
import { stopSession } from './session.js';
import { applyAppMode, showHome, updateSummaries } from './setup.js';
import { A, S, scene, settings, view } from './state.js';
import { $, announce, closeModal, closeOverlay } from './ui.js';

const DONE = 'ff.onboardDone', HOW = 'ff.tutorial';
export const onboardingDone = () => { try { return localStorage.getItem(DONE) === '1'; } catch { return true; } };
export const tutorialActive = () => !!t;

const work = () => settings.appMode === 'work';
const touch = () => matchMedia('(pointer: coarse)').matches;
const tap = () => (touch() ? 'Tap' : 'Click');
const flowerRect = () => {
  const s = Math.min(view.W, view.H * 0.9) * 0.85 * scene.scale;
  return { left: scene.cx() - s * 0.38, top: scene.baseY() - s * 0.82, width: s * 0.76, height: s * 0.82 };
};
const fill = (sel, text) => { const el = $(sel); if (!el.value.trim()) { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); } };
const openOptions = (open) => { $(work() ? '#optWork' : '#optStudy').open = open; };
const closeSheet = () => closeModal($('#keysSheet'));

// phase: Back only moves within a phase (a finished demo session cannot be "un-finished").
// action: 'click' = doing it on the highlighted element moves on. prep: run before the app handles that click.
const STEPS = [
  { id: 'mode', phase: 'home', sel: () => '#modeSwitch', action: 'click', title: 'Study or Work?', text: () => `${tap()} one. Study grows flowers from what you remember; Work logs what you get done. This is a practice run: nothing is saved.` },
  { id: 'field', phase: 'home', sel: () => (work() ? '#wIntent' : '#topic'), title: 'Name it', text: () => (work() ? 'Type what you are working on, then Next.' : 'Type what you are studying, then Next.'), enter: () => setTimeout(() => $(work() ? '#wIntent' : '#topic').focus(), 30) },
  { id: 'camera', phase: 'home', sel: () => (work() ? '#setupWork .camChoice' : '#setup .camChoice'), action: 'click', on: '.chips button', title: 'Camera is optional', text: () => `Focus check uses the webcam on this device only. Timer only never opens it. ${tap()} your choice.` },
  { id: 'options', phase: 'home', sel: () => (work() ? '#optWork summary' : '#optStudy summary'), action: 'click', title: 'Options', text: () => `Timer style, detection and performance live here. ${tap()} it.`, enter: () => openOptions(false) },
  { id: 'start', phase: 'home', sel: () => (work() ? '#startWork' : '#startStudy'), action: 'click', title: () => `${tap()} Start`, text: () => 'Begins a demo session, fast-forwarded: one second is about a minute.', enter: () => openOptions(false), prep: () => fill(work() ? '#wIntent' : '#topic', 'Practice run') },
  { id: 'status', phase: 'session', sel: () => ($('#prep:not(.hidden)') ? '#prep' : '#status'), title: 'Status', text: () => 'Shows what Focus Flower sees: focused, away, on a break, or timer only.' },
  { id: 'flower', phase: 'session', rect: flowerRect, title: 'Your flower grows', text: () => 'It grows while you focus and greys out, then waits, when you drift.' },
  { id: 'pause', phase: 'session', sel: () => '#pauseBtn', action: 'click', title: () => `${tap()} Pause`, text: () => 'Space does the same. The clock holds still.' },
  { id: 'tools', phase: 'session', sel: () => '#hud .controls', title: 'Session tools', text: () => 'Break (B) · Away (L) · Camera (K) · Noise · Music (P) · Pop-out widget (W, Chrome / Edge). Work mode adds Meeting (M) and Interruption (I).', enter: () => { if (S.paused) $('#pauseBtn').click(); } },
  { id: 'finish', phase: 'session', sel: () => '#endBtn', action: 'click', title: () => (work() ? 'Finish & wrap up' : 'Finish & recall'), text: () => `${tap()} it when you are done.` },
  { id: 'recall', phase: 'write', sel: () => (work() ? '#wrapDone' : '#recallText'), title: () => (work() ? 'What got done?' : 'What do you remember?'), text: () => 'Write a line or two, then Next. Every line becomes a petal.', enter: () => setTimeout(() => $(work() ? '#wrapDone' : '#recallText').focus(), 80), leave: () => fill(work() ? '#wrapDone' : '#recallText', 'My first point\nMy second point') },
  { id: 'done', phase: 'write2', sel: () => (work() ? '#wrapSave' : '#recallDone'), action: 'click', title: () => (work() ? 'Save the log' : `${tap()} Done`), text: () => 'Turns your lines into petals.' },
  { id: 'plant', phase: 'plant', sel: () => '#saveBtn', action: 'click', skip: work, title: 'Plant it', text: () => 'A quick reflection, then your flower is planted.' },
  { id: 'bloom', phase: 'bloom', sel: () => '#bloom .bloomText', beside: true, title: 'Petals', text: () => 'Your points bloom around the flower. You can save it as an image.' },
  { id: 'garden', phase: 'garden', sel: () => 'header [data-go=garden]', action: 'click', title: () => `Open the Garden`, text: () => 'Study flowers live here and wilt when it is time to revise.' },
  { id: 'today', phase: 'today', sel: () => 'header [data-go=today]', action: 'click', title: () => 'Open Today', text: () => 'Your timeline, daily goal and standup notes.' },
  { id: 'help', phase: 'help', sel: () => '#helpNav', action: 'click', title: 'Shortcuts', text: () => `${tap()} ?  (or press the ? key) to see every shortcut.` },
  { id: 'sheet', phase: 'help', sel: () => '#keysSheet .modalCard', title: 'Every shortcut', text: () => 'The ? button brings this back any time.', enter: () => { if ($('#keysSheet').classList.contains('hidden')) $('#helpNav').click(); } },
  { id: 'settings', phase: 'settings', sel: () => (work() ? '#optWork .replayTour' : '#optStudy .replayTour'), title: 'Settings', text: () => 'Everything is under Options, including “Replay tutorial”. Music is in the top bar. Have a good session!', enter: () => { closeSheet(); go('home'); openOptions(true); } },
];

let t = null;                                                // { i, snapshot, opener, timer }
const val = (v) => (typeof v === 'function' ? v() : v);
const list = () => STEPS.filter((s) => !s.skip?.());
const step = () => list()[t.i];
const target = () => (step().sel ? $(step().sel()) : null);

const root = document.createElement('div');
root.id = 'tour'; root.className = 'hidden';
root.innerHTML = `<div class="tourShade" data-s="t"></div><div class="tourShade" data-s="b"></div><div class="tourShade" data-s="l"></div><div class="tourShade" data-s="r"></div>
  <div class="tourRing"></div>
  <div class="tourCard" role="dialog" aria-labelledby="tourTitle" aria-describedby="tourText">
    <div class="tourHead"><span class="tourCount"></span><button type="button" id="tourSkip">Skip tutorial</button></div>
    <h3 id="tourTitle"></h3><p id="tourText"></p>
    <div class="tourDots" aria-hidden="true"></div>
    <div class="tourNav"><button type="button" class="ghost" id="tourBack">Back</button><button type="button" class="primary" id="tourNext">Next</button></div>
  </div>`;
document.body.append(root);
const card = root.querySelector('.tourCard'), ring = root.querySelector('.tourRing');
const shade = Object.fromEntries([...root.querySelectorAll('.tourShade')].map((e) => [e.dataset.s, e]));
const box = (el, l, top, w, h) => Object.assign(el.style, { left: l + 'px', top: top + 'px', width: Math.max(0, w) + 'px', height: Math.max(0, h) + 'px' });

function place() {
  if (!t) return;
  const W = innerWidth, H = innerHeight, el = target();
  const r = step().rect ? step().rect() : el?.getBoundingClientRect();
  if (!r || !r.width) return;
  const x0 = Math.max(0, r.left - 6), y0 = Math.max(0, r.top - 6), x1 = Math.min(W, r.left + r.width + 6), y1 = Math.min(H, r.top + r.height + 6);
  box(ring, x0, y0, x1 - x0, y1 - y0);
  box(shade.t, 0, 0, W, y0); box(shade.b, 0, y1, W, H - y1); box(shade.l, 0, y0, x0, y1 - y0); box(shade.r, x1, y0, W - x1, y1 - y0);
  ring.classList.toggle('block', !step().action && step().id !== 'field' && step().id !== 'recall');   // look, don't touch
  const cw = card.offsetWidth, ch = card.offsetHeight, m = 12, clampX = (x) => Math.max(m, Math.min(W - cw - m, x));
  let x = clampX((x0 + x1) / 2 - cw / 2), y;
  if (step().beside && x1 + m + cw <= W - m) { x = x1 + m; y = y0; }      // keep what is being described visible
  else if (y1 + m + ch <= H - m) y = y1 + m;
  else if (y0 - m - ch >= m) y = y0 - m - ch;
  else if (x1 + m + cw <= W - m) { x = x1 + m; y = Math.max(m, Math.min(H - ch - m, y0)); }
  else if (x0 - m - cw >= m) { x = x0 - m - cw; y = Math.max(m, Math.min(H - ch - m, y0)); }
  else y = (y0 + y1) / 2 > H / 2 ? m : H - ch - m;          // no room beside it: the far edge of the screen
  Object.assign(card.style, { left: x + 'px', top: Math.max(m, Math.min(H - ch - m, y)) + 'px' });   // never off screen
}

function show() {
  const s = step(), n = list().length;
  s.enter?.();
  root.dataset.step = s.id;
  root.querySelector('.tourCount').textContent = `${t.i + 1} of ${n}`;
  $('#tourTitle').textContent = val(s.title); $('#tourText').textContent = val(s.text);
  root.querySelector('.tourDots').innerHTML = list().map((_, i) => `<i class="${i === t.i ? 'on' : i < t.i ? 'past' : ''}"></i>`).join('');
  $('#tourBack').style.visibility = t.i && list()[t.i - 1].phase === s.phase ? 'visible' : 'hidden';
  $('#tourNext').textContent = t.i === n - 1 ? 'Finish' : s.action ? 'Do it for me' : 'Next';
  announce(`Step ${t.i + 1} of ${n}. ${val(s.title)}. ${val(s.text)}`);
  target()?.scrollIntoView({ block: 'center', inline: 'nearest' });
  place();
  if (!['field', 'recall'].includes(s.id)) $('#tourNext').focus();
}
function advance() {
  if (!t) return;
  step().leave?.();
  if (t.i >= list().length - 1) return end('completed');
  t.i++; show();
}
function doNext() {
  const s = step();
  if (s.action !== 'click') return advance();
  const el = target();
  const hit = s.on ? (el.querySelector(s.on + '.on') || el.querySelector(s.on)) : s.id === 'mode' ? el.querySelector('button.on') : el;
  hit.click();                                               // the listener below moves on
}

export function startTutorial() {
  if (t) return;
  if (S.active) return false;
  setSandbox(true);                                          // from here on nothing is written to storage
  t = { i: 0, snapshot: structuredClone(settings), opener: document.activeElement };
  document.body.classList.add('tutoring');
  root.classList.remove('hidden');
  go('home');
  t.timer = setInterval(place, 200);                         // layout moves (screens, fonts, HUD) while the tour is open
  setTimeout(() => { if (t) show(); }, 30);
  return true;
}
function end(how) {
  if (!t) return;
  const { snapshot, timer } = t;
  clearInterval(timer); t = null;
  root.classList.add('hidden'); document.body.classList.remove('tutoring');
  closeSheet(); closeOverlay();
  if (S.active) stopSession();
  S.finishing = false;
  A.detector?.stop();
  const appMode = settings.appMode;                          // the one choice worth keeping: Study or Work
  for (const k of Object.keys(settings)) delete settings[k];
  Object.assign(settings, snapshot, { appMode });
  setSandbox(false);
  saveSettings(settings);
  try { localStorage.setItem(DONE, '1'); localStorage.setItem(HOW, how); } catch { /* ignore */ }
  for (const id of ['#topic', '#goal', '#wIntent']) $(id).value = '';
  openOptions(false); applyAppMode(); updateSummaries();
  setIdleChrome(); showScreen('home'); showHome(); scrollTo(0, 0);
  $(work() ? '#wIntent' : '#topic').focus();
}

$('#tourNext').onclick = doNext;
$('#tourBack').onclick = () => { if (t?.i) { t.i--; show(); } };
$('#tourSkip').onclick = () => end('skipped');
addEventListener('resize', place);
addEventListener('scroll', place, { passive: true, capture: true });
// doing the real thing moves on
document.addEventListener('click', (e) => {
  if (!t || root.contains(e.target)) return;
  const s = step();
  if (s.action !== 'click' || !e.target.closest(s.sel()) || (s.on && !e.target.closest(s.on))) return;
  s.prep?.();
  const at = t.i;
  setTimeout(() => { if (t && t.i === at) advance(); }, 60);   // after the app's own handler
}, true);
addEventListener('keydown', (e) => {
  if (!t) return;
  const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
  if (e.key === 'Escape') { stop(); end('skipped'); }
  else if (e.key === 'Enter' && e.target.id && ['topic', 'wIntent'].includes(e.target.id)) { stop(); if (step().id === 'field') advance(); }
  else if (e.key === '?' && step().id === 'help') { stop(); $('#helpNav').click(); }
  else if (e.key === 'Tab') {                                // cycle: highlighted control(s), then the tip
    const el = ring.classList.contains('block') ? null : target();
    const q = 'button, input, textarea, select, summary';
    const f = [...(el ? (el.matches(q) ? [el] : [...el.querySelectorAll(q)]) : []), ...card.querySelectorAll('button')].filter((x) => !x.disabled && x.offsetParent !== null && getComputedStyle(x).visibility !== 'hidden');
    const i = f.indexOf(document.activeElement);
    stop(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
  } else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && !['Enter', ' ', 'Shift'].includes(e.key)) e.stopImmediatePropagation();   // no app shortcuts mid-tour
}, true);
