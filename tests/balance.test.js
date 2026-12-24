import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balancePlan } from '../js/balance.js';
import { defaults, validate } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { estimateSessionSec, isAvailable } from '../js/engine.js';
import { musclesIn } from '../js/routine.js';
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
  st.game.goals = [{ from: '2026-01-05', n: 4 }];
  st.routine = { active: true, sessions: days, cards: days.flatMap((d, i) => [{ id: `c${i}`, day: d.id }, ...(i % 2 ? [{ id: `r${i}`, rest: true }] : [])]) };
  return st;
};
const balance = (st, o = {}) => balancePlan({ st, today, goal: 'general', focus: st.builder.focus, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs: { exclude: [], favourite: [] }, ...o });
const goal = (exId, o = {}) => ({ id: exId, exId, kind: 'kg', start: 60, target: 80, from: '2026-11-01', by: '2027-04-01', plan: true, ...o });
const LOPSIDED = () => [
  day('a', [['bench_bb', 4], ['incline_bb', 4], ['bench_db', 4], ['cable_fly', 4], ['pushup', 3], ['ohp_bb', 4], ['lat_raise_db', 4], ['pushdown', 4], ['skull_bb', 4]]),
  day('b', [['row_bb', 3], ['curl_bb', 3], ['lat_pulldown', 3]]),
  day('c', [['squat_bb', 4], ['deadlift', 4], ['leg_press', 4], ['lying_leg_curl', 4], ['leg_ext', 4], ['hip_thrust_bb', 4], ['calf_standing_m', 4]]),
  day('d', [['face_pull', 3], ['plank', 3]]),
];
const spread = (days) => Math.max(...days.map(setsOf)) - Math.min(...days.map(setsOf));
const idsOf = (d) => d.exercises.map((e) => e.exId);

