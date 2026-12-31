// Strength levels: what counts, where levels start, and what never moves them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/level.js';
import { LEGS, LIBRARY, findExercise } from '../js/data.js';
import { defaults, migrate, validate, VERSION } from '../js/schema.js';
import { addDays } from '../js/util.js';

const TODAY = '2026-12-24';
const ago = (n) => addDays(TODAY, -n);
/** One workout a week, the latest a week ago: `kgs` from first to last. */
const done = (exId, kgs, { reps = 1, gap = 7, last = 7, ...o } = {}) => kgs.map((kg, i) => ({ id: `${exId}${i}`, date: ago(last + gap * (kgs.length - 1 - i)), place: 'gym',
  exercises: [{ exId, ...o, sets: [{ kg, reps, done: true, warmup: false }] }] }));
const run = (workouts, { kg = 80, standards = 'male', metrics = [{ date: ago(3), weightKg: kg }] } = {}) => L.strength({ workouts, metrics, library: LIBRARY, standards, today: TODAY });
const of = (s, id) => s.moves.find((m) => m.id === id);

test('every exercise that counts is in the library', () => {
  for (const m of L.MOVEMENTS) for (const id of [...m.lifts, ...Object.keys(m.like)]) assert.ok(findExercise(id), id);
});

test('levels start higher for heavier people, but not in step with their weight', () => {
  assert.deepEqual(L.targets('push', 'male', 80), [60, 80, 100]);
  assert.deepEqual(L.targets('push', 'male', 100), [70, 92.5, 115]);
  assert.deepEqual(L.targets('squat', 'male', 100), [92.5, 115, 140]);
  assert.deepEqual(L.targets('hinge', 'male', 100), [115, 140, 185]);
  for (const s of ['male', 'female']) for (const m of L.MOVEMENTS) for (const kg of [45, 60, 80, 100, 140]) {
    const t = L.targets(m.id, s, kg);
    assert.ok(t[0] > 0 && t[0] < t[1] && t[1] < t[2], `${s} ${m.id} ${kg}`);
  }
});

test('it asks for what it can\'t know, and needs two movements with three sessions', () => {
  const two = [...done('bench_bb', [60, 60, 60]), ...done('squat_bb', [80, 80, 80])];
  assert.equal(run(two, { standards: null }).need, 'setup');
  assert.equal(run(two, { metrics: [] }).need, 'setup');
  assert.equal(run(two, { metrics: [{ date: ago(200), weightKg: 80 }] }).need, 'setup', 'an old weight is asked for again');
  assert.equal(run([]).need, 'sessions');
  const s = run([...done('bench_bb', [60, 60, 60]), ...done('squat_bb', [80, 80])]);
  assert.equal(s.need, 'sessions');
  assert.deepEqual([of(s, 'squat').finding, of(s, 'squat').sessions, of(s, 'hinge').exId], [true, 2, null]);
  assert.equal(run(two).need, null);
});

test('the level is the average of the movements known', () => {
  const s = run([...done('bench_bb', [80, 80, 80]), ...done('squat_bb', [40, 40, 40])]);
  assert.deepEqual([of(s, 'push').score, of(s, 'push').level], [2, 3]);
  assert.deepEqual([of(s, 'squat').score, of(s, 'squat').level], [0.5, 1]);
  assert.deepEqual([s.score, s.level], [1.25, 2]);
  assert.equal(s.behind.id, 'squat');
  const all = run(['bench_bb', 'row_bb', 'squat_bb', 'deadlift'].flatMap((id) => done(id, [200, 200, 200])));
  assert.deepEqual([all.score, all.level, all.behind], [3, 4, null], 'the top is the top');
  assert.equal(L.levelAt(0), 1);
});

test('it works out one rep from normal sets, and leaves out long ones', () => {
  const s = run([...done('bench_bb', [60, 60, 60], { reps: 10 }), ...done('squat_bb', [60, 60, 60], { reps: 20 })]);
  assert.equal(Math.round(of(s, 'push').kg), 80);
  assert.equal(of(s, 'squat').finding, true);
});

