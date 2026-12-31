import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/stats.js';
import { recordText, setLinesText, usesWeight } from '../js/units.js';
import { LIBRARY, isAssisted, isTimed } from '../js/data.js';
import * as T from '../js/timer.js';

const W = (id, date, exId, sets) => ({ id, date, endedAt: 1, exercises: [{ exId, sets: sets.map(([kg, reps, warmup = false, done = true]) => ({ kg, reps, warmup, done })) }] });

test('Epley', () => {
  assert.equal(S.epley(100, 1), 100);
  assert.ok(Math.abs(S.epley(100, 10) - 133.333) < 0.01);
  assert.equal(S.epley(0, 5), 0);
});

test('e1RM excludes warm-ups, undone sets and sets over 12 reps', () => {
  const e = W('a', '2026-11-01', 'x', [[200, 1, true], [300, 1, false, false], [50, 20], [60, 5]]).exercises[0];
  assert.ok(Math.abs(S.entryE1rm(e) - 70) < 1e-9);
});

test('PR detection: strongest and heaviest; none until the third session', () => {
  const w0 = W('0', '2026-10-28', 'x', [[60, 7]]);
  const w1 = W('1', '2026-11-01', 'x', [[60, 8], [60, 8]]);
  assert.deepEqual(S.detectPRs(w1, []), [], 'first session is not a PR');
  const w2 = W('2', '2026-11-04', 'x', [[62.5, 6], [60, 10]]);
  assert.deepEqual(S.detectPRs(w2, [w1]), [], 'nor the second, when nearly every set beats the last');
  const prs = S.detectPRs(w2, [w0, w1]);
  const types = prs.map((p) => p.type).sort();
  assert.deepEqual(types, ['e1rm', 'weight']);
  assert.equal(prs.find((p) => p.type === 'weight').kg, 62.5);
  assert.deepEqual(prs.find((p) => p.type === 'e1rm').beat, { kg: 60, reps: 8 });
  const same = W('3', '2026-11-07', 'x', [[60, 8]]);
  assert.deepEqual(S.detectPRs(same, [w1, w2]), []);
});

test('the record most worth saying comes first', () => {
  const p = (exId, value, previous, type = 'e1rm') => ({ exId, type, value, previous, kg: 1, reps: 1 });
  const prs = [p('curl_db', 20, 10), p('row_bb', 62, 60), p('bench_bb', 66, 60), p('squat_bb', 81, 80), p('squat_bb', 70, 60, 'weight')];
  assert.deepEqual(S.rankedPRs(prs, ['squat_bb']).map((x) => x.exId), ['squat_bb', 'bench_bb', 'row_bb', 'curl_db']);
  assert.deepEqual(S.rankedPRs([]), []);
});

test('sets of up to 20 reps count, a little less for each past 12', () => {
  assert.equal(S.worth(60, 12), S.epley(60, 12));
  for (let r = 1; r < 20; r++) assert.ok(S.worth(60, r + 1) > S.worth(60, r), `${r + 1} beats ${r}`);
  assert.ok(S.worth(60, 15) < S.epley(60, 15));
  assert.equal(S.worth(60, 30), S.worth(60, 20));
});

test('a record is never less than a set already done, on any exercise', () => {
  for (const ex of LIBRARY.filter((e) => usesWeight(e) && !isAssisted(e.id) && !isTimed(e.id))) for (const [kg, reps] of [[40, 15], [47.5, 9], [45, 11]]) {
    assert.deepEqual(S.detectPRs(W('2', '2026-11-04', ex.id, [[kg, reps]]), [W('1', '2026-11-01', ex.id, [[50, 10]]), W('0', '2026-10-28', ex.id, [[40, 12]])]), [], `${ex.id} ${kg}x${reps}`);
  }
  const eased = W('2', '2026-11-04', 'row_bb', [[80, 10]]);
  eased.exercises[0].eased = true;
  assert.deepEqual(S.detectPRs(eased, [W('0', '2026-10-28', 'row_bb', [[50, 10]]), W('1', '2026-11-01', 'row_bb', [[50, 10]])]), [], 'nor from a lighter session');
});

