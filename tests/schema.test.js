import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaults, validate, migrate, parseBackup, makeBackup, VERSION } from '../js/schema.js';

test('defaults validate cleanly', () => {
  assert.deepEqual(validate(defaults()), []);
});

test('backup round trip is deep-equal', () => {
  const s = defaults();
  s.user.name = 'Sam';
  s.workouts.push({ id: 'w1', date: '2026-11-16', name: 'Upper A', durationSec: 3000,
    exercises: [{ exId: 'bench_bb', note: 'felt good', sets: [{ kg: 60, reps: 8, done: true, warmup: false }] }], cardio: [] });
  s.metrics.push({ id: 'm1', date: '2026-11-16', weightKg: 82.4, restingHr: 55 });
  s.plans['2026-11-16'] = { weekStart: '2026-11-16', sessions: [] };
  s.targets['metric:weightKg'] = 78;
  const text = makeBackup(s, new Date('2026-11-18T10:00:00Z'));
  const r = parseBackup(text);
  assert.equal(r.ok, true, r.errors.join(', '));
  assert.deepEqual(r.state, s);
});

test('rejects non-JSON and foreign files with readable errors', () => {
  assert.deepEqual(parseBackup('nope').errors, ['this isn\'t a Gym backup file']);
  assert.equal(parseBackup(JSON.stringify({ app: 'other', data: {} })).ok, false);
  const bad = defaults();
  bad.workouts = [{ id: 'x', date: 'yesterday', exercises: [] }];
  bad.settings.units = 'stone';
  const r = parseBackup(JSON.stringify({ app: 'gym-pwa', data: bad }));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('units')));
  assert.ok(r.errors.some((e) => e.includes('workouts[0]')));
});

test('rejects non-numeric set values', () => {
  const bad = defaults();
  bad.workouts = [{ id: 'x', date: '2026-01-01', exercises: [{ exId: 'a', sets: [{ kg: '60', reps: 5 }] }] }];
  assert.equal(parseBackup(JSON.stringify(bad)).ok, false);
});

test('migrates an unversioned v0 document', () => {
  const v0 = { user: { name: 'Old' }, settings: { units: 'lb' }, profiles: defaults().profiles,
    plan: { weekStart: '2026-01-05', sessions: [] }, workouts: [], metrics: [], customExercises: [], targets: {} };
  const s = migrate(v0);
  assert.equal(s.version, VERSION);
  assert.equal(s.settings.units, 'lb');
  assert.equal(s.settings.theme, 'dark');
  assert.equal(s.user.name, 'Old');
  assert.ok(s.plans['2026-01-05']);
  assert.equal(s.plan, undefined);
  assert.deepEqual(validate(s), []);
});

test('refuses backups from a newer version', () => {
  const s = defaults();
  s.version = VERSION + 1;
  const r = parseBackup(JSON.stringify(s));
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /newer/);
});

test('sample data is a valid state', async () => {
  const { withSampleData } = await import('../js/sample.js');
  const s = withSampleData(defaults(), '2026-11-19');
  assert.deepEqual(validate(s), []);
  assert.ok(s.workouts.length > 30 && s.metrics.length > 30);
});

test('migrates a version 1 document to version 2', () => {
  const v1 = defaults();
  v1.version = 1;
  for (const k of ['exercisePrefs', 'exerciseNotes', 'block', 'onboarded']) delete v1[k];
  delete v1.settings.plates; delete v1.settings.logEffort;
  v1.profiles = v1.profiles.map(({ weights, ...p }) => p);
  v1.workouts.push({ id: 'w', date: '2026-11-01', exercises: [] });
  const s = migrate(v1);
  assert.equal(s.version, VERSION);
  assert.deepEqual(s.exercisePrefs, { exclude: [], favourite: [] });
  assert.deepEqual(s.settings.plates, [25, 20, 15, 10, 5, 2.5, 1.25]);
  assert.equal(s.onboarded, true, 'existing users skip first-run setup');
  assert.ok(s.profiles.every((p) => p.weights));
  assert.deepEqual(validate(s), []);
});

test('version 7 drops planned cardio nobody did, keeps what was logged, and turns the weight goal into a target', () => {
  const v6 = defaults();
  v6.version = 6;
  v6.user.heightCm = 180;
  v6.weightGoal = { active: true, targetKg: 78, startKg: 85 };
  v6.metrics = [{ id: 'm', date: '2026-11-16', weightKg: 85, sleepHrs: 7, hrvMs: 50 }];
  const fin = [{ activityId: 'walk', minutes: 10, finisher: true }];
  const s = (id, kind, cardio = fin) => ({ id, kind, date: '2026-11-16', exercises: [], cardio });
  v6.plans = { '2026-11-16': { weekStart: '2026-11-16', cardioTargetMin: 60, stepTarget: 7000, warnings: ['Cardio is short'], sessions: [s('done', 'lift'), s('todo', 'lift'), s('now', 'lift'), s('c-done', 'cardio'), s('c-todo', 'cardio')] } };
  v6.workouts = ['done', 'c-done'].map((id) => ({ id: 'w' + id, date: '2026-11-16', sessionId: id, exercises: [], cardio: [{ activityId: 'run', minutes: 20, distanceKm: 4, avgHr: 140 }] }));
  v6.activeWorkout = { sessionId: 'now' };
  const before = JSON.stringify(v6);
  const out = migrate(v6);
  assert.deepEqual(validate(out), []);
  const p = out.plans['2026-11-16'];
  assert.deepEqual(p.sessions.map((x) => [x.id, x.cardio.length]), [['done', 1], ['todo', 0], ['now', 1], ['c-done', 1]]);
  for (const k of ['cardioTargetMin', 'stepTarget', 'warnings']) assert.ok(!(k in p), k);
  assert.equal(out.targets['metric:weightKg'], 78);
  const was = JSON.parse(before);
  for (const k of ['workouts', 'metrics', 'weightGoal', 'user']) assert.deepEqual(out[k], was[k], `${k} untouched`);
  assert.equal(JSON.stringify(v6), before, 'the old document is left alone');
  assert.equal(migrate({ ...v6, targets: { 'metric:weightKg': 80 } }).targets['metric:weightKg'], 80, 'a target already set wins');
});

