// Every workout: made from answers or by hand, limited to some weights, and in the plan only when it's put there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/mine.js';
import * as R from '../js/routine.js';
import * as Rot from '../js/rotation.js';
import { LIBRARY, MAIN_MUSCLES, defaultProfiles, findExercise } from '../js/data.js';
import { defaultFocus, defaults, migrate, validate } from '../js/schema.js';
import { plannedSets } from '../js/balance.js';
import { quietIds } from '../js/ideas.js';
import { nextFor } from '../js/steps.js';
import { report } from '../js/report.js';
import { estimateSessionSec, isAvailable } from '../js/engine.js';
import { loadKind } from '../js/units.js';
import { routineOf } from './helpers.js';

/** Whole minutes, at the usual pace. */
const sessionMinutes = (w) => Math.round(estimateSessionSec(w) / 60);
const today = '2026-12-29';
const ctx = { goal: 'muscle', focus: defaultFocus(), supersets: false, pace: 0, library: LIBRARY, profiles: defaultProfiles(), settings: {}, prefs: {} };
const make = (muscles, o = {}) => M.build({ ...M.newMine({ profileId: 'gym', minutes: 45 }), ...o, muscles }, ctx).day;
const ids = (w) => w.exercises.map((e) => e.exId);
const doing = (w, date, o = {}) => ({ id: date, date, startedAt: 1, endedAt: 2, durationSec: 60, place: 'gym', name: w.name, note: '', cardio: [], prs: [], mine: w.id, ...o,
  exercises: w.exercises.map((e) => ({ exId: e.exId, note: '', repMin: e.repMin, repMax: e.repMax, sets: [{ kg: 20, reps: 10, done: true }] })) });

