import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/goals.js';
import { applyEdits, describe, goalOptions, undoEdits } from '../js/coach.js';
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

test('someone ahead of the path is never asked for less than they have done', () => {
  const g = goal();
  const ms = G.milestones(g);
  const at = addDays(wk, 21);
  assert.deepEqual(G.weeksAhead(g, ms, 80, at), ms.slice(3), 'on the path or behind it, nothing changes');
  const up = G.weeksAhead(g, ms, 92, at);
  assert.equal(up.length, 13);
  assert.ok(up.every((m, i) => m.value > 92 - 1e-9 || m.kind === 'light') && up.every((m, i) => !i || m.value >= up[i - 1].value));
  assert.equal(up.at(-1).value, 100);
  assert.ok(G.weeksAhead(g, ms, 104, at).every((m) => m.value === 100), 'past it already');
  // A set that shows the number, without the weight being rounded down to something easier.
  for (let v = 30; v < 120; v += 1.3) { const s = G.asSet(v, LIBRARY.find((e) => e.id === benchId), 'kg'); assert.ok(s.reps <= 8 && s.kg * (1 + s.reps / 30) >= v * 0.99, `${v}: ${s.kg} × ${s.reps}`); }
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
  const ctx = { st: s, today: at, library: LIBRARY, profiles: s.profiles, settings: s.settings, goal: 'general', focus: s.builder.focus, name };
  const st = G.status(g, { workouts: s.workouts, today: at });
  assert.equal(st.state, 'behind');
  const r = goalOptions(g, st, ctx);
  assert.equal(r.outlook.kind, 'late');
  assert.equal(r.outlook.eta, null, 'flat: no date to give');
  const more = r.options.find((o) => o.id === 'more');
  assert.ok(more.edits.length && more.lines.length && more.trial === 4);
  assert.ok(r.options.find((o) => o.id === 'longer').goal.by > g.by);
  assert.ok(!r.options.some((o) => o.id === 'lower'), 'no lower number without a pace to go by');
  // Ending the trial puts back every set, exercise and place in the order.
  const after = applyEdits(s.routine, more.edits, ctx);
  assert.notDeepEqual(after.sessions.map((d) => d.exercises), s.routine.sessions.map((d) => d.exercises));
  const bare = (x) => x.sessions.map((d) => d.exercises.map(({ group, ...e }) => e));
  assert.deepEqual(bare(applyEdits(after, undoEdits(s.routine, more.edits, ctx), ctx)), bare(s.routine));
  // One experiment at a time.
  s.coach.trials = [{ id: 't', since: at, weeks: 4, watch: [], before: {}, undo: [] }];
  assert.ok(!goalOptions(g, st, ctx).options.some((o) => o.id === 'more'));
});

test('where a goal is heading, and what it could be instead', () => {
  // Eight weeks of bench at a steady gain a week, from 60 kg for one rep.
  const at = (gain, o = {}) => {
    const g = goal({ from: addDays(today, -56), by: addDays(wk, 7 * 10 + 6), start: 60, target: 80, plan: false, ...o });
    const ws = Array.from({ length: 9 }, (_, i) => lift(addDays(today, -56 + 7 * i), (60 + gain * i) / (1 + 5 / 30)));
    const s = G.status(g, { workouts: ws, today });
    return { g, s, o: G.outlook(g, s, { today }) };
  };
  const slow = at(0.7);
  assert.deepEqual([slow.s.state, slow.o.kind], ['behind', 'late']);
  assert.ok(slow.o.eta > slow.g.by && slow.o.weeks >= 2);
  assert.ok(slow.o.longer >= slow.o.eta);
  assert.equal(slow.o.lower, 72.5, 'a round number this pace gets to');
  assert.ok(slow.o.gain < slow.o.need);
  // Taking either choice settles it.
  assert.notEqual(at(0.7, { target: slow.o.lower }).s.state, 'behind');
  assert.notEqual(at(0.7, { by: slow.o.longer }).s.state, 'behind');

  const crawl = at(0.05);
  assert.deepEqual([crawl.o.kind, crawl.o.eta, crawl.o.weeks], ['late', null, null], 'years away: no date given');

  const fine = at(1.1);
  assert.deepEqual([fine.s.state, fine.o.kind, fine.o.longer, fine.o.higher], ['on_track', 'on', null, null]);

  const fast = at(1.6);
  assert.deepEqual([fast.s.state, fast.o.kind], ['on_track', 'early']);
  assert.ok(fast.o.sooner < fast.g.by && fast.o.sooner >= fast.o.eta);
  assert.equal(fast.o.higher, null, 'nobody keeps up more than 1% a week');
  assert.equal(at(1.6, { target: 77.5 }).o.higher, 80);

  const early = goal({ from: addDays(today, -7), start: 60, target: 80 });
  assert.equal(G.outlook(early, G.status(early, { workouts: [lift(today, 50)], today }), { today }), null, 'too soon to say');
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
  assert.deepEqual([3, 8, 12, 25].map(reps), [5, 10, 15, undefined]);
});

