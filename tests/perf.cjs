// Repeatable performance benchmark for Focus Flower (Playwright + CDP). Run against the PRODUCTION preview build:
//   npx vite build && npx vite preview --port 5190 &   BASE_URL=http://localhost:5190 npm run perf
// Env: SCEN=home,timer,camera,hidden,widget,load  RATES=1,4,6  BUSY=0,4  DUR=15 (seconds measured)  OUT=file.jsonl
//      CELLS=6:4,1:0 (rate:busy pairs instead of RATES x BUSY)
//      FACE_Y4M=/path/face.y4m  PERF_TAG=before
// Each run = a fresh browser. "busy" tabs = other pages (own site, own process) burning CPU + animating, in the same browser.
// CPU throttling (CDP) applies to the app page only, like a slow machine would slow everything; busy tabs run at full speed.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = (process.env.BASE_URL || 'http://localhost:5190').replace(/\/$/, '');
const FACE = process.env.FACE_Y4M || '/tmp/claude-0/s/524319005839/scratchpad/face/face.y4m';
const SCEN = (process.env.SCEN || 'home,timer,camera,hidden,widget,hiddencam,widgetcam').split(',');
const RATES = (process.env.RATES || '1,4,6').split(',').map(Number);
const BUSY = (process.env.BUSY || '0,4').split(',').map(Number);
const DUR = +(process.env.DUR || 15);
const OUT = process.env.OUT;
const TAG = process.env.PERF_TAG || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// total user+system CPU seconds of all chromium processes
function procs() {
  let tot = 0;
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const cmd = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8'); if (!/chrom|headless/i.test(cmd)) continue;
      const f = fs.readFileSync(`/proc/${d}/stat`, 'utf8').split(') ')[1].split(' ');
      tot += +f[11] + +f[12];
    } catch { /* process gone */ }
  }
  return tot / 100;
}
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1); };

const BUSY_HTML = `<!doctype html><style>@keyframes s{to{transform:rotate(360deg)}}.b{width:240px;height:240px;margin:20px;background:linear-gradient(red,blue);animation:s 2s linear infinite;filter:blur(6px)}</style><div class=b></div>
<script>setInterval(()=>{const t=performance.now();while(performance.now()-t<18);},36);(function f(){const t=performance.now();while(performance.now()-t<4);requestAnimationFrame(f)})()</script>`;

const INIT = () => {
  window.Notification = class { static permission = 'granted'; static requestPermission = async () => 'granted'; constructor() {} close() {} };
  localStorage.getItem('ff.tipWidgetSeen') || localStorage.setItem('ff.tipWidgetSeen', '1');
  localStorage.getItem('ff.onboardDone') || localStorage.setItem('ff.onboardDone', '1');
  if (!location.hostname.startsWith('busy')) {
    window.__pf = { long: [], rafs: [] };
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__pf.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch { /* unsupported */ }
    // headless Chromium never reports a tab as hidden, so "hidden" is emulated: document.hidden / visibilityState + the event
    let hid = false; Object.defineProperty(document, 'hidden', { get: () => hid, configurable: true }); Object.defineProperty(document, 'visibilityState', { get: () => (hid ? 'hidden' : 'visible'), configurable: true });
    window.__setHidden = (v) => { hid = v; document.dispatchEvent(new Event('visibilitychange')); };
    window.__rafOn = (ms) => new Promise((res) => { const a = []; const t0 = performance.now(); (function f(t) { a.push(t); if (t - t0 < ms) requestAnimationFrame(f); else res(a); })(t0); });
    window.__latency = (n) => new Promise((res) => {
      const btn = document.querySelector('#pauseBtn'); const out = []; let t0 = 0;
      btn.addEventListener('pointerdown', (e) => { t0 = e.timeStamp; }, true);
      new MutationObserver(() => { if (t0) { out.push(performance.now() - t0); t0 = 0; } }).observe(btn, { attributes: true, subtree: true, childList: true });
      window.__latOut = out; res(true);
    });
  }
};

