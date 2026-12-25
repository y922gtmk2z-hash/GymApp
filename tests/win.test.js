// Today's win: the one set worth getting, and that it never promises what the next workout won't do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstTry, winOf, winSet, winState } from '../js/win.js';
import { earned, nextFor } from '../js/steps.js';
import { withSampleData } from '../js/sample.js';
import { defaults } from '../js/schema.js';
import { LIBRARY, isTimed } from '../js/data.js';
import { isHarder, loadKind } from '../js/units.js';
import { addDays, weekStart } from '../js/util.js';

const today = '2026-03-11';
const ex = (id) => LIBRARY.find((e) => e.id === id);
const plan = { sets: 3, repMin: 8, repMax: 12 };
const gym = { id: 'gym', equipment: ['barbell', 'rack', 'bench', 'dumbbells', 'cables', 'machines', 'pullup_bar'] };
const o = { today, profile: gym };
const done = (kg, reps) => reps.map((r) => ({ kg, reps: r, done: true }));
/** Each exercise three weeks running, the last time with these reps. lifts: {id: [kg, reps]}. */
function state(lifts) {
  const s = withSampleData(defaults(), today);
  s.workouts = [21, 14, 7].map((ago, i) => ({ id: `w${ago}`, date: addDays(today, -ago), endedAt: 1, place: 'gym', cardio: [], prs: [],
    exercises: Object.entries(lifts).map(([exId, [kg, reps]]) => ({ exId, repMin: 8, repMax: 12, restSec: 90, sets: done(kg, i === 2 ? reps : [8, 8, 8]) })) }));
  Object.assign(s, { plans: {}, liftGoals: [], resting: [], away: [], lastDeloadWeek: null });
  s.routine = { ...s.routine, active: true, sessions: [{ id: 'd', name: 'D', profileId: 'gym', muscles: ['chest'], exercises: items(lifts) }], cards: undefined };
  return s;
}
const items = (lifts) => Object.keys(lifts).map((exId) => ({ exId, muscle: ex(exId).primary, ...plan }));
const win = (lifts, st = state(lifts), extra = {}) => winOf(st, items(lifts), LIBRARY, { ...o, ...extra });
/** A workout under way, as it opens. */
function running(st, lifts, feel) {
  return { id: 'now', date: today, profileId: 'gym', ...(feel ? { feel } : {}), exercises: items(lifts).map((e) => {
    const sug = nextFor(st, ex(e.exId), plan, { today, profile: gym });
    return { ...e, suggestion: sug, sets: sug.reps.map((reps) => ({ kg: sug.kg, reps, done: false })) };
  }) };
}
const tick = (w, i, reps, kg) => { const s = w.exercises[i].sets.find((x) => !x.done); Object.assign(s, { reps, done: true }, kg ? { kg } : {}); };

test('close to going up: goal lifts first, then big lifts, then the nearest', () => {
  const lifts = { curl_db: [12, [12, 12, 11]], row_bb: [50, [12, 12, 10]], bench_bb: [60, [12, 11, 10]] };
  assert.deepEqual([win(lifts).kind, win(lifts).exId, win(lifts).toGo], ['near', 'row_bb', 2], 'a big lift before a small one that is nearer');
  const st = state(lifts);
  st.liftGoals = [{ id: 'g', exId: 'bench_bb', kind: 'kg', start: 50, target: 80, from: '2026-02-01', by: '2026-08-01' }];
  assert.equal(win(lifts, st).exId, 'bench_bb');
  assert.equal(win({ bench_bb: [60, [10, 9, 9]] }), null, 'too far off');
  assert.equal(win({ pushup: [0, [12, 12, 11]] }), null, 'no weight to add');
});

test('nothing close: a weight never lifted before, but not one that has been', () => {
  const lifts = { bench_bb: [60, [12, 12, 12]], row_bb: [50, [9, 9, 9]] };
  assert.deepEqual([win(lifts).kind, win(lifts).to], ['new', 62.5]);
  const st = state(lifts);
  st.workouts[0].exercises[0].sets[0].kg = 62.5;
  assert.equal(win(lifts, st), null);
  assert.equal(win({ ...lifts, squat_bb: [80, [12, 12, 11]] }).exId, 'squat_bb', 'close beats new');
});

test('quiet when it is a time to take it easy', () => {
  const lifts = { bench_bb: [60, [12, 12, 11]] };
  const st = state(lifts);
  assert.ok(win(lifts, st));
  assert.equal(win(lifts, st, { w: { feel: 'light' } }), null);
  assert.equal(win(lifts, st, { w: { deload: true } }), null);
  st.plans = { [weekStart(today)]: { deload: true, sessions: [] } };
  assert.equal(win(lifts, st), null);
  const back = state(lifts);
  back.workouts.forEach((w) => { w.date = addDays(w.date, -30); });
  assert.equal(win(lifts, back), null, 'after a break');
});