test('a lighter session never looks like getting weaker, but a real best counts', () => {
  const ws = [W('1', '2026-11-01', 'row_bb', [[60, 8]]), W('2', '2026-11-04', 'row_bb', [[50, 8]]), W('3', '2026-11-08', 'row_bb', [[62.5, 8]]), W('4', '2026-11-11', 'pullup', [[0, 1]])];
  ws[1].exercises[0].eased = true;
  assert.deepEqual(S.e1rmSeries('row_bb', ws).map((p) => p.x), ['2026-11-01', '2026-11-08']);
  ws[2].exercises[0].eased = true;
  assert.deepEqual(S.e1rmSeries('row_bb', ws).map((p) => p.x), ['2026-11-01', '2026-11-08']);
  ws[3].exercises[0].eased = true;
  assert.equal(S.repsSeries('pullup', ws).length, 1, 'a first one on a light day is still a first one');
  assert.deepEqual(S.bestSets(ws).find((b) => b.exId === 'row_bb').kg, 60);
});

test('warm-ups never count as PRs', () => {
  const w1 = W('1', '2026-11-01', 'x', [[60, 8]]);
  const w2 = W('2', '2026-11-04', 'x', [[100, 5, true], [60, 8]]);
  assert.deepEqual(S.detectPRs(w2, [{ ...w1, id: '0' }, w1]), []);
});

test('recompute after deleting a workout', () => {
  const w0 = W('0', '2026-10-28', 'x', [[60, 8]]);
  const w1 = W('1', '2026-11-01', 'x', [[60, 8]]);
  const w2 = W('2', '2026-11-04', 'x', [[70, 8]]);
  const w3 = W('3', '2026-11-07', 'x', [[65, 8]]);
  const all = S.recomputeAllPRs([w3, w0, w1, w2]);
  assert.equal(all.find((w) => w.id === '3').prs.length, 0);
  const afterDelete = S.recomputeAllPRs([w0, w1, w3]);
  assert.ok(afterDelete.find((w) => w.id === '3').prs.some((p) => p.type === 'weight'));
});

test('volume and sets', () => {
  assert.deepEqual(S.workoutVolume(W('1', '2026-11-01', 'x', [[40, 10, true], [60, 8], [60, 8]])), { volume: 960, sets: 2 });
});

test('rolling average and recent average', () => {
  const s = [{ x: '2026-11-01', y: 80 }, { x: '2026-11-03', y: 82 }, { x: '2026-11-09', y: 84 }];
  assert.deepEqual(S.rollingAverage(s, 7).map((p) => p.y), [80, 81, 83]);
  assert.equal(S.recentAverage(s, '2026-11-10', 7), 84);
  assert.equal(S.recentAverage(s, '2026-11-30', 7), 84, 'falls back to latest');
});

test('timer maths: remaining, adjust, clamp', () => {
  const t = T.startTimer(90, 'bench', 1000);
  assert.equal(T.remaining(t, 1000), 90);
  assert.equal(T.remaining(t, 61000), 30);
  assert.equal(T.isOver(t, 91000), true);
  assert.equal(T.remaining(T.adjust(t, 15, 1000), 1000), 105);
  assert.equal(T.remaining(T.adjust(t, -15, 1000), 1000), 75);
  const clamped = T.adjust(t, -200, 1000);
  assert.equal(T.remaining(clamped, 1000), 0, 'never ends before now');
  assert.equal(T.display(65.2), '1:06');
  assert.equal(T.display(-5), '0:00');
});

