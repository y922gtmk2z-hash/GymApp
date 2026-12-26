// Drop sets: part of the set before them. They add to what was lifted and nothing else: no weight, record, level or count may move because of one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import * as S from '../js/stats.js';
import * as D from '../js/day.js';
import { dropReps, dropShare, dropWeight } from '../js/loading.js';
import { nextFor, earned, liftsUp } from '../js/steps.js';
import { overall } from '../js/trends.js';
import { strength } from '../js/level.js';
import { winOf, winState } from '../js/win.js';
import { setsCsv } from '../js/csv.js';
import { setsText, loadKind } from '../js/units.js';
import { withSampleData } from '../js/sample.js';
import { defaults, migrate, validate, VERSION } from '../js/schema.js';
import { addDays } from '../js/util.js';
import { LIBRARY, isMain, isTimed, setShares } from '../js/data.js';

const today = '2026-11-19';
const byId = Object.fromEntries(LIBRARY.map((e) => [e.id, e]));
const set = (kg, reps, x = {}) => ({ kg, reps, done: true, warmup: false, ...x });
const drop = (kg, reps) => set(kg, reps, { drop: true });
/** Every set with a weight followed by a drop set, with more reps than anyone should be judged on. */
const withDrops = (s) => ({ ...s, workouts: s.workouts.map((w) => ({ ...w, exercises: w.exercises.map((e) => (isTimed(e.exId) ? e : { ...e, sets: e.sets.flatMap((x) => (x.kg ? [x, drop(x.kg * 0.6, 20)] : [x])) })) })) });

test('drop sets change nothing but the total lifted', () => {
  const a = withSampleData(defaults(), today);
  const b = withDrops(a);
  assert.deepEqual(validate(b), []);
  const lib = LIBRARY;
  const ids = [...new Set(a.workouts.flatMap((w) => w.exercises.map((e) => e.exId)))];
  const profile = a.profiles[0];
  const seen = (s) => ({
    next: ids.map((id) => nextFor(s, byId[id], { sets: 3, repMin: 8, repMax: 12 }, { today, profile })),
    history: ids.map((id) => E.exerciseHistory(id, s.workouts)),
    prs: S.recomputeAllPRs(s.workouts).map((w) => w.prs),
    best: S.bestSets(s.workouts),
    muscles: S.weeklySetsByMuscle(s.workouts, (id) => setShares(byId[id])),
    overall: overall(s.workouts, lib, today),
    strength: strength({ workouts: s.workouts, metrics: [{ date: today, weightKg: 90 }], library: lib, standards: 'male', today }),
    earned: s.workouts.slice(-3).map((w) => earned(s, w, lib, today)),
    up: s.workouts.slice(-3).map((w) => liftsUp(s, w, lib)),
    sets: s.workouts.map((w) => S.workoutVolume(w).sets),
  });
  assert.ok(seen(a).strength && seen(a).overall, 'there\'s something to compare');
  assert.deepEqual(seen(b), seen(a));
  assert.ok(a.workouts.every((w, i) => S.workoutVolume(b.workouts[i]).volume >= S.workoutVolume(w).volume));
  assert.ok(S.workoutVolume(b.workouts.at(-1)).volume > S.workoutVolume(a.workouts.at(-1)).volume);
});

test('10 at 50 kg, stopped at 6 and finished at 30: the next workout goes by the 6', () => {
  const was = (sets) => E.suggestNext(byId.bench_bb, E.exerciseHistory('bench_bb', [{ id: 'w', date: '2026-11-16', endedAt: 1, exercises: [{ exId: 'bench_bb', repMin: 8, repMax: 10, sets }] }]), { sets: 3, repMin: 8, repMax: 10 });
  const tired = was([set(50, 10), set(50, 10), set(50, 6), drop(30, 4)]);
  assert.deepEqual(tired, was([set(50, 10), set(50, 10), set(50, 6)]));
  assert.equal(tired.kg, 50, 'six and four isn\'t ten');
});

test('a drop set opens with the reps that were missing, or as many again', () => {
  assert.equal(dropReps(6, 10), 4);
  assert.equal(dropReps(10, 10), 10);
  assert.equal(dropReps(12, 10), 12);
});

