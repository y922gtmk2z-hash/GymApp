import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECK_QUIET, madeWell, planCheck, plannedSets, problems, spaced, topUp } from '../js/balance.js';
import { defaults, validate } from '../js/schema.js';
import { LIBRARY, MAIN_MUSCLES } from '../js/data.js';
import { estimateSessionSec, isAvailable } from '../js/engine.js';
import { musclesIn } from '../js/routine.js';
import { addDays } from '../js/util.js';
import { arrange, cardsNow } from '../js/rotation.js';
import { routineOf } from './helpers.js';

const today = '2026-12-24';
const ex = (id) => LIBRARY.find((e) => e.id === id);
const setsOf = (d) => d.exercises.reduce((a, e) => a + e.sets, 0);
const day = (id, xs, o = {}) => {
  const exercises = xs.map(([exId, sets]) => ({ exId, muscle: ex(exId).primary, type: ex(exId).type, sets, repMin: 8, repMax: 12, restSec: 30 }));
  return { id, name: id, muscles: musclesIn(exercises), profileId: 'gym', minutes: 60, tuned: true, exercises, ...o };
};
/** 2 on, 1 off, 2 on, 1 off. */
const stateOf = (days, goals = []) => {
  const st = { ...defaults(), onboarded: true, liftGoals: goals };
  st.settings.restDefaults = { compound: 30, isolation: 30 }; // as the workouts here have
  st.game.goals = [{ from: '2026-01-05', n: 4 }];
  st.routine = { active: true, sessions: days, cards: days.flatMap((d, i) => [{ id: `c${i}`, day: d.id }, ...(i % 2 ? [{ id: `r${i}`, rest: true }] : [])]) };
  return st;
};
const argsOf = (st, o = {}) => ({ st, today, goal: 'general', focus: st.builder.focus, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs: { exclude: [], favourite: [] }, ...o });
const check = (st, o) => planCheck(argsOf(st, o));
const types = (r) => r.fixes.map((p) => p.type);
const goal = (exId, o = {}) => ({ id: exId, exId, kind: 'kg', start: 60, target: 80, from: '2026-11-01', by: '2027-04-01', plan: true, ...o });
const LOPSIDED = () => [
  day('a', [['bench_bb', 4], ['incline_bb', 4], ['bench_db', 4], ['cable_fly', 4], ['pushup', 3], ['ohp_bb', 4], ['lat_raise_db', 4], ['pushdown', 4], ['skull_bb', 4]]),
  day('b', [['row_bb', 3], ['curl_bb', 3], ['lat_pulldown', 3]]),
  day('c', [['squat_bb', 4], ['deadlift', 4], ['leg_press', 4], ['lying_leg_curl', 4], ['leg_ext', 4], ['hip_thrust_bb', 4], ['calf_standing_m', 4]]),
  day('d', [['face_pull', 3], ['plank', 3]]),
];
const spread = (days) => Math.max(...days.map(setsOf)) - Math.min(...days.map(setsOf));
const idsOf = (d) => d.exercises.map((e) => e.exId);

const CHEST = [['bench_bb', 4], ['incline_bb', 4], ['cable_fly', 3], ['pushdown', 3], ['skull_bb', 3]];
const SHOULDERS = [['ohp_bb', 4], ['lat_raise_db', 4], ['face_pull', 3], ['oh_ext_db', 3], ['plank', 3]];
const BACK = [['row_bb', 4], ['lat_pulldown', 4], ['cable_row', 3], ['curl_bb', 3], ['hammer_curl', 3]];
const LEGS = [['squat_bb', 4], ['rdl_bb', 4], ['lying_leg_curl', 3], ['hip_thrust_bb', 3], ['calf_standing_m', 3]];
const order = (r) => r.schedule.after.map((c) => c.day || '-').join(' ');
const linesOf = (r) => r.days.flatMap((d) => d.lines);

test('says nothing about a plan that\'s fine, even if it could be a bit more even', () => {
  const days = [day('chest', CHEST), day('back', BACK), day('legs', LEGS), day('shoulders', SHOULDERS)];
  assert.equal(check(stateOf(days)), null);
  assert.equal(check(stateOf(days, [goal('bench_bb')])), null, 'a goal trained once is trained');
  assert.equal(check({ ...stateOf([]), routine: { active: true, sessions: [] } }), null);
});

test('plans the app makes itself never need fixing', () => {
  for (const style of ['strength', 'muscle', 'general']) for (let n = 1; n <= 6; n++) for (const aim of [2, 3, 4, 5]) {
    const st = { ...stateOf([]), routine: routineOf(n, { goal: style }) };
    st.game.goals = [{ from: '2026-01-05', n: aim }];
    st.routine = madeWell(st.routine, argsOf(st, { goal: style }));
    assert.equal(planCheck(argsOf(st, { goal: style })), null, `${style}, ${n} workouts, ${aim} days`);
  }
});

