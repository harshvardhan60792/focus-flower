// Work mode extras: session tasks and the wrap-up screen.
import { chime } from '../audio.js';
import { BLOOM_MIN, Flower } from '../flower.js';
import { addSession, clearLive } from '../store.js';
import { coverageNote, hhmm, reconcileText } from '../worklog.js';
import { setIdleChrome } from './chrome.js';
import { go, showScreen } from './nav.js';
import { persist, refresh, trackingFields } from './session.js';
import { A, S, currentTask, growthNow, isWorkS, scene, scoreNow, view } from './state.js';
import { openEod } from './eod.js';
import { placeAside, showBloom } from './study.js';
import { $, $$, esc, linesOf, mins, setAccent, toast } from './ui.js';
export function completeTask() {
  const t = currentTask(); if (!isWorkS() || !t) return;
  t.done = true; t.doneAt = Date.now();
  if (S.sound) chime('soft');
  toast('✓ ' + t.text, 1800);
  refresh(); A.widget?.update(); persist();
}
export function addSessionTask(text) {
  text = (text || '').trim(); if (!isWorkS() || !text) return;
  S.tasks.push({ id: Date.now(), text, done: false });
  refresh(); A.widget?.update(); persist();
}
$('#taskBtn').onclick = completeTask;
$('#taskAdd').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); addSessionTask(e.target.value); e.target.value = ''; }
  e.stopPropagation();
});

// ---------- WORK: WRAP-UP ----------
let wrapDirty = false;
export function showWrapup() {
  setIdleChrome();
  document.title = 'Wrap-up · Focus Flower';
  showScreen('wrapup');
  setAccent(S.palette);
  Object.assign(scene, { flower: new Flower({ seed: S.seed, palette: S.palette, petals: 8, density: 0.8 }), growth: growthNow(), health: 1, bloom: 1, wilt: 0, targetWilt: 0, cx: () => (view.W > 860 ? view.W * 0.82 : view.W / 2), baseY: () => view.H * 1.0, scale: 0.8, dim: 0.5 });
  scene.targetGrowth = undefined;
  placeAside(0.75);
  $('#wrapTitle').textContent = S.topic;
  $('#wrapTasks').innerHTML = S.tasks.length
    ? S.tasks.map((t, i) => `<li><label><input type="checkbox" data-i="${i}" ${t.done ? 'checked' : ''}/> <span>${esc(t.text)}</span></label></li>`).join('')
    : '<li class="muted small">No tasks this session. Write what you did below.</li>';
  $('#wrapInts').innerHTML = S.interruptions.map((x) => `<li>${hhmm(x.at)} · ${esc(x.reason || 'no reason')}</li>`).join('');
  $('#wrapNext').value = '';
  wrapDirty = false;
  syncWrapDone(true);
  renderWrapSummary();
  showWrapEod();
}
export const wrapDoneTasks = () => $$('#wrapTasks input').filter((b) => b.checked).map((b) => S.tasks[+b.dataset.i].text);
export function syncWrapDone(force) {
  if (wrapDirty && !force) return;
  $('#wrapDone').value = wrapDoneTasks().join('\n');
  updateWrapCount();
}
export function wrapPoints() {
  const seen = new Set();
  return linesOf($('#wrapDone').value).filter((l) => { const k = l.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}
export function updateWrapCount() { const n = wrapPoints().length; $('#wrapCount').textContent = `${n} petal${n === 1 ? '' : 's'}`; }
export function renderWrapSummary() {
  const cov = coverageNote({ camSec: S.camSec, trackedSec: S.trackedSec }), recon = reconcileText(trackingFields().times);
  $('#wrapSummary').innerHTML = `
    <div><b>${mins(S.focused)}</b><span>focused</span></div>
    <div><b>${mins(S.meetingSec)}</b><span>in meetings</span></div>
    <div><b>${wrapDoneTasks().length}/${S.tasks.length}</b><span>tasks done</span></div>
    <div><b>${S.interruptions.length}</b><span>interruptions</span></div>
    ${cov ? `<div class="cov">📷 ${cov}</div>` : ''}
    ${recon ? `<div class="recon">⏱ ${esc(recon)}</div>` : ''}`;
}
$('#wrapTasks').addEventListener('change', () => { syncWrapDone(); renderWrapSummary(); });
$('#wrapDone').addEventListener('input', () => { wrapDirty = true; updateWrapCount(); });
// After 17:00 the wrap-up offers "Save & done for today": saves the log, then opens the end-of-day review.
export const showWrapEod = () => $('#wrapEod').classList.toggle('hidden', new Date().getHours() < 17);
$('#wrapEod').onclick = () => { $('#wrapSave').click(); go('today'); openEod(); };
$('#wrapSave').onclick = () => {
  const now = Date.now();
  const checked = new Set($$('#wrapTasks input').filter((b) => b.checked).map((b) => +b.dataset.i));
  S.tasks.forEach((t, i) => { t.done = checked.has(i); if (t.done && !t.doneAt) t.doneAt = now; if (!t.done) delete t.doneAt; });
  const points = wrapPoints();
  const session = {
    id: S.id, kind: 'work', topic: S.topic, goal: '', date: S.startedAt || now, end: Math.max(S.endedAt || now, S.startedAt || 0), type: 'work', mode: S.mode,
    focused: Math.round(S.focused), total: Math.round(S.total), meeting: Math.round(S.meetingSec), away: Math.round(S.lunchSec || 0), score: scoreNow(),
    gaps: S.gaps || [], ...trackingFields(),
    distractions: Object.fromEntries(Object.entries(S.dist).map(([k, v]) => [k, Math.round(v)])),
    events: S.events.length, fatiguePeak: +S.fatiguePeak.toFixed(2),
    tasks: S.tasks.map((t) => ({ text: t.text, done: t.done, doneAt: t.doneAt })),
    interruptions: S.interruptions.map((x) => ({ at: x.at, reason: x.reason })),
    notes: points.join('\n'), nextStep: $('#wrapNext').value.trim(),
    points, goalMet: '', nextTime: '',
    palette: S.palette, seed: S.seed, growth: Math.max(BLOOM_MIN, growthNow()), stage: 0, lastReview: null, reviews: [],
  };
  addSession(session);
  S.finishing = false; clearLive();
  showBloom(session, 'new');
};