test('how far it drops: a fifth at first, then as far as last time', () => {
  assert.equal(dropShare([]), 0.2);
  assert.equal(dropWeight(50, 'barbell'), 40);
  const by = dropShare([{ sets: [set(50, 10)] }, { sets: [set(50, 6), drop(30, 4)] }, { sets: [set(50, 6), drop(45, 4)] }]);
  assert.equal(dropWeight(50, 'barbell', 'kg', { by }), 30);
  assert.equal(dropWeight(60, 'barbell', 'kg', { by }), 35);
  assert.equal(dropShare([{ sets: [set(50, 6), { ...drop(30, 4), done: false }] }]), 0.2, 'one not done yet says nothing');
});

test('every kind of weight has something lighter, or no drop set', () => {
  for (const ex of LIBRARY) {
    const kind = loadKind(ex);
    const to = dropWeight(30, kind);
    if (kind === 'assisted') assert.ok(to > 30, `${ex.id}: more help is easier`);
    else assert.ok(to < 30 && to >= 0, ex.id);
  }
  assert.equal(dropWeight(20, 'barbell'), null, 'an empty bar');
  assert.equal(dropWeight(0, 'dumbbell'), null);
  assert.equal(dropWeight(null, 'machine'), null);
  assert.equal(dropWeight(10, 'bodyweight'), 0, 'added weight comes off');
});

test('sets still to do carry on as if it wasn\'t there', () => {
  const e = { exId: 'bench_bb', repMin: 8, repMax: 10, sets: [set(50, 6), { ...drop(30, 4), done: false }, set(50, 10, { done: false })] };
  const r = D.surprise(e, 0, byId.bench_bb, 'kg');
  assert.equal(r.dir, 'down');
  const after = D.retune(e, 0, r);
  assert.equal(after.sets[1].kg, 30);
  assert.equal(after.sets[2].kg, r.kg);
  assert.equal(D.surprise(e, 1, byId.bench_bb, 'kg'), null);
});

test('it never gets a win, or loses one', () => {
  const s = withSampleData(defaults(), today);
  const profile = s.profiles[0];
  s.workouts = [21, 14, 7].map((n, i) => ({ id: `w${i}`, date: addDays(today, -n), endedAt: 1, place: profile.id, prs: [], cardio: [], exercises: [{ exId: 'bench_bb', repMin: 8, repMax: 10, restSec: 90, sets: [set(50, 10), set(50, 10), set(50, i === 2 ? 9 : 8)] }] }));
  Object.assign(s, { plans: {}, liftGoals: [], away: [], resting: [], lastDeloadWeek: null });
  const item = [{ exId: 'bench_bb', muscle: 'chest', sets: 3, repMin: 8, repMax: 10 }];
  s.routine = { ...s.routine, active: true, sessions: [{ id: 'd', name: 'D', profileId: profile.id, muscles: ['chest'], exercises: item }], cards: undefined };
  const o = { today, profile };
  const win = winOf(s, item, LIBRARY, o);
  assert.equal(win?.kind, 'near');
  const run = (sets) => winState(s, { id: 'now', date: today, exercises: [{ ...item[0], restSec: 90, sets }] }, win, LIBRARY, o).state;
  assert.equal(run([set(50, 10), set(50, 10), set(50, 10), drop(30, 4)]), 'got');
  assert.equal(run([set(50, 10), set(50, 10), set(50, 6), drop(30, 12)]), 'missed');
});

test('it says it\'s a drop set wherever it\'s written down', () => {
  const sets = [set(50, 6), drop(30, 4), set(50, 8)];
  assert.equal(setsText(sets, 'kg'), '50×6, drop 30×4, 50×8');
  const rows = setsCsv([{ date: today, name: 'A', exercises: [{ exId: 'bench_bb', sets }] }], { exercise: () => 'Bench' }).split('\r\n').map((r) => r.split(',').slice(3, 7).join());
  assert.deepEqual(rows.slice(1, 4), ['1,working,50,6', '1,drop,30,4', '2,working,50,8']);
  assert.deepEqual(sets.filter(isMain).length, 2);
});

test('older data opens, and a broken drop set is refused', () => {
  const s = withSampleData(defaults(), today);
  const old = migrate({ ...structuredClone(s), version: 14 });
  assert.equal(old.version, VERSION);
  assert.deepEqual(validate(old), []);
  old.workouts[0].exercises[0].sets[0].drop = 'yes';
  assert.ok(validate(old).some((e) => /drop/.test(e)));
});

test('a new weight for the sets left is what they aim for, so none opens looking short', () => {
  const e = { exId: 'bench_bb', repMin: 8, repMax: 10, sets: [set(50, 6), set(50, 9, { done: false, aim: 12 })] };
  assert.equal(D.retune(e, 0, { kg: 45, reps: 8 }).sets[1].aim, 8);
});
