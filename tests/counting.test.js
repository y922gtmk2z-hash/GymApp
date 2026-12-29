import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barText, countHelp, countLine, isPair, repsUnit, sideOf, timesLifted, weightUnit } from '../js/counting.js';
import { LIBRARY } from '../js/data.js';
import { howTo } from '../js/howto.js';
import { LB, loadKind, usesWeight } from '../js/units.js';
import { workoutVolume } from '../js/stats.js';

const ex = (id) => LIBRARY.find((e) => e.id === id);
const kg = { units: 'kg', barKg: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] };

test('a barbell weight is the total, and adds up in words', () => {
  assert.equal(weightUnit(ex('bench_bb'), 'kg'), 'kg with bar');
  assert.equal(barText(40, kg).text, '40 kg in total: 20 kg bar + 10 each side.');
  assert.equal(barText(100, kg).text, '100 kg in total: 20 kg bar + 25 + 15 each side.');
  assert.equal(barText(20, kg).text, '20 kg in total: just the bar.');
  assert.match(barText(null, kg).text, /bar included.*20 kg/);
  assert.match(barText(61, kg).text, /20 each side \(1 kg short\)/);
  assert.match(barText(21, kg).text, /no plates that fit/);
  assert.equal(barText(95 * LB, { ...kg, units: 'lb' }).text, '95 lb in total: 45 lb bar + 25 each side.');
  assert.match(countHelp(ex('squat_bb'), { settings: kg })[0][1], /20 kg bar with 10 kg on each side is 40 kg/);
  assert.match(countHelp(ex('squat_bb'), { settings: { ...kg, units: 'lb' } })[0][1], /45 lb bar with 25 lb on each side is 95 lb/);
});

test('a weight lighter than the bar asks whether the bar was counted', () => {
  assert.equal(barText(10, kg).low, true);
  assert.equal(barText(20, kg).low, false);
  assert.equal(barText(10, { ...kg, barKg: 8 }).low, false);
  assert.equal(barText(45 * LB, { ...kg, units: 'lb' }).low, false);
});

test('dumbbell curls: one dumbbell, and each arm\'s reps', () => {
  const c = ex('curl_db');
  assert.equal(weightUnit(c, 'kg'), 'kg each');
  assert.equal(repsUnit(c), 'per arm');
  assert.equal(countLine(c), 'Weight of one dumbbell. Reps for each arm.');
  const [[, w], [, r]] = countHelp(c, { settings: kg });
  assert.match(w, /not both added up/);
  assert.match(r, /10 left and 10 right is 10 reps/);
});

test('only what can be counted two ways gets a reminder', () => {
  assert.equal(countLine(ex('goblet_squat')), null);
  assert.equal(countLine(ex('leg_press')), null);
  assert.equal(countLine(ex('pushup')), null);
  assert.equal(countLine(ex('row_db')), 'Reps for each arm.');
  assert.equal(countLine(ex('split_squat_db'), { weight: false }), 'Reps for each leg.');
  assert.equal(countLine(ex('side_plank'), { timed: true }), 'Seconds for each side.');
  assert.equal(weightUnit(ex('pullup'), 'kg'), '+kg');
  assert.equal(countLine({ id: 'c1', equip: [['dumbbell']] }), 'Weight of one dumbbell.');
  assert.deepEqual(countHelp(ex('pushup'), { settings: kg }), []);
});

test('every built-in exercise is counted the way its how-to does it', () => {
  for (const e of LIBRARY) {
    const text = [...howTo(e.id).steps, howTo(e.id).avoid].join(' ');
    if (/Finish one side|both sides|switch sides|one way, then go back/i.test(text)) assert.ok(sideOf(e), `${e.id} is done one side at a time`);
    if (loadKind(e) === 'dumbbell') assert.equal(isPair(e), /dumbbells|(dumbbell|weight|kettlebell) (in each hand|at each side)/i.test(text), `${e.id}: one dumbbell or two?`);
    if (usesWeight(e)) assert.equal(countHelp(e, { settings: kg })[0][0], 'Weight', e.id);
  }
});

test('the total lifted counts both dumbbells and both sides', () => {
  const lifted = (exId) => workoutVolume({ exercises: [{ exId, sets: [{ kg: 10, reps: 10, done: true, warmup: false }] }] }).volume;
  assert.equal(lifted('bench_bb'), 100);
  assert.equal(lifted('goblet_squat'), 100, 'one dumbbell in both hands');
  assert.equal(lifted('bench_db'), 200, 'two dumbbells');
  assert.equal(lifted('curl_db'), 200, 'one dumbbell and ten reps for each arm');
  assert.equal(lifted('row_db'), 200, 'one dumbbell, both sides');
  assert.equal(lifted('split_squat_db'), 400, 'two dumbbells, both legs');
  assert.equal(lifted('my-own'), 100);
  assert.equal(timesLifted('side_plank'), 0, 'held, not lifted');
});
