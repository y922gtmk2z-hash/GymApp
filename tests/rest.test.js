import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/routine.js';
import * as T from '../js/timer.js';
import { defaults, migrate, validate, VERSION, DEFAULT_REST, SHORT_REST } from '../js/schema.js';
import { withSampleData } from '../js/sample.js';

const today = '2026-03-11';
const lifts = (s) => s.routine.sessions.flatMap((d) => d.exercises);
const planned = (s, from) => Object.values(s.plans).flatMap((p) => p.sessions.filter((x) => (x.date || '9999') >= from).flatMap((x) => x.exercises));

/** The example, with the rests everyone had once. */
const shortRests = () => { const s = defaults(); s.settings.restDefaults = { compound: SHORT_REST, isolation: SHORT_REST }; return withSampleData(s, today); };

test('new plans rest 90 seconds after big lifts and 60 after small ones, or 30 when that\'s chosen', () => {
  assert.deepEqual([DEFAULT_REST, SHORT_REST], [{ compound: 90, isolation: 60 }, 30]);
  assert.ok(lifts(withSampleData(defaults(), today)).every((e) => e.restSec === DEFAULT_REST[e.type]));
  assert.ok(lifts(shortRests()).every((e) => e.restSec === 30));
  assert.ok(T.QUICK_CHIPS.includes(30));
});

