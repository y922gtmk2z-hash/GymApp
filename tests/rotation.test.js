import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Rot from '../js/rotation.js';
import * as Sc from '../js/schedule.js';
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
/** Drag the cards into this order: a workout's id, or 'rest'. */
const arrange = (st, want, date) => {
  const left = [...Rot.cardsNow(st, date)];
  const cards = want.map((x) => { const i = left.findIndex((c) => (x === 'rest' ? c.rest : c.day === x)); return i < 0 ? Sc.newCard(x === 'rest' ? null : x) : left.splice(i, 1)[0]; });
  st.routine = Rot.arrange(st, cards, { date, at: clock++ });
};
const cardsAt = (st, date) => Rot.cardsNow(st, date).map((c) => c.day || 'rest');
const primary = (id) => findExercise(id)?.primary;

test('workouts take turns whatever the days, across weeks', () => {
  const st = fresh();
  const did = [0, 3, 4, 9, 20, 21, 22, 23].map((n) => train(st, addDays(MON, n)));
  assert.deepEqual(did, ['day1', 'day2', 'day3', 'day1', 'day2', 'day3', 'day1', 'day2']);
  assert.equal(new Set(st.workouts.map((w) => w.sessionId)).size, 8, 'every session has its own id');
});

test('the only workout in a plan can be started and finished', () => {
  const st = fresh();
  st.routine.sessions = st.routine.sessions.slice(0, 1);
  const [s] = open(st, MON);
  st.activeWorkout = { sessionId: s.id };
  assert.deepEqual(open(st, MON).map((x) => x.id), [s.id], 'just the one being done');
  st.activeWorkout = null;
  log(st, s, MON);
  const [next] = open(st, addDays(MON, 2));
  assert.deepEqual([next.dayId, next.id === s.id], ['day1', false]);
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
  arrange(st, ['day1', 'day3', 'day2', 'rest'], addDays(MON, 1));
  assert.deepEqual([2, 3, 4, 6].map((n) => train(st, addDays(MON, n))), ['day1', 'day3', 'day2', 'day1']);
  assert.deepEqual(validate(st), []);
});

test('what was done today is never next, even when dragged to the top', () => {
  const st = fresh();
  train(st, MON);
  arrange(st, ['day1', 'day2', 'day3', 'rest'], MON);
  assert.deepEqual(ids(open(st, MON)), ['day2', 'day3', 'day1']);
  assert.deepEqual(cardsAt(st, MON), ['day2', 'day3', 'rest', 'day1']);
  assert.ok(!Rot.pickedSince(st, MON), 'Home still says what was done');
  st.routine.pick = { day: 'day3', date: MON, at: clock++ };
  assert.ok(Rot.pickedSince(st, MON));
  const cardio = { id: 'c', date: MON, endedAt: clock++, sessionId: null, exercises: [], cardio: [{ activityId: 'walk', minutes: 20 }], prs: [] };
  assert.ok(Rot.pickedSince({ ...st, workouts: [...st.workouts, cardio] }, MON), 'cardio doesn\'t change what was picked');
  assert.deepEqual(validate(st), []);
  assert.equal(train(st, MON), 'day3', 'a second one can still be picked');
  assert.ok(!Rot.pickedSince(st, MON));
  assert.deepEqual(cardsAt(st, MON), ['day2', 'rest', 'day1', 'day3'], 'the others move back one, and the rest day stays put');
  assert.equal(train(st, addDays(MON, 1)), 'day2');
  assert.equal(Rot.restDay(st, addDays(MON, 1)), addDays(MON, 2));
  assert.equal(train(st, addDays(MON, 3)), 'day1');
});

test('a rest day comes where its card is, on whatever days', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  train(st, at(0)); train(st, at(1));
  assert.equal(Rot.restDay(st, at(1)), null);
  train(st, at(2));
  assert.equal(Rot.restDay(st, at(2)), at(3), 'due tomorrow');
  assert.equal(Rot.restDay(st, at(3)), at(3), 'due today');
  assert.equal(Rot.restDay(st, at(4)), null, 'rested');
  // Training through it carries on with the schedule. Doing one again fills a place, but nobody loses a turn.
  train(st, at(3));
  assert.equal(Rot.restDay(st, at(3)), null);
  log(st, open(st, at(4)).find((x) => x.dayId === 'day1'), at(4));
  assert.equal(Rot.restDay(st, at(4)), null);
  assert.equal(train(st, at(5)), 'day2');
  assert.equal(Rot.restDay(st, at(5)), at(6), 'three on, then a rest');
  assert.equal(train(st, at(7)), 'day3');
});

