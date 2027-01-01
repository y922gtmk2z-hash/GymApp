// What someone can't do yet, and what goals change in the plan: on every setup, not one exercise at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { madeWell, planCheck, problems, spaced, topUp } from '../js/balance.js';
import { applyEdits } from '../js/coach.js';
import { LIBRARY } from '../js/data.js';
import { GOALS, estimateSessionSec, painAlternatives, repRest, suggestAlternatives } from '../js/engine.js';
import { closerEdits, endEdits, goalEdits, notYet } from '../js/goals.js';
import { exerciseIdeas, quietIds, shuffleDay } from '../js/ideas.js';
import { readyMade } from '../js/quick.js';
import { fillAll, newDay, templates } from '../js/routine.js';
import { newPlan } from '../js/rotation.js';
import { cardsOf, daysApart } from '../js/schedule.js';
import { SHORT_REST, defaults, migrate, validate } from '../js/schema.js';
import { usesWeight } from '../js/units.js';

const today = '2027-01-04';
const HARD = ['pullup', 'chinup', 'dips', 'nordic_curl'];
const ex = (id) => LIBRARY.find((e) => e.id === id);
const goal = (exId, o = {}) => ({ id: 'g', exId, from: today, by: '2027-06-27', plan: true, ...(exId === 'pullup' ? { kind: 'reps', start: 0, target: 1 } : { kind: 'kg', start: 50, target: 60 }), ...o });
const ctxOf = (st, style = st.builder.goal) => ({ st, today, goal: style, focus: st.builder.focus, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, name: (x) => x,
  prefs: { ...st.exercisePrefs, exclude: quietIds(st), quiet: quietIds(st) } });
/** Every plan setup can make: style, how many workouts, which split, how long and where. */
function* plans({ ns = [2, 3, 4, 5, 6], minutes = [30, 60], where = ['gym', 'home'], rest = null } = {}) {
  for (const style of GOALS) for (const n of ns) for (const t of templates(n)) for (const min of minutes) for (const place of where) {
    const st = { ...defaults(), onboarded: true };
    if (rest) st.settings.restDefaults = { compound: rest, isolation: rest };
    st.builder.goal = style;
    st.game.goals = [{ from: today, n: Math.min(n, 5) }];
    st.routine = newPlan(st, fillAll(t.days.map((muscles) => newDay({ muscles, minutes: min, profileId: place })), ctxOf(st)), { date: today, at: 1 });
    st.routine.cards = spaced(st.routine, ctxOf(st));
    yield { st, ctx: ctxOf(st), name: `${style} ${n} ${t.id || t.name} ${min} ${place}` };
  }
}
const idsIn = (r) => r.sessions.flatMap((d) => d.exercises.map((e) => e.exId));
const done = (exId, kg, reps, date = '2027-01-02') => ({ id: `w${exId}${date}`, date, endedAt: 1, exercises: [{ exId, repMin: 1, repMax: 5, sets: [{ kg, reps, done: true, warmup: false }] }] });

test('what can\'t be done yet: out until it\'s been done or picked, and a pull-up says the same of a chin-up', () => {
  const say = (o) => notYet({ workouts: [], ...o }).sort();
  assert.deepEqual(say({}), [...HARD].sort());
  assert.deepEqual(say({ known: ['pullup'], workouts: [done('dips', 0, 6)] }), ['chinup', 'nordic_curl']);
  assert.deepEqual(say({ known: ['pullup'], workouts: [done('chinup', 0, 0)] }), ['chinup', 'dips', 'nordic_curl'], 'a try at none isn\'t doing one');
  assert.ok(say({ known: ['chinup', 'pullup'], goals: [goal('pullup')] }).includes('chinup'), 'even in the plan');
  assert.ok(!say({ goals: [goal('pullup')], workouts: [done('chinup', 0, 1)] }).includes('chinup'), 'they\'ve done one');
  assert.ok(!say({ goals: [goal('pullup', { start: 4, target: 8 })] }).includes('pullup'));
});

test('nothing chosen for someone new is something they may not be able to do', () => {
  for (const { st, ctx, name } of plans()) {
    const all = [...idsIn(st.routine)];
    st.routine.sessions.forEach((d, i) => {
      const others = st.routine.sessions.filter((_, k) => k !== i);
      all.push(...shuffleDay(d, others, ctx).exercises.map((e) => e.exId), ...exerciseIdeas(d, others, ctx).map((x) => x.exId));
      const place = st.profiles.find((p) => p.id === d.profileId);
      for (const e of d.exercises) all.push(...suggestAlternatives(e.exId, place, LIBRARY, ctx.prefs).map((x) => x.id), ...painAlternatives(e.exId, place, LIBRARY, ctx.prefs).list.map((x) => x.id));
    });
    const more = topUp(ctx);
    if (more) all.push(...idsIn(more.routine));
    for (const id of HARD) assert.ok(!all.includes(id), `${name}: ${id}`);
  }
  const st = defaults();
  for (const goals of [[], [goal('pullup')]]) for (const shuffle of [0, 1, 2, 3]) {
    const made = readyMade({ goals, workouts: [], library: LIBRARY, equipment: st.profiles[0].equipment, settings: st.settings, prefs: { exclude: [] }, today, shuffle });
    for (const x of made) for (const e of x.session.exercises) assert.ok(!HARD.includes(e.exId), e.exId);
  }
});

