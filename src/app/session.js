// The live session engine: start / resume / stop, the ticker, tick() and its helpers, accounting, HUD refresh, autosave.
import { chime } from '../audio.js';
import { noise, noiseName, noiseOn, sessionOver, setBreak } from '../music/player.js';
import { FocusDetector } from '../detector.js';
import { Flower, PALETTES } from '../flower.js';
import { clearLive, isSandbox, loadLive, loadSessions, saveLive, saveSettings } from '../store.js';
import { endBreak, endEyeBreak, showBreakOverlay, showEyeOverlay, startBreak, startEyeBreak } from './breaks.js';
import { notify, setIdleChrome, showCards, updateChrome } from './chrome.js';
import { registerGap, showGapCard } from './gap.js';
import { go, showScreen } from './nav.js';
import { A, DISTRACTED, GOOD, NEUTRAL, NUDGES, S, STATUS_TEXT, UNTRACKED, camSettled, clockText, closeEvent, currentTask, detectGap, distTotal, fitSessionScene, focusClockText, freeze, growthNow, hudH, isWorkS, phaseLabel, resetStretch, scene, scoreNow, settings, statusKey, statusLabel, tasksDone, view } from './state.js';
import { Q } from './quality.js';
import { placeAside, showReflect, startRecall } from './study.js';
import { $, $$, announce, anyModalOpen, clamp, closeOverlay, esc, fmt, hideNudge, initIcons, mins, setAccent, setIcon, setText, showNudge, toast } from './ui.js';
import { dur, isoDate, reconcile } from '../worklog.js';
import { closeWidget, initWidgetUi, toggleWidget } from './widgetui.js';
import { showWrapup } from './work.js';
export const video = $('#cam');
initIcons();
// The flower is sized from the space the HUD leaves, so refit whenever the HUD or the window changes size.
const hudEl = $('#hud');
const refit = () => { hudH.v = hudEl.offsetHeight || hudH.v; document.body.style.setProperty('--hud-h', hudH.v + 'px'); if (S.active && A.screen === 'session') fitSessionScene(); };
if (typeof ResizeObserver === 'function') new ResizeObserver(refit).observe(hudEl);
addEventListener('resize', refit);
// "Show camera mirror" (a setting, off by default): the ASCII mirror is only drawn while it is visible.
export const syncMirror = () => $('#mirrorBox').classList.toggle('hidden', !(S.active && S.cam && settings.showMirror && Q.p.mirror));
export function setCamIcon() {
  const on = !!S.cam;
  setIcon($('#camBtn'), on ? 'cam' : 'camoff', on ? 'Camera on: switch to timer only (K)' : 'Timer only: turn the camera on (K)');
  $('#camBtn').classList.toggle('on', !on);
}
export function setBreakIcon() { setIcon($('#breakBtn'), 'brk', S.mode === 'pomodoro' ? 'Break now (B)' : 'Take a break (B)'); }
export function setPauseIcon() { setIcon($('#pauseBtn'), S.paused ? 'play' : 'pause', S.paused ? 'Resume (Space)' : 'Pause (Space)'); $('#pauseBtn').classList.toggle('on', !!S.paused); }
export function setNoiseIcon() { setIcon($('#noiseBtn'), 'noise', `${noiseName()}: ${noiseOn ? 'on' : 'off'}`); $('#noiseBtn').classList.toggle('on', noiseOn); }
export function setMeetIcon() {
  const on = S.meeting && S.offKind === 'meeting';
  setIcon($('#meetBtn'), 'meet', on ? 'End meeting (M)' : 'Meeting mode (M)'); $('#meetBtn').classList.toggle('on', on);
}
export function setAwayIcon() {
  const lunch = S.meeting && S.offKind === 'lunch';
  setIcon($('#awayBtn'), 'away', lunch ? 'Back from away (L)' : 'Away / lunch: releases the camera, not counted (L)'); $('#awayBtn').classList.toggle('on', lunch);
}
// Bookkeeping added in round 7: camera coverage, time reconciliation, the meeting / away timer and the break-suggestion ladder.
const TRACKING_INIT = (cam) => ({ camAtStart: !!cam, camSec: 0, trackedSec: 0, calFocused: 0, breakSpent: 0, offSec: 0, camReadyAt: null, suggestAt: 3600, suggestN: 0, stretchNotified: false });
export const GAP_MS = 3000;               // a tick this late = page was suspended / computer slept
export const GAP_PROMPT_MS = 120000;      // ...and this late = ask what to do with the missing time
export const IDLE_UNKNOWN_MS = 10 * 60000; // 10 min with no usable detection = also ask
export const TICK_MS = 200;               // fastest ticker period (also gives ~5 detections per second)
export const IDLE_TICK_MS = 1000;         // timer only / paused / break: nothing to read, just keep the clock

