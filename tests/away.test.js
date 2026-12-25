import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Aw from '../js/away.js';
import * as E from '../js/engine.js';
import { streakState, weekLeft } from '../js/streak.js';
import { askBackup, backupState } from '../js/stats.js';
import { withSampleData } from '../js/sample.js';
import { defaults, validate } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { addDays, weekStart } from '../js/util.js';

const today = '2026-03-11'; // Wednesday
const wk = weekStart(today);
const bench = LIBRARY.find((e) => e.id === 'bench_bb');
const lift = (date, kg, reps, exId = 'bench_bb', restSec = 90) => ({ id: date + exId, date, endedAt: 1, exercises: [{ exId, repMin: 6, repMax: 10, restSec, sets: reps.map((r) => ({ kg, reps: r, done: true })) }] });
const next = (ws, day, opts = {}) => E.suggestNext(bench, E.exerciseHistory('bench_bb', ws), { sets: 3, repMin: 6, repMax: 10 }, 'kg', { today: day, dates: E.liftDates(ws), ...opts });

test('weights start lighter after two weeks off, and lighter still after longer', () => {
  const ws = [lift('2026-01-01', 100, [10, 10, 10])];
  assert.equal(next(ws, '2026-01-08').kg, 102.5);
  assert.equal(next(ws, '2026-01-14').reason, 'increase');
  assert.deepEqual([next(ws, '2026-01-15').kg, next(ws, '2026-01-15').reason], [90, 'layoff']);
  assert.equal(next(ws, '2026-02-01').kg, 80);
  assert.equal(next(ws, '2026-03-01').kg, 70);
});

test('training other things in the meantime is not a break', () => {
  const ws = [lift('2026-01-01', 100, [10, 10, 10]), lift('2026-01-10', 50, [8], 'row_bb'), lift('2026-01-20', 50, [8], 'row_bb')];
  assert.equal(next(ws, '2026-01-25').reason, 'increase');
  // ...unless this exercise was being rested
  assert.equal(next(ws, '2026-01-25', { dates: [] }).reason, 'layoff');
});

test('builds back in bigger steps, never past the old weight', () => {
  const ws = [lift('2026-01-01', 100, [8, 8, 8]), lift('2026-02-05', 80, [8, 8, 8])];
  const a = next(ws, '2026-02-08');
  assert.deepEqual([a.kg, a.reason], [87.5, 'rebuild'], 'about 10% at most');
  ws.push(lift('2026-02-08', 90, [8, 8, 7]));
  assert.equal(next(ws, '2026-02-12').kg, 95);
  ws.push(lift('2026-02-12', 97.5, [8, 8, 7]));
  assert.equal(next(ws, '2026-02-15').kg, 100);
  ws.push(lift('2026-02-15', 100, [8, 8, 7]));
  assert.equal(next(ws, '2026-02-18').reason, 'reps');
});

test('fewer reps after a cut in rest is not a stall at first', () => {
  const ws = [lift('2026-01-01', 100, [6, 6, 6], 'bench_bb', 90), lift('2026-01-04', 100, [6, 5, 4], 'bench_bb', 30), lift('2026-01-07', 100, [6, 5, 4], 'bench_bb', 30)];
  assert.equal(next(ws, '2026-01-10').reason, 'short_rest');
  ws.push(lift('2026-01-10', 100, [6, 5, 4], 'bench_bb', 30), lift('2026-01-13', 100, [6, 5, 4], 'bench_bb', 30), lift('2026-01-16', 100, [6, 5, 4], 'bench_bb', 30));
  assert.equal(next(ws, '2026-01-19').reason, 'stall');
});

test('bodyweight lifts ease back with fewer reps', () => {
  const pull = LIBRARY.find((e) => e.id === 'pushup') || LIBRARY.find((e) => e.equip[0].join() === 'bodyweight');
  const ws = [lift('2026-01-01', 0, [10, 10], pull.id)];
  const s = E.suggestNext(pull, E.exerciseHistory(pull.id, ws), { sets: 2, repMin: 8, repMax: 12 }, 'kg', { today: '2026-02-05', dates: E.liftDates(ws) });
  assert.deepEqual(s.reps, [8, 8]);
});

test('time away joins up, ends early and is counted by week', () => {
  let a = Aw.addAway([], '2026-03-09', '2026-03-12');
  a = Aw.addAway(a, '2026-03-13', '2026-03-20');
  assert.deepEqual(a, [{ from: '2026-03-09', to: '2026-03-20' }]);
  assert.equal(Aw.awayDays(a, '2026-03-09'), 7);
  assert.equal(Aw.awayDays(a, '2026-03-16'), 5);
  assert.deepEqual(Aw.endAway(a, '2026-03-11'), [{ from: '2026-03-09', to: '2026-03-10' }]);
  assert.deepEqual(Aw.endAway(a, '2026-03-09'), []);
});

test('a week away keeps the streak', () => {
  const day = (i, d) => ({ id: `${i}-${d}`, date: addDays('2026-01-05', 7 * i + d), endedAt: 1, exercises: [], cardio: [{ minutes: 20 }] });
  const ws = [0, 1, 3].flatMap((i) => [day(i, 0), day(i, 2)]);
  const g = (away) => streakState({ workouts: ws, goals: [{ from: '2000-01-03', n: 2 }], away, today: '2026-01-30' });
  assert.equal(g([]).streak, 1);
  assert.equal(g([{ from: '2026-01-19', to: '2026-01-25' }]).streak, 3);
  assert.equal(g([{ from: '2026-01-19', to: '2026-01-20' }]).streak, 1, 'two days off is not a week away');
});

