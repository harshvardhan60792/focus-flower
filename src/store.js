// Sessions are saved in this browser (localStorage). Nothing is uploaded.
const KEY = 'focusflower.sessions.v1';
const SKEY = 'focusflower.settings.v1';
const BKEY = 'focusflower.autobackup.v1';       // { 'YYYY-MM-DD': '<sessions JSON>' }, the last 3 days
const DAY = 86400000;

// Spaced repetition: revise after 1, 3, 7, 14, 30, 60 days.
export const INTERVALS = [1, 3, 7, 14, 30, 60];

// ---------- sandbox (tutorial) ----------
// While on, every write stays in memory and is thrown away afterwards: the demo session never touches real data.
let box = null;
export function setSandbox(on) { box = on ? new Map() : null; }
export const isSandbox = () => !!box;
const getItem = (k) => (box?.has(k) ? box.get(k) : localStorage.getItem(k));

// ---------- safe storage ----------
// store.js has no DOM: the UI registers a notifier (toast) so storage problems are never silent.
let notifier = null;
const pending = [];
export function setNotifier(fn) { notifier = fn; while (pending.length) fn(pending.shift()); }
const say = (msg) => { if (notifier) notifier(msg); else pending.push(msg); };

// Keep the newest `keep` backup copies named `<key>.<tag>.<timestamp>`, drop older ones.
function prune(key, tag, keep) {
  try {
    const names = Object.keys(localStorage).filter((k) => k.startsWith(`${key}.${tag}.`)).sort();
    for (const k of names.slice(0, Math.max(0, names.length - keep))) localStorage.removeItem(k);
  } catch { /* ignore */ }
}
// Raw text that cannot be read is never thrown away: it is copied to `<key>.<tag>.<timestamp>` first.
function keepRaw(key, raw, tag) {
  try { localStorage.setItem(`${key}.${tag}.${Date.now()}`, raw); prune(key, tag, 3); return true; } catch { return false; }
}
export function readJSON(key, fallback, valid = () => true) {
  let raw = null;
  try { raw = getItem(key); } catch { return fallback; }
  if (raw == null) return fallback;
  try {
    const v = JSON.parse(raw);
    if (v == null || !valid(v)) throw new Error('unexpected shape');
    return v;
  } catch {
    const kept = keepRaw(key, raw, 'corrupt');
    try { localStorage.removeItem(key); } catch { /* ignore */ }      // so the next load doesn't copy it again
    say(kept ? 'Saved data could not be read. A copy was kept in this browser (' + key + '.corrupt.…) and you can restore an automatic backup from the Garden.'
      : 'Saved data could not be read and no space was left to keep a copy.');
    return fallback;
  }
}
// Returns true if saved. Quota errors tell the user instead of silently losing data.
export function writeRaw(key, text) {
  if (box) { box.set(key, text); return true; }
  try { localStorage.setItem(key, text); return true; }
  catch (e) {
    const quota = e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
    say(quota ? 'Browser storage is full, so your latest data could NOT be saved. Export a backup from the Garden and delete old flowers.' : 'Could not save your data: ' + (e && e.message));
    return false;
  }
}

const isArr = Array.isArray;
export const loadSessions = () => readJSON(KEY, [], isArr);
export const loadSettings = () => readJSON(SKEY, {}, (v) => typeof v === 'object' && !isArr(v));
export const saveSettings = (s) => writeRaw(SKEY, JSON.stringify(s));
export function saveSessions(s) { autoBackup(); return writeRaw(KEY, JSON.stringify(s)); }

