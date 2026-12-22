// Notifications, tab title and favicon.
import { widgetSupported } from '../widget.js';
import { isSandbox } from '../store.js';
import { A, S, clockText, offLabel, scoreNow, statusKey, tasksDone } from './state.js';
import { $ } from './ui.js';
import { toggleWidget } from './widgetui.js';
// ----- notifications, tab title, favicon -----
// Explain first, then ask: the browser prompt only appears after the user clicks "Allow".
export function showCards() {
  const wantNotif = 'Notification' in window && Notification.permission === 'default' && !localStorage.getItem('ff.notifNotNow');
  const wantTip = !wantNotif && !localStorage.getItem('ff.tipWidgetSeen') && widgetSupported() && !A.widget;   // never while the widget is open
  if (isSandbox()) { $('#notifCard').classList.add('hidden'); $('#firstTip').classList.add('hidden'); return; }
  $('#notifCard').classList.toggle('hidden', !wantNotif);
  $('#firstTip').classList.toggle('hidden', !wantTip);
}
$('#notifAllow').onclick = async () => {
  $('#notifCard').classList.add('hidden');
  try { await Notification.requestPermission(); } catch { /* old browsers */ }
  showCards();
};
$('#notifNo').onclick = () => { localStorage.setItem('ff.notifNotNow', '1'); showCards(); };
$('#tipClose').onclick = () => { localStorage.setItem('ff.tipWidgetSeen', '1'); showCards(); };
$('#tipOpen').onclick = () => { localStorage.setItem('ff.tipWidgetSeen', '1'); showCards(); toggleWidget(); };
export function notify(title, body, tag, force = false) {
  if (isSandbox()) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (!force && !(document.hidden || !document.hasFocus())) return;   // you're already looking at it
  try {
    const n = new Notification(title, { body, tag, silent: true });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* some browsers only allow notifications from a service worker */ }
}

export const FAV_COL = {
  focused: '#5fe0a0', lookingAway: '#ffbe5c', calibrating: '#ffbe5c', phone: '#ff6b6b', away: '#ff6b6b',
  sleepy: '#7aa8ff', paused: '#a39aa6', off: '#a39aa6', unknown: '#a39aa6', camBusy: '#a39aa6', break: '#8ad6c4', idle: '#ff5c8a',
  meeting: '#b48cff', interrupted: '#ffbe5c', lunch: '#8ad6c4',
};
export const favCache = {};
let favKey = '';
export function setFavicon(key) {
  if (key === favKey) return;
  favKey = key;
  if (!favCache[key]) {
    const c = document.createElement('canvas'); c.width = c.height = 32;
    const g = c.getContext('2d');
    g.fillStyle = FAV_COL[key] || '#a39aa6';
    for (let i = 0; i < 6; i++) {                       // six petals + centre = tiny flower
      const a = (i / 6) * Math.PI * 2;
      g.beginPath(); g.arc(16 + Math.cos(a) * 9, 16 + Math.sin(a) * 9, 6.5, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#1a0710'; g.beginPath(); g.arc(16, 16, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff6ee'; g.beginPath(); g.arc(16, 16, 3, 0, Math.PI * 2); g.fill();
    favCache[key] = c.toDataURL('image/png');
  }
  let link = document.querySelector('link[rel~="icon"]');
  if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  link.type = 'image/png'; link.href = favCache[key];
}

export function updateChrome() {
  const k = statusKey();
  const clock = clockText();
  const work = S.kind === 'work';
  document.title = S.paused ? `⏸ Paused · ${clock}`
    : S.phase === 'break' ? `Break ${clock}`
      : S.meeting ? `${offLabel()} ${clock}`
        : work ? `${clock} · ${S.mode === 'pomodoro' ? 'Work' : S.mode === 'open' ? 'Open' : 'Flow'} · ✓ ${tasksDone()}/${S.tasks.length}`
          : `${clock} · ${S.mode === 'pomodoro' ? 'Focus' : 'Flow'} · ✿ ${scoreNow()}%`;
  setFavicon(k);
}
export function setIdleChrome() { document.title = 'Focus Flower'; setFavicon('idle'); }
