import test from 'node:test';
import assert from 'node:assert/strict';
import { readyMade } from '../js/quick.js';
import { estimateSessionSec, isAvailable } from '../js/engine.js';
import { liftFor } from '../js/goals.js';
import { lastDone } from '../js/rotation.js';
import { LIBRARY, STRENGTH_EQUIPMENT, findExercise } from '../js/data.js';
import { defaults, migrate, validate, VERSION } from '../js/schema.js';
import { addDays } from '../js/util.js';
import { routineOf } from './helpers.js';

const today = '2026-12-24';
const GYM = STRENGTH_EQUIPMENT;
const goal = (exId, o = {}) => ({ id: exId, exId, kind: 'kg', start: 53, target: 80, from: '2026-12-01', by: '2027-05-01', plan: true, ...o });
const did = (n, ...ids) => ({ id: `w${n}${ids[0]}`, date: addDays(today, -n), endedAt: 1, exercises: ids.map((exId) => ({ exId, sets: [{ kg: 40, reps: 8, done: true }] })) });
const make = (o = {}) => readyMade({ goals: [], workouts: [], library: LIBRARY, equipment: GYM, settings: defaults().settings, today, ...o });
const ids = (x) => x.session.exercises.map((e) => e.exId);
const keys = (xs) => xs.map((x) => x.key);

test('one goal: its lift first, two that help it, and another for what\'s rested', () => {
  const r = make({ goals: [goal('bench_bb')], workouts: [did(0, 'row_bb', 'curl_bb')] });
  assert.deepEqual(keys(r), ['goal:bench_bb', 'legs']);
  assert.equal(ids(r[0])[0], 'bench_bb');
  assert.deepEqual([...ids(r[0])].sort(), ['bench_bb', 'cgbp', 'ohp_bb']);
  assert.ok(r.every((x) => !x.tired && !x.hold && x.session.extra && x.session.exercises.length === 3));
  assert.deepEqual([r[0].session.exercises[0].repMin, r[0].session.exercises[0].repMax], [3, 6], 'heavy, like the plan has it');
});

test('a goal trained today or yesterday goes last and says so, and there are still two to do', () => {
  for (const n of [0, 1]) {
    const r = make({ goals: [goal('bench_bb')], workouts: [did(n, 'bench_db')] });
    const last = r[r.length - 1];
    assert.deepEqual([last.key, last.tired], ['goal:bench_bb', { muscles: ['chest'], date: addDays(today, -n) }]);
    assert.equal(r.filter((x) => !x.tired).length, 2);
  }
  assert.equal(make({ goals: [goal('bench_bb')], workouts: [did(2, 'bench_db')] })[0].key, 'goal:bench_bb');
});

test('one for each goal, the longest rested first, and no fillers needed', () => {
  const r = make({ goals: [goal('bench_bb'), goal('squat_bb')], workouts: [did(3, 'bench_bb'), did(6, 'squat_bb')] });
  assert.deepEqual(keys(r), ['goal:squat_bb', 'goal:bench_bb']);
  assert.equal(make({ goals: ['bench_bb', 'squat_bb', 'row_bb'].map((x) => goal(x)) }).length, 3);
  assert.deepEqual(keys(make({ goals: [goal('bench_bb', { done: '2026-12-20' })] })), keys(make()), 'one that\'s over doesn\'t count');
});

test('no goals: upper body, legs and full body, minus what was just trained', () => {
  assert.deepEqual(keys(make()), ['upper', 'legs', 'full']);
  assert.ok(!make()[0].fresh, 'nothing to go by yet');
  const r = make({ workouts: [did(1, 'squat_bb', 'rdl_bb')] });
  assert.ok(r.length >= 2 && r.every((x) => !x.tired && !x.session.exercises.some((e) => ['quads', 'hamstrings'].includes(e.muscle))));
  // Everything's been trained: still two, and honest about it.
  const all = make({ workouts: [did(0, 'squat_bb', 'rdl_bb', 'hip_thrust_bb', 'bench_bb', 'row_bb', 'ohp_bb', 'curl_bb', 'cgbp')] });
  assert.ok(all.length >= 2 && all.every((x) => x.tired));
});

