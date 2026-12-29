// Flat exercise diagrams: a jointed figure in the style of bodymap.js, with equipment. Pure: returns SVG markup.
// Angles: 0 = down, 90 = forward (right), 180 = up. Side views face right; lying face up has the head on the left.
import { HALF } from './bodymap.js';

export const VIEW = [0, -14, 120, 106];
export const LEN = { arm: 13.5, fore: 11.5, thigh: 18, shin: 17, torso: 24.5, palm: 6 };
const FLOOR = 90;
const rad = (a) => (a * Math.PI) / 180;
const go = ([x, y], a, l) => [x + Math.sin(rad(a)) * l, y + Math.cos(rad(a)) * l];
const f = (n) => String(Math.round(n * 10) / 10);
const P = (p) => `${f(p[0])} ${f(p[1])}`;
const lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const path = (cls, d) => `<path class="${cls}" d="${d}"/>`;

/** Two-bone limb to a target. side 1 bends towards the front of the limb (knees), -1 to the back (elbows). */
function reach(from, to, l1, l2, side) {
  let dx = to[0] - from[0], dy = to[1] - from[1];
  const d0 = Math.hypot(dx, dy) || 0.01;
  const d = Math.min(l1 + l2 - 0.05, Math.max(Math.abs(l1 - l2) + 0.05, d0));
  dx /= d0; dy /= d0;
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const b = Math.sqrt(Math.max(0, l1 * l1 - a * a)) * side;
  return [[from[0] + dx * a + dy * b, from[1] + dy * a - dx * b], [from[0] + dx * d, from[1] + dy * d], Math.abs(d - d0)];
}

/** All joint positions for a pose. `miss` = how far any hand or foot falls short of its target. */
export function joints(pose) {
  if (pose.front) return frontJoints(pose);
  const j = { hip: pose.hip, miss: 0 };
  const t = 180 - (pose.t || 0);
  j.sh = go(j.hip, t, LEN.torso);
  j.head = go(j.sh, t - (pose.nod || 0), 11);
  const limb = (from, target, angles, l1, l2, side) => {
    if (angles) { const m = go(from, angles[0], l1); return [m, go(m, angles[1], l2)]; }
    const [m, e, miss] = reach(from, target, l1, l2, side);
    j.miss = Math.max(j.miss, miss);
    return [m, e];
  };
  [j.elbow, j.hand] = limb(j.sh, pose.hand, pose.arm, LEN.arm, LEN.fore, -1);
  [j.knee, j.foot] = limb(j.hip, pose.foot, pose.leg, LEN.thigh, LEN.shin, 1);
  const behind = (p, x) => [p[0] + x, p[1] - 0.8];
  const armFar = pose.hand2 || pose.arm2, legFar = pose.foot2 || pose.leg2;
  if (armFar) [j.elbow2, j.hand2] = limb(j.sh, pose.hand2, pose.arm2, LEN.arm, LEN.fore, -1);
  else [j.elbow2, j.hand2] = [behind(j.elbow, 2), behind(j.hand, 2)];
  if (legFar) [j.knee2, j.foot2] = limb(j.hip, pose.foot2, pose.leg2, LEN.thigh, LEN.shin, 1);
  else [j.knee2, j.foot2] = [behind(j.knee, 2.4), behind(j.foot, 2.4)];
  const toe = (given, leg) => given ?? (leg ? leg[1] + 90 : 90);
  j.toe = go(j.foot, toe(pose.toe, pose.leg), 6.5);
  // A hand that bends at the wrist: `palm` is the way it points.
  if (pose.palm !== undefined) { j.palm = go(j.hand, pose.palm, LEN.palm); j.palm2 = behind(j.palm, 2); }
  j.toe2 = go(j.foot2, legFar ? toe(pose.toe2, pose.leg2) : toe(pose.toe, pose.leg), 6.5);
  return j;
}

const mix = (a, b, k) => (Array.isArray(a) ? a.map((x, i) => mix(x, b[i], k)) : a + (b - a) * k);
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const angle = (a, b) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
/** From one angle to another, the short way round. */
const swing = (a, b, k) => a + ((((b - a + 540) % 360) + 360) % 360 - 180) * k;

