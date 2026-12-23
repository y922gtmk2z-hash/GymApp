import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/record.js';

const set = (kg, reps) => ({ kg, reps, done: true });
const w = (date, kg, o = {}) => ({ id: date, date, durationSec: 3600, exercises: [{ exId: o.id || 'bench', sets: [set(kg, 5), set(kg, 5)] }], cardio: [{ minutes: 10, distanceKm: 1.5 }], prs: [], ...o });
const base = { goals: [{ from: '2000-01-03', n: 1 }], exMuscle: () => 'chest', name: (x) => x, targets: { chest: { min: 2 } }, today: '2026-03-20' };
const weekly = (from, n, kg) => Array.from({ length: n }, (_, i) => { const d = new Date(`${from}T12:00Z`); d.setUTCDate(d.getUTCDate() + 7 * i); return w(d.toISOString().slice(0, 10), kg(i)); });

test('months shift across years', () => {
  assert.equal(R.shiftMonth('2026-01', -1), '2025-12');
  assert.equal(R.shiftMonth('2025-12', 1), '2026-01');
  assert.equal(R.monthName('2025-12'), 'December');
});

test('totals add up, and an app left open counts as three hours at most', () => {
  const t = R.totals([w('2026-02-01', 100), { ...w('2026-02-03', 50), durationSec: 9 * 3600 }]);
  assert.deepEqual([t.workouts, t.days, t.minutes, t.volume, t.sets, t.reps, t.cardio, t.km], [2, 2, 240, 1500, 4, 20, 20, 3]);
});

test('a month shows what improved, what stalled and one change', () => {
  const up = weekly('2026-01-05', 8, (i) => 80 + i * 2);
  const flat = weekly('2026-01-06', 8, () => 60).map((x) => ({ ...x, id: x.id + 'f', exercises: [{ ...x.exercises[0], exId: 'row' }] }));
  const r = R.monthReview('2026-02', { ...base, workouts: [...up, ...flat] });
  assert.equal(r.improved[0].exId, 'bench');
  assert.equal(r.stuck[0].exId, 'row');
  assert.equal(r.change.kind, 'lift');
  assert.match(r.change.text, /^row stayed/);
  assert.equal(r.before.workouts, 8);
  assert.equal(R.monthReview('2025-11', { ...base, workouts: up }), null);
  assert.equal(R.monthReview('2026-03', { ...base, workouts: [...up, w('2026-03-02', 99)] }).partial, true);
});

test('the one change goes: turning up, then a neglected muscle, then a stuck lift, then nothing', () => {
  const up = weekly('2026-01-05', 8, (i) => 80 + i * 2);
  assert.equal(R.monthReview('2026-02', { ...base, workouts: up, goals: [{ from: '2000-01-03', n: 3 }] }).change.kind, 'days');
  assert.equal(R.monthReview('2026-02', { ...base, workouts: up, targets: { chest: { min: 2 }, back: { min: 8 } } }).change.kind, 'muscle');
  assert.equal(R.monthReview('2026-02', { ...base, workouts: up }).change.kind, 'none');
  // Time off doesn't count as not turning up.
  const away = [{ from: '2026-02-02', to: '2026-02-28' }];
  assert.notEqual(R.monthReview('2026-02', { ...base, workouts: up, away, goals: [{ from: '2000-01-03', n: 3 }] }).change.kind, 'days');
});

test('the year: totals, best run, favourites and gains', () => {
  const ws = weekly('2025-01-07', 20, (i) => 60 + i);
  const y = R.yearReview(2025, { ...base, workouts: ws });
  assert.equal(y.totals.workouts, 20);
  assert.equal(y.longest, 20);
  assert.equal(y.weekday, 2);
  assert.equal(y.exercise[0], 'bench');
  assert.equal(y.muscle[0], 'chest');
  assert.ok(y.gains[0].pct > 20);
  assert.equal(y.months.reduce((a, m) => a + m.n, 0), 20);
  assert.equal(R.yearReview(2024, { ...base, workouts: ws }), null);
});

test('this time last year needs workouts then and now', () => {
  const then = weekly('2025-03-10', 3, () => 80);
  const now = weekly('2026-03-02', 3, () => 100);
  const r = R.lastYear({ workouts: [...then, ...now], today: '2026-03-20' });
  assert.equal(r.lifts[0].pct, 25);
  assert.equal(R.lastYear({ workouts: now, today: '2026-03-20' }), null);
});

test('totals you can picture', () => {
  assert.equal(R.likeWhat(500), null);
  assert.equal(R.likeWhat(5500), 'About the weight of an elephant.');
  assert.equal(R.likeWhat(36000), 'About the weight of 3 double-decker buses.');
});
