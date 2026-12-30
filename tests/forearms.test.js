// Exercises for a straight bar or an EZ bar, forearms as a muscle only for those who want it, and holds with a weight.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY, MAIN_MUSCLES, dayName, eitherBar, isTimed, matchesSearch, needsWork } from '../js/data.js';
import { exerciseSvg } from '../js/bodymap.js';
import { barText, countHelp, isPair, sideOf, timesLifted, weightUnit } from '../js/counting.js';
import { howTo } from '../js/howto.js';
import { LB, gridOf, loadKind, nextRung, usesWeight } from '../js/units.js';
import * as E from '../js/engine.js';
import * as S from '../js/stats.js';
import { whyWeight } from '../js/day.js';
import { planCheck, problems, topUp } from '../js/balance.js';
import { balance, fillAll, newDay, templates } from '../js/routine.js';
import { MUSCLE_PRESETS, freshMuscles } from '../js/quick.js';
import { quietIds } from '../js/ideas.js';
import { overall, stalledLifts, values } from '../js/trends.js';
import { stepOf } from '../js/steps.js';
import { standing } from '../js/goals.js';
import { defaults } from '../js/schema.js';
import { addDays } from '../js/util.js';

const today = '2026-12-28';
const ex = (id) => LIBRARY.find((e) => e.id === id);
const kg = { units: 'kg', barKg: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] };
const lb = { ...kg, units: 'lb' };
const EITHER = LIBRARY.filter((e) => eitherBar(e.id));
const on = (ago, exId, sets, o = {}) => ({ id: `w${ago}`, date: addDays(today, -ago), endedAt: 1, place: 'gym', exercises: [{ exId, repMin: 10, repMax: 15, sets: sets.map(([k, reps]) => ({ kg: k, reps, done: true, warmup: false })), ...o }] });
const x3 = (k, r) => [[k, r], [k, r], [k, r]];
const next = (ws, id, plan) => E.suggestNext(ex(id), E.exerciseHistory(id, ws), { sets: 3, ...plan }, 'kg', { today, dates: E.liftDates(ws) });

test('a curl with either bar says what both weigh, and only asks about a weight under both', () => {
  for (const e of EITHER) {
    const say = (k, s = kg) => barText(k, s, e.id);
    for (const k of [7, 7.5, 10, 15, 20, 30]) assert.deepEqual(say(k), { low: false, text: `${k} kg in total, bar included. An EZ bar is usually 7 to 10 kg, a barbell 20 kg.` });
    assert.equal(say(null).text, 'Enter the total, bar included. An EZ bar is usually 7 to 10 kg, a barbell 20 kg.');
    assert.deepEqual(say(5), { low: true, text: '5 kg is less than most bars weigh. Did you count the bar?' });
    assert.equal(say(30 * LB, lb).text, '30 lb in total, bar included. An EZ bar is usually 15 to 25 lb, a barbell 45 lb.');
    assert.equal(say(10 * LB, lb).low, true);
    assert.equal(weightUnit(e, 'kg'), 'kg with bar');
    assert.match(countHelp(e, { settings: kg })[0][1], /10 kg bar with 10 kg on each side is 30 kg/);
    assert.match(howTo(e.id).steps.join(' '), /EZ bar/, `${e.id}: how to`);
  }
  assert.equal(barText(10, kg, 'bench_bb').low, true, 'a bench press is still done with a barbell');
  assert.match(barText(40, kg, 'squat_bb').text, /10 each side/);
});

