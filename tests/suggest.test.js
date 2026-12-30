// Workouts going in and out of the plan, what the app may change in ones made to order, and what it suggests adding.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/mine.js';
import * as R from '../js/routine.js';
import * as Rot from '../js/rotation.js';
import { LIBRARY, defaultProfiles, findExercise } from '../js/data.js';
import { defaultFocus, defaults } from '../js/schema.js';
import { isAvailable, placeFor } from '../js/engine.js';
import { madeWell, planCheck, problems, topUp } from '../js/balance.js';
import { applyEdits } from '../js/coach.js';
import { goalEdits } from '../js/goals.js';
import { applyResting } from '../js/away.js';
import { moveToPlace } from '../js/place.js';
import { cardsOf } from '../js/schedule.js';
import { suggestWorkout } from '../js/suggest.js';
import { routineOf } from './helpers.js';

const today = '2026-12-29';
const now = { date: today, at: 1 };
const lib = { library: LIBRARY };
/** Someone with a plan of n workouts: the coach's arguments, with st. */
function person(n, { goal = 'muscle' } = {}) {
  const st = defaults();
  st.builder.goal = goal;
  st.game.goals = [{ from: '2026-01-05', days: Math.max(1, n) }];
  const a = { goal, focus: defaultFocus(), supersets: false, pace: 0, library: LIBRARY, profiles: defaultProfiles(), settings: st.settings, prefs: {}, st, today };
  if (n) st.routine = madeWell({ ...routineOf(n, { goal }), since: now, from: { ...now, had: [], rested: [] } }, a);
  return a;
}
const with_ = (a, x) => ({ ...a, st: { ...a.st, ...x } });
const built = (a, muscles, o = {}) => ({ ...M.build({ ...M.newMine({ profileId: 'gym', minutes: 45 }), ...o, muscles, shuffle: 0 }, a).day });
const names = (r) => cardsOf(r).map((c) => (c.rest ? 'rest' : r.sessions.find((d) => d.id === c.day).name));
const doneAs = (w, date, o) => ({ id: date, date, startedAt: 1, endedAt: 2, durationSec: 60, place: 'gym', name: w.name, note: '', cardio: [], prs: [], ...o,
  exercises: w.exercises.map((e) => ({ exId: e.exId, note: '', repMin: e.repMin, repMax: e.repMax, sets: [{ kg: 20, reps: 10, done: true }] })) });

test('a workout is in the plan or out of it, never both, and the list has every one', () => {
  const a = person(3);
  const w = built(a, ['back', 'biceps'], { kit: ['cable'] });
  const st = { ...a.st, mine: [w] };
  assert.equal(M.everyWorkout(st, today).length, 4);
  const joined = { ...st, ...M.joinPlan(st, w.id, now, lib) };
  assert.deepEqual(joined.mine, []);
  assert.deepEqual(joined.routine.sessions.find((d) => d.id === w.id), w);
  assert.equal(cardsOf(joined.routine).filter((c) => c.day === w.id).length, 1);
  assert.equal(cardsOf(joined.routine)[0].day, cardsOf(st.routine)[0].day, 'what was next still is');
  const out = { ...joined, ...M.leavePlan(joined, w.id, now) };
  assert.deepEqual(out.mine, [w]);
  assert.deepEqual(names(out.routine).filter((n) => n !== 'rest'), names(st.routine).filter((n) => n !== 'rest'));
  assert.equal(M.everyWorkout(out, today).length, 4);
  const gone = { ...joined, ...M.dropWorkout(joined, w.id, now) };
  assert.ok(!M.everyWorkout(gone, today).some((d) => d.id === w.id));
  assert.equal(M.dropWorkout(out, w.id, now).mine.length, 0);
});

test('the first one starts a plan with a rest day after it, and taking out the last one leaves none', () => {
  const a = person(0);
  const w = built(a, ['chest']);
  const st = { ...a.st, mine: [w], ...M.joinPlan({ ...a.st, mine: [w] }, w.id, now, lib) };
  assert.ok(st.routine.active);
  assert.deepEqual(names(st.routine), ['Chest', 'rest']);
  const two = { ...st, mine: [built(a, ['quads'])] };
  assert.deepEqual(names(M.joinPlan(two, two.mine[0].id, now, lib).routine), ['Chest', 'Quads', 'rest']);
  const same = { ...st, mine: [built(a, ['chest'])] };
  assert.deepEqual(names(M.joinPlan(same, same.mine[0].id, now, lib).routine), ['Chest', 'rest', 'Chest', 'rest']);
  const out = M.leavePlan(st, w.id, now);
  assert.equal(out.routine, null);
  assert.deepEqual(out.mine, [w]);
});

