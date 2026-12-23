import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveToPlace } from '../js/place.js';
import { LIBRARY, defaultProfiles } from '../js/data.js';
import { isAvailable } from '../js/engine.js';
import { musclesIn, setExercises } from '../js/routine.js';
import { suggest, HABITS } from '../js/coach.js';
import { defaults, migrate, validate, VERSION } from '../js/schema.js';
import { withSampleData } from '../js/sample.js';
import { weekStart } from '../js/util.js';
import { weekOf } from './helpers.js';

const profiles = defaultProfiles();
const home = profiles.find((p) => p.id === 'home');
const ctx = { goal: 'muscle', library: LIBRARY, profiles, settings: {}, prefs: {}, focus: {}, resting: [], today: '2026-11-16' };
const ex = (id) => LIBRARY.find((e) => e.id === id);
const sets = (s, m) => s.exercises.filter((e) => e.muscle === m).reduce((a, e) => a + e.sets, 0);
const go = (s, to = 'home', o = {}) => moveToPlace(s, to, [], { ...ctx, ...o });

test('every planned workout can be done at home: same muscles, only what is there, nothing twice', () => {
  for (let n = 1; n <= 6; n++) for (const supersets of [false, true]) for (const s of weekOf({ n, supersets }).sessions) {
    const r = go(s);
    assert.equal(r.session.id, s.id);
    assert.equal(r.session.date, s.date);
    assert.equal(r.session.profileId, 'home');
    assert.ok(r.session.exercises.every((e) => isAvailable(ex(e.exId), home)), s.name);
    assert.equal(new Set(r.session.exercises.map((e) => e.exId)).size, r.session.exercises.length, 'no exercise twice');
    assert.deepEqual([...musclesIn(r.session.exercises), ...r.missing].sort(), musclesIn(s.exercises).sort());
    for (const m of musclesIn(r.session.exercises)) assert.ok(sets(r.session, m) <= sets(s, m), `no more ${m} than planned`);
    for (const e of s.exercises) if (isAvailable(ex(e.exId), home)) assert.ok(r.session.exercises.some((x) => x.exId === e.exId), `${e.exId} stays`);
  }
});

test('going back gives exactly the planned workout', () => {
  for (const s of weekOf({ n: 3, supersets: true }).sessions) {
    const before = JSON.stringify(s);
    const back = go(go(s).session, 'gym').session;
    assert.deepEqual(back.exercises, s.exercises);
    assert.deepEqual([back.name, back.profileId, 'usual' in back], [s.name, 'gym', false]);
    assert.equal(JSON.stringify(s), before, 'the original is untouched');
  }
});

test('muscles changed while at home carry over when going back', () => {
  const s = weekOf().sessions[0];
  const gone = musclesIn(s.exercises)[0];
  const h = go(s).session;
  const less = setExercises(h, h.exercises.filter((e) => e.muscle !== gone));
  const back = go(less, 'gym').session;
  assert.ok(!musclesIn(back.exercises).includes(gone));
  assert.deepEqual(back.exercises, s.exercises.filter((e) => e.muscle !== gone));
});

test('a muscle nothing at home trains is said, and comes back at the gym', () => {
  const only = profiles.map((p) => (p.id === 'home' ? { ...p, equipment: ['bodyweight'] } : p));
  const s = weekOf().sessions.find((x) => musclesIn(x.exercises).includes('biceps'));
  const r = go(s, 'home', { profiles: only });
  assert.ok(r.missing.includes('biceps'));
  assert.deepEqual(go(r.session, 'gym', { profiles: only }).session.exercises, s.exercises);
  const curls = setExercises(s, s.exercises.filter((e) => e.muscle === 'biceps'));
  assert.equal(go(curls, 'home', { profiles: only }), null, 'never an empty workout');
});

test('exercises ruled out or being rested are not used, there or on the way back', () => {
  const s = weekOf().sessions[0];
  const first = go(s).session.exercises.find((e) => !s.exercises.some((x) => x.exId === e.exId));
  assert.ok(!go(s, 'home', { prefs: { exclude: [first.exId] } }).session.exercises.some((e) => e.exId === first.exId));
  const sore = s.exercises[0].exId;
  const back = go(go(s).session, 'gym', { prefs: { exclude: [sore] }, resting: [{ exId: sore, since: ctx.today, until: '2026-12-01', use: null }] }).session;
  assert.ok(!back.exercises.some((e) => e.exId === sore));
});

test('a workout done at home teaches the plan nothing and saves cleanly', () => {
  const today = '2026-03-11';
  const s = withSampleData(defaults(), today);
  s.workouts = [];
  for (const [wk, p] of Object.entries(s.plans)) {
    if (wk >= weekStart(today)) continue;
    p.sessions = p.sessions.map((x) => (x.kind === 'lift' ? moveToPlace(x, 'home', [], { ...ctx, today: wk }).session : x));
    for (const x of p.sessions) if (x.kind === 'lift') s.workouts.push({ id: x.id, date: x.date, sessionId: x.id, place: 'home', durationSec: x.minutes * 60, cardio: [], prs: [],
      exercises: x.exercises.map((e) => ({ exId: e.exId, repMin: e.repMin, repMax: e.repMax, restSec: e.restSec, sets: Array.from({ length: e.sets }, () => ({ kg: 10, reps: e.repMin, done: true })) })) });
  }
  assert.equal(suggest({ st: s, today, library: LIBRARY, profiles: s.profiles, settings: s.settings, goal: 'general', focus: s.builder.focus, prefs: s.exercisePrefs, supersets: false, name: (x) => x }, HABITS), null);
  assert.deepEqual(validate(s), []);
  Object.values(s.plans)[0].sessions[0].usual = { profileId: 'gym' };
  assert.match(validate(s).join(), /malformed session/);
});

test('version 8 leaves older data as it was', () => {
  const v7 = { ...defaults(), version: 7 };
  assert.deepEqual(migrate(v7), { ...v7, version: VERSION });
});
