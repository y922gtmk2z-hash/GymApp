import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityByDay } from '../js/stats.js';
import * as CSV from '../js/csv.js';

const W = (date, exId, sets, extra = {}) => ({ id: date + exId, date, endedAt: 1, name: 'Upper, A', exercises: [{ exId, note: 'felt "good"', sets: sets.map(([kg, reps, warmup = false]) => ({ kg, reps, done: true, warmup })) }], cardio: [], prs: [], ...extra });

test('activity by day', () => {
  const a = activityByDay([W('2026-11-16', 'x', []), W('2026-11-16', 'y', []), W('2025-01-01', 'z', [])], '2026-11-19', 4);
  assert.equal(a.from, '2026-10-26');
  assert.deepEqual(a.days, { '2026-11-16': 2 });
});

test('CSV escaping and rows', () => {
  assert.equal(CSV.cell('a,b'), '"a,b"');
  assert.equal(CSV.cell('say "hi"'), '"say ""hi"""');
  assert.equal(CSV.cell(null), '');
  const csv = CSV.setsCsv([W('2026-11-16', 'bench_bb', [[20, 10, true], [60, 8]])], { exercise: () => 'Bench, barbell' });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines[0], 'date,workout,exercise,set,type,weight_kg,reps,reps_in_reserve,note,seconds');
  assert.equal(lines[1], '2026-11-16,"Upper, A","Bench, barbell",W,warm-up,20,10,,"felt ""good""",');
  const hold = CSV.setsCsv([{ date: '2026-11-16', name: 'x', exercises: [{ exId: 'plank', timed: true, sets: [{ kg: 0, reps: 45 }] }] }], { exercise: () => 'Plank' }).trim().split('\r\n')[1];
  assert.equal(hold, '2026-11-16,x,Plank,1,working,0,,,,45', 'seconds have their own column');
  assert.ok(lines[2].includes(',1,working,60,8,'));
  assert.ok(csv.endsWith('\r\n'));
  const c = CSV.checkinsCsv([{ date: '2026-11-02', weightKg: 80 }, { date: '2026-11-01', restingHr: 55 }]).trim().split('\r\n');
  assert.equal(c[1], '2026-11-01,,55,,,,,,,,,,');
  assert.match(CSV.cardioCsv([W('2026-11-16', 'x', [], { cardio: [{ activityId: 'walk', minutes: 30, intensity: 'steady' }] })], { activity: () => 'Brisk walk' }), /Brisk walk,30,,,steady/);
});
