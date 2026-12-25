// Progress tab: goals and lifts, training and past workouts, and weight.
import { h, segmented, sheet, toast, confirmSheet, field, numInput, empty, bar } from '../ui.js';
import * as store from '../store.js';
import * as C from '../charts.js';
import * as S from '../stats.js';
import * as E from '../engine.js';
import { LEGS, MUSCLES, MUSCLE_LABEL, isAssisted, isTimed, setShares } from '../data.js';
import { countText, fromKg, toKg, fmtWeight, setText } from '../units.js';
import { today as todayFn, addDays, fmtDate, parseNum, uid, weekStart, round } from '../util.js';
import { exName, exById, icon, exIcon, goalTag, volRow } from './common.js';
import { goalSheet, goalTitle, renderGoals } from './goals.js';
import { recentWorkouts, recordsSheet, renderHistory } from './history.js';
import { goalFor } from '../streak.js';
import { activeGoals, MAX_GOALS } from '../goals.js';
import { stepsCard } from './steps.js';
import { liftGains, stalledLifts } from '../trends.js';

export const METRICS = [
  { key: 'weightKg', label: 'Weight', unit: 'kg', weight: true, dp: 1 },
  { key: 'waistCm', label: 'Waist', unit: 'cm', dp: 1 },
];
/** Older check-ins can hold measurements the app no longer shows. They're kept, and still exported. */
const holdsMore = (m) => Object.keys(m).some((k) => !['id', 'date', ...METRICS.map((d) => d.key)].includes(k));
const shown = (m) => METRICS.some((d) => Number.isFinite(m[d.key]));
const metricDef = (k) => METRICS.find((m) => m.key === k);

const ui = { tab: 'goals', metric: 'weightKg', range: '3m', lift: null, muscle: 'chest', trend: 'sessions', allCheckins: false, allPrs: false, allSteps: false };

const unitOf = (def, units) => (def.weight ? units : def.unit);
const toDisplay = (def, v, units) => (v === null || v === undefined ? null : def.weight ? fromKg(v, units) : v);
const fromDisplay = (def, v, units) => (v === null || v === undefined ? null : def.weight ? toKg(v, units) : v);
const fmtMetric = (def, v, units) => (v === null || v === undefined ? '–' : `${round(toDisplay(def, v, units), def.dp).toLocaleString('en-GB')} ${unitOf(def, units)}`);

export function render(root, ctx) {
  const st = ctx.state;
  if (ctx.params[0] === 'history') { ctx.setTitle('Workouts', { back: '#/progress' }); renderHistory(root, ctx); return; }
  ctx.setTitle('Progress');
  ctx.setActions(h('button.btn.small', { type: 'button', onclick: () => checkInSheet() }, 'Check in'));
  const stack = h('div.stack');
  root.append(stack);
  stack.append(segmented({ label: 'Progress section', value: ui.tab,
    options: [{ value: 'goals', label: 'Goals' }, { value: 'lifts', label: 'Lifts' }, { value: 'volume', label: 'Training' }, { value: 'body', label: 'Weight' }],
    onChange: (v) => { ui.tab = v; ctx.rerender(); } }));
  if (ui.tab === 'goals') renderGoals(stack, ctx);
  else if (ui.tab === 'body') renderBody(stack, ctx);
  else if (ui.tab === 'lifts') renderLifts(stack, ctx);
  else renderVolume(stack, ctx);
}

// ---------- Shared chart box ----------

/** Time range, kept with the chart it changes. */
const rangePicker = (ctx) => segmented({ small: true, label: 'Range', value: ui.range, options: C.RANGES.map((r) => ({ value: r.id, label: r.label })), onChange: (v) => { ui.range = v; ctx.rerender(); } });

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
    for (const hit of result.hits) if (!best || Math.abs(hit.px - x) <= Math.abs(best.px - x)) best = hit;
    if (best) show(best, true);
  };
  svg.addEventListener('pointerdown', at);
  svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) at(e); });
  if (result.hits.length) show(result.hits[result.hits.length - 1], false);
  return h('div.chart-box', read, holder, legend);
}

