import { Flower, PALETTES, reducedMotion } from './flower.js';
import { FocusDetector } from './detector.js';
import { setNoise, chime } from './audio.js';
import { openWidget, widgetSupported } from './widget.js';
import {
  loadSessions, addSession, updateSession, deleteSession, dueAt, wiltOf,
  loadSettings, saveSettings, exportAll, importAll, INTERVALS, saveLive, loadLive, clearLive,
  studySessions, workSessions, workSuggestions, pendingNextStep,
} from './store.js';
import { dayMarkdown, toCSV, standup, lastDays, sessionsOn, totals, dur, hhmm, dateLabel, isoDate, endOf, dayStart, streak, hoursLabel, weeklyReport } from './worklog.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const fmt = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const mins = (sec) => (sec >= 86400 ? `${(sec / 86400).toFixed(1)}d` : sec >= 3600 ? `${(sec / 3600).toFixed(1)}h` : `${Math.round(sec / 60)}m`);
const REDUCED = reducedMotion();
const isMobile = () => innerWidth <= 560;
const DAY = 86400000;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linesOf = (t) => t.split('\n').map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim()).filter((l) => l.length > 1);

// ---------- background canvas ----------
const bg = $('#bg');
const ctx = bg.getContext('2d');
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  bg.width = W * DPR; bg.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
addEventListener('resize', resize);
resize();

const WORK_DEFAULTS = { timer: 'open', focusMin: 50, breakMin: 10, rounds: 4, useCam: true, usePhone: false, single: false, awaySec: 30, eyeBreak: false, nudgeSound: false };
const settings = { appMode: 'study', type: 'screen', mode: 'pomodoro', focusMin: 25, breakMin: 5, rounds: 2, useCam: true, usePhone: true, eyeBreak: true, nudgeSound: true, lowPower: false, lastTopic: '', lastGoal: '', ...loadSettings() };
settings.work = { ...WORK_DEFAULTS, lastIntent: '', lastTasks: [], ...(settings.work || {}) };
settings.goals = { work: 4, study: 2, ...(settings.goals || {}) };       // daily focus goals, hours
const lowPower = () => !!settings.lowPower;

// What the background shows
const HOME_WORDS = {
  study: ['recall', 'focus', 'space it out', 'test yourself', 'rest', 'breathe', 'grow'],
  work: ['ship it', 'deep work', 'one thing', 'done', 'flow', 'less noise', 'next step'],
};
const scene = {
  flower: new Flower({ seed: 7, palette: 0, words: HOME_WORDS.study, petals: 7 }),
  growth: 1, health: 1, bloom: 1, wilt: 0, targetWilt: 0, cx: () => W * 0.32, baseY: () => H * 0.95, scale: 1.0, dim: 0.55,
};
const FLOWER_SCREENS = new Set(['home', 'session', 'bloom', 'recall', 'reflect', 'wrapup']);   // others hide the big flower

function setAccent(pal) {
  const p = PALETTES[pal % PALETTES.length];
  document.documentElement.style.setProperty('--accent', `rgb(${p.outer.join(',')})`);
  document.documentElement.style.setProperty('--accent2', `rgb(${p.inner.join(',')})`);
}

// ---------- screens ----------
let screen = 'home';
function go(name) {
  if (screen === 'session' && name !== 'session' && S.active) {
    if (!confirm('Leave this session? Your progress will be lost.')) return;
    stopSession();
    clearLive();
  }
  screen = name;
  if (!FLOWER_SCREENS.has(name)) scene.dim = 0;
  if (!S.active && name !== 'session') setIdleChrome();
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== name));
  if (name === 'home') showHome();
  if (name === 'garden') showGarden();
  if (name === 'today') showToday();
  scrollTo(0, 0);
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-go]');
  if (t) { e.preventDefault(); go(t.dataset.go); }
});

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms);
}

// chips
function chipGroup(name, value, onChange) {
  const g = document.querySelector(`.chips[data-name="${name}"]`);
  const set = (v) => { g.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); };
  set(value);
  g.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    set(b.dataset.v); onChange?.(b.dataset.v);
  });
  return { get: () => g.querySelector('button.on')?.dataset.v, set };
}

// ---------- HOME ----------
const typeChips = chipGroup('type', settings.type);
const modeChips = chipGroup('mode', settings.mode, updateModeHint);
function updateModeHint(v = modeChips.get()) {
  $('#pomoOpts').classList.toggle('hidden', v !== 'pomodoro');
  $('#modeHint').textContent = v === 'pomodoro'
    ? 'Fixed blocks with short breaks. Good for revision and when it\'s hard to start.'
    : 'Study until your focus or energy drops, then rest for about a fifth of that time. Good for coding and deep work. The webcam tells you when you look tired.';
}
function showHome() {
  setAccent(0);
  applyAppMode();
  Object.assign(scene, {
    flower: scene.homeFlower || (scene.homeFlower = new Flower({ seed: 7, palette: 0, words: HOME_WORDS.study, petals: 7 })),
    growth: 1, health: 1, bloom: 1, wilt: 0, targetWilt: 0, cx: () => (W > 860 ? W * 0.3 : W / 2), baseY: () => H * 1.02, scale: isMobile() ? 0.6 : 0.78, dim: isMobile() ? 0.4 : 0.75,
  });
  const topics = [...new Set(studySessions().map((s) => s.topic))];
  $('#topics').innerHTML = topics.map((t) => `<option value="${esc(t)}">`).join('');
  for (const k of ['focusMin', 'breakMin', 'rounds']) $('#' + k).value = settings[k];
  for (const k of ['useCam', 'usePhone', 'eyeBreak', 'nudgeSound', 'lowPower']) $('#' + k).checked = settings[k];
  if (!$('#topic').value) $('#topic').value = settings.lastTopic || '';
  if (!$('#goal').value) $('#goal').value = settings.lastGoal || '';
  const q = $('#quickStudy');
  q.classList.toggle('hidden', !settings.lastTopic);
  q.textContent = `↻ Start again: ${settings.lastTopic}`;
  q.setAttribute('aria-label', `Start again: ${settings.lastTopic}`);
  updateModeHint();
  updateDueBadge();
  showResumeCard();
  setIdleChrome();
}
function updateDueBadge() {
  const n = studySessions().filter((s) => dueAt(s) <= Date.now()).length;
  const b = $('#dueBadge');
  b.textContent = n; b.classList.toggle('hidden', !n);
}

$('#setup').addEventListener('submit', (e) => {
  e.preventDefault();
  const topic = $('#topic').value.trim() || 'Study', goal = $('#goal').value.trim();
  Object.assign(settings, {
    type: typeChips.get(), mode: modeChips.get(),
    focusMin: +$('#focusMin').value || 25, breakMin: +$('#breakMin').value || 5, rounds: +$('#rounds').value || 1,
    useCam: $('#useCam').checked, usePhone: $('#usePhone').checked, eyeBreak: $('#eyeBreak').checked, nudgeSound: $('#nudgeSound').checked,
    lowPower: $('#lowPower').checked, lastTopic: topic, lastGoal: goal,
  });
  saveSettings(settings);
  startSession(topic, goal);
});
// One click: same topic, goal and settings as last time
$('#quickStudy').onclick = () => {
  if (!settings.lastTopic) return;
  $('#topic').value = settings.lastTopic; $('#goal').value = settings.lastGoal || '';
  $('#setup').requestSubmit();
};


// ----- Study | Work switch + Work setup -----
const isWork = () => settings.appMode === 'work';
$('#modeSwitch').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  settings.appMode = b.dataset.v; saveSettings(settings); applyAppMode();
});
$('#modeSwitch').addEventListener('keydown', (e) => {       // arrow keys move between tabs
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  settings.appMode = settings.appMode === 'study' ? 'work' : 'study'; saveSettings(settings); applyAppMode();
  $(settings.appMode === 'work' ? '#tabWork' : '#tabStudy').focus();
});
const wModeChips = chipGroup('wmode', settings.work.timer, () => updateWorkModeHint());
function updateWorkModeHint(v = wModeChips.get()) {
  $('#wPomoOpts').classList.toggle('hidden', v !== 'pomodoro');
  $('#wModeHint').textContent = {
    open: 'Counts up. No breaks forced; you get a gentle suggestion every ~75 minutes or when you look tired.',
    flowtime: 'Work as long as it flows; a break is suggested when you tire or after ~75 minutes.',
    pomodoro: 'Fixed blocks with breaks. Good for admin and tasks you keep putting off.',
  }[v];
}
function applyAppMode() {
  const work = isWork();
  $$('#modeSwitch button').forEach((b) => { const on = b.dataset.v === settings.appMode; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
  $('#setup').classList.toggle('hidden', work);
  $('#setupWork').classList.toggle('hidden', !work);
  $('#heroTitle').innerHTML = work ? 'Do the work.<br />Let it <em>run quietly</em>.' : 'Grow a flower<br />from what you <em>remember</em>.';
  $('#heroSub').textContent = work
    ? 'A background-friendly work timer. It only notices when you leave your desk, steps aside for meetings, logs interruptions, and turns what you finished into a flower.'
    : 'A study timer that notices when you drift, suggests breaks when you\'re tired, and turns the points you recall into petals.';
  document.body.dataset.mode = work ? 'work' : 'study';
  if (scene.homeFlower) scene.homeFlower.words = HOME_WORDS[work ? 'work' : 'study'];
  if (work) showWorkSetup();
}

let wTasks = [];                                     // task texts for the session being set up
function renderWTasks() {
  $('#wTaskList').innerHTML = wTasks.map((t, i) =>
    `<li><span>${esc(t)}</span><button type="button" data-a="up" data-i="${i}" title="Move up" aria-label="Move task up">↑</button>` +
    `<button type="button" data-a="down" data-i="${i}" title="Move down" aria-label="Move task down">↓</button>` +
    `<button type="button" data-a="del" data-i="${i}" title="Remove" aria-label="Remove task">✕</button></li>`).join('');
  const sug = workSuggestions().filter((t) => !wTasks.some((x) => x.toLowerCase() === t.toLowerCase()));
  $('#wSuggest').innerHTML = sug.map((t) => `<button type="button" data-t="${esc(t)}" title="Unfinished from an earlier session">${esc(t)}</button>`).join('');
}
function addWTask(text) {
  text = (text || '').trim();
  if (!text || wTasks.some((x) => x.toLowerCase() === text.toLowerCase())) return;
  wTasks.push(text); renderWTasks();
}
$('#wTaskAdd').onclick = () => { addWTask($('#wTaskIn').value); $('#wTaskIn').value = ''; $('#wTaskIn').focus(); };
$('#wTaskIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#wTaskAdd').click(); } });
$('#wTaskList').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const i = +b.dataset.i;
  if (b.dataset.a === 'del') wTasks.splice(i, 1);
  else if (b.dataset.a === 'up' && i > 0) [wTasks[i - 1], wTasks[i]] = [wTasks[i], wTasks[i - 1]];
  else if (b.dataset.a === 'down' && i < wTasks.length - 1) [wTasks[i + 1], wTasks[i]] = [wTasks[i], wTasks[i + 1]];
  renderWTasks();
});
$('#wSuggest').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) addWTask(b.dataset.t); });