test('when it was last done survives going in and out of the plan', () => {
  const a = person(3);
  const w = built(a, ['back', 'biceps']);
  const st = { ...a.st, mine: [w], workouts: [doneAs(w, '2026-12-27', { mine: w.id })] };
  assert.equal(M.mineDone(st.workouts)[w.id], '2026-12-27');
  const joined = { ...st, ...M.joinPlan(st, w.id, now, lib) };
  assert.equal(Rot.lastDone(joined)[w.id].date, '2026-12-27');
  const planned = doneAs(w, '2026-12-28', { sessionId: `s-2026-12-28-${w.id}` });
  assert.equal(M.mineDone([...st.workouts, planned])[w.id], '2026-12-28');
});

test('one made to order keeps its reps, its weights and its exercises in the plan', () => {
  const a = person(3);
  const w = built(a, ['back', 'biceps'], { kit: ['cable'], heft: 'light' });
  const st = { ...a.st, ...M.joinPlan({ ...a.st, mine: [w] }, w.id, now, lib) };
  const day = (r) => r.sessions.find((d) => d.id === w.id);
  assert.deepEqual(day(R.retarget(st.routine, 'muscle', 'strength')), w);
  assert.deepEqual(day(R.refresh(st.routine, a)), w);
  const [s] = Rot.planNow(st, today, a).sessions.filter((x) => x.dayId === w.id);
  assert.equal(s.heft, 'light');
  assert.deepEqual(s.kit, ['cable']);
  // Something that hurts is replaced with the same weights and the same reps.
  const hurt = w.exercises[0].exId;
  const p = applyResting({ goal: 'strength', sessions: [s] }, [{ exId: hurt, since: today, until: '2027-01-20', use: findExercise('curl_db').id }], a).sessions[0];
  for (const e of p.exercises.filter((x) => x.was)) { assert.ok(isAvailable(findExercise(e.exId), placeFor(w, a.profiles)), e.exId); assert.ok(e.repMin >= 12); }
  // Somewhere else it's as light as it was.
  const home = moveToPlace(s, 'home', [], { ...a, resting: [], today, profiles: a.profiles.map((x) => (x.id === 'home' ? { ...x, equipment: ['bodyweight', 'dumbbell'] } : x)) });
  for (const e of home.session.exercises) assert.ok(e.repMin >= 12, e.exId);
});

test('a plan is put right in the app\'s own workouts first', () => {
  const a = person(4);
  // Too much in one of the app's, beside one of theirs.
  const [long, theirs] = a.st.routine.sessions;
  const sessions = a.st.routine.sessions.map((d) => (d === long ? { ...d, exercises: d.exercises.map((e) => ({ ...e, sets: e.sets + 4 })) } : d === theirs ? { ...d, own: true } : d));
  const b = with_(a, { routine: { ...a.st.routine, sessions } });
  const r = planCheck(b);
  assert.ok(r.fixes.some((p) => p.day === long.id));
  assert.deepEqual(r.routine.sessions.find((d) => d.id === theirs.id).exercises, theirs.exercises);
});

test('one of theirs changes only when nothing else would do, and never for being bigger than the rest', () => {
  const a = person(3);
  const [first] = a.st.routine.sessions;
  const big = (d, by) => ({ ...d, own: true, exercises: d.exercises.map((e) => ({ ...e, sets: e.sets + by })) });
  const at = (d) => with_(a, { routine: { ...a.st.routine, sessions: a.st.routine.sessions.map((x) => (x.id === d.id ? d : x)) } });
  const over = at(big(first, 5)); // far over its time: only changing it can help
  const r = planCheck(over);
  assert.ok(r.days.find((d) => d.id === first.id).lines.length);
  assert.ok(r.days.find((d) => d.id === first.id).before.own, 'so the card can say it changes one of theirs');
  const small = at({ ...first, own: true, exercises: first.exercises.slice(0, 2) });
  assert.ok(!problems(small.st.routine, small).some((p) => p.day), 'nor does a small one make the others look too long');
});

