// Pure-function checks for src/worklog.js (durations, labels, streak). Run: node tests/unit.mjs
import * as w from '../src/worklog.js';
import assert from 'node:assert/strict';
const now = new Date(2026, 11, 21, 15, 0).getTime(), D = 86400000;
const mk = (daysAgo, focused, k = {}) => ({ id: Math.random(), kind: 'work', date: now - daysAgo * D, end: now - daysAgo * D + 600e3, focused, total: 600, ...k });
assert.deepEqual([0, 5, 45, 59.6, 60, 100, 1500, 3700].map(w.dur), ['0s', '5s', '45s', '1m', '1m', '2m', '25m', '1h 02m']);
assert.deepEqual([0, 20, 1500, 3600, 5400, 40000, 90000].map(w.hoursLabel), ['0h', '20s', '25m', '1h', '1.5h', '11h', '24h+']);
assert.equal(w.streak([mk(0, 400), mk(1, 300), mk(2, 1200)], now), 3);
assert.equal(w.streak([mk(0, 400), mk(1, 240), mk(2, 1200)], now), 1, 'a 4-minute day breaks the streak');
assert.equal(w.streak([mk(1, 600), mk(2, 600)], now), 2, 'nothing yet today does not break it');
assert.equal(w.streak([mk(0, 150), mk(0, 160, { kind: undefined })], now), 1, 'study + work add up');
assert.equal(w.streak([{ kind: 'work', date: now - 2 * D, end: now, focused: 3 * 3600, total: 100 }], now), 3, 'long span is split over its days');
assert.match(w.spanLabel({ kind: 'work', date: now, end: now + 20000 }), /^\d\d:\d\d · 20s$/);
assert.match(w.spanLabel({ kind: 'work', date: now, end: now + 3600e3 }, ' - '), /^\d\d:\d\d - \d\d:\d\d$/);
// streak freeze: one missed day per Monday-Sunday week is bridged; two misses in a week, or a missed day with nothing before it, are not
const nowWed = new Date(2026, 11, 23, 15, 0).getTime();                       // Wed 23 Dec 2026
const mkd = (daysAgo, focused = 600) => ({ id: Math.random(), kind: 'work', date: nowWed - daysAgo * D, end: nowWed - daysAgo * D + 600e3, focused, total: 600 });
let si = w.streakInfo([mkd(0), mkd(2), mkd(3)], nowWed);
assert.equal(si.count, 3, 'Tue missed (frozen): Wed + Mon + Sun'); assert.equal(si.frozen.length, 1); assert.equal(si.freezeLeft, false);
si = w.streakInfo([mkd(0), mkd(3)], nowWed);
assert.equal(si.count, 1, 'two missed days in a row cannot be bridged');
si = w.streakInfo([mkd(0), mkd(1), mkd(3), mkd(5)], nowWed);                  // Wed ok, Tue ok, Mon missed (freeze), Sun ok, Sat missed -> previous week: freeze again
assert.deepEqual([si.count, si.frozen.length], [4, 2], 'a new week gets a new freeze');
si = w.streakInfo([mkd(0), mkd(2), mkd(4)], nowWed);                          // Tue + Sun? Tue missed (freeze, Mon-Sun week), Mon ok, Sun ok(prev week) ... Sat missed -> prev week freeze, Fri none
assert.equal(si.frozen.length >= 1, true);
si = w.streakInfo([mkd(1), mkd(2), mkd(4)], nowWed);                          // nothing yet today: Tue, Mon ok, Sun missed (freeze: week of Sun), Sat ok
assert.deepEqual([si.count, si.frozen.length, si.freezeLeft], [3, 1, true]);
assert.equal(w.streakInfo([], nowWed).count, 0);
// round 7: the freeze bridges yesterday even before today has 5 focused minutes (shown streak = through yesterday + today once it qualifies)
si = w.streakInfo([mkd(2)], nowWed);                                           // Mon ok, Tue missed, today (Wed) still empty
assert.deepEqual([si.count, si.frozen.length, si.todayDone], [1, 1, false], 'yesterday is bridged before today qualifies');
si = w.streakInfo([mkd(0), mkd(2)], nowWed);
assert.deepEqual([si.count, si.frozen.length, si.todayDone], [2, 1, true], 'today counts once it qualifies');
si = w.streakInfo([mkd(0, 200), mkd(2)], nowWed);
assert.deepEqual([si.count, si.frozen.length], [1, 1], 'under 5 minutes today: streak is still the one through yesterday');
assert.equal(w.streakInfo([mkd(3)], nowWed).count, 0, 'two missed days (Tue + today pending is fine, Mon missed) cannot be bridged');
assert.equal(w.streakInfo([mkd(1), mkd(2)], nowWed).frozen.length, 0, 'no freeze used when yesterday counted');
// weekStart is Monday
assert.equal(new Date(w.weekStart(nowWed)).getDay(), 1);
// evening reminder rules
const at20 = new Date(2026, 11, 21, 20, 30).getTime();
assert.equal(w.shouldRemind({ on: true, time: '20:00', now: at20, focusedSec: 120, lastDay: '' }), true);
assert.equal(w.shouldRemind({ on: true, time: '20:00', now: at20, focusedSec: 400, lastDay: '' }), false, 'enough focus today');
assert.equal(w.shouldRemind({ on: true, time: '21:00', now: at20, focusedSec: 0, lastDay: '' }), false, 'before the time');
assert.equal(w.shouldRemind({ on: true, time: '20:00', now: at20, focusedSec: 0, lastDay: '2026-12-21' }), false, 'once per day');
assert.equal(w.shouldRemind({ on: false, time: '20:00', now: at20, focusedSec: 0, lastDay: '' }), false);
// weekly report lists end-of-day highlights
assert.match(w.weeklyReport([mk(0, 600)], [], now, 4 * 3600, { [w.isoDate(now)]: { highlights: ['Shipped export'] } }), /Highlights[\s\S]*Shipped export/);
// ---- round 7 ----
// one duration / date format
assert.deepEqual([40, 2700, 11700, 3600].map(w.dur), ['40s', '45m', '3h 15m', '1h 00m']);
assert.match(w.dateLabel(now, now), /^[A-Z][a-z]{2},? (21 Dec|Dec 21)$/, w.dateLabel(now, now));
assert.match(w.dateLabel(now - 400 * D, now), /\d{4}/, 'other years show the year');
// camera coverage
assert.equal(w.coverageOf({ camSec: 1000, trackedSec: 620 }), 62);
assert.equal(w.coverageOf({}), null, 'old sessions: unknown');
assert.equal(w.coverageNote({ camSec: 1000, trackedSec: 620 }), 'Camera tracked 62% of this session');
assert.equal(w.coverageNote({ camSec: 1000, trackedSec: 950 }), '', 'no note at 90% and above');
assert.equal(w.coverageNote({ camSec: 1000, trackedSec: 900 }), '');
// reconciliation: the parts always add up to the wall clock
const t0 = new Date(2026, 11, 21, 9, 0).getTime();
let rc = w.reconcile({ startedAt: t0, endedAt: t0 + 4 * 3600e3 + 16 * 60e3, focused: 7800, offTask: 300, meeting: 1800, away: 2460, breaks: 600 });
assert.equal(rc.focused + rc.offTask + rc.meeting + rc.away + rc.breaks + rc.notCounted, rc.wall);
assert.equal(rc.wall, 4 * 3600 + 16 * 60); assert.equal(rc.notCounted, 4 * 3600 + 16 * 60 - 7800 - 300 - 1800 - 2460 - 600);
assert.match(w.reconcileText(rc), /^focused 2h 10m .*meetings 30m .*away 41m .*breaks 10m .*not counted \d+m = 4h 16m on the clock$/, w.reconcileText(rc));
rc = w.reconcile({ startedAt: t0, endedAt: t0 + 60e3, focused: 90 });                  // parts longer than the clock (rounding): the clock stretches, never negative
assert.equal(rc.notCounted, 0); assert.equal(rc.wall, 90);
assert.equal(w.reconcileOf({}), '');
// discarded gaps show up as "away (not counted)" rows
const gs = { gaps: [{ from: t0, to: t0 + 2400e3, ms: 2400e3, choice: 'discard' }, { from: t0 + 1, to: t0 + 5000, choice: 'break' }] };
assert.deepEqual(w.discardedGaps(gs).map((g) => g.ms), [2400e3]);
assert.equal(w.discardedGaps(gs, t0 + 2 * D).length, 0, 'only gaps on that day');
// next step: the latest session WITH an unseen next step, not just the latest session (needs a tiny localStorage shim)
const mem = {}; globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; }, get length() { return Object.keys(mem).length; }, key: (i) => Object.keys(mem)[i] };
const st = await import('../src/store.js');
const ws = (id, daysAgo, nextStep, k = {}) => ({ id, kind: 'work', topic: id, date: now - daysAgo * D, end: now - daysAgo * D + 600e3, focused: 600, tasks: [], nextStep, ...k });
st.saveSessions([ws('a', 2, 'Send report to Priya'), ws('b', 1, 'Fix export'), ws('c', 0, '')]);
assert.equal(st.pendingNextStep().id, 'b', 'a later session without a next step does not hide it');
st.ackNextStep('b');
assert.equal(st.pendingNextStep(), null, 'acknowledging the newest also retires the older, superseded one');
st.saveSessions([ws('a', 2, 'Send report to Priya'), ws('b', 1, '  '), ws('c', 0, '')]);
assert.equal(st.pendingNextStep().id, 'a', 'blank next steps are skipped');
st.ackNextStep('a'); assert.equal(st.pendingNextStep(), null, 'once acknowledged it does not come back');
// backup labels carry the day's own count
const rn = Date.now(), wr = (id, daysAgo) => ({ ...ws(id, 0, ''), date: rn - daysAgo * D });
for (const k of Object.keys(mem)) delete mem[k];
st.saveSessions([wr('a', 1.5), wr('b', 0), wr('c', 0)]);   // 1.5 days ago is never today
st.autoBackup();
const lb = st.listAutoBackups()[0];
assert.deepEqual([lb.sessions, lb.onDay], [3, 2]);
console.log('unit: all passed');
