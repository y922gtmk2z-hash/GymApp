// The awkward cases: missed reps, breaks, different places, new rep ranges, and things that hurt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import * as Aw from '../js/away.js';
import { LIBRARY, eitherBar, findExercise, isTimed } from '../js/data.js';
import { REASON_TEXT, exerciseHistory, reasonText, repRest, suggestNext } from '../js/engine.js';
import { list } from '../js/routine.js';
import { detectPRs, repsSeries } from '../js/stats.js';
import { addIncrement, easeWeight, gridOf, increment, isHarder, lighten, loadKind, nextRung, rangeText, repsToEarn, setsText, usesWeight } from '../js/units.js';
import { ease, whyWeight } from '../js/day.js';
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
  assert.deepEqual([next(same, 'bench_bb').kg, next(same, 'bench_bb').reason], [55, 'stuck']);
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
  assert.deepEqual([s(30).kg, s(30).reason], [55, 'rusty']);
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
  assert.equal(detectPRs(w('2026-11-17', [45]), [w('2026-11-08', [40]), w('2026-11-10', [40])])[0].type, 'reps');
  for (const reason of ['reps', 'repeat', 'reps_only', 'layoff', 'rusty', 'short_rest', 'deload']) for (const t of [reasonText({ kg: 0, timed: true, reason }), whyWeight({ kg: 0, timed: true, reason, days: 20 })]) assert.doesNotMatch(t, /\breps?\b|weight/i, `${reason}: ${t}`);
  assert.equal(setsText([{ kg: 0, reps: 45 }, { kg: 0, reps: 40 }], 'kg', true), '45, 40 sec');
  assert.equal(rangeText({ exId: 'plank', repMin: 30, repMax: 60 }), '30–60 sec');
  assert.equal(rangeText({ exId: 'plank', repMin: 10, repMax: 15 }), '10–15', 'an old one, in reps');
  const xs = [{ exId: 'plank', sets: 3, repMin: 30, repMax: 60, restSec: 30 }];
  assert.deepEqual((({ repMin, repMax }) => [repMin, repMax])(list.patch(xs, 0, { repMax: 65 })[0]), [30, 65], 'past 50');
});

// ---------- Only weights there are ----------

const LOADED = LIBRARY.filter((e) => usesWeight(e) && !isTimed(e.id) && !['assisted'].includes(loadKind(e)));
/** Every weight from the lightest to about 120 kg. */
const rack = (kind, units = 'kg') => { const g = gridOf(kind, units); const out = [g.low]; while (out.at(-1) < (kind === 'dumbbell' ? 40 : 120)) out.push(out.at(-1) + g.step); return units === 'lb' ? out.map((v) => v * 0.45359237) : out; };

test('a light day, a lighter week and time off take off what they say, on every exercise and weight', () => {
  for (const e of LOADED) for (const kg of rack(loadKind(e))) {
    const s = ease([{ exId: e.id, repMin: 10, repMax: 15, suggestion: { kg, reps: [12, 12, 12], reason: 'reps' }, sets: x3(kg, 12).map(([k, reps]) => ({ kg: k, reps, done: false, warmup: false })) }], ex, 'kg')[0].suggestion;
    const by = (n) => (1 - n / kg) * 100;
    if (s.kept) assert.deepEqual([s.kg, s.reps[0]], [kg, 10], `${e.id} at ${kg}: fewer reps instead`);
    else assert.ok(by(s.kg) > 4 && by(s.kg) <= 20.01, `${e.id} at ${kg}: ${by(s.kg)}%`);
    if (loadKind(e) === 'barbell' && !eitherBar(e.id)) assert.ok(s.kg >= 20, 'never lighter than the bar');
    for (const [o, most] of [[{ deload: true }, 15], [{ today: addDays(today, 20) }, 15], [{ today: addDays(today, 40) }, 25], [{ today: addDays(today, 80) }, 35]]) {
      const n = next([on(3, e.id, x3(kg, 10))], e.id, o);
      if (n.kept) assert.deepEqual([n.kg, n.reps[0]], [kg, 8]);
      else assert.ok(n.kg < kg && by(n.kg) <= most + 0.01, `${e.id} at ${kg}, ${n.reason}: ${by(n.kg)}%`);
    }
  }
});

test('a heavier weight is only offered once it can be done for the planned reps', () => {
  for (const [min, max] of [[3, 6], [6, 10], [8, 12], [10, 15]]) for (const units of ['kg', 'lb']) for (const kind of ['barbell', 'machine', 'cable', 'dumbbell', 'kettlebell']) for (const kg of rack(kind, units)) {
    const to = addIncrement(kg, kind, units);
    const need = repsToEarn(kg, to, { repMin: min, repMax: max }, kind);
    assert.ok(need >= max && need <= max + 5);
    if (need < max + 5) assert.ok(to * (1 + min / 30) <= kg * (1 + need / 30) * 1.021, `${kind} ${kg} to ${to} for ${min} to ${max}`);
  }
  const curl = (r) => next([on(3, 'curl_db', x3(8, r), { min: 10, max: 15 })], 'curl_db', { min: 10, max: 15 });
  assert.deepEqual([curl(15).kg, curl(15).reps[0], curl(15).reason], [8, 16, 'earn']);
  assert.deepEqual([curl(20).kg, curl(20).reps[0], curl(20).reason], [10, 10, 'increase']);
  assert.equal(next([on(3, 'bench_bb', x3(60, 12))], 'bench_bb').kg, 62.5, 'big lifts go up as they always have');
});