// ----- starting, resuming, stopping -----
export async function startSession(topic, goal) {
  const palette = loadSessions().length % PALETTES.length;
  const now = Date.now();
  for (const k of Object.keys(S)) delete S[k];            // fresh state
  Object.assign(S, {
    active: true, finishing: false, id: 's' + now.toString(36), topic, goal, palette, seed: now % 100000,
    kind: 'study', sound: settings.nudgeSound, eye: settings.eyeBreak, startedAt: now,
    type: settings.type, mode: settings.mode, cam: settings.useCam, phone: settings.usePhone,
    focusSec: settings.focusMin * 60, breakSec: settings.breakMin * 60, rounds: settings.rounds,
    round: 1, phase: 'focus', phaseStart: now, phaseEnd: null, eyeEnd: 0, lastTick: now,
    total: 0, focused: 0, unknown: 0, neutral: 0, calibT: 0, paused: false,
    dist: { away: 0, phone: 0, lookingAway: 0, sleepy: 0 }, events: [], cur: null,
    state: settings.useCam ? 'calibrating' : 'off', fatigue: 0, fatiguePeak: 0,
    sinceEye: 0, tiredT: 0, tiredOffered: false, breaks: 0,
    meeting: false, offKind: null, lunchSec: 0, gapSec: 0, gaps: [], gap: null, lastDetectAt: now, ...TRACKING_INIT(settings.useCam),
  });
  S.phaseEnd = S.mode === 'pomodoro' ? now + S.focusSec * 1000 : null;
  S.target = S.mode === 'pomodoro' ? S.focusSec * S.rounds : 50 * 60;
  if (isSandbox()) makeDemo('flowtime');
  await bootSession(false);
}

// Work session: same engine as Study, with tasks, meetings and interruptions on top.
export async function startWorkSession(intent, tasks) {
  const w = settings.work;
  const palette = loadSessions().length % PALETTES.length;
  const now = Date.now();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, {
    active: true, finishing: false, kind: 'work', id: 'w' + now.toString(36), topic: intent, goal: '', palette, seed: now % 100000,
    type: 'work', mode: w.timer, cam: w.useCam, phone: w.usePhone, single: w.single, awaySec: w.awaySec,
    sound: w.nudgeSound, eye: w.eyeBreak, startedAt: now,
    focusSec: w.focusMin * 60, breakSec: w.breakMin * 60, rounds: w.rounds,
    round: 1, phase: 'focus', phaseStart: now, phaseEnd: null, eyeEnd: 0, lastTick: now,
    total: 0, focused: 0, unknown: 0, neutral: 0, calibT: 0, paused: false,
    dist: { away: 0, phone: 0, lookingAway: 0, sleepy: 0 }, events: [], cur: null,
    state: w.useCam ? 'calibrating' : 'off', fatigue: 0, fatiguePeak: 0,
    sinceEye: 0, tiredT: 0, tiredOffered: false, breaks: 0,
    meeting: false, offKind: null, meetingSec: 0, meetings: 0, interruptedSec: 0, graceUntil: 0, sinceSuggest: 0,
    lunchSec: 0, gapSec: 0, gaps: [], gap: null, lastDetectAt: now, ...TRACKING_INIT(w.useCam),
    interruptions: [], tasks: tasks.map((text, i) => ({ id: i + 1, text, done: false })),
  });
  S.phaseEnd = S.mode === 'pomodoro' ? now + S.focusSec * 1000 : null;
  S.target = S.mode === 'pomodoro' ? S.focusSec * S.rounds : 3600;
  if (isSandbox()) makeDemo('open');
  await bootSession(false);
}

// Tutorial demo: fast-forwarded (1 s is about 1 min), no break offers, sounds or alerts. The sandbox keeps it out of storage.
const DEMO_SPEED = 60;
function makeDemo(mode) {
  Object.assign(S, { demo: true, camAtStart: false, mode, phaseEnd: null, target: 900, sound: false, eye: false, tiredOffered: true, suggestAt: Infinity });
}
function fastForward(dtMs) {
  if (!S.demo || S.phase !== 'focus' || S.focused > 1200) return;
  const extra = dtMs * (DEMO_SPEED - 1);
  S.phaseStart -= extra; S.focused += extra / 1000; S.total += extra / 1000;
}

export async function resumeCamera() {
  if (!S.cam || !A.detector || S.retrying) return;
  S.retrying = true;
  try { await A.detector.start({ phone: S.phone && Q.p.phone }); A.detector.clearTimers(); }
  catch { S.retryAt = Date.now(); }                       // tick() shows "camera busy" and keeps retrying
  S.retrying = false;
}
// Meeting (work) and Away / lunch (both modes) share one mechanism: the camera is released,
// nothing is flagged, the flower neither grows nor greys, and the phase / focus clock holds still (a separate timer counts the time away).
export function setOffline(kind, on) {
  if (!S.active || S.phase === 'break') return;
  if (kind === 'meeting' && S.kind !== 'work') return;
  if (on === !!S.meeting || (!on && S.offKind !== kind)) return;
  S.meeting = on; S.offKind = on ? kind : null;
  closeEvent(); hideNudge(); setPrep(0);
  if (on) {
    if (kind === 'meeting') S.meetings++;
    S.offSec = 0;                                            // the separate meeting / away duration timer starts at zero
    S.busy = false;
    if (S.cam) A.detector?.stop();                           // let the other app have the camera
    S.state = kind === 'lunch' ? 'lunch' : 'meeting';
    if (kind === 'lunch') { S.sinceEye = 0; resetStretch(); }
  } else {
    S.state = S.cam ? 'calibrating' : 'off';
    S.lastDetectAt = Date.now();
    resumeCamera();
  }
  S.lastTick = Date.now();
  if (S.sound) chime('soft');
  toast(on ? (kind === 'lunch' ? '🍴 Away: time is logged as away, the flower waits for you.' : '📞 Meeting mode: nothing is flagged, the flower holds still.')
    : 'Back to work. Detection resumed.', 2400);
  refresh(); A.widget?.update(); persist();
}
export const setMeeting = (on = !(S.meeting && S.offKind === 'meeting')) => setOffline('meeting', on);
export const setAway = (on = !(S.meeting && S.offKind === 'lunch')) => setOffline('lunch', on);
$('#meetBtn').onclick = () => setMeeting();
$('#awayBtn').onclick = () => setAway();
$('#camMeeting').onclick = () => setMeeting(true);

