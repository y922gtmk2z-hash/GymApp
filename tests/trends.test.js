import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/trends.js';
import * as C from '../js/coach.js';
import { withSampleData } from '../js/sample.js';
import { defaults } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { weeklySets } from '../js/rotation.js';
import { addDays, weekStart } from '../js/util.js';

const today = '2026-03-11';
const wk = weekStart(today);
const name = (id) => LIBRARY.find((e) => e.id === id)?.name || id;
const args = (st) => ({ st, today, library: LIBRARY, profiles: st.profiles, settings: st.settings, goal: 'general', focus: st.builder.focus, prefs: st.exercisePrefs, supersets: false, name });
const w = (date, kg, o = {}) => ({ id: date + (o.id || ''), date, exercises: [{ exId: o.id || 'x', repMin: 5, repMax: 8, restSec: o.rest || 60, sets: [{ kg, reps: o.reps || 5, done: true }] }] });

/** 12 full weeks following the plan. kg(exId, weeksAgo) says how strong each lift is. */
function history(kg) {
  const s = withSampleData(defaults(), today);
  s.workouts = [];
  for (const [k, p] of Object.entries(s.plans)) {
    if (k >= wk) continue;
    const ago = Math.round((Date.parse(wk) - Date.parse(k)) / 6048e5);
    for (const x of p.sessions) if (x.kind === 'lift') s.workouts.push({ id: x.id, date: x.date, sessionId: x.id, durationSec: 3000, cardio: [], prs: [],
      exercises: x.exercises.map((e) => ({ exId: e.exId, repMin: e.repMin, repMax: e.repMax, restSec: e.restSec, sets: Array.from({ length: e.sets }, () => ({ kg: kg(e.exId, ago), reps: e.repMin, done: true })) })) });
  }
  return s;
}
const rising = (id, ago) => 100 - ago * 2;

test('trend: up, flat, down, and quiet without enough to go on', () => {
  const at = (f, o) => T.liftTrend('x', [1, 2, 3, 4, 5, 6, 7, 8].map((n) => w(addDays(today, -7 * n + 1), f(n), typeof o === 'function' ? o(n) : o)), today);
  assert.equal(at((n) => 100 - n * 2).state, 'up');
  const flat = at((n) => (n > 5 ? 95 : 100));
  assert.equal(flat.state, 'flat');
  assert.equal(flat.weeks, 4);
  assert.equal(at((n) => 80 + n * 2).state, 'down');
  assert.equal(T.liftTrend('x', [1, 2, 3].map((n) => w(addDays(today, -7 * n), 100)), today), null);
  assert.equal(at((n) => (n <= 3 ? 90 : 100), (n) => ({ rest: n <= 3 ? 30 : 120 })), null, 'shorter rests are not a stall');
});

test('says nothing while everything is going up', () => assert.equal(C.suggest(args(history(rising))), null));

test('a stalled muscle gets two more sets, or something new when it has plenty', () => {
  const chest = (id) => LIBRARY.find((e) => e.id === id).primary === 'biceps';
  const s = history((id, ago) => (chest(id) ? 60 : rising(id, ago)));
  const before = weeklySets(s.routine, 3).biceps;
  const r = C.suggest(args(s));
  assert.equal(r.key, 'more:biceps');
  assert.equal(r.trial, 4);
  assert.match(r.evidence, new RegExp(`on ${before} biceps sets a week`));
  assert.match(r.evidence, /worth trying/);
  const after = C.applyEdits(s.routine, r.options[0].edits, args(s));
  assert.equal(weeklySets(after, 3).biceps, before + 2);
  const back = C.applyEdits(after, C.undoEdits(s.routine, r.options[0].edits), args(s));
  assert.deepEqual(back.sessions.map((d) => d.exercises), s.routine.sessions.map((d) => d.exercises));
  // Skipping those sessions explains the stall better than the plan does.
  for (const x of s.workouts) if (x.date >= addDays(wk, -35)) x.exercises = x.exercises.filter((e) => !chest(e.exId) || Number(x.date.slice(8)) % 3 === 0);
  assert.notEqual(C.suggest(args(s))?.key, 'more:biceps');
});

test('one stuck lift while its neighbours improve: try something similar, and swap back exactly', () => {
  const s0 = history(rising);
  const day = s0.routine.sessions.find((d) => d.exercises.filter((e) => e.muscle === 'back').length > 1);
  const stuck = day.exercises.find((e) => e.muscle === 'back').exId;
  const s = history((id, ago) => (id === stuck ? 70 : rising(id, ago)));
  const r = C.suggest(args(s));
  assert.equal(r.key, `change:${stuck}`);
  assert.equal(r.trial, 6);
  const after = C.applyEdits(s.routine, r.options[0].edits, args(s));
  assert.ok(!after.sessions.some((d) => d.exercises.some((e) => e.exId === stuck)));
  const back = C.applyEdits(after, C.undoEdits(s.routine, r.options[0].edits), args(s));
  assert.deepEqual(back.sessions.map((d) => d.exercises), s.routine.sessions.map((d) => d.exercises));
});

