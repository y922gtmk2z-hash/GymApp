// The app takes in what someone did off their own bat: when it tired the muscles that are up next, it offers something else first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tiredNext } from '../js/balance.js';
import { newPlan, upNext } from '../js/rotation.js';
import { newDay } from '../js/routine.js';
import { LIBRARY } from '../js/data.js';
import { defaults } from '../js/schema.js';

const today = '2026-12-29', yesterday = '2026-12-28';
const it = (exId, sets) => { const x = LIBRARY.find((e) => e.id === exId); return { exId, muscle: x.primary, type: x.type, sets, repMin: 8, repMax: 12, restSec: 90 }; };
const day = (id, ...xs) => ({ ...newDay({ muscles: [...new Set(xs.map((e) => e.muscle))], exercises: xs }), id });
const chest = day('chest', it('bench_bb', 4), it('cable_fly', 3));
const legs = day('legs', it('squat_bb', 4), it('hack_squat', 3));
const back = day('back', it('row_bb', 4), it('lat_pulldown', 3));
const plan = (...sessions) => { const st = { ...defaults(), onboarded: true }; st.routine = newPlan(st, sessions, { date: '2026-12-20', at: 1 }); return st; };
const did = (date, xs, o = {}) => ({ id: date + xs.map((x) => x.exId), date, startedAt: 1, endedAt: 2, sessionId: null, exercises: xs.map((x) => ({ exId: x.exId, ...(o.eased ? { eased: true } : {}), sets: Array.from({ length: x.sets }, () => ({ kg: 40, reps: 10, done: true })) })), ...o });
const ask = (st, ...ws) => tiredNext({ ...st, workouts: ws }, today, LIBRARY);

test('muscles worked hard yesterday, and up next today: another workout goes first', () => {
  const st = plan(legs, back, chest);
  const mine = did(yesterday, [it('squat_bb', 4), it('ohp_bb', 4), it('curl_bb', 3), it('cable_crunch', 3), it('cable_fly', 1)].filter((x) => x.muscle));
  const next = upNext({ ...st, workouts: [mine] }, today)[0];
  const t = ask(st, mine);
  if (next.id === 'legs') { assert.ok(t.muscles.includes('quads')); assert.equal(t.instead.id, 'back'); } else assert.fail(`up next: ${next.id}`);
});

test('nothing to say when it was light, short, longer ago, for other muscles, or already trained today', () => {
  const st = plan(legs, back, chest);
  const hard = [it('squat_bb', 5), it('ohp_bb', 4), it('curl_bb', 3), it('cable_crunch', 3)];
  assert.ok(ask(st, did(yesterday, hard)));
  assert.equal(ask(st, did(yesterday, hard, { eased: true })), null);
  assert.equal(ask(st, did('2026-12-27', hard)), null);
  assert.equal(ask(st, did(yesterday, [it('leg_press', 2), it('ohp_bb', 4), it('curl_bb', 3), it('cable_crunch', 3)])), null);
  assert.equal(ask(st, did(yesterday, [it('ohp_bb', 4), it('lat_raise_cable', 3)])), null);
  assert.equal(ask(st, did(yesterday, hard), did(today, [it('curl_bb', 3)])), null);
});

test('the plan\'s own workouts are never questioned, nor one picked by hand', () => {
  const st = plan(legs, back, chest);
  const hard = [it('squat_bb', 5), it('ohp_bb', 4), it('curl_bb', 3), it('cable_crunch', 3)];
  assert.equal(ask(st, did(yesterday, hard, { sessionId: 's-2026-12-28-gone' })), null);
  const picked = { ...st, routine: { ...st.routine, pick: { day: 'legs', date: today, at: 5 } } };
  assert.equal(ask(picked, did(yesterday, hard)), null);
});

test('when every workout is hard on them it says so, with nothing to do instead', () => {
  const st = plan(legs, { ...legs, id: 'legs2' });
  const t = ask(st, did(yesterday, [it('squat_bb', 5), it('ohp_bb', 4), it('curl_bb', 3), it('cable_crunch', 3)]));
  assert.equal(t.instead, null);
});

test('no plan, or nothing done, is nothing to say', () => {
  assert.equal(ask({ ...defaults(), routine: null }), null);
  assert.equal(ask(plan(legs, back)), null);
});

test('the next workout counts as it stands: with the tired muscles taken out for next time, there is nothing to say', () => {
  const st = plan(legs, back, chest);
  const hard = [it('squat_bb', 5), it('ohp_bb', 4), it('curl_bb', 3), it('cable_crunch', 3)];
  const plans = { '2026-12-28': { sessions: [{ id: 's-2026-12-28-legs', dayId: 'legs', kind: 'lift', edited: true, exercises: back.exercises }] } };
  assert.equal(ask({ ...st, plans }, did(yesterday, hard)), null);
});