test('ACCEPTANCE: timer stays accurate across a 60 s screen lock (timestamp based)', () => {
  const t = T.startTimer(120, 'bench', 0);
  // No ticks happen while locked; only the end timestamp matters.
  assert.equal(T.remaining(t, 60000), 60);
  assert.equal(T.isOver(T.startTimer(45, null, 0), 60000), true);
});

test('PRs count once per lift', () => {
  const prs = [{ exId: 'a', type: 'reps' }, { exId: 'a', type: 'e1rm' }, { exId: 'a', type: 'weight' }, { exId: 'b', type: 'weight' }];
  assert.deepEqual(S.bestPRsByLift(prs).map((p) => [p.exId, p.type]), [['a', 'e1rm'], ['b', 'weight']]);
  assert.equal(S.liftsWithPRs([{ prs }, { prs: [] }, {}]), 2);
});

test('bodyweight exercises chart best reps', () => {
  const ws = [W('1', '2026-11-01', 'pushup', [[0, 12], [0, 15]]), W('2', '2026-11-04', 'pushup', [[0, 18]]), W('3', '2026-11-04', 'bench', [[60, 5]])];
  assert.equal(S.isBodyweightOnly('pushup', ws), true);
  assert.equal(S.isBodyweightOnly('bench', ws), false);
  const was = [W('1', '2026-11-01', 'pullup', [[80, 8]]), W('2', '2026-11-04', 'pullup', [[0, 8]])];
  assert.equal(S.isBodyweightOnly('pullup', was), true, 'the last time decides');
  assert.equal(S.isBodyweightOnly('pullup', [...was].reverse()), true, 'in any order');
  assert.equal(S.isBodyweightOnly('pullup', was.slice(0, 1)), false);
  assert.equal(S.isBodyweightOnly('none', was), false);
  assert.deepEqual(S.repsSeries('pushup', ws), [{ x: '2026-11-01', y: 15 }, { x: '2026-11-04', y: 18 }]);
});

test('a record says what was done and what it beat', () => {
  const say = (p) => Object.values(recordText({ exId: 'row_bb', ...p }, 'kg'));
  const twice = (w) => [{ ...w, id: '0', date: '2026-10-28' }, w];
  const [w1, w2] = [W('1', '2026-11-01', 'row_bb', [[30, 10]]), W('2', '2026-11-04', 'row_bb', [[36, 10]])];
  assert.deepEqual(say(S.bestPRsByLift(S.detectPRs(w2, twice(w1)))[0]), ['36 kg × 10: your strongest set yet', 'Worth about 48 kg for one rep, up from 40 kg']);
  assert.deepEqual(say({ type: 'weight', kg: 40, reps: 14, previous: 35 }), ['40 kg: your heaviest yet', 'Up from 35 kg']);
  const [l1, l2] = [W('1', '2026-11-01', 'row_bb', [[30, 13]]), W('2', '2026-11-04', 'row_bb', [[30, 15]])];
  assert.deepEqual(say(S.bestPRsByLift(S.detectPRs(l2, twice(l1)))[0]), ['30 kg × 15: your strongest set yet', 'Better than 30 kg × 13'], 'no estimated max past 12 reps');
  assert.deepEqual(say({ exId: 'pushup', type: 'reps', kg: 0, reps: 12, previous: 9 }), ['12 reps: your most yet', 'Up from 9 reps']);
  assert.deepEqual(say({ exId: 'plank', type: 'reps', kg: 0, reps: 60, previous: 45 }), ['60 sec: your longest yet', 'Up from 45 sec']);
  assert.deepEqual(say({ exId: 'assisted_pullup', type: 'weight', kg: 35, reps: 8, previous: 40 }), ['35 kg help: the least yet', 'Down from 40 kg']);
  assert.equal(recordText({ exId: 'pullup', type: 'weight', kg: 5, reps: 5, previous: 0 }, 'kg').was, null, 'nothing to compare the first added weight with');
});

