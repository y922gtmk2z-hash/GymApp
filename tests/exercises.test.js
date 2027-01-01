// What makes some exercises different: kit many gyms don't have, no kit at all, and a machine that helps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../js/engine.js';
import * as S from '../js/stats.js';
import { LIBRARY, MUSCLES, defaultProfiles } from '../js/data.js';
import { ease, surprise, whyWeight } from '../js/day.js';
import { defaults } from '../js/schema.js';
import { exerciseIdeas, quietIds, shuffleDay } from '../js/ideas.js';
import { helpLeft, buildWith, gains, harderThan, readyFor } from '../js/ready.js';
import { earned, liftsUp, stepOf } from '../js/steps.js';
import { values } from '../js/trends.js';
import { countHelp, countLine, timesLifted, weightUnit } from '../js/counting.js';
import { usesWeight } from '../js/units.js';
import { fillAll, newDay, templates } from '../js/routine.js';
import { addDays } from '../js/util.js';

const today = '2026-11-25';
const ex = (id) => LIBRARY.find((e) => e.id === id);
const help = ex('assisted_pullup');
const plan = { sets: 3, repMin: 8, repMax: 12 };
const x3 = (kg, reps) => [1, 2, 3].map(() => ({ kg, reps, done: true }));
const on = (ago, id, sets, o = {}) => ({ id: `w${ago}${id}`, date: addDays(today, -ago), endedAt: 1, place: 'gym', exercises: [{ exId: id, repMin: 8, repMax: 12, sets }], ...o });
const next = (ws, o = {}) => E.suggestNext(help, E.exerciseHistory('assisted_pullup', ws), plan, o.units || 'kg', { today, dates: E.liftDates(ws), ...o });
const got = ({ kg, reps, reason }) => [kg, reps[0], reason];
const go = (kg, reps) => on(3, 'assisted_pullup', x3(kg, reps));

test('assisted pull-up: getting stronger means less help', () => {
  assert.deepEqual(got(next([go(40, 12)])), [35, 8, 'increase']);
  assert.deepEqual(got(next([go(40, 9)])), [40, 10, 'reps']);
  assert.deepEqual(got(next([go(40, 6)])), [40, 7, 'repeat']);
  assert.deepEqual(got(next([go(40, 5), on(6, 'assisted_pullup', x3(40, 5))])), [45, 8, 'stall']);
  assert.deepEqual(got(next([go(40, 9)], { deload: true })), [45, 9, 'deload']);
  assert.deepEqual(got(next([on(16, 'assisted_pullup', x3(40, 10))])), [45, 10, 'layoff']);
  assert.equal(next([on(60, 'assisted_pullup', x3(40, 10))]).kg, 50);
  assert.deepEqual(got(next([go(5, 12)])), [5, 13, 'reps_only'], 'never no help at all: that is a pull-up');
  assert.match(E.reasonText(next([go(5, 12)])), /without the machine/);
  assert.equal(Math.round(next([go(45.359237, 12)], { units: 'lb' }).kg / 0.45359237), 90, '10 lb at a time');
  assert.equal(next([on(3, 'assisted_pullup', [{ kg: 40, reps: 10, done: true }, { kg: 40, reps: 9, done: true }, { kg: 60, reps: 12, done: true }])]).kg, 40, 'goes by the least help');
});

test('assisted pull-up: every reason is said in terms of help', () => {
  for (const reason of Object.keys(E.REASON_TEXT).filter((r) => !['test', 'test_reps', 'max_weight', 'rebuild', 'bell'].includes(r))) {
    const sug = { kg: 40, reps: [8], reason, help: true, days: 20 };
    for (const t of [E.reasonText(sug), whyWeight(sug)]) assert.ok(t && !/drop 10|lighter weight|Add weight|heavier/.test(t), `${reason}: ${t}`);
  }
});

