import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import { LIBRARY, defaultProfiles } from '../js/data.js';
import { defaultFocus } from '../js/schema.js';
import { LB } from '../js/units.js';
import { weekOf } from './helpers.js';

const profiles = defaultProfiles();
const [gym, home] = profiles;
const byId = Object.fromEntries(LIBRARY.map((e) => [e.id, e]));
describe('targets and rep/rest tables', () => {
  test('every goal x focus combination', () => {
    const expect = { muscle: [14, 8, 4], strength: [10, 6, 3], general: [10, 7, 4] };
    for (const [g, [p, m, n]] of Object.entries(expect)) {
      const t = E.weeklyTargets(g, { chest: 'priority', back: 'maintain', core: 'minimal' });
      assert.equal(t.chest.max, p); assert.equal(t.back.max, m); assert.equal(t.core.max, n);
      assert.equal(t.quads.max, m, 'unspecified muscles default to maintain');
    }
    assert.equal(E.weeklyTargets('muscle', { chest: 'priority' }).chest.min, 12);
  });
  test('rep ranges and rest by goal, with overrides', () => {
    assert.deepEqual(E.repRest('muscle', 'compound', 'x'), { repMin: 6, repMax: 10, restSec: 120 });
    assert.deepEqual(E.repRest('strength', 'compound', 'x'), { repMin: 3, repMax: 6, restSec: 180 });
    assert.deepEqual(E.repRest('general', 'isolation', 'x'), { repMin: 10, repMax: 15, restSec: 60 });
    assert.equal(E.repRest('muscle', 'compound', 'bench_bb', { restOverrides: { bench_bb: 150 } }).restSec, 150);
    assert.equal(E.repRest('muscle', 'isolation', 'x', { restDefaults: { isolation: 45 } }).restSec, 45);
  });
});

describe('equipment filtering', () => {
  test('all-of and any-of alternatives', () => {
    assert.equal(E.isAvailable(byId.bench_bb, { equipment: ['barbell', 'bench'] }), false);
    assert.equal(E.isAvailable(byId.bench_bb, { equipment: ['barbell', 'bench', 'rack'] }), true);
    assert.equal(E.isAvailable(byId.goblet_squat, { equipment: ['kettlebell'] }), true);
    assert.equal(E.isAvailable(byId.goblet_squat, { equipment: ['dumbbell'] }), true);
    assert.equal(E.isAvailable(byId.goblet_squat, { equipment: ['bands'] }), false);
  });
  test('bodyweight is always available', () => {
    assert.equal(E.isAvailable(byId.pushup, { equipment: [] }), true);
  });
  test('home excludes barbell, cable and machine exercises', () => {
    const avail = E.availableExercises(LIBRARY, home);
    for (const e of avail) {
      assert.ok(e.equip.some((alt) => alt.every((t) => home.equipment.includes(t) || t === 'bodyweight')), e.id);
    }
    assert.ok(!avail.find((e) => e.id === 'bench_bb'));
    assert.ok(!avail.find((e) => e.id === 'pushdown'));
    assert.ok(!avail.find((e) => e.id === 'leg_press'));
  });
});

describe('time budget and ordering', () => {
  test('estimate formula includes changeover per exercise', () => {
    const s = { minutes: 45, exercises: [{ sets: 3, restSec: 120 }, { sets: 2, restSec: 60 }], cardio: [] };
    assert.equal(E.estimateSessionSec(s), 300 + 2 * 60 + 3 * 160 + 2 * 100);
    s.cardio = [{ minutes: 10, finisher: true }];
    assert.equal(E.estimateSessionSec(s), 300 + 2 * 60 + 3 * 160 + 2 * 100 + 600);
  });
  test('supersets rest once per round', () => {
    const s = { minutes: 45, cardio: [], exercises: [{ sets: 3, restSec: 90, group: 'A' }, { sets: 3, restSec: 60, group: 'A' }] };
    assert.equal(E.estimateSessionSec(s), 300 + 120 + 6 * 40 + 3 * 90);
  });
  test('longer sessions hold more exercises', () => {
    assert.equal(E.maxExercises(45), 6);
    assert.equal(E.maxExercises(45, true), 8);
  });
  test('core and calves last, compounds before isolations', () => {
    const ex = [
      { muscle: 'calves', type: 'isolation' }, { muscle: 'biceps', type: 'isolation' },
      { muscle: 'core', type: 'isolation' }, { muscle: 'chest', type: 'compound' },
    ];
    assert.deepEqual(E.orderSession(ex).map((e) => e.muscle), ['chest', 'biceps', 'core', 'calves']);
  });
});

