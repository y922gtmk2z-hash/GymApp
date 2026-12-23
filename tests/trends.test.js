import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/trends.js';
import * as C from '../js/coach.js';
import { withSampleData } from '../js/sample.js';
import { defaults } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { plannedSetsByMuscle } from '../js/engine.js';
import { addDays, weekStart } from '../js/util.js';

const today = '2026-03-11';
const wk = weekStart(today);
const name = (id) => LIBRARY.find((e) => e.id === id)?.name || id;
const args = (st) => ({ st, today, library: LIBRARY, profiles: st.profiles, settings: st.settings, goal: 'general', focus: st.builder.focus, prefs: st.exercisePrefs, supersets: false, name });
const w = (date, kg, o = {}) => ({ id: date + (o.id || ''), date, exercises: [{ exId: o.id || 'x', repMin: 5, repMax: 8, restSec: o.rest || 60, sets: [{ kg, reps: o.reps || 5, done: true }] }] });

/** 12 full weeks following the plan. kg(exId, weeksAgo) says how strong each lift is. */
function history(kg) {
  const s = withSampleData(defaults(), today);
  s.workouts = [];
  for (const [k, p] of Object.entries(s.plans)) {
    if (k >= wk) continue;
    const ago = Math.round((Date.parse(wk) - Date.parse(k)) / 6048e5);
    for (const x of p.sessions) if (x.kind === 'lift') s.workouts.push({ id: x.id, date: x.date, sessionId: x.id, durationSec: 3000, cardio: [], prs: [],
      exercises: x.exercises.map((e) => ({ exId: e.exId, repMin: e.repMin, repMax: e.repMax, restSec: e.restSec, sets: Array.from({ length: e.sets }, () => ({ kg: kg(e.exId, ago), reps: e.repMin, done: true })) })) });
  }
  return s;
}
const rising = (id, ago) => 100 - ago * 2;

test('trend: up, flat, down, and quiet without enough to go on', () => {
  const at = (f, o) => T.liftTrend('x', [1, 2, 3, 4, 5, 6, 7, 8].map((n) => w(addDays(today, -7 * n + 1), f(n), typeof o === 'function' ? o(n) : o)), today);
  assert.equal(at((n) => 100 - n * 2).state, 'up');
  const flat = at((n) => (n > 5 ? 95 : 100));
  assert.equal(flat.state, 'flat');
  assert.equal(flat.weeks, 4);
  assert.equal(at((n) => 80 + n * 2).state, 'down');
  assert.equal(T.liftTrend('x', [1, 2, 3].map((n) => w(addDays(today, -7 * n), 100)), today), null);
  assert.equal(at((n) => (n <= 3 ? 90 : 100), (n) => ({ rest: n <= 3 ? 30 : 120 })), null, 'shorter rests are not a stall');
});

test('says nothing while everything is going up', () => assert.equal(C.suggest(args(history(rising))), null));

test('a stalled muscle gets two more sets, or something new when it has plenty', () => {
  const chest = (id) => LIBRARY.find((e) => e.id === id).primary === 'biceps';
  const s = history((id, ago) => (chest(id) ? 60 : rising(id, ago)));
  const before = plannedSetsByMuscle({ sessions: s.routine.sessions }).biceps;
  const r = C.suggest(args(s));
  assert.equal(r.key, 'more:biceps');
  assert.equal(r.trial, 4);
  assert.match(r.evidence, new RegExp(`on ${before} biceps sets a week`));
  assert.match(r.evidence, /worth trying/);
  const after = C.applyEdits(s.routine, r.options[0].edits, args(s));
  assert.equal(plannedSetsByMuscle({ sessions: after.sessions }).biceps, before + 2);
  const back = C.applyEdits(after, C.undoEdits(s.routine, r.options[0].edits), args(s));
  assert.deepEqual(back.sessions.map((d) => d.exercises), s.routine.sessions.map((d) => d.exercises));
  // Skipping those sessions explains the stall better than the plan does.
  for (const x of s.workouts) if (x.date >= addDays(wk, -35)) x.exercises = x.exercises.filter((e) => !chest(e.exId) || Number(x.date.slice(8)) % 3 === 0);
  assert.notEqual(C.suggest(args(s))?.key, 'more:biceps');
});

test('one stuck lift while its neighbours improve: try something similar, and swap back exactly', () => {
  const s0 = history(rising);
  const day = s0.routine.sessions.find((d) => d.exercises.filter((e) => e.muscle === 'back').length > 1);
  const stuck = day.exercises.find((e) => e.muscle === 'back').exId;
  const s = history((id, ago) => (id === stuck ? 70 : rising(id, ago)));
  const r = C.suggest(args(s));
  assert.equal(r.key, `change:${stuck}`);
  assert.equal(r.trial, 6);
  const after = C.applyEdits(s.routine, r.options[0].edits, args(s));
  assert.ok(!after.sessions.some((d) => d.exercises.some((e) => e.exId === stuck)));
  const back = C.applyEdits(after, C.undoEdits(s.routine, r.options[0].edits), args(s));
  assert.deepEqual(back.sessions.map((d) => d.exercises), s.routine.sessions.map((d) => d.exercises));
});

test('lifts slipping together suggest rest, not more work', () => {
  const s = history((id, ago) => 60 + ago * 2);
  s.workouts.slice(-4).forEach((x) => { x.feel = 'rough'; });
  const r = C.suggest(args(s));
  assert.equal(r.key, 'slip');
  assert.equal(r.options[0].light, addDays(wk, 7));
  assert.match(r.evidence, /rough before 4/);
  assert.ok(r.options[1].minutes < 0);
  s.lastDeloadWeek = addDays(wk, -7);
  assert.notEqual(C.suggest(args(s))?.key, 'slip', 'just had a lighter week');
});

test('one experiment at a time', () => {
  const s = history((id, ago) => 60 + ago * 2);
  s.coach.trials = [{ id: 't', since: today, weeks: 4, watch: [], before: {}, undo: [] }];
  assert.equal(C.suggest(args(s)), null);
});

test('a trial waits out time away, then compares before and after', () => {
  const t = { id: 't', since: '2026-02-01', weeks: 4, watch: ['x'], before: { x: 100 }, undo: [] };
  assert.equal(T.trialEnds(t), '2026-03-01');
  assert.equal(T.trialEnds(t, [{ from: '2026-02-10', to: '2026-02-16' }]), '2026-03-08');
  const v = (kgs) => T.trialResult(t, kgs.map((k, i) => w(addDays('2026-02-02', 7 * i), k)), '2026-03-02');
  assert.equal(v([100, 101]).enough, false);
  assert.equal(v([86, 88, 90, 92]).worked, true);
  assert.equal(v([85, 85, 85, 85]).worked, false);
  assert.equal(T.activeTrial({ trials: [{ ...t, done: 'kept' }] }), null);
});

test('gains and stalls: improving lifts, and ones that have stopped', () => {
  const s = history((id, ago) => (id === stuck ? 60 : rising(id, ago)));
  assert.ok(T.liftGains(s.workouts, today).length && T.liftGains(s.workouts, today, 8, 99).every((g) => g.exId !== stuck));
  assert.deepEqual(T.stalledLifts(s.workouts, today).map((x) => x.exId), [stuck]);
  assert.ok(T.stalledLifts(s.workouts, today)[0].weeks >= 3);
  assert.deepEqual(T.stalledLifts([], today), []);
});
const stuck = withSampleData(defaults(), today).routine.sessions[0].exercises[0].exId;
