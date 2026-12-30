import { test } from 'node:test';
import assert from 'node:assert/strict';
import { madeWell, planCheck, problems } from '../js/balance.js';
import { defaults, HEAVY_REST } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { estimateSessionSec, goesWith, mostSets, swapFor } from '../js/engine.js';
import { fillDay, newDay, templates } from '../js/routine.js';
import { moveToPlace } from '../js/place.js';
import { nextFor } from '../js/steps.js';
import { quietIds } from '../js/ideas.js';
import { readyMade } from '../js/quick.js';
import { epley } from '../js/stats.js';
import { loadKind } from '../js/units.js';
import { cardsOf } from '../js/schedule.js';
import { routineOf } from './helpers.js';

const today = '2026-12-30';
const ex = (id) => LIBRARY.find((e) => e.id === id);
const setsOf = (d) => d.exercises.reduce((a, e) => a + e.sets, 0);
const quiet = quietIds(defaults());
const prefs = { exclude: quiet, favourite: [], quiet };
const argsOf = (st, goal = 'general') => ({ st, today, goal, focus: {}, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs, pace: null });
const bars = (d) => d.exercises.map((e) => ex(e.exId)).filter((e) => e.type === 'compound' && loadKind(e) === 'barbell');
const kinds = (d) => d.exercises.reduce((o, e) => { const x = ex(e.exId); if (x.type === 'compound') o[x.pattern] = (o[x.pattern] || 0) + 1; return o; }, {});

test('no new plan is too much: a sensible number of sets, no pile of one movement, no day of nothing but barbells', () => {
  for (const goal of ['general', 'muscle', 'strength']) for (const n of [1, 2, 3, 4, 5]) for (const minutes of [30, 45, 60]) {
    const st = defaults();
    st.game.goals = [{ from: '2026-12-28', n: 3 }];
    const r = madeWell(routineOf(n, { goal, minutes, prefs, focus: {} }), argsOf(st, goal));
    for (const d of r.sessions) {
      const at = `${goal} ${n} ${minutes} ${d.name}`;
      assert.ok(setsOf(d) <= mostSets(minutes) + 2, `${at}: ${setsOf(d)} sets`);
      assert.ok(estimateSessionSec(d, null) <= minutes * 60 * 1.1, at);
      assert.ok(bars(d).length <= 3, `${at}: ${bars(d).map((e) => e.id)}`);
      assert.ok(Object.values(kinds(d)).every((k) => k <= 2), `${at}: ${JSON.stringify(kinds(d))}`);
      const ids = d.exercises.map((e) => e.exId);
      assert.ok(!(ids.includes('deadlift') && (ids.includes('squat_bb') || ids.includes('front_squat'))), at);
    }
  }
});

test('squats and deadlifts don\'t go together, and nor do three presses', () => {
  assert.equal(goesWith(ex('deadlift'), [ex('squat_bb')]), false);
  assert.equal(goesWith(ex('squat_bb'), [ex('deadlift')]), false);
  assert.equal(goesWith(ex('rdl_db'), [ex('squat_bb')]), true);
  assert.equal(goesWith(ex('hip_thrust_bb'), [ex('squat_bb'), ex('rdl_bb')]), false);
  assert.equal(goesWith(ex('diamond_pushup'), [ex('bench_bb'), ex('incline_bb')]), false);
  assert.equal(goesWith(ex('cable_fly'), [ex('bench_bb'), ex('incline_bb')]), true);
});

test('a quick legs workout is one big squat, not three heavy lifts', () => {
  const st = defaults();
  const legs = readyMade({ goals: [], workouts: [], library: LIBRARY, equipment: st.profiles[0].equipment, settings: st.settings, prefs, today }).find((x) => x.key === 'legs');
  if (legs) assert.ok(bars(legs.session).length <= 2 && legs.session.exercises.some((e) => e.muscle === 'calves'));
});