function showWorkSetup() {
  const w = settings.work;
  wModeChips.set(w.timer); updateWorkModeHint(w.timer);
  $('#wFocusMin').value = w.focusMin; $('#wBreakMin').value = w.breakMin; $('#wRounds').value = w.rounds;
  $('#wUseCam').checked = w.useCam; $('#wUsePhone').checked = w.usePhone; $('#wSingle').checked = w.single;
  $('#wEye').checked = w.eyeBreak; $('#wSound').checked = w.nudgeSound; $('#wAway').value = w.awaySec; $('#wLow').checked = settings.lowPower;
  if (!$('#wIntent').value) $('#wIntent').value = w.lastIntent || '';
  const qw = $('#quickWork');
  qw.classList.toggle('hidden', !w.lastIntent);
  qw.textContent = `↻ Start again: ${w.lastIntent}`;
  qw.setAttribute('aria-label', `Start again: ${w.lastIntent}`);
  $('#wIntents').innerHTML = [...new Set(workSessions().map((s) => s.topic))].map((t) => `<option value="${esc(t)}">`).join('');
  renderWTasks();
  const ns = pendingNextStep(), card = $('#nextStepCard');
  if (ns) {
    const ago = Math.max(0, Math.round((Date.now() - ns.date) / DAY));
    card.innerHTML = `<span><b>Where you left off</b> · ${esc(ns.topic)} · ${ago ? ago + ' day' + (ago === 1 ? '' : 's') + ' ago' : 'earlier today'}</span>
      <span>➜ ${esc(ns.nextStep)}</span>
      <div class="row"><button type="button" class="ghost" id="nsAdd">Add as task</button><button type="button" class="ghost" id="nsOk">Got it</button></div>`;
    card.classList.remove('hidden');
    $('#nsAdd').onclick = () => { addWTask(ns.nextStep); updateSession(ns.id, (x) => { x.nextSeen = true; }); card.classList.add('hidden'); };
    $('#nsOk').onclick = () => { updateSession(ns.id, (x) => { x.nextSeen = true; }); card.classList.add('hidden'); };
  } else card.classList.add('hidden');
}

$('#setupWork').addEventListener('submit', (e) => {
  e.preventDefault();
  addWTask($('#wTaskIn').value); $('#wTaskIn').value = '';
  Object.assign(settings.work, {
    timer: wModeChips.get(), focusMin: +$('#wFocusMin').value || 50, breakMin: +$('#wBreakMin').value || 10, rounds: +$('#wRounds').value || 4,
    useCam: $('#wUseCam').checked, usePhone: $('#wUsePhone').checked, single: $('#wSingle').checked,
    eyeBreak: $('#wEye').checked, nudgeSound: $('#wSound').checked, awaySec: +$('#wAway').value || 30,
  });
  const intent = $('#wIntent').value.trim() || 'Work';
  settings.lowPower = $('#wLow').checked;
  settings.work.lastIntent = intent;
  saveSettings(settings);
  const ns = pendingNextStep(); if (ns) updateSession(ns.id, (x) => { x.nextSeen = true; });   // you've seen the reminder
  startWorkSession(intent, wTasks.splice(0));
});
$('#quickWork').onclick = () => {
  const w = settings.work; if (!w.lastIntent) return;
  $('#wIntent').value = w.lastIntent;
  $('#setupWork').requestSubmit();
};


// ---------- SESSION ----------
// Timing is wall-clock based (Date.now()) and driven by a Web Worker ticker, so it stays
// accurate when the tab is hidden. requestAnimationFrame is only used for drawing.
const S = { active: false };
const video = $('#cam');
let detector = null;
let widget = null;                 // Document Picture-in-Picture widget, if open
const GAP_MS = 3000;               // a tick this late = page was suspended / computer slept
const GAP_PROMPT_MS = 120000;      // ...and this late = ask what to do with the missing time
const IDLE_UNKNOWN_MS = 10 * 60000; // 10 min with no usable detection = also ask
const TICK_MS = 200;               // ticker period (also gives ~5 detections per second)

const STATUS_TEXT = {
  focused: 'Focused', away: 'Away from desk', phone: 'Phone in hand', lookingAway: 'Looking away',
  sleepy: 'Eyes closing', calibrating: 'Calibrating: look at your screen', off: 'Camera off: honour mode', paused: 'Paused',
  unknown: 'Camera not responding', camBusy: 'Camera busy / in a meeting', break: 'On a break',
  meeting: 'In a meeting (not flagged)', interrupted: 'Interrupted (not counted)', lunch: 'Away / lunch (not counted)',
};
const NUDGES = {
  away: 'Your flower is waiting for you 🌱',
  phone: 'Phone spotted. Put it face down and out of reach. The flower pauses until you\'re back.',
  lookingAway: 'Drifting? Pick the next small step and start it now.',
  sleepy: 'Your eyes are closing. A short break will help more than pushing through.',
};
const GOOD = new Set(['focused', 'off']);                       // counts as focused
// neither focused nor distracted. 'meeting' / 'interrupted' (Work) hold the flower still instead of greying it.
const NEUTRAL = new Set(['calibrating', 'unknown', 'camBusy', 'meeting', 'interrupted', 'lunch']);
const DISTRACTED = new Set(['away', 'phone', 'lookingAway', 'sleepy']);

const distTotal = () => Object.values(S.dist).reduce((a, b) => a + b, 0);
// flower growth 0..1: focus time (Work: plus a nudge for every finished task)
const growthNow = () => clamp(S.focused / S.target + (S.kind === 'work' ? 0.08 * tasksDone() : 0));
const scoreNow = () => { const d = S.focused + distTotal(); return d < 1 ? 100 : Math.round((S.focused / d) * 100); };
// Shift phase timers forward (used while paused or during an eye break so they don't run down).
function freeze(ms) { S.phaseStart += ms; if (S.phaseEnd) S.phaseEnd += ms; }

// A living bud from the very first second: map growth 0..1 onto 0.1..1 for drawing.
const seedGrowth = (g) => 0.1 + 0.9 * g;
function announce(msg) {                                   // screen-reader live region
  const el = $('#live'); if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = msg; }, 40);
}
// Today's focused seconds of this kind (finished sessions + the live one), for the goal ring / widget
const goalKind = () => (S.active && S.kind === 'study' ? 'study' : 'work');
const goalSec = () => (settings.goals[goalKind()] || 1) * 3600;
let goalBase = { kind: '', at: 0, sec: 0 };
function finishedToday(kind) {
  const all = loadSessions().filter((s) => (s.kind || 'study') === kind);
  if (kind === 'work') return totals(sessionsOn(all, Date.now())).focused;
  const a = dayStart(Date.now());
  return all.filter((s) => s.date >= a && s.date < a + DAY).reduce((x, s) => x + (s.focused || 0), 0);
}
function todayFocused() {
  const kind = goalKind();
  if (goalBase.kind !== kind || Date.now() - goalBase.at > 30000) goalBase = { kind, at: Date.now(), sec: finishedToday(kind) };
  return goalBase.sec + (S.active ? S.focused : 0);
}

// ----- notifications, tab title, favicon -----
// Explain first, then ask: the browser prompt only appears after the user clicks "Allow".
function showCards() {
  const wantNotif = 'Notification' in window && Notification.permission === 'default' && !localStorage.getItem('ff.notifNotNow');
  const wantTip = !wantNotif && !localStorage.getItem('ff.tipWidgetSeen') && widgetSupported() && !widget;
  $('#notifCard').classList.toggle('hidden', !wantNotif);
  $('#firstTip').classList.toggle('hidden', !wantTip);
}
$('#notifAllow').onclick = async () => {
  $('#notifCard').classList.add('hidden');
  try { await Notification.requestPermission(); } catch { /* old browsers */ }
  showCards();
};
$('#notifNo').onclick = () => { localStorage.setItem('ff.notifNotNow', '1'); showCards(); };
$('#tipClose').onclick = () => { localStorage.setItem('ff.tipWidgetSeen', '1'); showCards(); };
$('#tipOpen').onclick = () => { localStorage.setItem('ff.tipWidgetSeen', '1'); showCards(); toggleWidget(); };
function notify(title, body, tag, force = false) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!force && !(document.hidden || !document.hasFocus())) return;   // you're already looking at it
  try {
    const n = new Notification(title, { body, tag, silent: true });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* some browsers only allow notifications from a service worker */ }
}