let reasonTimer = null;
const hideIntReason = () => { clearTimeout(reasonTimer); $('#intReason').classList.add('hidden'); };
export function logInterruption(reason = '') {
  if (!isWorkS() || S.phase === 'break') return;
  const it = { at: Date.now(), reason };
  S.interruptions.push(it);
  S.graceUntil = it.at + 90000;                           // looking/walking away right now isn't penalised
  closeEvent(); hideNudge();
  const box = $('#intReason');
  box.innerHTML = '<span class="muted small">Logged. Who/what?</span>' +
    ['colleague', 'call', 'chat', 'other'].map((r) => `<button type="button" data-r="${r}">${r}</button>`).join('');
  box.classList.remove('hidden');
  box.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    it.reason = b.dataset.r; box.classList.add('hidden'); persist(); toast('⚡ ' + it.reason, 1200);
  };
  clearTimeout(reasonTimer); reasonTimer = setTimeout(() => box.classList.add('hidden'), 8000);
  refresh(); A.widget?.update(); persist();
}
$('#intBtn').onclick = () => logInterruption();

// Shared by new + resumed sessions: builds the UI and starts the ticker / camera.
export async function bootSession(resumed) {
  setAccent(S.palette);
  scene.flower = new Flower({ seed: S.seed, palette: S.palette, petals: 8, density: 0.65 });
  Object.assign(scene, { growth: resumed ? growthNow() : 0, health: 1, bloom: 0, wilt: 0, targetWilt: 0, cx: () => view.W / 2, baseY: () => scene.baseYv, scale: 1, dim: 1 });
  $('#sTopic').textContent = S.topic;
  $('#sGoal').textContent = S.goal ? '🎯 ' + S.goal : '';
  const work = S.kind === 'work';
  $('#workBlock').classList.toggle('hidden', !work);
  $$('.workOnly').forEach((el) => el.classList.toggle('hidden', !work));
  $('#intReason').classList.add('hidden');
  $('#scoreLbl').textContent = work ? 'interruptions' : 'focus score';
  $('#growLbl').textContent = work ? 'tasks done' : 'grown';
  $('#endBtn').textContent = work ? 'Finish & wrap up' : 'Finish & recall';
  setBreakIcon(); setNoiseIcon(); setPauseIcon(); setMeetIcon(); setAwayIcon();
  syncMirror(); setCamIcon();
  $('#gapCard').classList.add('hidden');
  if (S.gap) showGapCard();
  $('#overlay').classList.add('hidden');
  $('#camNotice').classList.add('hidden');
  setPrep(0);
  hideNudge();
  initWidgetUi();
  go('session');
  refit();
  setBreak(S.phase === 'break');
  if (S.phase === 'break') showBreakOverlay();
  else if (S.eyeEnd) showEyeOverlay();
  S.shownKey = null;
  S.lastDetectAt = Date.now();
  refresh();
  startTicker();
  persist();
  showCards();
  if (S.cam) await startCamera();
}

// "Preparing camera… 1/3" card with a progress ring while the camera, the face model and calibration come up.
const PREP_STEPS = ['camera', 'face model', 'look at your screen'];
let prepStep = 0;
export function setPrep(step) {
  prepStep = step;
  const el = $('#prep');
  el.classList.toggle('hidden', !step);
  if (!step) return;
  el.querySelector('.txt').textContent = `Preparing camera… ${step}/3 ${PREP_STEPS[step - 1]}`;
  el.querySelector('.fg').style.strokeDashoffset = String(56.55 * (1 - (step - 0.4) / 3));
}

// The detector follows the quality tier: how often it looks, how big the frames are, whether the (heavy) phone model runs.
function tuneDetector() {
  const d = A.detector;
  if (!d) return;
  d.gapFn = detectGap; d.frameW = Q.p.frame; d.camSize = Q.p.cam;
}
Q.onChange(() => {
  if (!S.active) return;
  tuneDetector(); syncMirror();
  if (S.cam && A.detector?.modelsReady) {
    A.detector.setPhone(S.phone && Q.p.phone);
    if (S.phone && !Q.p.phone && !S.phoneNoted) { S.phoneNoted = true; toast('Phone detection is paused to keep this computer smooth (Options → Performance).', 4000); }
  }
});

