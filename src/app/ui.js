// Small DOM / formatting helpers shared by every screen (no app state here).
import { PALETTES, reducedMotion } from '../flower.js';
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

export function setAccent(pal) {
  const p = PALETTES[pal % PALETTES.length];
  document.documentElement.style.setProperty('--accent', `rgb(${p.outer.join(',')})`);
  document.documentElement.style.setProperty('--accent2', `rgb(${p.inner.join(',')})`);
}

export function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms);
}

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
