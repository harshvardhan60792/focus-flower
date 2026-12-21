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
assert.equal(w.streakInfo([mkd(2)], nowWed).count, 0, 'a freeze never starts a streak at today');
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
console.log('unit: all passed');
