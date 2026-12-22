import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import * as R from '../js/routine.js';
import * as Q from '../js/quick.js';
import * as G from '../js/game.js';
import { exerciseSvg, bodySvg, exerciseLevels, combinedLevels, volumeLevels } from '../js/bodymap.js';
import { ICON_NAMES, iconSvg } from '../js/icons.js';
import { LIBRARY, ACTIVITIES, MUSCLES, EQUIPMENT, findExercise } from '../js/data.js';
import { defaults, migrate, validate } from '../js/schema.js';
import { nextMilestones } from '../js/milestones.js';
import { addDays } from '../js/util.js';

const st = defaults();
const WK = '2026-12-21';
const NEXT = '2026-12-28';
const args = (o = {}) => ({ weekStart: WK, goal: 'muscle', focus: st.builder.focus, days: st.builder.days, profiles: st.profiles,
  library: LIBRARY, activities: ACTIVITIES, settings: st.settings, prefs: st.exercisePrefs, ...o });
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

test('muscle levels: main beats supporting, volume scales to target', () => {
  assert.deepEqual(exerciseLevels(ex('bench_bb')), { triceps: 1, shoulders: 1, chest: 3 });
  assert.equal(combinedLevels([ex('bench_bb'), ex('pushdown')]).triceps, 3);
  assert.deepEqual(volumeLevels({ chest: 0, back: 1, quads: 5, core: 20 }, 8), { chest: 0, back: 1, quads: 2, core: 3 });
});

// ---------- Own plan ----------

test('edits saved for every week survive into the next week, exactly', () => {
  let plan = E.buildWeek(args());
  const id = plan.sessions[0].id;
  let xs = plan.sessions[0].exercises;
  xs = R.list.patch(xs, 0, { sets: 5, repMin: 4, repMax: 6, restSec: 200 });
  xs = R.list.remove(xs, 1);
  xs = R.list.add(xs, ex('hammer_curl'), 'muscle');
  xs = R.list.move(xs, 2, -1);
  plan.sessions[0].exercises = xs;
  const routine = R.saveSession(null, plan, id);
  const next = E.buildWeek(args({ weekStart: NEXT, routine, previousPlan: plan }));
  assert.deepEqual(next.sessions[0].exercises, xs);
  assert.equal(next.sessions.length, plan.sessions.length);
  assert.deepEqual(next.sessions[1].exercises, plan.sessions[1].exercises);
  assert.notEqual(next.sessions[0].id, id);
  // A second save edits the same day rather than adding one.
  next.sessions[0].exercises = R.list.remove(next.sessions[0].exercises, 0);
  assert.equal(R.saveSession(routine, next, next.sessions[0].id).sessions.length, routine.sessions.length);
});

test('a plan from scratch works for 1 to 7 days, with deload and cardio finishers', () => {
  const mk = (n) => ({ active: true, sessions: Array.from({ length: n }, (_, i) => R.newDay(i + 1, { name: `Day ${i + 1}`, exercises: R.list.add([], ex('squat_bb'), 'strength') })) });
  for (let n = 1; n <= 7; n++) assert.equal(E.buildWeek(args({ routine: mk(n) })).sessions.length, n);
  assert.equal(E.buildWeek(args({ routine: mk(1), deload: true })).sessions[0].exercises[0].sets, 2);
  const inactive = { ...mk(1), active: false };
  assert.equal(E.buildWeek(args({ routine: inactive })).sessions.length, 3);
});

test('moving a day once does not move it every week unless asked', () => {
  const plan = E.buildWeek(args());
  const moved = E.moveSession(plan, plan.sessions[0].id, addDays(WK, 1)).plan;
  const r0 = R.routineFromPlan(plan);
  assert.equal(R.saveSession(r0, moved, moved.sessions[0].id).sessions[0].weekday, 1);
  assert.equal(R.saveWeekdays(r0, moved).sessions[0].weekday, 2);
});

test('applyDay updates a planned week and respects deload', () => {
  const plan = E.buildWeek(args());
  const r = R.routineFromPlan(plan);
  r.sessions[0].exercises = [{ exId: 'squat_bb', muscle: 'quads', type: 'compound', sets: 5, repMin: 5, repMax: 5, restSec: 180 }];
  assert.equal(R.applyDay(plan, r.sessions[0]).sessions[0].exercises[0].sets, 5);
  assert.equal(R.applyDay(E.applyDeload(plan), r.sessions[0]).sessions[0].exercises[0].sets, 3);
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
});

