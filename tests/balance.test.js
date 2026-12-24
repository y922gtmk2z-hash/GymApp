import { test } from 'node:test';
import assert from 'node:assert/strict';
import { balancePlan } from '../js/balance.js';
import { defaults, validate } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { estimateSessionSec, isAvailable } from '../js/engine.js';
import { musclesIn } from '../js/routine.js';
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

test('evens out a lopsided plan, and keeps its order and rest days when they work, and most of what was chosen', () => {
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

const CHEST = [['bench_bb', 4], ['incline_bb', 4], ['cable_fly', 3], ['pushdown', 3], ['skull_bb', 3]];
const SHOULDERS = [['ohp_bb', 4], ['lat_raise_db', 4], ['face_pull', 3], ['oh_ext_db', 3], ['plank', 3]];
const BACK = [['row_bb', 4], ['lat_pulldown', 4], ['cable_row', 3], ['curl_bb', 3], ['hammer_curl', 3]];
const LEGS = [['squat_bb', 4], ['rdl_bb', 4], ['lying_leg_curl', 3], ['hip_thrust_bb', 3], ['calf_standing_m', 3]];
const order = (r) => r.schedule.after.map((c) => c.day || '-').join(' ');

test('muscles worked two days running: workouts change places, and the rest days stay put', () => {
  const st = stateOf([day('chest', CHEST), day('shoulders', SHOULDERS), day('back', BACK), day('legs', LEGS)]);
  const r = balance(st);
  assert.equal(order(r), 'chest back - shoulders legs -');
  assert.ok(r.schedule.changed);
  assert.deepEqual(r.schedule.fixed.map((c) => [c.a, c.b, c.muscles]), [['chest', 'shoulders', ['shoulders', 'triceps']]]);
  assert.deepEqual(r.schedule.left, []);
  assert.equal(r.schedule.moved.length, 1);
  assert.ok(['c1', 'c2'].includes(r.schedule.moved[0]), 'a workout, not the rest day');
  // Asked to leave it, it does, and still says so.
  const kept = balance(st, { keep: true });
  assert.equal(order(kept), 'chest shoulders - back legs -');
  assert.equal(kept.schedule.changed, false);
  assert.deepEqual(kept.schedule.left.map((c) => [c.a, c.b]), [['chest', 'shoulders']]);
  // Nothing wrong with the order: it isn't touched.
  assert.equal(balance(stateOf([day('chest', CHEST), day('back', BACK), day('legs', LEGS), day('shoulders', SHOULDERS)])).schedule.changed, false);
});

test('when no order helps, a rest day goes between them, as long as the weekly goal still fits', () => {
  const st = stateOf([day('a', [['squat_bb', 4], ['bench_bb', 4], ['row_bb', 4], ['ohp_bb', 3], ['rdl_bb', 4]]), day('b', [['leg_press', 4], ['bench_db', 4], ['cable_row', 4], ['ohp_db', 3], ['lying_leg_curl', 4]])]);
  st.game.goals = [{ from: '2026-01-05', n: 3 }];
  assert.equal(order(balance(st)), 'a - b -');
  st.game.goals = [{ from: '2026-01-05', n: 4 }];
  const r = balance(st);
  assert.equal(order(r), 'a b -');
  assert.equal(r.schedule.left.length, 1, 'said instead');
});

test('adds a workout for what nothing in the plan suits, a goal included', () => {
  const st = stateOf([day('chest', CHEST), day('back', BACK), day('shoulders', SHOULDERS)], [goal('squat_bb')]);
  const r = balance(st);
  assert.equal(r.routine.sessions.length, 4);
  const added = r.days.find((d) => !d.before);
  assert.deepEqual(added.after.muscles, ['quads', 'hamstrings', 'glutes', 'calves']);
  assert.equal(added.after.exercises[0].exId, 'squat_bb');
  assert.deepEqual(r.goals[0].days, [added.id]);
  assert.deepEqual(r.short, []);
  assert.deepEqual(validate({ ...st, routine: r.routine }), []);
  assert.equal(balance({ ...st, routine: r.routine }).changed, false);
  // Muscles somebody wants little of don't get one, and nor does a schedule that's to stay as it is.
  const few = stateOf([day('chest', CHEST), day('back', BACK), day('shoulders', SHOULDERS)]);
  few.builder.focus = { quads: 'minimal', hamstrings: 'minimal', glutes: 'minimal', calves: 'minimal' };
  assert.equal(balance(few).routine.sessions.length, 3);
  const kept = balance(st, { keep: true });
  assert.equal(kept.routine.sessions.length, 3);
  assert.ok(kept.short.includes('hamstrings'));
});

test('taking a new schedule keeps what\'s been done, and is settled once taken', () => {
  const st = stateOf([day('chest', CHEST), day('shoulders', SHOULDERS), day('back', BACK), day('legs', LEGS)]);
  st.routine.from = { date: '2026-12-22', at: 1, had: [], rested: [] };
  st.workouts = [{ id: 'w', date: '2026-12-23', endedAt: 20, cardio: [], prs: [], exercises: CHEST.map(([exId, n]) => ({ exId, sets: Array.from({ length: n }, () => ({ kg: 20, reps: 8, done: true })) })) }];
  const r = balance(st);
  const next = { ...st, routine: arrange(st, r.schedule.after, { date: today, at: 30 }, { sessions: r.routine.sessions }) };
  assert.notEqual(r.schedule.after.find((c) => c.day).day, 'chest', 'not again straight after yesterday');
  assert.deepEqual(cardsNow(next, today), r.schedule.after);
  assert.deepEqual(next.routine.sessions.map((d) => d.id).sort(), ['back', 'chest', 'legs', 'shoulders']);
  assert.equal(balance(next).changed, false);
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
      for (const e of d.exercises) assert.ok((was && idsOf(was).includes(e.exId)) || isAvailable(ex(e.exId), profile));
    }
    assert.ok(spread(r.routine.sessions) <= Math.max(12, spread(days)), `${k}: ${r.routine.sessions.map(setsOf)}`);
  }
});
