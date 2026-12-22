// The Music sheet: categories, track list, own files and playlists, player controls, offline storage, credits.
import { NOISE_TYPES } from '../audio.js';
import { $, $$, closeModal, esc, openModal, setIcon, toast } from '../app/ui.js';
import * as P from './player.js';

const CATS = [
  ['lofi-ambient-chill', 'Lo-fi & ambient'], ['soft-piano', 'Soft piano'], ['western-classical', 'Classical'], ['nature', 'Nature'],
  ['jazz-lounge', 'Jazz'], ['acoustic', 'Acoustic'], ['cinematic', 'Cinematic'], ['electronic', 'Electronic'], ['upbeat', 'Upbeat'],
  ['devotional', 'Devotional'], ['noise', 'Noise'], ['mine', 'My music'], ['lists', 'Playlists'],
];
const root = $('#music'), list = $('#muList');
let cat = null, listId = null, adding = null, credits = false;
const busy = new Set();
const len = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '');
const mb = (b) => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB';

const visibleIds = () => (cat === 'mine' ? P.locals : cat === 'lists' ? (P.playlists.find((p) => p.id === listId)?.tracks || []).map(P.trackById).filter(Boolean)
  : (P.library || []).filter((t) => t.category === cat)).map((t) => t.id);

function row(t, i) {
  const on = P.prefs.trackId === t.id, local = t.id.startsWith('l:');
  const tag = local ? '' : `<span class="muTag${t.use === 'while-working' ? '' : ' brk'}">${t.use === 'while-working' ? 'while working' : 'breaks'}</span>`;
  const b = (act, label, text, extra = '') => `<button type="button" class="muAct" data-act="${act}" aria-label="${esc(label)}: ${esc(t.title)}" title="${esc(label)}" ${extra}>${text}</button>`;
  let acts = '';
  if (cat === 'lists') acts = b('up', 'Move up', '↑') + b('down', 'Move down', '↓') + b('unlist', 'Remove from playlist', '✕');
  else {
    acts = b('add', 'Add to playlist', '＋');
    if (local) acts += b('remove', 'Remove file', '✕');
    else if (busy.has(t.id)) acts += b('save', 'Saving', '…', 'disabled');
    else acts += P.saved.has(t.id) ? b('unsave', 'Saved for offline (tap to delete)', '✓') : b('save', 'Save for offline', '⬇');
  }
  const picker = adding === t.id ? `<div class="muPick chips">${P.playlists.map((p) => `<button type="button" data-act="into" data-pl="${p.id}">${esc(p.name)}</button>`).join('')}
    <input class="muNewName" maxlength="40" placeholder="New playlist name" aria-label="New playlist name" /><button type="button" data-act="newWith">Create</button></div>` : '';
  return `<li data-id="${esc(t.id)}" data-i="${i}" class="${on ? 'on' : ''}">
    <button type="button" class="muPlay" data-act="play" ${on ? 'aria-current="true"' : ''}><span class="muIco" aria-hidden="true">${on && P.playing() ? '❚❚' : '▶'}</span>
      <span class="muMeta"><b>${esc(t.title)}</b><small>${esc(t.artist)} · ${len(t.durationSec)} ${tag}</small></span></button>
    <span class="muActs">${acts}</span>${picker}</li>`;
}

