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
console.log('unit: all passed');