test('the best set on every exercise', () => {
  const ws = [
    W('3', '2026-11-09', 'row_bb', [[40, 3], [36, 10]]), W('1', '2026-11-01', 'row_bb', [[30, 10], [36, 10]]), W('2', '2026-11-04', 'curl_bb', [[15, 15], [12, 20]]),
    W('4', '2026-11-04', 'pushup', [[0, 9], [0, 12]]), W('5', '2026-11-05', 'plank', [[0, 60]]), W('6', '2026-11-05', 'assisted_pullup', [[40, 8], [35, 6], [35, 8]]),
  ];
  ws[4].exercises[0].timed = true;
  const best = Object.fromEntries(S.bestSets(ws).map((b) => [b.exId, [b.kg, b.reps, b.date, b.heaviest]]));
  assert.deepEqual(best.row_bb, [36, 10, '2026-11-01', { kg: 40, reps: 3 }], 'the strongest set, when it was first done, and the most ever lifted');
  assert.deepEqual(best.curl_bb, [15, 15, '2026-11-04', null], 'the heavier of two long sets');
  assert.deepEqual(best.pushup, [0, 12, '2026-11-04', null]);
  assert.deepEqual(best.plank, [0, 60, '2026-11-05', null]);
  assert.deepEqual(best.assisted_pullup, [35, 8, '2026-11-05', null], 'the least help');
  assert.deepEqual(S.bestSets([]), []);
  const undone = W('7', '2026-11-05', 'dead', [[60, 5]]);
  undone.exercises[0].sets[0].done = false;
  assert.deepEqual(S.bestSets([undone]), []);
});

test('a workout put in later goes where its date says, and the records after it follow', () => {
  const ws = S.recomputeAllPRs([W('1', '2026-11-01', 'x', [[60, 8]]), W('2', '2026-11-03', 'x', [[60, 8]]), W('4', '2026-11-08', 'x', [[62.5, 8]])]);
  assert.equal(ws[2].prs.length > 0, true);
  const more = S.putWorkout(ws, W('3', '2026-11-05', 'x', [[70, 8]]));
  assert.deepEqual(more.map((w) => [w.id, w.prs.length > 0]), [['1', false], ['2', false], ['3', true], ['4', false]]);
  const moved = S.putWorkout(more, { ...more[2], date: '2026-11-10' });
  assert.deepEqual(moved.map((w) => [w.id, w.prs.length > 0]), [['1', false], ['2', false], ['4', true], ['3', true]]);
});

test('the history of an exercise: everything done, with the estimate the graph uses', () => {
  const W = (id, date, sets, o = {}) => ({ id, date, endedAt: Number(id), place: 'gym', exercises: [{ exId: 'lat_pulldown', sets: sets.map(([kg, reps, x]) => ({ kg, reps, done: true, warmup: false, ...x })), ...o }] });
  const ws = [W('1', '2026-12-24', [[20, 8, { warmup: true }], [32, 10], [32, 10], [32, 9]]), W('3', '2026-12-28', [[45, 10], [45, 8], [30, 5, { drop: true }]]), W('2', '2026-12-26', [[25, 10]], { eased: true }), W('4', '2026-12-28', [[40, 5]])];
  const graph = S.liftedSeries('lat_pulldown', ws);
  assert.deepEqual(graph.map((p) => [p.x, p.y, Math.round(p.est)]), [['2026-12-24', 32, 44], ['2026-12-28', 45, 60]], 'the heaviest really lifted, and the estimate');
  const all = S.sessionsOf('lat_pulldown', ws);
  assert.deepEqual(all.map((s) => s.id), ['4', '3', '2', '1'], 'newest first');
  assert.deepEqual(all.map((s) => s.est && Math.round(s.est)), [null, 60, null, 44], 'only what the graph shows');
  assert.deepEqual(all.filter((s) => s.est).map((s) => s.est).reverse(), graph.map((p) => p.est));
  assert.deepEqual(setLinesText(all[1].sets, 'kg'), ['45 kg × 10, 8', 'drop 30 kg × 5']);
  assert.deepEqual(setLinesText(all[3].sets, 'kg'), ['32 kg × 10, 10, 9'], 'warm-ups left out');
  assert.deepEqual([setLinesText([{ kg: 0, reps: 12 }, { kg: null, reps: 9 }], 'kg'), setLinesText([{ kg: 24, reps: 45 }], 'kg', true), setLinesText([{ kg: 0, reps: 1 }], 'kg')], [['12, 9 reps'], ['24 kg × 45 sec'], ['1 rep']]);
});