test('assisted pull-up: records, trends and totals never count the help as weight lifted', () => {
  const before = [on(9, 'assisted_pullup', x3(40, 10)), on(6, 'assisted_pullup', x3(40, 10))];
  const less = go(35, 8), more = go(60, 10), same = go(40, 12);
  assert.deepEqual(S.detectPRs(less, before).map((p) => [p.type, p.kg]), [['weight', 35]]);
  assert.deepEqual(S.detectPRs(more, before), [], 'more help is no record');
  assert.deepEqual(S.detectPRs(same, before).map((p) => [p.type, p.reps]), [['reps', 12]]);
  assert.deepEqual([S.workoutVolume(less).volume, timesLifted('assisted_pullup')], [0, 0]);
  assert.deepEqual([S.e1rmSeries('assisted_pullup', before), values('assisted_pullup', before, '2020-01-01', today)], [[], []]);
  assert.deepEqual(S.exerciseBests('assisted_pullup', [...before, less]).kg, 35);
  assert.deepEqual(S.helpSeries('assisted_pullup', [...before, less]).map((p) => p.y), [40, 40, 35]);
});

test('assisted pull-up: the next step, the finish screen and a rough day all agree', () => {
  const st = { ...defaults(), workouts: [on(6, 'assisted_pullup', x3(40, 10)), go(40, 12)] };
  const s = stepOf(st, help, plan, { today });
  assert.deepEqual([s.state, s.kg, s.to], ['up', 40, 35]);
  assert.equal(earned(st, st.workouts[1], LIBRARY, today)[0].to, 35);
  assert.deepEqual(liftsUp({ ...st, workouts: [st.workouts[0], go(35, 8)] }, go(35, 8), LIBRARY), { up: 1, of: 1 });
  assert.equal(liftsUp({ ...st, workouts: [st.workouts[0], go(45, 12)] }, go(45, 12), LIBRARY).up, 0);
  const entry = { exId: 'assisted_pullup', repMin: 8, repMax: 12, suggestion: { kg: 40, reps: [8, 8, 8], help: true }, sets: x3(40, 8).map((x) => ({ ...x, done: false })) };
  assert.equal(ease([entry], ex, 'kg')[0].sets[0].kg, 45);
  const did = (reps) => ({ ...entry, sets: entry.sets.map((x, i) => (i ? x : { ...x, reps, done: true })) });
  assert.deepEqual([surprise(did(15), 0, help, 'kg').kg, surprise(did(15), 0, help, 'kg').dir], [35, 'up']);
  assert.deepEqual([surprise(did(5), 0, help, 'kg').kg, surprise(did(5), 0, help, 'kg').dir], [45, 'down']);
});

test('assisted pull-ups say how close a full one is', () => {
  const metrics = [{ date: addDays(today, -5), weightKg: 100 }];
  const ready = (ws) => readyFor(ex('pullup'), { workouts: ws, metrics, library: LIBRARY, since: addDays(today, -30), today });
  assert.deepEqual([ready([go(40, 10)]).lift, Math.round(ready([go(40, 10)]).have), ready([go(40, 10)]).ready], ['assisted_pullup', 80, false]);
  assert.equal(ready([go(20, 8)]).why, 'strength');
  assert.equal(ready([go(60, 8), on(4, 'lat_pulldown', x3(60, 10))]).lift, 'assisted_pullup', 'the same movement says more, closer or not');
  assert.equal(ready([on(4, 'lat_pulldown', x3(60, 10))]).lift, 'lat_pulldown', 'until it\'s been done');
  assert.deepEqual(ready([go(40, 10), on(6, 'assisted_pullup', x3(45, 10))]).set, { kg: 40, reps: 10 });
  // What's said to be enough is enough, and a step more help isn't.
  for (const weightKg of [60, 75, 83, 105, 120]) {
    const at = (kg) => readyFor(ex('pullup'), { workouts: [go(kg, 10)], metrics: [{ date: addDays(today, -5), weightKg }], library: LIBRARY, since: addDays(today, -30), today }).ready;
    const { kg, reps } = helpLeft(weightKg, 'kg');
    assert.deepEqual([reps, at(kg), at(kg + 5)], [10, true, false], `${weightKg}`);
  }
  assert.equal(readyFor(ex('pullup'), { workouts: [go(40, 10)], metrics: [], library: LIBRARY, since: addDays(today, -30), today }).have, null, 'not without a weight');
  assert.equal(gains(ex('pullup'), { workouts: [on(40, 'assisted_pullup', x3(60, 10)), go(30, 10)], library: LIBRARY, since: addDays(today, -30), today }), null, 'less help never reads as getting weaker');
  assert.equal(buildWith(ex('pullup'), LIBRARY, () => true).id, 'assisted_pullup');
});

