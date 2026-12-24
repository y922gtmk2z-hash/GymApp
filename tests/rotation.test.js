import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Rot from '../js/rotation.js';
import * as R from '../js/routine.js';
import { moveToPlace } from '../js/place.js';
import { LIBRARY, findExercise } from '../js/data.js';
import { defaults, migrate, validate } from '../js/schema.js';
import { addDays, clone, weekStart, weekday } from '../js/util.js';
import { routineOf } from './helpers.js';

const MON = '2026-11-16';
const ctxOf = (st) => ({ goal: 'muscle', focus: st.builder.focus, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs: st.exercisePrefs });
const fresh = (n = 3) => ({ ...defaults(), onboarded: true, routine: routineOf(n) });
/** Open the app on a day: the plan is brought up to date and saved, as ensurePlan() does. */
const open = (st, today) => {
  const wk = weekStart(today);
  st.plans = { ...Rot.tidyPast(st.plans, wk, st.workouts, st.activeWorkout?.sessionId), [wk]: Rot.planNow(st, today, ctxOf(st)) };
  return Rot.openSessions(st.plans[wk], st.workouts);
};
let clock = 1;
const log = (st, s, date) => { const w = { id: `w${clock}`, date, endedAt: clock++, sessionId: s?.id || null, exercises: (s?.exercises || []).map((e) => ({ exId: e.exId, sets: Array.from({ length: e.sets }, () => ({ kg: 20, reps: 8, done: true })) })), cardio: [], prs: [] }; st.workouts.push(w); return w; };
const train = (st, date) => { const s = open(st, date)[0]; log(st, s, date); return s.dayId; };
const ids = (xs) => xs.map((x) => x.dayId || x.id);
const primary = (id) => findExercise(id)?.primary;

test('workouts take turns whatever the days, across weeks', () => {
  const st = fresh();
  const did = [0, 3, 4, 9, 20, 21, 22, 23].map((n) => train(st, addDays(MON, n)));
  assert.deepEqual(did, ['day1', 'day2', 'day3', 'day1', 'day2', 'day3', 'day1', 'day2']);
  assert.equal(new Set(st.workouts.map((w) => w.sessionId)).size, 8, 'every session has its own id');
});

test('opening the app changes nothing by itself', () => {
  const st = fresh();
  train(st, MON);
  open(st, addDays(MON, 1));
  const before = JSON.stringify(st.plans);
  open(st, addDays(MON, 2));
  assert.equal(JSON.stringify(st.plans), before);
});

test('doing one out of turn sends it to the back; the others keep their turn', () => {
  const st = fresh(4);
  train(st, MON);
  const xs = open(st, addDays(MON, 1));
  assert.deepEqual(ids(xs), ['day2', 'day3', 'day4', 'day1']);
  log(st, xs[2], addDays(MON, 1));
  assert.deepEqual(ids(open(st, addDays(MON, 2))), ['day2', 'day3', 'day1', 'day4']);
});

test('a workout made on the spot takes nobody\'s turn', () => {
  const st = fresh();
  train(st, MON);
  log(st, null, addDays(MON, 1));
  assert.equal(open(st, addDays(MON, 2))[0].dayId, 'day2');
});

test('deleting a workout gives its turn back, without doubling it up', () => {
  const st = fresh();
  train(st, MON);
  const w = log(st, open(st, addDays(MON, 1))[0], addDays(MON, 1));
  open(st, addDays(MON, 1));
  st.workouts = st.workouts.filter((x) => x !== w);
  assert.deepEqual(ids(open(st, addDays(MON, 1))), ['day2', 'day3', 'day1']);
});

test('changing the order by hand counts from then on', () => {
  const st = fresh();
  train(st, MON); train(st, addDays(MON, 1));
  const now = { date: addDays(MON, 1), at: clock++ };
  st.routine = Rot.reorder(st.routine, ['day1', 'day3', 'day2'], now);
  // day2 was done today, so it isn't next again whatever the order.
  assert.deepEqual([2, 3, 4, 5].map((n) => train(st, addDays(MON, n))), ['day1', 'day3', 'day2', 'day1']);
  assert.deepEqual(validate(st), []);
});

