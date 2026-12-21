import { Flower, PALETTES } from './flower.js';
import { FocusDetector } from './detector.js';
import { setNoise, chime } from './audio.js';
import {
  loadSessions, addSession, updateSession, deleteSession, dueAt, wiltOf,
  loadSettings, saveSettings, exportAll, importAll, INTERVALS,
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
function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  bg.width = W * DPR; bg.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
}
addEventListener('resize', resize);
resize();

const settings = { type: 'screen', mode: 'pomodoro', focusMin: 25, breakMin: 5, rounds: 2, useCam: true, eyeBreak: true, nudgeSound: true, ...loadSettings() };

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
  }
  screen = name;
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
  for (const k of ['useCam', 'eyeBreak', 'nudgeSound']) $('#' + k).checked = settings[k];
  updateModeHint();
  updateDueBadge();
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
    useCam: $('#useCam').checked, eyeBreak: $('#eyeBreak').checked, nudgeSound: $('#nudgeSound').checked,
  });
  saveSettings(settings);
  startSession($('#topic').value.trim() || 'Study', $('#goal').value.trim());
});

// ---------- SESSION ----------
const S = { active: false };
const video = $('#cam');
let detector = null;

const STATUS_TEXT = {
  focused: 'Focused', away: 'Away from desk', phone: 'Phone in hand', lookingAway: 'Looking away',
  sleepy: 'Eyes closing', calibrating: 'Calibrating: look at your screen', off: 'Camera off: honour mode', paused: 'Paused',
};
const NUDGES = {
  away: 'Your flower is waiting for you 🌱',
  phone: 'Phone spotted. Put it face down and out of reach. The flower pauses until you\'re back.',
  lookingAway: 'Drifting? Pick the next small step and start it now.',
  sleepy: 'Your eyes are closing. A short break will help more than pushing through.',
};

async function startSession(topic, goal) {
  const all = loadSessions();
  const palette = all.length % PALETTES.length;
  setAccent(palette);
  Object.assign(S, {
    active: true, id: 's' + Date.now().toString(36), topic, goal, palette,
    type: settings.type, mode: settings.mode, cam: settings.useCam,
    focusSec: settings.focusMin * 60, breakSec: settings.breakMin * 60, rounds: settings.rounds,
    round: 1, phase: 'focus', phaseT: 0, total: 0, focused: 0, paused: false,
    dist: { away: 0, phone: 0, lookingAway: 0, sleepy: 0 }, events: [], cur: null,
    state: settings.useCam ? 'calibrating' : 'off', fatigue: 0, fatiguePeak: 0,
    sinceEye: 0, eyeT: 0, tiredT: 0, tiredOffered: false, breaks: 0, noise: false,
  });
  S.target = S.mode === 'pomodoro' ? S.focusSec * S.rounds : 50 * 60;
  scene.flower = new Flower({ seed: Date.now() % 100000, palette, petals: 8 });
  Object.assign(scene, { growth: 0, health: 1, bloom: 0, wilt: 0, targetWilt: 0, cx: () => W / 2, baseY: () => H * 0.9, scale: 1.05, dim: 1 });

  $('#sTopic').textContent = topic;
  $('#sGoal').textContent = goal ? '🎯 ' + goal : '';
  $('#breakBtn').textContent = S.mode === 'pomodoro' ? 'Break now' : 'Take break';
  $('#noiseBtn').classList.remove('on');
  $('#mirrorBox').classList.toggle('hidden', !S.cam);
  $('#overlay').classList.add('hidden');
  hideNudge();
  go('session');

  if (S.cam) {
    detector ||= new FocusDetector(video);
    detector.reset();
    detector.setProfile(S.type);
    try {
      setStatus('calibrating', 'Starting camera…');
      if (!detector.ready) await detector.start((msg) => msg && setStatus('calibrating', msg));
      detector.reset();
    } catch (err) {
      console.error(err);
      S.cam = false; S.state = 'off';
      $('#mirrorBox').classList.add('hidden');
      toast('Camera not available, so continuing in honour mode.', 4000);
    }
  }
  S.lastT = performance.now();
}

function stopSession() {
  S.active = false;
  detector?.stop();
  setNoise(false);
}

function setStatus(state, text) {
  const el = $('#status');
  el.className = 'status ' + state;
  el.querySelector('span').textContent = text || STATUS_TEXT[state] || state;
}
function showNudge(html) { const n = $('#nudge'); n.innerHTML = html; n.classList.remove('hidden'); }
function hideNudge() { $('#nudge').classList.add('hidden'); }

function overlay(html) { $('#overlayCard').innerHTML = html; $('#overlay').classList.remove('hidden'); }
function closeOverlay() { $('#overlay').classList.add('hidden'); }

