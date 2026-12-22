// Adaptive quality: one "tier" (Ultra .. Potato) decides how much drawing and detecting the app does.
// The tier starts from the hardware (cores / memory) and a short micro-benchmark, then follows what actually happens on this
// machine: it drops quickly when drawing gets expensive or the main thread stalls, and climbs back slowly (hysteresis).
// No app imports here (state.js imports this file).

export const TIERS = ['Ultra', 'High', 'Medium', 'Low', 'Potato'];
// density: particle multiplier; fps / homeFps: flower redraws per second in a session / elsewhere; widgetFps: pop-out widget;
// scale: flower canvas resolution; size: particle size multiplier (fewer but bigger on weak machines);
// detGap: ms between camera checks; frame: width of the frame handed to the model; cam: camera capture size;
// fx: backdrop blur; anim: CSS transitions; still: the flower does not turn, it is a picture redrawn every couple of seconds.
export const PROFILES = [
  { density: 1.15, fps: 24, homeFps: 30, widgetFps: 20, scale: 0.6, size: 1, halo: true, motes: true, twinkle: true, mirror: true, detGap: 200, frame: 320, cam: [640, 480], phone: true, fx: true, anim: true, still: false },
  { density: 1, fps: 15, homeFps: 24, widgetFps: 12, scale: 0.5, size: 1, halo: true, motes: true, twinkle: true, mirror: true, detGap: 250, frame: 320, cam: [640, 480], phone: true, fx: true, anim: true, still: false },
  { density: 0.75, fps: 10, homeFps: 15, widgetFps: 8, scale: 0.45, size: 1.15, halo: true, motes: true, twinkle: true, mirror: true, detGap: 350, frame: 240, cam: [640, 480], phone: true, fx: true, anim: true, still: false },
  { density: 0.5, fps: 7, homeFps: 8, widgetFps: 5, scale: 0.4, size: 1.4, halo: false, motes: false, twinkle: true, mirror: false, detGap: 600, frame: 160, cam: [320, 240], phone: false, fx: false, anim: false, still: false },
  { density: 0.3, fps: 0.5, homeFps: 0.1, widgetFps: 0.5, scale: 0.34, size: 1.8, halo: false, motes: false, twinkle: false, mirror: false, detGap: 900, frame: 160, cam: [320, 240], phone: false, fx: false, anim: false, still: true },
];
// the "Performance" setting
export const MODES = { auto: 'Auto', high: 'High', balanced: 'Balanced', saver: 'Battery saver (potato)' };
const FIXED = { high: 1, balanced: 2, saver: 4 };

const listeners = new Set();
export const Q = {
  mode: 'auto', auto: 2, ceil: 0, tier: 2, p: PROFILES[2], battery: false, reduced: false, bench: null, forced: null,
  get name() { return TIERS[this.tier]; },
  onChange(fn) { listeners.add(fn); },
  force(t) { this.forced = t; apply(); },                  // tests / screenshots
  setMode(m) { this.mode = MODES[m] ? m : 'auto'; apply(); },
  // recent main-thread stalls stretch the gap between camera checks (up to 3x)
  detGap() { const n = recentLong(performance.now()); return this.p.detGap * Math.min(3, 1 + n * 0.4); },
  noteDraw,
};

function apply() {
  let t = Q.mode === 'auto' ? Q.auto + (Q.battery ? 1 : 0) : FIXED[Q.mode];
  if (Q.reduced) t = Math.max(t, 2);
  if (Q.forced != null) t = Q.forced;
  t = Math.max(0, Math.min(PROFILES.length - 1, t));
  const changed = t !== Q.tier;
  Q.tier = t; Q.p = PROFILES[t];
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  if (root) { root.classList.toggle('nofx', !Q.p.fx); root.classList.toggle('noanim', !Q.p.anim); root.dataset.tier = TIERS[t].toLowerCase(); }
  if (changed) for (const fn of listeners) fn(Q);
}

