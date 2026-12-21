// Backups: export / import, automatic daily copies (restore), and the weekly "export a copy" reminder.
import { exportAll, importAll, markExported, snoozeExportReminder, exportReminderDays, listAutoBackups, restoreAutoBackup } from '../store.js';
import { showGarden } from './garden.js';
import { updateDueBadge } from './setup.js';
import { $, toast, esc } from './ui.js';
import { dateLabel } from '../worklog.js';

export function exportBackup() {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([exportAll()], { type: 'application/json' }));
  a.href = url;
  a.download = `focus-flower-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  markExported();
  $('#backupCard').classList.add('hidden');
}
$('#exportBtn').onclick = exportBackup;
$('#importFile').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const n = importAll(await f.text()); toast(`Imported ${n} session${n === 1 ? '' : 's'} (study + work)`); showGarden(); updateDueBadge(); }
  catch (err) { toast('Import failed: ' + err.message); }
  e.target.value = '';
};

// "Mon, 21 Dec · 14 sessions total (3 that day)": a backup holds everything saved up to that day, so say so.
const backupLabel = (b) => {
  const [y, m, d] = b.day.split('-').map(Number);
  return `${dateLabel(new Date(y, m - 1, d).getTime())} · ${b.sessions} session${b.sessions === 1 ? '' : 's'} total${b.onDay ? ` (${b.onDay} that day)` : ''}`;
};
// Garden: the "Restore from automatic backup" row (hidden when there is nothing to restore).
export function showRestoreRow() {
  const list = listAutoBackups();
  $('#restoreRow').classList.toggle('hidden', !list.length);
  $('#restoreSel').innerHTML = list.map((b) => `<option value="${esc(b.day)}">${esc(backupLabel(b))}</option>`).join('');
}
$('#restoreBtn').onclick = () => {
  const day = $('#restoreSel').value; if (!day) return;
  if (!confirm(`Replace your current data with the automatic backup from ${day}? Your current data is copied aside first.`)) return;
  try { const n = restoreAutoBackup(day); toast(`Restored ${n} session${n === 1 ? '' : 's'} from ${day}`); showGarden(); updateDueBadge(); }
  catch (err) { toast('Restore failed: ' + err.message); }
};

// Home: a gentle, dismissable reminder once a week.
export function showBackupReminder() {
  const el = $('#backupCard');
  const days = exportReminderDays();
  if (days == null) { el.classList.add('hidden'); return; }
  el.innerHTML = `<b>Keep a copy of your garden?</b>
    <span class="muted small">It has been ${days} days since you last exported a backup. Your data lives only in this browser.</span>
    <div class="row"><button class="primary" id="bkNow">Export backup</button><button class="ghost" id="bkLater">Remind me next week</button></div>`;
  el.classList.remove('hidden');
  $('#bkNow').onclick = exportBackup;
  $('#bkLater').onclick = () => { snoozeExportReminder(); el.classList.add('hidden'); };
}
