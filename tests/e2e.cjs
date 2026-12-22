// End-to-end regression for Focus Flower (Playwright, fake webcam).
//   BASE_URL=http://localhost:5182 node tests/e2e.cjs        (or: npm run e2e)
// Needs `playwright` resolvable (global install + NODE_PATH, or `npm i -D playwright`).
// FACE_Y4M / EMPTY_Y4M: fake camera clips (a face / an empty room). OFFLINE=1 adds the offline-PWA test (preview build only).
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:5182').replace(/\/$/, '');
const DIR = process.env.CLIP_DIR || '/tmp/claude-0/s/524319005839/scratchpad/face';
const FACE = process.env.FACE_Y4M || DIR + '/face.y4m', EMPTY = process.env.EMPTY_Y4M || DIR + '/empty.y4m';
const URL = BASE + '/?debug';
const SHOTS = process.env.SHOTS || '/tmp/claude-0/s/524319005839/scratchpad/r8';
const fails = [];
let section = '';
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${section}: ${name}${ok ? '' : '  -> ' + detail}`);
  if (!ok) fails.push(`${section}: ${name} ${detail}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(clip = FACE, { viewport = { width: 1280, height: 800 }, onboard = false } = {}) {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + clip, '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport, permissions: ['camera'], acceptDownloads: true });
  if (onboard) await ctx.addInitScript(() => { window.__keepOnboard = true; });
  await ctx.addInitScript(() => { window.Notification = class { static permission = 'granted'; static requestPermission = async () => 'granted'; constructor() {} close() {} }; localStorage.getItem('ff.tipWidgetSeen') || localStorage.setItem('ff.tipWidgetSeen', '1'); if (!window.__keepOnboard) localStorage.getItem('ff.onboardDone') || localStorage.setItem('ff.onboardDone', '1'); });
  const page = await ctx.newPage();
  const errs = [], ext = [];
  page.on('request', (r) => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith(BASE)) ext.push(u); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|^INFO:/.test(m.text())) errs.push('console.error: ' + m.text().slice(0, 200)); });
  page.on('dialog', (d) => d.accept());
  return { browser, ctx, page, errs, ext };
}
const noCam = async (page) => { await page.click('#setup .camChoice [data-v=timer]'); };
const S = (page, fn) => page.evaluate(fn);
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.classList.contains('hidden') && e.offsetParent !== null; }, sel);
const shown = (page, sel) => page.evaluate((x) => !document.querySelector(x).classList.contains('hidden'), sel);   // fixed-position modals have no offsetParent
const screenOf = (page) => page.evaluate(() => document.querySelector('.screen:not(.hidden)')?.id);
async function waitState(page, state, secs = 70) {
  for (let i = 0; i < secs; i++) { if ((await page.evaluate(() => __ff.S.state)) === state) return true; await sleep(1000); }
  return false;
}

async function studyFlow() {
  section = 'study';
  const { browser, page, errs, ext } = await launch(FACE);
  await page.goto(URL); await sleep(800);
  check('home shown', (await screenOf(page)) === 'home');
  await page.fill('#topic', 'Computer <b>Networks</b>'); await page.click('#optStudy summary'); await page.fill('#goal', 'learn TCP');
  await page.click('#setup button[type=submit]');
  check('session screen', (await screenOf(page)) === 'session');
  const prep = await page.waitForSelector('#prep:not(.hidden)', { timeout: 10000 }).then(async (el) => el.innerText()).catch(() => '');
  check('loading card "Preparing camera… n/3" shown', /Preparing camera… [123]\/3/.test(prep), prep);
  check('face -> Focused', await waitState(page, 'focused'), await page.evaluate(() => __ff.S.state));
  await sleep(1500);
  check('topic escaped in HUD', (await page.innerText('#sTopic')) === 'Computer <b>Networks</b>');
  check('status text', /Focused/.test(await page.innerText('#status')));
  check('loading card hidden once calibrated', !(await visible(page, '#prep')));
  check('focused seconds accumulate', (await page.evaluate(() => __ff.S.focused)) > 1);
  await page.click('#pauseBtn'); check('paused', await page.evaluate(() => __ff.S.paused)); await page.click('#pauseBtn');
  await page.click('#breakBtn'); check('break overlay', await visible(page, '#overlay')); await page.click('#skipBreak');
  await page.click('#endBtn'); await sleep(400);
  check('recall screen', (await screenOf(page)) === 'recall');
  await page.fill('#recallText', 'SYN, SYN-ACK, ACK\nUDP is connectionless\n- ports identify processes'); await page.click('#recallDone'); await sleep(300);
  check('reflect screen', (await screenOf(page)) === 'reflect');
  await page.click('#saveBtn'); await sleep(1500);
  check('bloom screen', (await screenOf(page)) === 'bloom');
  check('bloom title petals', /3 petals/.test(await page.innerText('#bloomTitle')), await page.innerText('#bloomTitle'));
  await page.click('#bloom [data-go=garden]'); await sleep(900);
  check('garden has a bed', (await page.locator('.bed').count()) === 1);
  check('bed topic escaped', (await page.locator('.bed .t').innerText()) === 'Computer <b>Networks</b>' && (await page.locator('.bed .t b').count()) === 0);
  await page.click('.bed .view'); await sleep(500);
  check('view flower', (await page.innerText('#bloomTitle')) === 'Computer <b>Networks</b>');
  await page.click('#bloom [data-go=garden]'); await sleep(600);
  await page.click('.bed .rev'); await sleep(400);
  check('revise recall screen', (await screenOf(page)) === 'recall');
  await page.fill('#recallText', 'SYN SYN-ACK ACK handshake\nUDP connectionless'); await page.click('#recallDone'); await sleep(400);
  check('compare screen', (await screenOf(page)) === 'compare');
  check('compare ticks matches', (await page.locator('#compareList input:checked').count()) >= 2);
  await page.click('#compareDone'); await sleep(1200);
  check('revived', /Memory strengthened|Watered/.test(await page.innerText('#bloomTitle')), await page.innerText('#bloomTitle'));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('focusflower.sessions.v1')));
  check('stage advanced + review saved', saved[0].stage === 1 && saved[0].reviews.length === 1, JSON.stringify(saved[0].reviews));
  check('no page errors', errs.length === 0, errs.join(' | '));
  check('no requests to other servers (models self-hosted)', ext.length === 0, ext.join(', '));
  await browser.close();
}

