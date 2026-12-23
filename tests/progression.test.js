// The awkward cases: missed reps, breaks, different places, new rep ranges, and things that hurt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import * as Aw from '../js/away.js';
import { LIBRARY, findExercise } from '../js/data.js';
import { REASON_TEXT, exerciseHistory, reasonText, repRest, suggestNext } from '../js/engine.js';
import { list } from '../js/routine.js';
import { detectPRs, repsSeries } from '../js/stats.js';
import { rangeText, setsText } from '../js/units.js';
import { whyWeight } from '../js/day.js';
import { withSampleData } from '../js/sample.js';
import { defaults, migrate, validate } from '../js/schema.js';
import { addDays, clone } from '../js/util.js';

const today = '2026-03-11';
const ex = (id) => LIBRARY.find((e) => e.id === id);
/** One session `ago` days back: sets are [kg, reps]. */
const on = (ago, exId, sets, { min = 8, max = 12, place = null } = {}) => ({ id: `${ago}-${exId}-${place}`, date: addDays(today, -ago), endedAt: 1, place, cardio: [],
  exercises: [{ exId, repMin: min, repMax: max, restSec: 60, sets: sets.map(([kg, reps]) => ({ kg, reps, done: true, warmup: false })) }] });
const next = (ws, exId, { min = 8, max = 12, ...opts } = {}) => {
  const s = E.suggestNext(ex(exId), E.exerciseHistory(exId, ws), { sets: 3, repMin: min, repMax: max }, 'kg', { today, dates: E.liftDates(ws), ...opts });
  assert.ok(REASON_TEXT[s.reason] && whyWeight(s), `${s.reason} is explained`);
  return s;
};
const x3 = (kg, r) => [[kg, r], [kg, r], [kg, r]];

test('sets that fell short aim for one more rep', () => {
  assert.deepEqual(next([on(3, 'bench_bb', [[60, 10], [60, 9], [60, 7]])], 'bench_bb').reps, [10, 9, 8]);
  assert.deepEqual(next([on(3, 'bench_bb', [[60, 5], [60, 4], [60, 4]])], 'bench_bb').reps, [6, 5, 5]);
});

test('four sessions stuck on one weight drops it, but progress doesn\'t', () => {
  const same = [16, 12, 8, 4].map((d) => on(d, 'bench_bb', [[60, 10], [60, 9], [60, 7]]));
  assert.deepEqual([next(same, 'bench_bb').kg, next(same, 'bench_bb').reason], [52.5, 'stuck']);
  assert.equal(next(same.slice(1), 'bench_bb').reason, 'repeat');
  const gaining = [16, 12, 8, 4].map((d, i) => on(d, 'bench_bb', [[60, 9 + i], [60, 8], [60, 7]]));
  assert.equal(next(gaining, 'bench_bb').reason, 'repeat');
});

test('dropping the weight mid-exercise carries on from the lighter weight', () => {
  const s = next([on(3, 'bench_bb', [[60, 5], [52.5, 10], [52.5, 10]])], 'bench_bb');
  assert.deepEqual([s.kg, s.reps, s.reason], [52.5, [11, 11, 11], 'reps']);
  assert.equal(next([on(3, 'bench_bb', [[80, 1], [60, 12], [60, 12]])], 'bench_bb').kg, 62.5, 'one heavy single is not the working weight');
  assert.equal(next([on(3, 'bench_bb', [[50, 12], [55, 10], [60, 8]])], 'bench_bb').kg, 60, 'building up to a top set still is');
});

test('stalled body-weight lifts aim one rep up, not at the full range', () => {
  const s = next([on(7, 'pullup', [[0, 3], [0, 3], [0, 2]]), on(3, 'pullup', [[0, 3], [0, 3], [0, 2]])], 'pullup');
  assert.deepEqual([s.kg, s.reps], [0, [4, 4, 3]]);
});

test('one lift left alone for a month starts lighter, even if training carried on', () => {
  const others = Array.from({ length: 30 }, (_, i) => on(i * 3 + 1, 'squat_bb', [[80, 8]]));
  const s = (d) => next([on(d, 'bench_bb', x3(60, 10)), ...others], 'bench_bb');
  assert.equal(s(20).reason, 'reps');
  assert.deepEqual([s(30).kg, s(30).reason], [52.5, 'rusty']);
  assert.equal(s(85).kg, 47.5);
});