const FAV_COL = {
  focused: '#5fe0a0', lookingAway: '#ffbe5c', calibrating: '#ffbe5c', phone: '#ff6b6b', away: '#ff6b6b',
  sleepy: '#7aa8ff', paused: '#a39aa6', off: '#a39aa6', unknown: '#a39aa6', camBusy: '#a39aa6', break: '#8ad6c4', idle: '#ff5c8a',
  meeting: '#b48cff', interrupted: '#ffbe5c', lunch: '#8ad6c4',
};
const favCache = {};
let favKey = '';
function setFavicon(key) {
  if (key === favKey) return;
  favKey = key;
  if (!favCache[key]) {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d');
    g.fillStyle = FAV_COL[key] || '#a39aa6';
    for (let i = 0; i < 6; i++) {                       // six petals + centre = tiny flower
      const a = (i / 6) * Math.PI * 2;
      g.beginPath(); g.arc(16 + Math.cos(a) * 9, 16 + Math.sin(a) * 9, 6.5, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#1a0710'; g.beginPath(); g.arc(16, 16, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff6ee'; g.beginPath(); g.arc(16, 16, 3, 0, Math.PI * 2); g.fill();
    favCache[key] = c.toDataURL('image/png');
  }
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  link.type = 'image/png'; link.href = favCache[key];
}
const offName = () => (S.offKind === 'lunch' ? 'Away' : 'Meeting');
const detectGap = () => (lowPower() ? 500 : document.hidden ? 450 : 220);   // ms between detection runs: ~4.5 Hz, 2 Hz low power / hidden
const statusKey = () => (S.paused ? 'paused' : S.phase === 'break' ? 'break' : S.state);
function clockText() {
  const now = S.lastTick;
  if (S.phase === 'break' || S.phaseEnd) return fmt(Math.ceil((S.phaseEnd - now) / 1000));
  return fmt(Math.floor((now - S.phaseStart) / 1000));
}
function updateChrome() {
  const k = statusKey();
  const clock = clockText();
  const work = S.kind === 'work';
  document.title = S.paused ? `⏸ Paused · ${clock}`
    : S.phase === 'break' ? `Break ${clock}`
      : S.meeting ? `${S.offKind === 'lunch' ? '🍴 Away' : '📞 Meeting'} · ${clock}`
        : work ? `${clock} · ${S.mode === 'pomodoro' ? 'Work' : S.mode === 'open' ? 'Open' : 'Flow'} · ✓ ${tasksDone()}/${S.tasks.length}`
          : `${clock} · ${S.mode === 'pomodoro' ? 'Focus' : 'Flow'} · ✿ ${scoreNow()}%`;
  setFavicon(k);
}
function setIdleChrome() { document.title = 'Focus Flower'; setFavicon('idle'); }

// ----- starting, resuming, stopping -----
async function startSession(topic, goal) {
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
    sinceEye: 0, tiredT: 0, tiredOffered: false, breaks: 0, noise: false,
    meeting: false, offKind: null, lunchSec: 0, gapSec: 0, gaps: [], gap: null, lastDetectAt: now,
  });
  S.phaseEnd = S.mode === 'pomodoro' ? now + S.focusSec * 1000 : null;
  S.target = S.mode === 'pomodoro' ? S.focusSec * S.rounds : 50 * 60;
  await bootSession(false);
}

// Work session: same engine as Study, with tasks, meetings and interruptions on top.
async function startWorkSession(intent, tasks) {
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
    sinceEye: 0, tiredT: 0, tiredOffered: false, breaks: 0, noise: false,
    meeting: false, offKind: null, meetingSec: 0, meetings: 0, interruptedSec: 0, graceUntil: 0, sinceSuggest: 0,
    lunchSec: 0, gapSec: 0, gaps: [], gap: null, lastDetectAt: now,
    interruptions: [], tasks: tasks.map((text, i) => ({ id: i + 1, text, done: false })),
  });
  S.phaseEnd = S.mode === 'pomodoro' ? now + S.focusSec * 1000 : null;
  S.target = S.mode === 'pomodoro' ? S.focusSec * S.rounds : 3600;
  await bootSession(false);
}

// ----- Work: tasks, meetings, interruptions -----
const isWorkS = () => S.active && S.kind === 'work';
const currentTask = () => S.tasks?.find((t) => !t.done);
const tasksDone = () => (S.tasks || []).filter((t) => t.done).length;
function completeTask() {
  const t = currentTask(); if (!isWorkS() || !t) return;
  t.done = true; t.doneAt = Date.now();
  if (S.sound) chime('soft');
  toast('✓ ' + t.text, 1800);
  refresh(); widget?.update(); persist();
}
function addSessionTask(text) {
  text = (text || '').trim(); if (!isWorkS() || !text) return;
  S.tasks.push({ id: Date.now(), text, done: false });
  refresh(); widget?.update(); persist();
}
$('#taskBtn').onclick = completeTask;
$('#taskAdd').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); addSessionTask(e.target.value); e.target.value = ''; }
  e.stopPropagation();
});

async function resumeCamera() {
  if (!S.cam || !detector || S.retrying) return;
  S.retrying = true;
  try { await detector.start({ phone: S.phone }); detector.clearTimers(); }
  catch { S.retryAt = Date.now(); }                       // tick() shows "camera busy" and keeps retrying
  S.retrying = false;
}
// Meeting (work) and Away / lunch (both modes) share one mechanism: the camera is released,
// nothing is flagged, the flower neither grows nor greys. Lunch also freezes the phase clock.
function setOffline(kind, on) {
  if (!S.active || S.phase === 'break') return;
  if (kind === 'meeting' && S.kind !== 'work') return;
  if (on === !!S.meeting || (!on && S.offKind !== kind)) return;
  S.meeting = on; S.offKind = on ? kind : null;
  closeEvent(); hideNudge();
  if (on) {
    if (kind === 'meeting') S.meetings++;
    S.busy = false;
    if (S.cam) detector?.stop();                           // let the other app have the camera
    S.state = kind === 'lunch' ? 'lunch' : 'meeting';
    if (kind === 'lunch') { S.sinceEye = 0; S.sinceSuggest = 0; }
  } else {
    S.state = S.cam ? 'calibrating' : 'off';
    S.lastDetectAt = Date.now();
    resumeCamera();
  }
  S.lastTick = Date.now();
  if (S.sound) chime('soft');
  toast(on ? (kind === 'lunch' ? '🍴 Away: time is logged as away, the flower waits for you.' : '📞 Meeting mode: nothing is flagged, the flower holds still.')
    : 'Back to work. Detection resumed.', 2400);
  refresh(); widget?.update(); persist();
}
const setMeeting = (on = !(S.meeting && S.offKind === 'meeting')) => setOffline('meeting', on);
const setAway = (on = !(S.meeting && S.offKind === 'lunch')) => setOffline('lunch', on);
$('#meetBtn').onclick = () => setMeeting();
$('#awayBtn').onclick = () => setAway();
$('#camMeeting').onclick = () => setMeeting(true);

let reasonTimer = null;
function logInterruption(reason = '') {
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
  refresh(); widget?.update(); persist();
}
$('#intBtn').onclick = () => logInterruption();

// Shared by new + resumed sessions: builds the UI and starts the ticker / camera.
async function bootSession(resumed) {
  setAccent(S.palette);
  scene.flower = new Flower({ seed: S.seed, palette: S.palette, petals: 8, density: lowPower() ? 0.4 : 0.65 });
  Object.assign(scene, { growth: resumed ? growthNow() : 0, health: 1, bloom: 0, wilt: 0, targetWilt: 0, cx: () => W / 2, baseY: () => (isMobile() ? H * 0.56 : H * 0.9), scale: isMobile() ? 1.0 : 1.05, dim: 1 });
  detector?.setMinGap(detectGap()); detector?.setLowPower(lowPower());
  $('#sTopic').textContent = S.topic;
  $('#sGoal').textContent = S.goal ? '🎯 ' + S.goal : '';
  const work = S.kind === 'work';
  $('#workBlock').classList.toggle('hidden', !work);
  $$('.workOnly').forEach((el) => el.classList.toggle('hidden', !work));
  $('#intReason').classList.add('hidden');
  $('#scoreLbl').textContent = work ? 'interruptions' : 'focus score';
  $('#growLbl').textContent = work ? 'tasks done' : 'grown';
  $('#endBtn').textContent = work ? 'Finish & wrap up' : 'Finish & recall';
  $('#breakBtn').textContent = S.mode === 'pomodoro' ? 'Break now' : 'Take break';
  $('#noiseBtn').classList.remove('on'); $('#noiseBtn').textContent = '🔈 Noise';
  $('#pauseBtn').textContent = S.paused ? 'Resume' : 'Pause';
  $('#mirrorBox').classList.toggle('hidden', !S.cam || lowPower());
  $('#meetBtn').textContent = S.meeting && S.offKind === 'meeting' ? '📞 End meeting' : '📞 Meeting';
  $('#gapCard').classList.add('hidden');
  if (S.gap) showGapCard();
  $('#overlay').classList.add('hidden');
  $('#camNotice').classList.add('hidden');
  hideNudge();
  initWidgetUi();
  go('session');
  if (S.phase === 'break') showBreakOverlay();
  else if (S.eyeEnd) showEyeOverlay();
  S.shownKey = null; S.noise = false;
  S.lastDetectAt = Date.now();
  refresh();
  startTicker();
  persist();
  showCards();
  if (S.cam) await startCamera();
}

async function startCamera() {
  detector ||= new FocusDetector(video);
  detector.reset();
  detector.setMinGap(detectGap()); detector.setLowPower(lowPower());
  if (S.kind === 'work') detector.setProfile('work', { awaySec: S.awaySec, single: S.single });
  else detector.setProfile(S.type);
  if (S.meeting) return;                                   // resumed in the middle of a meeting: camera stays free
  try {
    setStatus('calibrating', 'Starting camera…');
    await detector.start({ phone: S.phone, onStatus: (msg) => msg && setStatus('calibrating', msg) });
    detector.reset();
  } catch (err) {
    console.warn('Camera start failed:', err);
    if (detector.camError === 'busy') {
      S.retryAt = Date.now();                              // tick() keeps retrying + shows the notice
      toast('Camera is busy (meeting app?). Retrying in the background.', 4000);
    } else {
      detector.stop();
      S.cam = false; S.state = S.meeting ? 'meeting' : 'off';
      $('#mirrorBox').classList.add('hidden');
      toast('Camera not available, so continuing in honour mode.', 4000);
    }
  }
}

async function retryCamera() {
  if (!S.active || !S.cam || S.retrying) return;
  S.retrying = true;
  try {
    detector.stop();
    await detector.start({ phone: S.phone });
    detector.reset();
    toast('Camera is back');
  } catch { /* still busy; tick() tries again in 15 s */ }
  S.retrying = false; S.retryAt = Date.now();
}
$('#retryCam').onclick = () => { S.retryAt = 0; retryCamera(); };

// Tear down camera/ticker. Models stay loaded in `detector` for the next session.
function stopSession() {
  S.active = false;
  stopTicker();
  detector?.stop();
  setNoise(false);
  closeWidget();
  setIdleChrome();
}