test('pull-ups get a goal in reps, and weight typed in before doesn\'t change that', () => {
  const [g] = ideas(lately('pullup', [0, 0, 0], 8));
  assert.deepEqual([g.exId, g.kind, g.target], ['pullup', 'reps', 10]);
  assert.equal(ideas(lately('pullup', [80, 80, 0], 8))[0].kind, 'reps');
  assert.deepEqual(ideas(lately('pullup', [10, 10, 10], 8)), [], 'added weight says too little on its own');
});

// ---------- From none ----------

const zero = (o = {}) => ({ id: 'z', exId: 'pullup', kind: 'reps', start: 0, target: 3, from: wk, by: addDays(wk, 7 * 18 + 6), plan: true, ...o });
const log = (date, exId, reps, o = {}) => ({ id: date + exId, date, exercises: [{ exId, repMin: 3, repMax: 5, sets: reps.map((r) => ({ kg: 0, reps: r, done: true })), ...o }], cardio: [], prs: [] });
const planOf = (...days) => ({ active: true, sessions: days.map((ids, i) => ({ id: 'd' + i, name: 'Day ' + i, muscles: ['back'], minutes: 60, profileId: 'gym',
  exercises: ids.map((id) => { const e = LIBRARY.find((x) => x.id === id); return { exId: id, muscle: e.primary, type: e.type, sets: 3, repMin: 8, repMax: 12, restSec: 60 }; }) })) });
const ctx0 = (workouts = []) => ({ library: LIBRARY, profiles: defaults().profiles, settings: {}, focus: {}, goal: 'general', workouts });

test('a bodyweight goal can start from none', () => {
  const c = (o) => G.check({ kind: 'reps', start: 0, target: 1, from: today, by: addDays(wk, 7 * 12 + 6), first: 8, ...o });
  assert.equal(c({ first: null }).level, 'unknown', 'nobody can call a date realistic without knowing how far off it is');
  assert.equal(c({ first: 34 }).level, 'fast');
  assert.deepEqual([c().ok, c().level], [true, 'fine']);
  assert.equal(c({ target: 5 }).level, 'fast');
  assert.notEqual(c({ target: 5, by: c({ target: 5 }).suggest }).level, 'fast');
  assert.equal(c({ target: 0 }).ok, false);
  assert.equal(c({ timed: true }).ok, false, 'not a hold');
  assert.equal(c({ start: null }).ok, false);
  assert.equal(c({ start: 1, target: 4, by: addDays(wk, 7 * 16 + 6) }).level, 'fine', 'a rep a month or so is realistic from one');
});

test('from none, the plan trains the closest lift instead, then adds small sets of the real one', () => {
  const plan = planOf(['bench_bb', 'pullup', 'row_bb'], ['squat_bb'], ['ohp_bb', 'pullup', 'lat_pulldown']);
  const g = zero();
  const next = applyEdits(plan, G.goalEdits(plan, g, ctx0()), ctx0());
  const ids = next.sessions.map((d) => d.exercises.map((e) => e.exId));
  assert.ok(!ids.flat().includes('pullup'), 'none of what they can\'t do');
  assert.deepEqual([ids[0][0], ids[2]], ['assisted_pullup', ['assisted_pullup', 'ohp_bb', 'lat_pulldown']]);
  for (const k of [0, 2]) assert.deepEqual((({ repMin, repMax }) => [repMin, repMax])(next.sessions[k].exercises[0]), [6, 10]);
  assert.deepEqual(G.goalEdits(next, g, ctx0()), [], 'and stays put');

  const first = [log(addDays(wk, 30), 'pullup', [1])];
  assert.equal(G.moveOn(g, next, []), false);
  assert.equal(G.moveOn(g, next, first), true);
  const later = applyEdits(next, G.goalEdits(next, g, ctx0(first)), ctx0(first));
  const has = later.sessions.filter((d) => d.exercises.some((e) => e.exId === 'pullup'));
  assert.equal(has.length, 2);
  for (const d of has) assert.deepEqual((({ exId, sets, repMin, repMax }) => [exId, sets, repMin, repMax])(d.exercises[0]), ['pullup', 4, 1, 5]);
  assert.equal(G.moveOn(g, later, first), false);

  // Nothing for it in the plan yet, at home without a cable, and press-ups.
  const none = planOf(['bench_bb'], ['squat_bb'], ['ohp_bb']);
  assert.equal(applyEdits(none, G.goalEdits(none, g, ctx0()), ctx0()).sessions.filter((d) => d.exercises[0].exId === 'assisted_pullup').length, 2);
  const without = { ...ctx0(), prefs: { exclude: ['assisted_pullup'] } };
  assert.equal(applyEdits(none, G.goalEdits(none, g, without), without).sessions.filter((d) => d.exercises[0].exId === 'lat_pulldown').length, 2, 'no machine for it at their gym');
  const home = { ...planOf(['pullup', 'curl_db'], ['pushup', 'curl_db']) };
  home.sessions.forEach((d) => { d.profileId = 'home'; });
  const kit = { ...ctx0(), profiles: ctx0().profiles.map((p) => (p.id === 'home' ? { ...p, equipment: ['bodyweight', 'dumbbell', 'bench', 'pullup_bar'] } : p)) };
  assert.equal(applyEdits(home, G.goalEdits(home, g, kit), kit).sessions[0].exercises[0].exId, 'cs_row_db');
  assert.equal(applyEdits(home, G.goalEdits(home, zero({ exId: 'pushup' }), kit), kit).sessions[1].exercises[0].exId, 'bench_db');
});

