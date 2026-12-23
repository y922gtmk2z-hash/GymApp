import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/goals.js';
import { applyEdits, describe, suggest, RULES } from '../js/coach.js';
import { withSampleData } from '../js/sample.js';
import { defaults, validate, migrate } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { buildWeek, estimateSessionSec, exerciseHistory } from '../js/engine.js';
import { addDays, weekStart } from '../js/util.js';
import { routineOf } from './helpers.js';

const today = '2026-03-11';
const wk = weekStart(today);
const benchId = LIBRARY.find((e) => e.primary === 'chest' && e.type === 'compound' && e.equip[0]?.includes('barbell')).id;
const goal = (o = {}) => ({ id: 'g1', exId: benchId, kind: 'kg', start: 80, target: 100, from: today, by: addDays(wk, 7 * 15 + 6), plan: true, ...o });
const name = (id) => LIBRARY.find((e) => e.id === id)?.name || id;
const lift = (date, kg, reps = 5) => ({ id: date, date, exercises: [{ exId: benchId, repMin: 3, repMax: 6, sets: [{ kg, reps, done: true }] }], cardio: [] });

test('milestones climb to the target, with lighter weeks and a test at the end', () => {
  const g = goal();
  const m = G.milestones(g);
  assert.equal(m.length, 16);
  assert.equal(m[15].kind, 'test');
  assert.equal(m[15].value, 100);
  assert.equal(m[14].kind, 'light', 'rested before the test');
  assert.deepEqual(m.map((x, i) => (x.kind === 'light' ? i : -1)).filter((i) => i >= 0), [4, 9, 14]);
  for (let i = 1; i < 16; i++) assert.ok(m[i].value >= m[i - 1].value);
  assert.equal(m[4].value, m[3].value, 'a lighter week asks for nothing new');
});

test('time away asks for nothing, and lighter weeks follow the first goal only', () => {
  const g = goal();
  const m = G.milestones(g, [g], [{ from: addDays(wk, 7), to: addDays(wk, 13) }]);
  assert.equal(m[1].kind, 'away');
  assert.equal(m[1].value, m[0].value);
  assert.equal(m[15].value, 100);
  assert.deepEqual(G.lightWeeks([g, goal({ id: 'g2', from: addDays(today, 14) })]), G.lightWeeks([g]));
  assert.deepEqual(G.lightWeeks([goal({ plan: false })]), []);
  assert.deepEqual(G.lightWeeks([goal({ done: today })]), []);
});

test('status: too soon, on track, behind, ready, reached, late', () => {
  const g = goal();
  const at = (days, kgs) => G.status(g, { today: addDays(today, days), workouts: kgs.map((k, i) => lift(addDays(today, i * 7), k)) }).state;
  assert.equal(at(7, [70, 71]), 'new');
  assert.equal(at(35, [69, 71, 73, 75, 75, 76]), 'on_track');
  assert.equal(at(70, [69, 69, 69, 69, 69, 69, 69, 69, 69, 69]), 'behind');
  assert.equal(at(35, [70, 72, 80, 86]), 'ready');
  assert.equal(at(35, [70, 72, 80, 100]), 'reached');
  assert.equal(at(120, [70, 72, 75, 76]), 'late');
});

test('how realistic a goal is, going by your own pace too', () => {
  const c = (o) => G.check({ kind: 'kg', start: 80, target: 85, from: today, by: addDays(wk, 7 * 12 + 6), ...o });
  assert.equal(c().level, 'fine');
  assert.equal(c({ target: 90 }).level, 'ambitious');
  const fast = c({ target: 110 });
  assert.equal(fast.level, 'fast');
  assert.ok(fast.suggest > addDays(wk, 7 * 12 + 6));
  assert.equal(c({ target: 110, by: fast.suggest }).level === 'fast', false);
  assert.equal(c({ target: 90, own: 1.2 }).level, 'fine');
  for (const bad of [{ target: 80 }, { target: null }, { start: null }, { by: addDays(today, 7) }]) assert.equal(c(bad).ok, false);
});