test('evens out a lopsided plan, and keeps its order, rest days and most of what was chosen', () => {
  const st = stateOf(LOPSIDED());
  const was = JSON.stringify(st);
  const r = balance(st);
  assert.equal(JSON.stringify(st), was, 'nothing changes until it\'s used');
  assert.ok(r.changed);
  assert.equal(spread(st.routine.sessions), 29);
  assert.ok(spread(r.routine.sessions) <= 8, String(r.routine.sessions.map(setsOf)));
  assert.deepEqual(r.routine.sessions.map((d) => d.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(r.routine.cards, st.routine.cards);
  assert.deepEqual(validate({ ...st, routine: r.routine }), []);
  const now = r.routine.sessions.flatMap(idsOf);
  const kept = st.routine.sessions.flatMap(idsOf).filter((id) => now.includes(id));
  assert.ok(kept.length >= 18, `${kept.length} of 21 stay`);
  assert.deepEqual(r.short, []);
});

test('moves an exercise to the workout it belongs in, and says so in both', () => {
  const r = balance(stateOf(LOPSIDED()));
  const lines = (id) => r.days.find((d) => d.id === id).lines;
  assert.ok(lines('a').some((l) => l.type === 'to' && l.exId === 'ohp_bb' && l.day === 'd'));
  assert.ok(lines('d').some((l) => l.type === 'from' && l.exId === 'ohp_bb' && l.day === 'a'));
  // Each workout still trains what it did, and nothing that doesn't go with it.
  assert.deepEqual(r.routine.sessions.map((d) => d.muscles), [['chest', 'triceps'], ['back', 'biceps'], ['quads', 'hamstrings', 'glutes', 'calves'], ['shoulders', 'core']]);
});

test('a plan that\'s fine is left alone, and asking twice gives the same answer', () => {
  const fine = { ...stateOf([]), routine: routineOf(4, { goal: 'general' }) };
  assert.equal(balance(fine).changed, false);
  for (const goals of [[], [goal('bench_bb')], [goal('bench_bb'), goal('squat_bb'), goal('deadlift')]]) {
    const st = stateOf(LOPSIDED(), goals);
    const r = balance(st);
    assert.equal(balance({ ...st, routine: r.routine }).changed, false);
  }
});

test('goals are trained: twice each time round, days apart, first, and in reps that suit them', () => {
  const st = stateOf(LOPSIDED(), [goal('bench_bb')]);
  const r = balance(st);
  assert.deepEqual(r.goals.map((g) => [g.exId, g.days]), [['bench_bb', ['a', 'd']]], 'a rest day between the two');
  for (const id of ['a', 'd']) {
    const [e] = r.routine.sessions.find((d) => d.id === id).exercises;
    assert.deepEqual([e.exId, e.repMin, e.repMax], ['bench_bb', 3, 6]);
  }
  assert.ok(r.routine.sessions[0].exercises[0].sets >= 4, 'never less of it than there was');
  // One that isn't in the plan at all.
  const missing = balance(stateOf(LOPSIDED(), [goal('ohp_db')]));
  assert.ok(missing.goals[0].days.includes('d'));
  // Two for the legs don't end up on a back day because of each other.
  const legs = balance(stateOf(LOPSIDED(), [goal('deadlift'), goal('squat_bb')]));
  assert.deepEqual(legs.goals.map((g) => g.days), [['b', 'c'], ['c']]);
});

test('a goal still at 0 gets its stand-in, and nothing asks for a pull-up nobody can do', () => {
  const st = stateOf(LOPSIDED(), [goal('pullup', { kind: 'reps', start: 0, target: 5 })]);
  const r = balance(st);
  assert.equal(r.goals[0].exId, 'lat_pulldown');
  assert.equal(r.routine.sessions[1].exercises[0].exId, 'lat_pulldown');
  assert.ok(![r, balance(stateOf(LOPSIDED()))].some((x) => x.routine.sessions.some((d) => idsOf(d).some((id) => ['pullup', 'chinup'].includes(id)))));
});

test('what a trial is watching stays, and so does anything ruled out or resting stay out', () => {
  const st = stateOf(LOPSIDED());
  st.coach.trials = [{ id: 't', since: today, weeks: 4, watch: ['incline_bb'], before: {}, undo: [] }];
  assert.ok(idsOf(balance(st).routine.sessions[0]).includes('incline_bb'));
  const added = (r) => r.days.flatMap((d) => d.lines.filter((l) => l.type === 'in').map((l) => l.exId));
  const [one] = added(balance(stateOf(LOPSIDED())));
  assert.ok(one);
  assert.ok(!added(balance(stateOf(LOPSIDED()), { prefs: { exclude: [one], favourite: [] } })).includes(one));
  assert.deepEqual(balance(stateOf(LOPSIDED(), [goal('bench_bb')]), { prefs: { exclude: ['bench_bb'], favourite: [] } }).goals, [], 'a goal whose lift is resting waits');
});

test('says what no workout can cover', () => {
  const st = stateOf([day('a', [['bench_bb', 4], ['pushdown', 4], ['cable_fly', 4]]), day('b', [['row_bb', 4], ['curl_bb', 4], ['cable_row', 4]])]);
  assert.deepEqual(balance(st).short, ['quads', 'hamstrings', 'glutes', 'calves']);
});

test('names people typed stay, and others follow the muscles', () => {
  const days = LOPSIDED();
  days[3] = { ...days[3], name: 'Friday pump', named: true };
  const r = balance(stateOf(days, [goal('bench_bb')]));
  assert.equal(r.routine.sessions[3].name, 'Friday pump');
  assert.equal(r.routine.sessions[1].name, 'Back & biceps');
});

test('whatever the plan, it fits the time and the equipment, and nothing\'s in a workout twice', () => {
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
    const r = balance(st);
    for (const d of r.routine.sessions) {
      assert.ok(estimateSessionSec(d) <= d.minutes * 60, `${k}: too long`);
      assert.equal(new Set(idsOf(d)).size, d.exercises.length);
      const was = days.find((x) => x.id === d.id);
      for (const e of d.exercises) assert.ok(idsOf(was).includes(e.exId) || isAvailable(ex(e.exId), profile));
    }
    assert.ok(spread(r.routine.sessions) <= Math.max(12, spread(days)), `${k}: ${r.routine.sessions.map(setsOf)}`);
  }
});