/**
 * The pose part of the way from one frame to the next, k from 0 to 1. A hand or foot that stays put stays put. One that's pushed or pulled goes
 * in a straight line, and one that swings, as in a curl or a raise, goes round its joint, so no limb ever changes length on the way.
 * A foot that takes a step is picked up and put down.
 * `sweep`: arms that come towards you look shorter on the way, so they go straight across. `clear`: a bar goes up past the face, then back over the head.
 */
export function between(a, b, k) {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const ja = joints(a), jb = joints(b);
  const has = (key) => key in a || key in b;
  const both = (key, d) => mix(a[key] ?? d, b[key] ?? d, k);
  const out = { hip: both('hip'), t: both('t', 0) };
  for (const key of ['front', 'back']) if (a[key]) out[key] = true;
  if (has('turn')) out.turn = both('turn');
  // One bone of a limb: from the joint above, by its angle and length.
  const bone = (from, p, q) => go(from, swing(angle(ja[p], ja[q]), angle(jb[p], jb[q]), k), mix(far(ja[p], ja[q]), far(jb[p], jb[q]), k));
  const still = (key) => far(ja[key], jb[key]) < 1.5;
  if (a.front) {
    out.long = both('long', LEN.torso);
    if (has('head')) out.head = mix(ja.head, jb.head, k);
    const at = frontJoints(out);
    // Two hands on one handle stay on it.
    const held = [ja, jb].every((j) => far(j.hand, j.handL) < 8);
    for (const s of ['', 'L']) for (const [root, mid, end] of [['sh' + s, 'elbow' + s, 'hand' + s], [s ? 'hipL' : 'hipR', 'knee' + s, 'foot' + s]]) {
      const line = still(end) || ((held || a.sweep) && end.startsWith('hand'));
      out[mid] = line ? mix(ja[mid], jb[mid], k) : bone(at[root], root, mid);
      out[end] = line ? mix(ja[end], jb[end], k) : bone(out[mid], mid, end);
    }
    return out;
  }
  out.nod = both('nod', 0);
  out.curl = both('curl', 0);
  if (has('bell')) out.bell = both('bell', 0);
  if (has('palm')) out.palm = swing(a.palm, b.palm, k);
  const turns = (root, mid, end) => [[root, mid], [mid, end]].map(([p, q]) => swing(angle(ja[p], ja[q]), angle(jb[p], jb[q]), k));
  for (const n of ['', '2']) {
    const [hand, arm, elbow, foot, leg, knee, toe] = ['hand', 'arm', 'elbow', 'foot', 'leg', 'knee', 'toe'].map((x) => x + n);
    if (!n || has(hand) || has(arm)) {
      // The upper arm hardly turns in a curl, and the hand keeps its distance in a raise.
      const round = Math.abs(swing(angle(ja.sh, ja[elbow]), angle(jb.sh, jb[elbow]), 1) - angle(ja.sh, ja[elbow])) < 25 || Math.abs(far(ja.sh, ja[hand]) - far(jb.sh, jb[hand])) < 3;
      if (!still(hand) && (a[arm] || b[arm] || round)) out[arm] = turns('sh', elbow, hand);
      else { out[hand] = mix(ja[hand], jb[hand], k); if (a.clear) out[hand][0] = mix(ja[hand][0], jb[hand][0], k ** 3); }
    }
    if (!n || has(foot) || has(leg)) {
      const up = n && has(foot) && ja[foot][1] - jb[foot][1] > 8 && Math.abs(jb[foot][1] - jb.foot[1]) < 6 && still('foot'); // onto a box
      const round = !up && !still(foot) && still(n ? 'foot' : 'foot2') && Math.abs(far(ja.hip, ja[foot]) - far(jb.hip, jb[foot])) < 1.5;
      if (a[leg] || b[leg] || round) out[leg] = turns('hip', knee, foot);
      else {
        out[foot] = mix(ja[foot], jb[foot], k);
        const other = n ? 'foot' : 'foot2';
        const step = has('foot2') && far(ja[other], jb[other]) < 6 && Math.abs(ja[foot][0] - jb[foot][0]) > 8;
        if (step) {
          // Up first, then over the edge.
          if (up) out[foot] = [mix(ja[foot][0], jb[foot][0], k * k), mix(ja[foot][1], jb[foot][1], Math.sin(Math.min(1, k * 2) * Math.PI / 2))];
          out[foot][1] -= Math.sin(k * Math.PI) * 4;
        }
      }
      out[toe] = swing(angle(ja[foot], ja[toe]), angle(jb[foot], jb[toe]), k);
    }
  }
  return out;
}

