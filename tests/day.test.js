import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/day.js';
import { retarget } from '../js/routine.js';
import { setText, setsText, usesWeight } from '../js/units.js';
import { exerciseHistory, reasonText, REASON_TEXT, suggestNext } from '../js/engine.js';
import { LIBRARY } from '../js/data.js';

const ex = LIBRARY.find((e) => e.equip[0]?.includes('barbell') && e.type === 'compound');
const exOf = (id) => LIBRARY.find((e) => e.id === id);
const set = (kg, reps, o = {}) => ({ kg, reps, done: false, warmup: false, ...o });
const entry = (o = {}) => ({ exId: ex.id, repMin: 6, repMax: 10, restSec: 30, suggestion: { kg: 100, reps: [8, 8, 8, 8], reason: 'reps' }, sets: [set(50, 5, { warmup: true }), set(100, 8), set(100, 8), set(100, 8), set(100, 8)], ...o });

test('a light workout takes 15% and one set off, once', () => {
  const src = entry();
  const [e] = D.ease([src], exOf, 'kg');
  assert.deepEqual(e.sets.map((s) => s.kg), [42.5, 85, 85, 85]);
  assert.equal(e.suggestion.reason, 'light');
  assert.equal(src.sets.length, 5, 'the original is untouched');
  assert.deepEqual(D.ease([e], exOf, 'kg')[0], e);
  assert.equal(D.ease([entry({ sets: [set(100, 8), set(100, 8)] })], exOf, 'kg')[0].sets.length, 2, 'never below two sets');
  const [body] = D.ease([entry({ suggestion: { kg: 0, reps: [10, 10, 10], reason: 'reps' }, sets: [set(0, 10), set(0, 10), set(0, 10)] })], exOf, 'kg');
  assert.deepEqual(body.sets.map((s) => s.reps), [8, 8]);
  const t = entry({ test: { target: 100 } });
  assert.equal(D.ease([t], exOf, 'kg')[0], t);
});

test('pushing: one more set on the main lifts, and the next weight where it is nearly earned', () => {
  const src = entry();
  const [a, b] = D.push([src, entry({ exId: 'row_bb' })], { main: [ex.id], soon: { [ex.id]: 102.5 } });
  assert.deepEqual(a.sets.map((s) => [s.kg, s.reps, s.warmup]), [[50, 5, true], ...Array(5).fill([102.5, 6, false])]);
  assert.deepEqual([a.suggestion.kg, a.suggestion.reason, src.sets.length], [102.5, 'push', 5]);
  assert.deepEqual(b, entry({ exId: 'row_bb' }), 'the others stay as planned');
  a.sets[1] = { ...a.sets[1], reps: 4, done: true };
  assert.equal(D.surprise(a, 1, ex, 'kg').kg, 100, 'too heavy: back to the usual weight, not below it');
  const at = (o) => D.push([entry(o)], { main: [], soon: { [ex.id]: 102.5 } })[0].suggestion.kg;
  for (const reason of ['stall', 'stuck', 'rusty', 'repeat', 'increase', 'top_hard']) assert.equal(at({ suggestion: { kg: 100, reps: [8], reason } }), 100, reason);
  for (const o of [{ test: {} }, { eased: true }, { suggestion: null }]) { const e = entry(o); assert.equal(D.push([e], { main: [ex.id], soon: { [ex.id]: 102.5 } })[0], e); }
  assert.equal(D.push([entry({ sets: Array(6).fill(set(100, 8)) })], { main: [ex.id] })[0].sets.length, 6, 'enough already');
});

test('an easy day never asks for more', () => {
  const w = (date, o = {}) => ({ id: date, date, exercises: [{ exId: ex.id, sets: [set(100, 8, { done: true })] }], ...o });
  const easy = (dates, today, o = {}, running = null) => D.takingItEasy({ workouts: dates.map((d) => w(d)), plans: {}, ...o }, today, running);
  const steady = ['2026-03-01', '2026-03-04', '2026-03-08'];
  assert.equal(easy([], '2026-03-10'), false, 'nobody new is coming back from anything');
  assert.equal(easy(steady, '2026-03-10'), false);
  assert.equal(easy(steady, '2026-03-22'), true, 'two weeks off');
  assert.equal(easy([...steady, '2026-03-22', '2026-03-24'], '2026-03-26'), true, 'the first days back');
  assert.equal(easy([...steady, '2026-03-22', '2026-03-24', '2026-03-26'], '2026-03-28'), false);
  assert.equal(easy(steady, '2026-03-10', { plans: { '2026-03-09': { deload: true } } }), true, 'a lighter week');
  for (const o of [{ feel: 'light' }, { feel: 'rough' }, { deload: true }]) assert.equal(easy(steady, '2026-03-10', {}, w('2026-03-10', o)), true);
  const flew = entry({ sets: [set(100, 15, { done: true }), set(100, 8)] });
  assert.equal(D.surprise(flew, 0, ex, 'kg').dir, 'up');
  assert.equal(D.surprise(flew, 0, ex, 'kg', null, { easy: true }), null);
  assert.equal(D.surprise({ ...flew, eased: true }, 0, ex, 'kg'), null);
  assert.equal(D.surprise(entry({ sets: [set(100, 3, { done: true }), set(100, 8)] }), 0, ex, 'kg', null, { easy: true }).dir, 'down', 'less is always offered');
});