// ----- the ticker (Web Worker, with setInterval fallback) -----
let worker = null, fallbackTimer = null;
function startTicker() {
  stopTicker();
  const fallback = () => { worker?.terminate(); worker = null; if (!fallbackTimer) fallbackTimer = setInterval(tick, 250); };
  try {
    worker = new Worker(new URL('./ticker.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = tick;
    worker.onerror = fallback;
    worker.postMessage({ cmd: 'start', ms: TICK_MS });
  } catch { fallback(); }
}
function stopTicker() {
  if (worker) { worker.postMessage({ cmd: 'stop' }); worker.terminate(); worker = null; }
  clearInterval(fallbackTimer); fallbackTimer = null;
}

// ----- autosave / resume -----
function persist() {
  if (!(S.active || S.finishing)) return;
  S.savedAt = Date.now();
  saveLive({ savedAt: S.savedAt, S });
}
addEventListener('pagehide', persist);
addEventListener('beforeunload', (e) => { if (S.active) { persist(); e.preventDefault(); e.returnValue = ''; } });

const LIVE_MAX_AGE = 12 * 3600 * 1000;
function showResumeCard() {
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
async function resumeSession(live, finish) {
  const now = Date.now();
  const closedFor = now - live.savedAt;                    // time the page was closed doesn't count
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, live.S, { active: true, retrying: false });
  S.sound ??= settings.nudgeSound; S.eye ??= settings.eyeBreak;          // sessions saved by round 1
  S.phaseStart += closedFor;
  if (S.phaseEnd) S.phaseEnd += closedFor;
  if (S.eyeEnd) S.eyeEnd += closedFor;
  S.lastTick = now;
  $('#resumeCard').classList.add('hidden');
  if (finish || S.finishing) { S.finishing = false; S.endedAt = S.endedAt || live.savedAt; endSession(); return; }
  await bootSession(true);
}

// ----- status / nudge / overlay helpers -----
function setStatus(state, text) {
  const el = $('#status');
  el.className = 'status ' + state;
  el.querySelector('span').textContent = text || STATUS_TEXT[state] || state;
  S.shownKey = state;
  if (state !== 'calibrating') announce(el.querySelector('span').textContent);
}
function showNudge(html) { const n = $('#nudge'); n.innerHTML = html; n.classList.remove('hidden'); }
function hideNudge() { $('#nudge').classList.add('hidden'); }
function overlay(html) { $('#overlayCard').innerHTML = html; $('#overlay').classList.remove('hidden'); }
function closeOverlay() { $('#overlay').classList.add('hidden'); }

// ----- controls -----
function togglePause() {
  if (!S.active) return;
  S.paused = !S.paused;
  $('#pauseBtn').textContent = S.paused ? 'Resume' : 'Pause';
  S.lastTick = Date.now();
  refresh(); widget?.update();
}
$('#pauseBtn').onclick = togglePause;
$('#breakBtn').onclick = () => startBreak();
$('#noiseBtn').onclick = () => {
  S.noise = !S.noise; setNoise(S.noise);
  $('#noiseBtn').classList.toggle('on', S.noise);
  $('#noiseBtn').textContent = S.noise ? '🔊 Noise' : '🔈 Noise';
};
$('#endBtn').onclick = () => endSession();
addEventListener('keydown', (e) => {
  if (screen !== 'session' || !S.active || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (e.code === 'Space') { if (e.target === document.body) { e.preventDefault(); $('#pauseBtn').click(); } }
  else if (e.ctrlKey || e.metaKey || e.altKey) return;
  else if (e.code === 'KeyW') toggleWidget();
  else if (e.code === 'KeyM') setMeeting();
  else if (e.code === 'KeyL') setAway();
  else if (e.code === 'KeyI') logInterruption();
});

function closeEvent() {
  if (S.cur) { S.events.push(S.cur); S.cur = null; }
}

// ----- breaks -----
function startBreak(at = Date.now(), auto = false) {
  if (S.phase === 'break') return;
  if (S.meeting) setOffline(S.offKind, false);
  closeEvent();
  S.eyeEnd = 0; S.sinceSuggest = 0;
  const worked = (at - S.phaseStart) / 1000;
  S.phase = 'break'; S.phaseStart = at; S.breaks++;
  S.breakLen = S.mode === 'pomodoro'
    ? (S.round % 4 === 0 ? S.breakSec * 3 : S.breakSec)
    : clamp(Math.round(worked / 5 / 60), 3, 20) * 60;
  S.phaseEnd = at + S.breakLen * 1000;
  S.tiredT = 0; S.tiredOffered = false;
  hideNudge();
  if (S.sound) chime('soft');
  if (auto) notify('Focus block done 🌸', `Break started: ${mins(S.breakLen)}. Step away from the screen.`, 'phase');
  showBreakOverlay();
}
function showBreakOverlay() {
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
    <button class="ghost" id="skipBreak">Back to focus</button>`);
  $('#skipBreak').onclick = () => endBreak();
}

function endBreak(at = Date.now(), auto = false) {
  if (S.phase !== 'break') return;
  closeOverlay();
  S.phase = 'focus'; S.phaseStart = at;
  if (S.mode === 'pomodoro') S.round++;
  if (S.mode === 'pomodoro' && S.round > S.rounds) { endSession(); return; }
  S.phaseEnd = S.mode === 'pomodoro' ? at + S.focusSec * 1000 : null;
  if (S.sound) chime(auto ? 'done' : 'soft');
  if (auto) notify('Break over', 'Back to it. Your flower is waiting 🌱', 'phase');
  if (S.kind === 'work') detector?.clearTimers(); else detector?.reset();
}

function startEyeBreak() {
  S.sinceEye = 0;
  S.eyeEnd = Date.now() + 20000;
  showEyeOverlay();
  notify('20-20-20 eye break', 'Look at something 20 feet away for 20 seconds.', 'eye');
}
function showEyeOverlay() {
  overlay(`
    <p class="eyebrow" style="color:var(--sleep)">20-20-20</p>
    <h3>Look 20 feet away</h3>
    <div class="big" id="eyeClock">${Math.max(0, Math.ceil((S.eyeEnd - S.lastTick) / 1000))}</div>
    <p>Look at something far away for 20 seconds and blink slowly. Your eyes have been working hard.</p>
    <button class="ghost" id="skipEye">Skip</button>`);
  $('#skipEye').onclick = () => endEyeBreak(false);
}
function endEyeBreak(chimeToo = true) {
  S.eyeEnd = 0; closeOverlay();
  if (chimeToo && S.sound) chime('soft');
}

// ----- the clock -----
// Reads the camera (only at most ~5x/s inside the detector). Returns a state name.
function readDetector() {
  if (!S.cam || !detector) return 'off';
  const r = detector.update();
  if (detector.camError) return 'camBusy';
  if (!detector.ready) return 'calibrating';
  S.fatigue = r.fatigue;
  S.fatiguePeak = Math.max(S.fatiguePeak, r.fatigue);
  return r.state;
}

function tick() {
  if (!S.active) return;
  const now = Date.now();
  const dtMs = Math.max(0, now - S.lastTick);
  const gap = dtMs > GAP_MS;

  if (S.paused) { freeze(dtMs); S.lastTick = now; refresh(); widget?.update(); return; }

  // Away / lunch: logged as away time, phase clock frozen, nothing else runs (also covers a laptop sleeping at lunch)
  if (S.meeting && S.offKind === 'lunch') {
    const dt = dtMs / 1000;
    S.total += dt; S.lunchSec += dt; S.state = 'lunch'; S.sinceEye = 0;
    freeze(dtMs); S.lastTick = now;
    softRefresh(now);
    if (now - (S.savedAt || 0) >= 5000) persist();
    return;
  }

  // The computer slept / the page was suspended for minutes: don't silently keep or lose that time, ask.
  if (dtMs > GAP_PROMPT_MS && !S.meeting) {
    registerGap(S.lastTick, now);
    S.lastTick = now; S.lastDetectAt = now;
    detector?.clearTimers();
    refresh(); widget?.update(); persist();
    return;
  }

  // Detection can't have run during a gap: that time is 'unknown' (not focused) unless the camera is off.
  const det = !gap && S.phase === 'focus' && !S.eyeEnd && !S.meeting ? readDetector() : null;
  // Camera frames not usable for 10+ minutes (e.g. tab frozen in the background): also ask about that stretch
  if (det !== 'unknown') S.lastDetectAt = now;
  else if (now - S.lastDetectAt > IDLE_UNKNOWN_MS) {
    const ms = now - S.lastDetectAt;
    const done = Math.max(0, ms - dtMs) / 1000;
    S.total = Math.max(0, S.total - done); S.unknown = Math.max(0, S.unknown - done);   // it had been counted as 'unknown'
    registerGap(S.lastDetectAt, now);
    S.lastDetectAt = now;
  }
  const fallbackState = S.cam ? (gap ? 'unknown' : 'calibrating') : 'off';
  advance(now, () => {
    if (S.meeting) return S.offKind === 'lunch' ? 'lunch' : 'meeting';
    const st = gap ? (S.cam ? 'unknown' : 'off') : (det ?? fallbackState);
    // just after you log an interruption, leaving the desk / looking away isn't held against you
    return S.kind === 'work' && now < S.graceUntil && DISTRACTED.has(st) ? 'interrupted' : st;
  });
  if (!S.active) return;
  if (gap) S.sinceEye = 0;

  const dt = dtMs / 1000;
  if (S.phase === 'focus' && !S.eyeEnd && det) {
    // camera taken by another app: retry every 15 s
    if (det === 'camBusy') {
      if (!S.busy) {
        S.busy = true; S.retryAt = now;
        notify('Camera busy', S.kind === 'work' ? 'Another app took the camera. In a meeting? Open Focus Flower and switch to meeting mode (M).' : 'Another app (meeting?) is using the camera. Focus time pauses counting.', 'cam');
      }
      if (!S.retrying && now - S.retryAt > 15000) retryCamera();
    } else S.busy = false;

    // fatigue-aware break suggestion
    if (S.fatigue > 0.5) S.tiredT += dt; else S.tiredT = Math.max(0, S.tiredT - dt);
    const longFlow = S.kind !== 'work' && S.mode === 'flowtime' && (now - S.phaseStart) > 90 * 60000;
    if (!S.tiredOffered && (S.tiredT > 20 || longFlow) && !S.cur) {
      S.tiredOffered = true;
      showNudge(`${longFlow ? 'You\'ve been going for 90 minutes.' : 'You look tired (more eye closing and yawns).'} A break now will make the next block better.<br><button class="primary" id="tiredBreak">Take a break</button>`);
      $('#tiredBreak').onclick = () => startBreak();
      notify('Time for a break?', longFlow ? '90 minutes of flow. A rest will help.' : 'Your eyes are closing more and you yawned. A short break will help.', 'tired');
    }
  }

  // Work, Open / Flowtime: a gentle (dismissable) break suggestion every ~75 min, again every hour after that
  if (S.kind === 'work' && S.mode !== 'pomodoro' && S.phase === 'focus' && !S.meeting && S.sinceSuggest > 75 * 60 && !S.cur) {
    S.sinceSuggest = 15 * 60;
    showNudge(`You've worked a good stretch. Stand up, drink water, rest your eyes.<br><button class="primary" id="gentleBreak">Take a break</button> <button class="ghost" id="gentleLater">Later</button>`);
    $('#gentleBreak').onclick = () => startBreak();
    $('#gentleLater').onclick = hideNudge;
    notify('Time for a break?', 'You\'ve been working for over an hour. A short break helps.', 'tired');
  }

  // 20-20-20 reminder (screen-based study types)
  if (S.eye && !S.meeting && S.type !== 'paper' && S.phase === 'focus' && !S.eyeEnd && S.sinceEye >= 20 * 60) startEyeBreak();

  S.lastTick = now;
  softRefresh(now);
  if (now - (S.savedAt || 0) >= 5000) persist();
}

// DOM updates are cheap but not free: ~4 Hz when visible, 1 Hz when hidden (the clock only changes once a second).
function softRefresh(now) {
  if (now - (S.refreshedAt || 0) < (document.hidden ? 1000 : 250)) return;
  S.refreshedAt = now;
  refresh();
  widget?.update();
}

// ----- gaps (sleep / long hidden stretches) -----
// The missing time is removed from the session right away (default = discard). The card lets the user change that.
function registerGap(from, to) {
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
function showGapCard() {
  const g = S.gap, el = $('#gapCard'); if (!g) { el.classList.add('hidden'); return; }
  el.innerHTML = `<b>You were away ${dur(g.ms / 1000)}</b>
    <span>That time isn't counted unless you choose. What was it?</span>
    <div class="row"><button type="button" class="ghost" data-gap="break">Count as break</button>
    <button type="button" class="ghost on" data-gap="discard">Discard (remove from session)</button>
    <button type="button" class="ghost" data-gap="focus">Keep as focused</button></div>`;
  el.classList.remove('hidden');
  announce(`You were away ${dur(g.ms / 1000)}. Choose count as break, discard, or keep as focused.`);
}
function resolveGap(choice) {
  const g = S.gap; if (!g) return;
  S.gap = null;
  const sec = g.ms / 1000;
  if (choice === 'break') { S.lunchSec += sec; S.total += sec; S.gapSec -= sec; }
  else if (choice === 'focus') {
    S.focused += sec; S.total += sec; S.gapSec -= sec;
    S.phaseStart -= g.ms; if (S.phaseEnd) S.phaseEnd -= g.ms;      // the clock gets that time back
    if (S.eyeEnd) S.eyeEnd -= g.ms;
  }
  S.gaps.push({ from: g.from, to: g.to, choice });
  $('#gapCard').classList.add('hidden');
  toast(choice === 'break' ? 'Counted as break' : choice === 'focus' ? 'Kept as focused time' : 'Removed from the session', 1800);
  refresh(); widget?.update(); persist();
}
$('#gapCard').addEventListener('click', (e) => { const b = e.target.closest('[data-gap]'); if (b) resolveGap(b.dataset.gap); });

// Walks time forward from S.lastTick to `now`, splitting at phase / eye-break boundaries,
// so a long gap still ends a pomodoro exactly when it should have ended.
function advance(now, stateOf) {
  let cur = S.lastTick;
  for (let i = 0; i < 24 && S.active && cur < now; i++) {
    if (S.eyeEnd) {                                          // eye break: phase timer is frozen
      const to = Math.min(now, S.eyeEnd);
      freeze(to - cur); S.total += (to - cur) / 1000; cur = to;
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

function onPhaseEnd(at) {
  if (S.phase === 'break') { endBreak(at, true); return; }
  if (S.meeting) { S.phaseEnd = at + 60000; return; }   // don't end a block in the middle of a meeting
  if (S.round >= S.rounds) {
    if (S.sound) chime('done');
    notify('Session complete 🌸', 'Open Focus Flower to write down what you remember.', 'phase', true);
    endSession();
  } else startBreak(at, true);
}

// Adds `dt` seconds spent in `state` to the right bucket and tracks distraction events.
function account(dt, state) {
  if (dt <= 0) return;
  S.total += dt;
  if (S.phase !== 'focus') return;
  if (state === 'meeting' || state === 'interrupted' || state === 'lunch') {       // counted separately, neither focus nor distraction
    if (state === 'meeting') S.meetingSec += dt; else if (state === 'lunch') S.lunchSec += dt; else S.interruptedSec += dt;
    if (S.cur) { closeEvent(); hideNudge(); }
    S.state = state; S.sinceSuggest += state === 'meeting' ? 0 : dt;
    return;
  }
  S.sinceEye += dt; S.sinceSuggest += dt;
  if (GOOD.has(state)) S.focused += dt;
  else if (state === 'calibrating') {
    // calibration counts as focus for the first 10 s only; after that it's neutral
    if (S.calibT < 10) { S.calibT += dt; S.focused += dt; } else S.neutral += dt;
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
function refresh() {
  if (!S.active) return;
  const pomo = S.mode === 'pomodoro';
  const brk = S.phase === 'break';
  const work = S.kind === 'work';
  const p = $('#phase');
  p.textContent = brk ? 'Break' : S.meeting ? offName() : (pomo ? 'Focus' : work && S.mode === 'open' ? 'Open' : 'Flow');
  p.classList.toggle('break', brk);
  $('#clock').textContent = clockText();
  $('#round').textContent = pomo ? `Round ${Math.min(S.round, S.rounds)} of ${S.rounds}`
    : work ? `${mins(S.meetingSec)} in meetings · ${S.breaks} breaks`
      : `Break suggested when you tire · ${S.breaks} breaks`;
  $('#focusedTxt').textContent = mins(S.focused);
  if (work) {
    $('#scoreTxt').textContent = S.interruptions.length;
    $('#growTxt').textContent = `${tasksDone()}/${S.tasks.length}`;
    const t = currentTask();
    $('#taskTxt').textContent = t ? t.text : S.tasks.length ? 'All tasks done 🎉' : 'No tasks yet. Add one below.';
    $('#taskBtn .chk').textContent = t ? '○' : '✓';
    $('#taskBtn').disabled = !t;
    $('#meetBtn').textContent = S.meeting && S.offKind === 'meeting' ? '📞 End meeting' : '📞 Meeting';
    $('#meetBtn').classList.toggle('on', S.meeting && S.offKind === 'meeting');
    $('#meetBtn').disabled = brk || (S.meeting && S.offKind === 'lunch');
    $('#intBtn').disabled = brk;
  } else {
    $('#scoreTxt').textContent = scoreNow() + '%';
    $('#growTxt').textContent = Math.round(clamp(S.focused / S.target) * 100) + '%';
  }
  $('#camMeeting').classList.toggle('hidden', !work);
  const lunch = S.meeting && S.offKind === 'lunch';
  $('#awayBtn').textContent = lunch ? '🍴 Back' : '🍴 Away';
  $('#awayBtn').classList.toggle('on', lunch);
  $('#awayBtn').disabled = brk || (S.meeting && S.offKind === 'meeting');
  $('#breakBtn').disabled = brk;
  $('#fatigueBar').style.width = Math.round((1 - S.fatigue) * 100) + '%';
  const bc = $('#breakClock'); if (bc) bc.textContent = fmt(Math.ceil((S.phaseEnd - S.lastTick) / 1000));
  const ec = $('#eyeClock'); if (ec && S.eyeEnd) ec.textContent = Math.max(0, Math.ceil((S.eyeEnd - S.lastTick) / 1000));
  const k = statusKey();
  if (k !== S.shownKey) setStatus(k);
  $('#camNotice').classList.toggle('hidden', S.state !== 'camBusy' || S.paused || !!S.meeting);
  updateChrome();
}

// ----- pop-out widget (Document Picture-in-Picture) -----
const widgetActions = {
  togglePause,
  takeBreak: () => startBreak(),
  completeTask, toggleMeeting: () => setMeeting(), toggleAway: () => setAway(), interrupt: () => logInterruption(),
  finish: () => {
    const work = S.kind === 'work';
    endSession();
    window.focus();                                          // may be ignored by the browser
    notify(work ? 'Open Focus Flower to wrap up' : 'Open Focus Flower to recall', work ? 'Your work session is finished. Log what you got done.' : 'Your session is finished. Write down what you remember.', 'finish', true);
  },
};
function widgetModel() {
  if (!S.active) return null;
  const brk = S.phase === 'break';
  const k = statusKey();
  const work = S.kind === 'work';
  const t = work ? currentTask() : null;
  return {
    work: work ? { task: t ? t.text : S.tasks.length ? 'All tasks done 🎉' : 'No task set', canDone: !!t, done: tasksDone(), total: S.tasks.length, ints: S.interruptions.length, meeting: !!S.meeting && S.offKind === 'meeting' } : null,
    away: !!S.meeting && S.offKind === 'lunch', offBusy: !!S.meeting, reduced: REDUCED,
    goal: { done: todayFocused(), target: goalSec() },
    phaseLabel: brk ? 'Break' : S.meeting ? offName() : (S.mode === 'pomodoro' ? 'Focus' : work && S.mode === 'open' ? 'Open' : 'Flow'), isBreak: brk,
    clock: clockText(), state: k, statusText: STATUS_TEXT[k] || k, paused: S.paused,
    score: scoreNow(), grown: Math.round(clamp(S.focused / S.target) * 100),
    seed: S.seed, palette: S.palette, growth: seedGrowth(growthNow()),
    healthy: S.paused || brk || GOOD.has(S.state) || NEUTRAL.has(S.state),
  };
}
function initWidgetUi() {
  const ok = widgetSupported();
  $('#popBtn').classList.toggle('hidden', !ok);
  const tip = $('#widgetTip');
  tip.classList.toggle('hidden', ok);
  tip.textContent = ok ? '' : 'The always-on-top widget needs Chrome or Edge 116+. The tab title and icon still show your timer.';
  tip.title = tip.textContent;
  $('#popBtn').textContent = '🗗 Pop-out widget (W)';
}
async function toggleWidget() {
  if (widget) { closeWidget(); return; }
  if (!widgetSupported() || !S.active) return;
  try {
    widget = await openWidget({ model: widgetModel, actions: widgetActions, onClose: () => { widget = null; syncWidgetUi(); } });
    syncWidgetUi();
  } catch (e) { toast('Could not open the widget: ' + e.message); }
}
function closeWidget() { const w = widget; widget = null; w?.close(); syncWidgetUi(); }
function syncWidgetUi() {
  $('#popBtn').textContent = widget ? '🗗 Close widget' : '🗗 Pop-out widget (W)';
  if (widget) $('#widgetTip').classList.add('hidden');
}
$('#popBtn').onclick = toggleWidget;
// First time the user switches away: leave a hint (opening needs a click, so we can't auto-open).
document.addEventListener('visibilitychange', () => {
  detector?.setMinGap(detectGap()); detector?.setLowPower(lowPower());
  if (document.hidden) { persist(); if (S.active) S.hiddenOnce = true; return; }
  if (S.active && S.hiddenOnce && !S.tipShown && widgetSupported() && !widget) {
    S.tipShown = true;
    const tip = $('#widgetTip');
    tip.textContent = 'Tip: pop out the widget to keep it on top while you work (press W).';
    tip.classList.remove('hidden');
  }
});

// ASCII mirror: you, drawn in characters, coloured by focus state
const mirror = $('#mirror');
const mctx = mirror.getContext('2d');
const small = document.createElement('canvas');
small.width = 48; small.height = 30;
const sctx = small.getContext('2d', { willReadFrequently: true });
const RAMP = ' .:-=+*#%@';
const STATE_COL = { lunch: '#8ad6c4', meeting: '#b48cff', interrupted: '#ffbe5c', unknown: '#a39aa6', camBusy: '#a39aa6', break: '#a39aa6', focused: '#5fe0a0', calibrating: '#ffbe5c', lookingAway: '#ffbe5c', phone: '#ff6b6b', away: '#ff6b6b', sleepy: '#7aa8ff', paused: '#a39aa6', off: '#a39aa6' };
const glyphs = document.createElement('canvas'); let glyphKey = '';
function drawMirror() {
  if (!S.cam || video.readyState < 2 || document.hidden || S.state === 'camBusy' || S.meeting || lowPower() || widget) return;
  sctx.save(); sctx.scale(-1, 1);
  sctx.drawImage(video, -small.width, 0, small.width, small.height);
  sctx.restore();
  const d = sctx.getImageData(0, 0, small.width, small.height).data;
  mctx.fillStyle = '#050407'; mctx.fillRect(0, 0, mirror.width, mirror.height);
  const cw = mirror.width / small.width, ch = mirror.height / small.height;
  const col = STATE_COL[S.paused ? 'paused' : S.state] || '#fff';
  const gw = Math.ceil(cw), gh = Math.ceil(ch);
  if (glyphKey !== col + gw + 'x' + gh) {                    // glyph atlas: drawImage per cell is far cheaper than fillText
    glyphKey = col + gw + 'x' + gh;
    glyphs.width = gw * RAMP.length; glyphs.height = gh;
    const g = glyphs.getContext('2d');
    g.font = `bold ${Math.round(ch * 1.05)}px ui-monospace, monospace`; g.textBaseline = 'top'; g.fillStyle = col;
    for (let k = 0; k < RAMP.length; k++) if (RAMP[k] !== ' ') g.fillText(RAMP[k], k * gw, 0);
  }
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const span = Math.max(30, hi - lo);
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const i = (y * small.width + x) * 4;
      const v = ((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) - lo) / span;
      const k = Math.min(RAMP.length - 1, Math.floor(v * RAMP.length));
      if (RAMP[k] !== ' ') mctx.drawImage(glyphs, k * gw, 0, gw, gh, x * cw, y * ch, gw, gh);
    }
  }
}

function endSession() {
  if (!S.active) return;
  S.endedAt = S.endedAt || Date.now();
  if (S.gap) S.gap = null;                                 // an unanswered gap stays discarded
  if (S.meeting) { S.meeting = false; S.offKind = null; }
  closeEvent();
  S.active = false; S.finishing = true;
  stopTicker();
  detector?.stop();
  setNoise(false);
  closeWidget();
  closeOverlay(); hideNudge();
  $('#camNotice').classList.add('hidden');
  if (S.kind === 'work') { persist(); showWrapup(); return; }
  persist();                                   // keep until the flower is planted (reload-safe)
  screen = 'recall';
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== 'recall'));
  startRecall({
    eyebrow: 'Brain dump',
    title: `What do you remember about ${S.topic}?`,
    sub: 'Close your notes. Write every point you can recall, one per line. Each point becomes a petal. Testing yourself like this is the most effective way to make it stick.',
    onDone: (pts) => { S.points = pts; showReflect(); },
  });
}

// ---------- WORK: WRAP-UP ----------
let wrapDirty = false;
function showWrapup() {
  setIdleChrome();
  document.title = 'Wrap-up · Focus Flower';
  screen = 'wrapup';
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== 'wrapup'));
  setAccent(S.palette);
  Object.assign(scene, { flower: new Flower({ seed: S.seed, palette: S.palette, petals: 8, density: 0.8 }), growth: growthNow(), health: 1, bloom: 1, wilt: 0, targetWilt: 0, cx: () => (W > 860 ? W * 0.82 : W / 2), baseY: () => H * 1.0, scale: 0.8, dim: 0.5 });
  scene.targetGrowth = undefined;
  $('#wrapTitle').textContent = S.topic;
  $('#wrapTasks').innerHTML = S.tasks.length
    ? S.tasks.map((t, i) => `<li><label><input type="checkbox" data-i="${i}" ${t.done ? 'checked' : ''}/> <span>${esc(t.text)}</span></label></li>`).join('')
    : '<li class="muted small">No tasks this session. Write what you did below.</li>';
  $('#wrapInts').innerHTML = S.interruptions.map((x) => `<li>${hhmm(x.at)} · ${esc(x.reason || 'no reason')}</li>`).join('');
  $('#wrapNext').value = '';
  wrapDirty = false;
  syncWrapDone(true);
  renderWrapSummary();
}
const wrapDoneTasks = () => $$('#wrapTasks input').filter((b) => b.checked).map((b) => S.tasks[+b.dataset.i].text);
function syncWrapDone(force) {
  if (wrapDirty && !force) return;
  $('#wrapDone').value = wrapDoneTasks().join('\n');
  updateWrapCount();
}
function wrapPoints() {
  const seen = new Set();
  return linesOf($('#wrapDone').value).filter((l) => { const k = l.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
function updateWrapCount() { const n = wrapPoints().length; $('#wrapCount').textContent = `${n} petal${n === 1 ? '' : 's'}`; }
function renderWrapSummary() {
  $('#wrapSummary').innerHTML = `
    <div><b>${mins(S.focused)}</b><span>focused</span></div>
    <div><b>${mins(S.meetingSec)}</b><span>in meetings</span></div>
    <div><b>${wrapDoneTasks().length}/${S.tasks.length}</b><span>tasks done</span></div>
    <div><b>${S.interruptions.length}</b><span>interruptions</span></div>`;
}
$('#wrapTasks').addEventListener('change', () => { syncWrapDone(); renderWrapSummary(); });
$('#wrapDone').addEventListener('input', () => { wrapDirty = true; updateWrapCount(); });
$('#wrapSave').onclick = () => {
  const now = Date.now();
  const checked = new Set($$('#wrapTasks input').filter((b) => b.checked).map((b) => +b.dataset.i));
  S.tasks.forEach((t, i) => { t.done = checked.has(i); if (t.done && !t.doneAt) t.doneAt = now; if (!t.done) delete t.doneAt; });
  const points = wrapPoints();
  const session = {
    id: S.id, kind: 'work', topic: S.topic, goal: '', date: S.startedAt || now, end: Math.max(S.endedAt || now, S.startedAt || 0), type: 'work', mode: S.mode,
    focused: Math.round(S.focused), total: Math.round(S.total), meeting: Math.round(S.meetingSec), away: Math.round(S.lunchSec || 0), score: scoreNow(),
    gaps: S.gaps || [],
    distractions: Object.fromEntries(Object.entries(S.dist).map(([k, v]) => [k, Math.round(v)])),
    events: S.events.length, fatiguePeak: +S.fatiguePeak.toFixed(2),
    tasks: S.tasks.map((t) => ({ text: t.text, done: t.done, doneAt: t.doneAt })),
    interruptions: S.interruptions.map((x) => ({ at: x.at, reason: x.reason })),
    notes: points.join('\n'), nextStep: $('#wrapNext').value.trim(),
    points, goalMet: '', nextTime: '',
    palette: S.palette, seed: S.seed, growth: Math.max(0.55, growthNow()), stage: 0, lastReview: null, reviews: [],
  };
  addSession(session);
  S.finishing = false; clearLive();
  showBloom(session, 'new');
};

// ---------- WORK: TODAY ----------
const fmtGoalH = (h) => `${+h.toFixed(2)}h`;
function showToday() {
  setAccent(0);
  scene.dim = 0;                                           // Today is a data screen: no big flower behind it
  const all = workSessions();
  const everything = loadSessions();
  const now = Date.now();
  const list = sessionsOn(all, now);
  const t = totals(list);
  $('#todayDate').textContent = dateLabel(now);
  $('#todayStats').innerHTML = `
    <div><b>${dur(t.focused)}</b><span>focused</span></div>
    <div><b>${dur(t.meeting)}</b><span>meetings</span></div>
    <div><b>${t.tasksDone}</b><span>tasks done</span></div>
    <div><b>${t.interruptions}</b><span>interruptions</span></div>
    <div><b>${streak(everything, now)}🔥</b><span>day streak</span></div>`;
  $('#timeline').innerHTML = list.length ? list.map((s) => `
    <div class="tl">
      <span class="when">${hhmm(s.date)} – ${hhmm(endOf(s))}${s.clipped ? ' <span class="muted">(crosses midnight)</span>' : ''}</span>
      <span class="what">${esc(s.topic)}</span>
      <span class="meta">focused ${dur(s.focused)} · meetings ${dur(s.meeting)}${s.away ? ` · away ${dur(s.away)}` : ''} · ⚡ ${(s.interruptions || []).length} · ✓ ${(s.tasks || []).filter((k) => k.done).length}/${(s.tasks || []).length}</span>
      ${(s.tasks || []).length ? `<span class="tasks">${s.tasks.map((k) => `<span class="${k.done ? 'done' : ''}">${k.done ? '✓' : '○'} ${esc(k.text)}</span>`).join('<br>')}</span>` : ''}
      ${s.nextStep ? `<span class="meta">➜ next: ${esc(s.nextStep)}</span>` : ''}
    </div>`).join('') : '<p class="muted">No work sessions yet today. Start one from Home → Work.</p>';

  // daily goals
  const wGoal = settings.goals.work * 3600, sGoal = settings.goals.study * 3600;
  const sToday = finishedToday('study');
  const pct = clamp(t.focused / wGoal);
  $('#goalRing').style.setProperty('--p', Math.round(pct * 100));
  $('#goalRing').setAttribute('aria-label', `Work goal: ${dur(t.focused)} of ${fmtGoalH(settings.goals.work)}`);
  $('#goalRingTxt').textContent = Math.round(pct * 100) + '%';
  $('#goalWork').textContent = `${dur(t.focused)} / ${fmtGoalH(settings.goals.work)}`;
  $('#goalStudy').textContent = `${dur(sToday)} / ${fmtGoalH(settings.goals.study)}`;
  $('#goalStudyBar').style.width = Math.round(clamp(sToday / sGoal) * 100) + '%';
  $('#goalStudyBarWrap').setAttribute('aria-label', `Study goal: ${dur(sToday)} of ${fmtGoalH(settings.goals.study)}`);
  $('#goalWorkIn').value = settings.goals.work; $('#goalStudyIn').value = settings.goals.study;

  // 7-day chart with y-axis and goal line
  const days = lastDays(all, 7, now);
  const maxS = Math.min(24 * 3600, Math.max(3600, wGoal * 1.15, ...days.map((d) => d.focused + d.meeting)));
  $('#weekAxis').innerHTML = [maxS, maxS / 2, 0].map((v) => `<span>${hoursLabel(v)}</span>`).join('');
  const goalPct = clamp(wGoal / maxS) * 100;
  $('#weekChart').innerHTML = `<i class="goalLine" style="bottom:${goalPct}%" title="Daily goal ${fmtGoalH(settings.goals.work)}"><em>goal ${hoursLabel(wGoal)}</em></i>` + days.map((d, i) => {
    const fh = clamp(d.focused / maxS) * 100, mh = Math.min(100 - fh, clamp(d.meeting / maxS) * 100);
    const label = new Date(d.day).toLocaleDateString('en-GB', { weekday: 'short' });
    return `<div class="bar ${i === 6 ? 'today' : ''}" title="${dateLabel(d.day)}: ${dur(d.focused)} focused, ${dur(d.meeting)} meetings">
      <div class="stack"><b style="bottom:calc(${fh + mh}% + 3px)">${hoursLabel(d.focused)}</b><i class="f" style="height:${fh}%"></i><i class="m" style="height:${mh}%"></i></div><span>${label}</span></div>`;
  }).join('');
  $('#weekChart').setAttribute('aria-label', 'Focused hours, last 7 days: ' + days.map((d) => `${new Date(d.day).toLocaleDateString('en-GB', { weekday: 'short' })} ${dur(d.focused)}`).join(', '));
  $('#standupText').value = standup(all, now);
}
for (const [id, key] of [['#goalWorkIn', 'work'], ['#goalStudyIn', 'study']]) {
  $(id).addEventListener('change', (e) => {
    const v = clamp(+e.target.value || 0, 0.5, 16);
    settings.goals[key] = v; saveSettings(settings); goalBase.at = 0; showToday();
  });
}
async function copyText(text) {
  window.__ff.lastCopied = text;
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); return ok;
  }
}
$('#copyMd').onclick = async () => toast((await copyText(dayMarkdown(workSessions()))) ? 'Copied today as Markdown' : 'Could not copy');
$('#standupCopy').onclick = async () => toast((await copyText($('#standupText').value)) ? 'Standup copied' : 'Could not copy');
$('#copyWeek').onclick = async () => toast((await copyText(weeklyReport(workSessions(), studySessions(), Date.now(), settings.goals.work * 3600))) ? 'Weekly report copied' : 'Could not copy');
$('#standupRegen').onclick = () => { $('#standupText').value = standup(workSessions()); };
$('#exportCsv').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toCSV(workSessions())], { type: 'text/csv' }));
  a.download = `focus-flower-work-${isoDate(Date.now())}.csv`;
  a.click();
};