test('a missed day only counts as a rest when that rest was a workout away', () => {
  const at = (n) => addDays(MON, n);
  const near = fresh();
  train(near, at(0)); train(near, at(1)); train(near, at(3));
  assert.equal(Rot.restDay(near, at(3)), null, 'already had it');
  assert.equal(train(near, at(4)), 'day1');
  const far = fresh(4);
  train(far, at(0)); train(far, at(1)); train(far, at(3)); train(far, at(4));
  assert.equal(Rot.restDay(far, at(4)), at(5), 'too long ago to count');
});

test('a rest day chosen part-way takes the place of the next one', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  const after = (n, main) => Rot.cardsAfter(st, at(n), main, 3).map((c) => c.day || 'rest');
  // Two sessions, then a day off by choice: Christmas Day.
  train(st, at(2)); train(st, at(3));
  assert.equal(Rot.restOn(st, at(4), at(3)), null, 'the third would come first');
  assert.deepEqual(after(4, 'day3'), ['rest', 'day1', 'day2']);
  st.away = [{ from: at(4), to: at(4) }];
  assert.equal(Rot.restOn(st, at(4), at(3)), 'chosen', 'tomorrow');
  assert.equal(Rot.restOn(st, at(4), at(4)), 'chosen', 'today');
  assert.deepEqual(after(3), ['rest', 'day3', 'day1'], 'no second one listed');
  assert.deepEqual(after(4), ['day3', 'day1', 'day2']);
  assert.equal(open(st, at(5))[0].dayId, 'day3', 'the third waited');
  train(st, at(5));
  assert.equal(Rot.restDay(st, at(5)), null, 'no second rest day');
  assert.equal(Rot.restOn(st, at(6), at(6)), null);
  // The next time round it's back.
  train(st, at(6)); train(st, at(7)); train(st, at(8));
  assert.equal(Rot.restOn(st, at(9), at(8)), 'due');
});

test('training on a chosen rest day, or one before starting, is no rest', () => {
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
});

test('something else on a rest day leaves the next workout next', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  train(st, at(0)); train(st, at(1)); train(st, at(2));
  log(st, null, at(2));
  assert.equal(Rot.restOn(st, at(3), at(2)), 'due', 'a second one the same day changes nothing');
  const w = log(st, null, at(3));
  w.exercises = [{ exId: 'curl_bb', sets: [{ kg: 20, reps: 8, done: true }] }];
  assert.equal(Rot.restOn(st, at(3), at(3)), null);
  assert.equal(Rot.restOn(st, at(4), at(3)), null);
  assert.equal(open(st, at(4))[0].dayId, 'day1');
});

test('any pattern of cards runs as laid out, and repeats', () => {
  const at = (n) => addDays(MON, n);
  /** Do what each day asks for: the letter of a workout, or a dash for a rest. */
  const follow = (cards, days, skip = []) => {
    const st = fresh();
    arrange(st, cards, MON);
    return Array.from({ length: days }, (_, i) => {
      if (skip.includes(i)) return 'x';
      if (Rot.restOn(st, at(i), at(i))) return '-';
      return train(st, at(i)).slice(3);
    }).join('');
  };
  assert.equal(follow(['day1', 'day2', 'rest', 'rest'], 9), '12--12--1', '2 on, 2 off');
  assert.equal(follow(['day1', 'day2', 'day3', 'rest', 'day1', 'day2', 'rest'], 14), '123-12-123-12-', '3 on, 1 off, 2 on, 1 off');
  assert.equal(follow(['day1', 'rest', 'day2', 'rest', 'day3', 'rest'], 8), '1-2-3-1-', 'every other day');
  assert.equal(follow(['rest', 'day1', 'day2', 'day3'], 6), '-123-1', 'a rest first is for today');
  assert.equal(follow(['day1', 'day2', 'day3'], 5), '12312', 'no rests at all');
  assert.equal(follow(['day1', 'day2', 'rest', 'rest'], 8, [1]), '1x2-12--', 'one missed takes the place of one of the two');
  assert.equal(follow(['day1', 'day2', 'rest'], 6, [3]), '12-x12', 'the day after a rest doesn\'t');
});