test('coming back never jumps more than about 10% a session', () => {
  const ws = [on(100, 'bench_bb', x3(100, 10))];
  let last = null;
  for (let ago = 44; ago >= 0; ago -= 4) {
    const day = addDays(today, -ago);
    const s = next(ws, 'bench_bb', { today: day });
    if (last) assert.ok(s.kg <= last * 1.1 + 1e-9, `${last} to ${s.kg}`);
    assert.ok(s.kg <= 102.5);
    last = s.kg;
    ws.push(on(ago, 'bench_bb', s.reps.map((r) => [s.kg, r])));
  }
  assert.ok(last >= 97.5, 'and still gets back there');
});

test('never suggests more than the place has', () => {
  const at = (ws, opts) => next(ws, 'bench_db', { maxKg: 24, place: 'home', ...opts });
  const gym = { place: 'gym' };
  assert.deepEqual([at([on(3, 'bench_db', x3(40, 10), gym)]).kg, at([on(3, 'bench_db', x3(40, 10), gym)]).reps], [24, [12, 12, 12]]);
  for (const ws of [[on(3, 'bench_db', x3(40, 12), gym)], [on(20, 'bench_db', x3(40, 12), gym)], [on(90, 'bench_db', x3(60, 12), gym), on(5, 'bench_db', x3(42, 12), gym)],
    [on(3, 'bench_db', x3(40, 5), { ...gym, min: 3, max: 6 })]]) assert.ok(at(ws).kg <= 24);
  assert.ok(at([on(3, 'bench_db', x3(40, 12), gym)], { deload: true }).kg <= 24);
});

test('each place remembers its own weights', () => {
  const ws = [on(7, 'bench_db', x3(40, 10), { place: 'gym' }), on(3, 'bench_db', x3(24, 20), { place: 'home' })];
  assert.deepEqual([next(ws, 'bench_db', { place: 'gym' }).kg, next(ws, 'bench_db', { place: 'gym' }).reps[0]], [40, 11]);
  assert.deepEqual([next(ws, 'bench_db', { place: 'home', maxKg: 24 }).kg, next(ws, 'bench_db', { place: 'home', maxKg: 24 }).reps[0]], [24, 21]);
  const bar = [on(7, 'bench_bb', x3(60, 10), { place: 'gym' }), on(3, 'bench_bb', x3(65, 10), { place: 'home' })];
  assert.equal(next(bar, 'bench_bb', { place: 'gym' }).kg, 65, 'a barbell weighs the same anywhere');
});

test('a new rep range gets a new weight', () => {
  const up = next([on(3, 'bench_bb', x3(100, 5), { min: 3, max: 6 })], 'bench_bb');
  assert.deepEqual([up.kg, up.reps, up.reason], [87.5, [8, 8, 8], 'range']);
  const down = next([on(3, 'bench_bb', x3(60, 9))], 'bench_bb', { min: 3, max: 6 });
  assert.deepEqual([down.kg, down.reason], [65, 'range']);
  assert.equal(next([on(3, 'bench_bb', x3(60, 9))], 'bench_bb', { min: 6, max: 10 }).kg, 60, 'overlapping ranges carry on');
});

test('something that hurts is swapped for a different movement', () => {
  const profile = defaults().profiles[0];
  for (const id of ['pullup', 'bench_bb', 'squat_bb', 'deadlift', 'ohp_bb', 'cgbp']) {
    const r = E.painAlternatives(id, profile, LIBRARY);
    assert.equal(r.same, false, id);
    assert.ok(r.list.every((e) => e.primary === ex(id).primary && e.pattern !== ex(id).pattern), id);
  }
  const used = E.painAlternatives('pullup', profile, LIBRARY, {}, ['row_bb']);
  assert.ok(!used.list.some((e) => e.id === 'row_bb'), 'not one already in the workout');
  assert.equal(E.painAlternatives('curl_bb', profile, LIBRARY).same, true, 'and says when there isn\'t one');
});

test('a rested exercise can be left out, and never comes back as its twin', () => {
  const s = withSampleData(defaults(), today);
  const ctx = { today, library: LIBRARY, profiles: s.profiles, settings: s.settings, prefs: s.exercisePrefs };
  const plan = { goal: 'general', sessions: [{ id: 'a', kind: 'lift', date: today, profileId: 'gym', exercises: [{ exId: 'pullup', sets: 3 }, { exId: 'row_bb', sets: 3 }] }] };
  const ids = (use) => Aw.applyResting(plan, Aw.restExercise([], 'pullup', { today, weeks: 2, use }), ctx).sessions[0].exercises.map((e) => e.exId);
  assert.deepEqual(ids(null), ['row_bb']);
  assert.deepEqual(ids('cable_row'), ['cable_row', 'row_bb']);
  const other = ids('row_bb'); // already there, so something else
  assert.equal(other.length, 2);
  assert.notEqual(ex(other[0]).pattern, 'v_pull');
});