// ---------- RECALL ----------
let recallTimer = null, recallCb = null;
function startRecall({ eyebrow, title, sub, onDone }) {
  document.title = S.finishing ? 'Recall · Focus Flower' : 'Focus Flower'; setFavicon('idle');
  $('#recallEyebrow').textContent = eyebrow;
  $('#recallTitle').textContent = title;
  $('#recallSub').textContent = sub;
  $('#recallText').value = '';
  $('#recallCount').textContent = '0 points';
  recallCb = onDone;
  let left = 120;
  $('#recallClock').textContent = fmt(left);
  clearInterval(recallTimer);
  recallTimer = setInterval(() => {
    left--; $('#recallClock').textContent = left > 0 ? fmt(left) : 'Time! Add anything else, then press Done';
    if (left <= 0) clearInterval(recallTimer);
  }, 1000);
  setTimeout(() => $('#recallText').focus(), 50);
}
$('#recallText').addEventListener('input', () => {
  const n = linesOf($('#recallText').value).length;
  $('#recallCount').textContent = `${n} point${n === 1 ? '' : 's'}`;
});
$('#recallDone').onclick = () => {
  const pts = linesOf($('#recallText').value);
  if (!pts.length && !confirm('No points written. Continue anyway?')) return;
  clearInterval(recallTimer);
  recallCb?.(pts);
};

