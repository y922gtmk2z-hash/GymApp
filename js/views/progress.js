// Progress tab: strength overall and each lift, goals, training and past workouts, and weight.
import { h, segmented, sheet, toast, confirmSheet, field, numInput, empty, bar, chipScroll } from '../ui.js';
import * as store from '../store.js';
import * as C from '../charts.js';
import * as S from '../stats.js';
import * as E from '../engine.js';
import { LEGS, MUSCLES, MUSCLE_LABEL, isAssisted, isTimed, needsWork, setShares } from '../data.js';
import { countText, fromKg, toKg, fmtWeight, setLinesText, setText } from '../units.js';
import { today as todayFn, addDays, fmtDate, listed, parseNum, uid, weekStart, round } from '../util.js';
import { exName, exById, goalLine, howBtn, icon, exIcon, goalTag, library, muscleText, volRow } from './common.js';
import { goalSheet, goalTitle, renderGoals } from './goals.js';
import { burnArgs, recentWorkouts, recordsSheet, renderHistory, workoutSheet } from './history.js';
import { aboutSheet } from './about.js';
import { burnedByWeek } from '../burn.js';
import { goalFor } from '../streak.js';
import { activeGoals, MAX_GOALS } from '../goals.js';
import { stepLine } from './steps.js';
import { gainSince, overall, stalledLifts, START } from '../trends.js';
import { averageGraph, levelGraph, levelsFor, levelText, liftsGraph, strengthGraph } from './strength.js';

export const METRICS = [
  { key: 'weightKg', label: 'Weight', unit: 'kg', weight: true, dp: 1 },
  { key: 'waistCm', label: 'Waist', unit: 'cm', dp: 1 },
];
/** Older check-ins can hold measurements the app no longer shows. They're kept, and still exported. */
const holdsMore = (m) => Object.keys(m).some((k) => !['id', 'date', ...METRICS.map((d) => d.key)].includes(k));
const shown = (m) => METRICS.some((d) => Number.isFinite(m[d.key]));
const metricDef = (k) => METRICS.find((m) => m.key === k);

const ui = { tab: 'strength', graph: 'level', metric: 'weightKg', range: 'all', area: null, back: null, muscle: 'chest', trend: 'sessions', allCheckins: false, allPrs: false, allTimes: false, allLifts: false };

const unitOf = (def, units) => (def.weight ? units : def.unit);
const toDisplay = (def, v, units) => (v === null || v === undefined ? null : def.weight ? fromKg(v, units) : v);
const fromDisplay = (def, v, units) => (v === null || v === undefined ? null : def.weight ? toKg(v, units) : v);
const fmtMetric = (def, v, units) => (v === null || v === undefined ? '–' : `${round(toDisplay(def, v, units), def.dp).toLocaleString('en-GB')} ${unitOf(def, units)}`);

export function render(root, ctx) {
  const st = ctx.state;
  if (ctx.params[0] === 'history') { ctx.setTitle('Past workouts', { back: '#/progress' }); renderHistory(root, ctx); return; }
  if (ctx.params[0] === 'lift') { renderLift(root, ctx, decodeURIComponent(ctx.params[1] || '')); return; }
  ctx.setTitle('Progress');
  if (ui.tab === 'body') ctx.setActions(h('button.btn.small', { type: 'button', onclick: () => checkInSheet() }, 'Check in'));
  const stack = h('div.stack');
  root.append(stack);
  stack.append(segmented({ label: 'Progress section', value: ui.tab,
    options: [{ value: 'strength', label: 'Strength' }, { value: 'goals', label: 'Goals' }, { value: 'volume', label: 'Sessions' }, { value: 'body', label: 'Weight' }],
    onChange: (v) => { ui.tab = v; ctx.rerender(); } }));
  if (ui.tab === 'goals') renderGoals(stack, ctx);
  else if (ui.tab === 'body') renderBody(stack, ctx);
  else if (ui.tab === 'volume') renderVolume(stack, ctx);
  else renderStrength(stack, ctx);
  // Back from a lift: where the list was.
  if (ui.back !== null) { const y = ui.back; ui.back = null; requestAnimationFrame(() => window.scrollTo(0, y)); }
}

// ---------- Shared chart box ----------

/** Time range, kept with the chart it changes. earliest: the first day there's anything for. */
const rangePicker = (ctx, earliest) => (!C.hasRanges(todayFn(), earliest) ? null : segmented({ small: true, label: 'Range', value: ui.range, options: C.RANGES.map((r) => ({ value: r.id, label: r.label })), onChange: (v) => { ui.range = v; ctx.rerender(); } }));

/** Chart with a readout. Drag or tap to read any point; it rests on the latest one. */
function chartBox(result, { legend = null } = {}) {
  if (!result.svg) return h('div.no-data', h('p.muted.small', 'Nothing logged in this range yet.'));
  const holder = h('div.chart-holder', { html: result.svg });
  const read = h('div.readout.small', { 'aria-live': 'polite' });
  const svg = holder.querySelector('svg');
  const show = (hit, active) => {
    read.textContent = hit.label;
    read.classList.toggle('muted', !active);
    if (!active) return;
    const sel = svg.querySelector('.sel');
    sel.setAttribute('cx', hit.px); sel.setAttribute('cy', hit.py); sel.setAttribute('r', 5);
    const cross = svg.querySelector('.cross');
    cross.setAttribute('x1', hit.px); cross.setAttribute('x2', hit.px); cross.classList.add('on');
  };
  const at = (e) => {
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * svg.viewBox.baseVal.width;
    let best = null;
    const y = ((e.clientY - r.top) / r.height) * svg.viewBox.baseVal.height;
    // The nearest day, or with several lines the nearest point.
    const far = (hit) => (hit.apart ? Math.hypot(hit.px - x, hit.py - y) : Math.abs(hit.px - x));
    for (const hit of result.hits) if (!best || far(hit) <= far(best)) best = hit;
    if (best) show(best, true);
  };
  svg.addEventListener('pointerdown', at);
  svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) at(e); });
  if (result.hits.length) show(result.hits[result.hits.length - 1], false);
  return h('div.chart-box', read, holder, legend);
}

