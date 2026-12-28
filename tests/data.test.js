import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY, ACTIVITIES, MUSCLES, EQUIPMENT, PATTERNS, defaultProfiles, guessPattern } from '../js/data.js';
import { textScale } from '../js/util.js';
import { availableExercises, isAvailable } from '../js/engine.js';

const [gym, home] = defaultProfiles();

test('library has 80+ exercises with unique ids', () => {
  assert.ok(LIBRARY.length >= 80);
  assert.equal(new Set(LIBRARY.map((e) => e.id)).size, LIBRARY.length);
});

test('every exercise uses valid muscles, tags, types and patterns', () => {
  for (const e of LIBRARY) {
    assert.ok(MUSCLES.includes(e.primary), `${e.id} primary`);
    for (const m of e.secondary) assert.ok(MUSCLES.includes(m), `${e.id} secondary ${m}`);
    assert.ok(['compound', 'isolation'].includes(e.type), `${e.id} type`);
    assert.ok(PATTERNS.includes(e.pattern), `${e.id} pattern ${e.pattern}`);
    assert.ok(Array.isArray(e.equip) && e.equip.length, `${e.id} equip`);
    for (const alt of e.equip) for (const t of alt) assert.ok(EQUIPMENT.includes(t), `${e.id} tag ${t}`);
  }
});

test('alternatives resolve to real exercises with the same primary muscle', () => {
  const byId = Object.fromEntries(LIBRARY.map((e) => [e.id, e]));
  for (const e of LIBRARY) for (const a of e.alternatives) {
    assert.ok(byId[a], `${e.id} -> ${a} missing`);
    assert.equal(byId[a].primary, e.primary, `${e.id} -> ${a} different muscle`);
  }
});

test('gym profile has a compound for every muscle except calves/core/biceps/forearms', () => {
  const avail = availableExercises(LIBRARY, gym);
  for (const m of MUSCLES) {
    assert.ok(avail.some((e) => e.primary === m), `gym has ${m}`);
    if (!['calves', 'core', 'biceps', 'forearms'].includes(m)) assert.ok(avail.some((e) => e.primary === m && e.type === 'compound'), `gym compound ${m}`);
  }
});

test('home starts with no equipment, and every muscle still has something to do', () => {
  assert.deepEqual(home.equipment, ['bodyweight', 'outdoors']);
  const avail = availableExercises(LIBRARY, home);
  for (const m of MUSCLES) {
    const n = avail.filter((e) => e.primary === m).length;
    assert.ok(n >= (['biceps', 'forearms'].includes(m) ? 1 : 2), `home has only ${n} ${m} exercises`);
  }
  assert.ok(!avail.some((e) => e.equip.every((alt) => alt.some((t) => ['barbell', 'dumbbell', 'bench', 'cable', 'machine', 'bands'].includes(t)))));
});

test('activities are valid and home has steady and interval options', () => {
  assert.equal(new Set(ACTIVITIES.map((a) => a.id)).size, ACTIVITIES.length);
  for (const a of ACTIVITIES) for (const alt of a.equip) for (const t of alt) assert.ok(EQUIPMENT.includes(t), `${a.id} ${t}`);
  const homeActs = ACTIVITIES.filter((a) => isAvailable(a, home));
  assert.ok(homeActs.some((a) => a.intensities.includes('steady')));
  assert.ok(homeActs.some((a) => a.intensities.includes('intervals')));
  // Low impact first
  const firstHigh = ACTIVITIES.findIndex((a) => a.impact === 'high');
  assert.ok(ACTIVITIES.slice(firstHigh).every((a) => a.impact === 'high'));
});

test('a person\'s own exercise gets a sensible movement without being asked', () => {
  for (const m of MUSCLES) for (const type of ['compound', 'isolation']) assert.ok(PATTERNS.includes(guessPattern({ name: 'My move', primary: m, type })), `${m} ${type}`);
  assert.equal(guessPattern({ name: 'Neutral-grip pulldown', primary: 'back', type: 'compound' }), 'v_pull');
  assert.equal(guessPattern({ name: 'Reverse fly', primary: 'shoulders', type: 'isolation' }), 'rear_delt');
  const wrong = LIBRARY.filter((e) => guessPattern(e) !== e.pattern).map((e) => e.id);
  assert.ok(wrong.length <= LIBRARY.length * 0.06, `library misses: ${wrong.join(', ')}`);
});

test('text scale follows the iPhone size within limits', () => {
  assert.equal(textScale(17), 1);
  assert.equal(textScale(23), 1.353);
  assert.equal(textScale(53), 1.5);
  assert.equal(textScale(53, 320), 1.2);
  assert.equal(textScale(10), 0.88);
  assert.equal(textScale(NaN), 1);
});