// ---------- REFLECT ----------
const goalChips = chipGroup('goalMet', 'partly');
function showReflect() {
  setIdleChrome();
  screen = 'reflect';
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== 'reflect'));
  const score = scoreNow();
  const worst = Object.entries(S.dist).sort((a, b) => b[1] - a[1])[0];
  const counts = S.events.reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
  const label = { away: 'Away from desk', phone: 'Phone', lookingAway: 'Looking away', sleepy: 'Sleepy' };
  const TIP = {
    phone: 'Your phone was the biggest thief. Next time, keep it in another room or in a drawer.',
    away: 'You left the desk often. Keep water and everything you need within reach before you start.',
    lookingAway: 'Your mind wandered. Write the very next small step on paper before each block.',
    sleepy: 'You got sleepy. Try studying earlier, sit upright with good light, and take Flowtime breaks when tired.',
  };
  let tip = 'Strong session! Keep the same setup next time.';
  if (worst && worst[1] > 30) tip = TIP[worst[0]];
  else if (S.fatiguePeak > 0.55) tip = 'You got tired near the end. Try a shorter block or study at a fresher time of day.';
  if (!S.cam) tip = 'Camera was off, so focus was counted on trust. Turn the webcam on for real feedback.';
  $('#summary').innerHTML = `
    <div><b>${mins(S.focused)}</b><span>focused</span></div>
    <div><b>${score}%</b><span>focus score</span></div>
    <div><b>${S.points.length}</b><span>points recalled</span></div>
    <div><b>${S.events.length}</b><span>distractions${S.events.length ? ': ' + Object.entries(counts).map(([k, v]) => `${label[k]} ×${v}`).join(', ') : ''}</span></div>
    <div class="tip">💡 ${tip}</div>`;
  $('#nextTime').value = '';
  S.score = score;
}