const sets = (...xs) => xs.map(([kg, reps, o]) => ({ kg, reps, done: true, warmup: false, ...o }));
const once = (...xs) => Math.round(S.onceFrom(sets(...xs)).y * 10) / 10;

test('what could be lifted once counts every set, not only the best one', () => {
  assert.deepEqual([once([20, 10], [20, 10], [30, 10], [40, 12]), once([40, 10], [40, 10], [40, 10], [40, 10])], [56, 56.7], 'four 10s say more than one 12, after lighter sets');
  assert.ok(once([40, 10]) < once([40, 10], [40, 10]) && once([40, 10], [40, 10]) < once([40, 10], [40, 10], [40, 10]));
  assert.equal(once(...Array(4).fill([40, 10])), once(...Array(9).fill([40, 10])), 'three before it at most');
  assert.equal(once([100, 1], [100, 1], [100, 1]), 100, 'one rep is no estimate');
  assert.equal(once([40, 1], [40, 1], [40, 1], [40, 10]), Math.round(S.worth(40, 10.3) * 10) / 10, 'a single before it hardly tires anyone');
  assert.equal(once([60, 5], [40, 8, { drop: true }], [40, 8, { warmup: true }]), once([60, 5]), 'warm-ups and drop sets don\'t count');
  assert.ok(once([100, 10], [100, 10], [100, 10], [102.5, 10]) >= once([100, 10], [100, 10], [100, 10], [100, 10]), 'going up for the last set never says less');
  assert.deepEqual([S.onceFrom([]).y, S.onceFrom(sets([40, 15]), 12).y], [0, 0]);
});

test('going all out, later sets never say more than the first one did', () => {
  // Three sets with a weight good for 10: 18.2, 21.4 and 23.9 reps in all, with rests of 1, 2 and 3 minutes. Each set is taken to lose the same share.
  for (const total of [18.2, 21.4, 23.9]) {
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 40; i++) { const q = (lo + hi) / 2; if (10 * (1 + q + q * q) < total) lo = q; else hi = q; }
    assert.ok(Math.abs(S.onceFrom(sets([60, 10], [60, 10 * lo], [60, 10 * lo * lo])).y - S.worth(60, 10)) < 1e-9, String(total));
  }
});

test('the estimate on a lift\'s graph doesn\'t drop for one day of fewer reps, only when it keeps happening', () => {
  const day = (d, ...xs) => ({ id: d, date: d, endedAt: 1, exercises: [{ exId: 'squat_bb', repMin: 8, sets: sets(...xs) }] });
  const est = (...ws) => S.liftedSeries('squat_bb', ws).map((p) => Math.round(p.est));
  assert.deepEqual(est(day('2026-12-26', [20, 10], [20, 10], [30, 10], [40, 12]), day('2026-12-31', [40, 10], [40, 10], [40, 10], [40, 10])), [56, 57]);
  assert.deepEqual(est(day('2026-12-01', [40, 12]), day('2026-12-05', [40, 9]), day('2026-12-09', [40, 9])), [56, 56, 52]);
  assert.deepEqual(est(day('2026-12-01', [40, 12]), day('2026-12-05', [42.5, 8]), day('2026-12-09', [42.5, 8])), [56, 56, 56], 'more weight for the reps asked is never a loss');
});