test('too much one day and too little another: evened out, and most of what was chosen stays', () => {
  const st = stateOf(LOPSIDED());
  const was = JSON.stringify(st);
  const r = check(st);
  assert.equal(JSON.stringify(st), was, 'nothing changes until it\'s used');
  assert.deepEqual([types(r).includes('long'), types(r).includes('thin')], [true, true]);
  assert.ok(spread(r.routine.sessions) <= 12, String(r.routine.sessions.map(setsOf)));
  assert.deepEqual(r.routine.sessions.map((d) => d.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(r.routine.cards, st.routine.cards);
  assert.deepEqual(validate({ ...st, routine: r.routine }), []);
  const now = r.routine.sessions.flatMap(idsOf);
  assert.ok(st.routine.sessions.flatMap(idsOf).filter((id) => now.includes(id)).length >= 18);
  // Every workout it says it fixed did change.
  for (const p of r.fixes.filter((x) => x.day)) assert.ok(r.days.find((d) => d.id === p.day).lines.length);
});

test('muscles worked two days running: workouts change places, and nothing else does', () => {
  const st = stateOf([day('chest', CHEST), day('shoulders', SHOULDERS), day('back', BACK), day('legs', LEGS)]);
  const r = check(st);
  assert.deepEqual(types(r), ['close']);
  assert.deepEqual(r.fixes[0].muscles, ['shoulders', 'triceps']);
  assert.equal(order(r), 'chest back - shoulders legs -');
  assert.equal(r.schedule.moved.length, 1);
  assert.ok(['c1', 'c2'].includes(r.schedule.moved[0]), 'a workout, not the rest day');
  assert.deepEqual(linesOf(r), []);
});

test('when no order helps, a rest day goes between them, as long as the weekly goal still fits', () => {
  const st = stateOf([day('a', [['squat_bb', 4], ['bench_bb', 4], ['row_bb', 4], ['ohp_bb', 3], ['rdl_bb', 4]]), day('b', [['leg_press', 4], ['bench_db', 4], ['cable_row', 4], ['ohp_db', 3], ['lying_leg_curl', 4]])]);
  st.game.goals = [{ from: '2026-01-05', n: 3 }];
  assert.equal(order(check(st)), 'a - b -');
  st.game.goals = [{ from: '2026-01-05', n: 4 }];
  assert.ok(!check(st)?.schedule.changed);
});

test('adds a workout for what nothing in the plan suits, a goal included, and leaves the others alone', () => {
  const st = stateOf([day('chest', CHEST), day('back', BACK), day('shoulders', SHOULDERS)], [goal('squat_bb')]);
  const r = check(st);
  assert.deepEqual(types(r).slice(0, 2), ['goal', 'missing']);
  assert.equal(r.routine.sessions.length, 4);
  const added = r.days.find((d) => !d.before);
  assert.deepEqual(added.after.muscles, ['quads', 'hamstrings', 'glutes', 'calves']);
  assert.equal(added.after.exercises[0].exId, 'squat_bb');
  assert.ok(setsOf(added.after) <= 21, 'about the size of the others');
  assert.deepEqual(r.goals[0].days, [added.id]);
  assert.ok(r.days.every((d) => !d.before || !d.lines.length));
  assert.deepEqual(validate({ ...st, routine: r.routine }), []);
  // Not for muscles somebody wants little of.
  const few = stateOf([day('chest', CHEST), day('back', BACK), day('shoulders', SHOULDERS)]);
  few.builder.focus = { quads: 'minimal', hamstrings: 'minimal', glutes: 'minimal', calves: 'minimal' };
  assert.ok(!check(few) || check(few).routine.sessions.length === 3);
});

test('goals: one that isn\'t trained is put in, first and in reps that suit it', () => {
  const st = stateOf([day('chest', CHEST), day('back', BACK), day('legs', LEGS), day('shoulders', SHOULDERS)], [goal('deadlift')]);
  const r = check(st);
  assert.equal(r.fixes[0].type, 'goal');
  const [on] = r.goals[0].days;
  const [e] = r.routine.sessions.find((d) => d.id === on).exercises;
  assert.deepEqual([e.exId, e.repMin, e.repMax], ['deadlift', 3, 6]);
  // Nothing at 0 is asked for: its stand-in is what counts.
  const zero = check(stateOf(LOPSIDED(), [goal('pullup', { kind: 'reps', start: 0, target: 5 })]));
  assert.equal(zero.goals[0].exId, 'lat_pulldown');
  assert.ok(zero.routine.sessions.every((d) => !idsOf(d).some((id) => ['pullup', 'chinup'].includes(id))));
  // One whose lift is resting waits.
  assert.deepEqual(check(stateOf(LOPSIDED(), [goal('bench_bb')]), { prefs: { exclude: ['bench_bb'], favourite: [] } }).goals, []);
});

test('what a trial is watching stays, and what\'s ruled out isn\'t added', () => {
  const st = stateOf(LOPSIDED());
  st.coach.trials = [{ id: 't', since: today, weeks: 4, watch: ['incline_bb'], before: {}, undo: [] }];
  assert.ok(idsOf(check(st).routine.sessions[0]).includes('incline_bb'));
  const added = (r) => linesOf(r).filter((l) => l.type === 'in').map((l) => l.exId);
  const [one] = added(check(stateOf(LOPSIDED())));
  assert.ok(one);
  assert.ok(!added(check(stateOf(LOPSIDED()), { prefs: { exclude: [one], favourite: [] } })).includes(one));
});

test('put off, it\'s quiet for 4 weeks, unless something else comes up', () => {
  const st = stateOf([day('chest', CHEST), day('shoulders', SHOULDERS), day('back', BACK), day('legs', LEGS)]);
  st.dismissed = { 'balance:close:chest:shoulders': today };
  assert.equal(check(st), null);
  assert.ok(check(st, { today: addDays(today, CHECK_QUIET) }));
  st.routine.sessions[3] = day('legs', LEGS.slice(0, 2));
  assert.ok(types(check(st)).includes('thin'));
});

test('taking a new schedule keeps what\'s been done, and is settled once taken', () => {
  const st = stateOf([day('chest', CHEST), day('shoulders', SHOULDERS), day('back', BACK), day('legs', LEGS)]);
  st.routine.from = { date: '2026-12-22', at: 1, had: [], rested: [] };
  st.workouts = [{ id: 'w', date: '2026-12-23', endedAt: 20, cardio: [], prs: [], exercises: CHEST.map(([exId, n]) => ({ exId, sets: Array.from({ length: n }, () => ({ kg: 20, reps: 8, done: true })) })) }];
  const r = check(st);
  const next = { ...st, routine: arrange(st, r.schedule.after, { date: today, at: 30 }, { sessions: r.routine.sessions }) };
  assert.notEqual(r.schedule.after.find((c) => c.day).day, 'chest', 'not again straight after yesterday');
  assert.deepEqual(cardsNow(next, today), r.schedule.after);
  assert.equal(check(next), null);
});

test('whatever the plan: it fits the time and the equipment, nothing\'s in twice, and one fix is enough', () => {
  let seed = 11;
  const rnd = (n) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  const themes = [['chest', 'triceps'], ['back', 'biceps'], ['quads', 'hamstrings', 'glutes', 'calves'], ['shoulders', 'core'], ['chest', 'back']];
  for (let k = 0; k < 25; k++) {
    const profileId = k % 5 ? 'gym' : 'home';
    const profile = defaults().profiles.find((p) => p.id === profileId);
    const days = Array.from({ length: 2 + rnd(3) }, (_, i) => {
      const theme = themes[rnd(themes.length)];
      const pool = LIBRARY.filter((e) => theme.includes(e.primary) && isAvailable(e, profile));
      const ids = [...new Set(Array.from({ length: 1 + rnd(9) }, () => pool[rnd(pool.length)].id))];
      return day(`d${i}`, ids.map((id) => [id, 2 + rnd(4)]), { profileId, minutes: k % 2 ? 45 : 60 });
    });
    const st = stateOf(days, k % 3 ? [goal(['bench_bb', 'squat_bb'][k % 2])] : []);
    const r = check(st);
    if (!r) continue;
    for (const d of r.routine.sessions) {
      const was = days.find((x) => x.id === d.id);
      assert.ok(estimateSessionSec(d) <= Math.max(d.minutes * 66, was ? estimateSessionSec(was) : 0), `${k}: too long`);
      assert.equal(new Set(idsOf(d)).size, d.exercises.length);
      for (const e of d.exercises) assert.ok((was && idsOf(was).includes(e.exId)) || isAvailable(ex(e.exId), profile));
    }
    assert.ok(problems({ ...r.routine, cards: r.schedule.after }, argsOf(st)).length < problems({ ...st.routine, cards: r.schedule.before }, argsOf(st)).length, `${k}`);
    assert.equal(check({ ...st, routine: r.routine }), null, `${k}: asked again`);
  }
});

const top = (st, o) => topUp(argsOf(st, o));
const estOk = (r) => r.days.every((d) => !d.lines.length || estimateSessionSec(d.after) <= d.after.minutes * 60);
/** Little for legs and core, plenty for everything else. */
const SHORT_LEGS = (o) => [
  day('a', [['bench_bb', 4], ['incline_bb', 4], ['cable_fly', 3], ['ohp_bb', 3], ['pushdown', 3]], o),
  day('b', [['row_bb', 4], ['lat_pulldown', 4], ['curl_bb', 3], ['hammer_curl', 3], ['rdl_bb', 4]], o),
  day('c', [['leg_press', 4], ['lying_leg_curl', 4], ['hip_thrust_bb', 3], ['calf_standing_m', 4], ['plank', 4]], o),
  day('d', [['bench_db', 4], ['ohp_db', 4], ['lat_raise_db', 4], ['cable_row', 3], ['skull_bb', 3]], o),
];

test('muscles that help count for half towards the week', () => {
  const st = stateOf([day('a', [['bench_bb', 4]]), day('b', [['pushdown', 3]])]);
  st.game.goals = [{ from: '2026-01-05', n: 2 }];
  const got = plannedSets(st.routine, argsOf(st));
  assert.deepEqual([got.chest, got.triceps, got.back], [4, 5, 0]);
});

test('muscles under target are brought up to it, and nothing comes out', () => {
  for (const minutes of [30, 45, 60]) {
    const st = stateOf(SHORT_LEGS({ minutes }), [goal('bench_bb')]);
    const args = argsOf(st, { goal: 'muscle' });
    const r = topUp(args);
    assert.deepEqual(r.short, ['quads', 'glutes', 'calves', 'core']);
    assert.deepEqual(r.left, [], `${minutes} min`);
    for (const m of MAIN_MUSCLES) assert.ok(r.after[m] >= 8, `${m}: ${r.after[m]}`);
    assert.ok(linesOf(r).every((l) => ['in', 'sets'].includes(l.type)));
    assert.ok(estOk(r), 'fits the time it says');
    assert.ok(!idsOf(r.routine.sessions[1]).some((id) => ex(id).primary === 'quads'), 'no squats on a back day');
    assert.equal(r.routine.sessions[0].exercises[0].sets, 4, 'the goal lift is left alone');
    const after = { ...st, routine: r.routine };
    assert.equal(topUp({ ...args, st: after }), null, 'once is enough');
    assert.equal(planCheck({ ...args, st: after }), null, 'and it never makes a plan that needs a tweak');
    assert.deepEqual(validate(after), validate(st));
  }
});

test('a plan on target has nothing to top up, and one that can\'t get there says what\'s left', () => {
  assert.equal(top(stateOf([])), null);
  const st = stateOf(SHORT_LEGS(), []);
  st.game.goals = [{ from: '2026-01-05', n: 2 }];
  const r = top(st, { goal: 'muscle' });
  assert.ok(r.left.length && r.left.every((m) => r.short.includes(m) && r.after[m] >= r.before[m]));
  assert.equal(topUp(argsOf({ ...st, routine: topUp(argsOf(st)).routine }))?.days.some((d) => d.lines.length) || false, false, 'asked again, it has no more to offer');
});

test('ready-made plans can always be brought closer', () => {
  for (const style of ['strength', 'muscle', 'general']) for (const n of [3, 4]) {
    const st = { ...stateOf([]), routine: routineOf(n, { goal: style }) };
    st.game.goals = [{ from: '2026-01-05', n }];
    const r = top(st, { goal: style });
    if (r) assert.deepEqual(r.left, [], `${style} ${n}`);
  }
});

test('a workout is never left too long to fill a muscle that\'s a little short', () => {
  let long = 0;
  for (const goal of ['strength', 'muscle', 'general']) for (const n of [2, 3, 4]) for (const minutes of [30, 45, 60]) for (const sec of [30, 60, 90, 120, 180]) {
    const st = { ...defaults(), onboarded: true, routine: routineOf(n, { goal, minutes }) };
    st.game.goals = [{ from: '2026-01-05', n }];
    for (const d of st.routine.sessions) for (const e of d.exercises) e.restSec = sec;
    const args = argsOf(st, { goal });
    if (!problems(st.routine, args).some((p) => p.type === 'long')) continue;
    long++;
    const r = planCheck(args);
    const name = `${goal} ${n}x${minutes} at ${sec}s`;
    assert.ok(r, name);
    const still = problems(r.routine, args).filter((p) => p.type === 'long').map((p) => p.day);
    assert.deepEqual(r.left.filter((p) => p.type === 'long').map((p) => p.day), still, `${name}: what isn't fixed is said`);
    assert.deepEqual(still, [], name);
  }
  assert.ok(long > 10, 'there was something to fix');
});
