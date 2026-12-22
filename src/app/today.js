// Today screen (work log, goals, 7-day chart, copy / export) and today-focus numbers.
import { loadReviews, loadSessions, saveSettings, studySessions, workSessions } from '../store.js';
import { coverageNote, dateLabel, dayMarkdown, dayStart, discardedGaps, dur, hhmm, hoursLabel, isoDate, lastDays, reconcileOf, sessionsOn, standup, spanLabel, streakInfo, toCSV, totals, weekdayShort, weeklyReport } from '../worklog.js';
import { S, scene, settings } from './state.js';
import { openEod, reviewFor } from './eod.js';
import { $, DAY, clamp, esc, setAccent, streakText, streakTitle, toast } from './ui.js';
// Today's focused seconds of this kind (finished sessions + the live one), for the goal ring / A.widget
export const goalKind = () => (S.active && S.kind === 'study' ? 'study' : 'work');
export const goalSec = () => (settings.goals[goalKind()] || 1) * 3600;
let goalBase = { kind: '', at: 0, sec: 0 };
export function finishedToday(kind) {
  const all = loadSessions().filter((s) => (s.kind || 'study') === kind);
  if (kind === 'work') return totals(sessionsOn(all, Date.now())).focused;
  const a = dayStart(Date.now());
  return all.filter((s) => s.date >= a && s.date < a + DAY).reduce((x, s) => x + (s.focused || 0), 0);
}
export function todayFocused() {
  const kind = goalKind();
  if (goalBase.kind !== kind || Date.now() - goalBase.at > 30000) goalBase = { kind, at: Date.now(), sec: finishedToday(kind) };
  return goalBase.sec + (S.active ? S.focused : 0);
}

// ---------- WORK: TODAY ----------
export const fmtGoalH = (h) => `${+h.toFixed(2)}h`;
export function showToday() {
  setAccent(0);
  scene.dim = 0;                                           // Today is a data screen: no big flower behind it
  const all = workSessions();
  const everything = loadSessions();
  const now = Date.now();
  const list = sessionsOn(all, now);
  const t = totals(list);
  const si = streakInfo(everything, now);
  $('#todayDate').textContent = dateLabel(now);
  $('#todayStats').innerHTML = `
    <div><b>${dur(t.focused)}</b><span>work focused</span></div>
    <div><b>${dur(t.meeting)}</b><span>meetings</span></div>
    <div><b>${t.tasksDone}</b><span>tasks done</span></div>
    <div><b>${t.interruptions}</b><span>interruptions</span></div>
    <div title="${esc(streakTitle(si))}"><b>${streakText(si)}</b><span>day streak</span></div>`;
  $('#eodBtn').textContent = reviewFor(now) ? '🌙 Review saved · edit' : '🌙 Done for today';
  $('#timeline').innerHTML = list.length ? list.map((s) => `
    <div class="tl">
      <span class="when">${spanLabel(s, ' – ')}${s.clipped ? ' <span class="muted">(crosses midnight)</span>' : ''}</span>
      <span class="what">${esc(s.topic)}</span>
      <span class="meta">focused ${dur(s.focused)} · meetings ${dur(s.meeting)}${s.away ? ` · away ${dur(s.away)}` : ''} · ⚡ ${(s.interruptions || []).length} · ✓ ${(s.tasks || []).filter((k) => k.done).length}/${(s.tasks || []).length}</span>
      ${(s.tasks || []).length ? `<span class="tasks">${s.tasks.map((k) => `<span class="${k.done ? 'done' : ''}">${k.done ? '✓' : '○'} ${esc(k.text)}</span>`).join('<br>')}</span>` : ''}
      ${s.nextStep ? `<span class="meta">➜ next: ${esc(s.nextStep)}</span>` : ''}
      ${coverageNote(s) ? `<span class="cov">📷 ${esc(coverageNote(s))}</span>` : ''}
      ${reconcileOf(s) ? `<span class="recon">⏱ ${esc(reconcileOf(s))}</span>` : ''}
    </div>${discardedGaps(s, now).map((g) => `<div class="tl gapRow" title="Sleep / idle time you chose to discard"><span class="when">${hhmm(g.from)}–${hhmm(g.to)}</span><span class="what">Away (not counted) ${dur(g.ms / 1000)}</span></div>`).join('')}`).join('') : '<p class="muted">No work sessions yet today. Start one from Home → Work.</p>';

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
  const peak = Math.max(wGoal * 1.15, ...days.map((d) => d.focused + d.meeting));
  const maxS = Math.min(24, 2 * Math.ceil(peak / 7200)) * 3600;            // even whole hours, so the axis reads 6h / 3h / 0h
  $('#weekAxis').innerHTML = [maxS, maxS / 2, 0].map((v) => `<span>${hoursLabel(v)}</span>`).join('');
  const goalPct = clamp(wGoal / maxS) * 100;
  $('#weekChart').innerHTML = `<i class="goalLine" style="bottom:${goalPct}%" title="Daily goal ${fmtGoalH(settings.goals.work)}"><em>goal ${hoursLabel(wGoal)}</em></i>` + days.map((d, i) => {
    const fh = clamp(d.focused / maxS) * 100, mh = Math.min(100 - fh, clamp(d.meeting / maxS) * 100);
    const label = weekdayShort(d.day);
    return `<div class="bar ${i === 6 ? 'today' : ''}" title="${dateLabel(d.day)}: ${dur(d.focused)} focused, ${dur(d.meeting)} meetings">
      <div class="stack">${d.focused ? `<b style="bottom:calc(${fh + mh}% + 3px)">${hoursLabel(d.focused)}</b>` : ''}<i class="f" style="height:${fh}%;min-height:${d.focused > 0 ? 2 : 0}px"></i><i class="m" style="height:${mh}%;min-height:${d.meeting > 0 ? 2 : 0}px"></i></div><span>${label}</span></div>`;
  }).join('');
  $('#weekChart').setAttribute('aria-label', 'Focused hours, last 7 days: ' + days.map((d) => `${weekdayShort(d.day)} ${dur(d.focused)}`).join(', '));
  $('#standupText').value = standup(all, now);
}
for (const [id, key] of [['#goalWorkIn', 'work'], ['#goalStudyIn', 'study']]) {
  $(id).addEventListener('change', (e) => {
    const v = clamp(+e.target.value || 0, 0.5, 16);
    settings.goals[key] = v; saveSettings(settings); goalBase.at = 0; showToday();
  });
}
export async function copyText(text) {
  if (window.__ff) window.__ff.lastCopied = text;
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove(); return ok;
  }
}
$('#copyMd').onclick = async () => toast((await copyText(dayMarkdown(workSessions()))) ? 'Copied today as Markdown' : 'Could not copy');
$('#standupCopy').onclick = async () => toast((await copyText($('#standupText').value)) ? 'Standup copied' : 'Could not copy');
$('#copyWeek').onclick = async () => toast((await copyText(weeklyReport(workSessions(), studySessions(), Date.now(), settings.goals.work * 3600, loadReviews()))) ? 'Weekly report copied' : 'Could not copy');
$('#standupRegen').onclick = () => { $('#standupText').value = standup(workSessions()); };
$('#exportCsv').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + toCSV(workSessions())], { type: 'text/csv;charset=utf-8' })); // BOM so Excel reads UTF-8
  a.download = `focus-flower-work-${isoDate(Date.now())}.csv`;
  a.click();
};
$('#eodBtn').onclick = () => openEod();