test('weights nobody has are left behind', () => {
  const db = (...kgs) => next(kgs.map((kg, i) => on(kgs.length * 3 - i * 3, 'bench_db', x3(kg, 17))), 'bench_db').kg;
  assert.deepEqual([db(7.5), db(7.5, 10), db(8, 10), db(12), db(20), db(22.5), db(7, 8, 9)], [10, 12.5, 12, 14, 22, 25, 10], 'racks go up in 2 or 2.5, and light ones sometimes in 1');
  assert.equal(next([on(3, 'lat_pulldown', x3(32, 12))], 'lat_pulldown').kg, 35);
  assert.equal(next([on(3, 'lat_pulldown', x3(32, 10))], 'lat_pulldown').kg, 32, 'and stay as they are until then');
  for (const kind of ['barbell', 'machine', 'cable', 'dumbbell', 'kettlebell']) for (let kg = 20.3; kg < 100; kg += 1.7) {
    const g = gridOf(kind, 'kg', [kg]);
    for (const to of [addIncrement(kg, kind, 'kg'), easeWeight(kg, 0.1, kind, 'kg')]) assert.ok(Math.abs(to / increment(kind, 'kg') - Math.round(to / increment(kind, 'kg'))) < 1e-6 || to / g.step % 1 < 1e-6, `${kind} ${kg} to ${to}`);
  }
});

test('working up to a weight: it\'s done on every set before going up', () => {
  const up = (reps) => next([on(3, 'lat_pulldown', [[10, reps], [20, reps], [30, reps]])], 'lat_pulldown');
  for (const reps of [8, 10, 12, 14]) assert.deepEqual([up(reps).kg, up(reps).reps, up(reps).reason], [30, x3(0, Math.min(12, reps)).map(([, r]) => r), 'all_sets'], `${reps} reps`);
  assert.equal(next([on(3, 'lat_pulldown', [[30, 12], [25, 12], [20, 12]])], 'lat_pulldown').kg, 30, 'and the same going down');
  assert.equal(next([on(3, 'lat_pulldown', [[10, 12], ...x3(30, 12)])], 'lat_pulldown').kg, 32.5, 'an extra light set first takes nothing away');
  assert.equal(next([on(3, 'lat_pulldown', x3(30, 12).slice(1))], 'lat_pulldown').kg, 32.5, 'nor does a set fewer');
  assert.deepEqual([next([on(3, 'assisted_pullup', [[40, 12], [30, 12], [20, 12]])], 'assisted_pullup').kg], [20], 'less help is harder');
});

test('a set that was too heavy says what the next weight should be', () => {
  const after = (id, sets) => { const s = next([on(3, id, sets)], id); return [s.kg, s.reps[0], s.reason]; };
  assert.deepEqual(after('lat_pulldown', [[10, 12], [20, 12], [30, 6]]), [25, 8, 'fit']);
  assert.deepEqual(after('lat_pulldown', [[10, 5], [20, 5], [30, 5]]), [25, 8, 'fit'], 'even when every set was a short one');
  assert.deepEqual(after('lat_pulldown', [[62.5, 7], [60, 9], [60, 9]]), [60, 10, 'reps'], 'only when it says more than the other sets');
  assert.deepEqual(after('bench_bb', [[60, 12], [60, 12], [100, 1]]), [62.5, 8, 'increase'], 'a heavy single says little about sets');
  assert.equal(after('pullup', [[5, 8], [5, 8], [20, 4]])[0], 5, 'nor does a weight added to the body');
});

test('far too light goes up by more than a step, and never by more than a quarter', () => {
  const s = next([on(3, 'lat_pulldown', x3(20, 25))], 'lat_pulldown');
  assert.deepEqual([s.kg, s.reps, s.reason], [25, [8, 8, 8], 'jump']);
  assert.equal(next([on(3, 'lat_pulldown', x3(20, 14))], 'lat_pulldown').kg, 22.5, 'a little past is one step');
  assert.equal(next([on(3, 'lat_pulldown', [[20, 25], [20, 25], [20, 12]])], 'lat_pulldown').kg, 22.5, 'the weakest set decides');
  assert.equal(next([on(3, 'bench_db', x3(30, 20))], 'bench_db', { maxKg: 34 }).kg, 34, 'never more than there is');
  assert.equal(next([on(3, 'lat_pulldown', x3(20, 25))], 'lat_pulldown', { deload: true }).reason, 'deload');
});