test('what was done today is never next, even when dragged to the top', () => {
  const st = fresh();
  train(st, MON);
  st.routine = Rot.reorder(st.routine, ['day1', 'day2', 'day3'], { date: MON, at: clock++ });
  assert.deepEqual(ids(open(st, MON)), ['day2', 'day3', 'day1']);
  assert.ok(!Rot.pickedSince(st, MON), 'Home still says what was done');
  st.routine = Rot.reorder(st.routine, ['day3', 'day2', 'day1'], { date: MON, at: clock++, picked: true });
  assert.ok(Rot.pickedSince(st, MON));
  const cardio = { id: 'c', date: MON, endedAt: clock++, sessionId: null, exercises: [], cardio: [{ activityId: 'walk', minutes: 20 }], prs: [] };
  assert.ok(Rot.pickedSince({ ...st, workouts: [...st.workouts, cardio] }, MON), 'cardio doesn\'t change what was picked');
  assert.equal(train(st, MON), 'day3', 'a second one can still be picked');
  assert.ok(!Rot.pickedSince(st, MON));
  assert.deepEqual(ids(open(st, addDays(MON, 1))), ['day2', 'day1', 'day3']);
  assert.deepEqual(validate(st), []);
});

test('a rest day follows once every workout is done, on whatever days', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  train(st, at(0)); train(st, at(1));
  assert.equal(Rot.restDay(st, at(1)), null);
  train(st, at(4));
  assert.equal(Rot.restDay(st, at(4)), at(5), 'due tomorrow');
  assert.equal(Rot.restDay(st, at(5)), at(5), 'due today');
  assert.equal(Rot.restDay(st, at(6)), null, 'rested');
  // Training through it starts the next round; doing one twice doesn't finish a round early.
  train(st, at(5));
  assert.equal(Rot.restDay(st, at(5)), null);
  log(st, open(st, at(6)).find((x) => x.dayId === 'day1'), at(6));
  assert.equal(Rot.restDay(st, at(6)), null);
  train(st, at(7)); train(st, at(8));
  assert.equal(Rot.restDay(st, at(9)), at(9));
});

test('a rest day chosen during a round takes the place of the one after it', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  // Two sessions, then a day off by choice: Christmas Day.
  train(st, at(2)); train(st, at(3));
  assert.deepEqual([Rot.restOn(st, at(4), at(3)), Rot.untilRest(Rot.roundNow(st, at(3)), ['day3'])], [null, 1], 'the third would come first');
  st.away = [{ from: at(4), to: at(4) }];
  assert.equal(Rot.restOn(st, at(4), at(3)), 'chosen', 'tomorrow');
  assert.equal(Rot.restOn(st, at(4), at(4)), 'chosen', 'today');
  assert.equal(Rot.untilRest(Rot.roundNow(st, at(3)), ['day3']), null, 'no second one listed');
  assert.equal(open(st, at(5))[0].dayId, 'day3', 'the third waited');
  train(st, at(5));
  assert.equal(Rot.restDay(st, at(5)), null, 'no second rest day');
  assert.equal(Rot.restOn(st, at(6), at(6)), null);
  // The next round gets its own again.
  train(st, at(6)); train(st, at(7)); train(st, at(8));
  assert.equal(Rot.restOn(st, at(9), at(8)), 'due');
});

test('training on a chosen rest day, or one before the round, is no rest', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  st.away = [{ from: at(0), to: at(0) }];
  train(st, at(1)); train(st, at(2)); train(st, at(3));
  assert.equal(Rot.restDay(st, at(3)), at(4), 'rested before it began');
  const b = fresh();
  b.away = [{ from: at(1), to: at(1) }];
  train(b, at(0)); train(b, at(1));
  assert.equal(Rot.restOn(b, at(1), at(1)), null, 'trained anyway');
  train(b, at(2));
  assert.equal(Rot.restDay(b, at(2)), at(3));
  // Something planned for later says nothing about this round.
  const c = fresh();
  c.away = [{ from: at(20), to: at(20) }];
  train(c, at(0));
  assert.equal(Rot.roundNow(c, at(0)).rested, false);
});

test('the rest day can be seen coming', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  const up = (n) => Rot.untilRest(Rot.roundNow(st, at(n)), open(st, at(n)).map((s) => s.dayId));
  assert.equal(up(0), 3);
  train(st, at(0));
  assert.deepEqual([...Rot.roundNow(st, at(0)).done], ['day1']);
  assert.equal(up(1), 2, 'two to go');
  train(st, at(1));
  assert.equal(up(2), 1);
  assert.equal(Rot.untilRest(Rot.roundNow(st, at(2)), ['day1', 'day3']), 2, 'one done again first doesn\'t count twice');
  assert.equal(Rot.untilRest(Rot.roundNow(st, at(2)), ['day1']), null);
  train(st, at(2));
  assert.equal(Rot.roundNow(st, at(2)).done.size, 0, 'a new round');
  assert.equal(up(4), 3);
  assert.equal(Rot.roundNow(fresh(1), MON), null);
  assert.equal(Rot.untilRest(null, ['day1']), null);
});