describe('a week from the plan', () => {
  test('ACCEPTANCE: 3 days, 45 min, chest first, at home', () => {
    const plan = weekOf({ focus: { ...defaultFocus(), chest: 'priority' }, profileId: 'home', minutes: 45 });
    assert.equal(plan.sessions.length, 3);
    const homeIds = new Set(E.availableExercises(LIBRARY, home).map((e) => e.id));
    for (const s of plan.sessions) {
      assert.ok(E.estimateSessionSec(s) <= 45 * 60, `${s.name} over budget`);
      assert.ok(s.exercises.length <= E.maxExercises(45), `${s.name} has ${s.exercises.length} exercises`);
      for (const e of s.exercises) assert.ok(homeIds.has(e.exId) && e.sets >= 2, e.exId);
      assert.equal(s.profileId, 'home');
    }
  });
  test('sessions have stable ids and dates, in order', () => {
    const plan = weekOf({ n: 4 });
    assert.deepEqual(plan.sessions.map((s) => s.id), [1, 2, 3, 4].map((n) => `s-2026-11-16-day${n}`));
    assert.deepEqual(plan.sessions.map((s) => s.date), ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19']);
    assert.deepEqual(weekOf({ n: 4 }), plan, 'deterministic');
  });
  test('nothing is planned but the plan: no cardio, no steps, no warnings', () => {
    const plan = weekOf();
    assert.ok(plan.sessions.every((s) => s.kind === 'lift' && !s.cardio.length));
    for (const k of ['cardioTargetMin', 'stepTarget', 'warnings', 'deficits']) assert.ok(!(k in plan), k);
  });
  test('needs a plan', () => {
    assert.throws(() => weekOf({ routine: { active: false, sessions: [{}] } }), RangeError);
    assert.throws(() => weekOf({ routine: { active: true, sessions: [] } }), RangeError);
  });
  test('deload: 60% sets', () => {
    const plan = weekOf();
    const d = E.applyDeload(plan);
    assert.equal(d.deload, true);
    d.sessions.forEach((s, i) => s.exercises.forEach((e, j) => {
      assert.equal(e.sets, Math.max(1, Math.round(plan.sessions[i].exercises[j].sets * 0.6)));
    }));
    assert.equal(weekOf({ deload: true }).deload, true);
  });
  test('supersets pair exercises side by side; strength mode never pairs compounds', () => {
    const s0 = weekOf({ n: 1, minutes: 45, supersets: true }).sessions[0].exercises;
    const groups = {};
    s0.forEach((e, i) => { if (e.group) (groups[e.group] ||= []).push(i); });
    assert.ok(Object.keys(groups).length >= 1);
    for (const idx of Object.values(groups)) { assert.equal(idx.length, 2); assert.equal(idx[1], idx[0] + 1); }
    for (const s of weekOf({ n: 4, goal: 'strength', supersets: true }).sessions) for (const e of s.exercises) if (e.group) assert.equal(byId[e.exId].type, 'isolation');
  });
  test('never-use exercises are excluded; favourites are preferred', () => {
    const ids = weekOf({ prefs: { exclude: ['bench_bb', 'squat_bb'], favourite: ['incline_db'] } }).sessions.flatMap((s) => s.exercises.map((e) => e.exId));
    assert.ok(!ids.includes('bench_bb') && !ids.includes('squat_bb'));
    assert.ok(ids.includes('incline_db'));
    const alts = E.suggestAlternatives('bench_db', gym, LIBRARY, { exclude: ['bench_bb'], favourite: ['pec_deck'] });
    assert.equal(alts[0].id, 'pec_deck');
    assert.ok(!alts.some((e) => e.id === 'bench_bb'));
  });
});

describe('re-balance', () => {
  test('move keeps ids and refuses clashes', () => {
    const plan = weekOf();
    const r = E.moveSession(plan, plan.sessions[0].id, '2026-11-20');
    assert.equal(r.ok, true);
    assert.equal(r.plan.sessions.find((s) => s.id === plan.sessions[0].id).date, '2026-11-20');
    const clash = E.moveSession(plan, plan.sessions[0].id, plan.sessions[1].date);
    assert.equal(clash.ok, false);
    assert.equal(clash.conflictId, plan.sessions[1].id);
  });
  test('alternatives: same muscle, available, same pattern first', () => {
    const alts = E.suggestAlternatives('bench_bb', home, LIBRARY);
    assert.ok(alts.length > 0);
    assert.ok(alts.every((e) => e.primary === 'chest' && E.isAvailable(e, home)));
    assert.equal(alts[0].pattern, 'h_push');
    assert.ok(!alts.some((e) => e.id === 'bench_bb'));
  });
});

const W = (date, exId, sets, extra = {}) => ({
  id: 'w-' + date + exId, date, endedAt: 1, durationSec: 1,
  exercises: [{ exId, repMin: 6, repMax: 10, sets: sets.map(([kg, reps, warmup = false]) => ({ kg, reps, done: true, warmup })) }], ...extra,
});

describe('progression', () => {
  const planned = { sets: 3, repMin: 6, repMax: 10 };
  test('no history gives null', () => {
    assert.equal(E.suggestNext(byId.bench_bb, [], planned), null);
  });
  test('ACCEPTANCE: top of range adds weight and resets reps', () => {
    const h = E.exerciseHistory('bench_bb', [W('2026-11-16', 'bench_bb', [[60, 10], [60, 10], [60, 10]])]);
    assert.deepEqual(E.suggestNext(byId.bench_bb, h, planned), { kg: 62.5, reps: [6, 6, 6], reason: 'increase' });
  });
  test('increments per equipment and unit', () => {
    const top = (id) => E.exerciseHistory(id, [W('2026-11-16', id, [[20, 10], [20, 10]])]);
    assert.equal(E.suggestNext(byId.bench_db, top('bench_db'), planned).kg, 22);
    assert.equal(E.suggestNext(byId.lat_pulldown, top('lat_pulldown'), planned).kg, 22.5);
    assert.equal(E.suggestNext(byId.kb_swing, top('kb_swing'), planned).kg, 24);
    const lb = E.suggestNext(byId.bench_bb, top('bench_bb'), planned, 'lb');
    assert.ok(Math.abs(lb.kg / LB - (20 / LB + 5)) < 0.01, 'lb mode adds 5 lb');
    const bw = E.suggestNext(byId.pushup, top('pushup'), planned);
    assert.equal(bw.reason, 'reps_only');
    assert.deepEqual(bw.reps, [11, 11, 11]);
  });
  test('all sets at least bottom: same weight, +1 rep capped at the top', () => {
    const h = E.exerciseHistory('bench_bb', [W('2026-11-16', 'bench_bb', [[60, 10], [60, 8], [60, 7]])]);
    assert.deepEqual(E.suggestNext(byId.bench_bb, h, planned), { kg: 60, reps: [10, 9, 8], reason: 'reps' });
  });
  test('below range repeats', () => {
    const h = E.exerciseHistory('bench_bb', [W('2026-11-16', 'bench_bb', [[60, 8], [60, 6], [60, 5]])]);
    assert.equal(E.suggestNext(byId.bench_bb, h, planned).reason, 'repeat');
  });
  test('warm-up and undone sets are ignored', () => {
    const w = W('2026-11-16', 'bench_bb', [[40, 10, true], [60, 10], [60, 10], [60, 10]]);
    w.exercises[0].sets.push({ kg: 80, reps: 1, done: false, warmup: false });
    const h = E.exerciseHistory('bench_bb', [w]);
    assert.equal(h[0].sets.length, 3);
    assert.equal(E.suggestNext(byId.bench_bb, h, planned).kg, 62.5);
  });
  test('stall: two bad sessions trigger a 10% drop, one does not, a good one resets', () => {
    const bad1 = W('2026-11-10', 'bench_bb', [[60, 5], [60, 4], [60, 6]]);
    const bad2 = W('2026-11-13', 'bench_bb', [[60, 5], [60, 5], [60, 6]]);
    const good = W('2026-11-12', 'bench_bb', [[60, 7], [60, 6], [60, 6]]);
    const one = E.exerciseHistory('bench_bb', [bad1]);
    assert.equal(E.isStalled(one, 6), false);
    const two = E.exerciseHistory('bench_bb', [bad1, bad2]);
    assert.equal(E.isStalled(two, 6), true);
    const s = E.suggestNext(byId.bench_bb, two, planned);
    assert.equal(s.reason, 'stall');
    assert.equal(s.kg, 52.5); // 54 rounded down to 2.5
    const reset = E.exerciseHistory('bench_bb', [bad1, good, bad2]);
    assert.equal(E.isStalled(reset, 6), false);
  });
});

describe('deload', () => {
  const weekly = (n, start = '2026-10-05') => Array.from({ length: n }, (_, i) => W(addD(start, i * 7), 'bench_bb', [[60, 8]]));
  function addD(s, n) { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
  test('6 consecutive training weeks triggers', () => {
    assert.equal(E.deloadSuggestion(weekly(5), '2026-11-04'), null);
    const s = E.deloadSuggestion(weekly(6), '2026-11-11');
    assert.equal(s.reason, 'weeks');
    assert.equal(s.weeks, 6);
  });
  test('a gap week resets the streak; last deload counts', () => {
    const w = [...weekly(3, '2026-10-05'), ...weekly(3, '2026-11-02')];
    assert.equal(E.trainingWeekStreak(w, '2026-11-18'), 3);
    assert.equal(E.deloadSuggestion(weekly(6), '2026-11-11', '2026-10-19'), null);
    assert.equal(E.trainingWeekStreak(weekly(6), '2026-11-11', '2026-10-19'), 3);
  });
  test('stalls on 3+ lifts trigger', () => {
    const bad = (id, d) => W(d, id, [[50, 3], [50, 3]]);
    const w = ['bench_bb', 'row_bb', 'squat_bb'].flatMap((id) => [bad(id, '2026-11-10'), bad(id, '2026-11-14')]);
    const s = E.deloadSuggestion(w, '2026-11-16');
    assert.equal(s.reason, 'stalls');
    assert.equal(s.exIds.length, 3);
  });
  test('deload suggestion makes deload weights', () => {
    const h = E.exerciseHistory('bench_bb', [W('2026-11-16', 'bench_bb', [[60, 8]])]);
    assert.equal(E.suggestNext(byId.bench_bb, h, { sets: 2, repMin: 6, repMax: 10 }, 'kg', { deload: true }).kg, 52.5);
  });
});
