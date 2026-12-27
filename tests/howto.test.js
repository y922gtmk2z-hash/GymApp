import test from 'node:test';
import assert from 'node:assert/strict';
import { LIBRARY, ACTIVITIES, isTimed } from '../js/data.js';
import { howTo, cardioHowTo, movesOf, repAt } from '../js/howto.js';
import { between, joints, poseSvg, cropFor } from '../js/figure.js';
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

const POSES = LIBRARY.map((ex) => [ex, howTo(ex.id)]).filter(([, g]) => g.frames.length > 1);

test('a moving picture starts and ends on its two frames, and nothing jumps or stretches between them', () => {
  for (const [ex, g] of POSES) {
    const [a, b] = g.frames.map((x) => x[1]);
    let last = joints(a);
    const limbs = (j) => ['', '2'].flatMap((s) => (j.front ? [] : [[j.sh, j['elbow' + s]], [j['elbow' + s], j['hand' + s]], [j.hip, j['knee' + s]], [j['knee' + s], j['foot' + s]]].map(([p, q]) => dist(p, q))));
    const bones = limbs(joints(a)).map((v, i) => [v, limbs(joints(b))[i]]);
    for (let n = 1; n <= 20; n++) {
      const j = joints(between(a, b, n / 20));
      assert.ok(j.miss <= 2.5, `${ex.id} at ${n / 20} misses by ${j.miss}`);
      for (const [k, q] of Object.entries(j)) if (Array.isArray(q)) assert.ok(dist(q, last[k]) < 7, `${ex.id}: ${k} jumps ${dist(q, last[k]).toFixed(1)} at ${n / 20}`);
      limbs(j).forEach((v, i) => assert.ok(v > Math.min(...bones[i]) - 1.5 && v < Math.max(...bones[i]) + 1.5, `${ex.id}: a limb changes length at ${n / 20}`));
      if (!a.turn && !g.gear.every((x) => x[0] !== 'floor')) for (const [k, q] of Object.entries(j)) if (Array.isArray(q)) assert.ok(q[1] <= 91.5, `${ex.id}: ${k} goes below the floor at ${n / 20}`);
      last = j;
    }
  }
});

test('hands and feet that stay put never slide', () => {
  for (const [ex, g] of POSES) {
    const [a, b] = g.frames.map((x) => x[1]);
    const [ja, jb] = [joints(a), joints(b)];
    for (const k of ['hand', 'foot']) if (dist(ja[k], jb[k]) < 0.5) assert.ok(dist(joints(between(a, b, 0.5))[k], ja[k]) < 1.6, `${ex.id}: ${k} slides`);
  }
});

test('a rep is lowered slowly, stops at each end and goes round again', () => {
  for (const [ex] of POSES) {
    const m = movesOf(ex.id);
    assert.ok(m.length === 2 && m.every((x) => /^[A-Z]/.test(x.label) && x.sec > 0) && m[0].label !== m[1].label, ex.id);
  }
  assert.deepEqual(movesOf('bench_bb'), [{ label: 'Lower', sec: 2 }, { label: 'Push back up', sec: 1 }]);
  assert.deepEqual(movesOf('lat_raise_db'), [{ label: 'Raise', sec: 1 }, { label: 'Lower slowly', sec: 2 }]);
  assert.equal(movesOf('plank'), null);
  assert.equal(movesOf('c_custom'), null);
  const m = movesOf('bench_bb');
  assert.deepEqual([repAt(m, 0), repAt(m, 2.2), repAt(m, 3.6)], [{ k: 0, move: 0 }, { k: 1, move: 0 }, { k: 0, move: 1 }]);
  assert.deepEqual(repAt(m, 1), { k: 0.5, move: 0 });
  assert.ok(Math.abs(repAt(m, 1 + 3.8 * 5).k - 0.5) < 1e-6);
});