test('a lighter day changes nothing, a test day counts, and a long break starts again', () => {
  const squat = done('squat_bb', [80, 80, 80]);
  const base = done('bench_bb', [80, 80, 80], { last: 14 });
  const bad = { id: 'x', date: ago(1), place: 'gym', exercises: [{ exId: 'bench_bb', eased: true, sets: [{ kg: 40, reps: 1, done: true }] }] };
  assert.equal(of(run([...squat, ...base, bad]), 'push').kg, 80);
  const best = { ...bad, exercises: [{ exId: 'bench_bb', test: { kind: 'kg' }, sets: [{ kg: 100, reps: 1, done: true }] }] };
  assert.equal(of(run([...squat, ...base, best]), 'push').level, 4);
  assert.equal(of(run([...squat, ...done('bench_bb', [80, 80, 80], { last: 90 })]), 'push').finding, true);
  assert.equal(of(run([...squat, ...done('bench_bb', [80, 80, 80], { last: 100 }), bad]), 'push').sessions, 1);
});

test('a similar lift stands in, says so, and gives way to the real one', () => {
  const at = (...ws) => of(run(ws.flat()), 'push');
  const near = at(done('incline_db', [20, 20]), done('bench_bb', [60]));
  assert.deepEqual([near.exId, near.sessions, near.finding, near.rough], ['incline_db', 2, true, true]);
  assert.equal(at(done('incline_db', [20, 20, 20]), done('bench_bb', [60, 60])).rough, true);
  const real = at(done('incline_db', [20, 20, 20]), done('bench_bb', [60, 60, 60]));
  assert.deepEqual([real.exId, real.rough], ['bench_bb', false]);
  assert.equal(at(done('bench_bb', [60])).rough, false);
  assert.equal(at([]).rough, false);
});

test('the lift itself comes before anything converted, and dumbbells count as a pair', () => {
  const squat = done('squat_bb', [80, 80, 80]);
  const db = done('bench_db', [40, 40, 40]);
  const only = of(run([...squat, ...db]), 'push');
  assert.deepEqual([only.exId, only.rough, only.level], ['bench_db', true, 3]);
  assert.ok(Math.abs(only.targets[0] - 60 / 2.35) < 1e-9, 'what to reach is in the weight of one dumbbell');
  assert.equal(of(run([...squat, ...db, ...done('bench_bb', [60, 60, 60])]), 'push').exId, 'bench_bb');
  assert.equal(of(run([...squat, ...done('pushup', [0, 0, 0], { reps: 12 })]), 'push').finding, true, 'push-ups say too little');
});

test('pull-ups count what you weigh', () => {
  const s = of(run([...done('squat_bb', [80, 80, 80]), ...done('pullup', [0, 0, 0], { reps: 5 })]), 'pull');
  assert.deepEqual([s.exId, s.reps, Math.round(s.kg), s.body, s.rough], ['pullup', 5, 75, true, false]);
  assert.equal(of(run([...done('squat_bb', [80, 80, 80]), ...done('pullup', [10, 10, 10], { reps: 5 })]), 'pull').reps, null);
});

test('how far off each level is: all lifts going up by that much gets there, and no less', () => {
  const lifts = (x = 1) => [...done('bench_bb', [50, 50, 50].map((k) => k * x)), ...done('squat_bb', [90, 90, 90].map((k) => k * x)), ...done('lat_pulldown', [40, 40, 40].map((k) => k * x))];
  const now = run(lifts());
  const l = L.levelOf(now.moves);
  assert.deepEqual([l.score, l.level], [now.score, now.level], 'the same level as everywhere else');
  l.times.forEach((x, i) => {
    assert.equal(run(lifts(x * 1.0001)).level, i + 2);
    assert.equal(run(lifts(x * 0.999)).level, i + 1);
  });
  const chest = L.levelOf(now.moves, L.AREA_MOVES.Chest);
  assert.ok(Math.abs(chest.times[0] - 60 / 50) < 1e-6 && Math.abs(chest.times[2] - 2) < 1e-6, 'one movement: straight from its own numbers');
  assert.equal(L.levelOf(run(lifts().filter((w) => w.exercises[0].exId !== 'bench_bb')).moves, L.AREA_MOVES.Chest), null);
  for (const ids of Object.values(L.AREA_MOVES)) for (const id of ids) assert.ok(L.MOVEMENTS.some((m) => m.id === id), id);
});

