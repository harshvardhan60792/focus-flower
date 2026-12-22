import { Q } from './quality.js';
import { showBackupReminder } from './backup.js';
// Home screen: Study / Work setup forms.
import { Flower } from '../flower.js';
import { ackNextStep, dueAt, pendingNextStep, saveSettings, studySessions, workSessions, workSuggestions } from '../store.js';
import { setIdleChrome } from './chrome.js';
import { showResumeCard, startSession, startWorkSession } from './session.js';
import { HOME_WORDS, scene, settings, view } from './state.js';
import { $, $$, DAY, chipGroup, esc, isMobile, setAccent } from './ui.js';
// Camera choice (Study + Work): "Focus check (camera)" or "Timer only", remembered per mode.
const CAM_HINT = { cam: 'Notices when you leave or pick up your phone. Processed on this device only.', timer: 'No camera. Focus time is counted on trust.' };
function camSync() {
  const sc = camChips.get(), wc = wCamChips.get();
  $('#camHint').textContent = CAM_HINT[sc]; $('#wcamHint').textContent = CAM_HINT[wc];
  $('#startStudy').textContent = sc === 'cam' ? 'Start focusing' : 'Start timer';
  $('#startWork').textContent = wc === 'cam' ? 'Start work session' : 'Start timer';
}
const camChanged = () => { camSync(); readStudy(); readWork(); saveSettings(settings); updateSummaries(); };
export const camChips = chipGroup('cam', settings.useCam === false ? 'timer' : 'cam', camChanged);
export const wCamChips = chipGroup('wcam', settings.work.useCam === false ? 'timer' : 'cam', camChanged);
camSync();
// ---------- HOME ----------
export const typeChips = chipGroup('type', settings.type);
export const modeChips = chipGroup('mode', settings.mode, updateModeHint);
export function updateModeHint(v = modeChips.get()) {
  $('#pomoOpts').classList.toggle('hidden', v !== 'pomodoro');
  $('#modeHint').textContent = v === 'pomodoro'
    ? 'Fixed blocks with short breaks. Good for revision and when it\'s hard to start.'
    : 'Study until your focus or energy drops, then rest for about a fifth of that time. Good for coding and deep work. The webcam tells you when you look tired.';
}
export function showHome() {
  setAccent(0);
  applyAppMode();
  Object.assign(scene, {
    flower: scene.homeFlower || (scene.homeFlower = new Flower({ seed: 7, palette: 0, words: HOME_WORDS.study, petals: 7, density: 0.7 })),
    growth: 1, health: 1, bloom: 1, wilt: 0, targetWilt: 0, cx: () => (view.W > 860 ? view.W * 0.3 : view.W / 2), baseY: () => view.H * 1.02, scale: isMobile() ? 0.6 : 0.78, dim: isMobile() ? 0.4 : 0.75,
  });
  const topics = [...new Set(studySessions().map((s) => s.topic))];
  $('#topics').innerHTML = topics.map((t) => `<option value="${esc(t)}">`).join('');
  for (const k of ['focusMin', 'breakMin', 'rounds']) $('#' + k).value = settings[k];
  camChips.set(settings.useCam ? 'cam' : 'timer'); camSync();
  for (const k of ['usePhone', 'eyeBreak', 'nudgeSound', 'showMirror']) $('#' + k).checked = settings[k];
  syncShared();
  if (!$('#topic').value) $('#topic').value = settings.lastTopic || '';
  if (!$('#goal').value) $('#goal').value = settings.lastGoal || '';
  const q = $('#quickStudy');
  q.classList.toggle('hidden', !settings.lastTopic);
  q.textContent = `↻ Start again: ${settings.lastTopic}`;
  q.setAttribute('aria-label', `Start again: ${settings.lastTopic}`);
  updateModeHint();
  updateSummaries();
  updateDueBadge();
  showResumeCard();
  showBackupReminder();
  setIdleChrome();
}
export function updateDueBadge() {
  const n = studySessions().filter((s) => dueAt(s) <= Date.now()).length;
  const b = $('#dueBadge');
  b.textContent = n; b.classList.toggle('hidden', !n);
}