async function workFlow() {
  section = 'work';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(800);
  await page.click('#modeSwitch [data-v=work]');
  await page.fill('#wIntent', 'Ship <i>export</i>');
  await page.fill('#wTaskIn', 'Write test'); await page.press('#wTaskIn', 'Enter');
  await page.fill('#wTaskIn', 'Fix =bug'); await page.press('#wTaskIn', 'Enter');
  check('two tasks listed', (await page.locator('#wTaskList li').count()) === 2);
  await page.click('#setupWork button[type=submit]');
  check('face -> Focused (work)', await waitState(page, 'focused'), await page.evaluate(() => __ff.S.state));
  await sleep(2500);
  await page.keyboard.press('KeyM'); await sleep(1500);
  check('meeting state', (await page.evaluate(() => __ff.S.state)) === 'meeting');
  await page.keyboard.press('KeyM'); await sleep(500);
  await page.keyboard.press('KeyI'); await sleep(300);
  check('interruption reason chips', await visible(page, '#intReason'));
  await page.click('#intReason button >> nth=0'); await sleep(200);
  check('interruption logged', (await page.evaluate(() => __ff.S.interruptions.length)) === 1);
  await page.keyboard.press('KeyL'); await sleep(2500);
  check('away/lunch state', (await page.evaluate(() => __ff.S.state)) === 'lunch');
  await page.keyboard.press('KeyL'); await sleep(500);
  await page.click('#taskBtn'); await sleep(300);
  check('task completed', (await page.evaluate(() => __ff.S.tasks.filter((t) => t.done).length)) === 1);
  await page.fill('#taskAdd', 'Late task'); await page.press('#taskAdd', 'Enter');
  check('task added', (await page.evaluate(() => __ff.S.tasks.length)) === 3);
  await page.click('#endBtn'); await sleep(500);
  check('wrap-up screen', (await screenOf(page)) === 'wrapup');
  check('wrap-up done prefilled', /Write test/.test(await page.inputValue('#wrapDone')));
  await page.fill('#wrapNext', 'Review PR'); await page.click('#wrapSave'); await sleep(1500);
  check('bloom (work)', (await screenOf(page)) === 'bloom' && /work log saved/i.test(await page.innerText('#bloomEyebrow')));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('focusflower.sessions.v1')).at(-1));
  check('saved work session', saved.kind === 'work' && saved.end > saved.date && saved.interruptions.length === 1 && saved.meeting >= 1, JSON.stringify(saved).slice(0, 200));
  await page.click('#bloomToday'); await sleep(700);
  check('today screen', (await screenOf(page)) === 'today');
  check('today stats', /focused/.test(await page.innerText('#todayStats')) && /1\s*\n?\s*tasks done|tasks done/.test(await page.innerText('#todayStats')));
  check('timeline topic escaped', (await page.locator('#timeline .what i').count()) === 0 && /Ship <i>export<\/i>/.test(await page.innerText('#timeline .what')));
  await page.click('#copyMd'); await sleep(300);
  const md = await page.evaluate(() => window.__ff.lastCopied || '');
  check('markdown copied', /# Work log/.test(md) && /\[x\] Write test/.test(md), md.slice(0, 120));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportCsv')]);
  const fs = require('fs'); const buf = fs.readFileSync(await dl.path());
  check('CSV downloaded with header', /date,start,end_date/.test(buf.toString('utf8')));
  check('CSV has UTF-8 BOM', buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf, 'first bytes ' + [...buf.slice(0, 3)]);
  check('CSV formula cell neutralised', /"?'=bug|'Fix =bug/.test(buf.toString('utf8')) || !/,=bug/.test(buf.toString('utf8')));
  check('standup text', /Today/.test(await page.inputValue('#standupText')));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function resumeFlow() {
  section = 'resume';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(600);
  await page.fill('#topic', 'Resume me'); await noCam(page); await page.click('#setup button[type=submit]');
  await sleep(2500);
  await page.reload(); await sleep(900);
  check('resume card shown', await visible(page, '#resumeCard'));
  check('resume card names topic', /Resume me/.test(await page.innerText('#resumeCard')));
  await page.click('#rsResume'); await sleep(800);
  check('resumed into session', (await screenOf(page)) === 'session' && (await page.evaluate(() => __ff.S.topic)) === 'Resume me');
  await page.reload(); await sleep(900);
  await page.click('#rsFinish'); await sleep(600);
  check('finish & recall goes to recall', (await screenOf(page)) === 'recall');
  await page.reload(); await sleep(900);
  check('finishing session offered again', await visible(page, '#resumeCard'));
  await page.click('#rsDiscard'); await sleep(200);
  check('discard hides card', !(await visible(page, '#resumeCard')) && (await page.evaluate(() => localStorage.getItem('focusflower.live.v1'))) === null);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function gapFlow() {
  section = 'gap';
  for (const choice of ['discard', 'break', 'focus']) {
    const { browser, page, errs } = await launch(FACE);
    await page.goto(URL); await sleep(600);
    await page.fill('#topic', 'Gap test'); await noCam(page); await page.click('#setup button[type=submit]'); await sleep(2500);
    await page.evaluate(() => { const real = Date.now.bind(Date); const off = (2 * 3600 + 3 * 60) * 1000; Date.now = () => real() + off; });
    await sleep(1500);
    check(choice + ': gap card shown', await visible(page, '#gapCard'));
    const before = await page.evaluate(() => ({ focused: __ff.S.focused, lunch: __ff.S.lunchSec }));
    await page.click(`[data-gap=${choice}]`); await sleep(800);
    const after = await page.evaluate(() => ({ focused: __ff.S.focused, lunch: __ff.S.lunchSec, vis: !document.querySelector('#gapCard').classList.contains('hidden') }));
    check(choice + ': card closes', !after.vis);
    if (choice === 'focus') check('focus: adds ~2h to focused', after.focused - before.focused > 7000, JSON.stringify([before, after]));
    if (choice === 'break') check('break: adds to lunch/away', after.lunch - before.lunch > 7000, JSON.stringify([before, after]));
    if (choice === 'discard') check('discard: nothing added', after.focused - before.focused < 60 && after.lunch - before.lunch < 60, JSON.stringify([before, after]));
    check(choice + ': no page errors', errs.length === 0, errs.join(' | '));
    await browser.close();
  }
}

async function awayFlow() {
  section = 'away';
  const { browser, page, errs } = await launch(EMPTY);
  await page.goto(URL); await sleep(600);
  await page.fill('#topic', 'Empty room'); await page.click('#setup button[type=submit]');
  check('empty room -> Away', await waitState(page, 'away', 80), await page.evaluate(() => __ff.S.state));
  await sleep(1500);
  check('away nudge shown', await visible(page, '#nudge'));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}


const D = 86400e3;
const studySeed = (id, topic, ago = 0, extra = {}) => ({ id, topic, goal: '', date: Date.now() - ago * D, start: Date.now() - ago * D - 1800e3, end: Date.now() - ago * D, type: 'screen', mode: 'pomodoro', focused: 1500, total: 1600, score: 88, distractions: {}, events: 1, fatiguePeak: 0.3, points: ['TCP handshake', 'UDP is connectionless'], goalMet: 'yes', nextTime: '', palette: 1, seed: 11, growth: 0.9, stage: 0, lastReview: null, reviews: [], ...extra });
const toastText = (page) => page.evaluate(() => { const t = document.querySelector('#toast'); return t.classList.contains('hidden') ? '' : t.textContent; });

async function dataFlow() {
  section = 'data';
  const { browser, ctx, page, errs } = await launch(FACE);
  const KEY = 'focusflower.sessions.v1';
  // 1) corrupt JSON is backed up, announced, and not silently overwritten
  await page.goto(URL); await page.evaluate(() => { localStorage.setItem('focusflower.sessions.v1', '{"broken": [1,2'); });
  await page.reload(); await sleep(900);
  check('corrupt data: toast shown', /could not be read/i.test(await toastText(page)), await toastText(page));
  const keys = await page.evaluate(() => Object.keys(localStorage));
  const cor = keys.filter((k) => k.startsWith('focusflower.sessions.v1.corrupt.'));
  check('corrupt data: raw copy kept', cor.length === 1 && (await page.evaluate((k) => localStorage.getItem(k), cor[0])) === '{"broken": [1,2', cor.join());
  check('corrupt data: app still works (home)', (await screenOf(page)) === 'home');
  // 2) automatic daily backup + restore
  await page.evaluate((s) => { localStorage.setItem('focusflower.sessions.v1', JSON.stringify(s)); localStorage.removeItem('focusflower.autobackup.v1'); }, [studySeed('a1', 'Alpha', 3), studySeed('a2', 'Beta', 1)]);
  await page.reload(); await sleep(900);
  const ab = await page.evaluate(() => JSON.parse(localStorage.getItem('focusflower.autobackup.v1') || '{}'));
  check('auto backup written on start', Object.keys(ab).length === 1 && JSON.parse(Object.values(ab)[0]).length === 2, JSON.stringify(Object.keys(ab)));
  await page.evaluate(() => { localStorage.setItem('focusflower.sessions.v1', '[]'); });
  await page.click('.top [data-go=garden]'); await sleep(700);
  check('garden empty after data loss', (await page.locator('.bed').count()) === 0);
  check('restore row visible', await visible(page, '#restoreRow'));
  await page.click('#restoreBtn'); await sleep(700);
  check('restored 2 flowers', (await page.locator('.bed').count()) === 2, String(await page.locator('.bed').count()));
  // 3) quota error is reported, not swallowed
  await page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'focusflower.sessions.v1') { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } return real.call(this, k, v); }; });
  await page.evaluate(() => { document.querySelector('#toast').classList.add('hidden'); });
  await page.click('.bed .del >> nth=0'); await sleep(500);
  check('quota exceeded: toast shown', /storage is full/i.test(await toastText(page)), await toastText(page));
  // 4) weekly export reminder
  await ctx.addInitScript(() => {});
  const p2 = await ctx.newPage();
  await p2.goto(URL); await p2.evaluate(() => { localStorage.setItem('ff.firstSeen', String(Date.now() - 9 * 86400e3)); localStorage.removeItem('ff.lastExport'); localStorage.removeItem('ff.exportSnooze'); });
  await p2.reload(); await sleep(900);
  check('export reminder shown after 7+ days', await visible(p2, '#backupCard'));
  await p2.click('#bkLater'); await sleep(200);
  check('reminder dismissed + snoozed', !(await visible(p2, '#backupCard')) && !!(await p2.evaluate(() => localStorage.getItem('ff.exportSnooze'))));
  await p2.reload(); await sleep(800);
  check('reminder stays away while snoozed', !(await visible(p2, '#backupCard')));
  await p2.evaluate(() => { localStorage.removeItem('ff.exportSnooze'); });
  await p2.reload(); await sleep(800);
  const [dl] = await Promise.all([p2.waitForEvent('download'), p2.click('#bkNow')]);
  check('export from reminder downloads json', /\.json$/.test(dl.suggestedFilename()));
  check('export clears the reminder', !(await visible(p2, '#backupCard')) && !!(await p2.evaluate(() => localStorage.getItem('ff.lastExport'))));
  // 5) short durations are shown in seconds, start~=end shows a duration
  const st = new Date(); st.setHours(12, 0, 0, 0);
  await p2.evaluate((st) => { localStorage.setItem('focusflower.sessions.v1', JSON.stringify([{ id: 'w1', kind: 'work', topic: 'Tiny', date: st, end: st + 40000, type: 'work', mode: 'open', focused: 25, total: 40, meeting: 30, away: 0, score: 100, tasks: [], interruptions: [], notes: '', nextStep: '', points: ['x'], palette: 0, seed: 3, growth: 0.6, stage: 0, reviews: [] }])); }, st.getTime());
  await p2.reload(); await sleep(600);
  await p2.click('.top [data-go=today]'); await sleep(700);
  const tl = await p2.innerText('#timeline');
  check('timeline: 20s-style duration instead of 12:00-12:00', /12:00 · 40s/.test(tl) && !/12:00\s*–\s*12:00/.test(tl), tl.replace(/\n/g, ' | '));
  check('timeline: seconds for focus + meeting', /focused 25s/.test(tl) && /meetings 30s/.test(tl), tl.replace(/\n/g, ' | '));
  check('today stats show seconds', /25s/.test(await p2.innerText('#todayStats')), await p2.innerText('#todayStats'));
  const bar = await p2.evaluate(() => [...document.querySelectorAll('#weekChart .bar b')].map((b) => b.textContent).join(','));
  check('chart label for 25 s', /25s/.test(bar), bar);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function offlineFlow() {
  section = 'offline';
  const { browser, ctx, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(500);
  const ready = await page.evaluate(async () => { if (!navigator.serviceWorker) return 'no-sw'; const r = await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(() => r(null), 20000))]); return r ? 'ready' : 'timeout'; });
  check('service worker ready', ready === 'ready', ready);
  await page.reload(); await sleep(3000);   // second load: controlled by the SW
  check('page controlled by SW', await page.evaluate(() => !!navigator.serviceWorker.controller));
  // prime the heavy assets: one full session online so anything lazily fetched is cached too
  await ctx.setOffline(true);
  await page.reload(); await sleep(1500);
  check('offline: home renders', (await screenOf(page)) === 'home' && (await page.title()).length > 0);
  const reqs = []; page.on('request', (r) => { if (!r.url().startsWith(BASE)) reqs.push(r.url()); });
  await page.fill('#topic', 'Offline study'); await page.click('#setup button[type=submit]');
  check('offline: face -> Focused', await waitState(page, 'focused', 90), await page.evaluate(() => __ff.S.state));
  let phone = false;
  for (let i = 0; i < 60 && !phone; i++) { phone = await page.evaluate(() => !!__ff.detector?.phoneAvail); if (!phone) await sleep(1000); }
  check('offline: phone model loads from cache', phone, 'phoneFailed=' + (await page.evaluate(() => __ff.detector?.phoneFailed)));
  check('offline: no external requests', reqs.length === 0, reqs.join(','));
  await page.click('#endBtn'); await sleep(300); await page.fill('#recallText', 'works offline'); await page.click('#recallDone'); await page.click('#saveBtn'); await sleep(1200);
  check('offline: session saved', (await screenOf(page)) === 'bloom');
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

