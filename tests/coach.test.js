import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/coach.js';
import { withSampleData } from '../js/sample.js';
import { defaults } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { estimateSessionSec, suggestAlternatives } from '../js/engine.js';
import { addDays, weekStart } from '../js/util.js';

const today = '2026-03-11';
const wk = weekStart(today);
const name = (id) => LIBRARY.find((e) => e.id === id)?.name || id;
/** 12 weeks where everything planned got done, on time, as planned. */
function tidy() {
  const s = withSampleData(defaults(), today);
  s.weightGoal = null;
  const src = s.workouts.find((w) => w.exercises.length);
  s.workouts = [];
  for (const [w, p] of Object.entries(s.plans)) {
    if (w >= wk) continue;
    for (const x of p.sessions) if (x.kind === 'lift') s.workouts.push({ ...src, id: x.id, date: x.date, sessionId: x.id, durationSec: x.minutes * 60, cardio: [], prs: [],
      exercises: x.exercises.map((e) => ({ exId: e.exId, repMin: e.repMin, repMax: e.repMax, restSec: e.restSec, sets: Array.from({ length: e.sets }, () => ({ kg: 50, reps: e.repMin, done: true })) })) });
  }
  return s;
}
const args = (st) => ({ st, today, library: LIBRARY, profiles: st.profiles, settings: st.settings, goal: 'general', focus: st.builder.focus, prefs: st.exercisePrefs, supersets: false, name });
const habits = (st) => C.suggest(args(st), C.RULES.slice(0, 4));

test('says nothing when the plan is being followed', () => assert.equal(habits(tidy()), null));

test('says nothing without a month of data', () => {
  const s = tidy();
  const day = s.routine.sessions[2];
  s.workouts = s.workouts.filter((w) => w.date >= addDays(wk, -14) && !w.sessionId.endsWith(day.id));
  assert.equal(habits(s), null);
});

test('a day always done on another weekday moves there', () => {
  const s = tidy();
  const day = s.routine.sessions[2]; // Friday
  for (const w of s.workouts) if (w.sessionId.endsWith(day.id)) w.date = addDays(w.date, 2);
  const r = habits(s);
  assert.equal(r.key, `day:${day.id}`);
  assert.match(r.title, /Sunday/);
  assert.match(r.evidence, /6 of the last 6 weeks/);
  const after = C.applyEdits(s.routine, r.options[0].edits, args(s));
  assert.equal(after.sessions.find((d) => d.id === day.id).weekday, 7);
  assert.equal(s.routine.sessions[2].weekday, 5, 'nothing changes until accepted');
});

test('a day that never happens leads to fewer days, with its muscles kept', () => {
  const s = tidy();
  const day = s.routine.sessions[2];
  s.workouts = s.workouts.filter((w) => !w.sessionId.endsWith(day.id));
  const r = habits(s);
  assert.match(r.title, /Plan 2 days/);
  const after = C.applyEdits(s.routine, r.options[0].edits, args(s));
  assert.equal(after.sessions.length, 2);
  const has = new Set(after.sessions.flatMap((d) => d.muscles));
  assert.ok(day.muscles.every((m) => has.has(m)));
});

test('time away and lighter weeks do not count as missing a day', () => {
  const s = tidy();
  const day = s.routine.sessions[2];
  const weeks = [1, 2, 3].map((n) => addDays(wk, -7 * n));
  s.workouts = s.workouts.filter((w) => !(w.sessionId.endsWith(day.id) && weeks.includes(weekStart(w.date))));
  assert.ok(habits(s));
  s.away = [{ from: weeks[2], to: addDays(wk, -1) }];
  assert.equal(habits(s), null);
});

test('workouts that run long offer a trim or more time', () => {
  const s = tidy();
  for (const w of s.workouts) w.durationSec += 15 * 60;
  const r = habits(s);
  assert.equal(r.key, 'long');
  assert.match(r.evidence, /15 minutes over/);
  const trimmed = C.applyEdits(s.routine, r.options[0].edits, args(s));
  trimmed.sessions.forEach((d, i) => {
    assert.ok(estimateSessionSec(d) < estimateSessionSec(s.routine.sessions[i]));
    assert.deepEqual([...new Set(d.exercises.map((e) => e.muscle))].sort(), [...new Set(s.routine.sessions[i].exercises.map((e) => e.muscle))].sort());
  });
  assert.ok(r.options[0].minutes < 0);
  assert.equal(C.applyEdits(s.routine, r.options[1].edits, args(s)).sessions[0].minutes, 75);
  // An app left open overnight says nothing about the plan.
  for (const w of s.workouts) w.durationSec = 9 * 3600;
  assert.equal(habits(s), null);
});

test('an exercise swapped out again and again is replaced for good', () => {
  const s = tidy();
  const day = s.routine.sessions[0];
  const from = day.exercises[0].exId;
  const to = suggestAlternatives(from, s.profiles[0], LIBRARY).find((e) => !s.routine.sessions.some((d) => d.exercises.some((x) => x.exId === e.id))).id;
  let n = 0;
  for (const w of [...s.workouts].reverse()) for (const e of w.exercises) if (e.exId === from && n < 3) { e.exId = to; n++; }
  const r = habits(s);
  assert.equal(r.key, `swap:${from}`);
  assert.match(r.evidence, /3 of the last 6/);
  const after = C.applyEdits(s.routine, r.options[0].edits, args(s));
  assert.ok(!after.sessions.some((d) => d.exercises.some((e) => e.exId === from)));
  assert.ok(r.options[0].lines[0].includes('becomes'));
});

test('one suggestion a week, and a no is respected', () => {
  const s = tidy();
  for (const w of s.workouts) w.durationSec += 15 * 60;
  s.coach = C.answered(s.coach, 'something', 'no', today);
  assert.equal(habits(s), null, 'already asked this week');
  s.coach = C.answered({ log: [] }, 'long', 'no', addDays(today, -20));
  assert.equal(habits(s), null, 'said no recently');
  s.coach = C.answered({ log: [] }, 'long', 'no', addDays(today, -60));
  assert.equal(habits(s)?.key, 'long');
});

test('never during a workout, a lighter week or time away', () => {
  const s = tidy();
  for (const w of s.workouts) w.durationSec += 15 * 60;
  assert.ok(habits(s));
  assert.equal(habits({ ...s, activeWorkout: {} }), null);
  assert.equal(habits({ ...s, away: [{ from: wk, to: addDays(wk, 6) }] }), null);
  assert.equal(habits({ ...s, plans: { ...s.plans, [wk]: { ...s.plans[wk], deload: true } } }), null);
});