const moreButton = (ctx, key, label) => h('button.link-btn', { type: 'button', onclick: () => { ui[key] = !ui[key]; ctx.rerender(); } }, ui[key] ? 'Show fewer' : label);

/** Under a graph of what was really lifted, with an estimate shaded above it. */
const liftedKey = () => h('div.legend', h('span', h('i', { style: { background: 'var(--accent)' } }), 'Heaviest you lifted'), h('span', h('i.shade'), 'About what you could lift once'));

const legend = (items) => h('div.legend', items.map(([cls, label]) => h('span', h('i', { style: { background: `var(--${cls})` } }), label)));

function targetBlock(ctx, key, { start, current, def, label, fmt }) {
  const t = ctx.state.targets[key];
  const btn = h('button.link-btn', { type: 'button', onclick: () => targetSheet(key, def, label) }, 'Edit');
  if (t === undefined) return null;
  const p = C.targetProgress(start, current, t);
  return h('div.stack.tight',
    h('div.row.between', h('span.small', h('b', `Target ${fmt(t)}`), h('span.muted', ` · ${Math.round(p)}% there`)), btn),
    bar(p, 100, { cls: p >= 100 ? '.good' : '', label: `Progress to ${label} target` }));
}

function targetSheet(key, def, label) {
  const st = store.get();
  const units = st.settings.units;
  const cur = st.targets[key];
  const isWeight = def?.weight || key.startsWith('lift:');
  let val = cur !== undefined ? (isWeight ? round(fromKg(cur, units), 1) : cur) : null;
  sheet(`${label} target`, (close) => h('div.stack',
    field(`Target (${isWeight ? units : def?.unit || ''})`, numInput({ value: val ?? '', label: 'Target value', onInput: (v) => { val = parseNum(v); } })),
    h('div.row.end',
      cur !== undefined ? h('button.btn.danger', { type: 'button', onclick: () => { store.commit((s) => { delete s.targets[key]; }); close(); } }, 'Clear') : null,
      h('button.btn.primary', { type: 'button', onclick: () => {
        if (val === null) { toast('Enter a value'); return; }
        store.commit((s) => { s.targets[key] = isWeight ? toKg(val, units) : val; });
        close();
      } }, 'Save'))));
}

// ---------- Body ----------

function renderBody(stack, ctx) {
  const st = ctx.state;
  const units = st.settings.units;
  const today = todayFn();
  // Waist only once it's been measured.
  const waist = st.metrics.some((m) => Number.isFinite(m.waistCm));
  const def = metricDef(waist ? ui.metric : 'weightKg');
  const series = S.metricSeries(st.metrics, def.key);
  const from = C.rangeStart(ui.range, today, series[0]?.x);
  const pts = C.filterRange(series, from, today).map((p) => ({ x: p.x, y: toDisplay(def, p.y, units) }));
  const target = st.targets['metric:' + def.key];
  const targetDisp = target !== undefined ? toDisplay(def, target, units) : null;
  const week = def.key === 'weightKg' ? S.weekOverWeek(st.metrics, 'weightKg', today).delta : null;
  const seriesArr = [];
  const leg = [];
  if (def.key === 'weightKg') {
    seriesArr.push({ points: pts, cls: 's0', line: false, dots: true, name: 'weigh-in' });
    const avg = S.rollingAverage(C.filterRange(series, addDays(from, -6), today), 7).filter((p) => p.x >= from).map((p) => ({ x: p.x, y: toDisplay(def, p.y, units) }));
    if (pts.length > 1) {
      seriesArr.push({ points: avg, cls: 's0', name: '7-day average', area: true });
      leg.push(['accent', '7-day average, dots are weigh-ins']);
    }
  } else seriesArr.push({ points: pts, cls: 's0', dots: true, area: true });
  if (targetDisp !== null) leg.push(['good', 'Target']);
  const chart = C.lineChart({ series: seriesArr, target: targetDisp, from, to: today, fmt: (v) => round(v, def.dp).toLocaleString('en-GB'), title: `${def.label} chart` });
  const latest = series[series.length - 1];
  const startVal = series[0]?.y ?? null; // the whole history, so progress doesn't change with the chart range
  // One weigh-in isn't an average: say what it was, and when.
  const few = def.key !== 'weightKg' || series.filter((p) => p.x > addDays(today, -7)).length < 2;
  const curVal = few ? latest?.y ?? null : S.recentAverage(series, today, 7);
  const first = def.key === 'weightKg' ? seriesArr[1]?.points[0]?.y : pts[0]?.y;
  const lastY = def.key === 'weightKg' ? toDisplay(def, curVal, units) : pts[pts.length - 1]?.y;
  const moved = Number.isFinite(first) && Number.isFinite(lastY) && pts.length > 1 ? round(lastY - first, def.dp) : null;
  stack.append(h('section.card', { 'aria-label': def.label },
    waist ? metricChips(ctx, def) : null,
    h('div.headline', h('div', h('div.big-num', fmtMetric(def, curVal, units)), h('div.small.muted', !few ? `7-day average${week === null ? '' : `, ${round(fromKg(Math.abs(week), units), 1) ? `${week > 0 ? 'up' : 'down'} ${fmtMetric(def, Math.abs(week), units)} on last week` : 'same as last week'}`}` : latest ? `Logged ${fmtDate(latest.x, { year: latest.x.slice(0, 4) !== today.slice(0, 4) })}` : 'No entries yet')),
      moved === null ? null : h('span.badge', `${moved > 0 ? '+' : moved < 0 ? '−' : '±'}${Math.abs(moved).toLocaleString('en-GB')} ${unitOf(def, units)} since ${fmtDate(pts[0].x)}`)),
    chartBox(chart, { legend: leg.length > 1 ? legend(leg) : null }),
    rangePicker(ctx, series[0]?.x),
    targetBlock(ctx, 'metric:' + def.key, { start: startVal, current: curVal, def, label: def.label, fmt: (v) => fmtMetric(def, v, units) })));

  // Entries
  const entries = st.metrics.filter(shown).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!entries.length) {
    stack.append(h('div.card', empty('No check-ins yet', 'Log your weight, and your waist if you like.',
      h('button.btn.primary', { type: 'button', onclick: () => checkInSheet() }, 'Check in'), 'heart')));
    return;
  }
  const rest = (m) => (Number.isFinite(m.waistCm) ? `Waist ${fmtMetric(METRICS[1], m.waistCm, units)}` : null);
  stack.append(h('section.card', { 'aria-label': 'Check-ins' }, h('div.card-head', h('h2', 'Check-ins'), h('span.small.muted', `${entries.length} logged`)),
    h('div', entries.slice(0, ui.allCheckins ? entries.length : 5).map((m) => h('button.list-btn', { type: 'button', 'aria-label': `Edit check-in ${fmtDate(m.date, { weekday: true, year: true })}`, onclick: () => checkInSheet(m.id) },
      h('span.grow', h('span.ex-name', fmtDate(m.date, { weekday: true, year: m.date.slice(0, 4) !== today.slice(0, 4) })), rest(m) ? h('span.small.muted.block', rest(m)) : null),
      Number.isFinite(m.weightKg) ? h('b.num', fmtMetric(METRICS[0], m.weightKg, units)) : null, icon('chev_r', '.go')))),
    entries.length > 5 ? moreButton(ctx, 'allCheckins', `Show all ${entries.length}`) : null));
}