test('version 10 plans planks in seconds, and leaves what was logged alone', () => {
  const s = defaults();
  s.version = 9;
  const plank = { exId: 'plank', muscle: 'core', type: 'isolation', sets: 3, repMin: 10, repMax: 15, restSec: 30 };
  const crunch = { ...plank, exId: 'crunch' };
  s.routine = { active: true, sessions: [{ id: 'a', name: 'Core', muscles: ['core'], minutes: 45, profileId: 'gym', exercises: [plank, crunch, { ...plank, exId: 'side_plank', repMin: 30, repMax: 45 }] }] };
  const day = (id, date) => ({ id, dayId: 'a', name: 'Core', kind: 'lift', exercises: [plank], cardio: [], ...(date ? { date } : {}) });
  s.plans = { '2026-11-09': { weekStart: '2026-11-09', sessions: [day('old', '2026-11-10')] }, '2026-11-16': { weekStart: '2026-11-16', sessions: [day('done'), day('open')] } };
  s.workouts = [{ id: 'w', date: '2026-11-16', sessionId: 'done', exercises: [{ exId: 'plank', repMin: 10, repMax: 15, sets: [{ kg: 0, reps: 12, done: true }] }], cardio: [] }];
  const before = JSON.stringify(s);
  const out = migrate(s);
  assert.deepEqual(validate(out), []);
  assert.equal(JSON.stringify(s), before, 'the old document is left alone');
  const range = (e) => [e.repMin, e.repMax];
  assert.deepEqual(out.routine.sessions[0].exercises.map(range), [[30, 60], [10, 15], [30, 45]]);
  assert.deepEqual(out.plans['2026-11-16'].sessions.map((x) => range(x.exercises[0])), [[10, 15], [30, 60]]);
  assert.deepEqual(out.plans['2026-11-09'], s.plans['2026-11-09']);
  assert.deepEqual(out.workouts, s.workouts);
});

test('version 16 drops the records from first tries, and changes nothing else', () => {
  const s = defaults();
  s.version = 15;
  const w = (id, date, kg) => ({ id, date, endedAt: 1, exercises: [{ exId: 'row_bb', repMin: 8, repMax: 12, sets: [{ kg, reps: 10, done: true }] }], cardio: [], prs: kg > 30 ? [{ exId: 'row_bb', type: 'e1rm', value: 1, kg, reps: 10, previous: 1 }] : [] });
  s.workouts = [w('c', '2026-11-16', 40), w('a', '2026-11-02', 30), w('b', '2026-11-09', 35)];
  const before = JSON.stringify(s);
  const out = migrate(s);
  assert.deepEqual(validate(out), []);
  assert.equal(JSON.stringify(s), before, 'the old document is left alone');
  assert.deepEqual(out.workouts.map((x) => [x.id, x.prs.length > 0]), [['c', true], ['a', false], ['b', false]]);
  assert.deepEqual(out.workouts.map(({ prs, ...x }) => x), s.workouts.map(({ prs, ...x }) => x));
});

test('version 21 gives a goal that started from an estimate the same estimate the new way, and leaves the rest', () => {
  const s = { ...defaults(), version: 20 };
  s.workouts = [{ id: 'w1', date: '2026-12-20', name: 'A', exercises: [{ exId: 'bench_bb', sets: Array.from({ length: 4 }, () => ({ kg: 50, reps: 10, done: true, warmup: false })) }], cardio: [] }];
  const goal = (id, o) => ({ id, exId: 'bench_bb', kind: 'kg', start: 50 * (1 + 10 / 30), target: 80, from: '2026-12-21', by: '2027-04-04', plan: true, ...o });
  s.liftGoals = [goal('a'), goal('typed', { start: 60 }), goal('reps', { exId: 'pullup', kind: 'reps', start: 0, target: 1 }), goal('ended', { done: '2026-12-30' }), goal('low', { target: 68 })];
  const out = migrate(s);
  assert.deepEqual(out.liftGoals.map((g) => Math.round(g.start * 10) / 10), [70.8, 60, 0, 66.7, 66.7]);
  assert.deepEqual(validate(out), []);
  assert.deepEqual(out.workouts, s.workouts);
});

test('version 22 adds a height and a year of birth, both empty', () => {
  const s = { ...defaults(), version: 21 };
  delete s.settings.heightCm;
  delete s.settings.born;
  const out = migrate(s);
  assert.deepEqual([out.settings.heightCm, out.settings.born, validate(out)], [null, null, []]);
  assert.ok(validate({ ...out, settings: { ...out.settings, born: 'x' } }).length);
});