test('reaching the targets leaves theirs alone when the others have room', () => {
  const a = person(3);
  const trim = (d) => ({ ...d, exercises: d.exercises.map((e) => ({ ...e, sets: Math.max(2, e.sets - 1) })) });
  const sessions = a.st.routine.sessions.map((d, i) => (i ? trim(d) : { ...trim(d), own: true }));
  const r = topUp(with_(a, { routine: { ...a.st.routine, sessions } }));
  const alone = r.days.find((d) => d.id === sessions[0].id);
  if (alone.lines.length) { // only when it did more good than leaving it
    assert.ok(r.left.length < sessions.length);
  } else assert.deepEqual(alone.after.exercises, sessions[0].exercises);
});

test('a goal goes in the app\'s workouts, and never changes how heavy one was asked to be', () => {
  const a = person(4);
  const g = { id: 'g', exId: 'bench_bb', kind: 'kg', start: 60, target: 80, from: today, by: '2027-04-04', plan: true };
  const w = built(a, ['chest', 'triceps'], { heft: 'light', must: ['bench_bb'] });
  const st = { ...a.st, liftGoals: [g], ...M.joinPlan({ ...a.st, mine: [w] }, w.id, now, lib) };
  const r = applyEdits(st.routine, goalEdits(st.routine, g, { ...a, workouts: [] }), a);
  const bench = r.sessions.find((d) => d.id === w.id).exercises.find((e) => e.exId === 'bench_bb');
  assert.equal(bench.repMin, w.exercises.find((e) => e.exId === 'bench_bb').repMin);
});

test('what it suggests is what the plan is missing, and leaves nothing more to fix', () => {
  for (const n of [2, 3, 4, 5]) {
    const a = person(n);
    for (const d of a.st.routine.sessions) {
      const less = { ...a.st.routine, sessions: a.st.routine.sessions.filter((x) => x !== d), cards: cardsOf(a.st.routine).filter((c) => c.day !== d.id) };
      const b = with_(a, { routine: less });
      const was = problems(less, b);
      const { day, why } = suggestWorkout(b);
      assert.ok(day.exercises.length >= 3, `${n} without ${d.name}`);
      if (was.length) assert.equal(why.type, 'short'); // calves alone aren't worth a whole workout, and it says so
      for (const p of was.filter((x) => x.type === 'missing')) for (const m of p.muscles) assert.ok(day.muscles.includes(m), `${n} without ${d.name}: ${m}`);
      const { routine } = M.joinPlan({ ...b.st, mine: [day] }, day.id, now, lib);
      assert.ok(problems(routine, b).length <= was.length, `${n} without ${d.name}: ${problems(routine, b).map((p) => p.key)}`);
      assert.ok(!R.isTheirs(day), 'it\'s the app\'s');
    }
  }
});

test('a goal the plan leaves out is suggested first, with its lift first and heavy', () => {
  const a = person(3);
  const g = { id: 'g', exId: 'bench_bb', kind: 'kg', start: 60, target: 80, from: today, by: '2027-04-04', plan: true };
  const sessions = a.st.routine.sessions.map((d) => ({ ...d, exercises: d.exercises.filter((e) => e.exId !== 'bench_bb') }));
  const { day, why } = suggestWorkout(with_(a, { liftGoals: [g], routine: { ...a.st.routine, sessions } }));
  assert.equal(why.type, 'goal');
  assert.equal(why.goal.exId, 'bench_bb');
  assert.equal(day.exercises[0].exId, 'bench_bb');
  assert.ok(day.exercises[0].repMax <= 6);
});

test('without a plan it starts one, and another idea is always a different workout', () => {
  const a = person(0);
  const seen = [];
  for (let turn = 0; turn < 8; turn++) {
    const { day, why } = suggestWorkout(a, turn);
    assert.equal(why.type, 'start');
    seen.push(day.exercises.map((e) => e.exId).join());
  }
  assert.equal(new Set(seen).size, 8);
});