const metricChips = (ctx, def) => segmented({ small: true, label: 'Show', value: def.key, options: METRICS.map((m) => ({ value: m.key, label: m.label })), onChange: (v) => { ui.metric = v; ctx.rerender(); } });

export function checkInSheet(id = null) {
  const st = store.get();
  const units = st.settings.units;
  const existing = id ? st.metrics.find((m) => m.id === id) : null;
  const d = existing ? { ...existing } : { date: todayFn() };
  const input = (def) => field(`${def.label} (${unitOf(def, units)})`,
    numInput({ value: Number.isFinite(d[def.key]) ? String(round(toDisplay(def, d[def.key], units), def.dp)) : '', label: def.label,
      onInput: (v) => { d[def.key] = fromDisplay(def, parseNum(v), units); } }));
  const save = () => {
    if (!shown(d)) { toast('Enter your weight or waist'); return; }
    store.commit((s) => {
      const vals = Object.fromEntries(METRICS.filter((m) => Number.isFinite(d[m.key])).map((m) => [m.key, d[m.key]]));
      const i = existing ? s.metrics.findIndex((m) => m.id === id) : s.metrics.findIndex((m) => m.date === d.date);
      if (i < 0) s.metrics.push({ id: uid(), date: d.date, ...vals });
      else {
        const was = { ...s.metrics[i], date: d.date };
        if (existing) for (const m of METRICS) delete was[m.key];
        s.metrics[i] = { ...was, ...vals };
      }
    });
    close();
    toast('Check-in saved');
  };
  const remove = async () => {
    if (!(await confirmSheet('Delete check-in?', `Delete the entry for ${fmtDate(d.date, { year: true })}?`, { ok: 'Delete', danger: true }))) return;
    store.commit((s) => {
      if (!holdsMore(existing)) { s.metrics = s.metrics.filter((m) => m.id !== id); return; }
      const m = s.metrics.find((x) => x.id === id);
      for (const def of METRICS) delete m[def.key];
    });
    close();
  };
  const close = sheet(existing ? 'Edit check-in' : 'Check-in', h('div.stack',
    field('Date', h('input', { type: 'date', value: d.date, max: todayFn(), onchange: (e) => { d.date = e.target.value; } })),
    h('div.grid2.top', METRICS.map(input)),
    h('div.sheet-foot', h('div.row.nowrap',
      existing ? h('button.btn.danger.big', { type: 'button', onclick: remove }, 'Delete') : null,
      h('button.btn.primary.big.grow', { type: 'button', onclick: save }, 'Save')))));
}

// ---------- Strength ----------

/** Go to a lift's own page. */
function showLift(ctx, id) {
  ui.back = window.scrollY;
  ui.allPrs = false;
  ui.allTimes = false;
  ctx.navigate(`progress/lift/${encodeURIComponent(id)}`);
}