$('#pauseBtn').onclick = () => {
  S.paused = !S.paused;
  $('#pauseBtn').textContent = S.paused ? 'Resume' : 'Pause';
  if (S.paused) setStatus('paused');
};
$('#breakBtn').onclick = () => startBreak();
$('#noiseBtn').onclick = () => {
  S.noise = !S.noise; setNoise(S.noise);
  $('#noiseBtn').classList.toggle('on', S.noise);
  $('#noiseBtn').textContent = S.noise ? '🔊 Noise' : '🔈 Noise';
};
$('#endBtn').onclick = () => endSession();
addEventListener('keydown', (e) => {
  if (screen === 'session' && e.code === 'Space' && e.target === document.body) { e.preventDefault(); $('#pauseBtn').click(); }
});

function closeEvent() {
  if (S.cur) { S.events.push(S.cur); S.cur = null; }
}

function startBreak() {
  if (S.phase === 'break') return;
  closeEvent();
  const worked = S.phaseT;
  S.phase = 'break'; S.phaseT = 0; S.breaks++;
  S.breakLen = S.mode === 'pomodoro'
    ? (S.round % 4 === 0 ? S.breakSec * 3 : S.breakSec)
    : clamp(Math.round(worked / 5 / 60), 3, 20) * 60;
  S.tiredT = 0; S.tiredOffered = false;
  hideNudge();
  if (settings.nudgeSound) chime('soft');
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
    <div class="big" id="breakClock">${fmt(S.breakLen)}</div>
    <ul>${tips.map((t) => `<li>${t}</li>`).join('')}</ul>
    <p class="small">Quick self-test while you rest: what's one thing you just learned? Say it out loud.</p>
    <button class="ghost" id="skipBreak">Back to focus</button>`);
  $('#skipBreak').onclick = endBreak;
}

function endBreak() {
  if (S.phase !== 'break') return;
  closeOverlay();
  S.phase = 'focus'; S.phaseT = 0;
  if (S.mode === 'pomodoro') S.round++;
  if (S.mode === 'pomodoro' && S.round > S.rounds) { endSession(); return; }
  if (settings.nudgeSound) chime('soft');
  detector?.reset();
}

function eyeBreak() {
  S.eyeT = 20;
  overlay(`
    <p class="eyebrow" style="color:var(--sleep)">20-20-20</p>
    <h3>Look 20 feet away</h3>
    <div class="big" id="eyeClock">20</div>
    <p>Look at something far away for 20 seconds and blink slowly. Your eyes have been working hard.</p>
    <button class="ghost" id="skipEye">Skip</button>`);
  $('#skipEye').onclick = () => { S.eyeT = 0; closeOverlay(); };
}

function tick(dt) {
  if (!S.active || S.paused) return;
  S.total += dt;

  if (S.phase === 'break') {
    S.phaseT += dt;
    const c = $('#breakClock'); if (c) c.textContent = fmt(S.breakLen - S.phaseT);
    if (S.phaseT >= S.breakLen) {
      if (settings.nudgeSound) chime('done');
      endBreak();
    }
    return;
  }

  if (S.eyeT > 0) {
    S.eyeT -= dt;
    const c = $('#eyeClock'); if (c) c.textContent = Math.ceil(S.eyeT);
    if (S.eyeT <= 0) { closeOverlay(); if (settings.nudgeSound) chime('soft'); }
    return; // eye break: no detection, no penalty
  }

  S.phaseT += dt;

  // detection
  let state = 'off';
  if (S.cam && detector?.ready) {
    const r = detector.update();
    state = r.state; S.fatigue = r.fatigue;
    S.fatiguePeak = Math.max(S.fatiguePeak, r.fatigue);
  }
  if (S.cam && !detector?.ready) state = 'calibrating';

  const counting = state === 'focused' || state === 'off' || state === 'calibrating';
  if (counting) S.focused += dt;
  else S.dist[state] += dt;

  // distraction events (for reflection + nudges)
  if (!counting) {
    if (!S.cur || S.cur.type !== state) {
      closeEvent();
      S.cur = { type: state, at: S.total, dur: 0 };
      showNudge(NUDGES[state]);
      if (settings.nudgeSound) chime(state === 'sleepy' || state === 'phone' ? 'alert' : 'soft');
    }
    S.cur.dur += dt;
  } else if (S.cur) {
    closeEvent(); hideNudge();
  }
  if (state !== S.state) { S.state = state; setStatus(state); }

  // fatigue-aware break suggestion
  if (S.fatigue > 0.5) S.tiredT += dt; else S.tiredT = Math.max(0, S.tiredT - dt);
  const longFlow = S.mode === 'flowtime' && S.phaseT > 90 * 60;
  if (!S.tiredOffered && (S.tiredT > 20 || longFlow) && !S.cur) {
    S.tiredOffered = true;
    showNudge(`${longFlow ? 'You\'ve been going for 90 minutes.' : 'You look tired (more eye closing and yawns).'} A break now will make the next block better.<br><button class="primary" id="tiredBreak">Take a break</button>`);
    $('#tiredBreak').onclick = () => startBreak();
  }

  // 20-20-20 reminder (screen-based study types)
  if (settings.eyeBreak && S.type !== 'paper') {
    S.sinceEye += dt;
    if (S.sinceEye >= 20 * 60) { S.sinceEye = 0; eyeBreak(); }
  }

  // pomodoro phase end
  if (S.mode === 'pomodoro' && S.phaseT >= S.focusSec) {
    if (S.round >= S.rounds) { if (settings.nudgeSound) chime('done'); endSession(); }
    else startBreak();
  }
}

function updateHud() {
  if (!S.active) return;
  const pomo = S.mode === 'pomodoro';
  const p = $('#phase');
  p.textContent = S.phase === 'break' ? 'Break' : (pomo ? 'Focus' : 'Flow');
  p.classList.toggle('break', S.phase === 'break');
  $('#clock').textContent = S.phase === 'break' ? fmt(S.breakLen - S.phaseT) : pomo ? fmt(S.focusSec - S.phaseT) : fmt(S.phaseT);
  $('#round').textContent = pomo ? `Round ${Math.min(S.round, S.rounds)} of ${S.rounds}` : `Break suggested when you tire · ${S.breaks} breaks`;
  $('#focusedTxt').textContent = mins(S.focused);
  const distr = Object.values(S.dist).reduce((a, b) => a + b, 0);
  $('#scoreTxt').textContent = Math.round((S.focused / Math.max(1, S.focused + distr)) * 100) + '%';
  $('#growTxt').textContent = Math.round(clamp(S.focused / S.target) * 100) + '%';
  $('#breakBtn').disabled = S.phase === 'break';
  const energy = 1 - S.fatigue;
  $('#fatigueBar').style.width = Math.round(energy * 100) + '%';
}

// ASCII mirror: you, drawn in characters, coloured by focus state
const mirror = $('#mirror');
const mctx = mirror.getContext('2d');
const small = document.createElement('canvas');
small.width = 48; small.height = 30;
const sctx = small.getContext('2d', { willReadFrequently: true });
const RAMP = ' .:-=+*#%@';
const STATE_COL = { focused: '#5fe0a0', calibrating: '#ffbe5c', lookingAway: '#ffbe5c', phone: '#ff6b6b', away: '#ff6b6b', sleepy: '#7aa8ff', paused: '#a39aa6', off: '#a39aa6' };
function drawMirror() {
  if (!S.cam || video.readyState < 2) return;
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
  S.active = false;
  detector?.stop();
  setNoise(false);
  closeOverlay(); hideNudge();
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
  screen = 'reflect';
  $$('.screen').forEach((el) => el.classList.toggle('hidden', el.id !== 'reflect'));
  const distr = Object.values(S.dist).reduce((a, b) => a + b, 0);
  const score = Math.round((S.focused / Math.max(1, S.focused + distr)) * 100);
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
  showBloom(session, 'new');
};

// ---------- BLOOM ----------
function flowerFor(s, density = 1) {
  return new Flower({ seed: s.seed, palette: s.palette, words: s.points.length ? s.points : [s.topic], petals: clamp(s.points.length, 5, 12), density });
}
function showBloom(s, kind) {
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

// ---------- main loop ----------
let last = performance.now();
let mirrorAt = 0;
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (screen === 'session' && S.active) {
    tick(dt);
    updateHud();
    if (now - mirrorAt > 66) { drawMirror(); mirrorAt = now; }
    scene.growth += (clamp(S.focused / S.target) - scene.growth) * Math.min(1, dt * 2);
    const healthy = S.paused || S.phase === 'break' || ['focused', 'off', 'calibrating'].includes(S.state);
    scene.health += ((healthy ? 1 : 0.15) - scene.health) * Math.min(1, dt * 1.5);
  } else if (screen === 'bloom') {
    if (scene.targetGrowth != null) scene.growth += (scene.targetGrowth - scene.growth) * Math.min(1, dt * 1.2);
    if (Math.abs(scene.growth - (scene.targetGrowth ?? scene.growth)) < 0.05) scene.bloom = Math.min(1, scene.bloom + dt * 0.35);
  }
  scene.wilt += (scene.targetWilt - scene.wilt) * Math.min(1, dt * 1.2);

  ctx.clearRect(0, 0, W, H);
  // backdrop: soft vignette
  const grd = ctx.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, Math.max(W, H) * 0.75);
  grd.addColorStop(0, '#120e18'); grd.addColorStop(1, '#050408');
  ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);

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
  requestAnimationFrame(frame);
}

// boot
showHome();
requestAnimationFrame(frame);