export async function startCamera() {
  A.detector ||= new FocusDetector(video);
  A.detector.reset();
  tuneDetector();
  if (S.kind === 'work') A.detector.setProfile('work', { awaySec: S.awaySec, single: S.single });
  else A.detector.setProfile(S.type);
  if (S.meeting) return;                                   // resumed in the middle of a meeting: camera stays free
  try {
    S.camReadyAt = null;
    setStatus('calibrating', 'Preparing camera…');
    setPrep(1);
    await A.detector.start({ phone: S.phone && Q.p.phone, onStatus: (msg, step) => { if (step) setPrep(step); if (msg) setStatus('calibrating', 'Preparing camera… ' + msg.replace(/…$/, '').toLowerCase()); } });
    A.detector.reset();
    S.camReadyAt = Date.now(); setStatus('calibrating');
    if (S.phone && !Q.p.phone && !S.phoneNoted) { S.phoneNoted = true; toast('Phone detection is off on this performance level (Options → Performance).', 4000); }
    setPrep(3);                                            // models loaded; the detector now calibrates to your face
  } catch (err) {
    setPrep(0);
    console.warn('Camera start failed:', err);
    if (A.detector.camError === 'busy') {
      S.retryAt = Date.now();                              // tick() keeps retrying + shows the notice
      toast('Camera is busy (meeting app?). Retrying in the background.', 4000);
    } else {
      A.detector.stop();
      S.cam = false; S.state = S.meeting ? 'meeting' : 'off';
      syncMirror();
      toast('Camera not available, so continuing in honour mode.', 4000);
    }
  }
}

export async function retryCamera() {
  if (!S.active || !S.cam || S.retrying) return;
  S.retrying = true;
  try {
    A.detector.stop();
    await A.detector.start({ phone: S.phone && Q.p.phone });
    A.detector.reset();
    toast('Camera is back');
  } catch { /* still busy; tick() tries again in 15 s */ }
  S.retrying = false; S.retryAt = Date.now();
}
$('#retryCam').onclick = () => { S.retryAt = 0; retryCamera(); };

// Tear down camera/ticker. Models stay loaded in `detector` for the next session.
export function stopSession() {
  S.active = false;
  setPrep(0);
  stopTicker();
  hideIntReason();
  A.detector?.stop();
  sessionOver();
  closeWidget();
  setIdleChrome();
}

// ----- the ticker (Web Worker, with setInterval fallback) -----
let worker = null, fallbackTimer = null, tickKey = '';
const reading = () => S.cam && !S.paused && !S.meeting && S.phase === 'focus' && !S.eyeEnd;
const wantedTickMs = () => (reading() ? clamp(Math.round(detectGap()), TICK_MS, document.hidden ? IDLE_TICK_MS : IDLE_TICK_MS / 2) : IDLE_TICK_MS);
// Slow ticks are aligned to the session's own seconds (phaseStart), so the clock changes right on time.
const tickPlan = () => { const ms = wantedTickMs(); return { ms, at: ms === IDLE_TICK_MS && !S.paused && !S.meeting && !S.eyeEnd ? S.phaseStart % 1000 : null }; };
function retuneTicker() {
  if (!worker) return;
  const p = tickPlan(), key = p.ms + ':' + p.at;
  if (key !== tickKey) { tickKey = key; worker.postMessage({ cmd: 'start', ...p }); }
}
export function startTicker() {
  stopTicker();
  const fallback = () => { worker?.terminate(); worker = null; if (!fallbackTimer) fallbackTimer = setInterval(tick, IDLE_TICK_MS / 2); };
  try {
    worker = new Worker(new URL('../ticker.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = tick;
    worker.onerror = fallback;
    tickKey = '';
    retuneTicker();
  } catch { fallback(); }
}
export function stopTicker() {
  if (worker) { worker.postMessage({ cmd: 'stop' }); worker.terminate(); worker = null; }
  clearInterval(fallbackTimer); fallbackTimer = null;
}

// ----- autosave / resume -----
export function persist() {
  if (!(S.active || S.finishing)) return;
  S.savedAt = Date.now();
  saveLive({ savedAt: S.savedAt, S });
}
addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => { if (S.active) { if (!document.hidden) refresh(); retuneTicker(); } });
addEventListener('beforeunload', (e) => { if (S.active && !S.demo) { persist(); e.preventDefault(); e.returnValue = ''; } });

export const LIVE_MAX_AGE = 12 * 3600 * 1000;
export function showResumeCard() {
  const el = $('#resumeCard');
  const live = S.active || S.finishing ? null : loadLive();
  if (live && (Date.now() - live.savedAt > LIVE_MAX_AGE || !live.S?.id)) { clearLive(); }
  else if (live) {
    const ago = Math.max(1, Math.round((Date.now() - live.savedAt) / 60000));
    const lw = live.S.kind === 'work';
    el.innerHTML = `<b>Resume ${lw ? 'work' : 'session'} on ${esc(live.S.topic)}?</b>
      <span class="muted small">${mins(live.S.focused)} focused${lw ? ` · ${(live.S.tasks || []).filter((t) => t.done).length}/${(live.S.tasks || []).length} tasks` : ''} · saved ${ago < 90 ? ago + ' min' : Math.round(ago / 60) + ' h'} ago</span>
      <div class="row"><button class="primary" id="rsResume">Resume</button>
      <button class="ghost" id="rsFinish">${lw ? 'Finish &amp; wrap up' : 'Finish &amp; recall'}</button>
      <button class="ghost" id="rsDiscard">Discard</button></div>`;
    el.classList.remove('hidden');
    $('#rsResume').onclick = () => resumeSession(live, false);
    $('#rsFinish').onclick = () => resumeSession(live, true);
    $('#rsDiscard').onclick = () => { clearLive(); el.classList.add('hidden'); };
    return;
  }
  el.classList.add('hidden');
}
export async function resumeSession(live, finish) {
  const now = Date.now();
  const closedFor = now - live.savedAt;                    // time the page was closed doesn't count
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, live.S, { active: true, retrying: false });
  S.sound ??= settings.nudgeSound; S.eye ??= settings.eyeBreak;          // sessions saved by round 1
  Object.assign(S, { camReadyAt: null, breakSpent: S.breakSpent || 0, camSec: S.camSec || 0, trackedSec: S.trackedSec || 0, offSec: S.offSec || 0, suggestAt: S.suggestAt ?? 3600, suggestN: S.suggestN || 0 });
  S.phaseStart += closedFor;
  if (S.phaseEnd) S.phaseEnd += closedFor;
  if (S.eyeEnd) S.eyeEnd += closedFor;
  S.lastTick = now;
  $('#resumeCard').classList.add('hidden');
  if (finish || S.finishing) { S.finishing = false; S.endedAt = S.endedAt || live.savedAt; endSession(); return; }
  await bootSession(true);
}

