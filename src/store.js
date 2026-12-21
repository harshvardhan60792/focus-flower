// Sessions are saved in this browser (localStorage). Nothing is uploaded.
const KEY = 'focusflower.sessions.v1';
const SKEY = 'focusflower.settings.v1';

// Spaced repetition: revise after 1, 3, 7, 14, 30, 60 days.
export const INTERVALS = [1, 3, 7, 14, 30, 60];
const DAY = 86400000;

export const loadSessions = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
export const saveSessions = (s) => localStorage.setItem(KEY, JSON.stringify(s));
export const loadSettings = () => { try { return JSON.parse(localStorage.getItem(SKEY)) || {}; } catch { return {}; } };
export const saveSettings = (s) => localStorage.setItem(SKEY, JSON.stringify(s));

export function addSession(s) {
  const all = loadSessions();
  all.push(s);
  saveSessions(all);
}

export function updateSession(id, fn) {
  const all = loadSessions();
  const i = all.findIndex((x) => x.id === id);
  if (i >= 0) { fn(all[i]); saveSessions(all); }
}

export function deleteSession(id) {
  saveSessions(loadSessions().filter((x) => x.id !== id));
}

// When is this flower's next revision due?
export function dueAt(s) {
  const stage = Math.min(s.stage || 0, INTERVALS.length - 1);
  return (s.lastReview || s.date) + INTERVALS[stage] * DAY;
}

// 0 = fresh, 1 = fully wilted (a week or more overdue)
export function wiltOf(s, now = Date.now()) {
  const over = now - dueAt(s);
  return over <= 0 ? 0 : Math.min(1, 0.35 + over / (7 * DAY) * 0.65);
}

// Study sessions have no `kind` (saved before Work mode existed), so missing kind = 'study'.
export const kindOf = (s) => s.kind || 'study';
export const studySessions = () => loadSessions().filter((s) => kindOf(s) === 'study');
export const workSessions = () => loadSessions().filter((s) => kindOf(s) === 'work');

// Work-mode "carry over": unfinished tasks from recent work sessions that weren't done later.
export function workSuggestions(limit = 8) {
  const sessions = workSessions().sort((a, b) => a.date - b.date);
  const doneLater = new Set();
  const out = [];
  for (const s of [...sessions].reverse().slice(0, 10)) {
    for (const t of s.tasks || []) {
      const key = t.text.trim().toLowerCase();
      if (t.done) { doneLater.add(key); continue; }
      if (!doneLater.has(key) && !out.some((o) => o.key === key)) out.push({ key, text: t.text });
    }
  }
  return out.slice(0, limit).map((o) => o.text);
}
// The "next step" reminder from the latest work session (until dismissed).
export function pendingNextStep() {
  const last = workSessions().sort((a, b) => b.date - a.date)[0];
  return last && last.nextStep && !last.nextSeen ? last : null;
}

export function exportAll() {
  return JSON.stringify({ app: 'focus-flower', version: 2, sessions: loadSessions() }, null, 2);
}

export function importAll(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data.sessions)) throw new Error('Not a Focus Flower backup');
  const have = new Map(loadSessions().map((s) => [s.id, s]));
  for (const s of data.sessions) have.set(s.id, s);
  saveSessions([...have.values()].sort((a, b) => a.date - b.date));
  return data.sessions.length;
}

// Live (unfinished) session autosave, so a reload / crash doesn't lose it.
const LKEY = 'focusflower.live.v1';
export const saveLive = (obj) => { try { localStorage.setItem(LKEY, JSON.stringify(obj)); } catch { /* storage full */ } };
export const loadLive = () => { try { return JSON.parse(localStorage.getItem(LKEY)); } catch { return null; } };
export const clearLive = () => localStorage.removeItem(LKEY);