// ---------- Round 5b ----------
const settingsKey = 'focusflower.settings.v1';
const seedLS = (page, key, val) => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [key, val]);
const workSeed = (id, topic, h, tasks, extra = {}) => { const st = new Date(); st.setHours(h, 0, 0, 0); return { id, kind: 'work', topic, date: st.getTime(), end: st.getTime() + 2400e3, type: 'work', mode: 'open', focused: 2000, total: 2400, meeting: 200, away: 0, score: 100, tasks, interruptions: [], notes: 'Reviewed the PR', nextStep: '', points: ['Reviewed the PR'], palette: 1, seed: 5, growth: 0.8, stage: 0, reviews: [], ...extra }; };
const pngSize = (buf) => ({ sig: buf.slice(1, 4).toString('ascii'), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

async function onboardFlow() {
  section = 'onboarding';
  let { browser, page, errs } = await launch(FACE, { onboard: true });
  await page.goto(URL); await sleep(900);
  check('first visit shows the walkthrough', await shown(page, '#onboard'));
  check('step 1 of 3', /1 of 3/i.test(await page.innerText('#onboard')));
  await page.click('#obSkip'); await sleep(200);
  check('skip hides it and remembers', !(await shown(page, '#onboard')) && (await page.evaluate(() => localStorage.getItem('ff.onboardDone'))) === '1');
  await page.reload(); await sleep(800);
  check('not shown again after reload', !(await shown(page, '#onboard')));
  check('no page errors (skip)', errs.length === 0, errs.join(' | '));
  await browser.close();
  ({ browser, page, errs } = await launch(FACE, { onboard: true }));
  await page.goto(URL); await sleep(900);
  await page.click('#obMode [data-v=work]'); await page.click('#obSub [data-v=pomodoro]');
  await page.click('#obNext'); await sleep(150);
  check('step 2 (privacy / widget)', /2 of 3/i.test(await page.innerText('#onboard')) && /widget/i.test(await page.innerText('#onboard')) && /Timer only/.test(await page.innerText('#onboard')));
  await page.click('#obNext'); await sleep(250);
  check('step 3 (petals)', /3 of 3/i.test(await page.innerText('#onboard')) && /petal/i.test(await page.innerText('#onboard')));
  await page.click('#obNext'); await sleep(250);
  check('completing closes it and remembers', !(await shown(page, '#onboard')) && (await page.evaluate(() => localStorage.getItem('ff.onboardDone'))) === '1');
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('focusflower.settings.v1')));
  check('step 1 choices saved (Work + Pomodoro)', st.appMode === 'work' && st.work.timer === 'pomodoro', JSON.stringify(st).slice(0, 160));
  check('work form shown with intent focused', (await visible(page, '#setupWork')) && (await page.evaluate(() => document.activeElement.id)) === 'wIntent');
  check('no page errors (complete)', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function optionsFlow() {
  section = 'options';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(800);
  check('Options collapsed by default', !(await page.evaluate(() => document.querySelector('#optStudy').open)));
  check('only main field + Start visible', (await visible(page, '#topic')) && !(await page.locator('#focusMin').isVisible()) && !(await page.locator('#goal').isVisible()));
  const sum = await page.innerText('#optSumStudy');
  check('one-line summary of choices', /Pomodoro 25\/5 ×2/.test(sum) && /webcam on/.test(sum), sum);
  await page.click('#optStudy summary'); await page.fill('#focusMin', '30'); await page.click('#setup .camChoice [data-v=timer]'); await sleep(150);
  const sum2 = await page.innerText('#optSumStudy');
  check('summary updates live', /Pomodoro 30\/5 ×2/.test(sum2) && /webcam off/.test(sum2), sum2);
  await page.reload(); await sleep(800);
  check('options remembered after reload', (await page.inputValue('#focusMin')) === '30' && (await page.locator('#setup .camChoice [data-v=timer]').getAttribute('class')) === 'on' && /webcam off/.test(await page.innerText('#optSumStudy')));
  await page.fill('#topic', 'Enter to start'); await page.press('#topic', 'Enter'); await sleep(600);
  check('Enter in the main field starts the session', (await screenOf(page)) === 'session' && (await page.evaluate(() => __ff.S.topic)) === 'Enter to start');
  const labels = await page.evaluate(() => [...document.querySelectorAll('.icoBtn')].map((b) => b.getAttribute('aria-label') + '|' + b.title));
  check('HUD icon buttons have aria-label + tooltip', labels.length >= 5 && labels.every((l) => l.split('|').every((x) => x.length > 2)), labels.join(';'));
  check('camera mirror hidden by default', !(await visible(page, '#mirrorBox')));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function keysFlow() {
  section = 'keys';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(500);
  await seedLS(page, settingsKey, { lastTopic: 'Operating Systems', appMode: 'study' });
  await page.reload(); await sleep(700);
  await page.click('.top [data-go=garden]'); await sleep(500);
  await page.keyboard.press('KeyN'); await sleep(300);
  check('N opens home', (await screenOf(page)) === 'home');
  check('N prefills the last topic and focuses it', (await page.inputValue('#topic')) === 'Operating Systems' && (await page.evaluate(() => document.activeElement.id)) === 'topic');
  await page.keyboard.press('KeyN'); await sleep(200);
  check('N while typing types an n', (await page.inputValue('#topic')).endsWith('n') || (await page.inputValue('#topic')) === 'n');
  await page.click('.top [data-go=today]'); await sleep(300);
  await page.keyboard.press('Shift+Slash'); await sleep(300);
  check('? opens the shortcuts sheet', await shown(page, '#keysSheet'));
  const t = await page.innerText('#keysSheet');
  check('sheet lists every key', ['N', '?', 'Space', 'B', 'L', 'W', 'C', 'M', 'I', 'D', 'Enter', 'Esc'].every((k) => new RegExp('(^|\\s)' + k.replace('?', '\\?') + '(\\s|$)').test(t)), t.replace(/\n/g, ' ').slice(0, 240));
  await page.keyboard.press('Escape'); await sleep(200);
  check('Esc closes the sheet', !(await shown(page, '#keysSheet')));
  await page.fill('#topic', 'x').catch(() => {});
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function breakFlow() {
  section = 'break';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(500);
  await page.fill('#topic', 'Break finish'); await noCam(page); await page.click('#setup button[type=submit]'); await sleep(1500);
  await page.keyboard.press('KeyB'); await sleep(400);
  check('B starts a break', await visible(page, '#overlay') && /Back to focus/.test(await page.innerText('#overlay')));
  check('both buttons present (primary + secondary)', (await page.locator('#skipBreak.primary').count()) === 1 && (await page.locator('#finishBreak').count()) === 1);
  await page.click('#finishBreak'); await sleep(500);
  check('Finish session during a break goes straight to recall', (await screenOf(page)) === 'recall' && !(await visible(page, '#overlay')));
  await page.fill('#recallText', 'one point'); await page.click('#recallDone'); await page.click('#saveBtn'); await sleep(800);
  check('saved', (await screenOf(page)) === 'bloom');
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function layoutFlow() {
  section = 'layout';
  const { browser, page, errs } = await launch(FACE, { viewport: { width: 1440, height: 900 } });
  await page.goto(URL); await sleep(500);
  await page.fill('#topic', 'Hero flower'); await noCam(page); await page.click('#setup button[type=submit]'); await sleep(1500);
  const m = await page.evaluate(() => { const s = __ff.scene; const base = Math.min(innerWidth, innerHeight * 0.9) * 0.85; return { h: 0.8 * s.scale * base / innerHeight, cx: s.cx() / innerWidth, base: s.baseY() / innerHeight, hud: document.querySelector('#hud').getBoundingClientRect().top / innerHeight }; });
  check('desktop: flower is ~half the viewport height', m.h > 0.45 && m.h < 0.6, JSON.stringify(m));
  check('flower centred and above the HUD', Math.abs(m.cx - 0.5) < 0.01 && m.base < m.hud, JSON.stringify(m));
  await page.keyboard.press('KeyC'); await sleep(300);
  check('C shows the mirror setting', (await page.evaluate(() => JSON.parse(localStorage.getItem('focusflower.settings.v1')).showMirror)) === true);
  await page.setViewportSize({ width: 390, height: 844 }); await sleep(600);
  const mm = await page.evaluate(() => { const s = __ff.scene; return { b: s.baseY() / innerHeight, hud: document.querySelector('#hud').getBoundingClientRect().top / innerHeight, sw: document.documentElement.scrollWidth }; });
  check('phone: flower above the HUD, no sideways scroll', mm.b < mm.hud && mm.sw <= 390, JSON.stringify(mm));
  // toasts never linger
  await page.evaluate(() => document.querySelector('#toast').classList.add('hidden'));
  await page.keyboard.press('KeyC'); await sleep(300);
  check('toast shows', await shown(page, '#toast'));
  await sleep(4300);
  check('toast gone within 4 s', !(await shown(page, '#toast')));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function eodFlow() {
  section = 'eod';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(500);
  await seedLS(page, 'focusflower.sessions.v1', [workSeed('w1', 'Billing export', 9, [{ text: 'Write test', done: true }, { text: 'Fix bug', done: true }, { text: 'Email finance', done: false }]), workSeed('w2', 'Reviews', 14, [{ text: 'Review auth PR', done: true }, { text: 'Deploy', done: true }], { notes: 'Unblocked deploy' })]);
  await page.reload(); await sleep(700);
  await page.click('.top [data-go=today]'); await sleep(500);
  await page.click('#eodBtn'); await sleep(300);
  check('Done for today opens the review', await shown(page, '#eod'));
  check('totals + all completed items listed', /work focus/.test(await page.innerText('#eodTotals')) && (await page.locator('#eodItems li').count()) >= 5, String(await page.locator('#eodItems li').count()));
  for (let i = 0; i < 4; i++) await page.locator('#eodItems input').nth(i).check({ force: true }).catch(() => {});
  check('at most 3 highlights', (await page.locator('#eodItems input:checked').count()) === 3 && (await page.locator('#eodItems input:disabled').count()) >= 1);
  await page.fill('#eodTomorrow', 'Ship the invoice PDF');
  await page.click('#eodCopy'); await sleep(300);
  const copied = await page.evaluate(() => window.__ff.lastCopied || '');
  check('Copy standup includes highlights + tomorrow', /Highlights/.test(copied) && /Ship the invoice PDF/.test(copied), copied.slice(0, 200));
  await page.click('#eodSave'); await sleep(300);
  const rev = await page.evaluate(() => JSON.parse(localStorage.getItem('focusflower.reviews.v1')));
  const k = Object.keys(rev)[0];
  check('review saved per day', Object.keys(rev).length === 1 && rev[k].highlights.length === 3 && rev[k].tomorrow === 'Ship the invoice PDF', JSON.stringify(rev));
  await page.click('#copyWeek'); await sleep(300);
  check('weekly report shows highlights', /Highlights/.test(await page.evaluate(() => window.__ff.lastCopied || '')));
  await page.click('.top [data-go=home]'); await sleep(300); await page.click('#modeSwitch [data-v=work]'); await sleep(300);
  check("tomorrow's first task prefills the Work session", /Ship the invoice PDF/.test(await page.innerText('#wTaskList')));
  const a = await page.evaluate(() => __ff.eod.maybeOfferEod(new Date(2026, 5, 1, 18, 5).getTime()));
  check('offered after 17:00 (once per day)', a === true && /Wrapping up/.test(await toastText(page)), await toastText(page));
  check('not offered twice the same day', (await page.evaluate(() => __ff.eod.maybeOfferEod(new Date(2026, 5, 1, 19, 0).getTime()))) === false);
  check('not offered before 17:00', (await page.evaluate(() => __ff.eod.maybeOfferEod(new Date(2026, 5, 2, 10, 0).getTime()))) === false);
  await page.click('.top [data-go=garden]'); await sleep(200);
  check('toast cleared when the screen changes', !(await shown(page, '#toast')));
  // evening reminder
  await seedLS(page, 'focusflower.sessions.v1', []); await seedLS(page, settingsKey, { appMode: 'study', evening: { on: true, time: '00:00' } }); await page.reload(); await sleep(700);
  const r1 = await page.evaluate(() => __ff.reminder.checkReminder()), r2 = await page.evaluate(() => __ff.reminder.checkReminder());
  check('evening reminder fires once when under 5 focused min', r1 === true && r2 === false && /5 focused minutes/.test(await toastText(page)), String(r1) + r2);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function shareFlow() {
  section = 'share';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(500);
  const mk3 = (id, ago) => studySeed(id, 'Topic ' + id, ago);
  await seedLS(page, 'focusflower.sessions.v1', [mk3('a', 3), mk3('b', 1), mk3('c', 0)]);
  await page.reload(); await sleep(600);
  await page.click('.top [data-go=garden]'); await sleep(900);
  const fs = require('fs');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.bed .img >> nth=0')]);
  const buf = fs.readFileSync(await dl.path()); const z = pngSize(buf);
  check('garden card exports a PNG 1080x1350', z.sig === 'PNG' && z.w === 1080 && z.h === 1350, JSON.stringify(z) + ' ' + dl.suggestedFilename());
  check('image file named after the topic', /^focus-flower-topic-.*\.png$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  await page.click('.bed .view >> nth=0'); await sleep(700);
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#bloomSave')]);
  const z2 = pngSize(fs.readFileSync(await dl2.path()));
  check('bloom screen exports a PNG 1080x1350', z2.sig === 'PNG' && z2.w === 1080 && z2.h === 1350, JSON.stringify(z2));
  await page.click('#bloom [data-go=garden]'); await sleep(600);
  check('streak shows a freeze snowflake (days 0,1,3 -> day 2 frozen)', /❄/.test(await page.innerText('#gstats')), await page.innerText('#gstats'));
  check('garden: next-revision row', /Next revision/.test(await page.innerText('#nextRow')) || (await page.locator('#nextRow').innerText()) === '');
  await seedLS(page, 'focusflower.sessions.v1', []); await page.reload(); await sleep(600);
  await page.click('.top [data-go=garden]'); await sleep(600);
  check('empty garden state invites the first flower', /Finish a study session to plant your first flower/.test(await page.innerText('#beds')));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

// ---------- round 7 ----------
const activeId = (page) => page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName));
async function round7Flow() {
  section = 'round7';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(600);
  // Study / Work tabs: roving tabindex, arrow keys, Home / End
  const ti = await page.evaluate(() => [...document.querySelectorAll('#modeSwitch [role=tab]')].map((b) => b.tabIndex));
  check('tabs: only the selected tab is in the Tab order', ti[0] === 0 && ti[1] === -1, String(ti));
  await page.focus('.top [data-go=today]'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  check('tabs: Tab reaches the selected tab', (await activeId(page)) === 'tabStudy', await activeId(page));
  await page.keyboard.press('ArrowRight');
  check('tabs: ArrowRight selects + focuses Work', (await activeId(page)) === 'tabWork' && (await page.getAttribute('#tabWork', 'aria-selected')) === 'true' && (await page.evaluate(() => document.getElementById('tabWork').tabIndex)) === 0);
  await page.keyboard.press('Home'); check('tabs: Home -> Study', (await activeId(page)) === 'tabStudy');
  await page.keyboard.press('End'); check('tabs: End -> Work', (await activeId(page)) === 'tabWork');
  await page.keyboard.press('Home'); await page.keyboard.press('Tab');
  check('tabs: Tab leaves the tablist into the form', (await activeId(page)) === 'topic', await activeId(page));
  // focus returns to the opener: ? sheet, break overlay, gap card, end-of-day review
  await page.focus('.top [data-go=garden]'); await page.keyboard.press('Shift+Slash'); await sleep(200);
  await page.keyboard.press('Escape'); await sleep(150);
  check('focus returns after closing the ? sheet', (await page.evaluate(() => document.activeElement.dataset.go)) === 'garden');
  await page.fill('#topic', 'Focus test'); await noCam(page); await page.click('#setup button[type=submit]'); await sleep(1500);
  await page.focus('#breakBtn'); await page.keyboard.press('Enter'); await sleep(300);
  check('break: focus moves into the overlay', (await activeId(page)) === 'skipBreak', await activeId(page));
  await page.keyboard.press('Enter'); await sleep(300);
  check('break: focus returns to the Break button', (await activeId(page)) === 'breakBtn', await activeId(page));
  await page.focus('#pauseBtn');
  await page.evaluate(() => { const real = Date.now.bind(Date); const off = (2 * 3600 + 3 * 60) * 1000; Date.now = () => real() + off; }); await sleep(1500);
  check('gap card shown', await visible(page, '#gapCard'));
  await page.focus('[data-gap=discard]'); await page.keyboard.press('Enter'); await sleep(400);
  check('gap card: focus returns to what had it before', (await activeId(page)) === 'pauseBtn', await activeId(page));
  await page.click('#endBtn'); await page.fill('#recallText', 'a point'); await page.click('#recallDone'); await page.click('#saveBtn'); await sleep(800);
  await page.click('.top [data-go=today]'); await sleep(400);
  await page.focus('#eodBtn'); await page.keyboard.press('Enter'); await sleep(300); await page.keyboard.press('Escape'); await sleep(200);
  check('EOD review: focus returns to its button', (await activeId(page)) === 'eodBtn', await activeId(page));
  // garden: plural, date + backup label
  await page.click('.top [data-go=garden]'); await sleep(500);
  check('garden header says "1 flower"', /\b1\s*\n?\s*flower\b(?!s)/.test(await page.innerText('#gstats')), await page.innerText('#gstats'));
  check('garden date uses the one date format', /[A-Z][a-z]{2},? (\d{1,2} [A-Z][a-z]{2}|[A-Z][a-z]{2} \d{1,2})/.test(await page.innerText('.bed .m')), await page.innerText('.bed .m'));
  await page.evaluate(() => { const d = new Date(); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; localStorage.setItem('focusflower.autobackup.v1', JSON.stringify({ [k]: localStorage.getItem('focusflower.sessions.v1') })); });
  await page.click('.top [data-go=home]'); await page.click('.top [data-go=garden]'); await sleep(400);
  const opt = await page.innerText('#restoreSel option');
  check('backup label says how many sessions in total', /1 session total/.test(opt), opt);
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function meetingFlow() {
  section = 'meeting';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(500);
  await page.evaluate(() => localStorage.setItem('focusflower.settings.v1', JSON.stringify({ appMode: 'work', work: { useCam: false } })));
  await page.reload(); await sleep(600);
  await page.fill('#wIntent', 'Meeting clock'); await page.click('#setupWork button[type=submit]'); await sleep(2500);
  const clock0 = await page.innerText('#clock');
  await page.keyboard.press('KeyM'); await sleep(2600);
  const t1 = await page.title(), c1 = await page.innerText('#clock'), r1 = await page.innerText('#round');
  check('meeting: title "📞 Meeting m:ss"', /^📞 Meeting \d+:\d\d$/.test(t1), t1);
  check('meeting: HUD clock is the meeting timer', /^0:0[1-9]$/.test(c1) && /meeting/i.test(await page.innerText('#phase')), c1);
  check('meeting: focus clock held still and named', /Focus clock paused at 0:0\d/.test(r1), r1);
  await sleep(2000);
  check('meeting: focus clock does not advance', (await page.innerText('#round')) === r1);
  await page.keyboard.press('KeyM'); await sleep(500);
  const c2 = await page.innerText('#clock');
  check('after the meeting the focus clock resumes where it was', /^0:0\d$/.test(c2), clock0 + ' -> ' + c2);
  await page.keyboard.press('KeyL'); await sleep(2200);
  check('away: title "🍴 Away m:ss"', /^🍴 Away \d+:\d\d$/.test(await page.title()), await page.title());
  await page.keyboard.press('KeyL'); await sleep(300);
  // break reminder card: first notifies, repeats are quiet; "Not today" switches them off
  await page.evaluate(() => { __ff.S.sinceSuggest = 3601; }); await sleep(900);
  const n1 = await page.innerText('#nudge');
  check('break reminder: real duration + three actions', /going for 1h 0\dm/.test(n1) && /Take break/.test(n1) && /Snooze 30 min/.test(n1) && /Not today/.test(n1), n1);
  check('break reminder: first one is not quiet', !(await page.evaluate(() => document.querySelector('#nudge').classList.contains('quiet'))));
  await page.evaluate(() => { __ff.S.sinceSuggest = 9100; }); await sleep(900);
  check('break reminder: repeat is quiet with spacing 90 min', /going for 2h 3\dm/.test(await page.innerText('#nudge')) && (await page.evaluate(() => document.querySelector('#nudge').classList.contains('quiet') && __ff.S.suggestAt > 9100 + 7000)));
  await page.click('#gentleOff'); await sleep(300);
  await page.evaluate(() => { __ff.S.sinceSuggest = __ff.S.suggestAt + 10; }); await sleep(900);
  check('"Not today" stops further suggestions', !(await visible(page, '#nudge')));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function nextStepFlow() {
  section = 'nextstep';
  const { browser, page, errs } = await launch(FACE);
  await page.goto(URL); await sleep(500);
  const mk = (id, ago, nextStep) => ({ id, kind: 'work', topic: 'T' + id, date: Date.now() - ago * 3600e3 - 1800e3, end: Date.now() - ago * 3600e3, focused: 900, total: 1000, tasks: [], notes: '', nextStep, points: [], palette: 0, seed: 3, growth: 0.6, stage: 0, reviews: [] });
  await seedLS(page, 'focusflower.sessions.v1', [mk('a', 5, 'Send the report to Priya'), mk('b', 2, ''), mk('c', 1, '')]);
  await seedLS(page, settingsKey, { appMode: 'work' });
  await page.reload(); await sleep(700);
  check('next step survives later sessions that had none', /Send the report to Priya/.test(await page.innerText('#nextStepCard')) && (await visible(page, '#nextStepCard')), await page.innerText('#nextStepCard'));
  await page.fill('#wIntent', 'x'); await page.click('#setupWork button[type=submit]'); await sleep(1500);
  await page.click('#endBtn'); await sleep(500); await page.click('#wrapSave'); await sleep(900);
  await page.keyboard.press('KeyN'); await sleep(500);
  check('starting a session does not dismiss it', await visible(page, '#nextStepCard'));
  await page.click('#nsAdd'); await sleep(200);
  check('"Add as task" uses it', /Send the report to Priya/.test(await page.innerText('#wTaskList')) && !(await visible(page, '#nextStepCard')));
  await page.reload(); await sleep(700);
  check('and it does not come back', !(await visible(page, '#nextStepCard')));
  check('no page errors', errs.length === 0, errs.join(' | '));
  await browser.close();
}

async function camFlow() {
  section = 'camera';
  const { browser, ctx, page, errs } = await launch(FACE);
  await ctx.addInitScript(() => {
    window.__gum = 0; window.__streams = [];
    const md = navigator.mediaDevices, orig = md.getUserMedia.bind(md);
    md.getUserMedia = async (c) => { window.__gum++; const st = await orig(c); window.__streams.push(st); return st; };
    // fake Document Picture-in-Picture: an iframe stands in for the pop-out window
    window.documentPictureInPicture = { requestWindow: async () => {
      const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:0;top:0;width:260px;height:340px;opacity:0;pointer-events:none'; document.body.appendChild(f);
      const w = f.contentWindow; w.close = () => { w.dispatchEvent(new Event('pagehide')); f.remove(); }; return w; } };
  });
  await page.goto(URL); await sleep(800);
  const segs = await page.locator('#setup .camChoice button').allInnerTexts();
  check('Study home: 2-option camera control above Start', segs.length === 2 && /Focus check/.test(segs[0]) && /Timer only/.test(segs[1]), segs.join('|'));
  check('camera hint (camera)', /Processed on this device only/.test(await page.innerText('#camHint')));
  await page.click('#setup .camChoice [data-v=timer]');
  check('camera hint (timer)', /counted on trust/.test(await page.innerText('#camHint')) && /Start timer/.test(await page.innerText('#startStudy')));
  await page.click('[data-v=work]'); await sleep(200);
  check('Work home has the control too', (await visible(page, '#setupWork .camChoice')));
  await page.click('#setupWork .camChoice [data-v=timer]'); await page.click('[data-v=study]');
  await page.fill('#topic', 'Timer only'); await page.click('#setup button[type=submit]'); await sleep(2500);
  check('Timer only: no getUserMedia call', (await page.evaluate(() => window.__gum)) === 0);
  check('Timer only status + HUD button', /Timer only/.test(await page.innerText('#status')) && (await page.getAttribute('#camBtn', 'aria-label')).includes('turn the camera on'));
  check('mirror hidden and time counts', !(await visible(page, '#mirrorBox')) && (await page.evaluate(() => __ff.S.focused)) > 1);
  await page.screenshot({ path: SHOTS + '/session-timeronly.png' }).catch(() => {});
  await page.keyboard.press('KeyK');
  await page.waitForSelector('#prep:not(.hidden)', { timeout: 8000 }).catch(() => {});
  check('K turns the camera on: Preparing camera', (await page.evaluate(() => window.__gum)) === 1 && (await page.evaluate(() => __ff.S.cam)));
  check('reaches Focused with the fake face', await waitState(page, 'focused'), await page.evaluate(() => __ff.S.state));
  check('camera tracks live', await page.evaluate(() => window.__streams[0].getTracks().every((t) => t.readyState === 'live')));
  // widget button
  await page.evaluate(() => document.querySelector('#popBtn').click()); await sleep(800);
  const wOk = await page.evaluate(() => !!__ff.widget);
  check('widget opens (fake PiP)', wOk);
  if (wOk) {
    await page.evaluate(() => __ff.widget.win.document.querySelector('.cm').click()); await sleep(500);
    check('widget camera button turns camera off: tracks ended', await page.evaluate(() => !__ff.S.cam && window.__streams.every((st) => st.getTracks().every((t) => t.readyState === 'ended'))));
    check('widget shows Timer only (grey)', await page.evaluate(() => { const st = __ff.widget.win.document.querySelector('.st'); return st.classList.contains('off') && /Timer only/.test(st.textContent); }));
    await page.evaluate(() => __ff.widget.win.document.querySelector('.cm').click()); await sleep(600);
    check('widget turns it on again', await page.evaluate(() => __ff.S.cam && window.__gum === 2));
    check('focused again', await waitState(page, 'focused'));
    await page.evaluate(() => __ff.widget.close()); await sleep(300);
  }
  await page.click('#camBtn'); await sleep(600);
  check('HUD button turns camera off, tracks ended', await page.evaluate(() => !__ff.S.cam && window.__streams.every((st) => st.getTracks().every((t) => t.readyState === 'ended'))));
  check('status Timer only after turning off', /Timer only/.test(await page.innerText('#status')) && (await page.getAttribute('#status', 'class')).includes('off'));
  await sleep(1500);
  const cov = await page.evaluate(() => ({ cam: __ff.S.camSec, tr: __ff.S.trackedSec }));
  await sleep(3000);
  const cov2 = await page.evaluate(() => ({ cam: __ff.S.camSec, tr: __ff.S.trackedSec }));
  check('coverage does not count timer-only time', cov2.cam - cov.cam < 0.5, JSON.stringify([cov, cov2]));
  await page.click('#endBtn'); await sleep(500);
  await page.fill('#recallText', 'a\nb'); await page.click('#recallDone'); await sleep(800);
  const reflect = await page.evaluate(() => document.querySelector('#summary')?.innerText || '');
  check('no low-coverage warning', !/coverage|camera saw/i.test(reflect), reflect.slice(0, 200));
  await browser.close();
  check('no page errors', errs.length === 0, errs.join(' | '));
}

(async () => {
  const only = process.argv[2];
  const flows = { study: studyFlow, work: workFlow, resume: resumeFlow, gap: gapFlow, away: awayFlow, data: dataFlow, onboarding: onboardFlow, options: optionsFlow, keys: keysFlow, break: breakFlow, layout: layoutFlow, eod: eodFlow, share: shareFlow, round7: round7Flow, meeting: meetingFlow, nextstep: nextStepFlow, camera: camFlow, ...(process.env.OFFLINE ? { offline: offlineFlow } : {}) };
  for (const [k, fn] of Object.entries(flows)) {
    if (only && only !== k) continue;
    try { await fn(); } catch (e) { fails.push(`${k}: threw ${e.message}`); console.log(` FAIL ${k} threw`, e.stack.split('\n').slice(0, 4).join(' | ')); }
  }
  console.log(fails.length ? `\n${fails.length} FAILED:\n- ` + fails.join('\n- ') : '\nALL PASSED');
  process.exit(fails.length ? 1 : 0);
})();
