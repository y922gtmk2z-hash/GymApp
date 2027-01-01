import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/charts.js';
import { setShares } from '../js/data.js';
import * as S from '../js/stats.js';

test('nice ticks', () => {
  assert.deepEqual(C.niceTicks(0, 100, 4), [0, 50, 100]);
  assert.deepEqual(C.niceTicks(78.3, 85.6, 4), [78, 80, 82, 84, 86]);
  assert.ok(C.niceTicks(5, 5).length >= 2);
  assert.deepEqual(C.niceTicks(NaN, 3), []);
});

test('scale and path', () => {
  const s = C.scale(0, 10, 0, 100);
  assert.equal(s(5), 50);
  assert.equal(C.scale(1, 1, 0, 100)(1), 50);
  assert.equal(C.pathD([[0, 0], [10, 5.25]]), 'M0.0,0.0L10.0,5.3');
});

test('line chart maps dates and values into the viewBox', () => {
  const pts = [{ x: '2026-11-01', y: 80 }, { x: '2026-11-08', y: 79 }, { x: '2026-11-15', y: 78 }];
  const { svg, hits } = C.lineChart({ series: [{ points: pts, cls: 's0' }], target: 75, from: '2026-11-01', to: '2026-11-15', width: 300, height: 200 });
  assert.match(svg, /^<svg class="chart" viewBox="0 0 300 200"/);
  assert.match(svg, /class="target"/);
  assert.equal(hits.length, 3);
  assert.ok(hits[0].px < hits[1].px && hits[1].px < hits[2].px);
  assert.ok(hits[0].py < hits[2].py, 'higher values are higher on screen');
  for (const h of hits) { assert.ok(h.px >= 0 && h.px <= 300); assert.ok(h.py >= 0 && h.py <= 200); }
  assert.equal(C.lineChart({ series: [{ points: [] }], from: 'a', to: 'b' }).svg, '');
});

