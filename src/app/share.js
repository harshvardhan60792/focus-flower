// "Save image": a 1080x1350 PNG of the flower with its petal words, topic, date, focused time and a small mark.
// Rendered offscreen with the Flower class at high particle density; nothing is uploaded.
import { PALETTES } from '../flower.js';
import { dur, isoDate } from '../worklog.js';
import { flowerFor } from './study.js';
import { $, toast } from './ui.js';
export const SHARE_W = 1080, SHARE_H = 1350;
const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function wrapLines(g, text, maxW, maxLines) {
  const words = String(text).split(/\s+/), lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width <= maxW || !line) line = t; else { lines.push(line); line = w; }
  }
  lines.push(line);
  if (lines.length > maxLines) { const keep = lines.slice(0, maxLines); keep[maxLines - 1] = keep[maxLines - 1].replace(/\s*\S*$/, '') + '…'; return keep; }
  return lines;
}

export function renderFlowerCanvas(s) {
  const c = document.createElement('canvas'); c.width = SHARE_W; c.height = SHARE_H;
  const g = c.getContext('2d');
  const pal = PALETTES[s.palette % PALETTES.length];
  const bg = g.createRadialGradient(SHARE_W / 2, 700, 60, SHARE_W / 2, 700, 1000);
  bg.addColorStop(0, '#1c1426'); bg.addColorStop(1, '#06050a');
  g.fillStyle = bg; g.fillRect(0, 0, SHARE_W, SHARE_H);
  const glow = g.createRadialGradient(SHARE_W / 2, 640, 0, SHARE_W / 2, 640, 520);
  glow.addColorStop(0, `rgba(${pal.outer.join(',')},0.16)`); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow; g.fillRect(0, 0, SHARE_W, SHARE_H);
  // the flower itself, at ~2.5x the on-screen particle density
  // front-facing view: camera lifted so the petals fan out around the bloom and every phrase gets its own room; words that cannot be placed go to a legend
  const fl = flowerFor(s, 1.7);
  fl.draw(g, SHARE_W, SHARE_H, 3.2, { growth: Math.max(0.85, s.growth || 1), health: 1, bloomWords: 1, wilt: 0, scale: 0.8, cx: SHARE_W / 2, baseY: 1100, spin: false, twinkle: false,
    tilt: 0.78, wordTilt: 0, bloom: true, front: true, wordSize: 29, bounds: { x0: 40, y0: 270, x1: SHARE_W - 40, y1: 1150 } });
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.fillStyle = '#f6efe9'; g.font = `400 68px ${SERIF}`;
  const lines = wrapLines(g, s.topic || 'Focus', 900, 2);
  lines.forEach((l, i) => g.fillText(l, SHARE_W / 2, 120 + i * 78));
  g.fillStyle = '#b9b0bc'; g.font = `400 30px ${SANS}`;
  const n = (s.points || []).length;
  g.fillText(`${new Date(s.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}  ·  ${dur(s.focused)} focused  ·  ${n} petal${n === 1 ? '' : 's'}`, SHARE_W / 2, 120 + lines.length * 78 + 14);
  if (fl.hidden.length) {                                    // legend for the phrases that did not fit on a petal
    g.fillStyle = '#b9b0bc'; g.font = `400 28px ${SANS}`;
    wrapLines(g, fl.hidden.join('  ·  '), 940, 2).forEach((l, i) => g.fillText(l, SHARE_W / 2, 1176 + i * 36));
  }
  g.strokeStyle = 'rgba(255,255,255,.14)'; g.lineWidth = 2; g.beginPath(); g.moveTo(440, 1236); g.lineTo(640, 1236); g.stroke();
  g.fillStyle = '#d9cfd9'; g.font = `500 30px ${SERIF}`;
  g.fillText('✿ Focus Flower', SHARE_W / 2, 1288);
  return c;
}

const slug = (t) => String(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'flower';
export function saveFlowerImage(s) {
  const c = renderFlowerCanvas(s);
  c.toBlob((blob) => {
    if (!blob) { toast('Could not create the image'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `focus-flower-${slug(s.topic)}-${isoDate(s.date)}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast('Image saved');
  }, 'image/png');
}
export const shareState = { session: null };            // the flower shown on the bloom screen
$('#bloomSave').onclick = () => { if (shareState.session) saveFlowerImage(shareState.session); };
