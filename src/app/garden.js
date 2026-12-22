import { showRestoreRow } from './backup.js';
// Garden screen (study flowers, due list).
import { deleteSession, dueAt, loadSessions, studySessions, wiltOf } from '../store.js';
import { BLOOM_MIN, Flower } from '../flower.js';
import { coverageOf, dateLabel, hhmm, streakInfo } from '../worklog.js';
import { updateDueBadge } from './setup.js';
import { A, scene } from './state.js';
import { fitBloom, flowerFor, showBloom, startRevise } from './study.js';
import { saveFlowerImage } from './share.js';
import { $, DAY, esc, mins, setAccent, streakText, streakTitle } from './ui.js';
import { ICONS } from '../icons.js';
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
  const si = streakInfo(loadSessions(), now);
  $('#gstats').innerHTML = `
    <div><b>${all.length}</b><span>flower${all.length === 1 ? '' : 's'}</span></div>
    <div><b>${mins(total)}</b><span>focused</span></div>
    <div title="${esc(streakTitle(si))}"><b>${streakText(si)}</b><span>day streak</span></div>`;
  const due = all.filter((s) => dueAt(s) <= now);
  $('#dueList').innerHTML = due.length
    ? `🥀 <b>${due.length}</b> topic${due.length > 1 ? 's' : ''} due for revision: ${due.map((s) => esc(s.topic)).join(', ')}`
    : '';
  const up = all.filter((s) => dueAt(s) > now).sort((a, b) => dueAt(a) - dueAt(b))[0];
  $('#nextRow').innerHTML = up ? `<span class="nr">🌸 Next revision</span> <b>${esc(up.topic)}</b> <span class="muted">${rel(dueAt(up) - now)}</span>` : '';
  const beds = $('#beds');
  if (!all.length) {                                           // empty state: a ghost flower and one clear next step
    beds.innerHTML = `<div class="gardenEmpty"><canvas width="360" height="300" aria-hidden="true"></canvas>
      <h3>Finish a study session to plant your first flower</h3>
      <p class="muted">Each session you finish and recall becomes a flower here. It wilts when a revision is due, and blooms again when you remember.</p>
      <button class="primary" data-go="home">Start a session</button></div>`;
    A.gardenFlowers = [{ s: { seed: 7, growth: 1 }, f: new Flower({ seed: 7, palette: 0, petals: 7, density: 0.6 }), wilt: 0, alpha: 0.32, canvas: beds.querySelector('canvas') }];
    return;
  }
  const sorted = [...all].sort((a, b) => dueAt(a) - dueAt(b));
  beds.innerHTML = sorted.map((s) => {
    const d = dueAt(s) - now;
    return `<div class="bed" data-id="${esc(s.id)}">
      <canvas width="420" height="420"></canvas>
      <div class="info">
        <span class="t">${esc(s.topic)}</span>
        <span class="m">${dateLabel(s.date)} · ${mins(s.focused)} · ${s.points.length} point${s.points.length === 1 ? '' : 's'} · ${esc(s.score)}% focus${coverageOf(s) != null && coverageOf(s) < 90 ? ` (${coverageOf(s)}% tracked)` : ''}</span>
        <span class="due ${d <= 0 ? 'over' : ''}">${d <= 0 ? '🥀 Revision ' + (rel(d) === 'today' ? 'due today' : rel(d)) : '🌸 Next revision ' + rel(d)}</span>
        <div class="acts">
          <button class="primary rev">Revise</button>
          <button class="ghost view">View</button>
          <button class="ghost icoSm img" title="Save image" aria-label="Save image: ${esc(s.topic)}">${ICONS.save}</button>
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
  else if (e.target.closest('.img')) saveFlowerImage(s);
  else if (e.target.closest('.view')) viewFlower(s);
});

export function viewFlower(s) {
  showBloom(s, 'view');
  scene.growth = Math.max(BLOOM_MIN, s.growth); scene.bloom = 1;
  scene.wilt = scene.targetWilt = wiltOf(s);
  $('#bloomEyebrow').textContent = `${dateLabel(s.date)} · ${hhmm(s.date)}`;
  $('#bloomTitle').textContent = s.topic;
  $('#bloomSub').innerHTML = `${mins(s.focused)} focused · ${esc(s.score)}% focus score ${s.goal && s.goalMet ? ` · goal reached: ${esc(s.goalMet)}` : ''}` +
    (s.nextTime ? `<br>Next time: ${esc(s.nextTime)}` : '') +
    (s.reviews?.length ? `<br>Revised ${s.reviews.length}× · last score ${esc(s.reviews.at(-1).score)}%` : '');
  fitBloom();
}