test('a workout done early keeps the rest days where they are', () => {
  const st = fresh();
  arrange(st, ['day1', 'day2', 'day3', 'rest', 'day1', 'day2', 'rest'], MON);
  log(st, open(st, MON).find((x) => x.dayId === 'day3'), MON);
  assert.deepEqual(cardsAt(st, MON), ['day1', 'day2', 'rest', 'day1', 'day2', 'rest', 'day3']);
  // Across a rest day: the two change places.
  const b = fresh();
  arrange(b, ['day1', 'rest', 'day2', 'rest', 'day3', 'rest'], MON);
  log(b, open(b, MON).find((x) => x.dayId === 'day2'), MON);
  assert.deepEqual(cardsAt(b, MON), ['rest', 'day1', 'rest', 'day3', 'rest', 'day2']);
  // Two weeks of picking others: the one left behind isn't back again straight after.
  const c = fresh();
  for (const [n, d] of [[0, 'day2'], [1, 'day3'], [2, 'day1']]) log(c, open(c, addDays(MON, n)).find((x) => x.dayId === d), addDays(MON, n));
  assert.equal(train(c, addDays(MON, 4)), 'day2');
});

test('two rest days in a row are both seen coming', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  arrange(st, ['day1', 'rest', 'rest', 'day2'], MON);
  train(st, MON);
  assert.deepEqual([1, 2, 3].map((n) => Rot.restOn(st, at(n), at(0))), ['due', null, null], 'only as far as tomorrow');
  assert.deepEqual([Rot.restOn(st, at(1), at(1)), Rot.restOn(st, at(2), at(1)), Rot.restOn(st, at(3), at(2))], ['due', 'due', null]);
  assert.deepEqual(Rot.restDays(st, [0, 1, 2, 3].map(at), at(3)), [at(1), at(2)]);
  assert.equal(train(st, at(3)), 'day2');
});

test('moving, adding and taking out cards keeps the place, what was taken early, and the week so far', () => {
  const st = fresh();
  const at = (n) => addDays(MON, n);
  train(st, at(0)); train(st, at(1)); train(st, at(2));
  // Rested on the 4th day, trained on the 5th, then changed the schedule.
  train(st, at(4));
  assert.deepEqual(cardsAt(st, at(4)), ['day2', 'day3', 'rest', 'day1']);
  const more = [...Rot.cardsNow(st, at(4)), Sc.newCard()];
  st.routine = Rot.arrange(st, more, { date: at(4), at: clock++ });
  assert.deepEqual(cardsAt(st, at(4)), ['day2', 'day3', 'rest', 'day1', 'rest']);
  assert.deepEqual(Rot.restDays(st, [0, 1, 2, 3, 4, 5, 6].map(at), at(4)), [at(3)], 'the rest already had still shows');
  train(st, at(5));
  st.away = [{ from: at(6), to: at(6) }];
  assert.equal(Rot.whereIn(st, at(7)).had.size, 1);
  st.routine = Rot.arrange(st, Rot.cardsNow(st, at(7)), { date: at(7), at: clock++ });
  assert.equal(Rot.whereIn(st, at(7)).had.size, 1, 'still counts after a change');
  // Dragging one that's been taken puts it back in its turn.
  const rest = [...Rot.whereIn(st, at(7)).had][0];
  assert.equal(Rot.whereIn({ ...st, routine: Rot.arrange(st, Rot.cardsNow(st, at(7)), { date: at(7), at: clock++ }, { moved: rest }) }, at(7)).had.size, 0);
  // The last card of a workout takes it out of the plan.
  st.routine = Rot.arrange(st, Rot.cardsNow(st, at(7)).filter((c) => c.day !== 'day3'), { date: at(7), at: clock++ });
  assert.deepEqual(st.routine.sessions.map((d) => d.id).sort(), ['day1', 'day2']);
  assert.deepEqual(validate(st), []);
  assert.ok(validate({ ...st, routine: { ...st.routine, cards: [{ id: 'x' }] } }).length);
});

