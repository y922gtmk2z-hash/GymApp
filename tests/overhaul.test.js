import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import * as R from '../js/routine.js';
import * as Q from '../js/quick.js';
import * as G from '../js/streak.js';
import { exerciseSvg, bodySvg, exerciseLevels, combinedLevels } from '../js/bodymap.js';
import { ICON_NAMES, iconSvg } from '../js/icons.js';
import { LIBRARY, ACTIVITIES, MAIN_MUSCLES, MUSCLES, EQUIPMENT, findExercise } from '../js/data.js';
import { defaults, migrate, validate } from '../js/schema.js';
import { addDays } from '../js/util.js';
import { saveSession } from '../js/rotation.js';
import { routineOf } from './helpers.js';

const st = defaults();
const WK = '2026-12-21';
const NEXT = '2026-12-28';
const args = (o = {}) => ({ weekStart: WK, goal: 'muscle', focus: st.builder.focus, library: LIBRARY, routine: routineOf(3), ...o });
const ex = (id) => LIBRARY.find((e) => e.id === id);
const muscleOf = (id) => findExercise(id)?.primary;

// ---------- Artwork ----------

test('every exercise has an icon that highlights its main muscle', () => {
  for (const e of LIBRARY) assert.match(exerciseSvg(e), /bm-m l3/, e.id);
  for (const m of MUSCLES) assert.match(bodySvg({ [m]: 3 }), /l3/, m);
  assert.match(exerciseSvg({ primary: 'core' }), /l3/); // custom exercise with no extras
});

test('every cardio activity has its own icon', () => {
  for (const a of ACTIVITIES) assert.ok(ICON_NAMES.includes(a.id), a.id);
  assert.equal(iconSvg('unknown'), iconSvg('heart'));
});

test('muscle levels: main beats supporting', () => {
  assert.deepEqual(exerciseLevels(ex('bench_bb')), { triceps: 1, shoulders: 1, chest: 3 });
  assert.equal(combinedLevels([ex('bench_bb'), ex('pushdown')]).triceps, 3);
});

// ---------- Own plan ----------

test('edits saved for every time are there the next time, exactly', () => {
  const plan = E.buildWeek(args());
  const id = plan.sessions[0].id;
  let xs = plan.sessions[0].exercises;
  xs = R.list.patch(xs, 0, { sets: 5, repMin: 4, repMax: 6, restSec: 200 });
  xs = R.list.remove(xs, 1);
  xs = R.list.add(xs, ex('hammer_curl'), 'muscle');
  xs = R.list.move(xs, 2, -1);
  plan.sessions[0].exercises = xs;
  const routine = saveSession(routineOf(3), plan.sessions[0]);
  const next = E.buildWeek(args({ weekStart: NEXT, routine }));
  assert.deepEqual(next.sessions[0].exercises, xs);
  assert.equal(next.sessions.length, plan.sessions.length);
  assert.deepEqual(next.sessions[1].exercises, plan.sessions[1].exercises);
  assert.notEqual(next.sessions[0].id, id);
});

test('a plan from scratch works for 1 to 7 days, with deload', () => {
  const mk = (n) => ({ active: true, sessions: Array.from({ length: n }, (_, i) => R.newDay({ name: `Day ${i + 1}`, exercises: R.list.add([], ex('squat_bb'), 'strength') })) });
  for (let n = 1; n <= 7; n++) assert.equal(E.buildWeek(args({ routine: mk(n) })).sessions.length, n);
  assert.equal(E.buildWeek(args({ routine: mk(1), deload: true })).sessions[0].exercises[0].sets, 2);
  const inactive = { ...mk(1), active: false };
  assert.throws(() => E.buildWeek(args({ routine: inactive })), RangeError);
});