async function run(scen, rate, busyN) {
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + FACE, '--enable-unsafe-swiftshader'];
  const browser = await chromium.launch({ args });
  const res = { tag: TAG, scen, rate, busy: busyN }; let ctx0;
  try {
    const ctx = ctx0 = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['camera'] });
    await ctx.addInitScript(INIT);
    await ctx.route('http://busy*.test/**', (r) => r.fulfill({ contentType: 'text/html', body: BUSY_HTML }));
    const busyPages = [];
    for (let i = 0; i < busyN; i++) { const p = await ctx.newPage(); await p.goto(`http://busy${i}.test/`).catch(() => {}); busyPages.push(p); }
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load/.test(m.text())) errs.push(m.text().slice(0, 120)); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Performance.enable');
    if (rate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await page.goto(BASE + '/?debug'); await sleep(1500);
    await page.bringToFront();
    const home = scen === 'home';
    const cam = /camera|cam$/.test(scen), hid = scen.startsWith('hidden'), wid = scen.startsWith('widget');
    if (!home) {
      await page.fill('#topic', 'Perf test');
      if (!cam) await page.click('#setup .camChoice [data-v=timer]');
      await page.click('#setup button[type=submit]');
      if (cam) {
        for (let i = 0; i < 150; i++) { if ((await page.evaluate(() => __ff.S.state)) === 'focused') break; await sleep(1000); }
        res.camState = await page.evaluate(() => __ff.S.state);
      }
      await sleep(1500);
    }
    if (wid) {
      await page.click('#popBtn').catch(() => {}); await sleep(2500);
      res.widgetOpen = await page.evaluate(() => !!__ff.widget);
    }
    if (hid) {
      await page.evaluate(() => window.__setHidden(true)); await sleep(500);
      res.hiddenFlag = await page.evaluate(() => document.hidden);
    }
    await sleep(6000);                                       // settle
    // ---- CPU window (no rAF sampler running) ----
    const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const bm0 = await Promise.all(busyPages.map(async (p) => { const c = await ctx.newCDPSession(p); await c.send('Performance.enable'); return { c, v: (await c.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value }; }));
    const lt0 = await page.evaluate(() => performance.now());
    const p0 = procs(), t0 = Date.now();
    await sleep(DUR * 1000);
    const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const p1 = procs(), sec = (Date.now() - t0) / 1000;
    let busyCpu = 0; for (const b of bm0) busyCpu += (await b.c.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value - b.v;
    res.mainPct = +(((m1.TaskDuration - m0.TaskDuration) / sec) * 100).toFixed(1);
    res.scriptPct = +(((m1.ScriptDuration - m0.ScriptDuration) / sec) * 100).toFixed(1);
    res.layoutPct = +(((m1.LayoutDuration - m0.LayoutDuration + m1.RecalcStyleDuration - m0.RecalcStyleDuration) / sec) * 100).toFixed(1);
    res.chromeCpuPct = +(Math.max(0, ((p1 - p0) - busyCpu) / sec) * 100).toFixed(0);     // all chromium processes minus the busy tabs' main threads (~)
    res.heapMB = +(m1.JSHeapUsedSize / 1048576).toFixed(1);
    const long = await page.evaluate((from) => window.__pf.long.filter((l) => l[0] >= from).map((l) => l[1]), lt0);
    res.long = long.length; res.longMax = long.length ? Math.round(Math.max(...long)) : 0;
    // ---- frame times (rAF intervals) of the page the user sees ----
    const target = wid ? ctx.pages().find((p) => p !== page && !busyPages.includes(p)) : page;
    if (!hid && target) {
      const ts = await target.evaluate(() => (window.__rafOn || (() => Promise.resolve([])))(6000)).catch(() => []);
      const d = []; for (let i = 1; i < ts.length; i++) d.push(ts[i] - ts[i - 1]);
      res.frameP50 = pct(d, 0.5); res.frameP95 = pct(d, 0.95); res.dropPct = d.length ? +((d.filter((x) => x > 25).length / d.length) * 100).toFixed(0) : null; res.frames = d.length;
    }
    // ---- input latency: real (CDP) clicks on Pause ----
    if (!home && !hid) {
      await page.bringToFront();
      await page.evaluate(() => window.__latency());
      const box = await page.locator('#pauseBtn').boundingBox();
      for (let i = 0; i < 6; i++) {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x + box.width / 2, y: box.y + box.height / 2, button: 'left', clickCount: 1 });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + box.width / 2, y: box.y + box.height / 2, button: 'left', clickCount: 1 });
        await sleep(700);
      }
      const lat = await page.evaluate(() => window.__latOut);
      res.latP50 = pct(lat, 0.5); res.latMax = lat.length ? +Math.max(...lat).toFixed(0) : null; res.latN = lat.length;
      if (await page.evaluate(() => __ff.S.paused)) await page.click('#pauseBtn');
    }
    res.state = home ? 'home' : await page.evaluate(() => __ff.S.state);
    res.errs = errs.length ? errs.slice(0, 3) : undefined;
    res.tier = await page.evaluate(() => window.__ff?.quality?.tier).catch(() => undefined);
  } catch (e) { try { await (ctx0 || browser.contexts()[0]).pages().at(-1).screenshot({ path: process.env.FAILSHOT || '/tmp/fail.png' }); } catch {} res.fail = String(e.message || e).split('\n')[0]; }
  await browser.close().catch(() => {});
  return res;
}