test('lifts slipping together suggest rest, not more work', () => {
  const s = history((id, ago) => 60 + ago * 2);
  s.workouts.slice(-4).forEach((x) => { x.feel = 'light'; });
  const r = C.suggest(args(s));
  assert.equal(r.key, 'slip');
  assert.equal(r.options[0].light, addDays(wk, 7));
  assert.match(r.evidence, /go light in 4/);
  assert.ok(r.options[1].minutes < 0);
  s.lastDeloadWeek = addDays(wk, -7);
  assert.notEqual(C.suggest(args(s))?.key, 'slip', 'just had a lighter week');
});

test('one experiment at a time', () => {
  const s = history((id, ago) => 60 + ago * 2);
  s.coach.trials = [{ id: 't', since: today, weeks: 4, watch: [], before: {}, undo: [] }];
  assert.equal(C.suggest(args(s)), null);
});

test('a trial waits out time away, then compares before and after', () => {
  const t = { id: 't', since: '2026-02-01', weeks: 4, watch: ['x'], before: { x: 100 }, undo: [] };
  assert.equal(T.trialEnds(t), '2026-03-01');
  assert.equal(T.trialEnds(t, [{ from: '2026-02-10', to: '2026-02-16' }]), '2026-03-08');
  const v = (kgs) => T.trialResult(t, kgs.map((k, i) => w(addDays('2026-02-02', 7 * i), k)), '2026-03-02');
  assert.equal(v([100, 101]).enough, false);
  assert.equal(v([86, 88, 90, 92]).worked, true);
  assert.equal(v([85, 85, 85, 85]).worked, false);
  assert.equal(T.activeTrial({ trials: [{ ...t, done: 'kept' }] }), null);
});

test('stalls: lifts that have stopped improving', () => {
  const s = history((id, ago) => (id === stuck ? 60 : rising(id, ago)));
  assert.deepEqual(T.stalledLifts(s.workouts, today).map((x) => x.exId), [stuck]);
  assert.ok(T.stalledLifts(s.workouts, today)[0].weeks >= 3);
  assert.deepEqual(T.stalledLifts([], today), []);
});
const stuck = withSampleData(defaults(), today).routine.sessions[0].exercises[0].exId;

// ---------- Overall strength ----------

/** One workout every other day from `from`, each {exId: kg} for a single rep, so the estimated max is the weight. */
const lifted = (days, { from = '2026-01-01', gap = 2, place = 'gym', o = {} } = {}) => days.map((d, i) => ({ id: `${from}-${i}`, date: addDays(from, gap * i), place,
  exercises: Object.entries(d).map(([exId, kg]) => ({ exId, ...o, sets: [{ kg, reps: 1, done: true }] })) }));
const over = (workouts, at = '2027-01-01') => T.overall(workouts, LIBRARY, at);
const near = (a, b, text) => assert.ok(Math.abs(a - b) < 0.01, `${text || ''} ${a} is not ${b}`);

test('overall strength: nothing until one exercise has three sessions', () => {
  assert.deepEqual([over([]).need, over([]).points.length], [3, 0]);
  assert.equal(over(lifted([{ bench_bb: 50 }, { bench_bb: 50 }])).need, 1);
  const s = over(lifted([{ bench_bb: 50 }, { bench_bb: 50 }, { bench_bb: 55 }]));
  assert.deepEqual([s.need, s.points.length], [0, 3]);
  near(s.pct, 10);
  near(s.lifts.bench_bb, 10);
});

test('overall strength: the average of every lift, big ones counting double', () => {
  near(over(lifted([{ bench_bb: 100, curl_bb: 20 }, { bench_bb: 100, curl_bb: 20 }, { bench_bb: 110, curl_bb: 20 }])).pct, 20 / 3);
  near(over(lifted([{ bench_bb: 100, curl_bb: 20 }, { bench_bb: 100, curl_bb: 20 }, { bench_bb: 100, curl_bb: 22 }])).pct, 10 / 3);
});

