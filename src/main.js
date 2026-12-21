import { Flower, PALETTES } from './flower.js';
import { FocusDetector } from './detector.js';
import { setNoise, chime } from './audio.js';
import { openWidget, widgetSupported } from './widget.js';
import {
  loadSessions, addSession, updateSession, deleteSession, dueAt, wiltOf,
  loadSettings, saveSettings, exportAll, importAll, INTERVALS, saveLive, loadLive, clearLive,
} from './store.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const fmt = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const mins = (sec) => (sec >= 3600 ? `${(sec / 3600).toFixed(1)}h` : `${Math.round(sec / 60)}m`);
const DAY = 86400000;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const linesOf = (t) => t.split('\n').map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim()).filter((l) => l.length > 1);

// ---------- background canvas ----------
const bg = $('#bg');
const ctx = bg.getContext('2d');
let W = 0, H = 0, DPR = 1;
const bgCache = document.createElement('canvas');   // radial vignette, redrawn only on resize
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  bg.width = W * DPR; bg.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  bgCache.width = bg.width; bgCache.height = bg.height;
  const g = bgCache.getContext('2d');
  const grd = g.createRadialGradient(bg.width / 2, bg.height * 0.55, 0, bg.width / 2, bg.height * 0.55, Math.max(bg.width, bg.height) * 0.75);
  grd.addColorStop(0, '#120e18'); grd.addColorStop(1, '#050408');
  g.fillStyle = grd; g.fillRect(0, 0, bg.width, bg.height);
}
addEventListener('resize', resize);
resize();

const settings = { type: 'screen', mode: 'pomodoro', focusMin: 25, breakMin: 5, rounds: 2, useCam: true, usePhone: true, eyeBreak: true, nudgeSound: true, ...loadSettings() };

// What the background shows
const scene = {
  flower: new Flower({ seed: 7, palette: 0, words: ['recall', 'focus', 'space it out', 'test yourself', 'rest', 'breathe', 'grow'], petals: 7 }),
  growth: 1, health: 1, bloom: 1, wilt: 0, targetWilt: 0, cx: () => W * 0.32, baseY: () => H * 0.95, scale: 1.0, dim: 0.55,
};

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
  if (!S.active && name !== 'session') setIdleChrome();
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== name));
  if (name === 'home') showHome();
  if (name === 'garden') showGarden();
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
  const set = (v) => { g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); };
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
  Object.assign(scene, {
    flower: scene.homeFlower || (scene.homeFlower = new Flower({ seed: 7, palette: 0, words: ['recall', 'focus', 'space it out', 'test yourself', 'rest', 'breathe', 'grow'], petals: 7 })),
    growth: 1, health: 1, bloom: 1, wilt: 0, targetWilt: 0, cx: () => (W > 860 ? W * 0.3 : W / 2), baseY: () => H * 1.02, scale: 0.78, dim: 0.75,
  });
  const topics = [...new Set(loadSessions().map((s) => s.topic))];
  $('#topics').innerHTML = topics.map((t) => `<option value="${esc(t)}">`).join('');
  for (const k of ['focusMin', 'breakMin', 'rounds']) $('#' + k).value = settings[k];
  for (const k of ['useCam', 'usePhone', 'eyeBreak', 'nudgeSound']) $('#' + k).checked = settings[k];
  updateModeHint();
  updateDueBadge();
  showResumeCard();
  setIdleChrome();
}
function updateDueBadge() {
  const n = loadSessions().filter((s) => dueAt(s) <= Date.now()).length;
  const b = $('#dueBadge');
  b.textContent = n; b.classList.toggle('hidden', !n);
}

$('#setup').addEventListener('submit', (e) => {
  e.preventDefault();
  Object.assign(settings, {
    type: typeChips.get(), mode: modeChips.get(),
    focusMin: +$('#focusMin').value || 25, breakMin: +$('#breakMin').value || 5, rounds: +$('#rounds').value || 1,
    useCam: $('#useCam').checked, usePhone: $('#usePhone').checked, eyeBreak: $('#eyeBreak').checked, nudgeSound: $('#nudgeSound').checked,
  });
  saveSettings(settings);
  startSession($('#topic').value.trim() || 'Study', $('#goal').value.trim());
});

// ---------- SESSION ----------
// Timing is wall-clock based (Date.now()) and driven by a Web Worker ticker, so it stays
// accurate when the tab is hidden. requestAnimationFrame is only used for drawing.
const S = { active: false };
const video = $('#cam');
let detector = null;
let widget = null;                 // Document Picture-in-Picture widget, if open
const GAP_MS = 3000;               // a tick this late = page was suspended / computer slept
const TICK_MS = 200;               // ticker period (also gives ~5 detections per second)