/** The pose at k along any number of frames: 0 is the first, 1 the second, 1.5 halfway to the third. */
export function poseAt(poses, k) {
  const i = Math.min(Math.floor(k), poses.length - 2);
  return between(poses[i], poses[i + 1], k - i);
}

function frontJoints(p) {
  const c = p.hip, long = p.long || LEN.torso;
  const turn = ([x, y]) => { const a = rad(p.t || 0); return [c[0] + x * Math.cos(a) - y * Math.sin(a), c[1] + x * Math.sin(a) + y * Math.cos(a)]; };
  const mir = (q) => [2 * c[0] - q[0], q[1]];
  const y = c[1];
  const j = { hip: c, miss: 0, front: true, long, head: p.head || turn([0, -long - 11.5]), sh: turn([9.6, -long]), shL: turn([-9.6, -long]) };
  j.elbow = p.elbow || [72.4, y - long + 13]; j.hand = p.hand || [73.5, y - long + 24.5];
  j.elbowL = p.elbowL || mir(j.elbow); j.handL = p.handL || mir(j.hand);
  j.knee = p.knee || [c[0] + 5.2, y + 18]; j.foot = p.foot || [j.knee[0] + 0.4, j.knee[1] + 17];
  j.kneeL = p.kneeL || mir(j.knee); j.footL = p.footL || mir(j.foot);
  j.hipR = [c[0] + 4.2, y]; j.hipL = [c[0] - 4.2, y];
  return j;
}

// ---------- Drawing ----------

/** Tapered limb from a to b with half-widths at start, middle and end. */
function limb(cls, a, b, w0, w1, w2) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  const at = (k, o) => { const q = lerp(a, b, k); return [q[0] + n[0] * o, q[1] + n[1] * o]; };
  const c = 2 * w1 - (w0 + w2) / 2;
  return path(cls, `M${P(at(0, w0))}Q${P(at(0.4, c))} ${P(at(1, w2))}A${f(w2)} ${f(w2)} 0 0 1 ${P(at(1, -w2))}Q${P(at(0.4, -c))} ${P(at(0, -w0))}A${f(w0)} ${f(w0)} 0 0 1 ${P(at(0, w0))}Z`);
}

/** Muscle shape lying along a limb. o0/o1: offsets of its inner and outer edge; + is the front. */
function patch(level, a, b, k0, k1, o0, o1) {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
  const at = (k, o) => { const q = lerp(a, b, k); return P([q[0] + n[0] * o, q[1] + n[1] * o]); };
  const m = (o0 + o1) / 2, e = (k1 - k0) * 0.22, over = (o1 - m) * 1.3 + m, under = (o0 - m) * 1.3 + m;
  return path(`bm-m l${level || 0}`, `M${at(k0, m)}C${at(k0 + e, over)} ${at(k1 - e, over)} ${at(k1, m)}C${at(k1 - e, under)} ${at(k0 + e, under)} ${at(k0, m)}Z`);
}

const head = ([x, y], up, nose) => {
  const a = Math.atan2(up[0], -up[1]) * 180 / Math.PI;
  return `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(a)})"><path class="bm-b" d="M-2.200 2h4.400v6h-4.400z"/><ellipse class="bm-b" rx="${nose ? 4.2 : 3.7}" ry="4.900"/>${nose ? '<path class="bm-b" d="M3.600-1.600L5.500.9L3.700 1.600Z"/>' : ''}</g>`;
};