test('either bar goes below 20 kg, and never below an EZ bar', () => {
  for (const e of EITHER) {
    const grid = gridOf('barbell', 'kg', [20], 20, e.id);
    assert.equal(nextRung(20, -1, 'kg', grid, 0), 17.5);
    assert.equal(nextRung(0, 1, 'kg', grid, 0), 7.5, 'the first one up from nothing');
    assert.equal(next([on(25, e.id, x3(7.5, 12))], e.id, { repMin: 10, repMax: 15 }).kg, 7.5);
    assert.equal(next([on(3, e.id, x3(15, 18))], e.id, { repMin: 10, repMax: 15 }).kg, 17.5);
    assert.ok(next([on(25, e.id, x3(20, 12))], e.id, { repMin: 10, repMax: 15 }).kg < 20, 'lighter after a break');
  }
  assert.equal(gridOf('barbell', 'lb', [45 * LB], 20, 'curl_bb').low, 15);
  assert.equal(gridOf('barbell', 'kg', [20], 20, 'bench_bb').low, 20, 'a bench press stays at the bar');
});

test('searching finds an exercise by either bar, and by its words in any order', () => {
  const found = (q) => LIBRARY.filter((e) => matchesSearch(e, q)).map((e) => e.id);
  for (const q of ['EZ', 'ez bar', 'EZ-bar', 'zigzag', 'zig zag bar']) assert.deepEqual(found(q), EITHER.map((e) => e.id), q);
  for (const e of EITHER) assert.ok(found('barbell').includes(e.id), e.id);
  assert.ok(found('barbell curl').includes('curl_bb') && found('barbell skull crusher').includes('skull_bb'), 'by the names they used to have');
  assert.ok(found('pull up').includes('pullup') && found('pullup').includes('pullup') && found('press bench').includes('bench_bb'));
  assert.ok(found('farmers').includes('farmer_hold'));
  assert.deepEqual([ex('curl_bb').name, ex('skull_bb').name], ['Bar curl', 'Skull crusher']);
  // However it's typed.
  for (const [q, id] of [['squats', 'squat_bb'], ['tricep', 'pushdown'], ['press ups', 'pushup'], ['push-ups', 'pushup'], ['pressups', 'pushup'], ['rdl', 'rdl_bb'], ['military press', 'ohp_bb'], ['lat pull down', 'lat_pulldown'], ['abs', 'plank'], ['bicep curls', 'curl_db']]) assert.ok(found(q).includes(id), q);
  assert.ok(!found('chin').includes('chest_press_m') && !found('abs').includes('cable_fly') && !found('bicep').includes('leg_curl'), 'by the start of a word, not the middle');
  assert.deepEqual(found('zzz'), []);
});

test('forearms: a muscle like any other to pick, but nobody is told they need it', () => {
  assert.ok(!needsWork('forearms', {}) && !needsWork('forearms', { forearms: 'maintain' }) && needsWork('forearms', { forearms: 'priority' }));
  for (const g of E.GOALS) {
    assert.deepEqual(E.weeklyTargets(g, {}).forearms, { min: 0, max: 0 });
    assert.deepEqual(E.weeklyTargets(g, { forearms: 'priority' }).forearms, E.weeklyTargets(g, {}).biceps, 'picked: as much as any other');
  }
  assert.equal(balance([{ muscles: MAIN_MUSCLES }]), null);
  assert.ok(!/forearm/i.test(balance([{ muscles: ['chest'] }])));
  for (let n = 1; n <= 7; n++) for (const t of templates(n)) assert.ok(!t.days.flat().includes('forearms'));
  for (const [id, , ms] of MUSCLE_PRESETS) assert.ok(!ms.includes('forearms'), id);
  assert.ok(!freshMuscles([], () => null, today).includes('forearms'));
  assert.equal(dayName(['back', 'forearms']), 'Back & forearms');
  assert.equal(dayName(['biceps', 'triceps', 'forearms']), 'Arms');
  assert.match(exerciseSvg(ex('wrist_curl')), /l3/);
});