test('the day the schedule was changed isn\'t one that was missed', () => {
  const st = fresh();
  train(st, MON); train(st, addDays(MON, 1));
  arrange(st, ['day3', 'rest', 'day1', 'day2'], addDays(MON, 2));
  assert.deepEqual(cardsAt(st, addDays(MON, 3)), ['day3', 'rest', 'day1', 'day2']);
  assert.equal(Rot.whereIn(st, addDays(MON, 3)).had.size, 0);
});

test('a schedule survives workouts coming and going', () => {
  const st = fresh();
  const { cards, ...plain } = st.routine;
  assert.deepEqual(Sc.cardsOf(plain).map((c) => c.day || 'rest'), ['day1', 'day2', 'day3', 'rest'], 'one made without cards');
  assert.deepEqual(Sc.cardsOf({ sessions: plain.sessions.slice(0, 1) }).length, 1, 'one workout has no rest day until it\'s given one');
  assert.deepEqual(Sc.cardsOf({ sessions: plain.sessions, cards: [{ id: 'a', day: 'gone' }, { id: 'b', rest: true }] }).map((c) => c.day || 'rest'), ['rest', 'day1', 'day2', 'day3']);
  assert.equal(Rot.whereIn({ ...st, routine: { active: true, sessions: [] } }, MON), null);
});

test('a weekly goal leaves room for the rest days', () => {
  assert.deepEqual([[1, 0], [2, 1], [3, 1], [5, 2], [2, 2], [1, 3]].map(([a, b]) => Sc.mostDays(a, b)), [7, 4, 5, 5, 3, 1]);
});