// ----- first guess: hardware + micro-benchmark -----
function hardwareTier() {
  const cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 8;   // deviceMemory is Chromium only
  if (cores <= 2 || mem <= 2) return 3;
  if (cores <= 4 || mem <= 4) return 2;
  return cores >= 8 && mem >= 8 ? 0 : 1;
}
// One slice does a fixed amount of "flower-like" work (maths + small canvas fills); returns how long it took.
function slice(ctx) {
  const t0 = performance.now();
  let x = 0;
  for (let i = 0; i < 4000; i++) {
    x += Math.sin(i) * Math.cos(x);
    ctx.fillStyle = i & 1 ? 'rgba(255,92,138,0.5)' : 'rgba(255,196,120,0.5)';
    ctx.fillRect((i * 7) % 256, (i * 13) % 256, 2, 2);
  }
  ctx.getImageData(0, 0, 1, 1);                              // flush: count the raster work too
  return performance.now() - t0;
}
// ms per slice -> tier. Measured here: ~5 ms on a modern desktop core, ~6x that under 6x CPU throttling.
export const benchTier = (ms) => (ms < 6 ? 0 : ms < 10 ? 1 : ms < 18 ? 2 : ms < 30 ? 3 : 4);

function benchmark(done) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) { done(); return; }
  const times = [];
  const step = () => {
    times.push(slice(ctx));
    if (times.length < 5) { setTimeout(step, 30); return; }
    times.sort((a, b) => a - b);
    Q.bench = +times[1].toFixed(1);                           // second-best: ignores warm-up and one-off interruptions
    Q.auto = Q.ceil = Math.max(hardwareTier(), benchTier(Q.bench));
    apply(); done();
  };
  // after the page has loaded and painted: measuring must not delay the first screen
  const go = () => setTimeout(step, 200);
  if (document.readyState === 'complete') go(); else addEventListener('load', go, { once: true });
}

// ----- following what really happens -----
const longs = [];                                             // end times of long tasks
const recentLong = (now) => { while (longs.length && longs[0] < now - 10000) longs.shift(); return longs.length; };
let draws = [], budget = 66, lastChange = 0, quietSince = 0, blockUpUntil = 0;
// called by the flower loop: how long a redraw took and how long there is until the next one
function noteDraw(ms, gap) { if (draws.length < 120) draws.push(ms); budget = gap; }

function evaluate() {
  const now = performance.now();
  if (Q.mode !== 'auto' || document.hidden) { draws = []; quietSince = now; return; }
  const n = recentLong(now);
  draws.sort((a, b) => a - b);
  const p90 = draws.length >= 5 ? draws[Math.floor(draws.length * 0.9)] : 0;
  draws = [];
  const heavy = p90 > Math.min(25, budget * 0.35) || n >= 4;
  if (heavy && now - lastChange > 6000) {
    if (Q.auto < PROFILES.length - 1) { Q.auto += p90 > 50 ? 2 : 1; Q.auto = Math.min(Q.auto, PROFILES.length - 1); lastChange = now; blockUpUntil = now + 120000; longs.length = 0; apply(); }
    quietSince = now;
  } else if (heavy || p90 > budget * 0.12 || n > 0) quietSince = now;
  else if (Q.auto > Q.ceil && now - quietSince > 60000 && now > blockUpUntil) { Q.auto--; lastChange = quietSince = now; apply(); }
}

let booted = null;
// Resolves once this machine has been measured (a few hundred ms), so the first flower is drawn at the right level, once.
export function bootQuality() {
  if (booted) return booted;
  let done;
  booted = new Promise((r) => { done = r; });
  const rm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  Q.reduced = !!rm?.matches;
  rm?.addEventListener?.('change', (e) => { Q.reduced = e.matches; apply(); });
  Q.auto = Q.ceil = hardwareTier();
  apply();
  benchmark(done);
  try {
    new PerformanceObserver((list) => { if (document.hidden) return; for (const e of list.getEntries()) if (e.duration > 80) longs.push(e.startTime + e.duration); })
      .observe({ entryTypes: ['longtask'] });
  } catch { /* not supported */ }
  setInterval(evaluate, 4000);
  navigator.getBattery?.().then((b) => {
    const check = () => { Q.battery = !b.charging && b.level < 0.2; apply(); };
    b.addEventListener('levelchange', check); b.addEventListener('chargingchange', check); check();
  }).catch(() => {});
  return booted;
}