function arm(sh, el, ha, lv, palm, cls = 'bm-b') {
  const near = cls === 'bm-b';
  return limb(cls, sh, el, 3.4, 3.1, 2.3) + limb(cls, el, ha, 2.4, 2.4, 1.6) + `<circle class="${cls}" cx="${f(ha[0])}" cy="${f(ha[1])}" r="2.200"/>`
    + (palm ? limb(cls, ha, palm, 1.9, 2, 1.7) : '') + (near && lv.forearms ? patch(lv.forearms, el, ha, 0.02, 0.88, -1.9, 1.9) : '')
    + (near ? patch(lv.biceps, sh, el, 0.3, 0.95, 0.3, 2.6) + patch(lv.triceps, sh, el, 0.25, 0.95, -0.3, -2.7) + patch(lv.shoulders, sh, el, -0.24, 0.4, -3, 3) : '');
}

function leg(hip, kn, fo, toe, lv, cls = 'bm-b') {
  const near = cls === 'bm-b';
  return limb(cls, fo, toe, 2, 1.8, 1.2) + limb(cls, kn, fo, 3, 3, 1.7) + limb(cls, hip, kn, 4.9, 4.5, 3)
    + (near ? patch(lv.quads, hip, kn, 0.12, 0.92, 0.4, 4) + patch(lv.hamstrings, hip, kn, 0.28, 0.95, -0.4, -3.7) + patch(lv.calves, kn, fo, 0.08, 0.66, -0.2, -3) : '');
}

/** Side-on trunk, curved by `curl` (rounds the back). */
function trunk(j, curl, lv) {
  const a = j.hip, b = j.sh, l = LEN.torso;
  const u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = [-u[1], u[0]]; // n = front
  const at = (k, o) => { const q = lerp(a, b, k), c = o - curl * 4 * k * (1 - k); return [q[0] + n[0] * c, q[1] + n[1] * c]; };
  const line = (pts) => pts.map((p, i) => { // smooth curve through points
    if (!i) return `L${P(p)}`;
    const p0 = pts[i - 2] || pts[i - 1], p1 = pts[i - 1], p3 = pts[i + 1] || p;
    return `C${P([p1[0] + (p[0] - p0[0]) / 6, p1[1] + (p[1] - p0[1]) / 6])} ${P([p[0] - (p3[0] - p1[0]) / 6, p[1] - (p3[1] - p1[1]) / 6])} ${P(p)}`;
  }).join('');
  const fr = [[-0.12, 3.6], [0.1, 4.6], [0.38, 4.3], [0.72, 5.8], [0.95, 4.2], [1.08, 1.8]], bk = [[1.08, -2.2], [0.92, -4.4], [0.68, -5], [0.35, -3.5], [0.08, -5.2], [-0.12, -4]];
  const shape = (cls, pts) => path(cls, `M${P(at(...pts[0]))}${line(pts.map((p) => at(...p)))}Z`);
  return shape('bm-b', [...fr, ...bk])
    + shape(`bm-m l${lv.back || 0}`, [[1, -1.4], [0.9, -3.7], [0.68, -4.2], [0.38, -2.8], [0.5, -1], [0.75, -0.6]])
    + shape(`bm-m l${lv.chest || 0}`, [[0.6, 4.3], [0.74, 5.1], [0.93, 3.5], [0.9, 0.9], [0.68, 1]])
    + shape(`bm-m l${lv.core || 0}`, [[0.02, 3.3], [0.12, 3.9], [0.38, 3.6], [0.54, 4.1], [0.5, 1.4], [0.1, 0.9]]);
}