const STATUS_TEXT = {
  focused: 'Focused', away: 'Away from desk', phone: 'Phone in hand', lookingAway: 'Looking away',
  sleepy: 'Eyes closing', calibrating: 'Calibrating: look at your screen', off: 'Camera off: honour mode', paused: 'Paused',
  unknown: 'Camera not responding', camBusy: 'Camera busy / in a meeting', break: 'On a break',
};
const NUDGES = {
  away: 'Your flower is waiting for you 🌱',
  phone: 'Phone spotted. Put it face down and out of reach. The flower pauses until you\'re back.',
  lookingAway: 'Drifting? Pick the next small step and start it now.',
  sleepy: 'Your eyes are closing. A short break will help more than pushing through.',
};
const GOOD = new Set(['focused', 'off']);                       // counts as focused
const NEUTRAL = new Set(['calibrating', 'unknown', 'camBusy']);  // neither focused nor distracted

const distTotal = () => Object.values(S.dist).reduce((a, b) => a + b, 0);
const scoreNow = () => { const d = S.focused + distTotal(); return d < 1 ? 100 : Math.round((S.focused / d) * 100); };
// Shift phase timers forward (used while paused or during an eye break so they don't run down).
function freeze(ms) { S.phaseStart += ms; if (S.phaseEnd) S.phaseEnd += ms; }

// ----- notifications, tab title, favicon -----
async function askNotify() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  if (localStorage.getItem('ff.notifAsked')) return;       // ask once, never nag
  localStorage.setItem('ff.notifAsked', '1');
  try { await Notification.requestPermission(); } catch { /* old browsers */ }
}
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
const statusKey = () => (S.paused ? 'paused' : S.phase === 'break' ? 'break' : S.state);
function clockText() {
  const now = S.lastTick;
  if (S.phase === 'break' || S.phaseEnd) return fmt(Math.ceil((S.phaseEnd - now) / 1000));
  return fmt(Math.floor((now - S.phaseStart) / 1000));
}
function updateChrome() {
  const k = statusKey();
  const clock = clockText();
  document.title = S.paused ? `⏸ Paused · ${clock}`
    : S.phase === 'break' ? `Break ${clock}`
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
    type: settings.type, mode: settings.mode, cam: settings.useCam, phone: settings.usePhone,
    focusSec: settings.focusMin * 60, breakSec: settings.breakMin * 60, rounds: settings.rounds,
    round: 1, phase: 'focus', phaseStart: now, phaseEnd: null, eyeEnd: 0, lastTick: now,
    total: 0, focused: 0, unknown: 0, neutral: 0, calibT: 0, paused: false,
    dist: { away: 0, phone: 0, lookingAway: 0, sleepy: 0 }, events: [], cur: null,
    state: settings.useCam ? 'calibrating' : 'off', fatigue: 0, fatiguePeak: 0,
    sinceEye: 0, tiredT: 0, tiredOffered: false, breaks: 0, noise: false,
  });
  S.phaseEnd = S.mode === 'pomodoro' ? now + S.focusSec * 1000 : null;
  S.target = S.mode === 'pomodoro' ? S.focusSec * S.rounds : 50 * 60;
  askNotify();                                            // we're inside a click: allowed to prompt
  await bootSession(false);
}

// Shared by new + resumed sessions: builds the UI and starts the ticker / camera.
async function bootSession(resumed) {
  setAccent(S.palette);
  scene.flower = new Flower({ seed: S.seed, palette: S.palette, petals: 8, density: 0.8 });
  Object.assign(scene, { growth: resumed ? clamp(S.focused / S.target) : 0, health: 1, bloom: 0, wilt: 0, targetWilt: 0, cx: () => W / 2, baseY: () => H * 0.9, scale: 1.05, dim: 1 });
  $('#sTopic').textContent = S.topic;
  $('#sGoal').textContent = S.goal ? '🎯 ' + S.goal : '';
  $('#breakBtn').textContent = S.mode === 'pomodoro' ? 'Break now' : 'Take break';
  $('#noiseBtn').classList.remove('on'); $('#noiseBtn').textContent = '🔈 Noise';
  $('#pauseBtn').textContent = S.paused ? 'Resume' : 'Pause';
  $('#mirrorBox').classList.toggle('hidden', !S.cam);
  $('#overlay').classList.add('hidden');
  $('#camNotice').classList.add('hidden');
  hideNudge();
  initWidgetUi();
  go('session');
  if (S.phase === 'break') showBreakOverlay();
  else if (S.eyeEnd) showEyeOverlay();
  S.shownKey = null; S.noise = false;
  refresh();
  startTicker();
  persist();
  if (S.cam) await startCamera();
}