const signed = (n, unit = '%') => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}${unit}`;

function renderStrength(stack, ctx) {
  const st = ctx.state;
  const today = todayFn();
  const bests = S.bestSets(st.workouts);
  if (!bests.length) {
    stack.append(h('div.card', empty('No lifts yet', 'Finish a workout and how strong you\'re getting shows up here.')));
    return;
  }
  const areas = AREAS.map(([name]) => name).filter((name) => bests.some((b) => areaOf(exById(st, b.exId)) === name));
  if (!areas.includes(ui.area)) ui.area = null;
  if (areas.length > 1) {
    stack.append(chipScroll({ class: 'area-chips', role: 'group', 'aria-label': 'Show' }, [null, ...areas].map((name) => h('button.chip', { type: 'button', 'aria-pressed': String(ui.area === name), onclick: () => { ui.area = name; ctx.rerender(); } }, name || 'All'))));
  }
  const all = overall(st.workouts, library(st), today);
  const shown = ui.area ? overall(st.workouts, library(st).filter((ex) => areaOf(ex) === ui.area), today) : all;
  stack.append(ui.area || all.need ? areaCard(ctx, shown, today) : overallCard(ctx, all, today), liftsCard(ctx, ui.area ? bests.filter((b) => areaOf(exById(st, b.exId)) === ui.area) : bests, all, today));
}

const headline = (big, sub, badge = null) => h('div.headline', h('div', h('div.big-num', big), h('div.small.muted', sub)), badge);
/** How much stronger over the dates on show: the number, and since when. Null when nothing's been done in them. extra: said when it's since the start. */
function gainLine(points, today, extra = '') {
  const g = gainSince(points, C.rangeStart(ui.range, today, points[0].x));
  if (!g) return null;
  const pct = Math.round(g.pct);
  const ago = C.rangeAgo(ui.range, today, points[0].x);
  return headline(signed(pct), `${pct > 0 ? 'stronger than' : pct < 0 ? 'on' : 'level with'} ${ago || `when you started${extra}`}`);
}
const inFourWeeks = (n, text) => (n === null ? null : h('span.badge', { class: n > 0 ? 'good' : '' }, `${n ? text : 'No change'} in 4 weeks`));

/** One question at a time about how strong you are. The level first. */
const GRAPHS = [['level', 'Level'], ['gain', 'Gain'], ['lifts', 'Lifts'], ['average', 'Average'], ['volume', 'Volume']];

/** What each choice shows: {top, note, draw(range) or chart, key, row}. from: where every one of them starts. draw: null while there's nothing for it yet. */
const VIEWS = {
  level: (st, today) => {
    const { points, name, level, only, steps } = levelGraph(st, today);
    const { row } = levelsFor(st, today, null);
    if (!points.length) return { note: st.settings.standards ? 'Your level over time shows up here.' : 'Your level over time shows up here once you\'ve said who to compare you with.', row };
    const before = points.filter((p) => p.x <= addDays(today, -28)).at(-1);
    const change = before && !only ? Number(level) - Number(levelText(before.y)) : null;
    return { top: headline(name, `Level ${level} of ${steps.length}${only ? ` so far, from your ${only} lift only` : ''}`, inFourWeeks(change && round(change, 1), signed(change && round(change, 1), ''))), row,
      draw: (range) => ({ series: [{ points: range(points), cls: 's0', dots: points.length < 12 }], steps, fmt: (v) => (Number.isInteger(v) ? String(v) : levelText(v)), title: 'Level over time' }) };
  },
  gain: (st, today, all, from) => {
    return { top: gainLine(all.points, today),
      note: 'The average of all your exercises with a weight. Big lifts count double.',
      draw: () => { const points = gainSince(all.points, from)?.points || []; return { series: [{ points, cls: 's0', dots: points.length < 12 }], fmt: (v) => signed(round(v, 1)), title: 'How much stronger, in percent' }; } };
  },
  lifts: (st, today) => {
    const lines = liftsGraph(st, today);
    if (!lines.length) return { note: NO_LIFTS };
    return { note: 'The heaviest you really lifted each time.',
      draw: (range) => ({ series: lines.map((l) => ({ points: range(l.points), cls: `lift ${l.cls}`, end: l.label, name: l.name, dots: l.points.length < 12 })), unit: ` ${st.settings.units}`, title: 'Heaviest lifted on each main lift' }),
      key: h('div.legend.lift-key', lines.map((l) => h('span', h('i', { class: l.cls }), l.name.endsWith(l.label.toLowerCase()) || l.name === l.label ? l.name : `${l.label}: ${l.name}`))) };
  },
  average: (st, today) => {
    const { points, names, missing } = averageGraph(st, today);
    if (!points.length) return { note: NO_LIFTS };
    return { top: headline(`${round(points.at(-1).y, 1)} ${st.settings.units}`, names.length > 1 ? 'on average, on your main lifts' : 'on your main lift'),
      note: `${names.length > 1 ? 'The heaviest you lifted last time on ' : ''}${listed(names)}.${missing.length ? ` Nothing yet for ${listed(missing)}.` : ''}`,
      draw: (range) => ({ series: [{ points: range(points), cls: 's0', dots: points.length < 12 }], unit: ` ${st.settings.units}`, title: 'Average of the main lifts' }), key: liftedKey() };
  },
  volume: (st, today, all, from) => {
    const vol = S.volumeByWeek(st.workouts);
    const weeks = S.weeksBetween(from, today);
    const show = (kg) => `${Math.round(fromKg(kg, st.settings.units)).toLocaleString('en-GB')} ${st.settings.units}`;
    const bars = weekBars(weeks, weekStart(today), (w) => fromKg(vol[w] || 0, st.settings.units)).map((b, i) => ({ ...b, full: `Week of ${fmtDate(weeks[i], { year: true })}: ${show(vol[weeks[i]] || 0)}` }));
    return { top: headline(show(weeks.reduce((a, w) => a + (vol[w] || 0), 0)), `lifted since ${fmtDate(from, { year: true })}`),
      note: 'Every rep times its weight, a bar for each week. It\'s how much work you did, not how strong you are.',
      chart: C.barChart({ bars, read: (b) => b.full, fmt: (v) => (v >= 1000 ? `${round(v / 1000, 1)}k` : String(Math.round(v))), title: `Weight lifted each week in ${st.settings.units}` }) };
  },
};
const NO_LIFTS = 'Starts once you\'ve done a bench press, a row or pulldown, a squat or a deadlift.';

/** How strong you are, asked in five ways: one graph at a time. */
function overallCard(ctx, all, today) {
  // The same dates on all five, so switching never moves them.
  const first = all.points[0].x;
  const from = C.rangeStart(ui.range, today, first);
  const v = VIEWS[ui.graph](ctx.state, today, all, from);
  const chart = v.chart ? v.chart : v.draw ? C.lineChart({ ...v.draw((points) => C.filterRange(points, from, today)), from, to: today }) : null;
  return h('section.card', { 'aria-label': 'Overall strength' }, h('h2', 'Overall strength'),
    segmented({ small: true, label: 'Show', value: ui.graph, options: GRAPHS.map(([value, label]) => ({ value, label })), onChange: (x) => { ui.graph = x; ctx.rerender(); } }),
    v.top, v.note ? h('p.small.muted', v.note) : null,
    chart ? chartBox(chart, { legend: v.key }) : null,
    chart ? rangePicker(ctx, first) : null,
    v.row);
}

/** How much stronger one area of the body is, and its main lifts in kg. */
function areaCard(ctx, all, today) {
  const st = ctx.state;
  const title = `${ui.area ? oneOf(ui.area) : 'Overall'} strength`;
  const level = levelsFor(st, today, ui.area);
  if (all.need) {
    const why = all.need < START ? `Your graph starts once you've done the same exercise ${START} times: ${all.need} more to go.`
      : ui.area ? 'The graph is for exercises with a weight. How far you\'ve come on the others is below.' : 'Your graph starts once you\'ve lifted weights a few times.';
    return h('section.card', { 'aria-label': title }, h('div', h('h2', title), h('p.small.muted.sub', why)), level.row);
  }
  // Before the first point there's only empty space.
  const { points, what } = strengthGraph(st, today, ui.area, AREAS.find(([name]) => name === ui.area)?.[1]);
  const first = points[0]?.x || today;
  const from = C.rangeStart(ui.range, today, first);
  const chart = C.lineChart({ series: [{ points: C.filterRange(points, from, today), cls: 's0', dots: points.length < 12 }], marks: level.marks, unit: ` ${st.settings.units}`, from, to: today, fmt: (v) => String(round(v, 1)), title: `${title} chart` });
  return h('section.card', { 'aria-label': title }, h('h2', title),
    gainLine(all.points, today, Object.keys(all.lifts).length > 1 ? `, over ${Object.keys(all.lifts).length} exercises` : ''),
    h('p.small.muted', what),
    chartBox(chart, { legend: liftedKey() }),
    rangePicker(ctx, first),
    level.row);
}

