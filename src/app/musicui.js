// Music entry points outside the sheet: nav button, HUD button, key P. The sheet itself loads on first use.
import { noiseOn, onChange, playing, setMusicNotifier, toggle } from '../music/player.js';
import { A } from './state.js';
import { $, anyModalOpen, setIcon, toast } from './ui.js';

export const openMusic = () => import('../music/panel.js').then((m) => m.openMusic()).catch(() => toast('Could not open Music'));
setMusicNotifier((m) => toast(m, 4000));
$('#musicNav').onclick = openMusic;
$('#musicBtn').onclick = openMusic;
onChange(() => {
  const on = playing() || noiseOn;
  for (const id of ['#musicBtn', '#musicNav']) $(id).classList.toggle('on', on);
  setIcon($('#noiseBtn'), 'noise', noiseOn ? 'Noise: on' : 'Pink noise');
  $('#noiseBtn').classList.toggle('on', noiseOn);
  A.widget?.update();
});
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyP' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (document.body.classList.contains('tutoring') || (anyModalOpen() && $('#music').classList.contains('hidden'))) return;
  e.preventDefault(); toggle();
});