export function setStatus(state, text) {
  const el = $('#status');
  el.className = 'status ' + state;
  el.querySelector('span').textContent = text || statusLabel(state);
  S.shownKey = state;
  if (state !== 'calibrating') announce(el.querySelector('span').textContent);
}

// ----- controls -----
export function togglePause() {
  if (!S.active) return;
  S.paused = !S.paused;
  setPauseIcon();
  S.lastTick = Date.now();
  refresh(); A.widget?.update();
}
$('#pauseBtn').onclick = togglePause;
// Mid-session camera switch: off releases the webcam light at once and counts time on trust; on runs the normal prepare + calibrate flow.
export async function setCamera(on = !S.cam) {
  if (!S.active || on === !!S.cam) return;
  if (on) {
    S.cam = true; S.camUserOff = false; S.camAtStart = true; S.busy = false; S.retrying = false;
    if (!S.meeting) { S.state = 'calibrating'; S.lastDetectAt = Date.now(); }
    toast('Camera on: calibrating…', 1800);
    syncMirror(); setCamIcon(); refresh(); A.widget?.update(); persist();
    await startCamera();
  } else {
    S.cam = false; S.camUserOff = true; S.busy = false; S.camReadyAt = null; S.fatigue = 0; S.tiredT = 0;
    A.detector?.stop(); setPrep(0);
    if (!S.meeting) S.state = 'off';
    hideNudge();
    toast('Timer only: camera off, time counts on trust.', 2200);
    syncMirror(); setCamIcon(); refresh(); A.widget?.update(); persist();
  }
}
$('#camBtn').onclick = () => setCamera();
$('#breakBtn').onclick = () => startBreak();
$('#noiseBtn').onclick = () => noise(!noiseOn, { fromSession: true });
$('#endBtn').onclick = () => endSession();
addEventListener('keydown', (e) => {
  if (A.screen !== 'session' || !S.active || anyModalOpen() || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.code === 'Space') { if (e.target === document.body) { e.preventDefault(); $('#pauseBtn').click(); } }
  else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (e.code === 'KeyW') toggleWidget();
  else if (e.code === 'KeyK') setCamera();
  else if (e.code === 'KeyM') setMeeting();
  else if (e.code === 'KeyL') setAway();
  else if (e.code === 'KeyI') logInterruption();
  else if (e.code === 'KeyB') startBreak();
  else if (e.code === 'KeyD') { if (!$('#taskBtn').disabled && S.kind === 'work') $('#taskBtn').click(); }
  else if (e.code === 'KeyC') { settings.showMirror = !settings.showMirror; saveSettings(settings); syncMirror(); toast(!settings.showMirror ? 'Camera mirror off' : Q.p.mirror ? 'Camera mirror on' : 'The camera mirror is off at this performance level (Options → Performance).', 2400); }
});

// ----- the clock -----
// Reads the camera (only at most ~5x/s inside the detector). Returns a state name.
export function readDetector() {
  if (!S.cam || !A.detector) return 'off';
  const r = A.detector.update();
  if (A.detector.camError) return 'camBusy';
  if (!A.detector.ready) return 'calibrating';
  S.fatigue = r.fatigue;
  S.fatiguePeak = Math.max(S.fatiguePeak, r.fatigue);
  return r.state;
}

export function tick() {
  if (!S.active) return;
  const now = Date.now();
  const dtMs = Math.max(0, now - S.lastTick);
  const gap = dtMs > GAP_MS;

  if (S.paused) return tickPaused(now, dtMs);
  if (S.meeting) return tickAway(now, dtMs);                             // meeting + away: the focus clock holds still (also covers a laptop sleeping)
  if (dtMs > GAP_PROMPT_MS) return tickAfterSuspend(now);

  // Detection can't have run during a gap: that time is 'unknown' (not focused) unless the camera is off.
  const det = !gap && S.phase === 'focus' && !S.eyeEnd && !S.meeting ? readDetector() : null;
  checkStuckCamera(det, now, dtMs);
  advance(now, stateResolver(now, gap, det));
  if (!S.active) return;                                   // a Pomodoro may have just ended the session
  fastForward(dtMs);
  if (gap) S.sinceEye = 0;

  if (S.phase === 'focus' && !S.eyeEnd && det) {
    handleBusyCamera(det, now);
    checkTiredness(dtMs / 1000, now);
  }
  suggestWorkBreak();
  checkEyeBreak();

  S.lastTick = now;
  softRefresh(now);
  autosaveIfDue(now);
  retuneTicker();
}