test('a test day, and a first full one that is worth a try', () => {
  const lifts = { bench_bb: [60, [12, 12, 11]] };
  const t = { goalId: 'g', kind: 'kg', target: 80 };
  assert.deepEqual(winOf(state(lifts), [...items(lifts), { exId: 'squat_bb', sets: 3, repMin: 1, repMax: 1, test: t }], LIBRARY, o), { kind: 'test', exId: 'squat_bb', test: t });
  const st = state({ lat_pulldown: [80, [12, 12, 11]] });
  st.metrics = [{ id: 'm', date: today, weightKg: 80 }];
  st.liftGoals = [{ id: 'p', exId: 'pullup', kind: 'reps', start: 0, target: 1, from: '2026-01-01', by: '2026-08-01' }];
  const at = items({ lat_pulldown: 0 });
  assert.deepEqual(winOf(st, at, LIBRARY, o), { kind: 'first', exId: 'pullup' });
  assert.equal(firstTry(st, at, LIBRARY, { today, profile: { equipment: [] } }), null, 'nothing to hang from');
  assert.equal(firstTry(st, items({ bench_bb: 0 }), LIBRARY, o), null, 'another muscle');
});

test('only the set that decides it is pointed at, and the result is what happened', () => {
  const lifts = { bench_bb: [60, [12, 12, 11]] };
  const st = state(lifts);
  const w = running(st, lifts);
  const the = winOf(st, w.exercises, LIBRARY, { ...o, w });
  const at = (j) => winSet(st, w, the, [0, j], LIBRARY, o);
  assert.deepEqual([at(0), at(2)], [null, null], 'more than one left');
  tick(w, 0, 12); tick(w, 0, 12);
  assert.deepEqual(at(2), { need: 12, to: 62.5 });
  assert.equal(winState(st, w, the, LIBRARY, o).state, 'open');
  tick(w, 0, 12);
  assert.deepEqual(winState(st, w, the, LIBRARY, o), { state: 'got', to: 62.5 });
  w.exercises[0].sets[2].reps = 10;
  assert.deepEqual(winState(st, w, the, LIBRARY, o), { state: 'missed', toGo: 2 });
  const early = running(st, lifts);
  tick(early, 0, 10); tick(early, 0, 12);
  assert.equal(winSet(st, early, the, [0, 2], LIBRARY, o), null, 'already gone, so nothing is asked');
});

test('a new weight is got by one set in the range, and pushing makes one', () => {
  const lifts = { bench_bb: [60, [12, 12, 12]] };
  const st = state(lifts);
  const w = running(st, lifts);
  const the = winOf(st, w.exercises, LIBRARY, { ...o, w });
  assert.deepEqual(winSet(st, w, the, [0, 0], LIBRARY, o), { need: 8, to: 62.5 });
  tick(w, 0, 6);
  assert.equal(winState(st, w, the, LIBRARY, o).state, 'open');
  tick(w, 0, 8);
  assert.deepEqual(winState(st, w, the, LIBRARY, o), { state: 'got', to: 62.5 });
  const near = { bench_bb: [60, [12, 12, 11]] };
  const pushed = running(state(near), near, 'push');
  pushed.exercises[0].suggestion.kg = 62.5;
  assert.equal(winOf(state(near), pushed.exercises, LIBRARY, { ...o, w: pushed }).kind, 'new');
});

test('every exercise: a win got is exactly what goes up next time', () => {
  let n = 0;
  for (const x of LIBRARY.filter((e) => !isTimed(e.id) && !['bodyweight', 'bands'].includes(loadKind(e)))) for (const kg of [10, 20, 42.5]) {
    const lifts = { [x.id]: [kg, [12, 12, 11]] };
    const st = state(lifts);
    const w = running(st, lifts);
    const the = winOf(st, w.exercises, LIBRARY, { ...o, w });
    if (the?.kind !== 'near') continue;
    n++;
    for (let j = 0; j < 3; j++) {
      const said = winSet(st, w, the, [0, j], LIBRARY, o);
      assert.equal(!!said, j === 2, `${x.id} at ${kg}, set ${j + 1}`);
      tick(w, 0, the.need);
      if (!said) continue;
      const saved = { ...w, endedAt: 2, place: 'gym', cardio: [], prs: [] };
      const after = { ...st, workouts: [...st.workouts, saved] };
      const next = nextFor(after, x, plan, { today: addDays(today, 7), profile: gym });
      assert.equal(said.to, next.kg, `${x.id} at ${kg}: said and done`);
      assert.ok(isHarder(next.kg, the.kg, loadKind(x)));
      assert.equal(winState(st, w, the, LIBRARY, o).to, next.kg);
      assert.deepEqual(earned(after, saved, LIBRARY, today).map((s) => s.to), [next.kg]);
    }
  }
  assert.ok(n > 100, `${n} checked`);
});
