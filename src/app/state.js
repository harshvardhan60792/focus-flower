// Shared state: settings, the live session object S, app singletons A, the background-flower scene, and numbers derived from them.
import { Flower } from '../flower.js';
import { loadSettings } from '../store.js';
import { Q } from './quality.js';
import { clamp, fmt } from './ui.js';
export const WORK_DEFAULTS = { timer: 'open', focusMin: 50, breakMin: 10, rounds: 4, useCam: true, usePhone: false, single: false, awaySec: 30, eyeBreak: false, nudgeSound: false };
export const settings = { appMode: 'study', type: 'screen', mode: 'pomodoro', focusMin: 25, breakMin: 5, rounds: 2, useCam: true, usePhone: true, eyeBreak: true, nudgeSound: true, showMirror: false, lastTopic: '', lastGoal: '', ...loadSettings() };
settings.work = { ...WORK_DEFAULTS, lastIntent: '', lastTasks: [], ...(settings.work || {}) };
settings.evening = { on: false, time: '20:00', ...(settings.evening || {}) };   // optional evening streak reminder
settings.goals = { work: 4, study: 2, ...(settings.goals || {}) };       // daily focus goals, hours
// "Performance" setting (replaces the old "Low power" toggle: whoever had it on gets Battery saver)
if (!settings.perf) settings.perf = settings.lowPower ? 'saver' : 'auto';
delete settings.lowPower;
Q.setMode(settings.perf);

// What the background shows
export const HOME_WORDS = {
  study: ['recall', 'focus', 'space it out', 'test yourself', 'rest', 'breathe', 'grow'],
  work: ['ship it', 'deep work', 'one thing', 'done', 'flow', 'less noise', 'next step'],
};
export const scene = {
  flower: new Flower({ seed: 7, palette: 0, words: HOME_WORDS.study, petals: 7, density: 0.7 }),
  growth: 1, health: 1, bloom: 1, wilt: 0, targetWilt: 0, cx: () => view.W * 0.32, baseY: () => view.H * 0.95, scale: 1.0, dim: 0.55,
};
export const FLOWER_SCREENS = new Set(['home', 'session', 'bloom', 'recall', 'reflect', 'wrapup']);   // others hide the big flower

export const S = { active: false };
// Cross-module singletons that get reassigned (screen name, camera detector, pop-out widget, garden mini flowers) and canvas size
export const A = { screen: 'home', detector: null, widget: null, gardenFlowers: [] };
export const view = { W: 0, H: 0 };

export const STATUS_TEXT = {
  focused: 'Focused', away: 'Away from desk', phone: 'Phone in hand', lookingAway: 'Looking away',
  sleepy: 'Eyes closing', calibrating: 'Calibrating: look at your screen', off: 'Timer only', paused: 'Paused',
  unknown: 'Camera not responding', camBusy: 'Camera busy / in a meeting', break: 'On a break',
  meeting: 'In a meeting (not flagged)', interrupted: 'Interrupted (not counted)', lunch: 'Away / lunch (not counted)',
};
export const NUDGES = {
  away: 'Your flower is waiting for you 🌱',
  phone: 'Phone spotted. Put it face down and out of reach. The flower pauses until you\'re back.',
  lookingAway: 'Drifting? Pick the next small step and start it now.',
  sleepy: 'Your eyes are closing. A short break will help more than pushing through.',
};
export const GOOD = new Set(['focused', 'off']);                       // counts as focused
// neither focused nor distracted. 'meeting' / 'interrupted' (Work) hold the flower still instead of greying it.
export const NEUTRAL = new Set(['calibrating', 'unknown', 'camBusy', 'meeting', 'interrupted', 'lunch']);
export const DISTRACTED = new Set(['away', 'phone', 'lookingAway', 'sleepy']);