test('the whole library: whatever the sets, the next weight is one they\'ve shown they can lift', () => {
  const reps = [3, 6, 8, 12, 16, 25];
  for (const e of LIBRARY.filter((x) => usesWeight(x) && !isTimed(x.id) && !['assisted', 'bodyweight', 'bands'].includes(loadKind(x)))) for (const [min, max] of [[3, 6], [8, 12], [10, 15]]) for (const a of reps) for (const b of reps) for (const [x, y] of [[40, 40], [30, 40], [40, 60]]) {
    const sets = [[x, a], [x, a], [y, b]];
    const s = next([on(3, e.id, sets)], e.id, { min, max });
    const say = `${e.id} ${min}-${max} ${JSON.stringify(sets)} → ${s.kg} (${s.reason})`;
    const most = Math.max(...sets.map(([kg, r]) => kg * (1 + r / 30)));
    if (['all_sets', 'fit', 'jump'].includes(s.reason)) assert.ok(s.kg * (1 + Math.min(...s.reps) / 30) <= most + 1e-6, say);
    assert.ok(s.kg <= Math.max(y * 1.25, nextRung(y, 1, 'kg', s.grid)) + 1e-6 && s.kg > 0 && s.reps.length === 3, say);
  }
});

test('falling short always comes with a real step back, and reps to match a big one', () => {
  const s = next([on(7, 'curl_db', x3(10, 7), { min: 10, max: 15 }), on(3, 'curl_db', x3(10, 7), { min: 10, max: 15 })], 'curl_db', { min: 10, max: 15 });
  assert.deepEqual([s.kg, s.reason], [8, 'stall']);
  assert.ok(s.reps[0] > 10 && s.reps[0] <= 15, 'not 10 reps with a fifth less');
  assert.deepEqual(next([on(7, 'bench_bb', x3(60, 6)), on(3, 'bench_bb', x3(60, 6))], 'bench_bb').reps, [8, 8, 8]);
  const bar = next([on(7, 'ohp_bb', x3(20, 6)), on(3, 'ohp_bb', x3(20, 6))], 'ohp_bb');
  assert.deepEqual([bar.kg, bar.reason, bar.reps[0]], [20, 'repeat', 7], 'the bar is as light as it gets');
  assert.equal(next([on(7, 'curl_bb', x3(15, 6)), on(3, 'curl_bb', x3(15, 6))], 'curl_bb').kg, 12.5, 'unless it was a short bar');
});

test('a big jump gets time to settle', () => {
  const at = (...sessions) => next(sessions.map(([kg, r], i) => on((sessions.length - i) * 3, 'incline_curl', x3(kg, r), { min: 10, max: 15 })), 'incline_curl', { min: 10, max: 15 });
  assert.deepEqual([at([6, 20], [8, 7], [8, 8]).kg, at([6, 20], [8, 7], [8, 8]).reason], [8, 'repeat'], 'gaining');
  assert.equal(at([6, 20], [8, 8], [8, 7]).kg, 6, 'losing reps');
  assert.equal(at([30, 15], [32, 8], [32, 9]).kg, 28, 'a small step has no such excuse');
});

test('a step on the buttons is the next weight either way', () => {
  const g = gridOf('dumbbell', 'kg', [7.5]);
  assert.deepEqual([nextRung(7.5, 1, 'kg', g, 0), nextRung(7.5, -1, 'kg', g, 0), nextRung(32, 1, 'kg', gridOf('machine', 'kg'), 0)], [10, 5, 32.5]);
  assert.equal(nextRung(0, 1, 'kg', gridOf('barbell', 'kg'), 0), 20, 'a barbell starts at the bar');
  assert.ok(isHarder(35, 40, 'assisted') && lighten(40, 0.15, 'assisted', 'kg').kg === 45);
});

test('when the next weight is a big jump, the real target is said from the start and then kept to', () => {
  let ws = [on(13, 'curl_db', x3(10, 8))];
  const first = next(ws, 'curl_db');
  assert.ok(first.reason === 'reps' && first.earn.reps > 12 && first.earn.kg === 12, 'from the first time');
  assert.match(reasonText(first), new RegExp(`Get ${first.earn.reps} reps on every set, then 12 kg`));
  for (const s of [first, { ...first, reason: 'earn' }]) assert.match(whyWeight(s), new RegExp(`${first.earn.reps} reps on every set, then it goes to 12 kg`));
  // Never moved along the way, and exactly what earns it.
  for (let r = 9; r < first.earn.reps; r++) {
    ws = [...ws, on(29 - r * 2, 'curl_db', x3(10, r))];
    const s = next(ws, 'curl_db');
    assert.deepEqual([s.kg, s.earn], [10, first.earn], `after ${r}`);
  }
  const got = next([...ws, on(0, 'curl_db', x3(10, first.earn.reps))], 'curl_db');
  assert.deepEqual([got.kg, got.reason, got.earn], [12, 'increase', undefined]);
  assert.equal(next([on(3, 'bench_bb', x3(60, 8))], 'bench_bb').earn, undefined, 'a small step needs nothing extra');
  assert.equal(next([on(3, 'curl_db', x3(10, 8))], 'curl_db', { maxKg: 10 }).earn, undefined, 'and there has to be one');
});
