// Pure helpers for Work mode: daily totals, 7-day chart data, Markdown / CSV / standup text.
// No DOM here, so it is easy to test.
const DAY = 86400000;
export const dayStart = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const hhmm = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
// One date format everywhere, in the reader's own locale: "Mon, 21 Dec" (en-GB) / "Mon, Dec 21" (en-US); the year only when it is not the current one.
export const dateLabel = (ts, now = Date.now()) => new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', ...(new Date(ts).getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
export const weekdayShort = (ts) => new Date(ts).toLocaleDateString(undefined, { weekday: 'short' });
export const isoDate = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function dur(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  if (sec < 60) return `${sec}s`;                           // under a minute: show seconds, never a misleading "0m"
  const m = Math.round(sec / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h >= 24) return `${Math.floor(h / 24)}d ${String(h % 24).padStart(2, '0')}h`;   // very long values: days + hours
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}
// Compact label for chart bars / axes: 45s, 25m, 1.5h, 12h, 24h+ (never absurdly wide). Zero stays "0h".
export function hoursLabel(sec) {
  sec = Math.max(0, sec || 0);
  const h = sec / 3600;
  if (sec > 0 && sec < 60) return `${Math.round(sec)}s`;
  if (sec > 0 && h < 1) return `${Math.max(1, Math.round(sec / 60))}m`;
  if (h >= 24) return '24h+';
  return (h >= 10 ? Math.round(h) : Math.round(h * 10) / 10) + 'h';
}

// A session's real wall-clock span. Work sessions store `end`; older ones fall back to date + total.
export const spanOf = (s) => {
  if (!s.start && (s.kind || 'study') === 'study') return [s.date, s.date];   // study: `date` is when it was planted, no real span known
  const st = s.start || s.date;
  const en = s.end && s.end >= st ? s.end : st + (s.total || 0) * 1000;
  return [st, Math.max(st, en)];
};
const SCALED = ['focused', 'meeting', 'total', 'away'];
// Sessions that overlap the day containing `ts`. A session crossing midnight is clipped:
// its times are scaled by the share of its wall-clock span that falls inside this day.
// Tasks / notes / next step belong to the day the session ended; interruptions to the day they happened.
export const sessionsOn = (sessions, ts) => {
  const a = dayStart(ts), b = a + DAY;
  const out = [];
  for (const s of sessions) {
    const [st, en] = spanOf(s);
    if (en <= st) { if (st >= a && st < b) out.push(s); continue; }
    const ov = Math.min(en, b) - Math.max(st, a);
    if (ov <= 0) continue;
    if (st >= a && en <= b) { out.push(s); continue; }
    const f = ov / (en - st);
    const c = { ...s, clipped: true, date: Math.max(st, a), end: Math.min(en, b) };
    for (const k of SCALED) if (s[k]) c[k] = Math.round(s[k] * f);
    c.interruptions = (s.interruptions || []).filter((x) => x.at >= a && x.at < b);
    if (!(en > a && en <= b)) { c.tasks = []; c.notes = ''; c.nextStep = ''; c.points = []; }
    out.push(c);
  }
  return out.sort((x, y) => x.date - y.date);
};

// A day only counts towards the streak with at least this much focused time (study + work together).
export const STREAK_MIN_SEC = 5 * 60;
// Focused seconds per day (key = start-of-day timestamp). A session that spans several days is split by wall-clock overlap.
export function focusByDay(sessions) {
  const by = new Map();
  const add = (day, sec) => by.set(day, (by.get(day) || 0) + sec);
  for (const s of sessions) {
    const f = s.focused || 0;
    if (f <= 0) continue;
    const [st, en] = spanOf(s);
    const d0 = dayStart(st), d1 = dayStart(en);
    if (d0 === d1 || en <= st || (d1 - d0) / DAY > 400) { add(d1 === d0 || en <= st ? d0 : dayStart(en), f); continue; }
    for (let d = d0; d <= d1; d += DAY) {
      const ov = Math.min(en, d + DAY) - Math.max(st, d);
      if (ov > 0) add(d, f * (ov / (en - st)));
    }
  }
  return by;
}
// Consecutive days (ending today, or yesterday if nothing yet today) with at least 5 focused minutes.
export function streak(sessions, now = Date.now()) {
  const by = focusByDay(sessions);
  const ok = (d) => (by.get(d) || 0) >= STREAK_MIN_SEC;
  let n = 0, d = dayStart(now);
  if (!ok(d)) d = dayStart(d - 1);
  while (ok(d)) { n++; d = dayStart(d - 1); }
  return n;
}