/** Shapes for one piece of equipment: [behind the body, in front of it]. */
function gear(item, j, pose) {
  const [type, ...a] = item;
  const pt = (s) => {
    if (s === 'grip') return lerp(j.handL, j.hand, 0.5); // the middle of a bar held in both hands
    if (typeof s === 'string') return j[s] || pose[s];
    if (typeof s[0] === 'string') { const q = pt(s[0]); return [q[0] + s[1], q[1] + s[2]]; }
    return s;
  };
  const ln = (cls, p, q) => path(cls, `M${P(p)}L${P(q)}`);
  const u = j.front ? [0, -1] : [(j.sh[0] - j.hip[0]) / LEN.torso, (j.sh[1] - j.hip[1]) / LEN.torso];
  const n = [-u[1], u[0]];
  const along = (k, o) => [j.hip[0] + u[0] * k + n[0] * o, j.hip[1] + u[1] * k + n[1] * o];
  const dot = (p, r, cls) => `<circle class="${cls}" cx="${f(p[0])}" cy="${f(p[1])}" r="${r}"/>`;
  const bell = (p, ang) => `<g transform="translate(${P(p)}) rotate(${f(ang)})"><path class="eq-t" d="M-5 0h10"/><rect class="eq" x="-7.500" y="-3.400" width="4.200" height="6.800" rx="1.200"/><rect class="eq" x="3.300" y="-3.400" width="4.200" height="6.800" rx="1.200"/></g>`;
  switch (type) {
    case 'floor': return [ln('eq-floor', [4, FLOOR + 0.8], [116, FLOOR + 0.8]), ''];
    case 'plate': { const p = pt(a[0]), r = a[1] || 7; return ['', dot(p, r, 'eq-plate') + dot(p, 1.6, 'eq')]; }
    case 'bar': return ['', dot(pt(a[0]), 2.1, 'eq')]; // end-on
    case 'db': return ['', bell(pt(a[0]), a[1] || 0)];
    case 'dbe': return ['', dot(pt(a[0]), 4, 'eq') + dot(pt(a[0]), 1.3, 'eq-hole')]; // end-on
    // It hangs from the hand. `bell` on a pose turns it, as when it rests against the forearm overhead.
    case 'kb': return ['', `<g transform="translate(${P(pt(a[0]))}) rotate(${f(pose.bell || 0)})">${path('eq-t', 'M-2.600 4Q-3.400-1.500 0 0T2.600 4')}${dot([0, 6.8], 4.4, 'eq')}</g>`];
    case 'bag': { const [x, y] = pt(a[0]); return ['', path('eq-t', `M${P([x - 3, y + 4])}Q${P([x, y - 3])} ${P([x + 3, y + 4])}`) + `<rect class="eq" x="${f(x - 6)}" y="${f(y + 3)}" width="12" height="14" rx="3.500"/><path class="eq-hole" d="M${P([x - 3.5, y + 11])}h7v3.500h-7z"/>`]; }
    case 'line': return [ln(a[2] || 'eq-t', pt(a[0]), pt(a[1])), ''];
    case 'over': return ['', ln(a[2] || 'eq-t', pt(a[0]), pt(a[1]))];
    case 'cable': return [ln('eq-c', pt(a[0]), pt(a[1])) + dot(pt(a[0]), 2.4, 'eq'), ''];
    case 'band': return ['', ln('eq-band', pt(a[0]), pt(a[1]))];
    case 'pad': return [ln('eq-pad', pt(a[0]), pt(a[1])), ''];
    case 'roller': return ['', dot(pt(a[0]), 3, 'eq-roll')];
    case 'back': { // pad behind the back; a = from, to along the spine
      const p = along(a[0] ?? -3, -7.4), q = along(a[1] ?? 36, -7.4), m = lerp(p, q, 0.5);
      return [ln('eq-t', m, [m[0], FLOOR]) + (a[2] ? '' : ln('eq-t', [m[0] - 7, FLOOR], [m[0] + 7, FLOOR])) + ln('eq-pad', p, q), ''];
    }
    case 'chest': { const p = along(a[0] ?? 2, 7.6), q = along(a[1] ?? 24, 7.6), m = lerp(p, q, 0.4); return [ln('eq-t', m, [m[0], FLOOR]) + ln('eq-pad', p, q), '']; }
    case 'seat': { const x = j.hip[0], y = j.hip[1] + 7.4; return [ln('eq-t', [x, y], [x, FLOOR]) + ln('eq-t', [x - 7, FLOOR], [x + 7, FLOOR]) + ln('eq-pad', [x - 7, y], [x + 7, y]), '']; }
    case 'box': { const [x, y, w, h] = a; return [`<rect class="eq-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="1.500"/>`, '']; }
    default: throw new Error(`Unknown equipment: ${type}`);
  }
}