const moreButton = (ctx, key, label) => h('button.link-btn', { type: 'button', onclick: () => { ui[key] = !ui[key]; ctx.rerender(); } }, ui[key] ? 'Show fewer' : label);

const legend = (items) => h('div.legend', items.map(([cls, label]) => h('span', h('i', { style: { background: `var(--${cls})` } }), label)));

function targetBlock(ctx, key, { start, current, def, label, fmt }) {
  const t = ctx.state.targets[key];
  const btn = h('button.link-btn', { type: 'button', onclick: () => targetSheet(key, def, label) }, t !== undefined ? 'Edit' : 'Set a target');
  if (t === undefined) return h('div.row', btn);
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
  const def = metricDef(ui.metric);
  const series = S.metricSeries(st.metrics, def.key);
  const from = C.rangeStart(ui.range, today, series[0]?.x);
  const pts = C.filterRange(series, from, today).map((p) => ({ x: p.x, y: toDisplay(def, p.y, units) }));
  const target = st.targets['metric:' + def.key];
  const targetDisp = target !== undefined ? toDisplay(def, target, units) : null;
  const seriesArr = [];
  const leg = [];
  if (def.key === 'weightKg') {
    seriesArr.push({ points: pts, cls: 's0', line: false, dots: true, name: 'weigh-in' });
    const avg = S.rollingAverage(C.filterRange(series, addDays(from, -6), today), 7).filter((p) => p.x >= from).map((p) => ({ x: p.x, y: toDisplay(def, p.y, units) }));
    seriesArr.push({ points: avg, cls: 's0', name: '7-day average', area: true });
    leg.push(['accent', '7-day average, dots are weigh-ins']);
  } else seriesArr.push({ points: pts, cls: 's0', dots: true, area: true });
  if (targetDisp !== null) leg.push(['good', 'Target']);
  const chart = C.lineChart({ series: seriesArr, target: targetDisp, from, to: today, fmt: (v) => round(v, def.dp).toLocaleString('en-GB'), title: `${def.label} chart` });
  const latest = series[series.length - 1];
  const startVal = series[0]?.y ?? null; // the whole history, so progress doesn't change with the chart range
  const curVal = def.key === 'weightKg' ? S.recentAverage(series, today, 7) : latest?.y ?? null;
  const first = def.key === 'weightKg' ? seriesArr[1].points[0]?.y : pts[0]?.y;
  const lastY = def.key === 'weightKg' ? toDisplay(def, curVal, units) : pts[pts.length - 1]?.y;
  const moved = Number.isFinite(first) && Number.isFinite(lastY) && pts.length > 1 ? round(lastY - first, def.dp) : null;
  stack.append(h('section.card', { 'aria-label': def.label },
    metricChips(ctx, def),
    h('div.headline', h('div', h('div.big-num', fmtMetric(def, curVal, units)), h('div.small.muted', def.key === 'weightKg' ? '7-day average' : latest ? `Latest, ${fmtDate(latest.x)}` : 'No entries yet')),
      moved === null ? null : h('span.badge', `${moved > 0 ? '+' : moved < 0 ? '−' : '±'}${Math.abs(moved).toLocaleString('en-GB')} ${unitOf(def, units)} since ${fmtDate(pts[0].x)}`)),
    chartBox(chart, { legend: leg.length > 1 ? legend(leg) : null }),
    rangePicker(ctx),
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

// ---------- Lifts ----------

/** Lifts in the order worth looking at: most improved first, then most trained. */
function liftIds(st, today) {
  const count = {};
  for (const w of st.workouts) for (const e of w.exercises || []) if (S.entryE1rm(e) > 0 || (e.sets || []).some(S.isWorking)) count[e.exId] = (count[e.exId] || 0) + 1;
  const best = liftGains(st.workouts, today, 8, 99).map((g) => g.exId).filter((id) => count[id]);
  return [...best, ...Object.keys(count).filter((id) => !best.includes(id)).sort((a, b) => count[b] - count[a] || exName(st, a).localeCompare(exName(st, b)))];
}

function liftSheet(ctx, ids) {
  const st = ctx.state;
  const units = st.settings.units;
  const gains = Object.fromEntries(liftGains(st.workouts, todayFn(), 8, 99).map((g) => [g.exId, g]));
  sheet('Choose a lift', (close) => {
    const items = h('div');
    const draw = (q = '') => {
      const found = ids.filter((id) => exName(st, id).toLowerCase().includes(q));
      items.replaceChildren(...(found.length ? found.map((id) => {
        const b = S.exerciseBests(id, st.workouts);
        return h('button.list-btn.ex', { type: 'button', 'aria-current': id === ui.lift ? 'true' : undefined, onclick: () => { ui.lift = id; ui.allPrs = false; close(); ctx.rerender(); } },
          exIcon(exById(st, id)), h('span.grow', h('span.ex-name.block', exName(st, id)), h('span.small.muted.num', `${b.kg ? `${isAssisted(id) ? 'Least help' : 'Best'} ${fmtWeight(b.kg, units)} · ` : ''}${b.sessions} session${b.sessions === 1 ? '' : 's'}`)),
          gains[id] ? h('strong.good.num', `+${Math.round(gains[id].pct)}%`) : null, id === ui.lift ? icon('check', '.on') : null);
      }) : [h('p.muted.pad', 'No lift matches.')]));
    };
    draw();
    return h('div.stack', ids.length > 8 ? h('input', { type: 'search', placeholder: 'Search your lifts', 'aria-label': 'Search your lifts', oninput: (e) => draw(e.target.value.trim().toLowerCase()) }) : null,
      Object.keys(gains).length ? h('p.small.muted', 'Most improved in the last 8 weeks first.') : null, items);
  });
}

/** Go to a lift's chart. */
function showLift(ctx, id) {
  ui.tab = 'lifts';
  ui.lift = id;
  ui.allPrs = false;
  ctx.rerender();
  document.querySelector('.lift-card')?.scrollIntoView({ block: 'start' });
}

const AREAS = [['Chest', ['chest']], ['Back', ['back']], ['Shoulders', ['shoulders']], ['Arms', ['biceps', 'triceps']], ['Legs', LEGS], ['Core', ['core']]];

/** The best set ever on every exercise, by area of the body, the biggest first. Tap one for its chart. */
function bestsSheet(ctx) {
  const st = ctx.state;
  const units = st.settings.units;
  const size = (b) => S.epley(b.kg, b.reps) * (isAssisted(b.exId) ? 0 : 1);
  const all = S.bestSets(st.workouts).sort((a, b) => size(b) - size(a) || b.reps - a.reps);
  const areaOf = (b) => AREAS.find(([, muscles]) => muscles.includes(exById(st, b.exId)?.primary))?.[0] || 'Other';
  sheet('Your bests', (close) => h('div.stack', [...AREAS.map(([name]) => name), 'Other'].map((name) => {
    const list = all.filter((b) => areaOf(b) === name);
    return list.length ? h('section', { 'aria-label': name }, h('h3.group', name), list.map((b) => h('button.list-btn.ex', { type: 'button', onclick: () => { close(); showLift(ctx, b.exId); } },
      exIcon(exById(st, b.exId)),
      h('span.grow', h('span.ex-name.block', exName(st, b.exId)), h('span.small.muted.dot-list', h('span', fmtDate(b.date, { year: b.date.slice(0, 4) !== todayFn().slice(0, 4) })), b.heaviest ? h('span', `heaviest ${fmtWeight(b.heaviest, units)}`) : null, goalTag(st, b.exId))),
      h('strong.num', `${setText(b, units, isTimed(b.exId))}${isAssisted(b.exId) ? ' help' : ''}`)))) : null;
  })));
}

const liftButton = (ctx, ids) => h('button.pick-btn', { type: 'button', 'aria-label': `${exName(ctx.state, ui.lift)}. Choose another lift`, onclick: () => liftSheet(ctx, ids) },
  exIcon(exById(ctx.state, ui.lift)), h('span.grow', h('b.ex-name', exName(ctx.state, ui.lift)), h('span.small.muted.block', `${ids.length} lift${ids.length > 1 ? 's' : ''} logged`)), icon('chev_d', '.go'));

const tile = (v, l) => h('div.tile', h('div.v', v), h('div.l', l));

function renderLifts(stack, ctx) {
  const st = ctx.state;
  const units = st.settings.units;
  const today = todayFn();
  const ids = liftIds(st, today);
  if (!ids.length) {
    stack.append(h('div.card', empty('No lifts yet', 'Finish a workout and your best lifts and records show up here.')));
    return;
  }
  if (!ui.lift || !ids.includes(ui.lift)) ui.lift = ids[0];
  stack.append(h('div.card.rows', h('button.nav-row', { type: 'button', onclick: () => bestsSheet(ctx) }, icon('trophy', '.gold'),
    h('span.grow', h('b', 'Your bests'), h('span.small.muted', ids.length > 1 ? `Your best set on all ${ids.length} exercises` : 'Your best set so far')), icon('chev_r', '.go'))));
  const next = stepsCard(st, today, { all: ui.allSteps, more: (label) => moreButton(ctx, 'allSteps', label), show: (id) => showLift(ctx, id) });
  if (next) stack.append(next);
  const gains = gainsCard(ctx, today);
  if (gains) stack.append(gains);
  if (S.isBodyweightOnly(ui.lift, st.workouts)) { renderRepsLift(stack, ctx, ids); return; }
  const help = isAssisted(ui.lift);
  const series = (help ? S.helpSeries : S.e1rmSeries)(ui.lift, st.workouts);
  const from = C.rangeStart(ui.range, today, series[0]?.x);
  const pts = C.filterRange(series, from, today).map((p) => ({ x: p.x, y: fromKg(p.y, units) }));
  const key = `lift:${ui.lift}:e1rm`;
  const target = st.targets[key];
  const chart = C.lineChart({ series: [{ points: pts, cls: 's0', dots: true, area: true }], target: target !== undefined ? fromKg(target, units) : null, from, to: today, fmt: (v) => String(round(v, 1)), title: help ? 'Help used chart' : 'Estimated max chart', goal: goalLine(st, 'kg') });
  const bests = S.exerciseBests(ui.lift, st.workouts);
  const prs = st.workouts.flatMap((w) => (w.prs || []).filter((p) => p.exId === ui.lift).map((p) => ({ ...p, date: w.date }))).sort((a, b) => (a.date < b.date ? 1 : -1));
  stack.append(h('section.card.lift-card', { 'aria-label': exName(st, ui.lift) },
    liftButton(ctx, ids),
    help ? h('div.tiles', tile(fmtWeight(bests.kg, units), 'Least help'), tile(String(bests.sessions), 'Sessions'))
      : h('div.tiles.three', tile(fmtWeight(bests.e1rm, units), 'Est. max'), tile(fmtWeight(bests.kg, units), 'Heaviest'), tile(String(bests.sessions), 'Sessions')),
    chartBox(chart),
    rangePicker(ctx),
    h('p.tiny.muted', help ? 'How much the machine helped. Lower is stronger: at nothing, it\'s a full pull-up.' : 'Est. max (1RM) is the most you could probably lift once, worked out from your best set of 12 reps or fewer.'),
    help ? null : goalLink(st, target)));
  stack.append(h('section.card', { 'aria-label': 'Records' }, h('div.card-head', h('h2', 'Records'), h('span.small.muted', `${prs.length} so far`)),
    prs.length ? h('div', prs.slice(0, ui.allPrs ? prs.length : 6).map((p) => h('div.line',
      icon('trophy', '.gold'), h('span.grow', p.type === 'e1rm' ? `Est. max ${fmtWeight(p.value, units)}` : p.type === 'weight' ? `${help ? 'Least help' : 'Heaviest'} ${fmtWeight(p.kg, units)} × ${p.reps}` : `${countText(p.reps, isTimed(p.exId))}${p.kg ? ` at ${fmtWeight(p.kg, units)}` : ''}`),
      h('span.small.muted', fmtDate(p.date, { year: p.date.slice(0, 4) !== today.slice(0, 4) }))))) : h('p.small.muted', 'No records yet. Your first session sets the baseline.'),
    prs.length > 6 ? moreButton(ctx, 'allPrs', `Show all ${prs.length}`) : null));
}

/** The path from where a goal started to its number, for the lift on show. */
function goalLine(st, kind) {
  const g = activeGoals(st.liftGoals).find((x) => x.exId === ui.lift && x.kind === kind);
  const v = (kg) => (kind === 'reps' ? kg : fromKg(kg, st.settings.units));
  return g ? [{ x: g.from, y: v(g.start) }, { x: g.by, y: v(g.target) }] : null;
}

/** Under a lift's chart: its goal, or a way to set one. */
function goalLink(st, target) {
  const g = activeGoals(st.liftGoals).find((x) => x.exId === ui.lift);
  if (g) return h('p.small.muted', h('span.goal-key', { 'aria-hidden': 'true' }), `Dashed line: ${goalTitle(st, g)} by ${fmtDate(g.by, { year: true })}`);
  if (activeGoals(st.liftGoals).length >= MAX_GOALS || st.resting.some((r) => r.exId === ui.lift && !r.back)) return null;
  return h('button.btn.block', { type: 'button', onclick: () => goalSheet({ exId: ui.lift, target: target ?? null }) }, icon('target'), 'Set a goal for this lift');
}

function spark(series) {
  const ys = series.map((p) => p.y);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const pts = ys.map((y, i) => `${(2 + (i / (ys.length - 1)) * 76).toFixed(1)},${(22 - ((y - lo) / (hi - lo || 1)) * 18).toFixed(1)}`);
  return h('span.spark', { html: `<svg viewBox="0 0 80 26" aria-hidden="true"><polyline points="${pts.join(' ')}"/></svg>` });
}

/** The most improved lifts, and any that have stopped. Tap one to see its chart. */
function gainsCard(ctx, today) {
  const st = ctx.state;
  const u = st.settings.units;
  const gains = liftGains(st.workouts, today);
  const stalled = stalledLifts(st.workouts, today).filter((t) => !gains.some((g) => g.exId === t.exId));
  if (!gains.length && !stalled.length) return null;
  const row = (id, label, sub, end) => h('button.gain-row', { type: 'button', 'aria-pressed': String(id === ui.lift), 'aria-label': `${exName(st, id)}, ${label}. Show chart`, onclick: () => { ui.lift = id; ctx.rerender(); } },
    exIcon(exById(st, id)), h('span.grow', h('span.ex-name.block', exName(st, id)), h('span.small.muted.num.block', sub)), end);
  return h('section.card', { 'aria-label': 'Getting stronger' },
    gains.length ? h('div', h('h2', 'Getting stronger'), h('p.small.muted.sub', 'Most improved in the last 8 weeks. Tap one for its chart.')) : null,
    gains.length ? h('div.vol.pick', gains.map((g) => row(g.exId, `up ${Math.round(g.pct)}%`, `${Math.round(fromKg(g.from, u))} → ${Math.round(fromKg(g.to, u))} ${u} est. max`, [spark(g.series), h('strong.good.num', `+${Math.round(g.pct)}%`)]))) : null,
    stalled.length ? h(gains.length ? 'h3' : 'h2', 'Stalled') : null,
    stalled.length ? h('div.vol.pick', stalled.map((t) => row(t.exId, `no gain in ${t.weeks} weeks`, `No gain in ${t.weeks} weeks`, null))) : null);
}

function renderRepsLift(stack, ctx, ids) {
  const st = ctx.state;
  const today = todayFn();
  const series = S.repsSeries(ui.lift, st.workouts);
  const from = C.rangeStart(ui.range, today, series[0]?.x);
  const pts = C.filterRange(series, from, today);
  const key = `lift:${ui.lift}:reps`;
  const target = st.targets[key];
  const best = Math.max(0, ...series.map((p) => p.y));
  stack.append(h('section.card.lift-card', { 'aria-label': exName(st, ui.lift) },
    liftButton(ctx, ids),
    h('div.tiles', tile(isTimed(ui.lift) ? `${best} sec` : String(best), isTimed(ui.lift) ? 'Longest hold' : 'Best reps in a set'), tile(String(series.length), 'Sessions')),
    chartBox(C.lineChart({ series: [{ points: pts, cls: 's0', dots: true, area: true }], target: target ?? null, from, to: today, fmt: (v) => String(Math.round(v)), title: isTimed(ui.lift) ? 'Longest hold chart' : 'Best reps chart', goal: goalLine(st, 'reps') })),
    rangePicker(ctx),
    h('p.tiny.muted', 'Bodyweight exercise: progress is your best set each session.'),
    goalLink(st, target)));
}

// ---------- Consistency ----------

function consistencyCard(st, today) {
  const weeks = 16;
  const { from, days } = S.activityByDay(st.workouts, today, weeks);
  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(from, i);
    const n = days[d] || 0;
    cells.push(h('span.hm', { class: d > today ? 'future' : n >= 2 ? 'l2' : n ? 'l1' : '', title: `${fmtDate(d, { weekday: true })}: ${n ? n + ' workout' + (n > 1 ? 's' : '') : 'rest'}` }));
  }
  const active = Object.keys(days).length;
  return h('section.card', { 'aria-label': 'Consistency' },
    h('div', h('h2', 'Consistency'), h('p.small.muted.sub', `${active} training days in ${weeks} weeks`)),
    h('div.heat', h('div.heat-days', { 'aria-hidden': 'true' }, ['M', '', 'W', '', 'F', '', 'S'].map((d) => h('span', d))),
      h('div.heatmap', { role: 'img', 'aria-label': `Trained on ${active} days in the last ${weeks} weeks` }, cells)));
}

// ---------- Training volume ----------

function summaryCard(ctx, today, wk) {
  const st = ctx.state;
  const units = st.settings.units;
  const weekW = st.workouts.filter((w) => w.date >= wk && w.date <= addDays(wk, 6));
  const days = new Set(weekW.map((w) => w.date)).size;
  const prs = S.liftsWithPRs(weekW);
  const wt = S.weekOverWeek(st.metrics, 'weightKg', today);
  const delta = (d, f) => (d === null ? '–' : `${d > 0 ? '+' : d < 0 ? '−' : '±'}${f(Math.abs(d))}`);
  const label = [h('div.v', String(prs)), h('div.l', prs === 1 ? 'Lift with a record' : 'Lifts with a record')];
  const tiles = [
    h('div.tile', h('div.v', `${days}/${goalFor(st.game.goals, wk)}`), h('div.l', 'Days trained')),
    prs ? h('button.tile.tap', { type: 'button', 'aria-label': `${prs} lift${prs > 1 ? 's' : ''} with a record this week. Show what`, onclick: () => recordsSheet('Records this week', weekW, (id) => showLift(ctx, id)) }, icon('chev_r', '.go'), label) : h('div.tile', label),
    h('div.tile', h('div.v', delta(wt.delta, (v) => `${round(fromKg(v, units), 1)} ${units}`)), h('div.l', 'Weight vs last week')),
  ];
  return h('section.card', { 'aria-label': 'This week' }, h('h2', 'This week'), h('div.tiles.three', tiles));
}

/** Sets per muscle this week. Tap one for its history. */
function musclesCard(ctx, sets, today, weeks) {
  const st = ctx.state;
  const wk = weekStart(today);
  const t = st.routine?.active ? E.weeklyTargets(st.builder.goal, st.builder.focus) : null;
  const now = (m) => Math.round(sets[wk]?.[m] || 0);
  const max = Math.max(1, ...MUSCLES.map((m) => Math.max(t?.[m].max || 0, now(m))));
  const tgt = t?.[ui.muscle];
  return h('section.card', { 'aria-label': 'Sets per muscle' },
    h('div', h('h2', 'Sets per muscle'), h('p.small.muted.sub', `Done this week${t ? '. The tick marks your target.' : '.'} Tap a muscle for its history.`)),
    h('div.vol.pick', MUSCLES.map((m) => volRow(MUSCLE_LABEL[m], now(m), t?.[m] || { min: 1, max: 1 }, max, { 'aria-pressed': String(m === ui.muscle), 'aria-label': `${MUSCLE_LABEL[m]}, ${now(m)} sets this week. Show history`, onclick: () => { ui.muscle = m; ctx.rerender(); } }))),
    h('p.tiny.muted', 'Exercises that also work a muscle count for half.'),
    h('div.hr'),
    h('h3', `${MUSCLE_LABEL[ui.muscle]}, sets each week`),
    chartBox(C.barChart({ bars: weekBars(weeks, wk, (w) => Math.round(sets[w]?.[ui.muscle] || 0)), target: tgt ? tgt.min : null, fmt: (v) => `${Math.round(v)}`, title: `Weekly ${ui.muscle} sets` }),
      { legend: tgt ? legend([['accent', 'Sets done'], ['text', `Target ${tgt.min === tgt.max ? tgt.max : `${tgt.min}–${tgt.max}`}`]]) : null }));
}

/** One bar per week. The current week is lighter: it isn't finished. */
const weekBars = (weeks, thisWk, value, cls = '') => weeks.map((wk) => ({ label: `${Number(wk.slice(8))}/${Number(wk.slice(5, 7))}`, full: wk === thisWk ? 'This week so far' : `Week of ${fmtDate(wk)}`, y: value(wk), cls: `${cls}${wk === thisWk ? ' partial' : ''}` }));

/** Sessions, weight lifted or cardio by week: one chart, one question at a time. */
function trendCard(ctx, today, weeks) {
  const st = ctx.state;
  const units = st.settings.units;
  const wk = weekStart(today);
  const cardio = S.cardioMinutesByWeek(st.workouts);
  const hasCardio = Object.keys(cardio).length > 0;
  if (ui.trend === 'cardio' && !hasCardio) ui.trend = 'sessions';
  const vol = ui.trend === 'volume' ? S.volumeByWeek(st.workouts) : null;
  const by = ui.trend === 'sessions' ? S.sessionsByWeek(st.workouts) : null;
  const goal = goalFor(st.game.goals, wk);
  const chart = ui.trend === 'sessions' ? C.barChart({ bars: weekBars(weeks, wk, (w) => by[w] || 0), target: goal, title: 'Sessions per week' })
    : ui.trend === 'volume' ? C.barChart({ bars: weekBars(weeks, wk, (w) => fromKg(vol[w] || 0, units)), fmt: (v) => (v >= 1000 ? `${round(v / 1000, 1)}k` : String(Math.round(v))), title: `Weight lifted per week in ${units}` })
      : C.barChart({ bars: weekBars(weeks, wk, (w) => cardio[w] || 0, 'cardio'), title: 'Cardio minutes per week' });
  const target = ui.trend === 'sessions' ? goal : null;
  return h('section.card', { 'aria-label': 'Week by week' }, h('h2', 'Week by week'),
    segmented({ small: true, label: 'Show', value: ui.trend, options: [{ value: 'sessions', label: 'Sessions' }, { value: 'volume', label: `Lifted (${units})` }, ...(hasCardio ? [{ value: 'cardio', label: 'Cardio (min)' }] : [])], onChange: (v) => { ui.trend = v; ctx.rerender(); } }),
    chartBox(chart, { legend: target ? legend([['accent', 'Done'], ['text', `Goal ${target}`]]) : null }),
    rangePicker(ctx));
}

function renderVolume(stack, ctx) {
  const st = ctx.state;
  const today = todayFn();
  if (!st.workouts.length) {
    stack.append(h('div.card', empty('No training yet', 'Weekly sets, sessions, volume and cardio appear once you log workouts.')));
    return;
  }
  const wk = weekStart(today);
  const earliest = st.workouts.reduce((a, w) => (w.date < a ? w.date : a), today);
  const from = C.rangeStart(ui.range, today, earliest);
  // Weeks from before the first workout would only be empty bars.
  const weeks = S.weeksBetween(from < earliest ? earliest : from, today);
  const sets = S.weeklySetsByMuscle(st.workouts, (id) => setShares(exById(st, id)));
  stack.append(summaryCard(ctx, today, wk), recentWorkouts(ctx), trendCard(ctx, today, weeks), musclesCard(ctx, sets, today, weeks), consistencyCard(st, today));
}
