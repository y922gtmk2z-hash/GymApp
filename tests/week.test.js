import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moveTo, dayLock } from '../js/adapt.js';
import * as R from '../js/routine.js';

const wk = '2026-03-09'; // Monday
const s = (id, date, o = {}) => ({ id, dayId: id, kind: 'lift', name: id.toUpperCase(), date, startTime: '18:00', skipped: false, exercises: [], ...o });
const plan = () => ({ weekStart: wk, sessions: [s('a', '2026-03-09'), s('b', '2026-03-11', { startTime: '07:00' }), s('run', '2026-03-12', { kind: 'cardio', startTime: '12:00' }), s('c', '2026-03-13')] });
const ctx = (o = {}) => ({ today: '2026-03-10', workouts: [], away: [], ...o });
const at = (p) => Object.fromEntries(p.sessions.map((x) => [x.id, x.date.slice(8)]));

test('a free day takes the workout, and its start time goes along', () => {
  const p = plan();
  const r = moveTo(p, 'b', '2026-03-14', ctx());
  assert.equal(r.swapped, null);
  assert.deepEqual(at(r.plan), { a: '09', b: '14', run: '12', c: '13' });
  assert.equal(r.plan.sessions.find((x) => x.id === 'b').startTime, '07:00');
  assert.equal(r.plan.edited, true);
  assert.equal(at(p).b, '11', 'the original is untouched');
});

test('an occupied day swaps, and start times stay with the day', () => {
  const r = moveTo(plan(), 'b', '2026-03-13', ctx());
  assert.equal(r.swapped, 'C');
  assert.deepEqual(at(r.plan), { a: '09', b: '13', run: '12', c: '11' });
  assert.equal(r.plan.sessions.find((x) => x.id === 'b').startTime, '18:00');
  assert.equal(moveTo(plan(), 'b', '2026-03-12', ctx()).swapped, 'RUN', 'cardio swaps too');
});

test('two kinds share a day when a swap would double one up', () => {
  const p = plan();
  p.sessions.push(s('row', '2026-03-11', { kind: 'cardio' }));
  const r = moveTo(p, 'b', '2026-03-12', ctx());
  assert.equal(r.swapped, null);
  assert.equal(at(r.plan).run, '12');
});

test('a missed workout can be moved on, but never pushes another into the past', () => {
  assert.equal(at(moveTo(plan(), 'a', '2026-03-10', ctx()).plan).a, '10');
  assert.deepEqual(moveTo(plan(), 'a', '2026-03-11', ctx()), { ok: false, reason: 'late', other: 'B' });
  const r = moveTo(plan(), 'a', '2026-03-12', ctx());
  assert.equal(at(r.plan).run, '12');
});

test('past, away and finished days are locked, and finished workouts stay put', () => {
  assert.equal(moveTo(plan(), 'b', '2026-03-09', ctx()).reason, 'past');
  assert.equal(moveTo(plan(), 'b', '2026-03-14', ctx({ away: [{ from: '2026-03-14', to: '2026-03-15' }] })).reason, 'away');
  const done = ctx({ today: '2026-03-11', workouts: [{ sessionId: 'b' }] });
  assert.equal(moveTo(plan(), 'c', '2026-03-11', done).reason, 'done');
  assert.equal(moveTo(plan(), 'b', '2026-03-14', done).ok, false);
  assert.equal(dayLock(plan(), '2026-03-13', ctx({ activeId: 'c' })), 'done');
});

test('my plan: days swap or move, keeping one workout a day', () => {
  const r = { active: true, sessions: [{ ...R.newDay(1, { muscles: ['chest'], startTime: '06:00' }), id: 'x' }, { ...R.newDay(3, { muscles: ['back'] }), id: 'y' }] };
  const sw = R.moveDay(r, 'x', 3);
  assert.deepEqual(sw.sessions.map((d) => [d.id, d.weekday, d.startTime]), [['y', 1, '06:00'], ['x', 3, '18:00']]);
  assert.deepEqual(R.moveDay(r, 'x', 5).sessions.map((d) => [d.id, d.weekday, d.startTime]), [['y', 3, '18:00'], ['x', 5, '06:00']]);
  assert.deepEqual(R.moveDay(sw, 'x', 1).sessions, r.sessions, 'swapping back restores it');
});

test('every week: all of this week\'s moves carry over, cardio included', () => {
  const p = plan();
  const routine = { active: true, sessions: [['a', 1], ['b', 3], ['c', 5]].map(([id, w]) => ({ ...R.newDay(w, { muscles: ['chest'] }), id })) };
  let q = moveTo(p, 'b', '2026-03-12', ctx()).plan; // with the run
  q = moveTo(q, 'c', '2026-03-15', ctx()).plan;
  const k = R.keepDays(routine, [{ weekday: 4, minutes: 30 }], p, q);
  assert.deepEqual(k.routine.sessions.map((d) => [d.id, d.weekday]), [['a', 1], ['b', 4], ['c', 7]]);
  assert.deepEqual(k.cardioDays.map((c) => c.weekday), [3]);
  assert.deepEqual(R.keepDays(routine, [], p, p).routine, routine);
});
