// SVG charts without a library. Geometry is pure and returns strings (Node-testable).
import { daysBetween, addDays, fmtDate } from './util.js';

export const RANGES = [
  { id: '1m', label: '1M', days: 31, ago: 'a month ago' },
  { id: '3m', label: '3M', days: 91, ago: '3 months ago' },
  { id: '1y', label: '1Y', days: 365, ago: 'a year ago' },
  { id: 'all', label: 'Start', days: null },
];

/** Where a chart starts. Never before there's anything to show: that's only empty space. */
export function rangeStart(rangeId, today, earliest = null) {
  const r = RANGES.find((x) => x.id === rangeId) || RANGES.at(-1);
  if (!r.days) return earliest || addDays(today, -365);
  const from = addDays(today, -(r.days - 1));
  return earliest && earliest > from ? earliest : from;
}
/** What a range looks back to, in words, or null when that's all the way to the start. */
export const rangeAgo = (rangeId, today, earliest) => { const r = RANGES.find((x) => x.id === rangeId); return r?.days && earliest < rangeStart(rangeId, today) ? r.ago : null; };
/** Is there more than the shortest range to look back on? Until then, a choice of range changes nothing. */
export const hasRanges = (today, earliest) => !!earliest && earliest < rangeStart(RANGES[0].id, today);

export function filterRange(points, from, to) {
  return points.filter((p) => p.x >= from && p.x <= to);
}

export const scale = (d0, d1, r0, r1) => (v) => (d1 === d0 ? (r0 + r1) / 2 : r0 + ((v - d0) / (d1 - d0)) * (r1 - r0));

/** 'Nice' tick values covering [min, max]. */
export function niceTicks(min, max, count = 4) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Number(v.toFixed(10)));
  return ticks;
}

export function pathD(pts) {
  return pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
}

/**
 * The same numbers without the ups and downs of single days: each is averaged with up to two on either side, nearer ones counting more.
 * The first and last stay as they are, so where it started and where it is now are never blurred.
 */
export const smooth = (ys) => ys.map((_, i) => {
  const n = Math.min(2, i, ys.length - 1 - i);
  let [sum, weight] = [0, 0];
  for (let k = -n; k <= n; k++) { const w = n + 1 - Math.abs(k); sum += w * ys[i + k]; weight += w; }
  return sum / weight;
});