test('a plan gets forearm work only when it\'s asked for', () => {
  const st = defaults('u1');
  const ctx = { goal: 'general', focus: st.builder.focus, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs: { exclude: quietIds(st), favourite: [] } };
  const make = (days) => ({ ...st, routine: { active: true, sessions: fillAll(days.map((muscles) => newDay({ muscles, minutes: 60, profileId: 'gym' })), ctx) } });
  const plan = make([['chest', 'triceps', 'shoulders'], ['back', 'biceps', 'core'], ['quads', 'hamstrings', 'glutes', 'calves']]);
  const about = (s, o = {}) => ({ ...ctx, ...o, st: s, today });
  const forearm = (r) => r.sessions.some((d) => d.exercises.some((e) => e.muscle === 'forearms'));
  assert.ok(!forearm(plan.routine));
  assert.ok(!problems(plan.routine, about(plan)).some((p) => p.muscles?.includes('forearms')));
  assert.ok(!forearm(planCheck(about(plan))?.routine || plan.routine));
  assert.ok(!(topUp(about(plan))?.short || []).includes('forearms'));
  const more = topUp(about(plan, { focus: { ...st.builder.focus, forearms: 'priority' } }));
  assert.ok(more.short.includes('forearms') && forearm(more.routine), 'picked for extra work, it\'s added');
  const last = make([['back', 'biceps', 'forearms', 'core']]).routine.sessions[0].exercises;
  assert.ok(last.some((e) => e.muscle === 'forearms'));
  assert.equal(last.at(-1).muscle, 'forearms', 'last, so a tired grip holds nothing back');
  const home = fillAll([newDay({ muscles: ['forearms'], minutes: 30, profileId: 'home' })], ctx)[0];
  assert.deepEqual(home.exercises.map((e) => e.exId), ['backpack_wrist_curl']);
});

test('a farmer\'s hold: a weight in each hand, for time', () => {
  const f = ex('farmer_hold');
  assert.ok(isTimed(f.id) && usesWeight(f) && isPair(f) && !sideOf(f) && loadKind(f) === 'dumbbell');
  assert.equal(timesLifted(f.id), 0, 'held, not lifted');
  const plan = { repMin: 30, repMax: 60 };
  const go = (ago, k, s) => on(ago, f.id, x3(k, s), { ...plan, timed: true });
  const to = (...ws) => next(ws, f.id, plan);
  const short = ({ kg: k, reps, reason }) => [k, reps[0], reason];
  assert.deepEqual(short(to(go(3, 24, 40))), [24, 45, 'reps']);
  assert.deepEqual(short(to(go(3, 24, 60))), [26, 30, 'increase']);
  assert.deepEqual(short(to(go(3, 24, 20))), [24, 25, 'repeat']);
  for (const s of [20, 40, 60]) {
    const n = to(go(3, 24, s));
    assert.ok(!/\brep/.test(E.reasonText(n) + whyWeight(n).replace(/rep range/, '')) , `${s}: ${E.reasonText(n)} ${whyWeight(n)}`);
  }
  const kept = { kg: 4, timed: true, kept: true, reason: 'light' };
  assert.match(E.reasonText(kept) + whyWeight(kept), /shorter holds.*shorter holds/);
  const st = { ...defaults('u1'), workouts: [go(9, 24, 40), go(3, 24, 45)] };
  assert.equal(stepOf(st, f, { sets: 3, ...plan }, { today }).toGo, 45, 'seconds to go');
  // No estimated max from something held still, so nothing that's built on one either.
  const many = Array.from({ length: 12 }, (_, i) => go(3 + i * 5, 24, 45));
  assert.deepEqual(S.e1rmSeries(f.id, many).filter((p) => p.y), []);
  assert.equal(S.heldSeries(f.id, many).at(-1).y, 24);
  assert.deepEqual(values(f.id, many, '2026-01-01', today), []);
  assert.deepEqual(stalledLifts(many, today), []);
  assert.deepEqual(overall(many, LIBRARY, today).points, []);
  assert.equal(standing('plank', [on(3, 'plank', x3(10, 45), { timed: true })], today).kind, 'reps', 'a goal for a hold is in seconds');
  assert.deepEqual(S.detectPRs(go(0, 26, 30), many).map((p) => p.type), ['weight']);
  assert.deepEqual(S.detectPRs(go(0, 24, 60), many).map((p) => [p.type, p.value]), [['reps', 60]]);
});
