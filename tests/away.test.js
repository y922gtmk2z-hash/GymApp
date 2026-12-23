import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Aw from '../js/away.js';
import * as E from '../js/engine.js';
import { gameState } from '../js/game.js';
import { backupState } from '../js/stats.js';
import { muscleStatus, propose } from '../js/adapt.js';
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
  assert.deepEqual(E.stalledExercises(ws, '2026-01-10'), []);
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

test('sessions on days away are set aside, then come back', () => {
  const s = withSampleData(defaults(), today);
  const plan = s.plans[wk];
  const off = Aw.applyAway(plan, [{ from: wk, to: addDays(wk, 6) }]);
  assert.ok(off.sessions.every((x) => x.skipped && x.settled && x.away));
  const args = { goal: 'general', focus: {}, library: LIBRARY, profiles: s.profiles, settings: s.settings, prefs: s.exercisePrefs, plan: off, workouts: [], today, exMuscle: (id) => LIBRARY.find((e) => e.id === id)?.primary };
  assert.equal(propose(args), null, 'nothing to catch up on');
  assert.deepEqual(muscleStatus(args).risk, []);
  const strip = (p) => p.sessions.map(({ settled, ...x }) => x);
  assert.deepEqual(strip(Aw.applyAway(off, [])), strip(plan));
});

test('a week away keeps the streak without using a shield', () => {
  const day = (i, d) => ({ id: `${i}-${d}`, date: addDays('2026-01-05', 7 * i + d), endedAt: 1, exercises: [], cardio: [{ minutes: 20 }] });
  const ws = [0, 1, 3].flatMap((i) => [day(i, 0), day(i, 2)]);
  const g = (away) => gameState({ workouts: ws, goals: [{ from: '2000-01-03', n: 2 }], away, today: '2026-01-30' });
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
  const ctx = { today, library: LIBRARY, profiles: s.profiles, settings: s.settings, prefs: s.exercisePrefs };
  const next7 = s.plans[wk];
  const id = next7.sessions.find((x) => x.date >= today && x.kind === 'lift').exercises[0].exId;
  const alt = E.suggestAlternatives(id, s.profiles[0], LIBRARY)[0].id;
  const resting = Aw.restExercise([], id, { today, weeks: 2, use: alt });
  assert.equal(resting[0].until, addDays(today, 14));
  const p = Aw.applyResting(next7, resting, ctx);
  const coming = p.sessions.filter((x) => x.date >= today && x.kind === 'lift');
  assert.ok(coming.every((x) => x.exercises.every((e) => e.exId !== id)));
  assert.ok(coming.some((x) => x.exercises.some((e) => e.was?.exId === id)));
  assert.deepEqual(p.sessions.filter((x) => x.date < today), next7.sessions.filter((x) => x.date < today));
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
  assert.equal(backupState({ workouts: at(1), lastExportAt: 9000 }, '2026-02-01', today).due, true);
});

test('bad time away in a backup is refused', () => {
  const s = defaults();
  s.away = [{ from: 'soon' }];
  assert.ok(validate(s).some((e) => e.includes('away')));
});