$('#saveBtn').onclick = () => {
  const session = {
    id: S.id, topic: S.topic, goal: S.goal, date: Date.now(), start: S.startedAt, end: S.endedAt || Date.now(), type: S.type, mode: S.mode,
    focused: Math.round(S.focused), total: Math.round(S.total), away: Math.round(S.lunchSec || 0), score: S.score, gaps: S.gaps || [],
    distractions: Object.fromEntries(Object.entries(S.dist).map(([k, v]) => [k, Math.round(v)])),
    events: S.events.length, fatiguePeak: +S.fatiguePeak.toFixed(2),
    points: S.points, goalMet: goalChips.get(), nextTime: $('#nextTime').value.trim(),
    palette: S.palette, seed: scene.flower.seed, growth: clamp(S.focused / S.target), stage: 0, lastReview: null, reviews: [],
  };
  addSession(session);
  S.finishing = false; clearLive();
  showBloom(session, 'new');
};

// ---------- BLOOM ----------
function flowerFor(s, density = 1) {
  return new Flower({ seed: s.seed, palette: s.palette, words: s.points.length ? s.points : [s.topic], petals: clamp(s.points.length, 5, 12), density });
}
function showBloom(s, kind) {
  setIdleChrome();
  screen = 'bloom';
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== 'bloom'));
  setAccent(s.palette);
  const g = Math.max(0.55, s.growth);
  Object.assign(scene, { flower: flowerFor(s), growth: Math.min(scene.growth, g), targetGrowth: g, health: 1, bloom: 0, wilt: kind === 'revive' ? scene.wilt : 0, targetWilt: 0, cx: () => W / 2, baseY: () => H * 0.72, scale: 0.95, dim: 1 });
  const next = INTERVALS[Math.min(s.stage, INTERVALS.length - 1)];
  const work = s.kind === 'work';
  $('#bloomGarden').classList.toggle('hidden', work);
  $('#bloomToday').classList.toggle('hidden', !work);
  if (work && kind === 'new') {
    $('#bloomEyebrow').textContent = 'Work log saved';
    $('#bloomTitle').textContent = `${s.points.length} petal${s.points.length === 1 ? '' : 's'} from what you got done`;
    $('#bloomSub').textContent = `${mins(s.focused)} focused on ${s.topic}. Work flowers live in Today and never wilt.` + (s.nextStep ? ` Next time: ${s.nextStep}` : '');
  } else if (kind === 'new') {
    $('#bloomEyebrow').textContent = 'Planted in your garden';
    $('#bloomTitle').textContent = `${s.points.length} petal${s.points.length === 1 ? '' : 's'} from what you remembered`;
    $('#bloomSub').textContent = `${mins(s.focused)} focused on ${s.topic}. Revise it in ${next} day${next === 1 ? '' : 's'} to keep it blooming. Spacing out revisions is how memories last.`;
  } else {
    $('#bloomEyebrow').textContent = 'Revived';
    $('#bloomTitle').textContent = s.lastScore >= 60 ? 'Memory strengthened 🌸' : 'Watered. Keep going.';
    $('#bloomSub').textContent = `You remembered ${s.lastScore}% of your points. Next revision in ${next} day${next === 1 ? '' : 's'}.`;
  }
  updateDueBadge();
}

