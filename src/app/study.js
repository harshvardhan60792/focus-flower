// Study flow: recall (brain dump), reflection, bloom, revision compare.
import { BLOOM_MIN, Flower } from '../flower.js';
import { INTERVALS, addSession, clearLive, updateSession, wiltOf } from '../store.js';
import { setFavicon, setIdleChrome } from './chrome.js';
import { showScreen } from './nav.js';
import { updateDueBadge } from './setup.js';
import { A, S, legendHook, scene, scoreNow, view } from './state.js';
import { coverageNote, coverageOf, LOW_COVERAGE, POOR_COVERAGE, reconcileText } from '../worklog.js';
import { trackingFields } from './session.js';
import { maybeOfferEod } from './eod.js';
import { shareState } from './share.js';
import { $, $$, chipGroup, clamp, esc, fmt, linesOf, mins, setAccent } from './ui.js';
// Backdrop flower for the card screens (recall, reflect, wrap-up, compare): beside the card on wide screens, so it never pokes out
// from underneath it; on narrow screens it is only a faint wash behind the card.
export function placeAside(dim = 0.72) {
  const W = view.W, H = view.H;
  if (W >= 1100) {
    const zone = (W - 640) / 2, base = Math.min(W, H * 0.9) * 0.85;
    const S = Math.min(1.15 * zone, 0.8 * H);
    Object.assign(scene, { cx: () => view.W - (view.W - 640) / 4, baseY: () => view.H * 0.9, scale: S / base, dim });
  } else Object.assign(scene, { cx: () => view.W / 2, baseY: () => view.H * 0.72, scale: 0.8, dim: 0.12 });
}
// ---------- RECALL ----------
let recallTimer = null, recallCb = null;
// The recall countdown must not keep running once the user leaves the recall screen (nav.showScreen calls this).
export function stopRecallTimer() { clearInterval(recallTimer); recallTimer = null; }
export function startRecall({ eyebrow, title, sub, onDone }) {
  document.title = S.finishing ? 'Recall · Focus Flower' : 'Focus Flower'; setFavicon('idle');
  $('#recallEyebrow').textContent = eyebrow;
  $('#recallTitle').textContent = title;
  $('#recallSub').textContent = sub;
  $('#recallText').value = '';
  $('#recallCount').textContent = '0 points';
  recallCb = onDone;
  let left = 120;
  $('#recallClock').textContent = fmt(left);
  stopRecallTimer();
  recallTimer = setInterval(() => {
    left--; $('#recallClock').textContent = left > 0 ? fmt(left) : 'Time! Add anything else, then press Done';
    if (left <= 0) stopRecallTimer();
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
  stopRecallTimer();
  recallCb?.(pts);
};

// ---------- REFLECT ----------
export const goalChips = chipGroup('goalMet', 'partly');
export function showReflect() {
  setIdleChrome();
  showScreen('reflect');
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
  const tracked = trackingFields(), cov = coverageOf(tracked), poor = cov != null && cov < POOR_COVERAGE, recon = reconcileText(tracked.times);
  const covNote = poor ? '' : coverageNote(tracked);              // when poor, the tip below says it
  $('#goalField').classList.toggle('hidden', !S.goal);
  let tip = 'Strong session! Keep the same setup next time.';
  if (worst && worst[1] > 30) tip = TIP[worst[0]];
  else if (S.fatiguePeak > 0.55) tip = 'You got tired near the end. Try a shorter block or study at a fresher time of day.';
  if (!S.cam) tip = 'Camera was off, so focus was counted on trust. Turn the webcam on for real feedback.';
  if (poor) tip = `The camera could only track ${cov}% of this session, so these numbers are a rough guide, not a verdict. Check that the camera sees your face, the light is good and no other app is using it.`;
  $('#summary').innerHTML = `
    <div><b>${mins(S.focused)}</b><span>focused</span></div>
    <div><b>${score}%</b><span>focus score${cov != null && cov < LOW_COVERAGE ? ' (of tracked time)' : ''}</span></div>
    <div><b>${S.points.length}</b><span>points recalled</span></div>
    <div><b>${S.events.length}</b><span>distractions${S.events.length ? ': ' + Object.entries(counts).map(([k, v]) => `${label[k]} ×${v}`).join(', ') : ''}</span></div>
    ${covNote ? `<div class="cov">📷 ${covNote}</div>` : ''}
    ${recon ? `<div class="recon">⏱ ${esc(recon)}</div>` : ''}
    <div class="tip">💡 ${tip}</div>`;
  $('#nextTime').value = '';
  S.score = score;
}

$('#saveBtn').onclick = () => {
  const session = {
    id: S.id, topic: S.topic, goal: S.goal, date: Date.now(), start: S.startedAt, end: S.endedAt || Date.now(), type: S.type, mode: S.mode,
    focused: Math.round(S.focused), total: Math.round(S.total), away: Math.round(S.lunchSec || 0), score: S.score, gaps: S.gaps || [],
    distractions: Object.fromEntries(Object.entries(S.dist).map(([k, v]) => [k, Math.round(v)])),
    events: S.events.length, fatiguePeak: +S.fatiguePeak.toFixed(2), ...trackingFields(),
    points: S.points, goalMet: S.goal ? goalChips.get() : '', nextTime: $('#nextTime').value.trim(),
    palette: S.palette, seed: scene.flower.seed, growth: clamp(S.focused / S.target), stage: 0, lastReview: null, reviews: [],
  };
  addSession(session);
  S.finishing = false; clearLive();
  showBloom(session, 'new');
};

// ---------- BLOOM ----------
// The flower stands on top of the text block, sized to the space above it (so it never runs into the heading, on phones too).
export function fitBloom() {
  const W = view.W, H = view.H, t = $('.bloomText').getBoundingClientRect();
  const bottom = Math.max(H * 0.35, t.top - 14), avail = bottom - 72;
  const base = Math.min(W, H * 0.9) * 0.85, S = Math.min(avail / 0.95, 1.25 * W);   // a little smaller than the bare flower: the words sit around it
  scene.scale = S / base; scene.baseYv = bottom;
}
addEventListener('resize', () => { if (A.screen === 'bloom') fitBloom(); });
legendHook.fn = () => { if (A.screen === 'bloom') fitBloom(); };
export function flowerFor(s, density = 1) {
  return new Flower({ seed: s.seed, palette: s.palette, words: s.points.length ? s.points : [s.topic], petals: clamp(s.points.length, 5, 12), density });
}
export function showBloom(s, kind) {
  setIdleChrome();
  showScreen('bloom');
  setAccent(s.palette);
  const g = Math.max(BLOOM_MIN, s.growth);
  shareState.session = s;
  Object.assign(scene, { flower: flowerFor(s), growth: Math.min(scene.growth, g), targetGrowth: g, health: 1, bloom: 0, wilt: kind === 'revive' ? scene.wilt : 0, targetWilt: 0, cx: () => view.W / 2, baseY: () => scene.baseYv, scale: 0.95, dim: 1 });
  const next = INTERVALS[Math.min(s.stage, INTERVALS.length - 1)];
  const covEl = $('#bloomCov'), cn = coverageNote(s);
  covEl.textContent = cn ? `📷 ${cn}${coverageOf(s) < POOR_COVERAGE ? ': treat the focus score as a rough guide.' : '.'}` : ''; covEl.classList.toggle('hidden', !cn);
  const late = new Date().getHours() >= 17;
  $('#bloomEod').classList.toggle('hidden', !(late && kind === 'new'));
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
  fitBloom();
  if (kind === 'new') maybeOfferEod();
}

// ---------- REVISE (spaced retrieval) ----------
export function startRevise(s) {
  setAccent(s.palette);
  Object.assign(scene, { flower: flowerFor(s), growth: Math.max(BLOOM_MIN, s.growth), health: 1, bloom: 0, wilt: wiltOf(s), targetWilt: wiltOf(s), cx: () => view.W / 2, baseY: () => view.H * 1.25, scale: 0.9, dim: 0.35 });
  placeAside(0.7);
  showScreen('recall');
  startRecall({
    eyebrow: 'Revision',
    title: `Recall: ${s.topic}`,
    sub: 'Without looking at anything, write what you remember. Then you\'ll compare with what you knew last time.',
    onDone: (pts) => showCompare(s, pts),
  });
}

export const STOP = new Set('the a an and or of to in is are was were be for on with by as at from that this it its into than then also'.split(' '));
export const words = (t) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((w) => w.length > 2 && !STOP.has(w)) || []);
export function matches(point, recallWords) {
  const w = [...words(point)];
  if (!w.length) return false;
  const hit = w.filter((x) => recallWords.has(x) || [...recallWords].some((r) => r.length > 4 && (r.startsWith(x.slice(0, 5)) || x.startsWith(r.slice(0, 5))))).length;
  return hit / w.length >= 0.5;
}
export function showCompare(s, newPts) {
  placeAside(0.7);
  showScreen('compare');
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
