import { test } from 'node:test';
import assert from 'node:assert/strict';
import { atRest, burned, burnedByWeek } from '../js/burn.js';
import { ACTIVITIES, LIBRARY } from '../js/data.js';

const args = (o = {}) => ({ metrics: [{ date: '2026-12-01', weightKg: 80 }], settings: { heightCm: 178, born: 2001, standards: 'male', ...o }, library: LIBRARY, activities: ACTIVITIES });
const lift = (exId, n, kg, reps, o = {}) => ({ exId, ...o, sets: Array.from({ length: n }, () => ({ kg, reps, done: true, warmup: false })) });
const on = (date, exercises, cardio = []) => ({ id: date, date, exercises, cardio });

test('resting: Mifflin-St Jeor, with typical answers for what isn\'t known', () => {
  assert.equal(Math.round(atRest(80, { heightCm: 178, born: 2001, standards: 'male' }, '2026-12-01') * 1440), 1793);
  const known = atRest(105, { heightCm: 180, born: 1986, standards: 'male' }, '2026-12-01');
  assert.ok(Math.abs(atRest(105, { standards: 'male' }, '2026-12-01') / known - 1) < 0.05, 'height and age only move it a few percent');
});

test('a whole workout is close to what a formula from lab measurements gives', () => {
  // Lytle and others, 2019: seven exercises. For a man of 25, 178 cm and 80 kg with 12 kg of it fat.
  const w = on('2026-12-01', [lift('leg_press', 3, 100, 10), lift('leg_ext', 2, 40, 10), lift('lying_leg_curl', 2, 35, 10), lift('chest_press_m', 3, 45, 10), lift('lat_pulldown', 3, 45, 10), lift('shoulder_press_m', 2, 30, 10), lift('curl_bb', 2, 25, 10)]);
  const kg = w.exercises.reduce((a, e) => a + e.sets.reduce((b, s) => b + s.kg * s.reps, 0), 0);
  const lab = 0.874 * 178 - 0.596 * 25 - 1.016 * 12 + 1.638 * 68 + (2.461 * kg) / 1000 - 110.742;
  assert.ok(Math.abs(burned(w, args()).total / lab - 1) < 0.25, `${burned(w, args()).total} against ${lab}`);
});

test('what each exercise took adds up to the whole, and work adds to it', () => {
  const squat = lift('squat_bb', 4, 60, 10);
  const curl = lift('curl_db', 4, 10, 10);
  const b = burned(on('2026-12-02', [squat, curl], [{ activityId: 'bike', minutes: 20 }]), args());
  assert.equal(b.total, [...b.exercises, ...b.cardio].reduce((a, x) => a + x, 0));
  assert.ok(b.exercises[0] > b.exercises[1], 'big lifts take more');
  const only = (e) => burned(on('2026-12-02', [e]), args()).total;
  assert.ok(only(lift('squat_bb', 5, 60, 10)) > only(squat));
  assert.equal(only({ ...squat, restSec: 300 }), only(squat), 'a longer rest isn\'t more work');
  assert.ok(only({ ...curl, sets: curl.sets.map((s) => ({ ...s, done: false })) }) === 0, 'only what was done');
  for (const ex of LIBRARY) { const n = only(lift(ex.id, 3, 20, 10)); assert.ok(n >= 5 && n <= 80, `${ex.id}: ${n}`); }
});

test('cardio goes by distance when it makes sense for the time, or else by minutes', () => {
  const run = (c) => burned(on('2026-12-02', [], [{ activityId: 'run', ...c }]), args()).total;
  assert.equal(run({ minutes: 30, distanceKm: 5 }), 400);
  assert.equal(run({ minutes: 30, distanceKm: 50 }), run({ minutes: 30 }), 'a slip in the distance');
  assert.ok(burned(on('2026-12-02', [], [{ activityId: 'mine', minutes: 30 }]), args()).total > 0, 'one of their own');
});

test('it goes by the weight that day, and says nothing without one', () => {
  const w = (d) => on(d, [lift('squat_bb', 4, 60, 10)]);
  const metrics = [{ date: '2026-12-10', weightKg: 100 }, { date: '2026-11-01', weightKg: null }, { date: '2026-12-01', weightKg: 70 }];
  const at = (d) => burned(w(d), { ...args(), metrics }).total;
  assert.ok(at('2026-12-12') > at('2026-12-05'));
  assert.equal(at('2026-10-01'), at('2026-12-05'), 'before the first one, the first');
  assert.equal(burned(w('2026-12-02'), { ...args(), metrics: [] }), null);
  assert.equal(burnedByWeek([w('2026-12-02')], { ...args(), metrics: [] }), null);
  const by = burnedByWeek([w('2026-12-02'), w('2026-12-03'), w('2026-12-09')], args());
  assert.deepEqual(Object.keys(by), ['2026-11-30', '2026-12-07']);
  assert.equal(by['2026-11-30'], 2 * by['2026-12-07']);
});