function renderList() {
  $('#muTop').innerHTML = '';
  if (credits) {
    list.innerHTML = `<li class="muCredit muted small">Built-in noise is generated on your device.</li>` + (P.library || []).map((t) =>
      `<li class="muCredit">${esc(t.attribution).replace(/https?:\/\/[^\s)]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u.length > 50 ? 'link' : u}</a>`)}</li>`).join('');
    return;
  }
  if (cat === 'noise') {
    list.innerHTML = Object.entries(NOISE_TYPES).map(([k, name]) => {
      const on = P.noiseOn && P.prefs.noiseType === k;
      return `<li class="${on ? 'on' : ''}"><button type="button" class="muPlay" data-act="noise" data-type="${k}" aria-pressed="${on}"><span class="muIco" aria-hidden="true">${on ? '❚❚' : '▶'}</span><span class="muMeta"><b>${name}</b><small>made on this device · plays together with music</small></span></button></li>`;
    }).join('') + `<li class="muVolRow"><label>Noise volume <input type="range" id="muNoiseVol" min="0" max="0.6" step="0.01" value="${P.prefs.noiseVol}" /></label></li>`;
    return;
  }
  if (cat === 'mine') $('#muTop').innerHTML = '<label class="ghost fileBtn">＋ Add audio files<input type="file" id="muFiles" accept="audio/*" multiple hidden /></label><span class="muted small">Kept in this browser only.</span>';
  if (cat === 'lists') {
    if (!P.playlists.some((p) => p.id === listId)) listId = P.playlists[0]?.id || null;
    $('#muTop').innerHTML = `<div class="chips">${P.playlists.map((p) => `<button type="button" data-act="open" data-pl="${p.id}" class="${p.id === listId ? 'on' : ''}">${esc(p.name)} (${p.tracks.length})</button>`).join('')}</div>
      <input id="muListName" maxlength="40" placeholder="New playlist name" aria-label="New playlist name" /><button type="button" class="ghost" data-act="create">Create</button>
      ${listId ? '<button type="button" class="ghost" data-act="dellist">Delete playlist</button>' : ''}`;
  }
  const tracks = visibleIds().map(P.trackById);
  const empty = { mine: 'No files yet. Add your own music above.', lists: listId ? 'Empty playlist. Use ＋ on any track to add it.' : 'No playlists yet.' }[cat] || 'Loading…';
  list.innerHTML = tracks.length ? tracks.map(row).join('') : `<li class="muted muEmpty">${empty}</li>`;
}

function renderPlayer() {
  const t = P.current();
  $('#muNow').textContent = t ? t.title : 'Nothing playing';
  $('#muNowSub').textContent = [t?.artist, P.noiseOn ? '+ ' + P.noiseName() : ''].filter(Boolean).join(' · ');
  setIcon($('#muToggle'), P.playing() ? 'pause' : 'play', P.playing() ? 'Pause music (P)' : 'Play music (P)');
  $('#muShuffle').classList.toggle('on', P.prefs.shuffle); $('#muShuffle').setAttribute('aria-pressed', P.prefs.shuffle);
  const L = { all: ['🔁', 'Loop: all'], one: ['🔂', 'Loop: one track'], off: ['→', 'Loop: off'] }[P.prefs.loop];
  $('#muLoop').textContent = L[0]; $('#muLoop').title = L[1]; $('#muLoop').setAttribute('aria-label', L[1]);
  $('#muLoop').classList.toggle('on', P.prefs.loop !== 'off');
  $('#muVol').value = P.prefs.volume;
  $('#muFade').checked = P.prefs.fadeBreaks;
  $('#muSleep').options[0].textContent = P.sleepAt ? `Stops in ${Math.max(1, Math.round((P.sleepAt - Date.now()) / 60000))} min` : 'Off';
  if (!P.sleepAt) $('#muSleep').value = '0';
}
async function renderStore() {
  const bytes = P.savedBytes();
  let text = `${P.saved.size} saved for offline · ${mb(bytes)}`;
  try { const e = await navigator.storage.estimate(); text += ` · browser storage ${mb(e.usage)} of ${mb(e.quota)}`; $('#muMeter').max = e.quota; $('#muMeter').value = e.usage; } catch { /* unsupported */ }
  $('#muStore').textContent = text;
  $('#muClear').disabled = !P.saved.size;
}
function render() {
  if (root.classList.contains('hidden')) return;           // closed: no work
  const focus = document.activeElement, li = focus?.closest?.('#muList li'), sel = li ? `#muList li[data-id="${CSS.escape(li.dataset.id || '')}"] [data-act="${focus.dataset.act}"]` : null;
  const scroll = list.scrollTop;
  $('#muCats').innerHTML = CATS.map(([k, n]) => `<button type="button" data-cat="${k}" aria-pressed="${k === cat}" class="${k === cat ? 'on' : ''}">${n}</button>`).join('');
  if (!list.contains(focus) || focus.tagName !== 'INPUT') renderList();
  list.scrollTop = scroll;
  if (sel) list.querySelector(sel)?.focus();
  $('#muCredits').textContent = credits ? '← Back to music' : 'Credits';
  renderPlayer(); renderStore();
}
P.onChange(render);