test('past workouts learn where they were done', () => {
  const old = clone(withSampleData(defaults(), today));
  const n = old.workouts.length;
  old.version = 5;
  for (const w of old.workouts) delete w.place;
  old.workouts.push({ id: 'loose', date: today, exercises: [], sessionId: null });
  const now = migrate(old);
  assert.deepEqual(validate(now), []);
  assert.equal(now.workouts.length, n + 1);
  assert.equal(now.workouts.at(-1).place, null);
  const planned = Object.values(now.plans).flatMap((p) => p.sessions);
  for (const w of now.workouts.slice(0, -1)) assert.equal(w.place, planned.find((s) => s.id === w.sessionId)?.profileId ?? null);
  assert.ok(now.workouts.some((w) => w.place));
});

test('no lighter week is suggested straight after a week off', () => {
  const ws = Array.from({ length: 8 }, (_, i) => on(i * 7 + 8, 'bench_bb', [[60, 8]]));
  assert.equal(E.deloadSuggestion(ws, today), null);
  assert.equal(E.deloadSuggestion(ws, addDays(today, -7)).reason, 'weeks');
});

test('planks go up in seconds, and old reps are never taken for seconds', () => {
  const plank = findExercise('plank');
  assert.deepEqual((({ repMin, repMax }) => [repMin, repMax])(repRest('strength', plank.type, 'plank')), [30, 60]);
  const w = (date, reps, o = {}) => ({ id: date, date, exercises: [{ exId: 'plank', repMin: 30, repMax: 60, timed: true, ...o, sets: reps.map((r) => ({ kg: 0, reps: r, done: true })) }], cardio: [], prs: [] });
  const next = (ws) => suggestNext(plank, exerciseHistory('plank', ws), { sets: 3, repMin: 30, repMax: 60 });
  const s = next([w('2026-11-10', [40, 35, 30])]);
  assert.deepEqual([s.kg, s.reps, s.timed], [0, [45, 40, 35], true]);
  assert.deepEqual(next([w('2026-11-10', [60, 60, 60])]).reps, [65, 65, 65]);
  assert.deepEqual(next([w('2026-11-10', [40, 25, 20])]).reps, [40, 30, 25], 'the ones that fell short');
  const old = w('2026-11-03', [12, 12, 12], { timed: undefined, repMin: 10, repMax: 15 });
  assert.equal(next([old]), null, 'starts again in seconds');
  assert.equal(next([w('2026-11-03', [45, 45, 45], { timed: undefined, repMin: 10, repMax: 15 })]).reps[0], 50, 'that was seconds all along');
  assert.deepEqual(repsSeries('plank', [old, w('2026-11-10', [40])]).map((p) => p.y), [40]);
  assert.deepEqual(detectPRs(w('2026-11-10', [40]), [old]), [], 'no record against reps');
  assert.equal(detectPRs(w('2026-11-17', [45]), [w('2026-11-10', [40])])[0].type, 'reps');
  for (const reason of ['reps', 'repeat', 'reps_only', 'layoff', 'rusty', 'short_rest', 'top_hard', 'deload']) for (const t of [reasonText({ kg: 0, timed: true, reason }), whyWeight({ kg: 0, timed: true, reason, days: 20 })]) assert.doesNotMatch(t, /\breps?\b|weight/i, `${reason}: ${t}`);
  assert.equal(setsText([{ kg: 0, reps: 45 }, { kg: 0, reps: 40 }], 'kg', true), '45, 40 sec');
  assert.equal(rangeText({ exId: 'plank', repMin: 30, repMax: 60 }), '30–60 sec');
  assert.equal(rangeText({ exId: 'plank', repMin: 10, repMax: 15 }), '10–15', 'an old one, in reps');
  const xs = [{ exId: 'plank', sets: 3, repMin: 30, repMax: 60, restSec: 30 }];
  assert.deepEqual((({ repMin, repMax }) => [repMin, repMax])(list.patch(xs, 0, { repMax: 65 })[0]), [30, 65], 'past 50');
});