/** A curve through every point that never goes above or below the points either side of it. */
export function curveD(pts) {
  if (pts.length < 3) return pathD(pts);
  const slope = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0] || 1));
  const lean = pts.map((_, i) => {
    if (!i || i === pts.length - 1) return slope[i ? i - 1 : 0];
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : Math.sign(a) * Math.min(Math.abs(a + b) / 2, 3 * Math.min(Math.abs(a), Math.abs(b)));
  });
  return pts.slice(1).reduce((d, [x, y], i) => {
    const [px, py] = pts[i];
    const t = (x - px) / 3;
    return `${d}C${[px + t, py + lean[i] * t, x - t, y - lean[i + 1] * t, x, y].map((v) => v.toFixed(1)).join(',')}`;
  }, `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PAD = { l: 34, r: 10, t: 10, b: 22 };
/** Vertical guide for the value being read. */
const CROSS = (height) => `<line class="cross" x1="0" x2="0" y1="${PAD.t}" y2="${height - PAD.b}"/>`;

/**
 * Line chart over dates.
 * series: [{points:[{x:'YYYY-MM-DD', y}], cls:'s0', line:true, dots:false}]
 * A point with `est` has an estimate above it: evened out and shaded, down to the line of what was really done. Give all of a series' points one, or none.
 * target: number|null, goal: [{x,y},{x,y}]|null, from/to: date domain.
 * Returns { svg, hits: [{px, py, label, si}] } where hits are tap targets. apart: one of several lines, so a tap means the nearest line too.
 */
/**
 * unit: said after a value that's read off, not on the axis.
 * marks: [{y, label, far}] levels to draw across, lowest first. The next one up is only drawn when it doesn't squash the line:
 * otherwise `far` says where it is, at the top. Ones already passed show when they're in view.
 * steps: [{y, label}] a fixed scale with a name above each line, in place of one that fits the numbers.
 * A series with an `end` has it written at its last point, so lines can be told apart without their colours.
 */
export function lineChart({ series, target = null, goal = null, marks = [], steps = null, unit = '', from, to, width = 340, height = 190, fmt = (v) => String(Math.round(v * 10) / 10), title = 'Chart' }) {
  const all = series.flatMap((s) => s.points.flatMap((p) => (p.est === undefined ? [p.y] : [p.y, p.est])));
  if (target !== null && target !== undefined) all.push(target);
  if (goal) {
    // Only the part of the goal line inside the dates on show.
    const [a, b] = goal;
    const at = (d) => ({ x: d, y: a.y + ((b.y - a.y) * daysBetween(a.x, d)) / (daysBetween(a.x, b.x) || 1) });
    goal = a.x > to || b.x < from ? null : [a.x < from ? at(from) : a, b.x > to ? at(to) : b];
    if (goal) all.push(goal[0].y, goal[1].y);
  }
  if (!all.length) return { svg: '', hits: [] };
  let min = Math.min(...all), max = Math.max(...all);
  const next = marks.find((m) => m.y > max);
  const far = next && next.y - max > Math.max(max - min, 5) ? next : null;
  if (next && !far) max = next.y;
  const padY = (max - min) * 0.08 || 1;
  const ticks = steps ? steps.map((s) => s.y) : niceTicks(min - padY, max + padY, 4);
  min = ticks[0]; max = ticks[ticks.length - 1] + (steps ? 0.4 : 0);
  const totalDays = Math.max(1, daysBetween(from, to));
  const xs = scale(0, totalDays, PAD.l, width - PAD.r);
  const ys = scale(min, max, height - PAD.b, PAD.t);
  const X = (d) => xs(daysBetween(from, d));
  const parts = [];
  const over = []; // words that go on top of the line
  for (const t of ticks) {
    const y = ys(t).toFixed(1);
    parts.push(`<line class="grid" x1="${PAD.l}" x2="${width - PAD.r}" y1="${y}" y2="${y}"/>`);
    parts.push(`<text x="${PAD.l - 4}" y="${(+y + 4).toFixed(1)}" text-anchor="end">${esc(fmt(t))}</text>`);
  }
  for (const s of steps || []) over.push(`<text class="mark-label" x="${PAD.l + 6}" y="${(ys(s.y) - 5).toFixed(1)}">${esc(s.label)}</text>`);
  // x labels: start, middle, end
  for (const d of [from, addDays(from, Math.round(totalDays / 2)), to]) {
    parts.push(`<text x="${X(d).toFixed(1)}" y="${height - 6}" text-anchor="${d === from ? 'start' : d === to ? 'end' : 'middle'}">${esc(fmtDate(d))}</text>`);
  }
  if (goal) {
    const clip = goal.map((g) => [X(g.x), ys(g.y)]);
    parts.push(`<path class="goal" d="${pathD(clip)}"/>`);
  }
  if (target !== null && target !== undefined) {
    const y = ys(target).toFixed(1);
    parts.push(`<line class="target" x1="${PAD.l}" x2="${width - PAD.r}" y1="${y}" y2="${y}"/>`);
  }
  for (const m of marks) {
    if (m.y < min || m.y > max || (next && m.y > next.y) || m === far) continue;
    const y = ys(m.y);
    parts.push(`<line class="mark" x1="${PAD.l}" x2="${width - PAD.r}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`);
    const past = m !== next; // one that's behind you goes at the end, where the line has usually left it
    over.push(`<text class="mark-label" x="${past ? width - PAD.r - 4 : PAD.l + 6}"${past ? ' text-anchor="end"' : ''} y="${(y - 5 < PAD.t + 6 ? y + 13 : y - 5).toFixed(1)}">${esc(m.label)}</text>`);
  }
  if (far) over.push(`<text class="mark-label" x="${PAD.l + 6}" y="${PAD.t + 14}">${esc(far.far)}</text>`);
  const hits = [];
  series.forEach((s, si) => {
    const pts = s.points.map((p) => [X(p.x), ys(p.y)]);
    if (s.points[0]?.est !== undefined) {
      const tops = smooth(s.points.map((p) => p.est)).map((y, i) => [pts[i][0], ys(Math.max(y, s.points[i].y))]);
      const edge = curveD(tops);
      if (pts.length > 1) parts.push(`<path class="est" d="${edge}${pathD([...pts].reverse()).replace('M', 'L')}Z"/><path class="est-edge" d="${edge}"/>`);
      else parts.push(`<line class="est-edge" x1="${pts[0][0].toFixed(1)}" x2="${pts[0][0].toFixed(1)}" y1="${pts[0][1].toFixed(1)}" y2="${tops[0][1].toFixed(1)}"/>`);
    }
    if (s.line !== false && pts.length > 1) {
      if (s.area) parts.push(`<path class="area" d="${pathD(pts)}L${pts[pts.length - 1][0].toFixed(1)},${height - PAD.b}L${pts[0][0].toFixed(1)},${height - PAD.b}Z"/>`);
      parts.push(`<path class="${s.cls || 's0'}" d="${pathD(pts)}"/>`);
      const [ex, ey] = pts[pts.length - 1];
      if (s.area) parts.push(`<circle class="end" cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="4.5"/>`);
    }
    if (s.dots || pts.length === 1) for (const [px, py] of pts) parts.push(`<circle class="pt${s.line === false ? '' : ' solid'}${s.end ? ` ${s.cls}` : ''}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${s.line === false ? 2.5 : 3}"/>`);
    s.points.forEach((p, i) => hits.push({ px: pts[i][0], py: pts[i][1], ...(s.end ? { apart: true } : {}), label: `${fmtDate(p.x, { year: true })}: ${fmt(p.y)}${unit}${p.est === undefined ? '' : `, could be about ${Math.round(p.est)}${unit}`}${s.name ? ' (' + s.name + ')' : ''}`, si }));
  });
  // Above where each line ends, moved apart when they'd overlap. The lowest goes under its line when the next is close.
  let above = height - PAD.b + 8;
  series.filter((s) => s.end && s.points.length).map((s) => [s.end, X(s.points.at(-1).x), ys(s.points.at(-1).y) - 7]).sort((a, b) => b[2] - a[2]).forEach(([text, x, y], i, ends) => {
    above = !i && ends[1] && y - ends[1][2] < 22 && y + 23 < height - PAD.b ? y + 23 : Math.min(y, above - 13);
    over.push(`<text class="mark-label" x="${Math.max(PAD.l + 50, x).toFixed(1)}" text-anchor="end" y="${above.toFixed(1)}">${esc(text)}</text>`);
  });
  const svg = `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}" preserveAspectRatio="xMidYMid meet">${parts.join('')}${over.join('')}${CROSS(height)}<circle class="sel" r="0" cx="0" cy="0"/></svg>`;
  return { svg, hits };
}