test('a plan that leads with the pulldown is offered the assisted one first, and keeps the pulldown once', () => {
  const g = zero();
  const ids = (r) => r.sessions.map((d) => d.exercises.map((e) => e.exId));
  const go = (plan, ctx = ctx0()) => applyEdits(plan, G.closerEdits(plan, g, ctx), ctx);
  const twice = go(planOf(['lat_pulldown', 'row_bb'], ['squat_bb'], ['lat_pulldown', 'curl_bb']));
  assert.deepEqual(ids(twice).map((x) => x[0]), ['assisted_pullup', 'squat_bb', 'assisted_pullup']);
  assert.equal(ids(twice).flat().filter((id) => id === 'lat_pulldown').length, 1);
  assert.ok(ids(twice).every((x) => new Set(x).size === x.length));
  assert.deepEqual(twice.sessions.flatMap((d) => d.exercises.filter((e) => e.exId === 'assisted_pullup').map((e) => [e.repMin, e.repMax])), [[6, 10], [6, 10]]);
  assert.deepEqual(G.closerEdits(twice, g, ctx0()), [], 'asked once');
  const once = go(planOf(['lat_pulldown', 'row_bb'], ['squat_bb']));
  assert.ok(ids(once).flat().includes('lat_pulldown') && ids(once)[0][0] === 'assisted_pullup');
  const plan = planOf(['lat_pulldown', 'row_bb'], ['squat_bb']);
  assert.deepEqual(G.closerEdits(plan, g, { ...ctx0(), prefs: { exclude: ['assisted_pullup'] } }), []);
  assert.deepEqual(G.closerEdits(plan, { ...g, plan: false }, ctx0()), [], 'only tracked');
  assert.deepEqual(G.closerEdits(plan, g, ctx0([log(addDays(wk, 3), 'pullup', [1])])), [], 'the first one is done');
  assert.deepEqual(G.closerEdits(planOf(['row_bb'], ['squat_bb']), g, ctx0()), [], 'nothing for it at all is for the plan check');
  assert.deepEqual(G.closerEdits(plan, zero({ exId: 'pushup' }), ctx0()), []);
});

test('a first pull-up is suggested once the lifts say so, and push-ups never push out a bench goal', () => {
  const s = { metrics: [{ date: addDays(today, -10), weightKg: 75 }], profiles: defaults().profiles };
  const lifts = (kg) => [20, 13, 6].flatMap((d) => ['lat_pulldown', 'bench_bb'].map((id) => ({ ...log(addDays(today, -d), id, []), exercises: [{ exId: id, sets: [{ kg, reps: 8, done: true }] }] })));
  const strong = ideas(lifts(55), s);
  assert.deepEqual([strong[0].exId, strong[0].now, strong[0].target], ['pullup', 0, 1]);
  assert.ok(strong.some((g) => g.exId === 'bench_bb') && !strong.some((g) => g.exId === 'pushup'));
  assert.ok(!ideas(lifts(40), s).some((g) => g.exId === 'pullup'), 'too soon');
  assert.ok(!ideas(lifts(55), { ...s, metrics: [] }).some((g) => g.exId === 'pullup'), 'not without knowing your weight');
  assert.ok(!ideas(lifts(55), { ...s, dismissed: { 'goal:pullup': addDays(today, -5) } }).some((g) => g.exId === 'pullup'));
});