test('from 0, a plan swaps out what the goal says can\'t be done, and says so if it was there already', () => {
  for (const { st, ctx, name } of plans({ ns: [2, 4], minutes: [60], where: ['gym'] })) {
    const d = st.routine.sessions.find((x) => x.exercises.some((e) => e.muscle === 'back'));
    d.exercises = [...['chinup', 'pullup'].map((exId) => ({ exId, muscle: 'back', type: 'compound', sets: 3, repMin: 6, repMax: 12, restSec: 60 })), ...d.exercises.filter((e) => e.muscle !== 'back')];
    st.liftGoals = [goal('pullup')];
    const now = { ...ctx, prefs: ctxOf(st).prefs };
    assert.deepEqual(problems(st.routine, now).filter((p) => p.type === 'early').map((p) => p.exId), ['chinup', 'pullup'], name);
    const r = applyEdits(st.routine, goalEdits(st.routine, st.liftGoals[0], now), now);
    assert.ok(!idsIn(r).some((id) => id === 'chinup' || id === 'pullup'), name);
    assert.ok(idsIn(r).includes('assisted_pullup'));
    const fixed = planCheck(now);
    assert.ok(fixed.fixes.some((p) => p.type === 'early'), name);
    assert.ok(!idsIn(fixed.routine).some((id) => id === 'chinup' || id === 'pullup'), name);
    st.routine = fixed.routine;
    assert.ok(!problems(st.routine, now).some((p) => p.type === 'early'));
  }
});

test('bodyweight exercises never get heavy sets of 3, whatever the style, old plans included', () => {
  for (const e of LIBRARY.filter((x) => !usesWeight(x) && x.type === 'compound')) for (const style of GOALS) assert.deepEqual([repRest(style, e.type, e.id).repMin, repRest(style, e.type, e.id).repMax], [6, 12], e.id);
  assert.equal(repRest('strength', 'compound', 'bench_bb').repMin, 3);
  const old = { ...defaults(), version: 13 };
  const item = (exId, repMin, repMax) => ({ exId, muscle: ex(exId).primary, type: 'compound', sets: 3, repMin, repMax, restSec: 60 });
  old.routine = { active: true, sessions: [{ id: 'a', name: 'A', muscles: ['chest'], profileId: 'gym', minutes: 60, tuned: true, exercises: [item('pushup', 3, 6), item('bench_bb', 3, 6), item('pullup', 1, 5)] }] };
  const s = migrate(old);
  assert.deepEqual(validate(s), []);
  assert.deepEqual(s.routine.sessions[0].exercises.map((e) => e.repMin), [6, 3, 1]);
});

test('a goal never puts the same lift on two days running, and one trained that way gets noticed', () => {
  for (const { st, ctx, name } of plans({ ns: [2, 3, 4, 5, 6], minutes: [60], where: ['gym'] })) for (const id of ['pullup', 'bench_bb', 'squat_bb', 'deadlift', 'ohp_bb', 'row_bb']) {
    const g = goal(id);
    const r = applyEdits(st.routine, goalEdits(st.routine, g, ctx), ctx);
    const lift = id === 'pullup' ? 'lat_pulldown' : id;
    const on = r.sessions.filter((d) => d.exercises.some((e) => e.exId === lift));
    const before = st.routine.sessions.filter((d) => d.exercises.some((e) => e.exId === lift));
    assert.ok(on.length, `${name} ${id}`);
    const cards = cardsOf(r);
    if (cards.length > 3 && before.length < 2) for (const a of on) for (const b of on) if (a !== b) assert.ok(daysApart(cards, a.id, b.id) >= 2, `${name} ${id}`);
  }
  const st = { ...defaults(), onboarded: true };
  st.game.goals = [{ from: today, n: 4 }];
  const day = (id, xs) => ({ id, name: id, muscles: ['chest'], profileId: 'gym', minutes: 60, tuned: true, exercises: xs.map((exId) => ({ exId, muscle: ex(exId).primary, type: ex(exId).type, sets: 2, repMin: 8, repMax: 12, restSec: 30 })) });
  const sessions = [day('a', ['bench_bb', 'row_bb', 'plank']), day('b', ['bench_bb', 'squat_bb', 'plank'])];
  st.routine = { active: true, sessions, cards: [{ id: '1', day: 'a' }, { id: '2', day: 'b' }, { id: '3', rest: true }, { id: '4', rest: true }] };
  assert.deepEqual(problems(st.routine, ctxOf(st)).filter((p) => p.type === 'close').map((p) => p.muscles), [['chest']], 'two sets each is still two days running. Core recovers.');
});