/** Column chart. bars: [{label, y, cls?, full?}], target line optional. `full` is the longer label used when reading a value, and `read` all of what's said. */
export function barChart({ bars, target = null, width = 340, height = 170, fmt = (v) => String(Math.round(v)), read = (b) => `${b.full || b.label}: ${fmt(b.y)}`, title = 'Chart' }) {
  if (!bars.length) return { svg: '', hits: [] };
  const all = [...bars.map((b) => b.y), 0];
  if (target !== null && target !== undefined) all.push(target);
  const ticks = niceTicks(0, Math.max(...all) || 1, 4);
  const max = ticks[ticks.length - 1];
  const ys = scale(0, max, height - PAD.b, PAD.t);
  const inner = width - PAD.l - PAD.r;
  const bw = inner / bars.length;
  const parts = [];
  for (const t of ticks) {
    const y = ys(t).toFixed(1);
    parts.push(`<line class="grid" x1="${PAD.l}" x2="${width - PAD.r}" y1="${y}" y2="${y}"/>`);
    parts.push(`<text x="${PAD.l - 4}" y="${(+y + 4).toFixed(1)}" text-anchor="end">${esc(fmt(t))}</text>`);
  }
  const hits = [];
  bars.forEach((b, i) => {
    const w = Math.min(bw - Math.min(2, bw / 4), 24); // years of weeks still have a bar each
    const x = PAD.l + i * bw + (bw - w) / 2;
    const y = ys(b.y);
    const tall = Math.max(0, ys(0) - y);
    const rx = Math.min(4, w / 2, tall);
    // Rounded at the data end only, so bars sit flat on the baseline.
    if (tall > 0) parts.push(`<path class="colbar ${b.cls || ''}" d="M${x.toFixed(1)},${ys(0).toFixed(1)}V${(y + rx).toFixed(1)}q0,${-rx.toFixed(1)} ${rx.toFixed(1)},${-rx.toFixed(1)}h${(w - 2 * rx).toFixed(1)}q${rx.toFixed(1)},0 ${rx.toFixed(1)},${rx.toFixed(1)}V${ys(0).toFixed(1)}Z"/>`);
    if (bars.length <= 12 || i % Math.ceil(bars.length / 6) === 0) parts.push(`<text x="${(x + w / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle">${esc(b.label)}</text>`);
    hits.push({ px: x + w / 2, py: y, label: read(b) });
  });
  if (target !== null && target !== undefined) {
    const y = ys(target).toFixed(1);
    parts.push(`<line class="target" x1="${PAD.l}" x2="${width - PAD.r}" y1="${y}" y2="${y}"/>`);
  }
  return { svg: `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">${parts.join('')}${CROSS(height)}<circle class="sel" r="0" cx="0" cy="0"/></svg>`, hits };
}

/** Progress (0-100) from a start value toward a target, either direction. */
export function targetProgress(start, current, target) {
  if ([start, current, target].some((v) => v === null || v === undefined)) return 0;
  if (start === target) return current === target ? 100 : 0;
  const p = ((current - start) / (target - start)) * 100;
  return Math.max(0, Math.min(100, p));
}