test('what to enter is spelt out for an assisted machine', () => {
  assert.ok(usesWeight(help));
  assert.equal(weightUnit(help, 'kg'), 'kg help');
  assert.match(countLine(help), /Less is harder/);
  assert.match(countHelp(help, { settings: defaults().settings })[0][1], /goes down as you get stronger/);
});

test('kit many gyms don\'t have is only suggested once it\'s been used', () => {
  const st = defaults();
  const quiet = quietIds(st);
  assert.deepEqual([...quiet].sort(), [...LIBRARY.filter((e) => e.seldom).map((e) => e.id), 'pullup', 'chinup', 'nordic_curl'].sort());
  for (const id of ['smith_squat', 'smith_bench', 'trap_bar_dl', 'tbar_row', 'dips']) assert.ok(quiet.includes(id), id);
  assert.ok(!quietIds({ ...st, workouts: [on(3, 'dips', x3(0, 8))] }).includes('dips'));
  assert.ok(!quietIds({ ...st, liftGoals: [{ id: 'g', exId: 'dips' }] }).includes('dips'));
  assert.ok(!quietIds({ ...st, exercisePrefs: { exclude: [], favourite: ['trap_bar_dl'] } }).includes('trap_bar_dl'));
  // Whatever fills, shuffles or adds to a plan leaves them alone.
  const ctx = { goal: 'muscle', focus: st.builder.focus, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs: { exclude: quiet, favourite: [] } };
  for (const n of [2, 3, 4, 6]) for (const t of templates(n)) for (const d of fillAll(t.days.map((muscles) => newDay({ muscles, minutes: 60 })), ctx)) {
    const all = [...d.exercises, ...shuffleDay(d, [], ctx)?.exercises || [], ...exerciseIdeas(d, [], ctx)];
    assert.ok(!all.some((e) => quiet.includes(e.exId)), JSON.stringify(all));
  }
});

test('at home with nothing, every kind of workout has something for each muscle', () => {
  const st = defaults();
  const ctx = { goal: 'general', focus: st.builder.focus, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs: { exclude: quietIds(st), favourite: [] } };
  for (const muscles of [['back', 'biceps'], ['chest', 'triceps'], ['quads', 'hamstrings', 'glutes', 'calves'], ['shoulders', 'core'], ...MUSCLES.map((m) => [m])]) {
    const d = fillAll([newDay({ muscles, minutes: 45, profileId: 'home' })], ctx)[0];
    for (const m of muscles) assert.ok(d.exercises.some((e) => e.muscle === m), `${muscles}: ${m}`);
    assert.ok(d.exercises.every((e) => E.isAvailable(ex(e.exId), defaultProfiles()[1])));
  }
});

test('stand-ins for no equipment never take the place of a weight', () => {
  const spare = LIBRARY.filter((e) => e.noKit).map((e) => e.id);
  assert.ok(spare.includes('backpack_row') && spare.includes('squat_bw'));
  const [gym, home] = defaultProfiles();
  const bells = { ...home, equipment: ['bodyweight', 'dumbbell', 'bench', 'pullup_bar'] };
  for (const place of [gym, bells]) for (const id of ['row_db', 'curl_db', 'goblet_squat', 'rdl_db', 'calf_bw', 'pushup']) assert.ok(!E.suggestAlternatives(id, place, LIBRARY).some((e) => spare.includes(e.id)), `${place.equipment}: ${id}`);
  assert.equal(E.suggestAlternatives('row_db', home, LIBRARY)[0].id, 'backpack_row');
  assert.ok(E.availableExercises(LIBRARY, gym).some((e) => e.id === 'backpack_row'), 'but they can always be found');
});

test('an easy bodyweight exercise leads to the next one, and always one for the same muscle', () => {
  for (const e of LIBRARY) for (const id of harderThan(e.id)) assert.ok(ex(id) && ex(id).primary === e.primary, `${e.id} -> ${id}`);
});
