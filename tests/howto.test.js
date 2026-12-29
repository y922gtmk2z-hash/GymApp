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
    assert.ok(isTimed(ex.id) ? g.frames.length === 1 : g.frames.length >= 2, ex.id);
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

/** Every pair of frames that follow each other. */
const PAIRS = POSES.flatMap(([ex, g]) => g.frames.slice(1).map((x, i) => [ex, g, g.frames[i][1], x[1]]));

test('a moving picture starts and ends on its frames, and nothing jumps or stretches between them', () => {
  for (const [ex, g, a, b] of PAIRS) {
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
  for (const [ex, , a, b] of PAIRS) {
    const [ja, jb] = [joints(a), joints(b)];
    for (const k of ['hand', 'foot']) if (dist(ja[k], jb[k]) < 0.5) assert.ok(dist(joints(between(a, b, 0.5))[k], ja[k]) < 1.6, `${ex.id}: ${k} slides`);
  }
});

test('a rep is lowered slowly, stops at each end and goes round again', () => {
  for (const [ex, g] of POSES) {
    const m = movesOf(ex.id);
    assert.ok(m.length === 2 * (g.frames.length - 1) && m.every((x) => /^[A-Z]/.test(x.label) && x.sec > 0) && m[0].label !== m[1].label, ex.id);
  }
  assert.deepEqual(movesOf('bench_bb'), [{ label: 'Lower', sec: 2 }, { label: 'Push back up', sec: 1 }]);
  assert.deepEqual(movesOf('lat_raise_db'), [{ label: 'Raise', sec: 1 }, { label: 'Lower slowly', sec: 2 }]);
  assert.equal(movesOf('plank'), null);
  assert.equal(movesOf('c_custom'), null);
  const m = movesOf('bench_bb');
  assert.deepEqual([repAt(m, 0), repAt(m, 2.2), repAt(m, 3.6)], [{ k: 0, move: 0 }, { k: 1, move: 0 }, { k: 0, move: 1 }]);
  assert.deepEqual(repAt(m, 1), { k: 0.5, move: 0 });
  assert.ok(Math.abs(repAt(m, 1 + 3.8 * 5).k - 0.5) < 1e-6);
  const up = movesOf('turkish_getup'); // three moves up and the same three back
  const ks = Array.from({ length: 200 }, (_, i) => repAt(up, i * 0.1).k);
  assert.deepEqual([Math.min(...ks), Math.max(...ks)], [0, 3]);
  assert.ok(ks.slice(1).every((k, i) => Math.abs(k - ks[i]) < 0.12), 'it never jumps');
});

test('arms are straight where the steps say they are, and the bar goes round the head', () => {
  const bend = (id, i) => {
    const j = joints(howTo(id).frames[i][1]);
    const [a, b, c] = [dist(j.sh, j.elbow), dist(j.elbow, j.hand), dist(j.sh, j.hand)];
    return (Math.acos((a * a + b * b - c * c) / (2 * a * b)) * 180) / Math.PI;
  };
  const start = ['bench_bb', 'incline_bb', 'bench_db', 'incline_db', 'smith_bench', 'cgbp', 'pushup', 'deficit_pushup', 'diamond_pushup', 'incline_pushup', 'decline_pushup', 'pike_pushup', 'pike_pushup_up',
    'dips', 'bench_dip', 'pullup', 'chinup', 'assisted_pullup', 'lat_pulldown', 'pulldown_close', 'row_bb', 'row_db', 'cs_row_db', 'tbar_row', 'backpack_row', 'inverted_row', 'cable_row', 'machine_row', 'band_row', 'bird_dog'];
  for (const [id, i] of [...start.map((x) => [x, 0]), ...['chest_press_m', 'ohp_bb', 'ohp_db', 'shoulder_press_m', 'pallof'].map((x) => [x, 1])]) assert.ok(bend(id, i) > 150, `${id}: arms bent to ${Math.round(bend(id, i))}°`);
  const [a, b] = howTo('ohp_bb').frames.map((x) => x[1]);
  for (let n = 0; n <= 20; n++) {
    const j = joints(between(a, b, n / 20));
    assert.ok(dist(j.hand, j.head) > 6, `the bar goes through the head at ${n / 20}`);
  }
  const [c, d] = howTo('step_up').frames.map((x) => x[1]);
  const [, x, y] = howTo('step_up').gear.find((g) => g[0] === 'box');
  for (let n = 0; n <= 20; n++) {
    const j = joints(between(c, d, n / 20));
    for (const q of [j.foot2, j.toe2]) assert.ok(q[0] < x || q[1] < y + 0.5, `the back foot goes through the box at ${n / 20}`);
  }
});