test('rounds count from when the plan was cut down, and one workout has no rounds', () => {
  const st = fresh(5);
  for (const n of [0, 1, 2]) train(st, addDays(MON, n));
  const cut = (n, round) => ({ ...st, routine: { ...st.routine, round, sessions: st.routine.sessions.slice(0, n) } });
  assert.equal(Rot.restDay(cut(3, addDays(MON, 2)), addDays(MON, 2)), null);
  assert.equal(Rot.restDay(cut(3, MON), addDays(MON, 2)), addDays(MON, 3));
  assert.equal(Rot.restDay(cut(1, MON), MON), null);
  assert.deepEqual(validate(cut(3, MON)), []);
  assert.ok(validate(cut(3, 'soon')).length);
});

test('a weekly goal leaves room for the rest days', () => {
  assert.deepEqual([1, 2, 3, 4, 7].map(Rot.mostDays), [7, 4, 5, 5, 6]);
});

test('a new plan knows what was trained today, and so does the plan after a workout made on the spot', () => {
  const st = fresh();
  const [s] = open(st, MON);
  log(st, s, MON);
  // The same workouts under new ids, as setting up again makes them.
  st.routine = { active: true, sessions: st.routine.sessions.map((d) => ({ ...d, id: `n_${d.id}` })), since: { date: MON, at: clock++ } };
  assert.deepEqual(ids(open(st, MON)), ['n_day2', 'n_day3', 'n_day1']);
  assert.equal(Rot.lastDone(st).n_day1.date, MON);
  // Made on the spot: same muscles counts, one muscle out of several doesn't.
  const spot = (d, xs) => log(st, { exercises: xs }, d);
  const next = st.routine.sessions[1];
  const m = next.exercises[0].muscle;
  if (next.muscles.length > 2) { spot(addDays(MON, 1), next.exercises.filter((e) => e.muscle === m)); assert.equal(open(st, addDays(MON, 1))[0].dayId, 'n_day2'); }
  spot(addDays(MON, 2), next.exercises);
  assert.equal(open(st, addDays(MON, 3))[0].dayId, 'n_day3');
});

test('a change for next time waits for its turn, even past the end of the week, then is gone', () => {
  const st = fresh();
  const wk = open(st, MON)[0] && weekStart(MON);
  const s = st.plans[wk].sessions[0];
  Object.assign(s, R.setExercises(s, R.list.patch(s.exercises, 0, { sets: 6 })), { edited: true });
  const later = addDays(MON, 9);
  const xs = open(st, later);
  assert.equal(xs[0].exercises[0].sets, 6);
  assert.deepEqual(st.plans[wk].sessions, [], 'nothing is left behind as missed');
  log(st, xs[0], later);
  const again = open(st, addDays(later, 1));
  assert.equal(again.find((x) => x.dayId === 'day1').exercises[0].sets, st.routine.sessions[0].exercises[0].sets);
});

test('changes to the plan show straight away, except where next time was changed by hand', () => {
  const st = fresh();
  const [a] = open(st, MON);
  st.plans[MON].sessions[0] = { ...a, ...R.setExercises(a, R.list.patch(a.exercises, 0, { sets: 6 })), edited: true };
  for (const d of st.routine.sessions) d.exercises = R.list.patch(d.exercises, 0, { sets: 2 });
  assert.deepEqual(open(st, MON).map((s) => s.exercises[0].sets), [6, 2, 2]);
  st.routine = Rot.saveSession(st.routine, st.plans[MON].sessions[0]);
  assert.equal(st.routine.sessions[0].exercises[0].sets, 6);
  st.routine.sessions.shift();
  assert.deepEqual(ids(open(st, MON)), ['day2', 'day3'], 'a workout taken out is gone');
});

test('being at home is for that day only', () => {
  const st = fresh();
  const [s, ...rest] = open(st, MON);
  const there = moveToPlace(s, 'home', rest, { ...ctxOf(st), resting: [], deload: false }).session;
  st.plans[MON].sessions[0] = { ...there, placedOn: MON };
  assert.equal(open(st, MON)[0].profileId, 'home');
  const next = open(st, addDays(MON, 1))[0];
  assert.equal(next.profileId, 'gym');
  assert.deepEqual(next.exercises, s.exercises);
  assert.ok(!next.usual && !next.placedOn);
});

