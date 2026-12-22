// End-of-day review: today's totals, everything completed, up to 3 highlights, tomorrow's first task, copy standup.
import { isSandbox, loadReviews, saveReview, saveSettings, studySessions, workSessions } from '../store.js';
import { dateLabel, dayReview, dur, isoDate, standup } from '../worklog.js';
import { notify } from './chrome.js';
import { go } from './nav.js';
import { A, settings } from './state.js';
import { copyText, showToday } from './today.js';
import { $, $$, closeModal, esc, openModal, toast } from './ui.js';

const sheet = $('#eod');
const OFFER = 'ff.eodOffered';
export const reviewFor = (now = Date.now()) => loadReviews()[isoDate(now)] || null;

export function openEod(now = Date.now()) {
  const model = dayReview(workSessions(), studySessions(), now);
  const saved = reviewFor(now);
  $('#eodTitle').textContent = `Done for today · ${dateLabel(now)}`;
  $('#eodTotals').innerHTML = `
    <div><b>${dur(model.workFocused)}</b><span>work focus</span></div>
    <div><b>${dur(model.studyFocused)}</b><span>study focus</span></div>
    <div><b>${dur(model.meeting)}</b><span>meetings</span></div>
    <div><b>${model.tasksDone}</b><span>tasks done</span></div>`;
  const picked = new Set((saved?.highlights || []).map((h) => h.toLowerCase()));
  $('#eodItems').innerHTML = model.items.length
    ? model.items.map((it, i) => `<li><label><input type="checkbox" data-i="${i}" ${picked.has(it.text.toLowerCase()) ? 'checked' : ''}/> <span>${esc(it.text)}</span></label></li>`).join('')
    : '<li class="muted small">Nothing completed yet today. You can still note tomorrow\'s first task below.</li>';
  $('#eodTomorrow').value = saved?.tomorrow || '';
  sheet._model = model;
  limit();
  openModal(sheet, '#eodItems input, #eodTomorrow');
}
function limit() {                                           // at most 3 highlights
  const boxes = $$('#eodItems input'), n = boxes.filter((b) => b.checked).length;
  boxes.forEach((b) => { b.disabled = n >= 3 && !b.checked; });
}
$('#eodItems').addEventListener('change', limit);
const chosen = () => $$('#eodItems input').filter((b) => b.checked).map((b) => sheet._model.items[+b.dataset.i].text);
$('#eodSave').onclick = () => {
  const tomorrow = $('#eodTomorrow').value.trim(), m = sheet._model;
  saveReview(isoDate(Date.now()), { highlights: chosen(), tomorrow, savedAt: Date.now(), totals: { workFocused: m.workFocused, studyFocused: m.studyFocused, tasksDone: m.tasksDone } });
  if (tomorrow) settings.work.tomorrow = { text: tomorrow, day: isoDate(Date.now()) }; else delete settings.work.tomorrow;
  saveSettings(settings);
  closeModal(sheet);
  if (A.screen === 'today') showToday();                   // the button now reads "Review saved"
  toast(tomorrow ? 'Saved. Tomorrow\'s first task is waiting in Work.' : 'Review saved');
};
$('#eodClose').onclick = () => closeModal(sheet);
$('#bloomEod').onclick = () => { go('today'); openEod(); };
$('#eodCopy').onclick = async () => {
  const hl = chosen(), t = $('#eodTomorrow').value.trim();
  let txt = standup(workSessions());
  if (hl.length) txt += `\n**Highlights**\n${hl.map((h) => `- ${h}`).join('\n')}\n`;
  if (t) txt += `\n**Tomorrow's first task**\n- ${t}\n`;
  toast((await copyText(txt)) ? 'Standup copied' : 'Could not copy');
};

// After a session ends after 17:00 local: offer the review once per day (toast + a notification if you're in another window).
export function maybeOfferEod(now = Date.now()) {
  const d = new Date(now), day = isoDate(now);
  if (d.getHours() < 17 || reviewFor(now)) return false;
  if (isSandbox()) return false;
  try { if (localStorage.getItem(OFFER) === day) return false; localStorage.setItem(OFFER, day); } catch { return false; }
  toast('Wrapping up the day? Review it in a minute.', 4000, { label: 'Done for today', fn: () => { go('today'); openEod(); } });
  notify('Done for today?', 'Review today\'s wins and set tomorrow\'s first task.', 'eod');
  return true;
}
