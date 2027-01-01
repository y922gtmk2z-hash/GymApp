// How ready someone is for a bodyweight exercise, from everything else they do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildWith, gains, moreReps, readyFor, weightAt } from '../js/ready.js';
import { LIBRARY } from '../js/data.js';
import { addDays } from '../js/util.js';

const today = '2026-03-11';
const ago = (d) => addDays(today, -d);
const ex = (id) => LIBRARY.find((e) => e.id === id);
const W = (d, sets, o = {}) => ({ id: 'w' + d + Object.keys(sets).join(), date: ago(d), endedAt: 1, place: 'gym', cardio: [], ...o,
  exercises: Object.entries(sets).map(([exId, [kg, reps]]) => ({ exId, sets: [{ kg, reps, done: true }] })) });
const base = { library: LIBRARY, today, metrics: [{ date: ago(5), weightKg: 80 }] };

test('a first pull-up is worth a try from a pulldown of about 0.8 of your weight', () => {
  const at = (kg, o = {}) => readyFor(ex('pullup'), { ...base, workouts: [W(3, { lat_pulldown: [kg, 1] })], since: ago(20), ...o });
  assert.deepEqual([at(60).ready, at(60).need, at(70).ready, at(70).why], [false, 64, true, 'strength']);
  assert.equal(at(60, { metrics: [{ date: ago(5), weightKg: 74 }] }).ready, true, 'losing weight helps too');
  assert.deepEqual([at(70, { metrics: [] }).ready, at(70, { metrics: [] }).weight], [false, null], 'no guessing your weight');
  assert.equal(at(70, { tried: ago(10) }).ready, false, 'not straight after a try that didn\'t come off');
  assert.equal(at(70, { tried: ago(21) }).ready, true);
  assert.equal(readyFor(ex('pushup'), { ...base, workouts: [W(3, { bench_bb: [55, 1] })], since: ago(20) }).why, 'strength');
});

test('without a pulldown, a clear gain or enough time is reason to have a go', () => {
  const rows = (now) => [50, 45].map((d) => W(d, { cs_row_db: [20, 10], curl_db: [10, 10] })).concat([20, 10, 3].map((d) => W(d, { cs_row_db: [now, 10], curl_db: [10, 10] })));
  const r = (now, o) => readyFor(ex('pullup'), { ...base, metrics: [], workouts: rows(now), since: ago(40), ...o });
  assert.equal(r(24).why, 'gain');
  assert.equal(r(20).why, null);
  const long = Array.from({ length: 8 }, (_, i) => W(3 + i * 5, { cs_row_db: [20, 10] }));
  assert.equal(readyFor(ex('pullup'), { ...base, metrics: [], workouts: long, since: ago(45) }).why, 'time');
  assert.equal(readyFor(ex('pullup'), { ...base, metrics: [], workouts: long.slice(0, 3), since: ago(45) }).why, null, 'not if it hasn\'t been trained');
});

test('more reps, once everything else has moved on since they were reached', () => {
  const run = (pull, o = {}, reps = 6) => moreReps(ex('pullup'), { ...base, ...o, workouts: [
    ...[60, 45, 38].map((d) => W(d, { lat_pulldown: [60, 8], row_bb: [60, 8] })), ...[35, 20, 6].map((d) => W(d, { pullup: [0, reps] })),
    ...[17, 9, 3].map((d) => W(d, { lat_pulldown: [pull, 8], row_bb: [pull, 8] }))] });
  const m = run(66);
  assert.deepEqual([m.now, m.target, m.since], [6, 7, ago(35)]);
  assert.deepEqual(m.gain.lifts.map((x) => x.exId), ['lat_pulldown', 'row_bb'], 'closest first');
  assert.equal(run(60), null, 'nothing has moved');
  assert.equal(run(55), null);
  assert.ok(run(90).target <= 9, 'never a leap');
  assert.ok(run(66, { metrics: [{ date: ago(40), weightKg: 84 }, { date: ago(2), weightKg: 80 }] }).target > m.target, 'lighter counts');
  assert.equal(moreReps(ex('plank'), { ...base, workouts: [] }), null);
  assert.equal(moreReps(ex('lat_pulldown'), { ...base, workouts: [W(3, { lat_pulldown: [60, 8] })] }), null);
});

test('gains: the same place, the right muscles, and one odd number doesn\'t decide it', () => {
  const ws = [W(50, { lat_pulldown: [60, 8], bench_bb: [60, 8], chinup: [0, 5] }), W(45, { row_bb: [60, 8] }), W(10, { lat_pulldown: [90, 8] }, { place: 'other' }), W(5, { lat_pulldown: [63, 8], row_bb: [120, 8], bench_bb: [90, 8], chinup: [0, 8] })];
  const g = gains(ex('pullup'), { workouts: ws, library: LIBRARY, since: ago(40), today });
  assert.deepEqual(g.lifts.map((x) => x.exId).sort(), ['chinup', 'lat_pulldown', 'row_bb']);
  assert.equal(Math.round(g.lifts.find((x) => x.exId === 'lat_pulldown').pct), 5, 'the other gym\'s machine is left out');
  assert.ok(g.pct < 16, `row's leap is capped: ${g.pct}`);
  assert.equal(gains(ex('pullup'), { workouts: [], library: LIBRARY, since: ago(40), today }), null);
  assert.equal(weightAt([{ date: ago(300), weightKg: 80 }], today), null, 'too old to go by');
  assert.equal(buildWith(ex('pullup'), LIBRARY, () => true).id, 'assisted_pullup');
  assert.equal(buildWith(ex('pullup'), LIBRARY, (e) => e.id !== 'assisted_pullup').id, 'lat_pulldown', 'without the machine');
  assert.equal(buildWith(ex('nordic_curl'), LIBRARY, () => true).primary, 'hamstrings');
});
