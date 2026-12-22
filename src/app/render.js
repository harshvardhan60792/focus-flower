// Background canvas loop, the ASCII camera mirror and the big flower.
import { video } from './session.js';
import { Q } from './quality.js';
import { A, GOOD, legendHook, NEUTRAL, S, growthNow, scene, seedGrowth, view } from './state.js';
import { $, REDUCED, clamp } from './ui.js';
// ---------- background canvas ----------
export const bg = $('#bg');
export const ctx = bg.getContext('2d');
let DPR = 1;
// The canvas covers only the box the flower can occupy, not the whole window. A software canvas is copied to the compositor on
// every frame ("Commit" on the main thread), so its cost grows with its area: a full 1440x900 canvas for a flower ~500 px wide wasted ~2/3 of it.
// The particles are drawn at a lower internal resolution (quality tier: 0.6 .. 0.34) and smoothed up by the browser: that makes each square a
// soft glowing dot and cuts the pixels to raster / copy. The words get their own full-resolution canvas on top, so text stays sharp.
export const wbg = document.createElement('canvas');
wbg.id = 'bgw'; wbg.setAttribute('aria-hidden', 'true'); wbg.style.display = 'none';
bg.after(wbg);
export const wctx = wbg.getContext('2d');
let box = { x: 0, y: 0, w: 0, h: 0 };
let wordsAt = 0;
function applyBox(x, y, w, h) {
  if (Math.abs(x - box.x) <= 1 && Math.abs(y - box.y) <= 1 && Math.abs(w - box.w) <= 1 && Math.abs(h - box.h) <= 1) return;
  box = { x, y, w, h };
  const k = Math.min(DPR, 1) * Q.p.scale;
  wordsAt = 0;                                               // resizing a canvas clears it: redraw the words
  for (const c of [bg, wbg]) Object.assign(c.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', right: 'auto', bottom: 'auto' });
  bg.width = Math.max(1, Math.round(w * k)); bg.height = Math.max(1, Math.round(h * k));
  ctx.setTransform(k, 0, 0, k, -x * k, -y * k);               // drawing code keeps using window coordinates
  wbg.width = Math.max(1, Math.round(w * DPR)); wbg.height = Math.max(1, Math.round(h * DPR));
  wctx.setTransform(DPR, 0, 0, DPR, -x * DPR, -y * DPR);
}
export function resize() {
  DPR = Math.min(1.5, window.devicePixelRatio || 1);
  view.W = innerWidth; view.H = innerHeight;
  box = { x: 0, y: 0, w: 0, h: 0 };
  applyBox(0, 0, view.W, view.H);
}
addEventListener('resize', resize);
resize();

// ASCII mirror: you, drawn in characters, coloured by focus state
export const mirror = $('#mirror');
export const mctx = mirror.getContext('2d');
export const mirrorBox = $('#mirrorBox');
let edgeCol = '';
export const small = document.createElement('canvas');
small.width = 48; small.height = 36;
export const sctx = small.getContext('2d', { willReadFrequently: true });
export const RAMP = ' .:-=+*#%@';
export const STATE_COL = { lunch: '#8ad6c4', meeting: '#b48cff', interrupted: '#ffbe5c', unknown: '#a39aa6', camBusy: '#a39aa6', break: '#a39aa6', focused: '#5fe0a0', calibrating: '#ffbe5c', lookingAway: '#ffbe5c', phone: '#ff6b6b', away: '#ff6b6b', sleepy: '#7aa8ff', paused: '#a39aa6', off: '#a39aa6' };
export const glyphs = document.createElement('canvas'); let glyphKey = '';
export function drawMirror() {
  if (mirrorBox.classList.contains('hidden') || !S.cam || video.readyState < 2 || document.hidden || S.state === 'camBusy' || S.meeting || !Q.p.mirror || A.widget) return;
  sctx.save(); sctx.scale(-1, 1);
  sctx.drawImage(video, -small.width, 0, small.width, small.height);
  sctx.restore();
  const d = sctx.getImageData(0, 0, small.width, small.height).data;
  mctx.fillStyle = '#050407'; mctx.fillRect(0, 0, mirror.width, mirror.height);
  const cw = mirror.width / small.width, ch = mirror.height / small.height;
  const col = STATE_COL[S.paused ? 'paused' : S.state] || '#fff';
  if (col !== edgeCol) { edgeCol = col; mirrorBox.style.setProperty('--edge', col); }      // the frame takes the status colour
  const gw = Math.ceil(cw), gh = Math.ceil(ch);
  if (glyphKey !== col + gw + 'x' + gh) {                    // glyph atlas: drawImage per cell is far cheaper than fillText
    glyphKey = col + gw + 'x' + gh;
    glyphs.width = gw * RAMP.length; glyphs.height = gh;
    const g = glyphs.getContext('2d');
    g.font = `bold ${Math.round(ch * 1.05)}px ui-monospace, monospace`; g.textBaseline = 'top'; g.fillStyle = col;
    for (let k = 0; k < RAMP.length; k++) if (RAMP[k] !== ' ') g.fillText(RAMP[k], k * gw, 0);
  }
  let lo = 255, hi = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const span = Math.max(30, hi - lo);
  for (let y = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++) {
      const i = (y * small.width + x) * 4;
      const v = ((d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) - lo) / span;
      const k = Math.min(RAMP.length - 1, Math.floor(v * RAMP.length));
      if (RAMP[k] !== ' ') mctx.drawImage(glyphs, k * gw, 0, gw, gh, x * cw, y * ch, gw, gh);
    }
  }
}