test('list edits keep ranges valid and split supersets that are no longer neighbours', () => {
  let xs = ['bench_bb', 'row_bb', 'curl_bb'].reduce((a, id) => R.list.add(a, ex(id), 'muscle'), []);
  assert.equal(R.list.patch(xs, 0, { repMin: 20 })[0].repMax, 20);
  assert.equal(R.list.patch(xs, 0, { repMax: 2 })[0].repMin, 2);
  assert.equal(R.list.patch(xs, 0, { sets: 0 })[0].sets, 1);
  xs = R.list.pair(xs, 0);
  assert.equal(xs[0].group, xs[1].group);
  assert.ok(R.list.move(xs, 1, 1).every((e) => !e.group));
  assert.ok(R.list.unpair(xs, 0).every((e) => !e.group));
  // Dragging: one exercise moves, the rest keep their order.
  const ids = (l) => l.map((e) => e.exId).join();
  assert.equal(ids(R.list.moveTo(xs, 0, 2)), 'row_bb,curl_bb,bench_bb');
  assert.equal(ids(R.list.moveTo(xs, 2, 0)), 'curl_bb,bench_bb,row_bb');
  assert.ok(R.list.moveTo(xs, 2, 0).slice(1).every((e) => e.group === 'A'), 'a pair that stays together stays a superset');
  assert.ok(R.list.moveTo(xs, 2, 1).every((e) => !e.group), 'dropping between a pair splits it');
  assert.equal(ids(R.list.moveTo(xs, 0, 9)), ids(xs));
});

test('muscles on and off for one session: what stays is untouched, and turning one back on returns the same exercises', () => {
  const [mon, wed, fri] = E.buildWeek(args()).sessions;
  const c = { ...ctx, prefs: {}, profile: st.profiles.find((p) => p.id === 'gym') };
  const was = R.musclesIn(wed.exercises);
  assert.ok(was.includes('back') && was.includes('biceps') && !was.includes('shoulders'));

  const more = R.pickMuscles(wed.exercises, [...was, 'shoulders'], [mon, fri], c);
  assert.deepEqual(more.exercises.slice(0, wed.exercises.length), wed.exercises);
  assert.deepEqual(more.added.map((e) => [e.muscle, e.sets]), [['shoulders', 3], ['shoulders', 3]]);
  const elsewhere = [mon, fri].flatMap((s) => s.exercises.map((e) => e.exId));
  assert.ok(more.added.every((e) => !elsewhere.includes(e.exId)));
  assert.match(R.setExercises(wed, more.exercises).name, /shoulders/i, 'the name follows');

  const less = R.pickMuscles(more.exercises, [...was.filter((m) => m !== 'back'), 'shoulders'], [mon, fri], c);
  assert.ok(less.removed.length && less.removed.every((e) => e.muscle === 'back') && !less.added.length);
  const again = R.pickMuscles(less.exercises, [...was, 'shoulders'], [mon, fri], c, { back: less.removed });
  assert.deepEqual(again.added.map((e) => e.exId), less.removed.map((e) => e.exId));

  const back = wed.exercises.map((e) => e.exId);
  const put = R.pickMuscles(R.pickMuscles(wed.exercises, was.filter((m) => m !== 'back'), [], c).exercises, was, [], c, { back: less.removed }, back);
  assert.deepEqual(put.exercises, wed.exercises, 'a slip is undone by tapping again, order and all');

  assert.equal(R.extraFor(LEGS, wed.exercises, [], c).length, 4, 'legs is one exercise each');
  assert.deepEqual(R.extraFor(['shoulders'], [], [], { ...c, deload: true }).map((e) => e.sets), [2, 2], 'lighter weeks stay light');
  const first = R.extraFor(['shoulders'], [], [], c)[0].exId;
  assert.ok(R.extraFor(['shoulders'], [], [], { ...c, prefs: { exclude: [first] } }).every((e) => e.exId !== first));
  assert.deepEqual(R.extraFor(['shoulders'], [], [], { ...c, library: LIBRARY.filter((e) => e.primary !== 'shoulders') }), []);
  assert.deepEqual(R.pickMuscles(wed.exercises, [], [], c).exercises, []);
});

// ---------- Quick workout ----------

const quick = (o) => Q.buildQuick({ minutes: 30, muscles: ['chest', 'back'], equipment: EQUIPMENT, library: LIBRARY, settings: st.settings, ...o });