// ---------- rolling daily automatic backup (last 3 days) ----------
const dayKey = (ts = Date.now()) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const readBackups = () => readJSON(BKEY, {}, (v) => typeof v === 'object' && !isArr(v));
// Called before data changes (and at start-up): the first call each day snapshots the sessions as they were. Empty data is never snapshotted.
export function autoBackup() {
  if (box) return;
  try {
    const today = dayKey();
    const all = readBackups();
    if (all[today]) return;
    const raw = localStorage.getItem(KEY);
    if (!raw || raw === '[]') return;
    JSON.parse(raw);                                           // never snapshot something unreadable
    all[today] = raw;
    for (const k of Object.keys(all).sort().slice(0, -3)) delete all[k];
    if (!writeRawQuiet(BKEY, JSON.stringify(all))) { for (const k of Object.keys(all).sort().slice(0, -1)) delete all[k]; writeRawQuiet(BKEY, JSON.stringify(all)); }
  } catch { /* backups are best-effort */ }
}
const writeRawQuiet = (k, t) => { try { localStorage.setItem(k, t); return true; } catch { return false; } };
export function listAutoBackups() {
  const all = readBackups();
  return Object.keys(all).sort().reverse().map((day) => {
    let n = 0, onDay = 0;
    try {
      const list = JSON.parse(all[day]); n = list.length;
      const [y, m, d] = day.split('-').map(Number), a = new Date(y, m - 1, d).getTime();
      onDay = list.filter((s) => s.date >= a && s.date < a + DAY).length;
    } catch { /* ignore */ }
    return { day, sessions: n, onDay };
  });
}
// Replaces the current sessions with a backup. The current data is copied aside first.
export function restoreAutoBackup(day) {
  const raw = readBackups()[day];
  if (!raw) throw new Error('No backup for ' + day);
  const list = JSON.parse(raw);
  if (!isArr(list)) throw new Error('Backup is damaged');
  const cur = localStorage.getItem(KEY);
  if (cur) keepRaw(KEY, cur, 'prerestore');
  if (!writeRaw(KEY, raw)) throw new Error('Could not write the restored data');
  return list.length;
}

// ---------- weekly export reminder ----------
const EXPORTED = 'ff.lastExport', SNOOZE = 'ff.exportSnooze', SEEN = 'ff.firstSeen';
export const markExported = () => { try { localStorage.setItem(EXPORTED, String(Date.now())); localStorage.removeItem(SNOOZE); } catch { /* ignore */ } };
export const snoozeExportReminder = () => { try { localStorage.setItem(SNOOZE, String(Date.now() + 7 * DAY)); } catch { /* ignore */ } };
// Days since the last export (or since first use), or null when no reminder is due now.
export function exportReminderDays(now = Date.now()) {
  try {
    if (!localStorage.getItem(SEEN)) localStorage.setItem(SEEN, String(now));
    if (!loadSessions().length) return null;
    if (now < +(localStorage.getItem(SNOOZE) || 0)) return null;
    const last = Math.max(+(localStorage.getItem(EXPORTED) || 0), +(localStorage.getItem(SEEN) || now));
    const days = Math.floor((now - last) / DAY);
    return days >= 7 ? days : null;
  } catch { return null; }
}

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
// The "next step" reminder: the most recent work session that has a next step you have not acknowledged yet.
// (A later session without a next step, or whose step you already saw, must not hide an earlier one.)
export function pendingNextStep() {
  return workSessions().sort((a, b) => b.date - a.date).find((s) => (s.nextStep || '').trim() && !s.nextSeen) || null;
}
// Marks a next step as seen (used or dismissed). Older unseen steps are superseded by it, so they do not pop up afterwards.
export function ackNextStep(id) {
  const all = loadSessions();
  const cur = all.find((x) => x.id === id);
  if (!cur) return;
  let changed = false;
  for (const x of all) if (kindOf(x) === 'work' && x.nextStep && !x.nextSeen && x.date <= cur.date) { x.nextSeen = true; changed = true; }
  if (changed) saveSessions(all);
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
export const saveLive = (obj) => { if (box) { box.set(LKEY, JSON.stringify(obj)); return; } try { localStorage.setItem(LKEY, JSON.stringify(obj)); } catch { /* storage full: the 5 s autosave must not nag */ } };
export const loadLive = () => readJSON(LKEY, null);
export const clearLive = () => (box ? box.set(LKEY, null) : localStorage.removeItem(LKEY));

// End-of-day reviews, one per day: { 'YYYY-MM-DD': { highlights: [], tomorrow: '', savedAt } }
const RKEY = 'focusflower.reviews.v1';
export const loadReviews = () => readJSON(RKEY, {}, (v) => typeof v === 'object' && !isArr(v));
export function saveReview(day, review) { const all = loadReviews(); all[day] = review; return writeRaw(RKEY, JSON.stringify(all)); }