test('from none, the first rep takes longest and nothing is behind until then', () => {
  const g = zero();
  const v = G.milestones(g).map((m) => m.value);
  assert.equal(v[0], 0);
  assert.equal(v[v.length - 1], 3);
  assert.ok(v.indexOf(1) >= 6 && v.indexOf(1) <= 11, `first at week ${v.indexOf(1)}`);
  const at = (days, workouts = []) => G.status(g, { workouts, today: addDays(wk, days) }).state;
  assert.deepEqual([at(3), at(30), at(100)], ['new', 'new', 'new'], 'too soon to say while it isn\'t known how far off it is');
  // 60 kg on the pulldown, 84 needed: about 34 weeks at 1% a week, whatever date was picked.
  const far = { lift: 'lat_pulldown', have: 60, need: 84, own: 0 };
  assert.equal(G.firstIn(far), 34);
  assert.ok(G.firstIn({ ...far, own: 0.9 }) < 25 && G.firstIn({ ...far, own: 5 }) >= 17, 'their own pace, within reason');
  assert.equal(G.firstIn({ ...far, need: null }), null);
  const to = (first) => G.status(g, { workouts: [], today: addDays(wk, 30), first }).state;
  assert.deepEqual([to(far), to({ ...far, have: 80 })], ['behind', 'on_track']);
  const old = [log(addDays(wk, -60), 'pullup', [8, 8])];
  assert.equal(G.status(g, { workouts: old, today: addDays(wk, 3) }).now, 0, 'what was logged before doesn\'t count');
  assert.equal(G.status(zero({ target: 1 }), { workouts: [log(addDays(wk, 40), 'pullup', [1])], today: addDays(wk, 41) }).state, 'reached');
  assert.equal(G.milestones(zero({ target: 1 })).pop().value, 1);
});

test('a goal\'s own lift, its stand-in and what helps are told apart', async () => {
  const { goalRole } = await import('../js/goals.js');
  const { LIBRARY: library } = await import('../js/data.js');
  const g = (exId, o = {}) => ({ id: exId, exId, kind: 'kg', start: 50, target: 60, from: '2026-11-01', by: '2027-02-01', plan: true, ...o });
  const kind = (exId, goals, workouts = []) => goalRole(exId, { goals, library, workouts })?.kind || null;
  const bench = [g('bench_bb')];
  assert.equal(kind('bench_bb', bench), 'goal');
  for (const id of ['incline_bb', 'bench_db', 'cgbp', 'pushup']) assert.equal(kind(id, bench), 'helps', id);
  for (const id of ['cable_fly', 'pushdown', 'row_bb', 'squat_bb', 'nope']) assert.equal(kind(id, bench), null, id);
  assert.equal(kind('bench_bb', []), null);
  assert.equal(kind('bench_bb', [g('bench_bb', { done: '2026-12-01' })]), null, 'a finished goal marks nothing');
  // Smaller goals: the same movement helps.
  assert.equal(kind('hammer_curl', [g('curl_db')]), 'helps');
  assert.equal(kind('sumo_dl', [g('deadlift')]), 'helps');
  // No pull-up yet: the assisted one is what builds up to it, until the first one.
  const none = [g('pullup', { kind: 'reps', start: 0, target: 3 })];
  assert.deepEqual([kind('assisted_pullup', none), kind('lat_pulldown', none)], ['build', 'helps']);
  assert.equal(goalRole('lat_pulldown', { goals: none, library, no: ['assisted_pullup'] }).kind, 'build', 'when there\'s no machine for it');
  assert.equal(kind('row_bb', none), 'helps');
  assert.equal(kind('lat_pulldown', none, [{ id: 'w', date: '2026-12-01', exercises: [{ exId: 'pullup', sets: [{ kg: 0, reps: 1, done: true }] }] }]), 'helps');
  // Its own goal comes first; helping two names both.
  assert.equal(kind('cgbp', [...bench, g('cgbp')]), 'goal');
  assert.deepEqual(goalRole('incline_db', { goals: [...bench, g('incline_bb')], library }).goals.map((x) => x.exId), ['bench_bb', 'incline_bb']);
});

test('no goal is suggested for a lift that\'s having a hard time', () => {
  const s = (ago, kg, reps, o = {}) => ({ id: 'h' + ago, date: addDays(today, -ago), exercises: [{ exId: 'bench_bb', repMin: 6, repMax: 10, sets: reps.map((r) => ({ kg, reps: r, done: true })), ...o }], cardio: [], prs: [] });
  const bench = LIBRARY.find((e) => e.id === 'bench_bb');
  const hard = (...ws) => G.struggling(bench, ws, today);
  assert.equal(hard(s(8, 50, [8, 8]), s(4, 50, [9, 8])), false);
  assert.equal(hard(s(8, 50, [8, 8]), s(4, 52.5, [6, 4])), true, 'fell short');
  assert.equal(hard(s(8, 50, [6, 4]), s(4, 45, [8, 8])), true, 'gone back a step');
  assert.equal(hard(s(8, 40, [10, 10]), s(4, 42.5, [6, 6])), false, 'going up');
});
