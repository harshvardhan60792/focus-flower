// Export / import of all sessions.
import { exportAll, importAll } from '../store.js';
import { showGarden } from './garden.js';
import { updateDueBadge } from './setup.js';
import { $, toast } from './ui.js';
// ---------- backup ----------
$('#exportBtn').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportAll()], { type: 'application/json' }));
  a.download = `focus-flower-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
};
$('#importFile').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const n = importAll(await f.text()); toast(`Imported ${n} session${n === 1 ? '' : 's'} (study + work)`); showGarden(); updateDueBadge(); }
  catch (err) { toast('Import failed: ' + err.message); }
  e.target.value = '';
};