test('quick workout fits the time, uses only chosen muscles and equipment', () => {
  for (const minutes of Q.QUICK_MINUTES) for (const [, , muscles] of Q.MUSCLE_PRESETS) for (const equipment of [EQUIPMENT, ['dumbbell'], []]) {
    for (const supersets of [false, true]) for (const goal of E.GOALS) {
      const { session } = quick({ minutes, muscles, equipment, supersets, goal });
      if (!session) continue;
      const tag = `${minutes} ${muscles} ${equipment} ${supersets} ${goal}`;
      assert.ok(session.exercises.length >= 1, tag);
      assert.ok(E.estimateSessionSec(session) <= minutes * 60, `${tag}: ${E.estimateSessionSec(session)}`);
      for (const e of session.exercises) {
        assert.ok(muscles.includes(e.muscle), tag);
        assert.ok(E.isAvailable(ex(e.exId), { equipment }), tag);
      }
      assert.equal(new Set(session.exercises.map((e) => e.exId)).size, session.exercises.length, tag);
    }
  }
});

test('quick workout: shuffle varies it, exclusions hold, impossible asks explain themselves', () => {
  const a = quick({}).session.exercises.map((e) => e.exId);
  assert.notDeepEqual(quick({ shuffle: 1 }).session.exercises.map((e) => e.exId), a);
  assert.deepEqual(quick({}).session.exercises.map((e) => e.exId), a);
  assert.ok(!quick({ prefs: { exclude: ['bench_bb'] } }).session.exercises.some((e) => e.exId === 'bench_bb'));
  const none = quick({ muscles: ['back'], equipment: [], prefs: { exclude: LIBRARY.filter((e) => e.primary === 'back').map((e) => e.id) } });
  assert.equal(none.session, null);
  assert.match(none.warnings[0], /back/);
  assert.match(quick({ minutes: 10, muscles: [...MUSCLES] }).warnings.join(), /Not enough time/);
  assert.equal(quick({ muscles: ['biceps', 'triceps'] }).session.name, 'Quick arms');
});

test('fresh muscles are those not trained in the last three days', () => {
  const ws = [{ date: '2026-12-20', exercises: [{ exId: 'bench_bb' }] }, { date: '2026-12-10', exercises: [{ exId: 'squat_bb' }] }];
  const f = Q.freshMuscles(ws, muscleOf, '2026-12-22');
  assert.ok(!f.includes('chest') && f.includes('quads'));
});

test('short on time: session shrinks to fit and keeps something to do', () => {
  const s = E.buildWeek(args()).sessions[0];
  for (const m of [15, 20, 30]) {
    const r = E.shortenSession(s, m, st.builder.focus);
    assert.ok(r.exercises.length >= 1 && E.estimateSessionSec(r) <= m * 60, String(m));
  }
});

test('short on time keeps the big lifts and any priority muscle', () => {
  const s = E.buildWeek(args({ routine: { active: true, sessions: R.fillAll([R.newDay({ muscles: MUSCLES, minutes: 90 })], ctx) } })).sessions[0];
  const liked = { ...st.builder.focus, biceps: 'priority' };
  const curls = E.buildWeek(args({ focus: liked, routine: { active: true, sessions: R.fillAll([R.newDay({ muscles: MUSCLES, minutes: 90 })], { ...ctx, focus: liked }) } })).sessions[0];
  const kept = E.shortenSession(s, 20, st.builder.focus).exercises.map((e) => e.muscle);
  assert.ok(kept.includes('quads') && kept.includes('back') && kept.includes('chest'), kept.join());
  assert.ok(E.shortenSession(curls, 20, liked).exercises.some((e) => e.muscle === 'biceps'));
});

// ---------- Weekly goal and streak ----------