// Read the study form into settings (does not save). Used on submit and whenever an option changes, so everything is remembered.
function readStudy() {
  Object.assign(settings, {
    type: typeChips.get(), mode: modeChips.get(),
    focusMin: +$('#focusMin').value || 25, breakMin: +$('#breakMin').value || 5, rounds: +$('#rounds').value || 1,
    useCam: camChips.get() === 'cam', usePhone: $('#usePhone').checked, eyeBreak: $('#eyeBreak').checked, nudgeSound: $('#nudgeSound').checked,
    showMirror: $('#showMirror').checked,
  });
  settings.evening = { on: $('#evRem').checked, time: $('#evTime').value || '20:00' };
}
$('#setup').addEventListener('submit', (e) => {
  e.preventDefault();
  const topic = $('#topic').value.trim() || 'Study', goal = $('#goal').value.trim();
  readStudy();
  Object.assign(settings, { lastTopic: topic, lastGoal: goal });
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
export const isWork = () => settings.appMode === 'work';
$('#modeSwitch').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  settings.appMode = b.dataset.v; saveSettings(settings); applyAppMode();
});
// Roving tabindex: Tab reaches the selected tab only; arrow keys (and Home / End) move between Study and Work.
$('#modeSwitch').addEventListener('keydown', (e) => {
  const to = { ArrowLeft: 'study', ArrowUp: 'study', Home: 'study', ArrowRight: 'work', ArrowDown: 'work', End: 'work' }[e.key];
  if (!to || e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  settings.appMode = to; saveSettings(settings); applyAppMode();
  $(to === 'work' ? '#tabWork' : '#tabStudy').focus();
});
export const wModeChips = chipGroup('wmode', settings.work.timer, () => updateWorkModeHint());
export function updateWorkModeHint(v = wModeChips.get()) {
  $('#wPomoOpts').classList.toggle('hidden', v !== 'pomodoro');
  $('#wModeHint').textContent = {
    open: 'Counts up. No breaks forced; you get a gentle suggestion after about an hour, then less often, or when you look tired.',
    flowtime: 'Work as long as it flows; a break is suggested when you tire or after about an hour.',
    pomodoro: 'Fixed blocks with breaks. Good for admin and tasks you keep putting off.',
  }[v];
}
// Performance: applies at once (it only changes how much is drawn / checked, never what is recorded)
export function syncPerf() {
  const note = settings.perf === 'auto' ? `Auto is using: ${Q.name}` : `Using: ${Q.name}`;
  for (const id of ['perf', 'wPerf']) {
    $('#' + id).value = settings.perf;
    $('#' + id + 'Hint').textContent = note + (Q.p.phone ? '' : '. Phone detection is off at this level.');
  }
}
for (const id of ['perf', 'wPerf']) $('#' + id).addEventListener('change', (e) => {
  settings.perf = e.target.value; saveSettings(settings); Q.setMode(settings.perf); syncPerf();
});
Q.onChange(syncPerf);
// Settings shared by both forms (reminder, performance, mirror)
function syncShared() {
  $('#evRem').checked = $('#wEvRem').checked = settings.evening.on;
  $('#evTime').value = $('#wEvTime').value = settings.evening.time;
  syncPerf();
  $('#showMirror').checked = $('#wShowMirror').checked = settings.showMirror;
}

// "Options" shows a one-line summary of what is currently chosen, so the form stays short.
const TYPE_LABEL = { screen: 'screen', paper: 'paper', lecture: 'lecture', coding: 'coding' };
export function updateSummaries() {
  const n = (id, d) => +$(id).value || d;
  const pomo = (f, b, r) => `Pomodoro ${n(f, 25)}/${n(b, 5)} ×${n(r, 2)}`;
  const study = [modeChips.get() === 'pomodoro' ? pomo('#focusMin', '#breakMin', '#rounds') : 'Flowtime', TYPE_LABEL[typeChips.get()], camChips.get() === 'cam' ? 'webcam on' : 'webcam off'];
  $('#optSumStudy').textContent = study.join(' · ');
  const wm = wModeChips.get();
  const work = [wm === 'pomodoro' ? pomo('#wFocusMin', '#wBreakMin', '#wRounds') : wm === 'open' ? 'Open timer' : 'Flowtime', wCamChips.get() === 'cam' ? 'webcam on' : 'webcam off'];
  if ($('#wSingle').checked) work.push('single screen');
  $('#optSumWork').textContent = work.join(' · ');
}
for (const [form, read] of [['#setup', () => readStudy()], ['#setupWork', () => readWork()]]) {
  const f = $(form);
  f.addEventListener('input', updateSummaries);
  f.addEventListener('click', () => setTimeout(updateSummaries, 0));
  f.addEventListener('change', () => { read(); syncShared(); saveSettings(settings); updateSummaries(); });
}
// remember whether Options is open
for (const id of ['#optStudy', '#optWork']) {
  const d = $(id);
  d.open = localStorage.getItem('ff.optOpen') === '1';
  d.addEventListener('toggle', () => { localStorage.setItem('ff.optOpen', d.open ? '1' : '0'); $$('details.opts').forEach((o) => { o.open = d.open; }); });
}

// Key N: jump to a new session with your last intent prefilled and ready to edit
export function focusMain() {
  const work = isWork();
  const el = $(work ? '#wIntent' : '#topic');
  el.value = (work ? settings.work.lastIntent : settings.lastTopic) || el.value;
  el.focus(); el.select();
}

export function applyAppMode() {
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
  if (work) showWorkSetup(); else syncShared();
}

let wTasks = [];                                     // task texts for the session being set up
export function renderWTasks() {
  $('#wTaskList').innerHTML = wTasks.map((t, i) =>
    `<li><span>${esc(t)}</span><button type="button" data-a="up" data-i="${i}" title="Move up" aria-label="Move task up">↑</button>` +
    `<button type="button" data-a="down" data-i="${i}" title="Move down" aria-label="Move task down">↓</button>` +
    `<button type="button" data-a="del" data-i="${i}" title="Remove" aria-label="Remove task">✕</button></li>`).join('');
  const sug = workSuggestions().filter((t) => !wTasks.some((x) => x.toLowerCase() === t.toLowerCase()));
  $('#wSuggest').innerHTML = sug.map((t) => `<button type="button" data-t="${esc(t)}" title="Unfinished from an earlier session">${esc(t)}</button>`).join('');
}
export function addWTask(text) {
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

export function showWorkSetup() {
  const w = settings.work;
  wModeChips.set(w.timer); updateWorkModeHint(w.timer);
  $('#wFocusMin').value = w.focusMin; $('#wBreakMin').value = w.breakMin; $('#wRounds').value = w.rounds;
  wCamChips.set(w.useCam ? 'cam' : 'timer'); camSync(); $('#wUsePhone').checked = w.usePhone; $('#wSingle').checked = w.single;
  $('#wEye').checked = w.eyeBreak; $('#wSound').checked = w.nudgeSound; $('#wAway').value = w.awaySec; $('#wShowMirror').checked = settings.showMirror;
  syncShared();
  if (!$('#wIntent').value) $('#wIntent').value = w.lastIntent || '';
  const qw = $('#quickWork');
  qw.classList.toggle('hidden', !w.lastIntent);
  qw.textContent = `↻ Start again: ${w.lastIntent}`;
  qw.setAttribute('aria-label', `Start again: ${w.lastIntent}`);
  $('#wIntents').innerHTML = [...new Set(workSessions().map((s) => s.topic))].map((t) => `<option value="${esc(t)}">`).join('');
  if (w.tomorrow?.text) { addWTask(w.tomorrow.text); delete w.tomorrow; saveSettings(settings); }   // "Tomorrow's first task" from the end-of-day review
  renderWTasks();
  updateSummaries();
  const ns = pendingNextStep(), card = $('#nextStepCard');
  if (ns) {
    const ago = Math.max(0, Math.round((Date.now() - ns.date) / DAY));
    card.innerHTML = `<span><b>Where you left off</b> · ${esc(ns.topic)} · ${ago ? ago + ' day' + (ago === 1 ? '' : 's') + ' ago' : 'earlier today'}</span>
      <span>➜ ${esc(ns.nextStep)}</span>
      <div class="row"><button type="button" class="ghost" id="nsAdd">Add as task</button><button type="button" class="ghost" id="nsOk">Got it</button></div>`;
    card.classList.remove('hidden');
    $('#nsAdd').onclick = () => { addWTask(ns.nextStep); ackNextStep(ns.id); card.classList.add('hidden'); };
    $('#nsOk').onclick = () => { ackNextStep(ns.id); card.classList.add('hidden'); };
  } else card.classList.add('hidden');
}

function readWork() {
  Object.assign(settings.work, {
    timer: wModeChips.get(), focusMin: +$('#wFocusMin').value || 50, breakMin: +$('#wBreakMin').value || 10, rounds: +$('#wRounds').value || 4,
    useCam: wCamChips.get() === 'cam', usePhone: $('#wUsePhone').checked, single: $('#wSingle').checked,
    eyeBreak: $('#wEye').checked, nudgeSound: $('#wSound').checked, awaySec: +$('#wAway').value || 30,
  });
  settings.showMirror = $('#wShowMirror').checked;
  settings.evening = { on: $('#wEvRem').checked, time: $('#wEvTime').value || '20:00' };
}
$('#setupWork').addEventListener('submit', (e) => {
  e.preventDefault();
  addWTask($('#wTaskIn').value); $('#wTaskIn').value = '';
  readWork();
  const intent = $('#wIntent').value.trim() || 'Work';
  settings.work.lastIntent = intent;
  saveSettings(settings);
  startWorkSession(intent, wTasks.splice(0));
});
$('#quickWork').onclick = () => {
  const w = settings.work; if (!w.lastIntent) return;
  $('#wIntent').value = w.lastIntent;
  $('#setupWork').requestSubmit();
};