// First-load / repeat-visit timings under 6x CPU + slow 3G. Preview build only (service worker).
async function loadRun() {
  const out = [];
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => { localStorage.setItem('ff.onboardDone', '1'); localStorage.setItem('ff.tipWidgetSeen', '1'); window.__long = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true }); } catch { /* */ } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  const visit = async (label, net) => {
    const reqs = [];
    const onResp = (r) => reqs.push(r.url());
    page.on('response', onResp);
    if (net) await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 });
    else await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const t0 = Date.now();
    await page.goto(BASE + '/?debug', { waitUntil: 'commit' });
    await page.waitForSelector('#topic', { state: 'visible', timeout: 120000 });
    const tUi = Date.now() - t0;
    await sleep(3000);
    const m = await page.evaluate(() => ({ fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0), long: window.__long.map((l) => [Math.round(l[0]), Math.round(l[1])]), scripts: performance.getEntriesByType('resource').filter((e) => /\.js/.test(e.name)).map((e) => [e.name.split('/').pop(), Math.round(e.encodedBodySize / 1024)]) }));
    const lastLong = m.long.length ? Math.max(...m.long.map((l) => l[0] + l[1])) : 0;
    page.off('response', onResp);
    out.push({ scen: 'load', label, fcp: m.fcp, uiVisibleMs: tUi, tti: Math.round(Math.max(m.fcp, lastLong)), longMax: m.long.length ? Math.max(...m.long.map((l) => l[1])) : 0, jsKB: m.scripts.reduce((a, b) => a + b[1], 0), vision: m.scripts.some((s) => /vision|tasks-vision|tfjs|coco/i.test(s[0]) && s[1] > 300), kbTransferred: undefined, scripts: m.scripts.filter((s) => s[1] > 100).map((s) => s.join(':')).join(' ') });
  };
  await visit('first load (6x cpu + slow 3G)', true);
  await page.evaluate(() => navigator.serviceWorker?.ready).catch(() => {});
  await sleep(4000);
  await visit('repeat visit (SW, 6x cpu)', false);
  await browser.close();
  return out;
}

(async () => {
  const rows = [];
  const emit = (r) => { rows.push(r); console.log(JSON.stringify(r)); if (OUT) fs.appendFileSync(OUT, JSON.stringify(r) + '\n'); };
  if (SCEN.includes('load')) for (const r of await loadRun()) emit({ tag: TAG, ...r });
  const cells = process.env.CELLS ? process.env.CELLS.split(',').map((c) => c.split(':').map(Number)) : BUSY.flatMap((b) => RATES.map((r) => [r, b]));   // CELLS="6:4,1:0" = rate:busy pairs
  for (const [rate, b] of cells) for (const s of SCEN) { if (s !== 'load') emit(await run(s, rate, b)); }
  console.log('\nscen     rate busy | main% script% chrome% | long(max) | frame p50/p95 drop% | lat p50/max | heapMB');
  for (const r of rows) if (r.scen !== 'load') console.log(`${r.scen.padEnd(8)} ${String(r.rate).padStart(2)}x  ${r.busy}    | ${r.mainPct}  ${r.scriptPct}  ${r.chromeCpuPct} | ${r.long}(${r.longMax}) | ${r.frameP50}/${r.frameP95} ${r.dropPct} | ${r.latP50}/${r.latMax} | ${r.heapMB} ${r.fail || ''}`);
})();
