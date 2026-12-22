// Time-simulation helpers for tests/sim-*.cjs: Date.now is shifted by window.__off and __ff.tick() is called in 2.5 s steps (needs ?debug).
const { chromium } = require('playwright');
const CLIPS = process.env.CLIP_DIR || '/tmp/claude-0/s/524319005839/scratchpad/face';
exports.OUT = (process.env.OUT_DIR || require('os').tmpdir()) + '/';
exports.URL = (process.env.BASE_URL || 'http://localhost:5182').replace(/\/$/, '') + '/?debug';
exports.launch = async (vid = 'face.y4m', baseIso = '2026-12-21T08:55:00', storageState) => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+CLIPS+'/'+vid,'--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ ...(storageState ? { storageState } : {}), viewport: { width: 1440, height: 900 }, permissions: ['camera','notifications'], acceptDownloads: true });
  await ctx.addInitScript((base) => {
    const R = Date; const t0 = new R(base).getTime(); window.__off = sessionStorage.getItem('__off') !== null ? +sessionStorage.getItem('__off') : (t0 - R.now()); setInterval(()=>sessionStorage.setItem('__off', window.__off), 100);
    window.__R = R;
    class DD extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + window.__off); } static now() { return R.now() + window.__off; } }
    window.Date = DD;
    localStorage.setItem('ff.onboardDone', '1');   // skip the first-run tutorial
    window.__notifs = [];
    window.Notification = class { static permission = 'granted'; static requestPermission = async () => 'granted'; constructor(t, o) { window.__notifs.push({ at: new DD().toTimeString().slice(0,8), t, b: o && o.body, tag: o && o.tag }); } close() {} };
    document.hasFocus = () => false;
    window.__titles = []; 
  }, baseIso);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type()==='warning') errs.push(m.type()+': ' + m.text().slice(0, 200)); });
  page.on('dialog', d => d.accept());
  return { browser, ctx, page, errs };
};
// advance simulated time by sec, in 2.5 s ticks (stays under GAP_MS = 3 s so it's not a gap); optional per-step hook
exports.adv = async (page, sec) => page.evaluate(async (sec) => {
  let left = sec;
  while (left > 0) { const s = Math.min(2.5, left); window.__off += s * 1000; left -= s; __ff.tick(); if (left % 60 < 2.5) await new Promise(r => setTimeout(r, 0)); }
}, sec);
exports.jump = async (page, sec) => page.evaluate((sec) => { window.__off += sec * 1000; }, sec); // one-shot jump (sleep gap)
exports.now = (page) => page.evaluate(() => new Date().toTimeString().slice(0, 8));
exports.snap = async (page, name) => page.screenshot({ path: exports.OUT + name + '.png' });
exports.info = (page) => page.evaluate(() => ({ title: document.title, fav: (document.querySelector('link[rel~=icon]')||{}).href?.slice(-12), clock: document.querySelector('#clock')?.textContent, phase: document.querySelector('#phase')?.textContent, status: document.querySelector('#status')?.innerText, focused: document.querySelector('#focusedTxt')?.textContent, score: document.querySelector('#scoreTxt')?.textContent, grown: document.querySelector('#growTxt')?.textContent, S: window.__ff.S.active ? { state: window.__ff.S.state, focused: Math.round(window.__ff.S.focused), total: Math.round(window.__ff.S.total), meeting: Math.round(window.__ff.S.meetingSec), lunch: Math.round(window.__ff.S.lunchSec), gap: Math.round(window.__ff.S.gapSec), unknown: Math.round(window.__ff.S.unknown||0), dist: window.__ff.S.dist, phase: window.__ff.S.phase } : null }));