const AREAS = [['Chest', ['chest']], ['Back', ['back']], ['Shoulders', ['shoulders']], ['Arms', ['biceps', 'triceps', 'forearms']], ['Legs', LEGS], ['Core', ['core']]];
/** 'Legs' as in 'Leg strength'. */
const oneOf = (area) => area.replace(/s$/, '');
const areaOf = (ex) => AREAS.find(([, muscles]) => muscles.includes(ex?.primary))?.[0] || 'Other';
/** Exercises not done for this long wait behind a tap. */
const LATELY = 42;

/** How far an exercise has come since its first session: '+12%', '+3 reps', '−10 kg help'. Null until there's something to compare. */
function comeOn(st, id, all) {
  if (Object.hasOwn(all.lifts, id)) { const n = Math.round(all.lifts[id]); return { n, text: signed(n) }; }
  const help = isAssisted(id);
  if (!help && !S.isBodyweightOnly(id, st.workouts)) return null;
  const ys = (help ? S.helpSeries : S.repsSeries)(id, st.workouts).map((p) => p.y);
  if (ys.length < START) return null;
  const best = help ? Math.min : Math.max;
  const n = best(...ys.slice(-2)) - ys[0];
  if (help) { const v = round(fromKg(n, st.settings.units), 1); return { n: -n, text: signed(v, ` ${st.settings.units} help`) }; }
  return { n, text: signed(n, isTimed(id) ? ' sec' : Math.abs(n) === 1 ? ' rep' : ' reps') };
}

/** Every exercise by area of the body: its best set, how far it's come, and whether it's stuck. Tap one for its own page. */
function liftsCard(ctx, bests, all, today) {
  const st = ctx.state;
  const units = st.settings.units;
  const last = {};
  for (const w of st.workouts) for (const e of w.exercises || []) if (!last[e.exId] || last[e.exId] < w.date) last[e.exId] = w.date;
  const recent = bests.filter((b) => last[b.exId] >= addDays(today, -LATELY));
  const list = ui.allLifts || !recent.length ? bests : recent;
  const older = recent.length ? bests.length - recent.length : 0;
  const stuck = new Map(stalledLifts(st.workouts, today, Infinity).map((t) => [t.exId, t.weeks]));
  const size = (b) => (isAssisted(b.exId) ? 0 : S.worth(b.kg, b.reps));
  const row = (b) => {
    const up = comeOn(st, b.exId, all);
    return h('button.list-btn.ex', { type: 'button', onclick: () => showLift(ctx, b.exId) }, exIcon(exById(st, b.exId)),
      h('span.grow', h('span.ex-name.block', exName(st, b.exId)), h('span.small.muted.dot-list.num',
        h('span', `${setText(b, units, isTimed(b.exId))}${isAssisted(b.exId) ? ' help' : ''}`), stuck.has(b.exId) ? h('span.warn', `No gain in ${stuck.get(b.exId)} weeks`) : null, goalTag(st, b.exId))),
      up ? h('strong.num', { class: up.n > 0 ? 'good' : 'muted' }, up.text) : null, icon('chev_r', '.go'));
  };
  const title = ui.area ? `${oneOf(ui.area)} exercises` : 'Your exercises';
  return h('section.card', { 'aria-label': title },
    h('div', h('h2', title), h('p.small.muted.sub', 'Your best set, and how far you\'ve come since you started it.')),
    [...AREAS.map(([name]) => name), 'Other'].map((name) => {
      const xs = list.filter((b) => areaOf(exById(st, b.exId)) === name).sort((a, b) => size(b) - size(a) || b.reps - a.reps);
      return xs.length ? h('div', ui.area ? null : h('h3.group', name), xs.map(row)) : null;
    }),
    older ? moreButton(ctx, 'allLifts', `Show ${older} not done lately`) : null);
}

