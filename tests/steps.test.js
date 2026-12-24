// The next weight for each exercise, and how close it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { earned, lighterSoon, nextFor, stepOf, steps } from '../js/steps.js';
import { withSampleData } from '../js/sample.js';
import { defaults } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { addDays, weekStart } from '../js/util.js';

const today = '2026-03-11';
const ex = (id) => LIBRARY.find((e) => e.id === id);
const plan = { sets: 3, repMin: 8, repMax: 12 };
const entry = (exId, kg, reps, o = {}) => ({ exId, repMin: 8, repMax: 12, restSec: 90, sets: reps.map((r) => ({ kg, reps: r, done: true })), ...o });
const workout = (date, exercises, o = {}) => ({ id: `w${date}`, date, endedAt: 1, place: 'gym', durationSec: 1, cardio: [], prs: [], exercises, ...o });
/** Bench at one weight three times a week apart, ending with these reps. */
function state(reps, { exId = 'bench_bb', kg = 60, n = 3, items = [exId] } = {}) {
  const s = withSampleData(defaults(), today);
  s.workouts = Array.from({ length: n }, (_, i) => workout(addDays(today, -7 * (n - 1 - i)), [entry(exId, kg, i === n - 1 ? reps : [8, 8, 8])]));
  Object.assign(s, { plans: {}, liftGoals: [], resting: [], lastDeloadWeek: null });
  s.routine = { ...s.routine, active: true, sessions: [{ id: 'd', name: 'D', profileId: 'gym', minutes: 45, muscles: ['chest'], exercises: items.map((id) => ({ exId: id, muscle: ex(id).primary, type: ex(id).type, restSec: 90, ...plan })) }] };
  return s;
}
const at = (s, id = 'bench_bb', o = {}) => stepOf(s, ex(id), plan, { today, ...o });

test('how close the next weight is, counted in reps', () => {
  const a = at(state([11, 10, 9]));
  assert.deepEqual([a.state, a.kg, a.to, a.toGo, a.finding], ['hold', 60, 62.5, 6, false]);
  const up = at(state([12, 12, 12]));
  assert.deepEqual([up.state, up.to, up.toGo], ['up', 62.5, 0]);
  assert.equal(at(state([12, 12, 12], { n: 2 })).finding, true, 'two sessions say little yet');
  assert.equal(at(state([12, 12, 12])).next.kg, nextFor(state([12, 12, 12]), ex('bench_bb'), plan, { today }).kg, 'what the workout opens with');
});

test('the effort logged changes what is ready', () => {
  const s = state([12, 12, 12]);
  const sets = s.workouts[2].exercises[0].sets;
  for (const x of sets) x.rir = 0;
  assert.deepEqual([at(s).state, at(s).toGo], ['hold', 0], 'at the limit: once more');
  for (const x of sets) x.rir = 4;
  assert.equal(at(s).to, 65, 'easy: two steps');
});

test('easing back, a new rep range and the heaviest there is', () => {
  const short = state([6, 6, 5]);
  short.workouts[1].exercises[0].sets.forEach((x) => { x.reps = 6; });
  assert.equal(at(short).state, 'down');
  assert.equal(stepOf(state([12, 12, 12]), ex('bench_bb'), { sets: 3, repMin: 3, repMax: 5 }, { today }).state, 'range');
  const home = { id: 'home', weights: { dumbbellMaxKg: 20 } };
  const db = state([10, 9, 9], { exId: 'bench_db', kg: 20 });
  db.workouts.forEach((w) => { w.place = 'home'; });
  assert.deepEqual([at(db, 'bench_db', { profile: home }).state, at(db, 'bench_db', { profile: home }).to], ['max', 20]);
  assert.equal(at(state([12, 12, 12], { exId: 'pushup', kg: 0 }), 'pushup'), null, 'no weight, nothing to say');
});

test('a long break starts the count again', () => {
  const s = state([10, 10, 10]);
  s.workouts[0].date = addDays(today, -90); s.workouts[1].date = addDays(today, -83);
  assert.deepEqual([at(s).sessions, at(s).finding], [1, true]);
});

test('the list: ready first, then the closest, then those still finding a level', () => {
  const s = state([12, 12, 12], { items: ['bench_bb', 'row_bb', 'squat_bb', 'ohp_bb', 'pushup'] });
  s.workouts.forEach((w) => w.exercises.push(entry('row_bb', 50, [9, 9, 9]), entry('squat_bb', 80, [12, 11, 11])));
  s.workouts[2].exercises.push(entry('ohp_bb', 30, [12, 12, 11]));
  assert.deepEqual(steps(s, LIBRARY, today).map((x) => x.exId), ['bench_bb', 'squat_bb', 'row_bb', 'ohp_bb']);
  s.resting = [{ exId: 'squat_bb', since: today, until: addDays(today, 7), use: null }];
  assert.ok(!steps(s, LIBRARY, today).some((x) => x.exId === 'squat_bb'), 'resting it');
  s.routine.active = false;
  assert.deepEqual(steps(s, LIBRARY, today).map((x) => x.exId), ['bench_bb', 'row_bb', 'ohp_bb'], 'no plan: what was done lately');
});

test('what a workout earned, or what is nearly there', () => {
  const s = state([12, 12, 12]);
  const done = () => earned(s, s.workouts[2], LIBRARY, today);
  assert.deepEqual([done().up.map((x) => [x.exId, x.to]), done().near], [[['bench_bb', 62.5]], null]);
  s.workouts[2].exercises[0].sets[2].reps = 10;
  assert.deepEqual([done().up, done().near.toGo], [[], 2]);
  s.workouts[2].exercises[0].sets[0].reps = 8;
  assert.equal(done().near, null, 'too far off to mention');
  s.workouts[2].exercises[0].eased = true;
  assert.deepEqual(done(), { up: [], near: null }, 'a lighter session earns nothing');
});

test('a lighter week comes first', () => {
  const s = state([12, 12, 12]);
  assert.equal(lighterSoon(s, today), null);
  s.lastDeloadWeek = addDays(weekStart(today), 7);
  assert.equal(lighterSoon(s, today), 'next');
  s.plans[weekStart(today)] = { deload: true, sessions: [] };
  assert.equal(lighterSoon(s, today), 'now');
});

test('how many lifts went better than last time', async () => {
  const { liftsUp } = await import('../js/steps.js');
  const was = workout(addDays(today, -7), [entry('bench_bb', 60, [8, 8, 8]), entry('row_bb', 50, [10, 10, 10]), entry('squat_bb', 80, [8, 8, 8]), entry('pullup', 0, [5, 4])]);
  const run = (exercises, before = [was]) => { const w = workout(today, exercises); return liftsUp({ ...defaults(), workouts: [...before, w] }, w, LIBRARY); };
  assert.deepEqual(run([entry('bench_bb', 62.5, [8, 8, 7]), entry('row_bb', 50, [11, 10, 10]), entry('squat_bb', 80, [8, 8, 8]), entry('pullup', 0, [6, 4])]), { up: 3, of: 4 });
  assert.deepEqual(run([entry('bench_bb', 57.5, [12, 12, 12]), entry('row_bb', 50, [10, 10, 10, 10])]), { up: 0, of: 2 }, 'neither a lighter weight nor an extra set is doing better');
  assert.deepEqual(run([entry('deadlift', 100, [5])]), { up: 0, of: 0 }, 'the first time has nothing to compare with');
  assert.deepEqual(run([entry('bench_bb', 100, [8], { eased: true })]), { up: 0, of: 0 });
});
