// Small DOM / formatting helpers shared by every screen (no app state here).
import { PALETTES, reducedMotion } from '../flower.js';
import { ICONS } from '../icons.js';
export const $ = (s) => document.querySelector(s);
export const $$ = (s) => [...document.querySelectorAll(s)];
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const fmt = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
export const mins = (sec) => (sec > 0 && sec < 60 ? `${Math.round(sec)}s` : sec >= 86400 ? `${(sec / 86400).toFixed(1)}d` : sec >= 3600 ? `${(sec / 3600).toFixed(1)}h` : `${Math.round(sec / 60)}m`);
export const REDUCED = reducedMotion();
export const isMobile = () => innerWidth <= 560;
export const DAY = 86400000;
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const linesOf = (t) => t.split('\n').map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim()).filter((l) => l.length > 1);

// "5🔥 ❄": a snowflake for every streak freeze that bridged a missed day
export const streakText = (info) => `${info.count}🔥${info.frozen.length ? ' ' + '❄'.repeat(Math.min(3, info.frozen.length)) : ''}`;
export const streakTitle = (info) => (info.frozen.length ? `A streak freeze covered ${info.frozen.length} missed day${info.frozen.length === 1 ? '' : 's'} (one free per week).` : '') + (info.freezeLeft ? ' This week\'s streak freeze is ready.' : ' This week\'s streak freeze is used.');
export function setAccent(pal) {
  const p = PALETTES[pal % PALETTES.length];
  document.documentElement.style.setProperty('--accent', `rgb(${p.outer.join(',')})`);
  document.documentElement.style.setProperty('--accent2', `rgb(${p.inner.join(',')})`);
}

// Toasts never stay longer than 4 s, may carry one action button, and are cleared whenever the screen changes.
export function toast(msg, ms = 2600, action = null) {
  const t = $('#toast');
  t.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toastBtn'; b.textContent = action.label;
    b.onclick = () => { clearToast(); action.fn(); };
    t.append(' ', b);
  }
  t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(clearToast, Math.min(ms, 4000));
}
export function clearToast() { clearTimeout(toast.t); const t = $('#toast'); if (t) { t.classList.add('hidden'); t.textContent = ''; } }

// Icon buttons: <button data-ico="brk" data-label="Take a break (B)">. setIcon swaps the glyph and keeps tooltip + aria-label in step.
export function setIcon(el, name, label) {
  if (el.dataset.ico !== name || !el.firstChild) { el.dataset.ico = name; el.innerHTML = ICONS[name]; }
  if (label) { el.title = label; el.setAttribute('aria-label', label); }
}
export function initIcons() { $$('[data-ico]').forEach((b) => setIcon(b, b.dataset.ico, b.dataset.label)); }

// chips
export function chipGroup(name, value, onChange) {
  const g = document.querySelector(`.chips[data-name="${name}"]`);
  const set = (v) => { g.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); };
  set(value);
  g.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    set(b.dataset.v); onChange?.(b.dataset.v);
  });
  return { get: () => g.querySelector('button.on')?.dataset.v, set };
}

export function announce(msg) {                                   // screen-reader live region
  const el = $('#live'); if (!el) return;
  el.textContent = '';
  setTimeout(() => { el.textContent = msg; }, 40);
}

export function showNudge(html) { const n = $('#nudge'); n.innerHTML = html; n.classList.remove('hidden'); }
export function hideNudge() { $('#nudge').classList.add('hidden'); }
export function overlay(html) { $('#overlayCard').innerHTML = html; $('#overlay').classList.remove('hidden'); }
export function closeOverlay() { $('#overlay').classList.add('hidden'); }

// Modal dialogs (shortcut sheet, end-of-day review): Tab stays inside, Escape closes, focus returns to the opener.
const modalOpeners = new WeakMap();
export function openModal(el, focusSel) {
  modalOpeners.set(el, document.activeElement);
  el.classList.remove('hidden');
  (focusSel ? el.querySelector(focusSel) : el.querySelector('button, input'))?.focus();
}
export function closeModal(el) {
  if (el.classList.contains('hidden')) return;
  el.classList.add('hidden');
  modalOpeners.get(el)?.focus?.();
}
export const anyModalOpen = () => !!document.querySelector('.modal:not(.hidden)');
document.addEventListener('keydown', (e) => {
  const m = document.querySelector('.modal:not(.hidden)'); if (!m || m.id === 'onboard') return;
  if (e.key === 'Escape') { e.stopPropagation(); closeModal(m); }
  else if (e.key === 'Tab') {
    const f = [...m.querySelectorAll('button, input, a[href], textarea')].filter((x) => !x.disabled && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
}, true);