test('overall strength: starting an exercise or dropping one never moves it', () => {
  const start = [{ bench_bb: 100 }, { bench_bb: 100 }, { bench_bb: 120 }, { bench_bb: 120 }];
  near(over(lifted([...start, { squat_bb: 40, bench_bb: 120 }, { squat_bb: 40 }])).pct, 20, 'joined');
  // Bench is dropped while squats go on, unchanged, for months.
  near(over(lifted([...start, ...Array(30).fill({ squat_bb: 40 })])).pct, 20, 'dropped');
  // Back after months away from it, weaker: it starts again from there instead of pulling everything down.
  near(over(lifted([...start, ...Array(30).fill({ squat_bb: 40 }), { bench_bb: 80, squat_bb: 40 }, { bench_bb: 80, squat_bb: 40 }])).pct, 20, 'back');
  // From then on it counts again: a third of the way each way, both big lifts.
  near(over(lifted([...start, ...Array(30).fill({ squat_bb: 40 }), ...Array(2).fill({ bench_bb: 80, squat_bb: 40 }), { bench_bb: 88, squat_bb: 40 }])).pct, 26, 'and counts again');
});

test('overall strength: a break shows what it cost, one bad day doesn\'t', () => {
  const a = lifted([{ bench_bb: 100, squat_bb: 100 }, { bench_bb: 100, squat_bb: 100 }, { bench_bb: 120, squat_bb: 120 }]);
  const back = lifted([{ bench_bb: 90, squat_bb: 90 }, { bench_bb: 90, squat_bb: 90 }], { from: '2026-07-01' });
  near(over(a.concat(back.slice(0, 1))).pct, 20, 'one day');
  near(over(a.concat(back)).pct, -10, 'both back lower');
});

test('overall strength: lighter days, reps-only and assisted exercises are left out, long sets are not', () => {
  const base = lifted([{ bench_bb: 100 }, { bench_bb: 100 }, { bench_bb: 100 }]);
  const later = (d, o) => lifted([d, d], { from: '2026-02-01', o });
  near(over([...base, ...later({ bench_bb: 60 }, { eased: true })]).pct, 0);
  assert.equal(over(lifted(Array(4).fill({ pullup: 0, assisted_pullup: 40 }))).need, 3);
  const long = lifted(Array(4).fill({ bench_bb: 40 }));
  long.forEach((x, i) => { x.exercises[0].sets[0].reps = 14 + i; });
  assert.ok(over(long).pct > 0, 'most small exercises are planned for 10 to 15');
});

test('overall strength: another gym\'s machine is compared with itself', () => {
  const s = over([...lifted(Array(3).fill({ leg_press: 100 })), ...lifted(Array(3).fill({ leg_press: 60 }), { from: '2026-01-20', place: 'home' })]);
  near(s.pct, 0);
  near(s.lifts.leg_press, 0);
});

test('overall strength: never from the future', () => {
  const w8 = lifted([100, 100, 105, 110, 115, 120].map((kg) => ({ bench_bb: kg })), { gap: 14 });
  near(over(lifted([50, 55, 55].map((kg) => ({ bench_bb: kg })))).pct, 10, 'from the first session, as the graph is');
  near(over(w8, w8[2].date).pct, 5);
});

test('overall strength: the example data goes steadily up', () => {
  const s = over(withSampleData(defaults(), today).workouts, today);
  assert.ok(s.points.length > 20 && s.pct > 5);
  for (let i = 1; i < s.points.length; i++) assert.ok(Math.abs(s.points[i].y - s.points[i - 1].y) < 5, `a jump on ${s.points[i].x}`);
});

test('overall strength: doing more sets isn\'t getting stronger', () => {
  const day = (i, n) => ({ id: `s${i}`, date: `2026-12-${String(i * 4 + 1).padStart(2, '0')}`, place: 'gym', exercises: [{ exId: 'bench_bb', repMin: 8, sets: Array.from({ length: n }, () => ({ kg: 50, reps: 10, done: true, warmup: false })) }] });
  assert.equal(over([day(0, 2), day(1, 3), day(2, 4), day(3, 5)]).pct, 0);
});

test('how much stronger since a day starts from where the line was then', () => {
  const points = [{ x: '2026-09-01', y: 0 }, { x: '2026-10-01', y: 10 }, { x: '2026-11-01', y: 21 }, { x: '2026-12-01', y: 10 }];
  const at = (from) => { const g = T.gainSince(points, from); return g && [Math.round(g.pct), ...g.points.map((p) => [p.x, Math.round(p.y)])]; };
  assert.deepEqual(at('2026-10-15'), [0, ['2026-10-15', 0], ['2026-11-01', 10], ['2026-12-01', 0]]);
  assert.deepEqual(at('2026-11-15'), [-9, ['2026-11-15', 0], ['2026-12-01', -9]]);
  assert.deepEqual(at('2026-08-01'), [10, ...points.map((p) => [p.x, p.y])], 'from before the first one, it\'s all of it');
  assert.equal(at('2026-09-01')[0], 10);
  assert.deepEqual([at('2026-12-15'), T.gainSince([], '2026-01-01')], [null, null], 'nothing since says nothing');
});