// Words that did not fit on a petal (or that you could not read yet) are listed under the flower on the bloom screen.
let legendKey = '', wordsShown = false;
function showLegend(words) {
  const key = (words || []).join('\u0001');
  if (key === legendKey) return;
  legendKey = key;
  const el = $('#bloomLegend'); if (!el) return;
  el.textContent = key ? words.join('  ·  ') : '';
  el.classList.toggle('hidden', !key);
  legendHook.fn?.();
}

// ---------- main loop (drawing only; session logic runs in tick()) ----------
// Only wakes when a redraw is due (a timer, then one animation frame), at the rate of the quality tier; nothing is drawn
// when the page is hidden, when the pop-out widget is what you are looking at, or on data screens (backdrop only).
function setWords(on) { if (on !== wordsShown) { wordsShown = on; wbg.style.display = on ? '' : 'none'; } }

let last = performance.now();
let mirrorAt = 0, drawAt = 0, bgClean = false, timer = 0, raf = 0, drawnKey = '', drawnFlower = null;
const WORDS_MS = [125, 125, 170, 250, 500];                   // how often the word labels are redrawn (per tier)
const TYPING = new Set(['recall', 'reflect', 'wrapup']);       // you are typing: keep the page free
const NAP = 250;                                               // longest sleep: a screen / status change shows within this
function wake(ms) {
  clearTimeout(timer); cancelAnimationFrame(raf);
  timer = setTimeout(() => { raf = requestAnimationFrame(frame); }, Math.max(0, ms - 12));
}
export function startLoop() { wake(0); }
const redrawNow = () => { bgClean = false; drawAt = 0; wordsAt = 0; wake(0); };
addEventListener('resize', redrawNow);
document.addEventListener('visibilitychange', redrawNow);
addEventListener('focus', redrawNow);
Q.onChange(() => { box = { x: 0, y: 0, w: 0, h: 0 }; redrawNow(); });
// garden flowers scrolled into view get drawn at the next wake-up, however slow the tier's frame rate is
addEventListener('scroll', () => { if (A.screen === 'garden') drawAt = 0; }, { passive: true, capture: true });

const blooming = () => A.screen === 'bloom' && scene.bloom < 1;
function fps(inSession) {
  const p = Q.p;
  if (p.still && blooming()) return 6;                        // the one moment worth animating even on a potato
  let f = inSession ? (S.kind === 'work' ? Math.min(12, p.fps) : p.fps) : p.homeFps;
  if (A.screen === 'garden') f = Math.min(f, 15);
  if (TYPING.has(A.screen)) f = Math.min(f, 10);
  if (REDUCED) f = Math.min(f, 8);
  if (inSession && A.widget) f = Math.min(f, 4);
  return f;
}
// Runs when a redraw may be due. A sleeping loop costs one timer; an animation frame is only requested to draw.
function frame(now) {
  if (document.hidden) { last = now; wake(1000); return; }    // nothing to draw: save CPU/battery
  const inSession = A.screen === 'session' && S.active;
  if (inSession && A.widget && !document.hasFocus()) { last = now; wake(500); return; }   // the widget is the view
  const animating = scene.dim > 0.01 || A.screen === 'garden';
  if (!animating) {                                           // Today / compare / hidden flower: draw the backdrop once
    if (!bgClean) { ctx.clearRect(0, 0, view.W, view.H); setWords(false); bgClean = true; }
    last = now; wake(NAP); return;
  }
  bgClean = false;
  const gapMs = 1000 / fps(inSession);
  const key = A.screen + (inSession ? (S.paused ? 'p' : S.state + S.phase) : '');
  const changed = key !== drawnKey || scene.flower !== drawnFlower;
  if (!changed && now - drawAt < gapMs - 8) { wake(Math.min(NAP, gapMs - (now - drawAt))); return; }
  drawAt = now; drawnKey = key; drawnFlower = scene.flower;
  if (changed) wordsAt = 0;
  const t0 = performance.now();
  draw(now, inSession);
  const took = performance.now() - t0;
  Q.noteDraw(took, gapMs);
  wake(Math.min(NAP, gapMs - took));
}