test('pushing workout after workout is noticed', () => {
  const w = (date, feel) => ({ id: date, date, exercises: [{}], ...(feel ? { feel } : {}) });
  const run = (...xs) => D.pushedInRow(xs, '2026-03-10');
  assert.equal(run(w('2026-03-01'), w('2026-03-03', 'push'), w('2026-03-05', 'push'), w('2026-03-09', 'push')), 3);
  assert.equal(run(w('2026-03-05', 'push'), w('2026-03-09')), 0);
  assert.equal(run(w('2026-03-01', 'push')), 0, 'rested since');
  assert.equal(run(), 0);
});

test('a rough or lighter session does not set the next one back', () => {
  const w = (date, kg, eased) => ({ id: date, date, exercises: [{ exId: ex.id, repMin: 6, repMax: 10, ...(eased ? { eased } : {}), sets: [set(kg, 10, { done: true }), set(kg, 10, { done: true })] }] });
  const h = exerciseHistory(ex.id, [w('2026-03-01', 100), w('2026-03-08', 90, true)]);
  assert.equal(h.length, 1);
  assert.equal(suggestNext(ex, h, { sets: 2, repMin: 6, repMax: 10 }).kg, 102.5);
});

test('a set far off the plan suggests a new weight for the rest', () => {
  const done = (reps, o) => entry({ sets: [set(100, reps, { done: true, ...o }), set(100, 8), set(100, 8)] });
  assert.deepEqual(D.surprise(done(12), 0, ex, 'kg'), { dir: 'up', kg: 102.5, reps: 6, diff: 2 });
  assert.deepEqual(D.surprise(done(4), 0, ex, 'kg'), { dir: 'down', kg: 90, reps: 6, diff: 2 });
  assert.equal(D.surprise(done(10, { rir: 4 }), 0, ex, 'kg').dir, 'up');
  for (const r of [5, 6, 8, 10, 11]) assert.equal(D.surprise(done(r), 0, ex, 'kg'), null, `${r} reps is close enough`);
  assert.equal(D.surprise({ ...done(12), asked: true }, 0, ex, 'kg'), null);
  assert.equal(D.surprise(done(12), 0, ex, 'kg', 100), null, 'nothing heavier to use');
  assert.equal(D.surprise(entry({ sets: [set(100, 12, { done: true })] }), 0, ex, 'kg'), null, 'no sets left');
  const e = D.retune(done(12), 0, { kg: 102.5, reps: 6 });
  assert.deepEqual(e.sets.map((s) => [s.kg, s.reps]), [[100, 12], [102.5, 6], [102.5, 6]]);
  assert.equal(D.surprise(e, 0, ex, 'kg'), null);
});

test('every reason has an explanation', () => {
  for (const reason of Object.keys(REASON_TEXT)) assert.ok(D.whyWeight({ reason, days: 20 }).length > 20, reason);
  assert.match(D.whyWeight(null), /no history/);
});

test('bodyweight exercises never ask for or mention a weight', () => {
  const by = (id) => LIBRARY.find((e) => e.id === id);
  for (const id of ['pullup', 'pushup', 'inverted_row', 'hanging_leg_raise', 'band_row']) assert.equal(usesWeight(by(id)), false, id);
  for (const id of ['bench_bb', 'lat_pulldown', 'split_squat_db', 'kb_swing']) assert.equal(usesWeight(by(id)), true, id);
  assert.equal(usesWeight(by('split_squat_db'), ['bench', 'bodyweight']), false, 'no dumbbells here');
  assert.equal(usesWeight(by('split_squat_db'), ['bench', 'dumbbell']), true);
  assert.equal(usesWeight(by('bench_bb'), []), true, 'not possible here, but it still has a weight');
  assert.equal(setsText([{ kg: 0, reps: 8 }, { kg: null, reps: 7 }], 'kg'), '8, 7 reps');
  assert.equal(setsText([{ kg: 20, reps: 5, warmup: true }, { kg: 60, reps: 8 }], 'kg'), 'W 20×5, 60×8');
  assert.equal(setText({ kg: 0, reps: 1 }, 'kg'), '1 rep');
  for (const reason of ['reps', 'repeat', 'reps_only', 'top_hard', 'stuck', 'deload', 'layoff', 'rusty', 'short_rest', 'light']) {
    assert.doesNotMatch(reasonText({ kg: 0, reason }), /weight|10%/i, reason);
    if (reason !== 'reps_only') assert.doesNotMatch(D.whyWeight({ kg: 0, reason, days: 20 }), /same weight|10%/i, reason);
  }
  assert.doesNotMatch(D.whyWeight(null, null, false), /weight/);
});

test('changing the style of the plan leaves a goal lift\'s reps alone', () => {
  const ex = (exId) => ({ exId, muscle: 'chest', type: 'compound', sets: 3, repMin: 3, repMax: 6, restSec: 30 });
  const r = { active: true, sessions: [{ id: 'a', exercises: [ex('bench_bb'), ex('incline_bb')] }] };
  const [bench, incline] = retarget(r, 'strength', 'general', {}, ['bench_bb']).sessions[0].exercises;
  assert.deepEqual([bench.repMin, bench.repMax, incline.repMin, incline.repMax], [3, 6, 8, 12]);
});
