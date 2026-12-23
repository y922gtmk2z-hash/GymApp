import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/day.js';
import { exerciseHistory, REASON_TEXT, suggestNext } from '../js/engine.js';
import { LIBRARY } from '../js/data.js';

const ex = LIBRARY.find((e) => e.equip[0]?.includes('barbell') && e.type === 'compound');
const exOf = (id) => LIBRARY.find((e) => e.id === id);
const set = (kg, reps, o = {}) => ({ kg, reps, done: false, warmup: false, ...o });
const entry = (o = {}) => ({ exId: ex.id, repMin: 6, repMax: 10, restSec: 30, suggestion: { kg: 100, reps: [8, 8, 8, 8], reason: 'reps' }, sets: [set(50, 5, { warmup: true }), set(100, 8), set(100, 8), set(100, 8), set(100, 8)], ...o });

test('short sleep counts only when it was just logged', () => {
  const m = (date, sleepHrs) => [{ date, sleepHrs }];
  assert.equal(D.shortSleep(m('2026-03-11', 5.2), '2026-03-11'), 5.2);
  assert.equal(D.shortSleep(m('2026-03-10', 5.2), '2026-03-11'), 5.2);
  assert.equal(D.shortSleep(m('2026-03-08', 5.2), '2026-03-11'), null);
  assert.equal(D.shortSleep(m('2026-03-11', 7.5), '2026-03-11'), null);
  assert.equal(D.shortSleep([], '2026-03-11'), null);
});

test('a rough day takes 10% and one set off, once', () => {
  const src = entry();
  const [e] = D.ease([src], exOf, 'kg');
  assert.deepEqual(e.sets.map((s) => s.kg), [45, 90, 90, 90]);
  assert.equal(e.suggestion.reason, 'rough');
  assert.equal(src.sets.length, 5, 'the original is untouched');
  assert.deepEqual(D.ease([e], exOf, 'kg')[0], e);
  assert.equal(D.ease([entry({ sets: [set(100, 8), set(100, 8)] })], exOf, 'kg')[0].sets.length, 2, 'never below two sets');
  const [body] = D.ease([entry({ suggestion: { kg: 0, reps: [10, 10, 10], reason: 'reps' }, sets: [set(0, 10), set(0, 10), set(0, 10)] })], exOf, 'kg');
  assert.deepEqual(body.sets.map((s) => s.reps), [8, 8]);
  const t = entry({ test: { target: 100 } });
  assert.equal(D.ease([t], exOf, 'kg')[0], t);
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
