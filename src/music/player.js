// The music engine: one <audio> element (streams, or plays a saved / local copy), the noise mix, playlists,
// offline copies (Cache API) and the Media Session. It does nothing at all until you press play.
import { NOISE_TYPES, setNoise, setNoiseVolume } from '../audio.js';
import { MUSIC_BASE } from '../config.js';
import { deleteFile, getFile, listFiles, putFile } from './db.js';

const KEY = 'ff.music.v1', PKEY = 'ff.playlists.v1';
export const SAVE_CACHE = 'ff-music-v1';        // not "focus-flower-…": the service worker must never clear it
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } };

export const prefs = { trackId: null, queue: [], volume: 0.6, shuffle: false, loop: 'all', fadeBreaks: false, noiseType: 'pink', noiseVol: 0.18, ...read(KEY, {}) };
const keep = () => write(KEY, prefs);
export let playlists = read(PKEY, []);
const keepLists = () => { write(PKEY, playlists); emit(); };

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());
let notify = () => {};
export const setMusicNotifier = (fn) => { notify = fn; };

// ----- library, own files, saved copies -----
export let library = null;
export let locals = [];
export const saved = new Set();
const trackUrl = (t) => new URL(MUSIC_BASE + t.file, location.href).href;
let loading = null;
export function loadLibrary() {
  return (loading ||= (async () => {
    library = (await import('../../music/library.json')).default;
    await Promise.all([refreshLocals(), refreshSaved()]);
    emit();
  })().catch((e) => { loading = null; throw e; }));
}
async function refreshLocals() {
  try { locals = (await listFiles()).sort((a, b) => a.added - b.added).map(({ blob, ...m }) => m); }
  catch { locals = []; }
}
async function refreshSaved() {
  saved.clear();
  try {
    const urls = new Set((await (await caches.open(SAVE_CACHE)).keys()).map((r) => r.url));
    for (const t of library) if (urls.has(trackUrl(t))) saved.add(t.id);
  } catch { /* no Cache API (insecure context) */ }
}
export const trackById = (id) => library?.find((t) => t.id === id) || locals.find((t) => t.id === id) || null;

export async function saveTrack(id) {
  const t = trackById(id);
  const res = await fetch(trackUrl(t));
  if (res.status !== 200) throw new Error('HTTP ' + res.status);
  await (await caches.open(SAVE_CACHE)).put(trackUrl(t), res);
  saved.add(id); emit();
}
export async function unsaveTrack(id) { await (await caches.open(SAVE_CACHE)).delete(trackUrl(trackById(id))); saved.delete(id); emit(); }
export async function clearSaved() { await caches.delete(SAVE_CACHE); saved.clear(); emit(); }
export const savedBytes = () => (library || []).reduce((a, t) => a + (saved.has(t.id) ? t.sizeBytes : 0), 0);

const durationOf = (blob) => new Promise((res) => {
  const a = new Audio(), url = URL.createObjectURL(blob);
  const done = (d) => { URL.revokeObjectURL(url); res(d); };
  a.preload = 'metadata';
  a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? Math.round(a.duration) : 0);
  a.onerror = () => done(null);
  a.src = url;
});
export async function addFiles(files) {
  await loadLibrary();
  let added = 0, n = 0;
  for (const f of files) {
    const durationSec = await durationOf(f);
    if (durationSec === null) { notify(`Can't play “${f.name}” in this browser`); continue; }
    try {
      await putFile({ id: `l:${Date.now().toString(36)}-${n++}`, title: f.name.replace(/\.[^.]+$/, ''), artist: 'My music', category: 'mine', durationSec, sizeBytes: f.size, added: Date.now() + n, blob: f });
      added++;
    } catch { notify('Not enough storage to keep that file'); break; }
  }
  await refreshLocals(); emit();
  return added;
}
export async function removeFile(id) {
  if (prefs.trackId === id) stop();
  await deleteFile(id);
  for (const p of playlists) p.tracks = p.tracks.filter((x) => x !== id);
  await refreshLocals(); keepLists();
}

// ----- playlists -----
export function createPlaylist(name, first) {
  const p = { id: 'p' + Date.now().toString(36), name: name.trim().slice(0, 40) || 'My playlist', tracks: first ? [first] : [] };
  playlists.push(p); keepLists(); return p;
}
export const addToPlaylist = (pid, id) => { const p = playlists.find((x) => x.id === pid); if (p && !p.tracks.includes(id)) { p.tracks.push(id); keepLists(); } };
export function movePlaylistTrack(pid, i, by) {
  const t = playlists.find((x) => x.id === pid)?.tracks, j = i + by;
  if (!t || j < 0 || j >= t.length) return;
  [t[i], t[j]] = [t[j], t[i]]; keepLists();
}
export const removeFromPlaylist = (pid, i) => { playlists.find((x) => x.id === pid)?.tracks.splice(i, 1); keepLists(); };
export const deletePlaylist = (pid) => { playlists = playlists.filter((x) => x.id !== pid); keepLists(); };

// ----- playback -----
export let audio = null;
let blobUrl = null, loadedId = null, token = 0, fade = 1, fadeTimer = null, history = [];
export const playing = () => !!audio && !audio.paused;
export const current = () => trackById(prefs.trackId);
const applyVolume = () => { if (audio) audio.volume = Math.max(0, Math.min(1, prefs.volume * fade)); };