const wo = (date) => ({ id: 'w' + date, date, endedAt: 1, prs: [], cardio: [], exercises: [{ exId: 'bench_bb', sets: Array.from({ length: 5 }, () => ({ kg: 50, reps: 8, done: true, warmup: false })) }] });
const g = (workouts, today, o = {}) => G.streakState({ workouts, goals: [{ from: '2000-01-03', n: 2 }], today, ...o });
/** n weeks of two sessions starting at WK0. */
const WK0 = '2026-09-07';
const weeks = (list) => list.flatMap((i) => [wo(addDays(WK0, i * 7)), wo(addDays(WK0, i * 7 + 2))]);

test('a new user has no streak, and a goal of three days', () => {
  assert.deepEqual(G.streakState({ today: '2026-12-22' }), { streak: 0, best: 0, week: { goal: 3, days: 0, hit: false, away: false } });
});

test('streak counts weeks that met the goal; an unfinished current week does not break it', () => {
  assert.equal(g(weeks([0, 1, 2]), addDays(WK0, 21)).streak, 3);
  assert.equal(g(weeks([0, 1, 2]), addDays(WK0, 29)).streak, 0);
  const again = g(weeks([0, 1, 2, 4]), addDays(WK0, 31));
  assert.deepEqual([again.streak, again.best], [1, 3]);
});

test('this week: days, whether the goal is met, and sets by muscle', () => {
  assert.deepEqual(g(weeks([0, 1]), addDays(WK0, 9)).week, { goal: 2, days: 2, hit: true, away: false });
  assert.equal(g(weeks([0, 1]), addDays(WK0, 8)).week.days, 1, 'nothing after today counts');
});

test('changing the weekly goal leaves past weeks alone', () => {
  const goals = G.setGoal([{ from: '2000-01-03', n: 2 }], addDays(WK0, 21), 5);
  assert.equal(g(weeks([0, 1, 2]), addDays(WK0, 21), { goals }).streak, 3);
  assert.equal(G.goalFor(goals, WK0), 2);
  assert.equal(G.goalFor(goals, addDays(WK0, 21)), 5);
});

// ---------- Schema ----------

test('migrates a version 2 document to version 3 and keeps the training-day count as the goal', () => {
  const v2 = defaults();
  for (const k of ['routine', 'quick', 'game']) delete v2[k];
  v2.version = 2;
  v2.builder.days = [{ weekday: 1 }, { weekday: 3 }];
  const s = migrate(v2);
  assert.deepEqual(validate(s), []);
  assert.equal(G.goalFor(s.game.goals, WK), 2);
  assert.equal(s.routine, null);
  s.routine = { active: true, sessions: [{ id: 'x' }] };
  assert.equal(validate(s).length, 1);
});

// ---------- Plans from muscles ----------

const { dayName, LEGS } = await import('../js/data.js');
const ctx = { goal: 'muscle', focus: {}, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs: st.exercisePrefs };
const plan = (days, o = {}) => ({ routine: { active: true, sessions: R.fillAll(days.map(([, muscles, m = 60, profileId = 'gym']) => R.newDay({ muscles, minutes: m, profileId })), { ...ctx, ...o }) } });
const has = (s, m) => s.exercises.some((e) => e.muscle === m);

test('days are named after their muscles', () => {
  assert.equal(dayName(['chest']), 'Chest');
  assert.equal(dayName([...LEGS, 'chest']), 'Chest & legs');
  assert.equal(dayName(['shoulders', 'triceps', 'biceps']), 'Shoulders & arms');
  assert.equal(dayName(['chest', 'back', 'shoulders', 'biceps', 'triceps']), 'Upper body');
  assert.equal(dayName(MUSCLES), 'Full body');
});

test('every ready-made plan fills every day, in time, with the right muscles and equipment', () => {
  for (let n = 1; n <= 7; n++) for (const t of R.templates(n)) for (const min of [30, 45, 60, 90]) for (const prof of ['gym', 'home']) {
    assert.equal(t.days.length, n);
    assert.equal(new Set(t.days.flat()).size, MAIN_MUSCLES.length, `${n} ${t.id} covers everything`);
    const { routine } = plan(t.days.map((m, i) => [i + 1, m, min, prof]));
    for (const d of routine.sessions) {
      const tag = `${n} ${t.id} ${min} ${prof} ${d.name}`;
      assert.ok(d.exercises.length, tag);
      assert.ok(E.estimateSessionSec(d) <= min * 60, tag);
      for (const e of d.exercises) {
        assert.ok(d.muscles.includes(e.muscle), tag);
        assert.ok(E.isAvailable(ex(e.exId), st.profiles.find((p) => p.id === prof)), tag);
        assert.ok(d.exercises.filter((x) => x.muscle === e.muscle).reduce((a, x) => a + x.sets, 0) <= 12, tag);
      }
    }
  }
});