test('a goal that\'s over leaves its lift in the plan, in sets that suit the plan', () => {
  for (const { st, ctx, name } of plans({ ns: [3, 5], minutes: [60], where: ['gym'] })) for (const id of ['bench_bb', 'squat_bb']) {
    const g = goal(id);
    const during = applyEdits(st.routine, goalEdits(st.routine, g, ctx), ctx);
    const after = applyEdits(during, endEdits({ ...during, active: true }, g, ctx), ctx);
    const items = (r) => r.sessions.flatMap((d) => d.exercises.filter((e) => e.exId === id));
    assert.equal(items(after).length, items(during).length, name);
    const { repMin, repMax } = repRest(ctx.goal, 'compound', id);
    for (const e of items(after)) assert.deepEqual([e.repMin, e.repMax], [repMin, repMax], name);
    assert.deepEqual(endEdits({ ...during, active: true }, { ...g, plan: false }, ctx), [], 'not one the plan knew about');
  }
  const [{ st, ctx }] = plans({ ns: [3], minutes: [60], where: ['gym'] });
  st.routine.active = true;
  const g = goal('pullup');
  assert.deepEqual(endEdits(st.routine, g, ctx), [], 'given up before the first: nothing to add');
  const got = { ...ctx, workouts: [done('pullup', 0, 1, '2027-02-01')] };
  const adds = endEdits(st.routine, g, got).filter((e) => e.type === 'add');
  assert.ok(adds.length && adds.every((e) => e.exId === 'pullup' && e.item.sets === 4 && e.item.repMin === 1 && e.item.repMax === 5), 'the first one goes in');
  const small = applyEdits(st.routine, endEdits(st.routine, g, got), got);
  assert.deepEqual(endEdits({ ...small, active: true }, g, got), [], 'and stays in small sets while there are few');
  const many = { ...got, workouts: [done('pullup', 0, 1, '2027-02-01'), done('pullup', 0, 9, '2027-03-01')] };
  assert.ok(endEdits({ ...small, active: true }, g, many).every((e) => e.type === 'reps' && e.repMin === 6));
});

test('setup makes a plan that never needs fixing, as full as its time allows', () => {
  for (const rest of [null, SHORT_REST]) {
  let was = 0, now = 0;
  for (const { st, ctx, name } of plans({ ns: [2, 3, 5], minutes: [30, 60], rest })) {
    const r = madeWell(st.routine, ctx);
    const after = { ...ctx, st: { ...st, routine: r } };
    was += topUp(ctx)?.short.length || 0; now += topUp(after)?.short.length || 0;
    assert.equal(planCheck(after), null, name);
    assert.deepEqual(r.sessions.map((d) => [d.minutes, d.tuned]), st.routine.sessions.map((d) => [d.minutes, false]), `${name}: as many workouts as were asked for, and no longer`);
    for (const d of r.sessions) assert.ok(estimateSessionSec(d) <= d.minutes * 66 && d.exercises.length, name);
    assert.ok(!idsIn(r).some((id) => HARD.includes(id)), name);
  }
  // Longer rests leave room for fewer sets, so there's less to even out.
  assert.ok(now < was * (rest ? 0.75 : 1), `${was} muscles short before, ${now} after`);
  }
});

test('putting assisted pull-ups first never leaves a plan with something new to fix', () => {
  let n = 0;
  for (const { st, ctx, name } of plans({ ns: [1, 2, 3, 4, 5], minutes: [30, 45, 60, 90], where: ['gym'] })) {
    // Plans from before led with the pulldown, in up to two workouts.
    const back = (e) => e.muscle === 'back' && e.type === 'compound';
    for (const d of st.routine.sessions.filter((x) => x.exercises.some(back)).slice(0, 2)) {
      const e = d.exercises.find((x) => x.exId === 'lat_pulldown') || d.exercises.find(back);
      const { group, ...lead } = e;
      d.exercises = [{ ...lead, exId: 'lat_pulldown' }, ...d.exercises.filter((x) => x !== e)];
    }
    st.liftGoals = [goal('pullup')];
    const now = { ...ctx, prefs: ctxOf(st).prefs };
    const keys = (r) => problems(r, now).map((p) => p.key);
    const r = applyEdits(st.routine, closerEdits(st.routine, st.liftGoals[0], now), now);
    if (!idsIn(r).includes('assisted_pullup')) continue;
    n++;
    const was = keys(st.routine);
    assert.deepEqual(keys(r).filter((k) => !was.includes(k)), [], name);
    assert.deepEqual(closerEdits(r, st.liftGoals[0], now), [], `${name}: asked once`);
    assert.equal(r.sessions.find((d) => d.exercises.some((e) => e.exId === 'assisted_pullup')).exercises[0].exId, 'assisted_pullup', name);
  }
  assert.ok(n > 100, `${n}`);
});
