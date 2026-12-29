// Workouts someone made for themselves: filled in, limited to some weights, and never part of the plan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/mine.js';
import * as R from '../js/routine.js';
import * as Rot from '../js/rotation.js';
import { LIBRARY, MAIN_MUSCLES, defaultProfiles, findExercise } from '../js/data.js';
import { defaultFocus, defaults, migrate, validate } from '../js/schema.js';
import { plannedSets } from '../js/balance.js';
import { quietIds } from '../js/ideas.js';
import { report } from '../js/report.js';
import { isAvailable } from '../js/engine.js';
import { loadKind } from '../js/units.js';
import { routineOf } from './helpers.js';

const today = '2026-12-29';
const ctx = { goal: 'muscle', focus: defaultFocus(), supersets: false, pace: 0, library: LIBRARY, profiles: defaultProfiles(), settings: {}, prefs: {} };
const make = (muscles, o = {}) => M.musclesTo({ ...M.newMine({ profileId: 'gym', minutes: 45 }), ...o }, muscles, ctx);
const doing = (w, date, o = {}) => ({ id: date, date, startedAt: 1, endedAt: 2, durationSec: 60, place: 'gym', name: w.name, note: '', cardio: [], prs: [], mine: w.id, ...o,
  exercises: w.exercises.map((e) => ({ exId: e.exId, note: '', repMin: e.repMin, repMax: e.repMax, sets: [{ kg: 20, reps: 10, done: true }] })) });

test('picking muscles fills it in and names it, until it has a name of its own', () => {
  const w = make(['chest', 'back']);
  assert.equal(w.name, 'Chest & back');
  assert.ok(w.exercises.length >= 2 && w.exercises.every((e) => ['chest', 'back'].includes(e.muscle)));
  const named = M.musclesTo({ ...w, name: 'Sunday special', named: true }, ['quads'], ctx);
  assert.equal(named.name, 'Sunday special');
  assert.ok(named.exercises.length && named.exercises.every((e) => e.muscle === 'quads'));
});

test('limited to some weights, it uses only those, for every weight and every place', () => {
  for (const p of ctx.profiles) for (const t of M.KIT.filter((k) => p.equipment.includes(k))) {
    const w = make(MAIN_MUSCLES, M.kitTo({ ...M.newMine({ profileId: p.id, minutes: 60 }) }, [t], ctx.profiles));
    assert.ok(w.exercises.length >= 3, `${p.id} ${t}`);
    const can = M.placeFor(w, ctx.profiles);
    assert.deepEqual(can.equipment.filter((x) => M.KIT.includes(x)), [t]);
    for (const e of w.exercises) assert.ok(isAvailable(findExercise(e.exId), can), `${p.id} ${t} ${e.exId}`);
    for (const shuffle of [0, 1, 2, 5]) { // shuffled too, it's still that kind of workout
      const xs = M.fillMine({ ...w, shuffle }, ctx).day.exercises.map((e) => e.exId);
      assert.ok(xs.some((id) => loadKind(findExercise(id)) === t), `${p.id} ${t} ${shuffle}: ${xs}`);
    }
  }
});

test('all of the weights, or none, is no limit, and one the place hasn\'t got is dropped', () => {
  const w = M.newMine({ profileId: 'gym', minutes: 45 });
  const has = M.KIT.filter((t) => ctx.profiles.find((p) => p.id === 'gym').equipment.includes(t));
  assert.equal(M.kitTo(w, has, ctx.profiles).kit, undefined);
  const one = M.kitTo(w, ['dumbbell'], ctx.profiles);
  assert.deepEqual(one.kit, ['dumbbell']);
  assert.equal(M.kitTo(one, [], ctx.profiles).kit, undefined);
  const bare = [{ id: 'none', name: 'None', equipment: ['bodyweight'] }];
  assert.equal(M.kitTo({ ...one, profileId: 'none' }, ['dumbbell'], bare).kit, undefined);
});

test('exercises changed by hand stay when the muscles that need them do', () => {
  const w = make(['chest', 'back']);
  const mine = R.setExercises(w, w.exercises.slice(0, 1));
  const more = M.musclesTo(mine, [...mine.muscles, 'quads'], ctx);
  assert.deepEqual(more.exercises.find((e) => e.exId === mine.exercises[0].exId), mine.exercises[0]);
  assert.ok(more.exercises.some((e) => e.muscle === 'quads'));
});

test('today it has a stand-in for what\'s being rested, and fewer sets in a lighter week', () => {
  const w = make(['chest', 'back']);
  const exId = w.exercises[0].exId;
  const s = M.readyMine(w, ctx, { resting: [{ exId, since: today, until: '2027-01-12' }] });
  assert.ok(!s.exercises.some((e) => e.exId === exId));
  assert.equal(w.exercises[0].exId, exId);
  const sets = (x) => x.exercises.reduce((a, e) => a + e.sets, 0);
  const light = M.readyMine(w, ctx, { deload: true });
  assert.ok(sets(light) < sets(w) && light.deload);
  assert.equal(M.readyMine(w, ctx).deload, false);
});

test('one that trains something else leaves the plan as it was, and one that matches takes its turn', () => {
  const routine = routineOf(3);
  const st = (o = {}) => ({ ...defaults(), routine, onboarded: true, ...o });
  const order = (s) => Rot.upNext(s, today).map((d) => d.id);
  const [first] = routine.sessions;
  const other = make(['calves']);
  const at = { st: st(), today, library: LIBRARY };
  assert.deepEqual(plannedSets(routine, { ...at, st: st({ mine: [other] }) }), plannedSets(routine, at));
  assert.deepEqual(order(st({ mine: [other] })), order(st()));
  assert.equal(Rot.countsAs(st(), other.exercises.map((e) => e.exId)), null);
  assert.equal(order(st({ workouts: [doing(other, today)] }))[0], first.id);
  const like = make(first.muscles);
  assert.equal(Rot.countsAs(st(), like.exercises.map((e) => e.exId)).id, first.id);
  assert.notEqual(order(st({ workouts: [doing(like, today)] }))[0], first.id);
});

test('when it was last done comes from the workouts', () => {
  const w = make(['chest']);
  assert.deepEqual(M.mineDone([doing(w, '2026-12-20'), doing(w, '2026-12-27'), doing(w, '2026-12-22'), { id: 'x', date: today }]), { [w.id]: '2026-12-27' });
});

test('changing every rest changes these too, and their exercises count as chosen', () => {
  const w = make(['chest', 'back']);
  const st = { ...defaults(), mine: [w] };
  assert.ok(R.setRest(st, 45, { all: true }).mine[0].exercises.every((e) => e.restSec === 45));
  const id = LIBRARY.find((e) => e.seldom).id;
  assert.ok(quietIds(st).includes(id));
  assert.ok(!quietIds({ ...st, mine: [{ ...w, exercises: [{ exId: id }] }] }).includes(id));
});

test('older data gets an empty list, a broken one is refused, and Export for Claude lists them', () => {
  const { mine, ...old } = defaults();
  const up = migrate({ ...old, version: 16 });
  assert.deepEqual(up.mine, []);
  assert.deepEqual(validate(up), []);
  const w = { ...make(['chest']), name: 'Sunday special', named: true };
  assert.deepEqual(validate({ ...defaults(), mine: [w], workouts: [doing(w, today)] }), []);
  assert.ok(validate({ ...defaults(), mine: [{ id: 'a' }] }).length);
  assert.match(report({ ...defaults(), mine: [w] }, today), /## My own workouts\n[^#]+### Sunday special \(Gym\)\n- /);
  assert.doesNotMatch(report(defaults(), today), /My own workouts/);
});
