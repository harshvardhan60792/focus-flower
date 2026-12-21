// Optional evening reminder (setting): at the chosen time, if under 5 focused minutes were done today, one notification + toast.
// Works while the app / installed PWA is open (a browser tab cannot be woken up when closed).
import { loadSessions } from '../store.js';
import { dayStart, focusByDay, isoDate, shouldRemind, streakInfo } from '../worklog.js';
import { notify } from './chrome.js';
import { go } from './nav.js';
import { focusMain } from './setup.js';
import { S, settings } from './state.js';
import { toast } from './ui.js';

const KEY = 'ff.eveRemDay';
export function checkReminder(now = Date.now()) {
  const ev = settings.evening;
  if (!ev?.on) return false;
  const sessions = loadSessions();
  const focusedSec = (focusByDay(sessions).get(dayStart(now)) || 0) + (S.active ? S.focused : 0);
  let lastDay = ''; try { lastDay = localStorage.getItem(KEY) || ''; } catch { /* ignore */ }
  if (!shouldRemind({ on: true, time: ev.time, now, focusedSec, lastDay })) return false;
  try { localStorage.setItem(KEY, isoDate(now)); } catch { /* ignore */ }
  const n = streakInfo(sessions, now).count;
  const msg = n ? `Under 5 focused minutes today. A short session keeps your ${n}-day streak 🔥` : 'Under 5 focused minutes today. A short session starts a streak 🌱';
  notify('Evening check-in', msg, 'evening', true);
  toast(msg, 4000, S.active ? null : { label: 'Start', fn: () => { go('home'); focusMain(); } });
  return true;
}
setInterval(() => checkReminder(), 30000);
