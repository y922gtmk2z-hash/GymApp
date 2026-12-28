import { test } from 'node:test';
import assert from 'node:assert/strict';
import { report } from '../js/report.js';
import { withSampleData } from '../js/sample.js';
import { defaults } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';

const today = '2026-12-28';
const entry = (exId, sets, o = {}) => ({ exId, note: '', repMin: 8, repMax: 12, sets: sets.map(([kg, reps, x]) => ({ kg, reps, done: true, warmup: false, ...x })), ...o });
const workout = (date, exercises, o = {}) => ({ id: date, date, endedAt: 1, durationSec: 3000, place: 'gym', name: 'Back', note: '', cardio: [], prs: [], exercises, ...o });
const state = (o) => ({ ...defaults(), ...o });

test('the file for Claude has goals, plan and every workout, in names and never ids', () => {
  const st = withSampleData(defaults(), today);
  st.liftGoals = [{ id: 'g', exId: 'bench_bb', kind: 'kg', start: 50, target: 80, from: '2026-12-01', by: '2027-06-01', plan: true }, { id: 'h', exId: 'pullup', kind: 'reps', start: 0, target: 1, from: '2026-12-01', by: '2027-06-01', plan: true }];
  const text = report(st, today);
  for (const part of ['How to read it', 'About me', 'Goals', 'My plan', 'Each exercise so far', 'Every workout, oldest first']) assert.ok(text.includes(`\n## ${part}\n`), part);
  assert.match(text, /Barbell bench press: 80 kg for 1 rep by 1 Jun 2027\. Started at about 50 kg for 1 rep/);
  assert.match(text, /Pull-up: 1 rep by 1 Jun 2027\. Started at 0 reps/);
  assert.equal(text.match(/^### \w{3} \d/gm).length, st.workouts.length);
  for (const { id } of LIBRARY.filter((e) => e.id.includes('_'))) assert.ok(!text.includes(id), id);
  assert.doesNotMatch(text, /undefined|NaN|\bnull\b|\[object/);
});

test('it says what each number means, so an easy day is never read as getting weaker', () => {
  const st = state({ workouts: [
    workout('2026-12-24', [entry('lat_pulldown', [[20, 8, { warmup: true }], [32, 10], [32, 9]])]),
    workout('2026-12-26', [entry('lat_pulldown', [[25, 10]], { eased: true }), entry('assisted_pullup', [[40, 6]]), entry('pullup', [[5, 3], [0, 4]]), entry('farmer_hold', [[24, 45]], { timed: true })], { note: 'Sore\n## elbow' }),
    workout('2026-12-28', [entry('lat_pulldown', [[45, 10], [30, 5, { drop: true }]])]),
  ] });
  const text = report(st, today);
  assert.match(text, /- Lat pulldown: 32 kg × 10, 9\n/, 'warm-ups left out');
  assert.match(text, /- Lat pulldown: 25 kg × 10 \(lighter on purpose\)/);
  assert.match(text, /- Lat pulldown: 45 kg × 10; drop 30 kg × 5/);
  assert.match(text, /40 kg of help × 6/);
  assert.match(text, /- Pull-up: 5 kg added × 3; 4 reps/);
  assert.match(text, /24 kg × 45 sec/);
  assert.match(text, /\| Lat pulldown \| 3 \| 32 kg × 10, 9 \(24 Dec 2026\) \| 45 kg × 10 \(28 Dec 2026\) \| 45 kg × 10 \| 43 kg → 60 kg \|/);
  assert.match(text, /\| Pull-up \|.*\| – \|\n/, 'no max from an added weight');
  assert.match(text, /less is harder/);
  assert.match(text, /- Note: Sore ## elbow/, 'a note stays on its line');
});

test('with nothing logged it still makes sense, and lb stays lb', () => {
  const st = state({});
  st.settings.units = 'lb';
  assert.doesNotMatch(report(st, today), /Every workout|undefined|null/);
  st.workouts = [workout(today, [entry('bench_bb', [[60, 5]])])];
  assert.match(report(st, today), /Barbell bench press: [\d.]+ lb × 5/);
  assert.doesNotMatch(report(st, today), /\d kg/);
});
