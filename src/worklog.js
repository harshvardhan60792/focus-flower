// Pure helpers for Work mode: daily totals, 7-day chart data, Markdown / CSV / standup text.
// No DOM here, so it is easy to test.
const DAY = 86400000;
export const dayStart = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const hhmm = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
export const dateLabel = (ts) => new Date(ts).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const isoDate = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function dur(sec) {
  sec = Math.round(sec || 0);
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

export const sessionsOn = (sessions, ts) => {
  const a = dayStart(ts);
  return sessions.filter((s) => s.date >= a && s.date < a + DAY).sort((x, y) => x.date - y.date);
};

export function totals(list) {
  const t = { sessions: list.length, focused: 0, meeting: 0, interruptions: 0, tasksDone: 0, tasksTotal: 0 };
  for (const s of list) {
    t.focused += s.focused || 0; t.meeting += s.meeting || 0;
    t.interruptions += (s.interruptions || []).length;
    t.tasksDone += (s.tasks || []).filter((x) => x.done).length;
    t.tasksTotal += (s.tasks || []).length;
  }
  return t;
}

// Last n days (oldest first): focused / meeting seconds per day.
export function lastDays(sessions, n = 7, now = Date.now()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = dayStart(now - i * DAY);
    const list = sessionsOn(sessions, day);
    const t = totals(list);
    out.push({ day, focused: t.focused, meeting: t.meeting, sessions: list.length });
  }
  return out;
}

export const endOf = (s) => s.end || s.date + (s.total || 0) * 1000;

// "Copy as Markdown" for one day.
export function dayMarkdown(sessions, ts = Date.now()) {
  const list = sessionsOn(sessions, ts);
  const t = totals(list);
  const L = [`# Work log: ${dateLabel(ts)}`, ''];
  if (!list.length) return L.concat('_No work sessions logged._').join('\n');
  L.push(`**Focused:** ${dur(t.focused)} · **Meetings:** ${dur(t.meeting)} · **Interruptions:** ${t.interruptions} · **Tasks done:** ${t.tasksDone}/${t.tasksTotal}`, '');
  for (const s of list) {
    L.push(`## ${hhmm(s.date)}-${hhmm(endOf(s))} · ${s.topic}`);
    L.push(`- Focused ${dur(s.focused)}, meetings ${dur(s.meeting)}, ${(s.interruptions || []).length} interruption${(s.interruptions || []).length === 1 ? '' : 's'}`);
    for (const k of s.tasks || []) L.push(`- [${k.done ? 'x' : ' '}] ${k.text}`);
    if (s.notes) { L.push('', 'Done:'); for (const n of s.notes.split('\n').filter(Boolean)) L.push(`- ${n.replace(/^[-*•]\s*/, '')}`); }
    if (s.nextStep) L.push('', `Next: ${s.nextStep}`);
    L.push('');
  }
  return L.join('\n').trimEnd() + '\n';
}

const csvCell = (v) => { v = String(v ?? ''); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
export function toCSV(sessions) {
  const head = ['date', 'start', 'end', 'intention', 'timer', 'focused_min', 'meeting_min', 'interruptions', 'tasks_done', 'tasks_total', 'focus_score', 'notes', 'next_step'];
  const rows = [...sessions].sort((a, b) => a.date - b.date).map((s) => [
    isoDate(s.date), hhmm(s.date), hhmm(endOf(s)), s.topic, s.mode,
    Math.round((s.focused || 0) / 60), Math.round((s.meeting || 0) / 60), (s.interruptions || []).length,
    (s.tasks || []).filter((x) => x.done).length, (s.tasks || []).length, s.score ?? '',
    (s.notes || '').replace(/\n+/g, ' / '), s.nextStep || '',
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n';
}

// Standup draft: Yesterday = what was done on the most recent earlier work day,
// Today = unfinished tasks + "next step" reminders. Blockers left for you to edit.
export function standup(sessions, now = Date.now()) {
  const today = dayStart(now);
  const earlier = sessions.filter((s) => s.date < today).sort((a, b) => b.date - a.date);
  const prevDay = earlier.length ? dayStart(earlier[0].date) : null;
  const prev = prevDay != null ? sessionsOn(sessions, prevDay) : [];
  const doneLines = [];
  for (const s of prev) {
    for (const k of s.tasks || []) if (k.done) doneLines.push(k.text);
    for (const n of (s.notes || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
      if (!doneLines.some((d) => d.toLowerCase() === n.toLowerCase())) doneLines.push(n);
    }
  }
  const todayList = sessionsOn(sessions, today);
  const plan = [];
  const add = (x) => { if (x && !plan.some((p) => p.toLowerCase() === x.toLowerCase())) plan.push(x); };
  for (const s of todayList.concat(prev)) { if (s.nextStep) add(s.nextStep); }
  for (const s of todayList.concat(prev)) for (const k of s.tasks || []) if (!k.done) add(k.text);
  const doneToday = new Set(todayList.flatMap((s) => (s.tasks || []).filter((k) => k.done).map((k) => k.text.toLowerCase())));
  const planFinal = plan.filter((p) => !doneToday.has(p.toLowerCase()));
  const yLabel = prevDay == null ? 'Yesterday' : now - prevDay < 2 * DAY ? 'Yesterday' : `Last worked (${dateLabel(prevDay)})`;
  const bullets = (a, empty) => (a.length ? a.map((x) => `- ${x}`).join('\n') : `- ${empty}`);
  return `**${yLabel}**\n${bullets(doneLines, 'Nothing logged')}\n\n**Today**\n${bullets(planFinal, 'Plan not set')}\n\n**Blockers**\n- None\n`;
}
