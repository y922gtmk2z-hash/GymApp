// Saying things clearly: names that can be told apart, records worth having, holds that count up, and an example that looks real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameApart, newDay, plainName } from '../js/routine.js';
import { detectPRs } from '../js/stats.js';
import { startHold, holdState, otherSide } from '../js/timer.js';
import { ease } from '../js/day.js';
import { defaults } from '../js/schema.js';
import { withSampleData } from '../js/sample.js';
import { LIBRARY, findExercise, isTimed } from '../js/data.js';
import { gridOf, loadKind, usesWeight } from '../js/units.js';

const day = (id, muscles, more = {}) => ({ ...newDay({ muscles }), id, ...more });
const names = (ds) => { nameApart(ds); return ds.map((d) => d.name); };

test('workouts with the same muscles get a number each, and keep it', () => {
  const full = ['quads', 'chest', 'back', 'shoulders', 'hamstrings', 'core'];
  const ds = [day('a', full), day('b', full), day('c', ['chest']), day('d', full)];
  const [plain, , chest] = ds.map((d) => d.name);
  assert.deepEqual(names(ds), [`${plain} 1`, `${plain} 2`, chest, `${plain} 3`]);
  assert.deepEqual(names([ds[3], ds[0], ds[1]]), [`${plain} 3`, `${plain} 1`, `${plain} 2`], 'the order they\'re in changes nothing');
  assert.deepEqual(names([ds[0], ds[3]]), [`${plain} 1`, `${plain} 3`], 'nor does one going');
  assert.deepEqual(names([ds[3], day('e', full)]), [`${plain} 3`, `${plain} 1`]);
  assert.deepEqual(names([ds[3]]), [plain], 'on its own it needs no number');
  assert.equal(plainName(`${plain} 12`), plain);
  assert.deepEqual(names([day('f', full, { name: plain, named: true }), day('g', full)]), [plain, `${plain} 1`], 'a name someone gave is theirs alone');
  assert.deepEqual(names([day('h', full, { name: 'Leg day 2', named: true })]), ['Leg day 2']);
});

test('an extra rep on a small exercise is no record, but more weight is', () => {
  const w = (id, exId, kg, reps) => ({ id, date: `2026-11-0${id}`, exercises: [{ exId, sets: [{ kg, reps, done: true }] }] });
  const after = (exId, kg, reps) => detectPRs(w('3', exId, kg, reps), [w('1', exId, 20, 10), w('2', exId, 20, 10)]).length;
  assert.equal(after('curl_bb', 20, 12), 0);
  assert.ok(after('curl_bb', 22.5, 10));
  assert.ok(after('bench_bb', 20, 12), 'a big lift still counts either way');
});

test('a hold with nothing to aim for counts up until it\'s stopped', () => {
  const hold = startHold(0, 0, null, null, 0);
  const at = (sec) => holdState(hold, hold.startAt + sec * 1000);
  assert.equal(holdState(hold, hold.startAt - 1000).phase, 'ready');
  assert.deepEqual([at(5), at(47)].map((s) => [s.phase, s.left, s.held]), [['hold', 5, 5], ['hold', 47, 47]]);
  assert.equal(at(601).phase, 'done', 'it stops by itself if it\'s forgotten');
  const side = otherSide({ ...startHold(0, 0, 'side_plank', null, 0) }, 40, 0);
  assert.equal(holdState(side, side.startAt + 39000).phase, 'hold', 'the other side is as long as the first');
  assert.equal(holdState(side, side.startAt + 40000).phase, 'done');
});

test('a light workout never has the same warm-up twice', () => {
  const kind = loadKind(findExercise('bench_bb'));
  const set = (kg, reps, warmup) => ({ kg, reps, done: false, warmup });
  const e = { exId: 'bench_bb', repMin: 6, repMax: 10, suggestion: { kg: 50, reps: [8, 8, 8], reason: 'reps', grid: gridOf(kind, 'kg') }, sets: [set(20, 10, true), set(22.5, 5, true), set(30, 3, true), set(50, 8, false), set(50, 8, false), set(50, 8, false)] };
  const [light] = ease([e], findExercise, 'kg');
  const warm = light.sets.filter((s) => s.warmup).map((s) => s.kg);
  assert.equal(new Set(warm).size, warm.length, warm.join(', '));
});

test('the example has weights that make sense', () => {
  const s = withSampleData(defaults(), '2026-12-30');
  const heaviest = {};
  for (const w of s.workouts) for (const e of w.exercises) for (const x of e.sets) {
    if (!usesWeight(findExercise(e.exId)) || isTimed(e.exId)) assert.ok(!x.kg, `${e.exId} has no weight`);
    else { assert.ok(x.kg > 0, e.exId); heaviest[e.exId] = Math.max(heaviest[e.exId] || 0, x.kg); }
  }
  const of = (kind, type) => LIBRARY.filter((e) => heaviest[e.id] && loadKind(e) === kind && e.type === type).map((e) => heaviest[e.id]);
  assert.ok(Math.max(...of('dumbbell', 'isolation')) < Math.min(...of('barbell', 'compound')));
  assert.ok(heaviest.squat_bb > heaviest.ohp_bb);
});