function element() {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = 'none';
  for (const ev of ['play', 'pause']) audio.addEventListener(ev, () => { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing'; emit(); });
  audio.addEventListener('ended', () => {
    const q = prefs.queue;
    if (!prefs.shuffle && prefs.loop === 'off' && q.indexOf(prefs.trackId) === q.length - 1) return;
    next();
  });
  audio.addEventListener('timeupdate', () => { if (sleepAt && Date.now() >= sleepAt) sleepNow(); });
  audio.addEventListener('error', () => {
    if (!audio.getAttribute('src')) return;
    loadedId = null;
    notify(navigator.onLine ? 'Could not load this track.' : 'You\'re offline. Only tracks saved with ⬇ can play.');
    emit();
  });
  return audio;
}
async function sourceFor(t) {
  if (t.id.startsWith('l:')) return URL.createObjectURL((await getFile(t.id)).blob);
  const res = await (await caches.open(SAVE_CACHE)).match(trackUrl(t));
  return res ? URL.createObjectURL(await res.blob()) : trackUrl(t);
}
export async function play(id, queue) {
  await loadLibrary();
  const t = trackById(id);
  if (!t) return;
  const a = element(), mine = ++token;
  if (queue) { prefs.queue = [...queue]; history = []; }
  prefs.trackId = id; keep();
  if (loadedId !== id) {
    // a plain stream is set without waiting, so phones still count this as part of your tap
    const src = id.startsWith('l:') || saved.has(id) ? await sourceFor(t) : trackUrl(t);
    if (mine !== token) return;
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = src.startsWith('blob:') ? src : null;
    a.src = src; loadedId = id;
  }
  a.loop = prefs.loop === 'one';
  applyVolume();
  mediaInfo(t);
  emit();
  try { await a.play(); } catch (e) { if (e.name === 'NotAllowedError') notify('Tap play once more to start the music.'); }
}
export async function toggle() {
  if (playing()) { audio.pause(); return; }
  await loadLibrary();
  if (current()) return play(prefs.trackId);
  const list = library.filter((t) => t.category === 'lofi-ambient-chill').map((t) => t.id);
  return play(list[0], list);
}
export const pause = () => audio?.pause();
export function stop() {
  token++;
  if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = null; loadedId = null; prefs.trackId = null; keep(); emit();
}
export async function next() {
  await loadLibrary();
  const q = prefs.queue.filter(trackById);
  if (!q.length) return toggle();
  const i = q.indexOf(prefs.trackId);
  let id = q[(i + 1) % q.length];
  if (prefs.shuffle && q.length > 1) { const rest = q.filter((x) => x !== prefs.trackId); id = rest[Math.floor(Math.random() * rest.length)]; }
  if (prefs.trackId) history.push(prefs.trackId);
  return play(id);
}
export async function prev() {
  await loadLibrary();
  if (audio && audio.currentTime > 4) { audio.currentTime = 0; return; }
  const q = prefs.queue.filter(trackById);
  if (!q.length) return toggle();
  const back = prefs.shuffle ? history.pop() : null;
  return play(back || q[(q.indexOf(prefs.trackId) - 1 + q.length) % q.length]);
}
export function setVolume(v) { prefs.volume = v; applyVolume(); keep(); }
export function setShuffle(on) { prefs.shuffle = on; keep(); emit(); }
export function cycleLoop() {
  prefs.loop = { all: 'one', one: 'off', off: 'all' }[prefs.loop];
  if (audio) audio.loop = prefs.loop === 'one';
  keep(); emit();
}
export function setFadeBreaks(on) { prefs.fadeBreaks = on; keep(); setBreak(onBreak); }
// "Fade music during breaks": a 2 s ramp, timed by the clock so it also finishes in a hidden tab.
let onBreak = false;
export function setBreak(on) {
  onBreak = on;
  const to = on && prefs.fadeBreaks ? 0 : 1, from = fade, t0 = Date.now();
  clearInterval(fadeTimer);
  if (from === to) return;
  fadeTimer = setInterval(() => {
    const k = Math.min(1, (Date.now() - t0) / 2000);
    fade = from + (to - from) * k; applyVolume();
    if (k === 1) clearInterval(fadeTimer);
  }, 100);
}

// ----- sleep timer -----
export let sleepAt = 0;
let sleepTimer = null;
export function setSleep(min) {
  clearTimeout(sleepTimer);
  sleepAt = min ? Date.now() + min * 60000 : 0;
  if (min) sleepTimer = setTimeout(sleepNow, min * 60000);
  emit();
}
function sleepNow() { clearTimeout(sleepTimer); sleepAt = 0; pause(); noise(false); notify('Sleep timer: music stopped'); }

// ----- noise (mixes with one music track) -----
export let noiseOn = false;
let noiseFromSession = false;
export function noise(on, { type = prefs.noiseType, fromSession = false } = {}) {
  noiseOn = on; noiseFromSession = on && fromSession;
  if (type !== prefs.noiseType) { prefs.noiseType = type; keep(); }
  setNoise(on, prefs.noiseVol, type);
  emit();
}
export function setNoiseVol(v) { prefs.noiseVol = v; setNoiseVolume(v); keep(); }
export const noiseName = () => NOISE_TYPES[prefs.noiseType];
// noise switched on with the session's button ends with the session; noise chosen in the Music panel stays
export function sessionOver() { setBreak(false); if (noiseFromSession) noise(false); }

// ----- Media Session: lock screen / keyboard media keys -----
export const handlers = { play: () => toggle(), pause: () => pause(), nexttrack: () => next(), previoustrack: () => prev() };
function mediaInfo(t) {
  if (!('mediaSession' in navigator)) return;
  const art = new URL(import.meta.env.BASE_URL + 'icons/icon-512.png', location.href).href;
  navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, album: 'Focus Flower', artwork: [{ src: art, sizes: '512x512', type: 'image/png' }] });
  for (const [k, fn] of Object.entries(handlers)) { try { navigator.mediaSession.setActionHandler(k, fn); } catch { /* unsupported */ } }
}