// What the end-of-day review shows for the day containing `now`: totals plus every completed task / written point.
// `work` = work sessions, `study` = study sessions (dated by when they were planted).
export function dayReview(work, study, now = Date.now()) {
  const a = dayStart(now), b = a + DAY;
  const wl = sessionsOn(work, now), sl = study.filter((s) => s.date >= a && s.date < b);
  const t = totals(wl);
  const items = [], seen = new Set();
  const add = (text, kind) => { const k = text.trim().toLowerCase(); if (text.trim() && !seen.has(k)) { seen.add(k); items.push({ text: text.trim(), kind }); } };
  for (const s of wl) {
    for (const k of s.tasks || []) if (k.done) add(k.text, 'task');
    for (const n of (s.notes || '').split('\n')) add(n.replace(/^[-*•]\s*/, ''), 'note');
  }
  for (const s of sl) add(`${s.topic}: ${(s.points || []).length} point${(s.points || []).length === 1 ? '' : 's'} recalled`, 'study');
  return { workFocused: t.focused, meeting: t.meeting, tasksDone: t.tasksDone, studyFocused: sl.reduce((x, s) => x + (s.focused || 0), 0), sessions: wl.length + sl.length, items };
}

// Streak with one "freeze" per calendar week (Monday-Sunday): a single missed day is bridged automatically
// when the streak continues on the day before it. Returns { count, frozen: [start-of-day ts], freezeLeft }.
// `freezeLeft` says whether the current week's freeze is still unused.
export const weekStart = (ts) => { const d = new Date(dayStart(ts)); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
export function streakInfo(sessions, now = Date.now()) {
  const by = focusByDay(sessions);
  const ok = (d) => (by.get(d) || 0) >= STREAK_MIN_SEC;
  const usedWeeks = new Set(), frozen = [];
  const today = dayStart(now), todayOk = ok(today);
  let n = 0, d = today;
  if (!todayOk) d = dayStart(d - 1);                        // nothing yet today does not break it
  for (let guard = 0; guard < 4000; guard++) {
    if (ok(d)) { n++; d = dayStart(d - 1); continue; }
    const wk = weekStart(d), prev = dayStart(d - 1);
    // A freeze bridges a single missed day. It also bridges yesterday while today is still empty (so the streak is not shown as lost
    // in the morning): then the shown streak is the one through yesterday, and today counts once it reaches 5 minutes.
    const bridgesYesterday = !todayOk && d === dayStart(today - 1);
    if ((n > 0 || bridgesYesterday) && !usedWeeks.has(wk) && ok(prev)) { usedWeeks.add(wk); frozen.push(d); d = prev; continue; }
    break;
  }
  return { count: n, frozen, freezeLeft: !usedWeeks.has(weekStart(now)), todayDone: todayOk };
}

// Evening reminder: due when it is past the chosen time, less than 5 focused minutes were done today, and it has not fired today.
export function shouldRemind({ on, time = '20:00', now = Date.now(), focusedSec = 0, lastDay = '' }) {
  if (!on) return false;
  const [h, m] = String(time).split(':').map((x) => +x || 0);
  const t = new Date(now); t.setHours(h, m, 0, 0);
  return now >= t.getTime() && focusedSec < STREAK_MIN_SEC && lastDay !== isoDate(now);
}

// ---------- camera coverage + time reconciliation (pure, so they can be unit-tested) ----------
// A session stores camSec (focus-phase seconds where the camera was meant to be watching) and trackedSec (of those, seconds with a real
// reading: not calibrating / not responding / busy). Sessions saved before round 7 have neither: coverage is then unknown (null).
export const coverageOf = (s) => (s && s.camSec > 0 ? Math.max(0, Math.min(100, Math.round(100 * (s.trackedSec || 0) / s.camSec))) : null);
export const LOW_COVERAGE = 90, POOR_COVERAGE = 50;
export const coverageNote = (s) => { const c = coverageOf(s); return c != null && c < LOW_COVERAGE ? `Camera tracked ${c}% of this session` : ''; };

// Where every second of the wall clock went. Parts are whole seconds; "notCounted" (discarded sleep gaps, paused time, time the app was closed,
// and any rounding) is the remainder, so the parts always add up to the wall clock.
export function reconcile(x) {
  const r = (v) => Math.max(0, Math.round(v || 0));
  const wall = Math.max(0, Math.round(((x.endedAt || 0) - (x.startedAt || 0)) / 1000));
  const parts = { focused: r(x.focused), offTask: r(x.offTask), meeting: r(x.meeting), away: r(x.away), breaks: r(x.breaks) };
  const sum = Object.values(parts).reduce((a, b) => a + b, 0);
  return { wall: Math.max(wall, sum), ...parts, notCounted: Math.max(0, wall - sum) };
}
// "Focused 2h 10m + meetings 30m + away 41m + breaks 10m + not counted 45m = 4h 16m on the clock". Zero parts are left out.
export function reconcileText(t) {
  if (!t || !(t.wall > 0)) return '';
  const rows = [['focused', t.focused], ['distracted / unclear', t.offTask], ['meetings', t.meeting], ['away', t.away], ['breaks', t.breaks], ['not counted', t.notCounted]];
  const used = rows.filter(([, v]) => v > 0);
  return used.length > 1 ? `${used.map(([k, v], i) => `${i ? '+ ' : ''}${k} ${dur(v)}`).join(' ')} = ${dur(t.wall)} on the clock` : '';
}
// Reconciliation of a saved session (null for sessions saved before round 7).
export const reconcileOf = (s) => (s && s.times ? reconcileText(s.times) : '');

// Discarded sleep / idle gaps of a session as timeline rows: [{ from, to, ms }].
export function discardedGaps(s, dayTs = null) {
  const a = dayTs == null ? -Infinity : dayStart(dayTs), b = dayTs == null ? Infinity : a + DAY;
  return (s.gaps || []).filter((g) => g.choice === 'discard' && g.to > g.from && g.from >= a && g.from < b).map((g) => ({ from: g.from, to: g.to, ms: g.ms || g.to - g.from }));
}

export function totals(list) {
  const t = { sessions: list.length, focused: 0, meeting: 0, away: 0, interruptions: 0, tasksDone: 0, tasksTotal: 0 };
  for (const s of list) {
    t.focused += s.focused || 0; t.meeting += s.meeting || 0; t.away += s.away || 0;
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

export const endOf = (s) => spanOf(s)[1];
// "20:17–21:40", or "20:17 · 45s" when start and end show the same minute (a range like 20:17–20:17 says nothing).
export function spanLabel(s, sep = '–') {
  const st = s.date, en = endOf(s);
  return hhmm(st) === hhmm(en) ? `${hhmm(st)} · ${dur(Math.max(0, en - st) / 1000)}` : `${hhmm(st)}${sep}${hhmm(en)}`;
}

// "Copy as Markdown" for one day.
export function dayMarkdown(sessions, ts = Date.now()) {
  const list = sessionsOn(sessions, ts);
  const t = totals(list);
  const L = [`# Work log: ${dateLabel(ts)}`, ''];
  if (!list.length) return L.concat('_No work sessions logged._').join('\n');
  L.push(`**Focused:** ${dur(t.focused)} · **Meetings:** ${dur(t.meeting)} · **Away:** ${dur(t.away)} · **Interruptions:** ${t.interruptions} · **Tasks done:** ${t.tasksDone}/${t.tasksTotal}`, '');
  for (const s of list) {
    L.push(`## ${spanLabel(s, '-')} · ${s.topic}`);
    L.push(`- Focused ${dur(s.focused)}, meetings ${dur(s.meeting)}, ${(s.interruptions || []).length} interruption${(s.interruptions || []).length === 1 ? '' : 's'}`);
    for (const k of s.tasks || []) L.push(`- [${k.done ? 'x' : ' '}] ${k.text}`);
    if (s.notes) { L.push('', 'Done:'); for (const n of s.notes.split('\n').filter(Boolean)) L.push(`- ${n.replace(/^[-*•]\s*/, '')}`); }
    if (s.nextStep) L.push('', `Next: ${s.nextStep}`);
    L.push('');
  }
  return L.join('\n').trimEnd() + '\n';
}

// Cells that start with = + - @ (or tab / CR) would run as formulas in Excel / Sheets: prefix a single quote.
const csvCell = (v) => {
  const isNum = typeof v === 'number';
  v = String(v ?? '');
  if (!isNum && /^[=+\-@\t\r]/.test(v)) v = "'" + v;
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
};
export function toCSV(sessions) {
  const head = ['date', 'start', 'end_date', 'end', 'intention', 'timer', 'focused_min', 'meeting_min', 'away_min', 'interruptions', 'tasks_done', 'tasks_total', 'focus_score', 'notes', 'next_step'];
  const rows = [...sessions].sort((a, b) => a.date - b.date).map((s) => [
    isoDate(s.date), hhmm(s.date), isoDate(endOf(s)), hhmm(endOf(s)), s.topic, s.mode,
    Math.round((s.focused || 0) / 60), Math.round((s.meeting || 0) / 60), Math.round((s.away || 0) / 60), (s.interruptions || []).length,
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

// Markdown summary of the last 7 days (work sessions + study revisions). `goalSec` = daily work goal.
export function weeklyReport(work, study, now = Date.now(), goalSec = 4 * 3600, reviews = {}) {
  const days = lastDays(work, 7, now);
  const L = [`# Weekly report: ${dateLabel(days[0].day)} to ${dateLabel(days[6].day)}`, ''];
  const tf = days.reduce((a, d) => a + d.focused, 0), tm = days.reduce((a, d) => a + d.meeting, 0);
  const hit = days.filter((d) => d.focused >= goalSec).length;
  L.push(`**Focused:** ${dur(tf)} · **Meetings:** ${dur(tm)} · **Days at goal (${dur(goalSec)}):** ${hit}/7`, '', '## Focused hours per day');
  for (const d of days) L.push(`- ${dateLabel(d.day, now)}: ${dur(d.focused)} focused, ${dur(d.meeting)} meetings`);
  const done = [], reasons = {};
  let ints = 0;
  for (const d of days) {
    for (const s of sessionsOn(work, d.day)) {
      for (const k of s.tasks || []) if (k.done) done.push(k.text);
      for (const x of s.interruptions || []) { ints++; const r = x.reason || 'no reason'; reasons[r] = (reasons[r] || 0) + 1; }
    }
  }
  L.push('', '## Tasks done');
  if (done.length) for (const t of [...new Set(done)]) L.push(`- ${t}`); else L.push('- None logged');
  L.push('', `## Interruptions (${ints})`);
  if (ints) for (const [r, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) L.push(`- ${r}: ${n}`); else L.push('- None');
  const from = dayStart(days[0].day), to = dayStart(now) + DAY;
  const revised = new Map();
  for (const s of study) {
    for (const r of s.reviews || []) if (r.at >= from && r.at < to) revised.set(s.topic, (revised.get(s.topic) || 0) + 1);
    if (s.date >= from && s.date < to && !revised.has(s.topic)) revised.set(s.topic, 0);
  }
  const hl = days.map((d) => ({ d, r: reviews[isoDate(d.day)] })).filter((x) => x.r && (x.r.highlights || []).length);
  if (hl.length) { L.push('', '## Highlights (from your end-of-day reviews)'); for (const { d, r } of hl) for (const h of r.highlights) L.push(`- ${weekdayShort(d.day)}: ${h}`); }
  L.push('', '## Study topics');
  if (revised.size) for (const [t, n] of revised) L.push(`- ${t}${n ? ` (revised ${n}×)` : ' (studied)'}`); else L.push('- None');
  return L.join('\n') + '\n';
}