/** A set for a tile: it only ever breaks between the weight and the reps. */
const setParts = (s, units, timed = false) => [h('span.part', fmtWeight(s.kg, units)), ' ', h('span.part', `× ${timed ? countText(s.reps, true) : s.reps}`)];
const tile = (v, l) => h('div.tile', h('div.v', v), h('div.l', l));

/** One lift: what's next, its chart, its goal and its records. */
function renderLift(root, ctx, id) {
  const st = ctx.state;
  const units = st.settings.units;
  const today = todayFn();
  const stack = h('div.stack');
  root.append(stack);
  const ex = exById(st, id);
  ctx.setTitle(ex ? exName(st, id) : 'Exercise', { back: '#/progress' });
  if (!ex || !st.workouts.some((w) => (w.exercises || []).some((e) => e.exId === id))) {
    stack.append(h('div.card', empty('Nothing logged yet', 'Once you\'ve done this exercise, how it\'s going shows up here.')));
    return;
  }
  const help = isAssisted(id);
  const timed = isTimed(id);
  const byReps = S.isBodyweightOnly(id, st.workouts);
  const held = timed && !byReps; // a hold with a weight
  const weights = !byReps && !held && !help;
  const series = (byReps ? S.repsSeries : held ? S.heldSeries : help ? S.helpSeries : S.liftedSeries)(id, st.workouts);
  const show = (y) => (byReps ? y : fromKg(y, units));
  const from = C.rangeStart(ui.range, today, series[0]?.x);
  const target = st.targets[`lift:${id}:${byReps ? 'reps' : 'e1rm'}`];
  const chart = C.lineChart({ series: [{ points: C.filterRange(series, from, today).map((p) => ({ x: p.x, y: show(p.y), ...(weights ? { est: show(p.est) } : {}) })), cls: 's0', dots: true, area: !weights }], unit: weights ? ` ${units}` : '',
    target: target !== undefined ? show(target) : null, from, to: today, fmt: (v) => String(round(v, byReps ? 0 : 1)),
    title: byReps ? (timed ? 'Longest hold chart' : 'Best reps chart') : help ? 'Help used chart' : held ? 'Heaviest hold chart' : 'Heaviest lifted and estimated max chart', goal: goalPath(st, id, byReps ? 'reps' : 'kg') });
  const bests = S.exerciseBests(id, st.workouts);
  const top = S.bestSets(st.workouts).find((b) => b.exId === id);
  const max = Math.max(0, ...S.e1rmSeries(id, st.workouts).map((p) => p.y));
  // What was really lifted first, then what it's worth.
  const lifted = byReps || help || !top ? [] : [tile(setParts(top, units, timed), top.heaviest ? 'Best set' : 'Best and heaviest set'), top.heaviest ? tile(setParts(top.heaviest, units), 'Heaviest') : null,
    max ? tile(`About ${Math.round(fromKg(max, units))} ${units}`, 'For one rep, estimated') : null].filter(Boolean);
  if (lifted.length === 1) lifted.push(tile(String(bests.sessions), 'Sessions'));
  const most = Math.max(0, ...series.map((p) => p.y));
  stack.append(h('section.card', { 'aria-label': exName(st, id) },
    h('div.lift-top', howBtn(st, id), h('div.grow', h('div.small.muted', muscleText([ex.primary])), goalLine(st, id))),
    stepLine(st, today, id),
    byReps ? h('div.tiles', tile(timed ? `${most} sec` : String(most), timed ? 'Longest hold' : 'Best reps in a set'), tile(String(series.length), 'Sessions'))
      : help ? h('div.tiles', tile(fmtWeight(bests.kg, units), 'Least help'), tile(String(bests.sessions), 'Sessions'))
        : h('div.tiles', { class: lifted.length > 2 ? 'three' : '' }, lifted),
    chartBox(chart, { legend: weights ? liftedKey() : null }),
    rangePicker(ctx, series[0]?.x),
    h('p.tiny.muted', byReps ? 'Bodyweight exercise: progress is your best set each session.' : help ? 'How much the machine helped. Lower is stronger: at nothing, it\'s a full pull-up.' : held ? 'The graph shows the heaviest you held each session.' : 'The line is your heaviest set each day, even for 1 rep. The estimate is a guide, worked out from your weights, reps and how many sets you did. It goes by your last two sessions, so one day doesn\'t swing it. Warm-ups, drop sets and lighter sessions are left out.'),
    help || held ? null : goalLink(st, id, target)));
  stack.append(historyCard(ctx, id, weights));
  const prs = st.workouts.flatMap((w) => (w.prs || []).filter((p) => p.exId === id).map((p) => ({ ...p, date: w.date }))).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (byReps && !prs.length) return;
  stack.append(h('section.card', { 'aria-label': 'Records' }, h('div.card-head', h('h2', 'Records'), h('span.small.muted', `${prs.length} so far`)),
    prs.length ? h('div', prs.slice(0, ui.allPrs ? prs.length : 6).map((p) => h('div.line',
      icon('trophy', '.gold'), h('span.grow', p.type === 'e1rm' ? `Best set ${fmtWeight(p.kg, units)} × ${p.reps}` : p.type === 'weight' ? `${help ? 'Least help' : 'Heaviest'} ${fmtWeight(p.kg, units)} × ${p.reps}` : `${countText(p.reps, isTimed(p.exId))}${p.kg ? ` at ${fmtWeight(p.kg, units)}` : ''}`),
      h('span.small.muted', fmtDate(p.date, { year: p.date.slice(0, 4) !== today.slice(0, 4) }))))) : h('p.small.muted', 'No records yet. They start from your third session.'),
    prs.length > 6 ? moreButton(ctx, 'allPrs', `Show all ${prs.length}`) : null));
}