function draw(now, inSession) {
  const dt = Math.min(Q.p.still ? 2 : 0.5, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (inSession) {
    if (now - mirrorAt > 250) { drawMirror(); mirrorAt = now; }   // ASCII mirror ~4 fps
    scene.growth += (growthNow() - scene.growth) * Math.min(1, dt * 2);
    const healthy = S.paused || S.phase === 'break' || GOOD.has(S.state) || NEUTRAL.has(S.state);
    scene.health += ((healthy ? 1 : 0.15) - scene.health) * Math.min(1, dt * 1.5);
  } else if (A.screen === 'bloom') {
    if (scene.targetGrowth != null) scene.growth += (scene.targetGrowth - scene.growth) * Math.min(1, dt * 1.2);
    if (Math.abs(scene.growth - (scene.targetGrowth ?? scene.growth)) < 0.05) scene.bloom = Math.min(1, scene.bloom + dt * 0.35);
  }
  scene.wilt += (scene.targetWilt - scene.wilt) * Math.min(1, dt * 1.2);

  if (scene.dim > 0.01) {
    const cx = scene.cx(), baseY = scene.baseY();
    const sc = inSession ? scene.scale * (1 + 0.3 * (1 - clamp(seedGrowth(scene.growth) / 0.5))) : scene.scale;
    const SS = Math.min(view.W, view.H * 0.9) * 0.85 * scene.scale;                      // the flower's size at full growth here
    const wide = A.screen === 'bloom' ? 1.05 : 0.62, tall = A.screen === 'bloom' ? 1.2 : 0.98;   // the bloom screen also has words around it
    const x0 = Math.max(0, Math.floor(cx - wide * SS)), x1 = Math.min(view.W, Math.ceil(cx + wide * SS));
    const y0 = Math.max(0, Math.floor(baseY - tall * SS)), y1 = Math.min(view.H, Math.ceil(baseY + 0.04 * SS));
    applyBox(x0, y0, Math.max(2, x1 - x0), Math.max(2, y1 - y0));
    ctx.clearRect(0, 0, view.W, view.H);                              // (the transform maps window coordinates onto the box)
    const showWords = (A.screen === 'bloom' || A.screen === 'home') && scene.flower.words.length > 0 && scene.bloom > 0;
    setWords(showWords);
    const labels = !showWords || !wordsAt || (!Q.p.still && now - wordsAt >= WORDS_MS[Q.tier] - 6) || (A.screen === 'bloom' && scene.bloom < 1);
    if (showWords && labels) { wordsAt = now; wctx.clearRect(0, 0, view.W, view.H); wctx.globalAlpha = scene.dim; }
    ctx.globalAlpha = scene.dim;
    scene.flower.draw(ctx, view.W, view.H, t, {
      growth: inSession ? seedGrowth(scene.growth) : scene.growth, health: scene.health, bloomWords: scene.bloom, wilt: scene.wilt,
      scale: sc, cx, baseY, spin: !REDUCED && !Q.p.still, twinkle: !REDUCED && Q.p.twinkle, textCtx: showWords ? wctx : null, labels, quality: Q.p,
      bounds: { x0: box.x + 6, y0: Math.max(box.y, 64) + 4, x1: box.x + box.w - 6, y1: Math.min(box.y + box.h, baseY) - 4 },
    });
    ctx.globalAlpha = 1;
    if (A.screen === 'bloom') showLegend(scene.flower.hidden);
  } else { ctx.clearRect(0, 0, view.W, view.H); setWords(false); }

  // garden mini flowers
  if (A.screen === 'garden') {
    for (const g of A.gardenFlowers) {
      const c = g.canvas; if (!c) continue;
      const r = c.getBoundingClientRect();
      if (r.bottom < 0 || r.top > view.H) continue;
      const cc = c.getContext('2d');
      cc.clearRect(0, 0, c.width, c.height);
      cc.globalAlpha = g.alpha ?? 1;
      g.f.draw(cc, c.width, c.height, t + g.s.seed, { bloom: false, growth: Math.max(0.55, g.s.growth), health: 1, wilt: g.wilt, scale: g.ghost ? 1.2 : 1.45, baseY: c.height * 1.02, spin: !REDUCED && !Q.p.still, twinkle: !REDUCED && Q.p.twinkle, quality: Q.p });
      cc.globalAlpha = 1;
    }
  }
}