test('a new plan knows what was trained today, and so does the plan after a workout made on the spot', () => {
  const st = fresh();
  const [s] = open(st, MON);
  log(st, s, MON);
  // The same workouts under new ids, as setting up again makes them.
  st.routine = Rot.newPlan(st, st.routine.sessions.map((d) => ({ ...d, id: `n_${d.id}` })), { date: MON, at: clock++ });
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
  arrange(st, ['day2', 'day3', 'day1', 'rest'], addDays(MON, 2));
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
  const r = { sessions: [{ id: 'a', exercises: [{ muscle: 'chest', sets: 6 }] }, { id: 'b', exercises: [{ muscle: 'back', sets: 4 }] }] };
  assert.deepEqual([Rot.weeklySets(r, 2), Rot.weeklySets(r, 3)], [{ chest: 6, back: 4 }, { chest: 9, back: 6 }]);
  assert.deepEqual(Rot.weeklySets({ ...r, cards: [{ id: '1', day: 'a' }, { id: '2', day: 'b' }, { id: '3', day: 'a' }, { id: '4', rest: true }] }, 3), { chest: 12, back: 4 }, 'one that comes round twice counts twice');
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

test('version 13 lays the plan out as cards, just as it was running', () => {
  const at = (n) => addDays(MON, n);
  const old = (done, away = []) => {
    const st = fresh();
    for (const [day, n] of done) log(st, { id: `s-2026-11-16-day${day}~${clock}`, exercises: st.routine.sessions[day - 1].exercises }, at(n));
    return { ...st, version: 12, away };
  };
  const go = (s) => { const out = migrate(s); assert.deepEqual(validate(out), []); assert.deepEqual([out.workouts, out.routine.sessions], [s.workouts, s.routine.sessions]); return out; };
  assert.deepEqual(cardsAt(go(old([])), MON), ['day1', 'day2', 'day3', 'rest']);
  assert.deepEqual(cardsAt(go(old([[1, 0], [2, 1]])), at(1)), ['day3', 'rest', 'day1', 'day2']);
  assert.equal(Rot.restDay(go(old([[1, 0], [2, 1], [3, 2]])), at(2)), at(3), 'due tomorrow');
  assert.equal(Rot.restDay(go(old([[1, 0], [2, 1], [3, 2]])), at(4)), null, 'had it');
  // Two done and tomorrow taken off, as on Christmas Eve: the third comes after, with no second rest.
  const eve = go(old([[1, 0], [2, 1]], [{ from: at(2), to: at(2) }]));
  assert.deepEqual([Rot.restOn(eve, at(2), at(1)), train(eve, at(3)), Rot.restDay(eve, at(3)), train(eve, at(4))], ['chosen', 'day3', null, 'day1']);
  assert.equal(migrate({ ...defaults(), version: 12 }).routine, null);
});

test('the days ahead are what happens when every workout is done on its day', () => {
  for (const order of [['day1', 'day2', 'rest', 'day3', 'rest'], ['day1', 'rest', 'rest', 'day2', 'day3'], ['day1', 'day2', 'day3']]) {
    for (const shift of [0, 1, 2, 3]) {
      const st = fresh();
      arrange(st, order, MON);
      for (let i = 0; i < shift; i++) if (!Rot.restOn(st, addDays(MON, i), addDays(MON, i))) train(st, addDays(MON, i));
      st.away = [{ id: 'a', from: addDays(MON, 7), to: addDays(MON, 7) }];
      const start = addDays(MON, shift);
      const said = Rot.daysAhead(st, start, 10).map((d) => d.day || 'rest');
      const did = said.map((_, k) => { const d = addDays(start, k); return Rot.restOn(st, d, d) ? 'rest' : train(st, d); });
      assert.deepEqual(said, did, `${order} from day ${shift}`);
    }
  }
});

test('the days ahead start from what was done or picked today, and leave out time off', () => {
  const st = fresh();
  arrange(st, ['day1', 'day2', 'rest', 'day3'], MON);
  const now = (main) => Rot.daysAhead(st, MON, 5, main).map((d) => (d.done ? 'done' : d.away ? 'away' : d.day || 'rest'));
  assert.deepEqual(now(), ['day1', 'day2', 'rest', 'day3', 'day1']);
  assert.deepEqual(now('day3'), ['day3', 'day1', 'rest', 'day2', 'day3']);
  train(st, MON);
  assert.deepEqual(now(), ['done', 'day2', 'rest', 'day3', 'day1']);
  st.away = [{ id: 'a', from: addDays(MON, 1), to: addDays(MON, 3) }];
  assert.deepEqual(now().slice(0, 4), ['done', 'away', 'away', 'away']);
  assert.ok(now()[4].startsWith('day'));
  assert.deepEqual(Rot.daysAhead({ ...st, routine: null }, MON, 5), []);
});

test('a workout added afterwards counts as if it had been logged on the day', () => {
  for (const missed of [0, 2, 4]) {
    const [a, b] = [fresh(), fresh()];
    const days = [0, 2, 4, 7];
    for (const n of days) { const d = addDays(MON, n); train(a, d); if (n !== missed) { open(b, d); } }
    // The same workouts, but one was left out until later.
    b.workouts = clone(a.workouts.filter((w) => w.date !== addDays(MON, missed)));
    const date = addDays(MON, missed);
    const [first] = Rot.whoseTurn(b, date);
    const was = a.workouts.find((w) => w.date === date);
    const id = Rot.pastId(b, first.id, date);
    b.workouts.push({ ...clone(was), endedAt: 1e6, sessionId: id });
    assert.ok(was.sessionId.includes(first.id), 'whose turn it was that day comes first');
    const now = addDays(MON, 8);
    assert.deepEqual(cardsAt(b, now), cardsAt(a, now), `day ${missed}`);
    assert.equal(new Set(b.workouts.map((w) => w.sessionId)).size, b.workouts.length);
  }
});

test('adding one never takes up the version changed for next time', () => {
  const st = fresh();
  const [s] = open(st, addDays(MON, 2));
  st.plans[MON].sessions.find((x) => x.id === s.id).edited = true;
  assert.notEqual(Rot.pastId(st, s.dayId, MON), s.id);
});

test('planned days past the weekly goal are known, week by week', async () => {
  const { pastGoal } = await import('../js/streak.js');
  const goals = [{ from: '2027-01-04', n: 3 }];
  const days = ['2027-01-05', '2027-01-06', '2027-01-08', '2027-01-09', '2027-01-11', '2027-01-12'];
  assert.deepEqual(pastGoal(days, { goals, workouts: [{ date: '2027-01-04' }] }), ['2027-01-08', '2027-01-09'], 'Monday was done, so two are left');
  assert.deepEqual(pastGoal(days, { goals, workouts: [] }), ['2027-01-09'], 'a new week starts again');
});