test('routineErrors flags empty days and clashes', () => {
  assert.equal(R.routineErrors({ sessions: [] }).length, 1);
  assert.equal(R.routineErrors({ sessions: [R.newDay(1), R.newDay(1)] }).length, 3);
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
  const none = quick({ muscles: ['back'], equipment: [] });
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
  const s = E.buildWeek(args()).sessions[0];
  const kept = E.shortenSession(s, 20, st.builder.focus).exercises.map((e) => e.muscle);
  assert.ok(kept.includes('quads') && kept.includes('back') && kept.includes('chest'), kept.join());
  assert.ok(E.shortenSession(s, 20, { ...st.builder.focus, biceps: 'priority' }).exercises.some((e) => e.muscle === 'biceps'));
});

// ---------- Game ----------

const wo = (date, o = {}) => ({ id: 'w' + date, date, endedAt: 1, prs: [], cardio: [], ...o,
  exercises: [{ exId: o.ex || 'bench_bb', sets: Array.from({ length: o.sets || 5 }, () => ({ kg: 50, reps: 8, done: true, warmup: false })) }] });
const g = (workouts, today, o = {}) => G.gameState({ workouts, metrics: [], goals: [{ from: '2000-01-03', n: 2 }], exMuscle: muscleOf, today, ...o });
/** n weeks of two sessions starting at WK0. */
const WK0 = '2026-09-07';
const weeks = (list) => list.flatMap((i) => [wo(addDays(WK0, i * 7)), wo(addDays(WK0, i * 7 + 2))]);

test('a new user starts at level 1 with nothing earned', () => {
  const s = g([], '2026-12-22');
  assert.deepEqual([s.xp, s.level, s.streak, s.quests.length], [0, 1, 0, 3]);
});

test('levels need steadily more XP', () => {
  assert.deepEqual([G.levelFor(0).level, G.levelFor(119).level, G.levelFor(120).level, G.levelFor(360).level], [1, 1, 2, 3]);
});

test('streak counts weeks that met the goal; an unfinished current week does not break it', () => {
  assert.equal(g(weeks([0, 1, 2]), addDays(WK0, 21)).streak, 3);
  assert.equal(g(weeks([0, 1, 2]), addDays(WK0, 29)).streak, 0);
});

test('four good weeks earn a shield that covers one missed week', () => {
  const four = g(weeks([0, 1, 2, 3]), addDays(WK0, 28));
  assert.equal(four.shields, 1);
  const after = g(weeks([0, 1, 2, 3, 5]), addDays(WK0, 38));
  assert.deepEqual([after.streak, after.shields], [5, 0]);
});

test('changing the weekly goal leaves past weeks alone', () => {
  const goals = G.setGoal([{ from: '2000-01-03', n: 2 }], addDays(WK0, 21), 5);
  assert.equal(g(weeks([0, 1, 2]), addDays(WK0, 21), { goals }).streak, 3);
  assert.equal(G.goalFor(goals, WK0), 2);
  assert.equal(G.goalFor(goals, addDays(WK0, 21)), 5);
});

test('XP is capped so marathon sessions are not rewarded', () => {
  const xp = (sets) => g([wo(WK0, { sets })], WK0).xp;
  assert.equal(xp(60), xp(40));
});

test('rewardFor reports XP, badges and level-ups, and never goes negative', () => {
  const all = weeks([0, 1]);
  const r = G.rewardFor({ workouts: all, metrics: [], goals: [], exMuscle: muscleOf, today: addDays(WK0, 9) }, all[0].id);
  assert.ok(r.xp > 0);
  const first = G.rewardFor({ workouts: [all[0]], metrics: [], goals: [], exMuscle: muscleOf, today: WK0 }, all[0].id);
  assert.ok(first.badges.some((b) => b.id === 'workouts_1'));
});

test('quests do not change during the week', () => {
  const ids = (d) => g(weeks([0, 1, 2]), addDays(WK0, d)).quests.map((q) => q.title);
  assert.deepEqual(ids(14), ids(20));
});

test('next badges are the nearest unearned ones', () => {
  const n = nextMilestones({ workouts: weeks([0, 1, 2, 3]) });
  assert.equal(n[0].id, 'workouts');
  assert.deepEqual([n[0].value, n[0].target], [8, 10]);
});

// ---------- Schema ----------

test('migrates a version 2 document to version 3 and keeps the training-day count as the goal', () => {
  const v2 = defaults();
  for (const k of ['routine', 'quick', 'game']) delete v2[k];
  v2.version = 2;
  v2.builder.days = v2.builder.days.slice(0, 2);
  const s = migrate(v2);
  assert.deepEqual(validate(s), []);
  assert.equal(G.goalFor(s.game.goals, WK), 2);
  assert.equal(s.routine, null);
  s.routine = { active: true, sessions: [{ id: 'x' }] };
  assert.equal(validate(s).length, 1);
});