test('changing one day leaves the others alone; hand-picked exercises survive', () => {
  const { routine } = plan([[1, ['chest', ...LEGS]], [3, ['chest']], [5, ['back']]]);
  const [mon, wed, fri] = routine.sessions;
  const back = R.setMuscles(wed, ['back'], [mon, fri], ctx);
  assert.equal(back.name, 'Back');
  assert.ok(back.exercises.length && back.exercises.every((e) => e.muscle === 'back'));
  const tuned = R.setExercises(wed, R.list.patch(wed.exercises, 0, { sets: 6 }));
  const more = R.setMuscles(tuned, ['chest', 'biceps'], [mon, fri], ctx);
  assert.equal(more.exercises.find((e) => e.exId === wed.exercises[0].exId).sets, 6);
  assert.ok(has(more, 'biceps'));
  assert.equal(R.setExercises(wed, R.list.add(wed.exercises, ex('curl_bb'), 'muscle')).name, 'Chest & biceps');
  assert.equal(R.setMuscles({ ...wed, named: true, name: 'Big day' }, ['back'], [], ctx).name, 'Big day');
});

test('balance advice names what the plan leaves out', () => {
  assert.match(R.balance([{ muscles: ['chest'] }, { muscles: ['chest'] }]), /back/);
  assert.equal(R.balance([{ muscles: MUSCLES }]), null);
});

test('a new goal changes rep ranges except those set by hand', () => {
  const { routine } = plan([[1, ['chest']]]);
  routine.sessions[0].exercises[0].repMin = 7;
  const r = R.retarget(routine, 'muscle', 'strength', st.settings).sessions[0].exercises;
  assert.equal(r[0].repMin, 7);
  assert.deepEqual([r[1].repMin, r[1].repMax], [3, 6]);
});

test('migrates version 3: the last plan carries over with plain names, exercises untouched', () => {
  const v3 = defaults();
  v3.version = 3;
  // Version 3 weeks had no muscles or day ids, and names like these.
  const upper = ['chest', 'back', 'shoulders', 'biceps', 'triceps'];
  const four = plan([[1, upper], [2, LEGS], [4, upper], [5, LEGS]]).routine;
  const old = E.buildWeek(args({ routine: four }));
  old.sessions.forEach((x, i) => { x.date = addDays(WK, [0, 1, 3, 4][i]); });
  old.sessions = old.sessions.map(({ muscles, dayId, ...x }, i) => ({ ...x, name: ['Upper A', 'Lower A', 'Upper B', 'Lower B'][i], splitKey: ['upper_a', 'lower_a', 'upper_b', 'lower_b'][i] }));
  v3.plans[WK] = old;
  v3.workouts.push({ id: 'w', date: WK, name: 'Upper A', sessionId: old.sessions[0].id, exercises: [{ exId: 'bench_bb', sets: [] }, { exId: 'row_bb', sets: [] }] }, { id: 'w2', date: WK, name: 'Garage session', exercises: [] });
  const s = migrate(JSON.parse(JSON.stringify(v3)));
  assert.deepEqual(validate(s), []);
  assert.deepEqual(s.routine.sessions.map((d) => d.exercises), old.sessions.map((x) => x.exercises));
  assert.equal(s.routine.sessions[0].name, 'Upper body');
  assert.match(s.plans[WK].sessions[1].name, /Legs/);
  assert.deepEqual(s.workouts.map((w) => w.name), ['Chest & back', 'Garage session']);
  assert.equal(s.plans[WK].sessions[0].id, old.sessions[0].id);
});
