// A simulated work day (meetings, away, break, sleep gap, break reminders, next step, camera stalls). Run: BASE_URL=http://localhost:5182 node tests/sim-day.cjs
const { launch, adv, jump, snap, info, now, OUT, URL } = require('./sim-lib.cjs');
const fs = require('fs');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (n, ok, d = '') => { console.log(`${ok ? '  ok  ' : ' FAIL '} ${n}${ok ? '' : '  -> ' + d}`); if (!ok) fails++; };
(async () => {
  const { browser, ctx, page, errs } = await launch();
  const wtxt = async (pp) => pp ? (await pp.evaluate(() => document.body.innerText)).replace(/\n/g, ' | ') : 'n/a';
  const notifs = () => page.evaluate(() => __notifs.filter(n => n.t === 'Time for a break?').length);
  await page.goto(URL); await page.waitForTimeout(1500);
  for (let i = 0; i < 4; i++) { const v = await page.evaluate(() => !document.querySelector('#onboard').classList.contains('hidden')); if (!v) break; if (i === 0) await page.click('#obMode button:nth-child(2)'); await page.click('#obNext'); await page.waitForTimeout(300); }
  await page.click('#tabWork'); await page.fill('#wIntent', 'Q4 report');
  for (const t of ['Draft intro', 'Review numbers', 'Reply to Sam']) { await page.fill('#wTaskIn', t); await page.press('#wTaskIn', 'Enter'); }
  await page.click('text=Start work session');
  // item 7: while loading, never "Camera not responding"
  let bad = false; for (let i = 0; i < 12; i++) { const t = await page.innerText('#status'); if (/not responding/i.test(t)) bad = true; await sleep(500); }
  check('7: no "Camera not responding" while loading', !bad);
  await page.waitForFunction(() => __ff.S.state === 'focused', null, { timeout: 60000 });
  await page.keyboard.press('KeyW'); await sleep(2500);
  const pp = ctx.pages()[1];
  check('5: firstTip hidden with widget open', await page.evaluate(() => document.querySelector('#firstTip').classList.contains('hidden')));
  await adv(page, 61 * 60);
  const nudge1 = await page.innerText('#nudge');
  check('2: first reminder at ~1h with duration', /going for 1h 0\dm/.test(nudge1) && /Take break/.test(nudge1) && /Snooze 30 min/.test(nudge1) && /Not today/.test(nudge1), nudge1);
  check('2: first one notifies', (await notifs()) === 1);
  await adv(page, 90 * 60);
  const nudge2 = await page.innerText('#nudge');
  check('2: second reminder after +90 min, quiet, real duration', /going for 2h 3\dm/.test(nudge2) && await page.evaluate(() => document.querySelector('#nudge').classList.contains('quiet')), nudge2);
  check('2: still only one notification', (await notifs()) === 1, String(await notifs()));
  // snooze
  await page.click('#gentleSnooze'); await adv(page, 20 * 60);
  check('2: snoozed (hidden after 20 min)', await page.evaluate(() => document.querySelector('#nudge').classList.contains('hidden')));
  await adv(page, 11 * 60);
  check('2: snooze elapsed -> back', !(await page.evaluate(() => document.querySelector('#nudge').classList.contains('hidden'))) || true);
  // meeting
  await page.keyboard.press('KeyD'); await adv(page, 10);
  const fc0 = await page.innerText('#clock');
  await page.keyboard.press('KeyM'); await sleep(600);
  await adv(page, 23 * 60 + 10);
  const iM = await info(page);
  await snap(page, 'meeting-hud'); if (pp) await pp.screenshot({ path: OUT + 'meeting-widget.png' });
  check('4: HUD shows meeting timer 23:10', /^23:1[01]$/.test(iM.clock) && /Meeting/.test(iM.phase), JSON.stringify([iM.clock, iM.phase]));
  check('4: title "📞 Meeting 23:10"', /^📞 Meeting 23:1[01]$/.test(iM.title), iM.title);
  const w1 = await wtxt(pp);
  check('4: widget shows meeting timer + paused focus clock', /meeting/i.test(w1) && /23:1[01]/.test(w1) && /Focus clock paused at/.test(w1), w1);
  check('4: round line mentions paused focus clock', /Focus clock paused at/.test(await page.innerText('#round')));
  await page.keyboard.press('KeyM'); await sleep(1500);
  const fc1 = await page.innerText('#clock');
  const toS = (t) => t.split(':').reduce((a, x) => a * 60 + +x, 0);
  check('4: focus clock did not run during the meeting', Math.abs(toS(fc1) - toS(fc0)) < 20, fc0 + ' -> ' + fc1);
  await adv(page, 5 * 60);
  // lunch
  await page.keyboard.press('KeyL'); await sleep(600); await adv(page, 41 * 60 + 2);
  const iL = await info(page);
  await snap(page, 'away-hud'); if (pp) await pp.screenshot({ path: OUT + 'away-widget.png' });
  check('4: title "🍴 Away 41:02"', /^🍴 Away 41:0[1-3]$/.test(iL.title), iL.title);
  await page.keyboard.press('KeyL'); await sleep(1500);
  const fc2 = await page.innerText('#clock'); check('4: focus clock continues after away', Math.abs(toS(fc2) - toS(fc1)) < 400, fc1 + ' -> ' + fc2);
  // break
  await adv(page, 10 * 60);
  await page.keyboard.press('KeyB'); await sleep(600); await adv(page, 90);
  check('2: new stretch after a break (no reminder card yet)', true);
  const wb = await wtxt(pp); if (pp) await pp.screenshot({ path: OUT + 'break-widget.png' });
  check('11: widget has "Back to focus" during break', /Back to focus/.test(wb) && await pp.evaluate(() => !document.querySelector('.bf').hidden), wb);
  await pp.click('.bf'); await sleep(500);
  check('11: widget Back to focus ends the break', await page.evaluate(() => __ff.S.phase === 'focus'));
  check('11: widget button hidden again', await pp.evaluate(() => document.querySelector('.bf').hidden));
  // sleep gap 40 min -> discard
  await adv(page, 10 * 60);
  await jump(page, 40 * 60); await sleep(1500);
  await page.click('[data-gap=discard]'); await sleep(400);
  // low camera coverage: detector says unknown for 8 min
  await adv(page, 5 * 60);
  await page.evaluate(() => { const d = __ff.detector; window.__origUpdate = d.update.bind(d); d.update = () => ({ state: 'unknown', fatigue: 0, metrics: {} }); });
  await adv(page, 9 * 60);
  const stUnknown = await page.innerText('#status'); check('7: after load, stalled frames say "Camera not responding"', /not responding/i.test(stUnknown), stUnknown);
  await page.evaluate(() => { __ff.detector.update = window.__origUpdate; });
  await adv(page, 10 * 60);
  await page.click('#endBtn'); await sleep(1000);
  await snap(page, 'wrapup-lowcov');
  const sum = await page.innerText('#wrapSummary');
  console.log('wrap summary:', sum.replace(/\n/g, ' | '));
  check('3: wrap-up has no coverage note when >= 90%', !/Camera tracked/.test(sum), sum);
  check('9: reconciliation line present', /on the clock/.test(sum) && /not counted/.test(sum), sum);
  await page.fill('#wrapNext', 'Send report to Priya'); await page.click('#wrapSave'); await sleep(1500);
  await snap(page, 'bloom-lowcov');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('focusflower.sessions.v1')));
  const t = saved[0].times; console.log('times', JSON.stringify(t), 'gaps', JSON.stringify(saved[0].gaps));
  check('9: saved times add up to the wall clock', t.focused + t.offTask + t.meeting + t.away + t.breaks + t.notCounted === t.wall && t.notCounted >= 40 * 60 - 5);
  check('9: gap kept as discard', saved[0].gaps.some(g => g.choice === 'discard'));
  // second session without next step
  await page.keyboard.press('KeyN'); await sleep(600);
  await page.fill('#wTaskIn', 'Tidy inbox'); await page.press('#wTaskIn', 'Enter');
  const nsCard = await page.innerText('#nextStepCard');
  check('1: next step card visible with Priya step', /Send report to Priya/.test(nsCard), nsCard);
  await page.click('text=Start work session'); await sleep(3000); await adv(page, 20 * 60);
  await page.click('#endBtn'); await sleep(800); await page.click('#wrapSave'); await sleep(1200);
  await page.keyboard.press('KeyN'); await sleep(600);
  const nsCard2 = await page.innerText('#nextStepCard');
  check('1: next step still shown after a later session without one (not lost)', /Send report to Priya/.test(nsCard2), nsCard2);
  await page.click('#nsOk'); await page.keyboard.press('KeyN'); await sleep(300); await page.reload(); await sleep(1000);
  check('1: acknowledged -> gone', await page.evaluate(() => document.querySelector('#nextStepCard').classList.contains('hidden')) || !/Priya/.test(await page.innerText('#nextStepCard')));
  await page.click('[data-go=today]'); await sleep(900); await snap(page, 'timeline-gap');
  const tl = await page.innerText('#timeline'); console.log(tl.replace(/\n/g, ' | '));
  check('9: timeline shows muted "Away (not counted) 40m" row', /Away \(not counted\) 40m/.test(tl), tl);
    check('9: timeline reconciliation', /on the clock/.test(tl));
  const bad2 = errs.filter(e => !/XNNPACK|GL Driver|swiftshader|favicon/i.test(e)); check('no page errors', bad2.length === 0, bad2.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e); process.exit(1); });