// ---------- GARDEN ----------
function rel(ms) {
  const d = Math.round(ms / DAY);
  if (Math.abs(ms) < DAY / 2) return 'today';
  return d > 0 ? `in ${d} day${d === 1 ? '' : 's'}` : `${-d} day${d === -1 ? '' : 's'} overdue`;
}
let gardenFlowers = [];
function showGarden() {
  setAccent(0);
  Object.assign(scene, { dim: 0 });                          // no big flower behind the garden
  const all = studySessions();
  const now = Date.now();
  const total = all.reduce((a, s) => a + s.focused, 0);
  $('#gstats').innerHTML = `
    <div><b>${all.length}</b><span>flowers</span></div>
    <div><b>${mins(total)}</b><span>focused</span></div>
    <div><b>${streak(loadSessions())}🔥</b><span>day streak</span></div>`;
  const due = all.filter((s) => dueAt(s) <= now);
  $('#dueList').innerHTML = due.length
    ? `🥀 <b>${due.length}</b> topic${due.length > 1 ? 's' : ''} due for revision: ${due.map((s) => esc(s.topic)).join(', ')}`
    : '';
  const beds = $('#beds');
  if (!all.length) {
    beds.innerHTML = '<div class="empty">No flowers yet. Finish a focus session to plant your first one.</div>';
    gardenFlowers = [];
    return;
  }
  const sorted = [...all].sort((a, b) => dueAt(a) - dueAt(b));
  beds.innerHTML = sorted.map((s) => {
    const d = dueAt(s) - now;
    return `<div class="bed" data-id="${s.id}">
      <canvas width="420" height="420"></canvas>
      <div class="info">
        <span class="t">${esc(s.topic)}</span>
        <span class="m">${new Date(s.date).toLocaleDateString()} · ${mins(s.focused)} · ${s.points.length} points · ${s.score}% focus</span>
        <span class="due ${d <= 0 ? 'over' : ''}">${d <= 0 ? '🥀 Revision ' + (rel(d) === 'today' ? 'due today' : rel(d)) : '🌸 Next revision ' + rel(d)}</span>
        <div class="acts">
          <button class="primary rev">Revise</button>
          <button class="ghost view">View</button>
          <button class="del" title="Delete" aria-label="Delete flower: ${esc(s.topic)}">✕</button>
        </div>
      </div></div>`;
  }).join('');
  gardenFlowers = sorted.map((s) => ({ s, f: flowerFor(s, 0.55), wilt: wiltOf(s, now), canvas: beds.querySelector(`[data-id="${s.id}"] canvas`) }));
}
$('#beds').addEventListener('click', (e) => {
  const bed = e.target.closest('.bed'); if (!bed) return;
  const s = studySessions().find((x) => x.id === bed.dataset.id); if (!s) return;
  if (e.target.closest('.del')) {
    if (confirm(`Delete the flower for "${s.topic}"?`)) { deleteSession(s.id); showGarden(); updateDueBadge(); }
  } else if (e.target.closest('.rev')) startRevise(s);
  else if (e.target.closest('.view')) viewFlower(s);
});

function viewFlower(s) {
  showBloom(s, 'view');
  scene.growth = Math.max(0.55, s.growth); scene.bloom = 1;
  scene.wilt = scene.targetWilt = wiltOf(s);
  $('#bloomEyebrow').textContent = new Date(s.date).toLocaleString();
  $('#bloomTitle').textContent = s.topic;
  $('#bloomSub').innerHTML = `${mins(s.focused)} focused · ${s.score}% focus score · goal: ${esc(s.goalMet || '-')}` +
    (s.nextTime ? `<br>Next time: ${esc(s.nextTime)}` : '') +
    (s.reviews?.length ? `<br>Revised ${s.reviews.length}× · last score ${s.reviews.at(-1).score}%` : '');
}

// ---------- REVISE (spaced retrieval) ----------
let revising = null;
function startRevise(s) {
  revising = s;
  setAccent(s.palette);
  Object.assign(scene, { flower: flowerFor(s), growth: Math.max(0.55, s.growth), health: 1, bloom: 0, wilt: wiltOf(s), targetWilt: wiltOf(s), cx: () => W / 2, baseY: () => H * 1.25, scale: 0.9, dim: 0.35 });
  screen = 'recall';
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== 'recall'));
  startRecall({
    eyebrow: 'Revision',
    title: `Recall: ${s.topic}`,
    sub: 'Without looking at anything, write what you remember. Then you\'ll compare with what you knew last time.',
    onDone: (pts) => showCompare(s, pts),
  });
}

const STOP = new Set('the a an and or of to in is are was were be for on with by as at from that this it its into than then also'.split(' '));
const words = (t) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((w) => w.length > 2 && !STOP.has(w)) || []);
function matches(point, recallWords) {
  const w = [...words(point)];
  if (!w.length) return false;
  const hit = w.filter((x) => recallWords.has(x) || [...recallWords].some((r) => r.length > 4 && (r.startsWith(x.slice(0, 5)) || x.startsWith(r.slice(0, 5))))).length;
  return hit / w.length >= 0.5;
}
function showCompare(s, newPts) {
  screen = 'compare';
  scene.dim = 0;
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== 'compare'));
  const rw = words(newPts.join(' '));
  $('#compareList').innerHTML = s.points.map((p, i) =>
    `<li><label><input type="checkbox" data-i="${i}" ${matches(p, rw) ? 'checked' : ''}/> <span>${esc(p)}</span></label></li>`).join('')
    || '<li class="muted">This flower had no points saved. Your new recall will become its petals.</li>';
  const upd = () => {
    const boxes = $$('#compareList input');
    const k = boxes.filter((b) => b.checked).length;
    $('#compareScore').textContent = boxes.length ? `${k} / ${boxes.length} remembered (${Math.round((k / boxes.length) * 100)}%)` : '';
  };
  $('#compareList').onchange = upd; upd();
  $('#compareDone').onclick = () => {
    const boxes = $$('#compareList input');
    const score = boxes.length ? Math.round((boxes.filter((b) => b.checked).length / boxes.length) * 100) : 100;
    const oldW = words(s.points.join(' '));
    const extra = newPts.filter((p) => !matches(p, oldW));
    let updated;
    updateSession(s.id, (x) => {
      x.reviews = [...(x.reviews || []), { at: Date.now(), score }];
      x.stage = score >= 60 ? Math.min((x.stage || 0) + 1, INTERVALS.length - 1) : Math.max(0, (x.stage || 0) - 1);
      x.lastReview = Date.now();
      x.lastScore = score;
      x.points = [...x.points, ...extra].slice(0, 24);
      updated = x;
    });
    showBloom(updated, 'revive');
  };
}

// ---------- backup ----------
$('#exportBtn').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportAll()], { type: 'application/json' }));
  a.download = `focus-flower-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
};
$('#importFile').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const n = importAll(await f.text()); toast(`Imported ${n} session${n === 1 ? '' : 's'} (study + work)`); showGarden(); updateDueBadge(); }
  catch (err) { toast('Import failed: ' + err.message); }
  e.target.value = '';
};

// ---------- main loop (drawing only; session logic runs in tick()) ----------
// Budget: ~30 fps visible (15 in low power / reduced motion), ~5 fps while the pop-out widget is open
// (you're not looking at this page), nothing when hidden, and nothing but the cached backdrop on data screens.
let last = performance.now();
let mirrorAt = 0, drawAt = 0, bgClean = false;
addEventListener('resize', () => { bgClean = false; });
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { last = now; return; }              // nothing to draw: save CPU/battery
  const inSession = screen === 'session' && S.active;
  const animating = scene.dim > 0.01 || screen === 'garden';
  if (!animating) {                                         // Today / compare / hidden flower: draw the backdrop once
    if (!bgClean) { ctx.clearRect(0, 0, W, H); bgClean = true; }
    last = now; return;
  }
  bgClean = false;
  const gapMs = inSession && widget ? 200 : screen === 'garden' ? 50 : (lowPower() || REDUCED) ? 66 : inSession ? (S.kind === 'work' ? 100 : 80) : 33;   // in a session the flower turns slowly: ~12 fps (10 in Work, which runs all day) still looks smooth
  if (now - drawAt < gapMs - 3) return;
  drawAt = now;
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (inSession) {
    if (now - mirrorAt > 250) { drawMirror(); mirrorAt = now; }   // ASCII mirror ~6 fps
    scene.growth += (growthNow() - scene.growth) * Math.min(1, dt * 2);
    const healthy = S.paused || S.phase === 'break' || GOOD.has(S.state) || NEUTRAL.has(S.state);
    scene.health += ((healthy ? 1 : 0.15) - scene.health) * Math.min(1, dt * 1.5);
  } else if (screen === 'bloom') {
    if (scene.targetGrowth != null) scene.growth += (scene.targetGrowth - scene.growth) * Math.min(1, dt * 1.2);
    if (Math.abs(scene.growth - (scene.targetGrowth ?? scene.growth)) < 0.05) scene.bloom = Math.min(1, scene.bloom + dt * 0.35);
  }
  scene.wilt += (scene.targetWilt - scene.wilt) * Math.min(1, dt * 1.2);

  ctx.clearRect(0, 0, W, H);                                // backdrop is plain CSS now: no full-screen image blit per frame

  if (scene.dim > 0.01) {
    ctx.globalAlpha = scene.dim;
    scene.flower.draw(ctx, W, H, t, {
      growth: inSession ? seedGrowth(scene.growth) : scene.growth, health: scene.health, bloomWords: scene.bloom, wilt: scene.wilt,
      scale: scene.scale, cx: scene.cx(), baseY: scene.baseY(), spin: !REDUCED, twinkle: !REDUCED,
    });
    ctx.globalAlpha = 1;
  }

  // garden mini flowers
  if (screen === 'garden') {
    for (const g of gardenFlowers) {
      const c = g.canvas; if (!c) continue;
      const r = c.getBoundingClientRect();
      if (r.bottom < 0 || r.top > H) continue;
      const cc = c.getContext('2d');
      cc.clearRect(0, 0, c.width, c.height);
      g.f.draw(cc, c.width, c.height, t + g.s.seed, { growth: Math.max(0.55, g.s.growth), health: 1, wilt: g.wilt, scale: 1.45, baseY: c.height * 1.02, spin: !REDUCED, twinkle: !REDUCED });
    }
  }
}

// boot
window.__ff = { S, scene, tick, get detector() { return detector; }, get widget() { return widget; } };
showHome();
requestAnimationFrame(frame);