test('the answers fill it in and names it, until it has a name of its own', () => {
  const w = make(['chest', 'back']);
  assert.equal(w.name, 'Chest & back');
  assert.ok(w.exercises.length >= 2 && w.exercises.every((e) => ['chest', 'back'].includes(e.muscle)));
  const named = make(['quads'], { ...w, name: 'Sunday special', named: true });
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
      const xs = M.build({ ...w, shuffle }, ctx).day.exercises.map((e) => e.exId);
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

test('no equipment means none, wherever it is', () => {
  for (const p of ctx.profiles) {
    const w = make(MAIN_MUSCLES, M.kitTo(M.newMine({ profileId: p.id, minutes: 45 }), [M.BARE], ctx.profiles));
    assert.ok(w.exercises.length >= 4, p.id);
    for (const id of ids(w)) assert.ok(findExercise(id).equip.some((alt) => alt.every((t) => t === 'bodyweight')), id);
  }
});

test('a full body workout with kettlebells is mostly kettlebells', () => {
  for (const shuffle of [0, 1, 2, 3]) for (const minutes of [30, 45, 60]) {
    const w = make(MAIN_MUSCLES, { minutes, shuffle, kit: ['kettlebell'] });
    const kb = ids(w).filter((id) => findExercise(id).equip.some((alt) => alt.includes('kettlebell')));
    assert.ok(kb.length / w.exercises.length >= 0.75, `${minutes} ${shuffle}: ${ids(w)}`);
  }
});

test('how heavy it is brings its own reps and rests, and it fits the time', () => {
  const settings = { restDefaults: { compound: 30, isolation: 30 } };
  const at = (heft, minutes = 60) => M.build({ ...M.newMine({ profileId: 'gym', minutes }), heft, muscles: ['chest', 'back', 'biceps'] }, { ...ctx, settings }).day;
  const bench = (w) => w.exercises.find((e) => e.exId === 'bench_bb');
  const say = (e) => [e.repMin, e.repMax, e.restSec];
  assert.deepEqual(say(bench(at('heavy'))), [4, 6, 180]);
  assert.deepEqual(say(bench(at('medium'))), [8, 12, 90]);
  assert.deepEqual(say(bench(at('light'))), [12, 20, 60]);
  assert.deepEqual(say(bench(at('heavy', 30))), [4, 6, 120], 'no time for long rests');
  for (const heft of M.HEAVY) for (const minutes of M.MINUTES) {
    const w = at(heft, minutes);
    assert.ok(w.exercises.length >= 2 && sessionMinutes(w) <= minutes, `${heft} ${minutes}: ${ids(w)} takes ${sessionMinutes(w)}`);
    assert.deepEqual(validate({ ...defaults(), mine: [w] }), []);
  }
});

test('what there was no time for leaves out muscles something else in it works', () => {
  const { day, missing } = M.build({ ...M.newMine({ profileId: 'gym', minutes: 30 }), muscles: MAIN_MUSCLES }, ctx);
  const works = day.exercises.flatMap((e) => { const x = findExercise(e.exId); return [x.primary, ...x.secondary]; });
  assert.ok(missing.length && missing.every((m) => !works.includes(m)));
  assert.deepEqual(MAIN_MUSCLES.filter((m) => !works.includes(m)), MAIN_MUSCLES.filter((m) => missing.includes(m)));
});

test('what it must have is always in it, and brings its muscle along', () => {
  for (const shuffle of [0, 1, 4]) {
    const w = make(['quads', 'glutes'], { must: ['curl_db'], shuffle, minutes: 30 });
    assert.ok(ids(w).includes('curl_db') && w.muscles.includes('biceps'), String(ids(w)));
    assert.ok(w.exercises.some((e) => e.muscle === 'quads'));
  }
  assert.ok(ids(make([], { must: ['turkish_getup'] })).includes('turkish_getup'), 'seldom suggested, but asked for');
});

test('between two as good, it goes for the one done before', () => {
  const none = make(['back'], { minutes: 15 });
  const other = 'tbar_row';
  assert.ok(!ids(none).includes(other));
  const w = M.build({ ...M.newMine({ profileId: 'gym', minutes: 15 }), muscles: ['back'] }, { ...ctx, known: [other] }).day;
  assert.ok(ids(w).includes(other));
});

test('chosen for them: a goal that\'s rested, or what was trained longest ago', () => {
  const did = (date, ...xs) => ({ id: date, date, exercises: xs.map((exId) => ({ exId, sets: [{ kg: 20, reps: 10, done: true }] })) });
  const pick = (workouts, goals = []) => M.choose({ goals, workouts, library: LIBRARY, today });
  assert.equal(pick([]).why, 'all');
  const push = did('2026-12-20', 'bench_bb');
  const pull = did('2026-12-22', 'lat_pulldown');
  const legs = did('2026-12-24', 'squat_bb');
  assert.ok(pick([push, pull, legs]).muscles.includes('chest'));
  assert.ok(pick([did('2026-12-28', 'bench_bb'), pull, legs]).muscles.includes('back'));
  const goal = [{ id: 'g', exId: 'squat_bb' }];
  assert.deepEqual([pick([push, pull, legs], goal).why, pick([push, pull, legs], goal).exId], ['goal', 'squat_bb']);
  assert.equal(pick([push, pull, did('2026-12-28', 'squat_bb')], goal).why, 'rested', 'not when it was yesterday');
  const bare = (workouts) => M.choose({ goals: goal, workouts, library: LIBRARY, today, bare: true }).muscles;
  assert.ok(['chest', 'back', 'core'].every((m) => bare([did('2026-12-28', 'squat_bb')]).includes(m)) && !bare([did('2026-12-28', 'squat_bb')]).includes('quads'), 'with nothing to lift, all that\'s rested');
  assert.equal(pick([did(today, 'bench_bb'), did(today, 'lat_pulldown'), did(today, 'squat_bb')]).why, 'all');
});

test('heavy and light turns of one exercise each go up on their own', () => {
  const ex = findExercise('lat_pulldown');
  const heavy = { sets: 3, repMin: 4, repMax: 6 };
  const light = { sets: 3, repMin: 12, repMax: 20 };
  const st = { ...defaults(), workouts: [] };
  const add = (date, plan, kg, reps) => st.workouts.push({ id: date, date, startedAt: 1, endedAt: 2, profileId: 'gym', cardio: [], prs: [], exercises: [{ exId: ex.id, repMin: plan.repMin, repMax: plan.repMax, sets: [0, 1, 2].map(() => ({ kg, reps, done: true })) }] });
  const next = (plan, on = today) => nextFor(st, ex, plan, { today: on, profile: ctx.profiles[0] });
  add('2026-12-10', { repMin: 8, repMax: 12 }, 45, 10);
  assert.ok(next(heavy, '2026-12-12').kg > 45 && next(heavy, '2026-12-12').reason === 'range');
  assert.ok(next(light, '2026-12-12').kg < 45);
  add('2026-12-13', heavy, 50, 6);
  add('2026-12-16', light, 35, 20);
  assert.ok(next(heavy).kg > 50 && next(heavy).reason === 'increase', JSON.stringify(next(heavy)));
  assert.ok(next(light).kg > 35 && next(light).kg < 45, JSON.stringify(next(light)));
  assert.equal(nextFor(st, findExercise('kb_press'), heavy, { today }), null, 'never a guess for one that\'s new');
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
  for (const bad of [{ heft: 'huge' }, { must: 'curl_db' }, { kit: 'none' }]) assert.ok(validate({ ...defaults(), mine: [{ ...w, ...bad }] }).length, JSON.stringify(bad));
  assert.match(report({ ...defaults(), mine: [w] }, today), /## My other workouts\n[^#]+### Sunday special \(Gym\)\nMade to be medium weight\.\n- /);
  assert.doesNotMatch(report(defaults(), today), /My other workouts/);
});

test('version 19 marks the ones made by hand, and nothing else', () => {
  const built = { ...make(['chest']), shuffle: 0 };
  const { shuffle, ...hand } = make(['back']);
  const before = make(['quads']);
  const { heft, shuffle: _s, ...old } = before;
  const up = migrate({ ...defaults(), version: 18, mine: [built, hand, old] });
  assert.deepEqual(up.mine.map((w) => !!w.own), [false, true, false]);
  assert.deepEqual(validate(up), []);
  assert.ok(validate({ ...defaults(), mine: [{ ...built, own: 'yes' }] }).length);
});
