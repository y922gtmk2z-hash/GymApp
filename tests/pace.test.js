// How long workouts really take: learned from the last few, and used wherever a time is shown or filled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateSessionSec, paceOf, shortenSession } from '../js/engine.js';
import { madeWell, planCheck, problems, topUp } from '../js/balance.js';
import { buildQuick, readyMade } from '../js/quick.js';
import { defaults } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { addDays } from '../js/util.js';
import { routineOf } from './helpers.js';

const today = '2026-12-24';
const plan = [['bench_bb', 4], ['row_bb', 4], ['squat_bb', 3], ['curl_bb', 3]];
/** A workout that took `slow` seconds a set more than the standard time. */
const did = (ago, slow, { rest = 30, sets = plan, ...o } = {}) => {
  const exercises = sets.map(([exId, n]) => ({ exId, restSec: rest, repMin: 6, repMax: 10, sets: Array.from({ length: n }, () => ({ kg: 40, reps: 8, done: true, warmup: false })) }));
  const n = sets.reduce((a, [, k]) => a + k, 0);
  const usual = estimateSessionSec({ exercises: exercises.map((e) => ({ ...e, sets: e.sets.length })) });
  return { id: `w${ago}`, date: addDays(today, -ago), endedAt: 1, durationSec: usual + slow * n, cardio: [], prs: [], exercises, ...o };
};

test('three workouts are enough to learn a pace, by the set', () => {
  assert.equal(paceOf([]), null);
  assert.equal(paceOf([did(1, 30), did(3, 30)]), null);
  assert.equal(paceOf([did(1, 30), did(3, 30), did(5, 30)]), 30);
  assert.equal(paceOf([did(1, -15), did(3, -15), did(5, -15)]), -15, 'quicker than usual counts too');
  assert.equal(paceOf([did(1, 30, { rest: 90 }), did(3, 30, { rest: 30 }), did(5, 30, { sets: plan.slice(0, 2) })]), 30, 'whatever the rests and the length');
  const s = { exercises: [{ sets: 3, restSec: 30 }, { sets: 2, restSec: 30 }] };
  assert.equal(estimateSessionSec(s, 30) - estimateSessionSec(s), 150);
  assert.equal(estimateSessionSec(s, null), estimateSessionSec(s));
});

test('one odd day, or one that says nothing about pace, changes nothing', () => {
  const usual = [did(2, 30), did(4, 30), did(6, 30), did(8, 30)];
  for (const [what, w] of Object.entries({
    'much slower': did(1, 70), 'left open': did(1, 0, { durationSec: 9 * 3600 }), 'logged all at once': did(1, 0, { durationSec: 60 }),
    'added afterwards': did(1, 0, { durationSec: null }), quick: did(1, 90, { extra: true }), 'a few sets': did(1, 90, { sets: [['bench_bb', 4]] }),
    'only cardio': { ...did(1, 0), exercises: [], cardio: [{ activityId: 'run', minutes: 30 }] },
  })) assert.equal(paceOf([...usual, w]), 30, what);
  const cardio = did(1, 30, { cardio: [{ activityId: 'run', minutes: 20 }] });
  assert.equal(paceOf([{ ...cardio, durationSec: cardio.durationSec + 1200 }, did(3, 30), did(5, 30)]), 30, 'cardio isn\'t sets');
  assert.equal(paceOf([...Array.from({ length: 8 }, (_, i) => did(i, 10)), ...Array.from({ length: 20 }, (_, i) => did(20 + i, 60))]), 10, 'the last few, not long ago');
});

test('a time you pick is what it takes', () => {
  const day = { ...routineOf(3, { goal: 'muscle' }).sessions[0], cardio: [] };
  const args = { muscles: ['chest', 'back'], equipment: defaults().profiles[0].equipment, goal: 'general', library: LIBRARY };
  for (const pace of [-20, 0, 25, 60]) {
    for (const m of [15, 20, 30, 45]) {
      assert.ok(estimateSessionSec(shortenSession(day, m, {}, pace), pace) <= m * 60, `shorten ${m} ${pace}`);
      const { session } = buildQuick({ ...args, minutes: m, pace });
      assert.ok(session.exercises.length && estimateSessionSec(session, pace) <= m * 60, `quick ${m} ${pace}`);
    }
    for (const x of readyMade({ workouts: [], library: LIBRARY, equipment: args.equipment, today, pace })) assert.equal(x.session.exercises.length, 3, 'still three exercises');
  }
});

const stateOf = (routine) => ({ ...defaults(), workouts: [], routine, game: { ...defaults().game, goals: [{ from: '2026-01-05', n: 3 }] } });
const argsOf = (st, goal, pace) => ({ st, today, goal, focus: st.builder.focus, supersets: false, library: LIBRARY, profiles: st.profiles, settings: st.settings, prefs: { exclude: [], favourite: [] }, pace });

test('a new plan fits the time at your pace, and needs no fixing', () => {
  for (const goal of ['general', 'muscle', 'strength']) for (const minutes of [45, 60]) for (const pace of [-25, 40]) {
    const st = stateOf(routineOf(3, { goal, minutes, pace }));
    const args = argsOf(st, goal, pace);
    const routine = madeWell(st.routine, args);
    for (const d of routine.sessions) assert.ok(estimateSessionSec(d, pace) <= minutes * 60, `${goal} ${minutes} ${pace}: ${estimateSessionSec(d, pace) / 60}`);
    assert.equal(planCheck({ ...args, st: { ...st, routine } }), null, `${goal} ${minutes} ${pace}`);
  }
});

test('learning a pace never makes the plan one that needs a tweak, and there\'s still a way to reach the targets', () => {
  const st = stateOf(routineOf(3, { goal: 'muscle', minutes: 45 }));
  const keys = (pace) => problems(st.routine, argsOf(st, 'muscle', pace)).map((p) => p.key);
  for (const pace of [-20, 20, 60]) assert.deepEqual(keys(pace), keys(0));
  const [usual, slow] = [0, 60].map((pace) => topUp(argsOf(st, 'muscle', pace)));
  assert.ok(usual && slow && slow.days.some((d) => d.lines.length));
  for (const d of slow.days) if (d.before && d.lines.length) assert.ok(estimateSessionSec(d.after, 60) <= Math.max(45 * 60, estimateSessionSec(d.before, 60)) + 15 * 60);
});