async function startCamera() {
  detector ||= new FocusDetector(video);
  detector.reset();
  detector.setProfile(S.type);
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
      S.cam = false; S.state = 'off';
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
    el.innerHTML = `<b>Resume session on ${esc(live.S.topic)}?</b>
      <span class="muted small">${mins(live.S.focused)} focused · saved ${ago < 90 ? ago + ' min' : Math.round(ago / 60) + ' h'} ago</span>
      <div class="row"><button class="primary" id="rsResume">Resume</button>
      <button class="ghost" id="rsFinish">Finish &amp; recall</button>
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
  S.phaseStart += closedFor;
  if (S.phaseEnd) S.phaseEnd += closedFor;
  if (S.eyeEnd) S.eyeEnd += closedFor;
  S.lastTick = now;
  $('#resumeCard').classList.add('hidden');
  if (finish || S.finishing) { S.finishing = false; endSession(); return; }
  await bootSession(true);
}

// ----- status / nudge / overlay helpers -----
function setStatus(state, text) {
  const el = $('#status');
  el.className = 'status ' + state;
  el.querySelector('span').textContent = text || STATUS_TEXT[state] || state;
  S.shownKey = state;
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
  if (screen !== 'session' || !S.active || e.target !== document.body) return;
  if (e.code === 'Space') { e.preventDefault(); $('#pauseBtn').click(); }
  else if (e.code === 'KeyW' && !e.ctrlKey && !e.metaKey && !e.altKey) toggleWidget();
});

function closeEvent() {
  if (S.cur) { S.events.push(S.cur); S.cur = null; }
}

// ----- breaks -----
function startBreak(at = Date.now(), auto = false) {
  if (S.phase === 'break') return;
  closeEvent();
  S.eyeEnd = 0;
  const worked = (at - S.phaseStart) / 1000;
  S.phase = 'break'; S.phaseStart = at; S.breaks++;
  S.breakLen = S.mode === 'pomodoro'
    ? (S.round % 4 === 0 ? S.breakSec * 3 : S.breakSec)
    : clamp(Math.round(worked / 5 / 60), 3, 20) * 60;
  S.phaseEnd = at + S.breakLen * 1000;
  S.tiredT = 0; S.tiredOffered = false;
  hideNudge();
  if (settings.nudgeSound) chime('soft');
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
  if (settings.nudgeSound) chime(auto ? 'done' : 'soft');
  if (auto) notify('Break over', 'Back to it. Your flower is waiting 🌱', 'phase');
  detector?.reset();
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
  if (chimeToo && settings.nudgeSound) chime('soft');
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

  // Detection can't have run during a gap: that time is 'unknown' (not focused) unless the camera is off.
  const det = !gap && S.phase === 'focus' && !S.eyeEnd ? readDetector() : null;
  const fallbackState = S.cam ? (gap ? 'unknown' : 'calibrating') : 'off';
  advance(now, () => (gap ? (S.cam ? 'unknown' : 'off') : (det ?? fallbackState)));
  if (!S.active) return;
  if (gap) S.sinceEye = 0;

  const dt = dtMs / 1000;
  if (S.phase === 'focus' && !S.eyeEnd && det) {
    // camera taken by another app: retry every 15 s
    if (det === 'camBusy') {
      if (!S.busy) { S.busy = true; S.retryAt = now; notify('Camera busy', 'Another app (meeting?) is using the camera. Focus time pauses counting.', 'cam'); }
      if (!S.retrying && now - S.retryAt > 15000) retryCamera();
    } else S.busy = false;

    // fatigue-aware break suggestion
    if (S.fatigue > 0.5) S.tiredT += dt; else S.tiredT = Math.max(0, S.tiredT - dt);
    const longFlow = S.mode === 'flowtime' && (now - S.phaseStart) > 90 * 60000;
    if (!S.tiredOffered && (S.tiredT > 20 || longFlow) && !S.cur) {
      S.tiredOffered = true;
      showNudge(`${longFlow ? 'You\'ve been going for 90 minutes.' : 'You look tired (more eye closing and yawns).'} A break now will make the next block better.<br><button class="primary" id="tiredBreak">Take a break</button>`);
      $('#tiredBreak').onclick = () => startBreak();
      notify('Time for a break?', longFlow ? '90 minutes of flow. A rest will help.' : 'Your eyes are closing more and you yawned. A short break will help.', 'tired');
    }
  }

  // 20-20-20 reminder (screen-based study types)
  if (settings.eyeBreak && S.type !== 'paper' && S.phase === 'focus' && !S.eyeEnd && S.sinceEye >= 20 * 60) startEyeBreak();

  S.lastTick = now;
  refresh();
  widget?.update();
  if (now - (S.savedAt || 0) >= 5000) persist();
}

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
  if (S.round >= S.rounds) {
    if (settings.nudgeSound) chime('done');
    notify('Session complete 🌸', 'Open Focus Flower to write down what you remember.', 'phase', true);
    endSession();
  } else startBreak(at, true);
}

// Adds `dt` seconds spent in `state` to the right bucket and tracks distraction events.
function account(dt, state) {
  if (dt <= 0) return;
  S.total += dt;
  if (S.phase !== 'focus') return;
  S.sinceEye += dt;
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
      if (settings.nudgeSound) chime(state === 'sleepy' || state === 'phone' ? 'alert' : 'soft');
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
  const p = $('#phase');
  p.textContent = brk ? 'Break' : (pomo ? 'Focus' : 'Flow');
  p.classList.toggle('break', brk);
  $('#clock').textContent = clockText();
  $('#round').textContent = pomo ? `Round ${Math.min(S.round, S.rounds)} of ${S.rounds}` : `Break suggested when you tire · ${S.breaks} breaks`;
  $('#focusedTxt').textContent = mins(S.focused);
  $('#scoreTxt').textContent = scoreNow() + '%';
  $('#growTxt').textContent = Math.round(clamp(S.focused / S.target) * 100) + '%';
  $('#breakBtn').disabled = brk;
  $('#fatigueBar').style.width = Math.round((1 - S.fatigue) * 100) + '%';
  const bc = $('#breakClock'); if (bc) bc.textContent = fmt(Math.ceil((S.phaseEnd - S.lastTick) / 1000));
  const ec = $('#eyeClock'); if (ec && S.eyeEnd) ec.textContent = Math.max(0, Math.ceil((S.eyeEnd - S.lastTick) / 1000));
  const k = statusKey();
  if (k !== S.shownKey) setStatus(k);
  $('#camNotice').classList.toggle('hidden', S.state !== 'camBusy' || S.paused);
  updateChrome();
}

// ----- pop-out widget (Document Picture-in-Picture) -----
const widgetActions = {
  togglePause,
  takeBreak: () => startBreak(),
  finish: () => {
    endSession();
    window.focus();                                          // may be ignored by the browser
    notify('Open Focus Flower to recall', 'Your session is finished. Write down what you remember.', 'finish', true);
  },
};
function widgetModel() {
  if (!S.active) return null;
  const brk = S.phase === 'break';
  const k = statusKey();
  return {
    phaseLabel: brk ? 'Break' : (S.mode === 'pomodoro' ? 'Focus' : 'Flow'), isBreak: brk,
    clock: clockText(), state: k, statusText: STATUS_TEXT[k] || k, paused: S.paused,
    score: scoreNow(), grown: Math.round(clamp(S.focused / S.target) * 100),
    seed: S.seed, palette: S.palette, growth: clamp(S.focused / S.target),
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
  $('#popBtn').textContent = '🗗 Pop-out widget';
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
  $('#popBtn').textContent = widget ? '🗗 Close widget' : '🗗 Pop-out widget';
  if (widget) $('#widgetTip').classList.add('hidden');
}
$('#popBtn').onclick = toggleWidget;
// First time the user switches away: leave a hint (opening needs a click, so we can't auto-open).
document.addEventListener('visibilitychange', () => {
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
const STATE_COL = { unknown: '#a39aa6', camBusy: '#a39aa6', break: '#a39aa6', focused: '#5fe0a0', calibrating: '#ffbe5c', lookingAway: '#ffbe5c', phone: '#ff6b6b', away: '#ff6b6b', sleepy: '#7aa8ff', paused: '#a39aa6', off: '#a39aa6' };
function drawMirror() {
  if (!S.cam || video.readyState < 2 || document.hidden || S.state === 'camBusy') return;
  sctx.save(); sctx.scale(-1, 1);
  sctx.drawImage(video, -small.width, 0, small.width, small.height);
  sctx.restore();
  const d = sctx.getImageData(0, 0, small.width, small.height).data;
  mctx.fillStyle = '#050407'; mctx.fillRect(0, 0, mirror.width, mirror.height);
  const cw = mirror.width / small.width, ch = mirror.height / small.height;
  mctx.font = `bold ${Math.round(ch * 1.05)}px ui-monospace, monospace`;
  mctx.textBaseline = 'top';
  mctx.fillStyle = STATE_COL[S.paused ? 'paused' : S.state] || '#fff';
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const span = Math.max(30, hi - lo);
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const i = (y * small.width + x) * 4;
      const v = ((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) - lo) / span;
      const c = RAMP[Math.min(RAMP.length - 1, Math.floor(v * RAMP.length))];
      if (c !== ' ') mctx.fillText(c, x * cw, y * ch);
    }
  }
}

function endSession() {
  if (!S.active) return;
  closeEvent();
  S.active = false; S.finishing = true;
  stopTicker();
  detector?.stop();
  setNoise(false);
  closeWidget();
  closeOverlay(); hideNudge();
  $('#camNotice').classList.add('hidden');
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
    id: S.id, topic: S.topic, goal: S.goal, date: Date.now(), type: S.type, mode: S.mode,
    focused: Math.round(S.focused), total: Math.round(S.total), score: S.score,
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
  if (kind === 'new') {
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
function streak(sessions) {
  const days = new Set(sessions.map((s) => new Date(s.date).toDateString()));
  let n = 0; const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
let gardenFlowers = [];
function showGarden() {
  setAccent(0);
  Object.assign(scene, { dim: 0 });
  const all = loadSessions();
  const now = Date.now();
  const total = all.reduce((a, s) => a + s.focused, 0);
  $('#gstats').innerHTML = `
    <div><b>${all.length}</b><span>flowers</span></div>
    <div><b>${mins(total)}</b><span>focused</span></div>
    <div><b>${streak(all)}🔥</b><span>day streak</span></div>`;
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
          <button class="del" title="Delete">✕</button>
        </div>
      </div></div>`;
  }).join('');
  gardenFlowers = sorted.map((s) => ({ s, f: flowerFor(s, 0.55), wilt: wiltOf(s, now), canvas: beds.querySelector(`[data-id="${s.id}"] canvas`) }));
}
$('#beds').addEventListener('click', (e) => {
  const bed = e.target.closest('.bed'); if (!bed) return;
  const s = loadSessions().find((x) => x.id === bed.dataset.id); if (!s) return;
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
  try { const n = importAll(await f.text()); toast(`Imported ${n} flowers`); showGarden(); updateDueBadge(); }
  catch (err) { toast('Import failed: ' + err.message); }
  e.target.value = '';
};

// ---------- main loop (drawing only; session logic runs in tick()) ----------
let last = performance.now();
let mirrorAt = 0, drawAt = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { last = now; return; }              // nothing to draw: save CPU/battery
  const inSession = screen === 'session' && S.active;
  if (inSession && now - drawAt < 30) return;               // ~30 fps is plenty during a session
  drawAt = now;
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (inSession) {
    if (now - mirrorAt > 125) { drawMirror(); mirrorAt = now; }   // ASCII mirror ~8 fps
    scene.growth += (clamp(S.focused / S.target) - scene.growth) * Math.min(1, dt * 2);
    const healthy = S.paused || S.phase === 'break' || GOOD.has(S.state) || NEUTRAL.has(S.state);
    scene.health += ((healthy ? 1 : 0.15) - scene.health) * Math.min(1, dt * 1.5);
  } else if (screen === 'bloom') {
    if (scene.targetGrowth != null) scene.growth += (scene.targetGrowth - scene.growth) * Math.min(1, dt * 1.2);
    if (Math.abs(scene.growth - (scene.targetGrowth ?? scene.growth)) < 0.05) scene.bloom = Math.min(1, scene.bloom + dt * 0.35);
  }
  scene.wilt += (scene.targetWilt - scene.wilt) * Math.min(1, dt * 1.2);

  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(bgCache, 0, 0, W, H);                       // cached backdrop vignette

  if (scene.dim > 0) {
    ctx.globalAlpha = scene.dim;
    scene.flower.draw(ctx, W, H, t, {
      growth: scene.growth, health: scene.health, bloomWords: scene.bloom, wilt: scene.wilt,
      scale: scene.scale, cx: scene.cx(), baseY: scene.baseY(),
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
      g.f.draw(cc, c.width, c.height, t + g.s.seed, { growth: Math.max(0.55, g.s.growth), health: 1, wilt: g.wilt, scale: 1.45, baseY: c.height * 1.02 });
    }
  }
}

// boot
window.__ff = { S, scene, tick, get detector() { return detector; }, get widget() { return widget; } };
showHome();
requestAnimationFrame(frame);