const MIRROR = { hand: 'handL', elbow: 'elbowL', knee: 'kneeL', foot: 'footL' };
/** The same item on the other side of a front view. */
const other = (item, c) => item.map((x, i) => {
  if (!i) return x;
  if (typeof x === 'string') return MIRROR[x] || x;
  if (Array.isArray(x)) return typeof x[0] === 'string' ? [MIRROR[x[0]] || x[0], -x[1], x[2]] : [2 * c - x[0], x[1]];
  return typeof x === 'number' && item[0] === 'db' ? -x : x;
});

/** One frame of a diagram. levels: {muscle: 0-3} as in bodymap.js. */
export function poseSvg(pose, items = [], levels = {}, box = VIEW) {
  const j = joints(pose);
  let behind = '', front = '';
  for (const it of items) {
    const list = j.front && it[0] !== 'floor' && !it.includes('one') ? [it, other(it, j.hip[0])] : [it.filter((x) => x !== 'one')];
    for (const x of list) { const [b, o] = gear(x, j, pose); behind += b; front += o; }
  }
  let body;
  if (j.front) {
    const view = pose.back ? 'back' : 'front';
    const s = 0.42, sy = s * (j.long / LEN.torso);
    const half = path('bm-b', HALF.base[0]) + ['chest', 'core', 'back'].filter((m) => HALF[view][m]).map((m) => HALF[view][m].map((d) => path(`bm-m l${levels[m] || 0}`, d)).join('')).join('')
      + (pose.back ? HALF.back.glutes.map((d) => path(`bm-m l${levels.glutes || 0}`, d)).join('') : '');
    const torso = `<g transform="translate(${P(j.hip)}) rotate(${f(pose.t || 0)}) scale(${s} ${f(sy * 100) / 100}) translate(-50 -104)">${half}<g transform="translate(100 0) scale(-1 1)">${half}</g></g>`;
    const lv = pose.back ? { ...levels, biceps: 0, quads: 0 } : { ...levels, triceps: 0, hamstrings: 0, calves: 0 };
    // Seen straight on, one muscle covers the limb.
    // The outer hip is the part of the glutes you can see from the front.
    const hipSide = (h, d) => (pose.back || !lv.glutes ? '' : patch(lv.glutes, [h[0] + d * 2.6, h[1] - 6], [h[0] + d * 3.6, h[1] + 5], 0, 1, -1.9, 1.9));
    const fLeg = (h, k, t, d) => limb('bm-b', t, [t[0] + d * 2.2, t[1] + 2.4], 1.9, 1.9, 1.5) + limb('bm-b', k, t, 3, 3, 1.7) + limb('bm-b', h, k, 4.6, 4.4, 3)
      + patch(pose.back ? lv.hamstrings : lv.quads, h, k, 0.14, 0.92, -3, 3) + (pose.back ? patch(lv.calves, k, t, 0.06, 0.62, -2.4, 2.4) : '');
    const fArm = (s0, e, a) => limb('bm-b', s0, e, 3.3, 3, 2.3) + limb('bm-b', e, a, 2.4, 2.4, 1.6) + `<circle class="bm-b" cx="${f(a[0])}" cy="${f(a[1])}" r="2.200"/>`
      + patch(pose.back ? lv.triceps : lv.biceps, s0, e, 0.32, 0.96, -2, 2) + patch(lv.shoulders, s0, e, -0.24, 0.42, -3, 3) + (lv.forearms ? patch(lv.forearms, e, a, 0.02, 0.88, -1.9, 1.9) : '');
    const up = [Math.sin(rad(pose.t || 0)), -Math.cos(rad(pose.t || 0))];
    const hd = head(j.head, up, false);
    body = fLeg(j.hipL, j.kneeL, j.footL, -1) + fLeg(j.hipR, j.knee, j.foot, 1) + (pose.head ? '' : hd) + torso + hipSide(j.hipL, -1) + hipSide(j.hipR, 1) + fArm(j.shL, j.elbowL, j.handL) + fArm(j.sh, j.elbow, j.hand) + (pose.head ? hd : '');
  } else {
    const up = [(j.head[0] - j.sh[0]) / 11, (j.head[1] - j.sh[1]) / 11];
    const back = go(j.hip, 180 - (pose.t || 0), 1);
    const n = [-(back[1] - j.hip[1]), back[0] - j.hip[0]];
    const kn = [(j.knee[0] - j.hip[0]) / LEN.thigh, (j.knee[1] - j.hip[1]) / LEN.thigh];
    // The glute sits behind the hip, between trunk and thigh.
    let g = [-n[0] - kn[1], -n[1] + kn[0]]; const gl = Math.hypot(...g) || 1; g = [g[0] / gl, g[1] / gl];
    const gc = [j.hip[0] + g[0] * 2.2, j.hip[1] + g[1] * 2.2];
    body = arm(j.sh, j.elbow2, j.hand2, {}, j.palm2, 'bm-far') + leg(j.hip, j.knee2, j.foot2, j.toe2, {}, 'bm-far') + head(j.head, up, true) + trunk(j, pose.curl || 0, levels)
      + leg(j.hip, j.knee, j.foot, j.toe, levels) + `<ellipse class="bm-m l${levels.glutes || 0}" cx="${f(gc[0])}" cy="${f(gc[1])}" rx="3.900" ry="3.300" transform="rotate(${f(Math.atan2(g[1], g[0]) * 180 / Math.PI + 90)} ${f(gc[0])} ${f(gc[1])})"/>`
      + arm(j.sh, j.elbow, j.hand, levels, j.palm);
  }
  const figure = pose.turn ? `<g transform="translate(0 ${pose.turn[1]}) rotate(${pose.turn[0]} 60 52)">${body}</g>` : body;
  return `<svg viewBox="${box.map(f).join(' ')}" aria-hidden="true" focusable="false">${behind}${figure}${front}</svg>`;
}