test('someone who already has 30 seconds keeps it', () => {
  const s = shortRests();
  const m = migrate(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(m.settings.restDefaults, { compound: 30, isolation: 30 });
  assert.ok(lifts(m).every((e) => e.restSec === 30));
});

test('an existing plan moves to 30 seconds and keeps rests set by hand', () => {
  const s = withSampleData(defaults(), today);
  s.version = 4;
  s.settings.restDefaults = { compound: null, isolation: null };
  const day = s.routine.sessions[0].exercises;
  const byGoal = (e) => { e.restSec = e.type === 'compound' ? 90 : 60; };
  lifts(s).forEach(byGoal);
  planned(s, '2000-01-01').forEach(byGoal);
  day[0].restSec = 200; // edited in the plan
  s.settings.restOverrides = { [day[1].exId]: 105 };
  const m = migrate(JSON.parse(JSON.stringify(s)));
  assert.equal(m.version, VERSION);
  assert.deepEqual(validate(m), []);
  assert.deepEqual(m.settings.restDefaults, { compound: 30, isolation: 30 });
  const after = m.routine.sessions[0].exercises;
  assert.equal(after[0].restSec, 200);
  assert.equal(after[1].restSec, 105);
  assert.ok(after.slice(2).every((e) => e.restSec === 30));
  assert.ok(planned(m, today).filter((e) => e.exId !== day[1].exId).every((e) => e.restSec === 30));
});

test('defaults someone chose are not reset', () => {
  const s = withSampleData(defaults(), today);
  s.version = 4;
  s.settings.restDefaults = { compound: 150, isolation: null };
  assert.deepEqual(migrate(s).settings.restDefaults, { compound: 150, isolation: 30 });
});

test('changing rest for every exercise reaches the plan but not the past', () => {
  const s = shortRests();
  s.settings.restOverrides = { squat_bb: 180 };
  const old = JSON.stringify(Object.values(s.plans).flatMap((p) => p.sessions.filter((x) => x.date < today)));
  const n = R.setRest(s, 60, { all: true });
  assert.deepEqual(n.settings.restDefaults, { compound: 60, isolation: 60 });
  assert.deepEqual(n.settings.restOverrides, {});
  assert.ok(lifts(n).every((e) => e.restSec === 60));
  assert.ok(planned(n, today).every((e) => e.restSec === 60));
  assert.equal(JSON.stringify(Object.values(n.plans).flatMap((p) => p.sessions.filter((x) => x.date < today))), old);
  assert.ok(lifts(s).every((e) => e.restSec === 30), 'input untouched');
});

test('changing rest for one exercise leaves the others', () => {
  const s = shortRests();
  const id = lifts(s)[0].exId;
  const n = R.setRest(s, 120, { exId: id });
  assert.equal(n.settings.restOverrides[id], 120);
  assert.ok(lifts(n).every((e) => e.restSec === (e.exId === id ? 120 : 30)));
});

test('changing rest for big lifts skips small lifts and rests set by hand', () => {
  const s = shortRests();
  const big = lifts(s).filter((e) => e.type === 'compound');
  big[0].restSec = 200;
  const n = R.setRest(s, 90, { type: 'compound' });
  assert.equal(lifts(n).find((e) => e.exId === big[0].exId).restSec, 200);
  assert.ok(lifts(n).filter((e) => e.type === 'isolation').every((e) => e.restSec === 30));
  assert.equal(lifts(n).find((e) => e.exId === big[1].exId).restSec, 90);
});

test('a running rest follows a change, counting time already rested', () => {
  assert.ok(T.QUICK_CHIPS.includes(30));
  const t = T.startTimer(30, null, 0);
  const longer = T.retime(t, 90, 20000);
  assert.equal(T.remaining(longer, 20000), 70);
  assert.equal(longer.durationSec, 90);
  const shorter = T.retime(T.startTimer(120, null, 0), 30, 50000);
  assert.ok(T.isOver(shorter, 50000));
  assert.equal(shorter.alerted, false);
});

test('a hold counts down from its start, after time to get into position', () => {
  const { startHold, holdState, READY_SEC } = T;
  const at = (sec, hold = startHold(0, 1, 'plank', 30, 0)) => { const { phase, left, held } = holdState(hold, sec * 1000); return [phase, left, held]; };
  assert.deepEqual(at(0), ['ready', READY_SEC, 0]);
  assert.deepEqual(at(READY_SEC - 0.5), ['ready', 1, 0]);
  assert.deepEqual(at(READY_SEC), ['hold', 30, 0]);
  assert.deepEqual(at(READY_SEC + 12.4), ['hold', 18, 12]);
  assert.deepEqual(at(READY_SEC + 30), ['done', 0, 30]);
  assert.deepEqual(at(9999), ['done', 0, 30], 'a locked phone never adds to it');
});

test('a side plank does the second side for as long as the first', () => {
  const { startHold, holdState, otherSide, READY_SEC, SWITCH_SEC } = T;
  const first = startHold(0, 1, 'side_plank', 30, 0);
  const end = (READY_SEC + 30) * 1000;
  const second = otherSide(first, 30, end + 400);
  assert.equal(second.side, 2);
  assert.equal(second.sec, 30);
  assert.deepEqual(holdState(second, end), { phase: 'ready', left: SWITCH_SEC, held: 0 });
  assert.equal(holdState(second, end + (SWITCH_SEC + 30) * 1000).phase, 'done');
  assert.equal(holdState(otherSide(first, 30, end + 600000), end + 600000).phase, 'done', 'both sides are over by the time a locked phone is opened');
  const short = otherSide(first, 12, 17000);
  assert.deepEqual([short.sec, short.aim, short.startAt], [12, 30, 17000 + SWITCH_SEC * 1000]);
});

test('sound comes back on with a tap after the app was left', () => {
  const log = [];
  class Fake {
    constructor() { this.state = 'suspended'; this.currentTime = 0; log.push('new'); Fake.last = this; }
    resume() { this.state = 'running'; log.push('resume'); return Promise.resolve(); }
    createBuffer() { return {}; }
    createBufferSource() { return { connect() {}, start() {} }; }
  }
  globalThis.AudioContext = Fake;
  try {
    T.unlockAudio(); T.unlockAudio();
    assert.deepEqual(log, ['new', 'resume'], 'nothing more to do while it\'s on');
    for (const state of ['interrupted', 'suspended']) { Fake.last.state = state; T.unlockAudio(); assert.equal(Fake.last.state, 'running', state); }
    Fake.last.state = 'closed';
    T.unlockAudio();
    assert.equal(log.filter((x) => x === 'new').length, 2);
  } finally { delete globalThis.AudioContext; }
});
