import test from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY, ACTIVITIES, isTimed } from '../js/data.js';
import { howTo, cardioHowTo } from '../js/howto.js';
import { joints, poseSvg, cropFor } from '../js/figure.js';
import { exerciseLevels } from '../js/bodymap.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

test('every built-in exercise has steps, something to avoid and a diagram', () => {
  for (const ex of LIBRARY) {
    const g = howTo(ex.id);
    assert.ok(g, `${ex.id} has no how-to`);
    assert.equal(g.steps.length, 4, ex.id);
    for (const t of [...g.steps, g.avoid]) assert.match(t, /^[A-Z].*\.$/s, `${ex.id}: ${t}`);
    assert.ok(g.frames.length === (isTimed(ex.id) ? 1 : 2), ex.id);
  }
  for (const a of ACTIVITIES) assert.ok(cardioHowTo(a.id)?.length >= 3, a.id);
  assert.equal(howTo('c_custom'), null);
  assert.equal(howTo('constructor'), null);
});

test('figures keep human proportions and hands and feet reach what they hold', () => {
  for (const ex of LIBRARY) for (const [label, pose] of howTo(ex.id).frames) {
    const j = joints(pose);
    const tag = `${ex.id} ${label}`;
    assert.ok(j.miss <= 1, `${tag} misses by ${j.miss}`);
    if (pose.front) for (const s of ['', 'L']) {
      assert.ok(dist(j['sh' + s], j['elbow' + s]) <= 15 && dist(j['elbow' + s], j['hand' + s]) <= 13.6, `${tag} arm too long`);
      assert.ok(dist(j[s ? 'hipL' : 'hipR'], j['knee' + s]) <= 20 && dist(j['knee' + s], j['foot' + s]) <= 19, `${tag} leg too long`);
    }
    if (!pose.turn && howTo(ex.id).gear.some((x) => x[0] === 'floor')) for (const [k, q] of Object.entries(j)) if (Array.isArray(q)) assert.ok(q[1] <= 91.5, `${tag}: ${k} is below the floor`);
  }
});

test('each diagram renders cleanly, fits its crop and shows the main muscle', () => {
  for (const ex of LIBRARY) {
    const g = howTo(ex.id);
    const box = cropFor(g.frames.map((x) => x[1]), g.gear);
    assert.ok(box.every(Number.isFinite) && box[2] / box[3] > 0.8 && box[2] / box[3] < 1.45, `${ex.id} crop ${box}`);
    for (const [, pose] of g.frames) {
      const svg = poseSvg(pose, g.gear, exerciseLevels(ex), box);
      assert.doesNotMatch(svg, /NaN|undefined|Infinity/, ex.id);
      assert.match(svg, /bm-m l3/, `${ex.id} does not show its main muscle`);
      if (!pose.turn) for (const q of Object.values(joints(pose))) if (Array.isArray(q)) assert.ok(q[0] >= box[0] && q[0] <= box[0] + box[2] && q[1] >= box[1], `${ex.id} is cut off`);
    }
  }
});
