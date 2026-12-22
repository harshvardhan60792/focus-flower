// A simulated work day (meetings, away, break, sleep gap, break reminders, next step, camera stalls). Run: BASE_URL=http://localhost:5182 node tests/sim-coverage.cjs
// low camera coverage: study session where the camera stalls repeatedly; reflect / bloom / garden messages
const { launch, adv, snap, OUT, URL } = require('./sim-lib.cjs');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (n, ok, d = '') => { console.log(`${ok ? '  ok  ' : ' FAIL '} ${n}${ok ? '' : '  -> ' + d}`); if (!ok) fails++; };
(async () => {
  const { browser, page, errs } = await launch('face.y4m', '2026-12-21T19:10:00');
  await page.goto(URL); await page.waitForTimeout(1200);
  await page.click('#obSkip').catch(() => {});
  await page.fill('#topic', 'Operating Systems'); await page.click('#optStudy summary'); await page.click('#setup [data-v=flowtime]');
  await page.click('#setup button[type=submit]');
  await page.waitForFunction(() => __ff.S.state === 'focused', null, { timeout: 60000 });
  await adv(page, 6 * 60);
  await page.evaluate(() => { const d = __ff.detector; window.__o = d.update.bind(d); d.update = () => ({ state: 'unknown', fatigue: 0, metrics: {} }); });
  for (let i = 0; i < 4; i++) { await adv(page, 9 * 60); await page.evaluate(() => { __ff.detector.update = window.__o; }); await adv(page, 45); await page.evaluate(() => { const d = __ff.detector; d.update = () => ({ state: 'unknown', fatigue: 0, metrics: {} }); }); }
  await page.evaluate(() => { __ff.detector.update = window.__o; });
  await page.click('#endBtn'); await sleep(500);
  await page.fill('#recallText', 'Paging\nSegmentation'); await page.click('#recallDone'); await sleep(500);
  const sum = await page.innerText('#summary'); console.log(sum.replace(/\n/g, ' | '));
  await snap(page, 'reflect-lowcov');
  const m = /camera could only track (\d+)% of this session/i.exec(sum);
  check('3: reflect says how much the camera tracked (<50)', !!m && +m[1] < 50, sum);
  check('3: no "Strong session" claim at low coverage', !/Strong session/.test(sum) && /Check that the camera/.test(sum), sum);
  check('3: score labelled "of tracked time"', /of tracked time/.test(sum));
  check('9: reconciliation line in reflect', /on the clock/.test(sum));
  await page.click('#saveBtn'); await sleep(1500); await snap(page, 'bloom-lowcov');
  const bc = await page.innerText('#bloomCov'); check('3: bloom shows coverage', /Camera tracked \d+% of this session/.test(bc), bc);
  check('11: "Done for today" quick action after 17:00 on bloom', await page.evaluate(() => !document.querySelector('#bloomEod').classList.contains('hidden')));
  await page.click('#bloomEod'); await sleep(500);
  check('11: opens end-of-day review', await page.evaluate(() => !document.querySelector('#eod').classList.contains('hidden')));
  await page.keyboard.press('Escape'); await sleep(200);
  const bad2 = errs.filter(e => !/XNNPACK|GL Driver|swiftshader|favicon/i.test(e)); check('no page errors', bad2.length === 0, bad2.join(' | '));
  await browser.close(); console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e); process.exit(1); });
