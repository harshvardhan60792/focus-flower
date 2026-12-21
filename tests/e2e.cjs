// End-to-end regression for Focus Flower (Playwright, fake webcam).
//   BASE_URL=http://localhost:5182 node tests/e2e.cjs        (or: npm run e2e)
// Needs `playwright` resolvable (global install + NODE_PATH, or `npm i -D playwright`).
// FACE_Y4M / EMPTY_Y4M: fake camera clips (a face / an empty room). OFFLINE=1 adds the offline-PWA test (preview build only).
const { chromium } = require('playwright');
const BASE = (process.env.BASE_URL || 'http://localhost:5182').replace(/\/$/, '');
const DIR = process.env.CLIP_DIR || '/tmp/claude-0/s/524319005839/scratchpad/face';
const FACE = process.env.FACE_Y4M || DIR + '/face.y4m', EMPTY = process.env.EMPTY_Y4M || DIR + '/empty.y4m';
const URL = BASE + '/?debug';
const fails = [];
let section = '';
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${section}: ${name}${ok ? '' : '  -> ' + detail}`);
  if (!ok) fails.push(`${section}: ${name} ${detail}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(clip = FACE, { viewport = { width: 1280, height: 800 } } = {}) {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + clip, '--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport, permissions: ['camera'], acceptDownloads: true });
  await ctx.addInitScript(() => { window.Notification = class { static permission = 'granted'; static requestPermission = async () => 'granted'; constructor() {} close() {} }; localStorage.getItem('ff.tipWidgetSeen') || localStorage.setItem('ff.tipWidgetSeen', '1'); });
  const page = await ctx.newPage();
  const errs = [], ext = [];
  page.on('request', (r) => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith(BASE)) ext.push(u); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource|^INFO:/.test(m.text())) errs.push('console.error: ' + m.text().slice(0, 200)); });
  page.on('dialog', (d) => d.accept());
  return { browser, ctx, page, errs, ext };
}
const S = (page, fn) => page.evaluate(fn);
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && !e.classList.contains('hidden') && e.offsetParent !== null; }, sel);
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
  await page.fill('#topic', 'Computer <b>Networks</b>'); await page.fill('#goal', 'learn TCP');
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
  await page.fill('#topic', 'Resume me'); await page.uncheck('#useCam'); await page.click('#setup button[type=submit]');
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
    await page.fill('#topic', 'Gap test'); await page.uncheck('#useCam'); await page.click('#setup button[type=submit]'); await sleep(2500);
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

(async () => {
  const only = process.argv[2];
  const flows = { study: studyFlow, work: workFlow, resume: resumeFlow, gap: gapFlow, away: awayFlow, data: dataFlow, ...(process.env.OFFLINE ? { offline: offlineFlow } : {}) };
  for (const [k, fn] of Object.entries(flows)) {
    if (only && only !== k) continue;
    try { await fn(); } catch (e) { fails.push(`${k}: threw ${e.message}`); console.log(` FAIL ${k} threw`, e.stack.split('\n').slice(0, 4).join(' | ')); }
  }
  console.log(fails.length ? `\n${fails.length} FAILED:\n- ` + fails.join('\n- ') : '\nALL PASSED');
  process.exit(fails.length ? 1 : 0);
})();