test('always short, varied and possible, whatever the goal, place or shuffle', () => {
  const lifts = LIBRARY.filter((e) => e.type === 'compound').map((e) => e.id);
  for (const exId of lifts) for (const equipment of [GYM, ['dumbbell', 'bench'], []]) for (const shuffle of [0, 1, 5]) {
    const r = make({ goals: [goal(exId)], equipment, shuffle });
    const tag = `${exId} ${equipment.length} ${shuffle}`;
    assert.ok(r.length >= 2, tag);
    for (const x of r) {
      assert.equal(new Set(ids(x)).size, x.session.exercises.length, tag);
      assert.ok(ids(x).every((id) => isAvailable(findExercise(id), { equipment })), tag);
      assert.ok(x.session.exercises.every((e) => e.sets >= 2) && x.session.exercises.length <= 3, tag);
      assert.ok(estimateSessionSec(x.session) <= 20 * 60, `${tag} ${x.key} ${estimateSessionSec(x.session)}`);
    }
  }
  const [a, b] = [0, 1].map((shuffle) => ids(make({ goals: [goal('bench_bb')], shuffle })[0]));
  assert.equal(a[0], b[0]);
  assert.notDeepEqual(a, b, 'shuffle changes the helpers, never the lift');
});

test('a first pull-up trains what builds it, and is never a filler', () => {
  const g = goal('pullup', { kind: 'reps', start: 0, target: 3 });
  const [x] = make({ goals: [g] });
  assert.equal(ids(x)[0], 'assisted_pullup');
  for (const shuffle of [0, 1, 2]) assert.ok(make({ goals: [g, goal('bench_bb')], shuffle }).every((y) => !ids(y).includes('pullup')));
  const back = (o) => [0, 1, 2, 3].flatMap((shuffle) => make({ shuffle, ...o }).flatMap(ids));
  assert.ok(!back().some((id) => ['pullup', 'chinup'].includes(id)), 'not offered until one\'s been done');
  assert.ok(back({ workouts: [did(9, 'pullup')] }).includes('pullup'));
  assert.equal(liftFor(goal('bench_bb'), { library: LIBRARY, can: (e) => isAvailable(e, { equipment: ['dumbbell', 'bench'] }) }).exId, 'bench_db', 'the closest one here');
});

test('a goal waits while its test is this week, in a lighter week, or while the lift hurts', () => {
  const last = (o) => { const r = make({ goals: [goal('bench_bb')], ...o }); assert.ok(r.length >= 2); return r[r.length - 1]; };
  assert.equal(last({ goals: [goal('bench_bb', { by: '2026-12-27' })] }).hold, 'test');
  assert.equal(last({ lighter: true }).hold, 'light');
  assert.ok(make({ goals: [goal('bench_bb')], resting: [{ exId: 'bench_bb', since: today, until: today, use: null }], prefs: { exclude: ['bench_bb'] } }).every((x) => !x.goal));
});

test('a short one never takes a planned workout\'s turn, unless it grew into one', () => {
  const st = { ...defaults(), routine: { ...routineOf(3), since: { date: '2026-12-01', at: 0 } } };
  st.routine.sessions[0].muscles = ['chest', 'shoulders', 'triceps'];
  const w = did(0, 'bench_bb', 'ohp_bb', 'cgbp');
  const id = st.routine.sessions[0].id;
  const turn = (x) => id in lastDone({ ...st, workouts: [x] });
  assert.equal(turn(w), true, 'any other workout like it does');
  assert.equal(turn({ ...w, extra: true }), false);
  assert.equal(turn({ ...did(0, 'bench_bb', 'ohp_bb', 'cgbp', 'cable_fly'), extra: true }), true);
});

test('version 12 leaves past workouts alone, and checks the mark', () => {
  const s = { ...defaults(), version: 11, workouts: [did(3, 'bench_bb')] };
  const out = migrate(s);
  assert.equal(out.version, VERSION);
  assert.deepEqual(out.workouts, s.workouts);
  assert.deepEqual(validate(out), []);
  assert.ok(validate({ ...out, workouts: [{ ...did(1, 'bench_bb'), extra: 'yes' }] }).length);
});