const autosaveIfDue = (now) => { if (now - (S.savedAt || 0) >= 5000) persist(); };

// Paused: the phase clock holds still.
function tickPaused(now, dtMs) {
  freeze(dtMs); S.lastTick = now; softRefresh(now); retuneTicker();
}

// Meeting / away: logged as its own kind of time, the phase clock is frozen, nothing else runs.
function tickAway(now, dtMs) {
  const dt = dtMs / 1000, lunch = S.offKind === 'lunch';
  S.total += dt; S.offSec = (S.offSec || 0) + dt;
  if (lunch) { S.lunchSec += dt; S.state = 'lunch'; S.sinceEye = 0; } else { S.meetingSec += dt; S.state = 'meeting'; }
  freeze(dtMs); S.lastTick = now;
  softRefresh(now);
  autosaveIfDue(now);
  retuneTicker();
}

// The computer slept / the page was suspended for minutes: don't silently keep or lose that time, ask.
function tickAfterSuspend(now) {
  registerGap(S.lastTick, now);
  S.lastTick = now; S.lastDetectAt = now;
  A.detector?.clearTimers();
  refresh(); A.widget?.update(); persist();
}

// Camera frames not usable for 10+ minutes (e.g. tab frozen in the background): also ask about that stretch.
function checkStuckCamera(det, now, dtMs) {
  if (det !== 'unknown') { S.lastDetectAt = now; return; }
  if (now - S.lastDetectAt <= IDLE_UNKNOWN_MS) return;
  const ms = now - S.lastDetectAt;
  const done = Math.max(0, ms - dtMs) / 1000;
  S.total = Math.max(0, S.total - done); S.unknown = Math.max(0, S.unknown - done);   // it had been counted as 'unknown'
  registerGap(S.lastDetectAt, now);
  S.lastDetectAt = now;
}

// Which state the elapsed time is booked under (used by advance()).
function stateResolver(now, gap, det) {
  const fallbackState = S.cam ? (gap ? 'unknown' : 'calibrating') : 'off';
  return () => {
    if (S.meeting) return S.offKind === 'lunch' ? 'lunch' : 'meeting';
    let st = gap ? (S.cam ? 'unknown' : 'off') : (det ?? fallbackState);
    if (st === 'unknown' && S.cam && !camSettled(now)) st = 'calibrating';     // still loading / first 20 s: preparing, not "not responding"
    // just after you log an interruption, leaving the desk / looking away isn't held against you
    return S.kind === 'work' && now < S.graceUntil && DISTRACTED.has(st) ? 'interrupted' : st;
  };
}

// Camera taken by another app: notify once, retry every 15 s.
function handleBusyCamera(det, now) {
  if (det !== 'camBusy') { S.busy = false; return; }
  if (!S.busy) {
    S.busy = true; S.retryAt = now;
    notify('Camera busy', S.kind === 'work' ? 'Another app took the camera. In a meeting? Open Focus Flower and switch to meeting mode (M).' : 'Another app (meeting?) is using the camera. Focus time pauses counting.', 'cam');
  }
  if (!S.retrying && now - S.retryAt > 15000) retryCamera();
}