test('a long gap is only asked about once it is unexplained', () => {
  const ws = [lift('2026-01-01', 100, [8])];
  assert.equal(Aw.unexplainedGap(ws, [], '2026-01-08'), null);
  assert.deepEqual(Aw.unexplainedGap(ws, [], '2026-01-15'), { from: '2026-01-02', to: '2026-01-14' });
  assert.equal(Aw.unexplainedGap(ws, [{ from: '2026-01-05', to: '2026-01-12' }], '2026-01-15'), null);
});

test('resting an exercise puts in a stand-in and gives the original back untouched', () => {
  const s = withSampleData(defaults(), today);
  const ctx = { library: LIBRARY, profiles: s.profiles, settings: s.settings, prefs: s.exercisePrefs };
  const next7 = { ...s.plans[wk], sessions: s.plans[wk].sessions.filter((x) => !x.date) };
  const id = next7.sessions[0].exercises[0].exId;
  const alt = E.suggestAlternatives(id, s.profiles[0], LIBRARY)[0].id;
  const resting = Aw.restExercise([], id, { today, weeks: 2, use: alt });
  assert.equal(resting[0].until, addDays(today, 14));
  const p = Aw.applyResting(next7, resting, ctx);
  const coming = p.sessions;
  assert.ok(coming.every((x) => x.exercises.every((e) => e.exId !== id)));
  assert.ok(coming.some((x) => x.exercises.some((e) => e.was?.exId === id)));
  assert.deepEqual(Aw.bringBack(p.sessions, id), next7.sessions);
  const kept = Aw.keepSwap(s.routine.sessions, id, LIBRARY.find((e) => e.id === alt), 'general', s.settings);
  assert.ok(kept.every((d) => d.exercises.every((e) => e.exId !== id)));
});

test('backup reminder goes by workouts at risk', () => {
  const at = (n) => Array.from({ length: n }, (_, i) => ({ id: String(i), date: '2026-03-02', endedAt: 2000 + i }));
  assert.equal(backupState({ workouts: at(2) }, null, today).due, false);
  assert.equal(backupState({ workouts: at(3) }, null, today).due, true);
  assert.deepEqual(backupState({ workouts: at(7), lastExportAt: 1000 }, '2026-03-01', today), { workouts: 7, days: 10, due: false });
  assert.equal(backupState({ workouts: at(8), lastExportAt: 1000 }, '2026-03-01', today).due, true);
  assert.equal(backupState({ workouts: at(1), lastExportAt: 1000 }, '2026-02-01', today).due, true);
  assert.equal(backupState({ workouts: at(1), lastExportAt: 9000 }, '2026-02-01', today).due, false, 'nothing new to lose');
  const ask = (asked, later = null) => askBackup({ due: true }, { asked, later }, today);
  assert.deepEqual([ask(null), ask(today), ask(today, today), ask(addDays(today, -3)), ask(addDays(today, -7))], [true, true, false, false, true], 'one day a week at most');
  assert.equal(askBackup({ due: false }, {}, today), false);
});

test('bad time away in a backup is refused', () => {
  const s = defaults();
  s.away = [{ from: 'soon' }];
  assert.ok(validate(s).some((e) => e.includes('away')));
});

test('one or two days off are rest days, not time away', () => {
  const one = [{ from: today, to: today }];
  assert.deepEqual([Aw.isRestDay(one, today), Aw.isAway(one, today), Aw.isOff(one, today)], [true, false, true]);
  // However many there are in a week, they don't pause it.
  const three = [0, 2, 4].map((n) => ({ from: addDays(wk, n), to: addDays(wk, n) }));
  assert.equal(Aw.isAwayWeek(three, wk), false);
  assert.equal(streakState({ workouts: [], goals: [{ from: '2026-01-01', n: 3 }], away: three, today }).week.away, false);
  // Three in a row is a break, however it was put together.
  const joined = [1, 2, 3].reduce((a, n) => Aw.addAway(a, addDays(wk, n), addDays(wk, n)), []);
  assert.deepEqual([joined.length, Aw.isAwayWeek(joined, wk), Aw.isRestDay(joined, today)], [1, true, false]);
  assert.deepEqual(Aw.dayOn(joined, today), [{ from: addDays(wk, 1), to: addDays(wk, 1) }, { from: addDays(wk, 3), to: addDays(wk, 3) }]);
  assert.deepEqual(Aw.dayOn(one, today), []);
  // A rest day in the middle doesn't explain two weeks without training.
  const last = [{ date: addDays(today, -14) }];
  assert.ok(Aw.unexplainedGap(last, [{ from: addDays(today, -13), to: addDays(today, -13) }], today));
});

test('what a rest day leaves of the week', () => {
  const thu = addDays(wk, 3);
  const did = [0, 3].map((n) => ({ date: addDays(wk, n) }));
  const at = (away, n = 3, workouts = did) => weekLeft({ workouts, goals: [{ from: '2026-01-01', n }], away }, addDays(wk, 4), thu);
  assert.deepEqual(at([]), { goal: 3, need: 1, left: 3 }, 'today is used up');
  assert.deepEqual(at([{ from: addDays(wk, 4), to: addDays(wk, 4) }]), { goal: 3, need: 1, left: 2 });
  assert.deepEqual(at([{ from: addDays(wk, 4), to: addDays(wk, 6) }]), { goal: 3, need: 1, left: 0 });
  assert.equal(at([], 2).need, 0);
  assert.equal(at([], 3, did.slice(0, 1)).left, 4, 'today still counts until it\'s used');
});