test('the plan gets the lift first, twice a week and in heavier sets, inside the time set', () => {
  const s = withSampleData(defaults(), today);
  const ctx = { library: LIBRARY, profiles: s.profiles, settings: s.settings, focus: s.builder.focus, goal: 'general' };
  const g = goal();
  const after = applyEdits(s.routine, G.goalEdits(s.routine, g, ctx), ctx);
  const on = after.sessions.filter((d) => d.exercises.some((e) => e.exId === benchId));
  assert.equal(on.length, 2);
  for (const d of on) {
    assert.equal(d.exercises[0].exId, benchId);
    assert.deepEqual([d.exercises[0].repMin, d.exercises[0].repMax], [3, 6]);
    const was = s.routine.sessions.find((x) => x.id === d.id);
    assert.ok(estimateSessionSec(d) <= Math.max(d.minutes * 60, estimateSessionSec(was)));
  }
  assert.ok(describe(s.routine, after, name).some((l) => /heavier sets of 3–6/.test(l)));
  assert.deepEqual(G.goalEdits(after, g, ctx), [], 'nothing left to change');
  // With more workouts there's room to keep them apart.
  const five = routineOf(5, { goal: 'general' });
  const far = applyEdits(five, G.goalEdits(five, g, ctx), ctx).sessions.map((d) => d.exercises.some((e) => e.exId === benchId));
  assert.equal(far.filter(Boolean).length, 2);
  assert.ok(far.every((x, i) => !x || !far[(i + 1) % 5]), 'never one after the other');
});

test('test week turns the first session into singles that build to the goal', () => {
  const s = withSampleData(defaults(), today);
  const g = goal({ from: addDays(today, -70), by: addDays(wk, 6) });
  const plan = buildWeek({ weekStart: wk, goal: 'general', focus: s.builder.focus, routine: s.routine, library: LIBRARY });
  const has = plan.sessions.find((x) => x.exercises?.some((e) => e.exId === benchId)) || plan.sessions.find((x) => x.exercises?.some((e) => e.muscle === 'chest'));
  const p = G.applyGoals(plan, [g], { library: LIBRARY });
  const it = p.sessions.find((x) => x.id === has.id).exercises[0];
  assert.equal(it.exId, benchId);
  assert.equal(it.repMax, 1);
  assert.equal(it.restSec, 180);
  assert.equal(G.applyGoals(plan, [g], { library: LIBRARY, done: p.sessions }).sessions.some((x) => x.test), false);
  assert.equal(G.applyGoals({ ...plan, weekStart: addDays(wk, -7) }, [g], { library: LIBRARY }).sessions.some((x) => x.test), false);
  const ex = LIBRARY.find((e) => e.id === benchId);
  const tries = G.attempts(it.test, 98, ex, 'kg');
  assert.deepEqual(tries.map((t) => t.kg), [90, 95, 100]);
  assert.ok(G.attempts(it.test, 85, ex, 'kg')[2].kg <= 85, 'never a jump out of reach');
});

test('singles from a test day do not change the next normal session', () => {
  const w = [lift('2026-03-01', 80), { ...lift('2026-03-08', 100, 1), exercises: [{ exId: benchId, test: { target: 100 }, repMin: 1, repMax: 1, sets: [{ kg: 100, reps: 1, done: true }] }] }];
  assert.equal(exerciseHistory(benchId, w)[0].date, '2026-03-01');
});

test('slipping behind suggests more work or more time', () => {
  const s = withSampleData(defaults(), today);
  const at = addDays(today, 0);
  const g = goal({ from: addDays(today, -70), by: addDays(wk, 7 * 5 + 6), start: 60, target: 90 });
  s.liftGoals = [g];
  for (const w of s.workouts) w.exercises = w.exercises.filter((e) => e.exId !== benchId);
  for (let i = 0; i < 10; i++) s.workouts.push(lift(addDays(today, -70 + 7 * i), 52.5));
  s.plans[wk].deload = false;
  const r = suggest({ st: s, today: at, library: LIBRARY, profiles: s.profiles, settings: s.settings, goal: 'general', focus: s.builder.focus, name }, [RULES[1]]);
  assert.equal(r.key, 'goal:g1');
  assert.ok(r.options.some((o) => o.edits?.length));
  assert.ok(r.options.some((o) => o.goal?.by > g.by));
});

test('goals are stored and validated', () => {
  const s = defaults();
  s.liftGoals = [goal()];
  assert.deepEqual(validate(s), []);
  s.liftGoals = [{ exId: 'x' }];
  assert.ok(validate(s).length);
  const old = defaults(); delete old.liftGoals;
  assert.deepEqual(migrate(old).liftGoals, []);
});

// ---------- Suggested goals ----------

const did = (exId, date, kg, reps = 8) => ({ id: `${exId}${date}`, date, exercises: [{ exId, repMin: 6, repMax: 10, sets: [{ kg, reps, done: true }] }], cardio: [] });
const lately = (exId, kgs, reps) => kgs.map((kg, i) => did(exId, addDays(today, -7 * (kgs.length - i)), kg, reps));
const ideas = (workouts, o = {}) => G.suggestGoals({ workouts, library: LIBRARY, today, ...o });