/** One crop that fits every frame of an exercise, so the figure is as large as it can be. */
export function cropFor(poses, items = []) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, FLOOR + 3];
  const grow = (q, r) => { x0 = Math.min(x0, q[0] - r); y0 = Math.min(y0, q[1] - r); x1 = Math.max(x1, q[0] + r); y1 = Math.max(y1, q[1] + r); };
  for (const pose of poses) {
    if (pose.turn) return [14, 21, 100, 72];
    const j = joints(pose);
    for (const [k, q] of Object.entries(j)) if (Array.isArray(q)) grow(q, k === 'head' ? 6.5 : 4);
    for (const it of items) {
      if (it[0] === 'floor') continue;
      if (it[0] === 'box') { const [, x, y, w, h] = it; grow([x, y], 1); grow([x + w, Math.min(y + h, FLOOR)], 1); continue; }
      const r = { plate: it[2] || 7, db: 8, dbe: 5, kb: 11, bag: 17 }[it[0]] || 3;
      for (const s of it.slice(1)) {
        const q = typeof s === 'string' ? j[s] : Array.isArray(s) ? (typeof s[0] === 'string' ? [j[s[0]][0] + s[1], j[s[0]][1] + s[2]] : s) : null;
        if (!q) continue;
        grow(q, r);
        if (j.front && !it.includes('one')) grow([2 * j.hip[0] - q[0], q[1]], r);
      }
    }
  }
  // Keep a steady shape: never a tall sliver or a flat strip.
  let w = x1 - x0 + 4, h = y1 - y0 + 2;
  w = Math.max(w, h * 0.86, 60); h = Math.max(h, w * 0.72);
  return [(x0 + x1 - w) / 2, y1 - h, w, h];
}
