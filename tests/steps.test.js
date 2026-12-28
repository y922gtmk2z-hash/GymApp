// The next weight for each exercise, and how close it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askFor, earned, lighterSoon, nextFor, soon, stepFor, stepOf, wentLight } from '../js/steps.js';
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

test('reps left, logged before that was taken out, change nothing', () => {
  for (const rir of [0, 4]) {
    const s = state([12, 12, 12]);
    for (const x of s.workouts[2].exercises[0].sets) x.rir = rir;
    assert.deepEqual([at(s).state, at(s).to], ['up', 62.5]);
  }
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

test('one lift: as it comes up in the plan, or as it was last done', () => {
  const s = state([12, 12, 12], { items: ['bench_bb', 'row_bb', 'pushup'] });
  s.workouts.forEach((w) => w.exercises.push(entry('row_bb', 50, [9, 9, 9]), entry('squat_bb', 80, [12, 11, 11])));
  const of = (id) => { const x = stepFor(s, LIBRARY, today, id); return x && [x.state, x.kg]; };
  assert.deepEqual([of('bench_bb')[0], of('row_bb')], ['up', ['hold', 50]]);
  assert.deepEqual([of('squat_bb'), of('pushup'), of('nothing')], [null, null, null], 'not in the plan, no weight, or gone');
  s.resting = [{ exId: 'row_bb', since: today, until: addDays(today, 7), use: null }];
  assert.equal(of('row_bb'), null, 'resting it');
  s.routine.active = false;
  assert.deepEqual(of('squat_bb'), ['hold', 80], 'no plan: as it was last done');
});

test('what a workout earned', () => {
  const s = state([12, 12, 12]);
  const done = () => earned(s, s.workouts[2], LIBRARY, today);
  assert.deepEqual(done().map((x) => [x.exId, x.to]), [['bench_bb', 62.5]]);
  s.workouts[2].exercises[0].sets[2].reps = 10;
  assert.deepEqual(done(), []);
  s.workouts[2].exercises[0].sets[2].reps = 12;
  s.workouts[2].exercises[0].eased = true;
  assert.deepEqual(done(), [], 'a lighter session earns nothing');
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

test('pushing goes up early only when it is a few reps away', () => {
  const near = (reps, o) => soon(state(reps), [entry('bench_bb', 60, [9, 9, 9], o)], LIBRARY, { today });
  assert.deepEqual(near([12, 11, 10]), { bench_bb: 62.5 });
  assert.deepEqual(near([11, 10, 9]), {}, 'six reps is too many');
  assert.deepEqual(near([12, 12, 12]), {}, 'earned already: the plan goes up by itself');
  assert.deepEqual(near([12, 11, 10], { test: {} }), {});
});

test('lighter on purpose? Only when the usual weight was never touched', () => {
  const s = state([10, 10, 10]);
  const ask = (kg, reps, o = {}) => wentLight(s, [{ ...entry('bench_bb', kg, reps), suggestion: { kg: 60, reps: [11, 11, 11], reason: 'reps' }, ...o }], LIBRARY, 'gym').length;
  assert.equal(ask(50, [10, 10, 10]), 1);
  assert.equal(ask(57.5, [10, 10, 10]), 0, 'close enough');
  assert.equal(ask(50, [20, 20, 20]), 0, 'lighter, but no easier');
  const drop = entry('bench_bb', 60, [6, 9]);
  drop.sets[1].kg = 50;
  assert.equal(ask(0, [], { sets: drop.sets }), 0, 'started at the usual weight: a hard day');
  assert.equal(ask(50, [10, 10, 10], { suggestion: { kg: 50, reps: [10], reason: 'layoff' } }), 0, 'what the app asked for');
  for (const o of [{ eased: true }, { test: {} }, { suggestion: null }]) assert.equal(ask(50, [10, 10, 10], o), 0);
  assert.equal(wentLight(s, [{ ...entry('pushup', 0, [5]), suggestion: { kg: 0, reps: [12], reason: 'reps' } }], LIBRARY, 'gym').length, 0);
});

test('a goal asks for exactly what the next workout opens with', () => {
  const s = state([11, 10, 9]);
  assert.deepEqual(askFor(s, LIBRARY, today, 'bench_bb'), (({ kg, reps }) => ({ kg, reps }))(nextFor(s, ex('bench_bb'), plan, { today, profile: s.profiles.find((p) => p.id === 'gym') })));
  assert.equal(askFor(s, LIBRARY, today, 'squat_bb'), null, 'not in the plan');
});

test('lifts that fell short say what happens next, from the same rule as the next workout', async () => {
  const { fellShort, nextFor } = await import('../js/steps.js');
  const st = { ...defaults(), onboarded: true };
  const w = (date, kg, reps) => ({ id: date, date, endedAt: 1, place: 'gym', cardio: [], prs: [], exercises: [{ exId: 'bench_bb', repMin: 6, repMax: 10, restSec: 90, sets: reps.map((r) => ({ kg, reps: r, done: true, warmup: false })) }] });
  const run = (...ws) => { st.workouts = ws; const last = ws.at(-1); return fellShort(st, last, LIBRARY, last.date); };
  const [one] = run(w('2026-03-01', 50, [6, 6, 6]), w('2026-03-04', 52.5, [6, 4, 3]));
  assert.deepEqual([one.exId, one.min, one.low], ['bench_bb', 6, [{ kg: 52.5, reps: 4 }, { kg: 52.5, reps: 3 }]]);
  assert.deepEqual(one.next, nextFor(st, LIBRARY.find((e) => e.id === 'bench_bb'), { sets: 3, repMin: 6, repMax: 10 }, { today: '2026-03-04', profile: st.profiles.find((p) => p.id === 'gym') }));
  assert.deepEqual(run(w('2026-03-01', 50, [6, 6, 6])), [], 'in the range is what was asked');
});