const graph = (workouts, area = null, muscles = null, metrics = [{ date: ago(3), weightKg: 80 }]) => L.mainLifts({ workouts, metrics, library: LIBRARY, today: TODAY, area, muscles });
const ys = (g) => g.points.map((p) => Math.round(p.est * 10) / 10);

test('the graph\'s line is what was really lifted, never more than the estimate', () => {
  const g = graph(done('bench_bb', [60, 65, 62.5], { reps: 5 }), 'Chest', ['chest']);
  assert.deepEqual(g.points.map((p) => p.y), [60, 65, 62.5]);
  const body = graph(done('pullup', [0, 0, 0], { reps: 1 }), 'Back', ['back']);
  for (const p of [...g.points, ...body.points]) assert.ok(p.y > 0 && p.y <= p.est + 1e-9);
  for (const p of body.points) assert.equal(p.y, p.est, 'one rep is no estimate');
});

test('the graph: real weights on the main lift, the one the level goes by', () => {
  const w = [...done('bench_bb', [50, 55, 52, 60]), ...done('cable_fly', [20, 20, 20, 20, 20])];
  const g = graph(w, 'Chest', ['chest']);
  assert.deepEqual([g.lifts.map((l) => l.exId), ys(g)], [['bench_bb'], [50, 55, 55, 60]], 'one lower day isn\'t a drop');
  assert.equal(of(run([...w, ...done('squat_bb', [80, 80, 80])]), 'push').exId, 'bench_bb');
  assert.deepEqual(graph(done('cable_fly', [20, 20, 22]), 'Chest', ['chest']).lifts, [{ exId: 'cable_fly', move: null, body: false }], 'none of the main ones: what\'s done most');
  assert.deepEqual(ys(graph([...done('bench_bb', [60, 60, 60]), ...done('bench_bb', [30, 30], { eased: true, last: 1, gap: 1 })], 'Chest', ['chest'])), [60, 60, 60], 'lighter days are left out');
});

test('the graph: more than one lift is averaged, like the level, and starting one is never a jump', () => {
  const g = graph([...done('deadlift', [50, 50, 50, 50, 55]), ...done('squat_bb', [80, 80, 90])], 'Legs', LEGS);
  assert.deepEqual([g.lifts.map((l) => l.move), ys(g)], [['squat', 'hinge'], [65, 65, 65, 65, 72.5]]);
  assert.deepEqual(ys(graph(done('bench_db', [20, 20, 20]), 'Chest', ['chest'])), [20, 20, 20], 'one, as it\'s logged');
  assert.deepEqual(graph([...done('curl_bb', [30, 30, 30]), ...done('cgbp', [50, 50, 50])], 'Arms', ['biceps', 'triceps']).lifts.map((l) => l.exId), ['curl_bb', 'cgbp'], 'one for each muscle');
});

test('the main lifts added together, from a first session', () => {
  const g = graph([...done('bench_bb', [50, 50, 50, 50, 55]), ...done('squat_bb', [80, 90])]);
  assert.deepEqual([g.lifts.map((l) => l.move), g.points.map((p) => p.y)], [['push', 'squat'], [130, 130, 130, 130, 145]], 'a lift counts from the start, so starting one is never a jump');
  assert.deepEqual(graph([...done('bench_db', [20, 20, 20]), ...done('squat_bb', [80, 80, 80])]).points.map((p) => p.y), [120, 120, 120], 'both dumbbells');
  assert.deepEqual([graph(done('curl_bb', [30, 30, 30])), graph([])], [{ lifts: [], points: [] }, { lifts: [], points: [] }], 'no main lifts, nothing to add');
});

test('a line for each main lift: what was really lifted, as it\'s logged', () => {
  const lines = L.liftLines({ workouts: [...done('bench_db', [20, 22]), ...done('lat_pulldown', [45], { reps: 15 }), ...done('squat_bb', [80, 40], { eased: true })], metrics: [], library: LIBRARY, today: TODAY });
  assert.deepEqual(lines.map((l) => [l.move, l.exId, l.points.map((p) => p.y)]), [['push', 'bench_db', [20, 22]], ['pull', 'lat_pulldown', [45]]]);
});