test('full-body workouts have a rest day between them', () => {
  for (const n of [2, 3, 4]) {
    const st = defaults();
    st.game.goals = [{ from: '2026-12-28', n: 3 }];
    const t = templates(n).find((x) => x.label === 'Full body');
    const sessions = [];
    t.days.forEach((muscles, i) => sessions.push({ ...fillDay(newDay({ muscles, profileId: 'gym', minutes: 60 }), sessions, argsOf(st)).day, id: `d${i}` }));
    const r = madeWell({ active: true, sessions }, argsOf(st));
    const cards = cardsOf(r);
    cards.forEach((c, i) => assert.ok(!(c.day && cards[(i + 1) % cards.length].day), `${n}: ${cards.map((x) => (x.day ? 'W' : 'r')).join('')}`));
    assert.equal(planCheck({ ...argsOf(st), st: { ...st, routine: r } }), null);
    const together = { ...r, cards: [...cards.filter((c) => c.day), ...cards.filter((c) => c.rest)] };
    assert.ok(problems(together, { ...argsOf(st), st: { ...st, routine: together } }).some((p) => p.type === 'close'), 'and it says so when they don\'t');
  }
});

test('a chest day at home is a few kinds of push-up at most, and shorter', () => {
  const st = defaults();
  const day = { ...fillDay(newDay({ muscles: ['chest', 'triceps'], profileId: 'gym', minutes: 60 }), [], argsOf(st)).day, kind: 'lift', cardio: [] };
  const r = moveToPlace(day, 'home', [], { ...argsOf(st), resting: [] });
  assert.ok(r.session.exercises.length >= 2 && r.session.exercises.length <= 4, r.session.exercises.map((e) => e.exId).join());
  assert.ok(setsOf(r.session) <= 14 && setsOf(r.session) >= 9, String(setsOf(r.session)));
  assert.ok((kinds(r.session).h_push || 0) <= 2);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(moveToPlace(r.session, 'gym', [], { ...argsOf(st), resting: [] }).session.exercises, day.exercises, 'and straight back again');
});

test('a swap brings its own reps and rest, unless they\'d be the same', () => {
  const { settings } = defaults();
  const old = { exId: 'bench_bb', repMin: 8, repMax: 12, restSec: 90 };
  assert.deepEqual(swapFor(old, ex('bench_bb'), ex('cable_fly'), 'general', settings), { repMin: 10, repMax: 15, restSec: 60 });
  assert.deepEqual(swapFor({ ...old, repMin: 5, repMax: 8, restSec: 150 }, ex('bench_bb'), ex('bench_db'), 'general', settings), { repMin: 5, repMax: 8, restSec: 150 }, 'what was changed by hand stays');
  assert.equal(swapFor({ ...old, restSec: 45 }, ex('bench_bb'), ex('cable_fly'), 'general', settings).restSec, 45, 'a short rest for a quick workout too');
  assert.equal(swapFor(old, ex('bench_bb'), ex('pushup'), 'strength', settings).repMax, 12);
  assert.equal(HEAVY_REST.compound, 180);
});

test('a lift with a goal starts from what someone said they can do, and only that lift', () => {
  const st = defaults();
  st.liftGoals = [{ id: 'g', exId: 'bench_bb', kind: 'kg', start: epley(55, 8), target: 80, from: today, by: '2027-06-01', plan: true }];
  const planned = { sets: 3, repMin: 8, repMax: 12 };
  const first = nextFor(st, ex('bench_bb'), planned, { today });
  assert.equal(first.reason, 'told');
  assert.ok(first.kg >= 45 && first.kg <= 50, String(first.kg));
  assert.deepEqual(first.reps, [8, 8, 8]);
  assert.equal(nextFor(st, ex('cgbp'), planned, { today }), null, 'never a guess for another');
  st.workouts = [{ id: 'w', date: '2026-12-28', endedAt: 1, prs: [], cardio: [], exercises: [{ exId: 'bench_bb', repMin: 8, repMax: 12, sets: [40, 40, 40].map((kg) => ({ kg, reps: 9, done: true, warmup: false })) }] }];
  assert.equal(nextFor(st, ex('bench_bb'), planned, { today }).kg, 40, 'what was really lifted comes first');
});
