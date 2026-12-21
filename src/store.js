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

export function exportAll() {
  return JSON.stringify({ app: 'focus-flower', version: 1, sessions: loadSessions() }, null, 2);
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