/** Every time it was done, newest first: the date, the sets, and with a weight what that day says could be lifted once. Tap one for the whole workout, to look or put it right. */
function historyCard(ctx, id, weights) {
  const st = ctx.state;
  const units = st.settings.units;
  const year = todayFn().slice(0, 4);
  const all = S.sessionsOf(id, st.workouts);
  const places = new Set(all.map((s) => s.place)).size > 1;
  const row = (s) => h('button.time-row', { type: 'button', role: 'row', onclick: () => workoutSheet(ctx, s.id) },
    h('span', { role: 'cell' }, h('b', fmtDate(s.date)), s.date.slice(0, 4) !== year ? h('span.small.muted', s.date.slice(0, 4)) : null,
      places && s.place ? h('span.small.muted', st.profiles.find((p) => p.id === s.place)?.name) : null),
    h('span', { role: 'cell' }, setLinesText(s.sets, units, s.timed).map((t) => h('span', t)), s.test || s.eased ? h('span.small.muted', s.test ? 'Test day' : 'Lighter on purpose') : null),
    weights ? h('span', { role: 'cell' }, s.est ? fmtWeight(toKg(Math.round(fromKg(s.est, units)), units), units) : '–') : null, icon('chev_r', '.go'));
  return h('section.card', { 'aria-label': 'History' }, h('div.card-head', h('h2', 'History'), h('span.small.muted', `${all.length} session${all.length === 1 ? '' : 's'}`)),
    h('div.times', { role: 'table', 'aria-label': `${exName(st, id)} history`, class: weights ? '' : 'plain' },
      h('div.time-row.small.muted', { role: 'row' }, ['Date', 'Sets', weights ? 'Estimate' : null].filter(Boolean).map((t) => h('span', { role: 'columnheader' }, t)), h('span', { 'aria-hidden': 'true' })),
      all.slice(0, ui.allTimes ? all.length : 6).map(row)),
    all.length > 6 ? moreButton(ctx, 'allTimes', `Show all ${all.length}`) : null);
}

/** The path from where a goal started to its number, for the lift on show. */
function goalPath(st, id, kind) {
  const g = activeGoals(st.liftGoals).find((x) => x.exId === id && x.kind === kind);
  const v = (kg) => (kind === 'reps' ? kg : fromKg(kg, st.settings.units));
  return g ? [{ x: g.from, y: v(g.start) }, { x: g.by, y: v(g.target) }] : null;
}

/** Under a lift's chart: its goal, or a way to set one. */
function goalLink(st, id, target) {
  const g = activeGoals(st.liftGoals).find((x) => x.exId === id);
  if (g) return h('p.small.muted', h('span.goal-key', { 'aria-hidden': 'true' }), `Dashed line: ${goalTitle(st, g)} by ${fmtDate(g.by, { year: true })}`);
  if (activeGoals(st.liftGoals).length >= MAX_GOALS || st.resting.some((r) => r.exId === id && !r.back)) return null;
  return h('button.btn.block', { type: 'button', onclick: () => goalSheet({ exId: id, target: target ?? null }) }, icon('target'), 'Set a goal for this lift');
}

// ---------- Training volume ----------

/** This week's records, when there are any. */
function weekRecords(ctx, wk) {
  const weekW = ctx.state.workouts.filter((w) => w.date >= wk && w.date <= addDays(wk, 6));
  const n = S.liftsWithPRs(weekW);
  return n ? h('section.card.rows', { 'aria-label': 'Records this week' }, h('button.nav-row', { type: 'button', onclick: () => recordsSheet('Records this week', weekW, (id) => showLift(ctx, id)) },
    icon('trophy', '.gold'), h('span.grow', h('b', `${n} record${n > 1 ? 's' : ''} this week`)), icon('chev_r', '.go'))) : null;
}

