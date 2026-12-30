// What went wrong in real use, so it can't again: a file that wasn't a backup, more weight shown as a loss, a goal called stuck too soon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, parseBackup } from '../js/schema.js';
import { overall } from '../js/trends.js';
import { mainLifts } from '../js/level.js';
import { LIBRARY as library, defaultProfiles } from '../js/data.js';
import { status } from '../js/goals.js';
import { nextFor } from '../js/steps.js';
import { tiredNext } from '../js/balance.js';
import { leavePlan } from '../js/mine.js';
import * as Rot from '../js/rotation.js';
import { addDays, weekStart } from '../js/util.js';
import { routineOf } from './helpers.js';

const today = '2026-12-30';
const set = (kg, reps, o = {}) => ({ kg, reps, done: true, warmup: false, ...o });
const log = (date, exId, kg, reps, o = {}) => ({ id: `${date}-${exId}`, date, endedAt: Date.parse(date), cardio: [], place: 'gym', exercises: [{ exId, repMin: 8, repMax: 12, sets: [set(kg, reps), set(kg, reps), set(kg, reps)] }], ...o });

test('only a Gym backup can replace what\'s here', () => {
  for (const x of ['{}', '{"name":"holiday photos"}', '{"app":"gym-pwa"}', '{"app":"gym-pwa","data":{}}', '{"app":"other","data":{"version":3,"workouts":[]}}', '{"version":3}', '[]', 'hello'])
    assert.equal(parseBackup(x).ok, false, x);
  assert.equal(parseBackup(JSON.stringify({ app: 'gym-pwa', data: defaults() })).ok, true);
});

test('going up in weight never looks like getting weaker', () => {
  // 40 kg up to 12 reps, then 42.5 for 8: just as strong, whatever the sum says.
  const ws = [[21, 40, 8], [18, 40, 10], [14, 40, 12], [10, 40, 12], [5, 42.5, 8], [1, 42.5, 8]].map(([n, kg, r]) => log(addDays(today, -n), 'bench_bb', kg, r));
  const at = (n) => overall(ws.slice(0, n), library, today).pct;
  assert.ok(at(6) >= at(4) && at(4) > 0, `${at(4)} then ${at(6)}`);
  const { points } = mainLifts({ workouts: ws, metrics: [], library, today, area: 'Chest', muscles: ['chest'] });
  assert.ok(points.at(-1).est >= points.at(-3).est, 'nor on the graph');
  // Fewer reps than asked at the new weight, or the same weight for fewer, is still less.
  const worse = [...ws.slice(0, 4), log(addDays(today, -5), 'bench_bb', 40, 8), log(addDays(today, -1), 'bench_bb', 40, 8)];
  assert.ok(overall(worse, library, today).pct < at(4));
  const short = [...ws.slice(0, 4), log(addDays(today, -5), 'bench_bb', 42.5, 5), log(addDays(today, -1), 'bench_bb', 42.5, 5)];
  assert.ok(overall(short, library, today).pct < at(4));
});

test('two weeks in, a goal isn\'t called stuck', () => {
  const g = { id: 'g', exId: 'bench_bb', kind: 'kg', start: 55, target: 80, from: addDays(today, -30), by: addDays(today, 60), plan: true };
  const few = [14, 10, 5, 1].map((n) => log(addDays(today, -n), 'bench_bb', 40, 10));
  assert.equal(status(g, { workouts: few, today }).state, 'new');
  const months = [55, 48, 41, 34, 27, 20, 13, 6, 1].map((n) => log(addDays(today, -n), 'bench_bb', 40, 10));
  assert.equal(status(g, { workouts: months, today }).state, 'behind', 'but it is once there\'s enough to go on');
});

test('with only kettlebells there, only weights they come in', () => {
  const home = { ...defaultProfiles()[0], id: 'home', equipment: ['bodyweight', 'kettlebell'] };
  const ex = library.find((e) => e.id === 'goblet_squat');
  for (const [kg, reps] of [[22.5, 12], [12.5, 9], [25, 12], [10, 6], [16, 12]]) {
    const st = { settings: { units: 'kg', restDefaults: null }, profiles: [home], resting: [], workouts: [log(addDays(today, -3), 'goblet_squat', kg, reps, { place: 'home' })] };
    const next = nextFor(st, ex, { sets: 3, repMin: 8, repMax: 12, restSec: 90 }, { today, profile: home });
    assert.equal(next.kg % 4, 0, `${kg} × ${reps} → ${next.kg}`);
    assert.ok(next.kg <= kg * 1.3);
  }
});

const person = (n) => {
  const routine = routineOf(n);
  const st = { ...defaults(), onboarded: true, routine };
  st.routine = Rot.newPlan(st, routine.sessions, { date: addDays(weekStart(today), -7), at: 1 });
  return st;
};

test('taking a workout out of the plan leaves one rest day, not two side by side', () => {
  const st = person(3);
  const [a, b, c] = st.routine.sessions.map((d) => d.id);
  st.routine.cards = [{ id: '1', day: a }, { id: '2', rest: true }, { id: '3', day: b }, { id: '4', rest: true }, { id: '5', day: c }];
  const names = (r) => r.cards.map((x) => x.day || 'rest');
  assert.deepEqual(names(leavePlan(st, b, { date: today, at: 2 }).routine), [a, 'rest', c]);
  st.routine.cards.push({ id: '6', rest: true });
  assert.equal(names(leavePlan(st, a, { date: today, at: 2 }).routine).filter((x) => x === 'rest').length, 2, 'and round the end');
});

test('what\'s offered instead of a tired muscle doesn\'t train it either', () => {
  for (const n of [2, 3, 4, 5]) {
    const st = person(n);
    for (const d of st.routine.sessions) {
      const w = { id: 'x', mine: 'gone', date: addDays(today, -1), endedAt: 1, cardio: [], name: 'x', exercises: d.exercises.map((e) => ({ exId: e.exId, sets: Array.from({ length: 5 }, () => set(40, 10)) })) };
      const t = tiredNext({ ...st, workouts: [w], plans: {} }, today, library);
      if (t?.instead) assert.ok(!t.instead.exercises.some((e) => t.muscles.includes(e.muscle)), `${n}: ${t.muscles} then ${t.instead.name}`);
    }
  }
});

test('one stopped early to do again takes no turn', () => {
  const st = person(3);
  const first = Rot.whoseTurn ? Rot.upNext(st, today)[0] : null;
  const w = { id: 'w', date: addDays(today, -1), endedAt: 5, cardio: [], name: first.name, exercises: first.exercises.slice(0, 1).map((e) => ({ exId: e.exId, sets: [set(20, 10)] })) };
  const full = { ...w, exercises: first.exercises.map((e) => ({ exId: e.exId, sets: [set(20, 10)] })) };
  assert.notEqual(Rot.upNext({ ...st, workouts: [full] }, today)[0].id, first.id);
  assert.equal(Rot.upNext({ ...st, workouts: [{ ...full, part: true }] }, today)[0].id, first.id);
});