export async function openMusic() {
  cat ||= P.trackById(P.prefs.trackId)?.category || 'lofi-ambient-chill';
  credits = false;
  openModal(root, '#muToggle');
  render();
  try { await P.loadLibrary(); } catch { toast('Could not load the music list'); return; }
  const c = P.current()?.category;
  if (c && !openMusic.seen) cat = c;
  openMusic.seen = true;
  render();
}

$('#muCats').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; cat = b.dataset.cat; adding = null; credits = false; list.scrollTop = 0; render(); $(`#muCats [data-cat="${cat}"]`).focus(); });
async function act(b) {
  const li = b.closest('li'), id = li?.dataset.id, i = +li?.dataset.i, a = b.dataset.act;
  if (a === 'play') { if (P.prefs.trackId === id && P.playing()) P.pause(); else P.play(id, visibleIds()); }
  else if (a === 'noise') { const k = b.dataset.type; P.noise(!(P.noiseOn && P.prefs.noiseType === k), { type: k }); }
  else if (a === 'save') {
    busy.add(id); render();
    try { await P.saveTrack(id); toast('Saved for offline'); } catch { toast('Could not save this track (offline or storage full)'); }
    busy.delete(id); render();
  } else if (a === 'unsave') await P.unsaveTrack(id);
  else if (a === 'remove') { if (confirm('Remove this file from Focus Flower?')) await P.removeFile(id); }
  else if (a === 'add') { adding = adding === id ? null : id; render(); list.querySelector('.muNewName')?.focus(); }
  else if (a === 'into') { P.addToPlaylist(b.dataset.pl, id); adding = null; toast('Added to playlist'); render(); }
  else if (a === 'newWith') { const p = P.createPlaylist(li.querySelector('.muNewName').value, id); adding = null; toast('Added to ' + p.name); document.activeElement?.blur(); render(); }
  else if (a === 'up') P.movePlaylistTrack(listId, i, -1);
  else if (a === 'down') P.movePlaylistTrack(listId, i, 1);
  else if (a === 'unlist') P.removeFromPlaylist(listId, i);
  else if (a === 'open') { listId = b.dataset.pl; render(); }
  else if (a === 'create') { listId = P.createPlaylist($('#muListName').value).id; render(); }
  else if (a === 'dellist') { if (confirm('Delete this playlist? (The tracks stay.)')) { P.deletePlaylist(listId); listId = null; render(); } }
}
for (const el of [list, $('#muTop')]) el.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) act(b); });
root.addEventListener('input', (e) => {
  if (e.target.id === 'muVol') P.setVolume(+e.target.value);
  else if (e.target.id === 'muNoiseVol') P.setNoiseVol(+e.target.value);
});
root.addEventListener('change', async (e) => {
  if (e.target.id === 'muFiles') { const n = await P.addFiles([...e.target.files]); if (n) toast(`Added ${n} file${n === 1 ? '' : 's'}`); }
  else if (e.target.id === 'muSleep') P.setSleep(+e.target.value);
  else if (e.target.id === 'muFade') P.setFadeBreaks(e.target.checked);
});
$('#muToggle').onclick = () => P.toggle();
$('#muPrev').onclick = () => P.prev();
$('#muNext').onclick = () => P.next();
$('#muShuffle').onclick = () => P.setShuffle(!P.prefs.shuffle);
$('#muLoop').onclick = () => P.cycleLoop();
$('#muClear').onclick = () => { if (confirm('Delete all tracks saved for offline?')) P.clearSaved(); };
$('#muCredits').onclick = () => { credits = !credits; list.scrollTop = 0; render(); };
$('#muClose').onclick = () => closeModal(root);