const line = (workouts, metrics = [{ date: ago(3), weightKg: 80 }], standards = 'male') => L.levelLine({ workouts, metrics, library: LIBRARY, standards, today: TODAY });

test('the level over time ends on today\'s level, and never jumps when a lift is started', () => {
  const w = [...done('bench_bb', [50, 52.5, 55, 57.5, 60]), ...done('squat_bb', [90, 90, 95]), ...done('pullup', [0, 0, 0], { reps: 5 })];
  for (const metrics of [[{ date: ago(3), weightKg: 80 }], [{ date: ago(100), weightKg: 95 }, { date: ago(10), weightKg: 88 }, { date: ago(3), weightKg: 80 }]]) {
    const l = line(w, metrics);
    assert.ok(Math.abs(l.points.at(-1).y - 1 - run(w, { metrics }).score) < 1e-9);
    assert.equal(l.points.at(-1).x, TODAY);
    for (const p of l.points) assert.ok(p.y >= 1 && p.y <= 4);
  }
  const { points } = line(w);
  for (let i = 1; i < points.length; i++) assert.ok(points[i].y >= points[i - 1].y - 1e-9, 'only going up in weight only goes up');
  assert.ok(points[1].y - points[0].y < 0.2, 'the squat counts from the start');
});

test('the level over time: whole numbers are where a level starts, and it can be from one movement', () => {
  const at = (kg) => line(done('bench_bb', [kg, kg, kg])).points.at(-1).y;
  assert.deepEqual([at(60), at(70), at(80), at(100), at(140)].map((y) => Math.round(y * 100) / 100), [2, 2.5, 3, 4, 4]);
  assert.deepEqual(line(done('bench_bb', [60, 60, 60])).moves, ['push']);
  for (const none of [line(done('bench_bb', [60, 60])), line(done('bench_bb', [60, 60, 60]), []), line(done('bench_bb', [60, 60, 60]), undefined, null), line([])]) assert.deepEqual(none, { moves: [], points: [] });
});

test('losing or gaining weight shows from the day it was logged, not before', () => {
  const w = done('bench_bb', [70, 70, 70, 70], { gap: 7, last: 1 });
  const l = line(w, [{ date: ago(60), weightKg: 100 }, { date: ago(4), weightKg: 80 }]).points;
  assert.equal(l[0].y, l[2].y);
  assert.ok(l[3].y > l[2].y, 'the same bench at a lower weight is a higher level');
});

test('the graph works without a body weight, and after a long break', () => {
  assert.equal(graph(done('lat_pulldown', [40, 40, 40]), 'Back', ['back'], []).points.length, 3);
  assert.equal(graph(done('pullup', [0, 0, 0], { reps: 5 }), 'Back', ['back'], []).points.length, 0);
  assert.equal(graph(done('bench_bb', [60, 60, 60], { last: 200 }), 'Chest', ['chest']).points.length, 3);
});

test('gaining weight is named when that\'s what lowered the level', () => {
  const w = [...done('bench_bb', [60, 60, 60]), ...done('squat_bb', [80, 80, 80])];
  const m = [{ date: ago(100), weightKg: 80 }, { date: ago(3), weightKg: 90 }];
  const s = run(w, { metrics: m });
  assert.deepEqual([s.level, s.heavier], [1, 10]);
  assert.equal(run(w).heavier, 0);
  assert.equal(run(done('bench_bb', [100, 100, 100]).concat(done('squat_bb', [120, 120, 120])), { metrics: [m[0], { date: ago(3), weightKg: 80.5 }] }).heavier, 0);
});

test('version 11 asks nothing until it\'s wanted', () => {
  const v10 = { ...defaults(), version: 10 };
  delete v10.settings.standards;
  const s = migrate(v10);
  assert.deepEqual([s.version, s.settings.standards, validate(s)], [VERSION, null, []]);
  assert.ok(validate({ ...s, settings: { ...s.settings, standards: 'x' } }).length);
});