test('goals are suggested from what\'s being trained, one for each area', () => {
  const ws = [...lately('bench_bb', [50, 50, 52.5, 52.5]), ...lately('incline_bb', [40, 40, 42.5]), ...lately('squat_bb', [70, 72.5, 75]), ...lately('lat_raise_db', [8, 8, 8]), ...lately('good_morning', [40, 40, 40]), ...lately('ohp_bb', [30, 30])];
  const got = ideas(ws);
  assert.deepEqual(got.map((g) => g.exId).sort(), ['bench_bb', 'squat_bb'], 'big lifts, done three times or more');
  for (const g of got) {
    assert.ok(g.target > g.now, g.exId);
    assert.equal(G.check({ kind: g.kind, start: g.now, target: g.target, from: today, by: g.by, own: g.own }).level, 'fine', `${g.exId} is realistic`);
  }
  assert.deepEqual(ideas([]), []);
  assert.deepEqual(ideas(ws.map((w) => ({ ...w, date: addDays(w.date, -60) }))), [], 'nothing done lately');
});

test('no suggestion for a lift or area with a goal, one being rested, one turned down, or with no room', () => {
  const ws = [...lately('bench_bb', [50, 50, 52.5]), ...lately('ohp_bb', [30, 30, 30]), ...lately('squat_bb', [70, 72.5, 75]), ...lately('row_bb', [50, 50, 50])];
  const ids = (o) => ideas(ws, o).map((g) => g.exId).sort();
  assert.deepEqual(ids(), ['bench_bb', 'row_bb', 'squat_bb']);
  assert.deepEqual(ids({ goals: [goal({ exId: 'bench_bb' })] }), ['row_bb', 'squat_bb']);
  assert.deepEqual(ids({ goals: ['bench_bb', 'squat_bb'].map((exId) => goal({ id: exId, exId })) }), ['row_bb']);
  assert.deepEqual(ids({ goals: ['bench_bb', 'squat_bb', 'row_bb'].map((exId) => goal({ id: exId, exId })) }), []);
  assert.deepEqual(ids({ resting: [{ exId: 'bench_bb' }] }), ['ohp_bb', 'row_bb', 'squat_bb']);
  assert.deepEqual(ids({ dismissed: { 'goal:squat_bb': addDays(today, -10) } }), ['bench_bb', 'row_bb']);
  assert.deepEqual(ids({ dismissed: { 'goal:squat_bb': addDays(today, -57) } }), ['bench_bb', 'row_bb', 'squat_bb'], 'asked again later');
});

test('suggested numbers are round, and always a realistic pace', () => {
  const rec = (now, o = {}, units = 'kg') => G.recommend({ kind: 'kg', now, ...o }, { today, units });
  assert.equal(rec(93).target, 100);
  assert.equal(rec(71).target, 75);
  assert.equal(rec(71, { own: 0.8 }).target, 80, 'further when you\'re climbing faster');
  assert.equal(rec(96, { own: 1.5 }).target, 110, 'not one you\'d pass in three weeks');
  assert.equal(rec(10), null, 'nothing round within reach');
  assert.equal(rec(null), null);
  assert.equal(Math.round(rec(93, {}, 'lb').target / 0.45359237 * 100) / 100 % 5, 0, 'round in pounds');
  for (let now = 20; now < 200; now += 3) for (const own of [-1, 0, 0.5, 2]) {
    const r = rec(now, { own });
    if (r) assert.equal(G.check({ kind: 'kg', start: now, target: r.target, from: today, by: r.by, own }).level, 'fine', `${now} at ${own}`);
  }
  const reps = (now) => G.recommend({ kind: 'reps', now }, { today })?.target;
  assert.deepEqual([3, 8, 12, 25].map(reps), [4, 10, 15, undefined]);
});

test('pull-ups get a goal in reps, and weight typed in before doesn\'t change that', () => {
  const [g] = ideas(lately('pullup', [0, 0, 0], 8));
  assert.deepEqual([g.exId, g.kind, g.target], ['pullup', 'reps', 10]);
  assert.equal(ideas(lately('pullup', [80, 80, 0], 8))[0].kind, 'reps');
  assert.deepEqual(ideas(lately('pullup', [10, 10, 10], 8)), [], 'added weight says too little on its own');
});