export const distTotal = () => Object.values(S.dist).reduce((a, b) => a + b, 0);
// flower growth 0..1: focus time (Work: plus a nudge for every finished task)
export const growthNow = () => clamp(S.focused / S.target + (S.kind === 'work' ? 0.08 * tasksDone() : 0));
// Focus score = focused / (focused + distracted), over the time the camera could actually see you (the first calibration seconds are not tracked).
export const scoreNow = () => { const f = Math.max(0, S.focused - (S.calFocused || 0)), d = f + distTotal(); return d < 1 ? 100 : Math.round((f / d) * 100); };
// Statuses that mean "the camera gave no reading" (not a distraction, not focus): they lower the tracking coverage.
export const UNTRACKED = new Set(['calibrating', 'unknown', 'camBusy']);
// "Camera not responding" is only said once the models have loaded and the session is past its first 20 s; before that it is just preparation.
export const CAM_GRACE_MS = 20000;
export const camSettled = (now = Date.now()) => !!S.camReadyAt && now - S.startedAt > CAM_GRACE_MS;
export function statusLabel(k) {
  if (k === 'calibrating' && S.cam && !S.camReadyAt) return 'Preparing camera…';
  if (k === 'unknown' && !camSettled()) return 'Preparing camera…';
  return STATUS_TEXT[k] || k;
}
// Shift phase timers forward (used while paused or during an eye break so they don't run down).
export function freeze(ms) { S.phaseStart += ms; if (S.phaseEnd) S.phaseEnd += ms; }

export const seedGrowth = (g) => 0.1 + 0.9 * g;

// Session layout: the flower is the hero (~half the viewport height), centred in the space between the header and the HUD.
export const legendHook = { fn: null };                 // set by study.js: re-fit the bloom layout when the words legend line appears or goes
export const hudH = { v: 110 };
export function fitSessionScene() {
  const W = view.W, H = view.H, mobile = W <= 560;
  const base = Math.min(W, H * 0.9) * 0.85;
  const top = mobile ? 150 : 175, bottom = H - hudH.v - (mobile ? 22 : 40);
  const avail = Math.max(140, bottom - top - 12);
  const target = Math.min(avail, H * 0.52);
  const S = Math.min(target / 0.8, 1.25 * W);                  // visible height is ~0.8 S when fully grown; the bloom is ~0.78 S wide
  scene.scale = S / base;
  scene.baseYv = (top + bottom) / 2 + Math.min(target, 0.8 * S) / 2;
}

export const isWorkS = () => S.active && S.kind === 'work';
export const currentTask = () => S.tasks?.find((t) => !t.done);
export const tasksDone = () => (S.tasks || []).filter((t) => t.done).length;

// ms between camera checks: from the quality tier (stretched when the page is struggling), slower while you are not looking at the page
export const detectGap = () => Math.round(document.hidden || A.widget ? Math.max(450, Q.detGap() * 1.7) : Q.detGap());
export const statusKey = () => (S.paused ? 'paused' : S.phase === 'break' ? 'break' : S.state);
// Meeting / Away: the focus clock holds still and this separate timer counts how long you have been out (it only runs while meeting / away).
export const offClockText = () => fmt(S.offSec || 0);
export function focusClockText() {
  const now = S.lastTick;
  if (S.phase === 'break' || S.phaseEnd) return fmt(Math.ceil((S.phaseEnd - now) / 1000));
  return fmt(Math.floor((now - S.phaseStart) / 1000));
}
export const clockText = () => (S.meeting ? offClockText() : focusClockText());
export const offLabel = () => (S.offKind === 'lunch' ? '🍴 Away' : '📞 Meeting');
export const phaseLabel = () => (S.phase === 'break' ? 'Break' : S.meeting ? offLabel() : S.mode === 'pomodoro' ? 'Focus' : S.kind === 'work' && S.mode === 'open' ? 'Open timer' : 'Flow');
// A new focus stretch begins (after a break or time away): the break-suggestion ladder starts again at 60 min.
export function resetStretch() { S.sinceSuggest = 0; S.suggestAt = 3600; S.suggestN = 0; S.stretchNotified = false; }

export function closeEvent() {
  if (S.cur) { S.events.push(S.cur); S.cur = null; }
}