/** Sets per muscle this week. Tap one for its history. */
function musclesCard(ctx, sets, today, weeks) {
  const st = ctx.state;
  const wk = weekStart(today);
  const t = st.routine?.active ? E.weeklyTargets(st.builder.goal, st.builder.focus) : null;
  const now = (m) => Math.round(sets[wk]?.[m] || 0);
  const shown = MUSCLES.filter((m) => needsWork(m, t && st.builder.focus) || Object.values(sets).some((x) => x[m])); // an optional muscle once it's been worked
  const max = Math.max(1, ...shown.map((m) => Math.max(t?.[m].max || 0, now(m))));
  const tgt = t?.[ui.muscle];
  return h('section.card', { 'aria-label': 'Sets per muscle' },
    h('div', h('h2', 'Sets per muscle'), h('p.small.muted.sub', `Done this week${t ? '. The tick marks your target.' : '.'} Tap a muscle for its history.`)),
    h('div.vol.pick', shown.map((m) => volRow(MUSCLE_LABEL[m], now(m), t?.[m] || { min: 1, max: 1 }, max, { 'aria-pressed': String(m === ui.muscle), 'aria-label': `${MUSCLE_LABEL[m]}, ${now(m)} sets this week. Show history`, onclick: () => { ui.muscle = m; ctx.rerender(); } }))),
    h('p.tiny.muted', 'Exercises that also work a muscle count for half.'),
    h('div.hr'),
    h('h3', `${MUSCLE_LABEL[ui.muscle]}, sets each week`),
    chartBox(C.barChart({ bars: weekBars(weeks, wk, (w) => Math.round(sets[w]?.[ui.muscle] || 0)), target: tgt ? tgt.min : null, fmt: (v) => `${Math.round(v)}`, title: `Weekly ${ui.muscle} sets` }),
      { legend: tgt ? legend([['accent', 'Sets done'], ['text', `Target ${tgt.min === tgt.max ? tgt.max : `${tgt.min}–${tgt.max}`}`]]) : null }));
}

/** One bar per week. The current week is lighter: it isn't finished. */
const weekBars = (weeks, thisWk, value, cls = '') => weeks.map((wk) => ({ label: `${Number(wk.slice(8))}/${Number(wk.slice(5, 7))}`, full: wk === thisWk ? 'This week so far' : `Week of ${fmtDate(wk)}`, y: value(wk), cls: `${cls}${wk === thisWk ? ' partial' : ''}` }));

/** About what was burned each week. A guide for comparing weeks, so it's never a target. */
function caloriesView(ctx, weeks) {
  const st = ctx.state;
  const by = burnedByWeek(st.workouts, burnArgs(st));
  const ask = (label) => h('button.link-btn', { type: 'button', onclick: () => aboutSheet() }, label);
  if (!by) return [h('p.small.muted', 'This goes by your body weight, and there isn\'t one yet.'), ask('Add your weight')];
  const show = (n) => `about ${n.toLocaleString('en-GB')} calories`;
  const bars = weekBars(weeks, weekStart(todayFn()), (w) => by[w] || 0).map((b, i) => ({ ...b, full: `Week of ${fmtDate(weeks[i], { year: true })}: ${by[weeks[i]] ? show(by[weeks[i]]) : 'none yet'}` }));
  const all = weeks.reduce((a, w) => a + (by[w] || 0), 0);
  const first = st.workouts.reduce((a, w) => (w.date < a ? w.date : a), todayFn());
  const { heightCm, born, standards } = st.settings;
  return [headline(`About ${all.toLocaleString('en-GB')}`, `calories since ${fmtDate(first > weeks[0] ? first : weeks[0], { year: true })}`),
    h('p.small.muted', 'On top of what resting would have burned. It could be a third to a half out, so use it to compare your own weeks, not to decide what to eat.'),
    chartBox(C.barChart({ bars, read: (b) => b.full, title: 'About how many calories each week' })),
    !heightCm || !born || !standards ? ask('Add your details') : null];
}

/** Sessions, calories or cardio by week: one chart, one question at a time. The weight lifted each week is in Strength. */
function trendCard(ctx, today, weeks, earliest) {
  const st = ctx.state;
  const wk = weekStart(today);
  const cardio = S.cardioMinutesByWeek(st.workouts);
  const hasCardio = Object.keys(cardio).length > 0;
  if (ui.trend === 'cardio' && !hasCardio) ui.trend = 'sessions';
  const by = ui.trend === 'sessions' ? S.sessionsByWeek(st.workouts) : null;
  const goal = goalFor(st.game.goals, wk);
  const chart = ui.trend === 'sessions' ? C.barChart({ bars: weekBars(weeks, wk, (w) => by[w] || 0), target: goal, title: 'Sessions per week' })
    : C.barChart({ bars: weekBars(weeks, wk, (w) => cardio[w] || 0, 'cardio'), title: 'Cardio minutes per week' });
  const target = ui.trend === 'sessions' ? goal : null;
  return h('section.card', { 'aria-label': 'Week by week' }, h('h2', 'Week by week'),
    segmented({ small: true, label: 'Show', value: ui.trend, options: [{ value: 'sessions', label: 'Sessions' }, { value: 'calories', label: 'Calories' }, ...(hasCardio ? [{ value: 'cardio', label: 'Cardio (min)' }] : [])], onChange: (v) => { ui.trend = v; ctx.rerender(); } }),
    ui.trend === 'calories' ? caloriesView(ctx, weeks) : chartBox(chart, { legend: target ? legend([['accent', 'Done'], ['text', `Goal ${target}`]]) : null }),
    rangePicker(ctx, earliest));
}

function renderVolume(stack, ctx) {
  const st = ctx.state;
  const today = todayFn();
  if (!st.workouts.length) {
    stack.append(h('div.card', empty('No training yet', 'Weekly sessions, sets and cardio appear once you log workouts.')));
    return;
  }
  const wk = weekStart(today);
  const earliest = st.workouts.reduce((a, w) => (w.date < a ? w.date : a), today);
  const from = C.rangeStart(ui.range, today, earliest);
  const weeks = S.weeksBetween(from, today);
  const sets = S.weeklySetsByMuscle(st.workouts, (id) => setShares(exById(st, id)));
  stack.append(...[weekRecords(ctx, wk)].filter(Boolean), recentWorkouts(ctx), trendCard(ctx, today, weeks, earliest), musclesCard(ctx, sets, today, weeks));
}