test('a running workout is never touched, even over midnight on Sunday', () => {
  const st = fresh();
  const s = open(st, addDays(MON, 6))[0];
  st.activeWorkout = { sessionId: s.id };
  const rest = open(st, addDays(MON, 7));
  assert.ok(st.plans[MON].sessions.some((x) => x.id === s.id));
  assert.equal(Rot.runningSession(st).id, s.id);
  assert.deepEqual(ids(rest), ['day2', 'day3'], 'and not offered a second time');
  st.activeWorkout = null;
  log(st, s, addDays(MON, 6));
  assert.equal(open(st, addDays(MON, 7))[0].dayId, 'day2');
});

test('lighter weeks, a goal\'s test and exercises being rested all reach what\'s next', () => {
  const st = fresh();
  const lift = st.routine.sessions[1].exercises[0].exId;
  const full = open(st, MON).map((s) => s.exercises.reduce((n, e) => n + e.sets, 0));
  st.lastDeloadWeek = MON;
  const light = open(st, MON).map((s) => s.exercises.reduce((n, e) => n + e.sets, 0));
  assert.ok(light.every((n, i) => n < full[i]));
  assert.deepEqual(open(st, MON).map((s) => s.exercises.reduce((n, e) => n + e.sets, 0)), light, 'only made lighter once');
  assert.equal(Rot.lastLighterWeek(st, MON), MON);
  assert.ok(!st.plans[MON].forGoal && open(st, addDays(MON, 7)) && !st.plans[addDays(MON, 7)].deload);

  st.lastDeloadWeek = null;
  const wk = addDays(MON, 14);
  st.liftGoals = [{ id: 'g', exId: lift, kind: 'kg', start: 50, target: 60, from: addDays(MON, -14), by: addDays(wk, 6), plan: true }];
  const tests = (day) => open(st, day).filter((s) => s.test);
  assert.deepEqual(ids(tests(wk)), ['day2']);
  log(st, tests(wk)[0], wk);
  assert.equal(tests(addDays(wk, 1)).length, 0, 'tested once');

  st.resting = [{ exId: lift, since: wk, until: addDays(wk, 14), use: null }];
  assert.ok(open(st, addDays(wk, 7)).every((s) => s.exercises.every((e) => e.exId !== lift)));
});

test('a goal\'s test comes forward when its week would run out, unless the order was changed by hand', () => {
  const st = fresh();
  st.liftGoals = [{ id: 'g', exId: st.routine.sessions[2].exercises[0].exId, kind: 'kg', start: 50, target: 60, from: addDays(MON, -28), by: addDays(MON, 6), plan: true }];
  assert.deepEqual(ids(open(st, MON)), ['day1', 'day2', 'day3'], 'three days a week leaves time');
  st.game.goals = [{ from: '2026-01-05', n: 2 }];
  assert.deepEqual(ids(open(st, MON)), ['day1', 'day3', 'day2']);
  train(st, MON);
  assert.deepEqual(ids(open(st, addDays(MON, 2))), ['day3', 'day2', 'day1']);
  st.routine = Rot.reorder(st.routine, ['day2', 'day3', 'day1'], { date: addDays(MON, 2), at: clock++ });
  assert.equal(open(st, addDays(MON, 2))[0].dayId, 'day2');
});

test('last trained: the workout, or its muscles if they were worked since', () => {
  const st = fresh();
  const [a, b] = open(st, MON);
  assert.deepEqual(Rot.lastTrained(st, a, MON, primary), { date: null });
  log(st, a, MON);
  assert.deepEqual(Rot.lastTrained(st, a, addDays(MON, 3), primary), { date: MON });
  const quick = { ...a, id: null, exercises: [{ ...a.exercises[0], sets: 4 }] };
  log(st, quick, addDays(MON, 2));
  assert.deepEqual(Rot.lastTrained(st, a, addDays(MON, 3), primary), { date: addDays(MON, 2), muscles: [a.exercises[0].muscle] });
  assert.deepEqual(Rot.lastTrained(st, b, addDays(MON, 3), primary), { date: null });
});

test('sets a week follow how often you train', () => {
  const r = { sessions: [{ exercises: [{ muscle: 'chest', sets: 6 }] }, { exercises: [{ muscle: 'back', sets: 4 }] }] };
  assert.deepEqual([Rot.weeklySets(r, 2), Rot.weeklySets(r, 3)], [{ chest: 6, back: 4 }, { chest: 9, back: 6 }]);
});

// ---------- Coming from version 8, where every workout had a weekday ----------