test('bar chart', () => {
  const { svg, hits } = C.barChart({ bars: [{ label: 'A', y: 2 }, { label: 'B', y: 4 }], target: 3 });
  assert.equal((svg.match(/class="colbar/g) || []).length, 2);
  assert.ok(hits[1].py < hits[0].py);
});

test('ranges and filtering', () => {
  assert.equal(C.rangeStart('3m', '2026-11-28'), '2026-08-30');
  assert.equal(C.rangeStart('3m', '2026-11-28', '2026-11-10'), '2026-11-10', 'no empty space before the first one');
  assert.deepEqual(['2026-11-10', '2026-10-29', '2026-10-28', undefined].map((d) => C.hasRanges('2026-11-28', d)), [false, false, true, false], 'once there\'s more than a month');
  assert.deepEqual(C.RANGES.map((r) => r.label), ['1M', '3M', '1Y', 'Start']);
  assert.deepEqual([C.rangeAgo('1m', '2026-11-28', '2026-10-01'), C.rangeAgo('3m', '2026-11-28', '2026-10-01'), C.rangeAgo('all', '2026-11-28', '2020-01-01')], ['a month ago', null, null], 'a range longer than the history is since the start');
  assert.equal(C.rangeStart('all', '2026-11-28', '2025-01-01'), '2025-01-01');
  assert.deepEqual(C.filterRange([{ x: '2026-10-01' }, { x: '2026-11-05' }], '2026-11-01', '2026-11-28'), [{ x: '2026-11-05' }]);
});

test('target progress either direction', () => {
  assert.equal(C.targetProgress(90, 85, 80), 50);
  assert.equal(C.targetProgress(100, 110, 120), 50);
  assert.equal(C.targetProgress(100, 90, 120), 0);
  assert.equal(C.targetProgress(100, 130, 120), 100);
});

test('weekly aggregation uses Monday weeks across a year boundary', () => {
  const w = (date, sets) => ({ id: date, date, exercises: [{ exId: 'b', sets: sets.map((r) => ({ kg: 50, reps: r, done: true })) }] });
  const ws = [w('2026-12-28', [5, 5]), w('2027-01-03', [5]), w('2027-01-04', [5, 5, 5])];
  const by = S.weeklySetsByMuscle(ws, () => setShares({ primary: 'chest', secondary: ['triceps'] }));
  assert.deepEqual(by, { '2026-12-28': { chest: 3, triceps: 1.5 }, '2027-01-04': { chest: 3, triceps: 1.5 } }, 'a muscle that helps gets half');
  assert.deepEqual(S.weeklySetsByMuscle(ws, () => setShares(undefined)), {}, 'an exercise that\'s gone counts for nothing');
  assert.deepEqual(S.sessionsByWeek(ws), { '2026-12-28': 2, '2027-01-04': 1 });
  assert.deepEqual(S.weeksBetween('2026-12-30', '2027-01-12'), ['2026-12-28', '2027-01-04', '2027-01-11']);
  assert.equal(S.volumeByWeek(ws)['2027-01-04'], 750);
});

test('week over week change', () => {
  const m = [{ date: '2026-11-10', weightKg: 82 }, { date: '2026-11-11', weightKg: 82 }, { date: '2026-11-16', weightKg: 81 }, { date: '2026-11-18', weightKg: 81 }];
  assert.deepEqual(S.weekOverWeek(m, 'weightKg', '2026-11-18'), { cur: 81, prev: 82, delta: -1 });
});

test('levels on a line chart: the next one is drawn when it fits, and said when it would squash the line', () => {
  const at = (ys, marks) => C.lineChart({ series: [{ points: ys.map((y, i) => ({ x: `2026-11-0${i + 1}`, y })) }], marks: marks.map((y) => ({ y, label: `L${y}`, far: `far ${y}` })), from: '2026-11-01', to: '2026-11-05' }).svg;
  const has = (svg, ...xs) => xs.map((x) => svg.includes(`>${x}<`));
  assert.deepEqual(has(at([0, 10, 20], [12, 30, 70]), 'L12', 'L30', 'L70', 'far 70'), [true, true, false, false], 'passed and next, not the one after');
  assert.deepEqual(has(at([0, 2, 4], [54, 90]), 'L54', 'far 54', 'far 90'), [false, true, false]);
  assert.ok(!at([50, 55, 60], [10]).includes('class="mark"'), 'out of view below');
  assert.ok(!at([0, 1], []).includes('mark'));
});

test('an estimate is evened out, and never drawn under what was really lifted', () => {
  assert.deepEqual(C.smooth([40, 60]), [40, 60], 'nothing to even out');
  const s = C.smooth([40, 50, 42, 52, 44, 54]);
  assert.deepEqual([s[0], s.at(-1)], [40, 54], 'where it started and where it is now stay as they are');
  const swing = (ys) => ys.slice(1).reduce((a, y, i) => a + Math.abs(y - ys[i]), 0);
  assert.ok(swing(s) < swing([40, 50, 42, 52, 44, 54]) / 2);
  const day = (i) => `2026-11-0${i + 1}`;
  const pts = [[40, 50], [45, 46], [40, 50]].map(([y, est], i) => ({ x: day(i), y, est }));
  const { svg, hits } = C.lineChart({ series: [{ points: pts }], unit: ' kg', from: day(0), to: day(2) });
  assert.match(svg, /class="est"/);
  assert.equal(hits.length, 3);
  assert.equal(hits[1].label, '2 Nov 2026: 45 kg, could be about 46 kg');
  assert.match(C.lineChart({ series: [{ points: pts.slice(0, 1) }], from: day(0), to: day(0) }).svg, /est-edge/);
  // The curve stays between its points.
  const ctrl = C.curveD([[0, 10], [10, 50], [20, 50], [30, 20]]).match(/-?[\d.]+/g).map(Number).filter((_, i) => i % 2);
  assert.ok(Math.min(...ctrl) >= 10 && Math.max(...ctrl) <= 50);
  assert.doesNotMatch(C.lineChart({ series: [{ points: [{ x: day(0), y: 1 }, { x: day(1), y: 2 }] }], from: day(0), to: day(1) }).svg, /class="est/);
});

test('a fixed scale has a name on every step, wherever the line is', () => {
  const steps = ['Weak', 'Capable', 'Strong', 'Powerful'].map((label, i) => ({ y: i + 1, label }));
  for (const y of [1, 1.4, 4]) {
    const { svg, hits } = C.lineChart({ series: [{ points: [{ x: '2026-11-01', y }, { x: '2026-11-15', y }] }], steps, from: '2026-11-01', to: '2026-11-15' });
    for (const s of steps) assert.ok(svg.includes(`>${s.label}</text>`));
    assert.ok(hits[0].py >= 10 && hits[0].py <= 168, 'inside the graph');
  }
});

test('several lines have their names where they end, never on top of each other', () => {
  const pts = (y) => [{ x: '2026-11-01', y }, { x: '2026-11-15', y }];
  for (const at of [[70, 72, 90, 120], [70, 70, 70, 70], [20, 100, 100, 101]]) {
    const { svg, hits } = C.lineChart({ series: at.map((y, i) => ({ points: pts(y), cls: `lift l${i}`, end: `Lift ${i}`, name: `lift ${i}` })), from: '2026-11-01', to: '2026-11-20' });
    const ys = at.map((_, i) => Number(svg.match(new RegExp(` y="([\\d.]+)">Lift ${i}<`))[1])).sort((a, b) => a - b);
    ys.slice(1).forEach((y, i) => assert.ok(y - ys[i] >= 12.9, `${at}: ${ys}`));
    assert.ok(hits.every((x) => x.apart));
  }
});

test('years of weeks still have a bar each, inside the graph', () => {
  for (const n of [1, 13, 53, 160, 400]) {
    const { svg, hits } = C.barChart({ bars: Array.from({ length: n }, (_, i) => ({ label: String(i), y: 5 })), read: (b) => `week ${b.label}` });
    assert.equal((svg.match(/colbar/g) || []).length, n);
    assert.ok(!/h-|NaN/.test(svg), `${n} bars`);
    assert.equal(hits.at(-1).label, `week ${n - 1}`);
  }
});
