import { showRestoreRow } from './backup.js';
// Garden screen (study flowers, due list).
import { deleteSession, dueAt, loadSessions, studySessions, wiltOf } from '../store.js';
import { streak } from '../worklog.js';
import { updateDueBadge } from './setup.js';
import { A, scene } from './state.js';
import { flowerFor, showBloom, startRevise } from './study.js';
import { $, DAY, esc, mins, setAccent } from './ui.js';
// ---------- GARDEN ----------
export function rel(ms) {
  const d = Math.round(ms / DAY);
  if (Math.abs(ms) < DAY / 2) return 'today';
  return d > 0 ? `in ${d} day${d === 1 ? '' : 's'}` : `${-d} day${d === -1 ? '' : 's'} overdue`;
}
export function showGarden() {
  setAccent(0);
  showRestoreRow();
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
    A.gardenFlowers = [];
    return;
  }
  const sorted = [...all].sort((a, b) => dueAt(a) - dueAt(b));
  beds.innerHTML = sorted.map((s) => {
    const d = dueAt(s) - now;
    return `<div class="bed" data-id="${esc(s.id)}">
      <canvas width="420" height="420"></canvas>
      <div class="info">
        <span class="t">${esc(s.topic)}</span>
        <span class="m">${new Date(s.date).toLocaleDateString()} · ${mins(s.focused)} · ${esc(s.points.length)} points · ${esc(s.score)}% focus</span>
        <span class="due ${d <= 0 ? 'over' : ''}">${d <= 0 ? '🥀 Revision ' + (rel(d) === 'today' ? 'due today' : rel(d)) : '🌸 Next revision ' + rel(d)}</span>
        <div class="acts">
          <button class="primary rev">Revise</button>
          <button class="ghost view">View</button>
          <button class="del" title="Delete" aria-label="Delete flower: ${esc(s.topic)}">✕</button>
        </div>
      </div></div>`;
  }).join('');
  A.gardenFlowers = sorted.map((s, i) => ({ s, f: flowerFor(s, 0.55), wilt: wiltOf(s, now), canvas: beds.children[i]?.querySelector('canvas') }));
}
$('#beds').addEventListener('click', (e) => {
  const bed = e.target.closest('.bed'); if (!bed) return;
  const s = studySessions().find((x) => x.id === bed.dataset.id); if (!s) return;
  if (e.target.closest('.del')) {
    if (confirm(`Delete the flower for "${s.topic}"?`)) { deleteSession(s.id); showGarden(); updateDueBadge(); }
  } else if (e.target.closest('.rev')) startRevise(s);
  else if (e.target.closest('.view')) viewFlower(s);
});

export function viewFlower(s) {
  showBloom(s, 'view');
  scene.growth = Math.max(0.55, s.growth); scene.bloom = 1;
  scene.wilt = scene.targetWilt = wiltOf(s);
  $('#bloomEyebrow').textContent = new Date(s.date).toLocaleString();
  $('#bloomTitle').textContent = s.topic;
  $('#bloomSub').innerHTML = `${mins(s.focused)} focused · ${esc(s.score)}% focus score · goal: ${esc(s.goalMet || '-')}` +
    (s.nextTime ? `<br>Next time: ${esc(s.nextTime)}` : '') +
    (s.reviews?.length ? `<br>Revised ${s.reviews.length}× · last score ${esc(s.reviews.at(-1).score)}%` : '');
}