/** Version 8 data: a dated plan for last week, this one and the next, with Monday done both weeks and Wednesday missed. */
function v8() {
  const s = { ...fresh(), version: 8 };
  const days = [5, 1, 3]; // saved out of order
  const dated = s.routine.sessions.map((d, i) => ({ ...d, weekday: days[i], startTime: '18:00' }));
  s.routine = { active: true, sessions: dated, spare: [6] };
  s.builder.days = dated.map((d) => ({ weekday: d.weekday, profileId: 'gym', minutes: 60, startTime: '18:00' }));
  s.settings.alarmMinutes = 30;
  for (const wk of [addDays(MON, -7), MON, addDays(MON, 7)]) {
    s.plans[wk] = { weekStart: wk, goal: 'muscle', focus: {}, deload: false, supersets: false, own: true, opened: true, days: [], icsSequence: 2,
      sessions: [...dated].sort((a, b) => a.weekday - b.weekday).map((d) => ({ id: `s-${wk}-${d.id}`, dayId: d.id, kind: 'lift', date: addDays(wk, d.weekday - 1), startTime: '18:00', skipped: false, name: d.name, muscles: d.muscles, profileId: 'gym', minutes: 60, exercises: clone(d.exercises), cardio: [] })) };
  }
  for (const [wk, n] of [[addDays(MON, -7), 3], [MON, 1]]) for (const x of s.plans[wk].sessions.slice(0, n)) log(s, x, x.date);
  return s;
}

test('version 9 keeps the order of the week, and everything already planned or done', () => {
  const old = v8();
  const was = clone(old);
  const s = migrate(old);
  assert.deepEqual(validate(s), []);
  assert.deepEqual(s.routine.sessions.map((d) => d.id), ['day2', 'day3', 'day1']);
  assert.deepEqual(s.routine.sessions.map((d) => d.exercises), ['day2', 'day3', 'day1'].map((id) => was.routine.sessions.find((d) => d.id === id).exercises));
  assert.ok(s.routine.sessions.every((d) => !('weekday' in d) && !('startTime' in d)) && !('spare' in s.routine) && !('days' in s.builder));
  assert.deepEqual([s.plans, s.workouts, s.game], [was.plans, was.workouts, was.game]);

  // Thursday, with Wednesday's missed: it's simply next.
  const today = addDays(MON, 3);
  assert.equal(weekday(today), 4);
  assert.deepEqual(ids(open(s, today)), ['day3', 'day1', 'day2']);
  assert.deepEqual(s.plans[addDays(MON, -7)], was.plans[addDays(MON, -7)], 'past weeks are left alone');
  assert.deepEqual(s.plans[MON].sessions[0], was.plans[MON].sessions[0], 'and what was done this week');
  assert.deepEqual(validate(s), []);
});

test('version 9 keeps changes made to a day that hadn\'t come yet, but not catch-up changes', () => {
  const at = (o, tweak) => {
    const s = migrate(v8());
    const p = s.plans[MON];
    Object.assign(p, o);
    p.sessions[2] = tweak(p.sessions[2]);
    return open(s, addDays(MON, 3)).find((x) => x.dayId === 'day1');
  };
  const more = (x) => ({ ...x, exercises: R.list.patch(x.exercises, 0, { sets: 7 }) });
  const kept = at({ edited: true }, more);
  assert.equal(kept.exercises[0].sets, 7);
  assert.ok(!kept.date && kept.edited);
  assert.notEqual(at({ edited: true, adapted: true }, more).exercises[0].sets, 7);
  assert.ok(!at({ edited: true }, (x) => ({ ...x, date: addDays(MON, 5) })).edited, 'moving a day is no change now');
});

test('the week shows rest days: chosen ones, and those due after a round', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  const week = Array.from({ length: 7 }, (_, i) => at(i));
  assert.deepEqual(Rot.restDays(st, week, at(0)), []);
  train(st, at(0)); train(st, at(1)); train(st, at(2));
  assert.deepEqual(Rot.restDays(st, week, at(2)), [at(3)], 'due tomorrow');
  assert.deepEqual(Rot.restDays(st, week, at(3)), [at(3)]);
  assert.deepEqual(Rot.restDays(st, week, at(5)), [at(3)], 'still there later in the week');
  st.away = [{ from: at(5), to: at(5) }];
  assert.deepEqual(Rot.restDays(st, week, at(4)), [at(3), at(5)]);
  train(st, at(5));
  assert.deepEqual(Rot.restDays(st, week, at(5)), [at(3)], 'trained on after all');
});