// Fatigue-aware break suggestion (eyes closing / yawns for 20 s, or 90 min of Flowtime).
function checkTiredness(dt, now) {
  if (S.cam && S.fatigue > 0.5) S.tiredT += dt; else S.tiredT = Math.max(0, S.tiredT - dt);
  const longFlow = S.kind !== 'work' && S.mode === 'flowtime' && (now - S.phaseStart) > 90 * 60000;
  if (S.tiredOffered || !(S.tiredT > 20 || longFlow) || S.cur) return;
  S.tiredOffered = true;
  const going = dur((now - S.phaseStart) / 1000);
  showNudge(`${longFlow ? `You've been going for ${going}.` : 'You look tired (more eye closing and yawns).'} A break now will make the next block better.<br><button class="primary" id="tiredBreak">Take a break</button>`);
  $('#tiredBreak').onclick = () => startBreak();
  notify('Time for a break?', longFlow ? `${going} of flow. A rest will help.` : 'Your eyes are closing more and you yawned. A short break will help.', 'tired');
}

// Work, Open / Flowtime: a gentle, dismissable break suggestion once you have worked a stretch without resting.
// Only the first one of a stretch sends a desktop notification; later ones are quiet in-app cards, spaced 60, 90, then every 120 minutes.
// "Snooze" waits 30 more minutes; "Not today" switches the suggestions off until tomorrow.
export const BREAK_SPACING_MIN = [60, 90, 120];
const BREAK_OFF = 'ff.breakOff';
export const breaksOffToday = (now = Date.now()) => { try { return localStorage.getItem(BREAK_OFF) === isoDate(now); } catch { return false; } };
function suggestWorkBreak() {
  if (!(S.kind === 'work' && S.mode !== 'pomodoro' && S.phase === 'focus' && !S.meeting && !S.cur) || S.sinceSuggest < (S.suggestAt ?? 3600)) return;
  if (breaksOffToday()) { S.suggestAt = S.sinceSuggest + 15 * 60; return; }          // checked rarely: a quarter-hour at a time
  const n = S.suggestN = (S.suggestN || 0) + 1;
  S.suggestAt = S.sinceSuggest + BREAK_SPACING_MIN[Math.min(n, BREAK_SPACING_MIN.length - 1)] * 60;
  const going = dur(S.sinceSuggest);
  showNudge(`You've been going for ${going}. Stand up, drink water, rest your eyes.<br><button class="primary" id="gentleBreak">Take break</button> <button class="ghost" id="gentleSnooze">Snooze 30 min</button> <button class="ghost" id="gentleOff">Not today</button>`, n > 1);
  $('#gentleBreak').onclick = () => startBreak();
  $('#gentleSnooze').onclick = () => { S.suggestAt = S.sinceSuggest + 30 * 60; hideNudge(); toast('Snoozed for 30 minutes', 1600); };
  $('#gentleOff').onclick = () => { try { localStorage.setItem(BREAK_OFF, isoDate(Date.now())); } catch { /* ignore */ } hideNudge(); toast('No break suggestions for the rest of today', 2200); };
  if (!S.stretchNotified) { S.stretchNotified = true; notify('Time for a break?', `You've been going for ${going}. A short break helps.`, 'tired'); }
}

// 20-20-20 reminder (screen-based study types).
function checkEyeBreak() {
  if (S.eye && !S.meeting && S.type !== 'paper' && S.phase === 'focus' && !S.eyeEnd && S.sinceEye >= 20 * 60) startEyeBreak();
}

// DOM updates are cheap but not free: only when the clock shows a new second (or a second has passed), so at most ~1/s.
export function softRefresh(now) {
  const c = clockText();
  if (c === S.shownClock && S.state === S.shownState && now - (S.refreshedAt || 0) < 1000) return;
  S.refreshedAt = now; S.shownClock = c; S.shownState = S.state;
  if (document.hidden && !A.widget) { updateChrome(); return; }          // nobody can see the HUD: only the tab title / icon
  refresh();
  A.widget?.update();
}

// Walks time forward from S.lastTick to `now`, splitting at phase / eye-break boundaries,
// so a long gap still ends a pomodoro exactly when it should have ended.
export function advance(now, stateOf) {
  let cur = S.lastTick;
  for (let i = 0; i < 24 && S.active && cur < now; i++) {
    if (S.eyeEnd) {                                          // eye break: phase timer is frozen
      const to = Math.min(now, S.eyeEnd);
      freeze(to - cur); S.total += (to - cur) / 1000; S.breakSpent = (S.breakSpent || 0) + (to - cur) / 1000; cur = to;
      if (cur >= S.eyeEnd) endEyeBreak();
      continue;
    }
    const ends = S.phaseEnd && S.phaseEnd <= now;
    const to = ends ? Math.max(cur, S.phaseEnd) : now;
    account((to - cur) / 1000, stateOf());
    cur = to;
    if (ends) onPhaseEnd(to);
  }
  S.lastTick = now;
}

export function onPhaseEnd(at) {
  if (S.phase === 'break') { endBreak(at, true); return; }
  if (S.meeting) { S.phaseEnd = at + 60000; return; }   // don't end a block in the middle of a meeting
  if (S.round >= S.rounds) {
    if (S.sound) chime('done');
    notify('Session complete 🌸', 'Open Focus Flower to write down what you remember.', 'phase', true);
    endSession();
  } else startBreak(at, true);
}

// Adds `dt` seconds spent in `state` to the right bucket and tracks distraction events.
export function account(dt, state) {
  if (dt <= 0) return;
  S.total += dt;
  if (S.phase !== 'focus') { S.breakSpent = (S.breakSpent || 0) + dt; return; }
  if (state === 'meeting' || state === 'interrupted' || state === 'lunch') {       // counted separately, neither focus nor distraction
    if (state === 'meeting') S.meetingSec += dt; else if (state === 'lunch') S.lunchSec += dt; else S.interruptedSec += dt;
    if (S.cur) { closeEvent(); hideNudge(); }
    S.state = state; S.sinceSuggest += state === 'interrupted' ? dt : 0;
    if (state === 'interrupted' && S.camAtStart && !S.camUserOff) { S.camSec = (S.camSec || 0) + dt; S.trackedSec = (S.trackedSec || 0) + dt; }
    return;
  }
  const loading = state === 'calibrating' && S.total <= 30;   // the first seconds of model loading don't count against the camera
  if (S.camAtStart && !S.camUserOff && !loading) {          // camera coverage (not while you chose Timer only): how much of the session had a real reading
    S.camSec = (S.camSec || 0) + dt;
    if (S.cam && !UNTRACKED.has(state)) S.trackedSec = (S.trackedSec || 0) + dt;
  }
  S.sinceEye += dt; S.sinceSuggest += dt;
  if (GOOD.has(state)) S.focused += dt;
  else if (state === 'calibrating') {
    // calibration counts as focus for the first 10 s only; after that it's neutral
    if (S.calibT < 10) { S.calibT += dt; S.focused += dt; S.calFocused = (S.calFocused || 0) + dt; } else S.neutral += dt;
  } else if (NEUTRAL.has(state)) S.unknown += dt;           // frozen / busy camera: not focused
  else S.dist[state] += dt;

  if (!GOOD.has(state) && !NEUTRAL.has(state)) {
    if (!S.cur || S.cur.type !== state) {
      closeEvent();
      S.cur = { type: state, at: S.total, dur: 0 };
      showNudge(NUDGES[state]);
      if (S.sound) chime(state === 'sleepy' || state === 'phone' ? 'alert' : 'soft');
    }
    S.cur.dur += dt;
    if (S.cur.dur > 60 && !S.cur.notified) {
      S.cur.notified = true;
      notify('Still with us?', `${STATUS_TEXT[state]} for over a minute. Your flower is waiting 🌱`, 'distract');
    }
  } else if (S.cur) { closeEvent(); hideNudge(); }
  S.state = state;
}

// Updates HUD, status pill, tab title and favicon (cheap; runs every tick).
export function refresh() {
  if (!S.active) return;
  const pomo = S.mode === 'pomodoro';
  const brk = S.phase === 'break';
  const work = S.kind === 'work';
  const breaksText = `${S.breaks} break${S.breaks === 1 ? '' : 's'}`;
  const p = $('#phase');
  setText(p, phaseLabel());
  p.classList.toggle('break', brk);
  p.classList.toggle('off', !!S.meeting);
  setText($('#clock'), clockText());
  setText($('#round'), S.meeting ? `Focus clock paused at ${focusClockText()}` : pomo ? `Round ${Math.min(S.round, S.rounds)} of ${S.rounds}`
    : work ? `${S.meetingSec ? `${mins(S.meetingSec)} in meetings · ` : ''}${breaksText}`
      : `${S.cam ? 'Break suggested when you tire' : 'Break suggested after 90 min'} · ${breaksText}`);
  setText($('#focusedTxt'), mins(S.focused));
  if (work) {
    setText($('#scoreTxt'), S.interruptions.length);
    setText($('#growTxt'), `${tasksDone()}/${S.tasks.length}`);
    const t = currentTask();
    setText($('#taskTxt'), t ? t.text : S.tasks.length ? 'All tasks done 🎉' : 'No tasks yet. Add one below.');
    setText($('#taskBtn .chk'), t ? '○' : '✓');
    $('#taskBtn').disabled = !t;
    setMeetIcon();
    $('#meetBtn').disabled = brk || (S.meeting && S.offKind === 'lunch');
    $('#intBtn').disabled = brk;
  } else {
    setText($('#scoreTxt'), scoreNow() + '%');
    setText($('#growTxt'), Math.round(clamp(S.focused / S.target) * 100) + '%');
  }
  $('#camMeeting').classList.toggle('hidden', !work);
  setAwayIcon();
  $('#awayBtn').disabled = brk || (S.meeting && S.offKind === 'meeting');
  $('#breakBtn').disabled = brk;
  $('#fatigueBar').style.width = Math.round((1 - S.fatigue) * 100) + '%';
  const bc = $('#breakClock'); if (bc) setText(bc, fmt(Math.ceil((S.phaseEnd - S.lastTick) / 1000)));
  const ec = $('#eyeClock'); if (ec && S.eyeEnd) setText(ec, Math.max(0, Math.ceil((S.eyeEnd - S.lastTick) / 1000)));
  if (prepStep && S.state !== 'calibrating') setPrep(0);       // calibration finished (or the camera went away)
  const k = statusKey();
  if (k !== S.shownKey) setStatus(k);
  $('#camNotice').classList.toggle('hidden', S.state !== 'camBusy' || S.paused || !!S.meeting);
  updateChrome();
}

export function endSession() {
  if (!S.active) return;
  S.endedAt = S.endedAt || Date.now();
  if (S.gap) { S.gaps.push({ from: S.gap.from, to: S.gap.to, ms: S.gap.ms, choice: 'discard' }); S.gap = null; }   // an unanswered gap stays discarded (and is listed as such)
  if (S.meeting) { S.meeting = false; S.offKind = null; }
  closeEvent();
  S.active = false; S.finishing = true;
  setPrep(0);
  stopTicker();
  hideIntReason();
  A.detector?.stop();
  sessionOver();
  closeWidget();
  closeOverlay(); hideNudge();
  $('#camNotice').classList.add('hidden');
  if (S.kind === 'work') { persist(); showWrapup(); return; }
  persist();                                   // keep until the flower is planted (reload-safe)
  showScreen('recall');
  placeAside();
  startRecall({
    eyebrow: 'Recall',
    title: `What do you remember about ${S.topic}?`,
    sub: 'Close your notes. Write every point you can recall, one per line. Each point becomes a petal. Testing yourself like this is the most effective way to make it stick.',
    onDone: (pts) => { S.points = pts; showReflect(); },
  });
}

// Where the wall clock went in the session that just ended (saved with it, shown as the reconciliation line).
export function sessionTimes() {
  return reconcile({
    startedAt: S.startedAt, endedAt: S.endedAt || Date.now(), focused: S.focused,
    offTask: distTotal() + (S.unknown || 0) + (S.neutral || 0) + (S.interruptedSec || 0),
    meeting: S.meetingSec || 0, away: S.lunchSec || 0, breaks: S.breakSpent || 0,
  });
}
// Camera coverage + times, saved with every finished session.
export const trackingFields = () => ({ camSec: Math.round(S.camSec || 0), trackedSec: Math.round(S.trackedSec || 0), times: sessionTimes() });
