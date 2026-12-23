// Progress tab: body metrics and check-ins, lifts, volume, targets, weight-loss goal.
import { h, segmented, sheet, toast, confirmSheet, field, numInput, empty, bar, chipScroll } from '../ui.js';
import * as store from '../store.js';
import * as C from '../charts.js';
import * as S from '../stats.js';
import * as W from '../weight.js';
import * as E from '../engine.js';
import { MUSCLES, MUSCLE_LABEL } from '../data.js';
import { fromKg, toKg, fmtWeight, fmtBodyWeight } from '../units.js';
import { today as todayFn, addDays, fmtDate, parseNum, uid, weekStart, round } from '../util.js';
import { exName, exById, planFor, icon, exIcon, volRow } from './common.js';
import { goalProgressCard, goalSheet, goalTitle } from './goals.js';
import { recordCard } from './record.js';
import { activeGoals, MAX_GOALS } from '../goals.js';
import { liftGains } from '../game.js';
import { milestones, nextMilestones, activityByDay } from '../milestones.js';

export const METRICS = [
  { key: 'weightKg', label: 'Weight', unit: 'kg', weight: true, dp: 1, core: true },
  { key: 'restingHr', label: 'Resting heart rate', unit: 'bpm', dp: 0, core: true },
  { key: 'waistCm', label: 'Waist', unit: 'cm', dp: 1, core: true },
  { key: 'stepsAvg', label: 'Daily steps', unit: 'steps', dp: 0, hint: 'Apple Health > Steps > W shows the daily average' },
  { key: 'hrvMs', label: 'Heart rate variability', unit: 'ms', dp: 0 },
  { key: 'vo2max', label: 'Cardio fitness (VO₂ max)', unit: 'mL/kg·min', dp: 1 },
  { key: 'sleepHrs', label: 'Sleep (nightly average)', unit: 'hr', dp: 1 },
  { key: 'bodyFatPct', label: 'Body fat percentage', unit: '%', dp: 1 },
  { key: 'chestCm', label: 'Chest', unit: 'cm', dp: 1, appOnly: true },
  { key: 'armCm', label: 'Arm', unit: 'cm', dp: 1, appOnly: true },
  { key: 'thighCm', label: 'Thigh', unit: 'cm', dp: 1, appOnly: true },
  { key: 'hipCm', label: 'Hips', unit: 'cm', dp: 1, appOnly: true },
];
const metricDef = (k) => METRICS.find((m) => m.key === k);

const ui = { tab: 'body', metric: 'weightKg', range: '3m', lift: null, muscle: 'chest', trend: 'sessions', allCheckins: false, allPrs: false, allBadges: false };

const unitOf = (def, units) => (def.weight ? units : def.unit);
const toDisplay = (def, v, units) => (v === null || v === undefined ? null : def.weight ? fromKg(v, units) : v);
const fromDisplay = (def, v, units) => (v === null || v === undefined ? null : def.weight ? toKg(v, units) : v);
const fmtMetric = (def, v, units) => (v === null || v === undefined ? '–' : `${round(toDisplay(def, v, units), def.dp).toLocaleString('en-GB')} ${unitOf(def, units)}`);

export function render(root, ctx) {
  const st = ctx.state;
  ctx.setTitle('Progress');
  ctx.setActions(h('button.btn.small.primary', { type: 'button', onclick: () => checkInSheet() }, 'Check in'));
  const stack = h('div.stack');
  root.append(stack);
  stack.append(segmented({ label: 'Progress section', value: ui.tab,
    options: [{ value: 'body', label: 'Body' }, { value: 'lifts', label: 'Lifts' }, { value: 'volume', label: 'Training' }],
    onChange: (v) => { ui.tab = v; ctx.rerender(); } }));
  if (ui.tab === 'body') renderBody(stack, ctx);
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
  if (st.weightGoal?.active) stack.append(goalCard(ctx));
  const def = metricDef(ui.metric);
  const series = S.metricSeries(st.metrics, def.key);
  const from = C.rangeStart(ui.range, today, series[0]?.x);
  const pts = C.filterRange(series, from, today).map((p) => ({ x: p.x, y: toDisplay(def, p.y, units) }));
  const target = st.targets['metric:' + def.key];
  // The goal card above already tracks this target.
  const goalCovers = def.key === 'weightKg' && st.weightGoal?.active && (target === undefined || target === st.weightGoal.targetKg);
  const targetDisp = target !== undefined ? toDisplay(def, target, units) : null;
  const seriesArr = [];
  const leg = [];
  if (def.key === 'weightKg') {
    seriesArr.push({ points: pts, cls: 's0', line: false, dots: true, name: 'weigh-in' });
    const avg = S.rollingAverage(C.filterRange(series, addDays(from, -6), today), 7).filter((p) => p.x >= from).map((p) => ({ x: p.x, y: toDisplay(def, p.y, units) }));
    seriesArr.push({ points: avg, cls: 's0', name: '7-day average', area: true });
    leg.push(['accent', '7-day average, dots are weigh-ins']);
  } else seriesArr.push({ points: pts, cls: 's0', dots: true, area: true });
  let goal = null;
  if (def.key === 'weightKg' && st.weightGoal?.active) {
    goal = W.goalLine(st.weightGoal).map((p) => ({ x: p.x, y: fromKg(p.y, units) }));
    leg.push(['warn', 'Goal path']);
  }
  if (targetDisp !== null) leg.push(['good', 'Target']);
  const chart = C.lineChart({ series: seriesArr, target: targetDisp, goal, from, to: today, fmt: (v) => round(v, def.dp).toLocaleString('en-GB'), title: `${def.label} chart` });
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
    goalCovers ? null : targetBlock(ctx, 'metric:' + def.key, { start: startVal, current: curVal, def, label: def.label, fmt: (v) => fmtMetric(def, v, units) })));

  // Entries
  const entries = [...st.metrics].sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!entries.length) {
    stack.append(h('div.card', empty('No check-ins yet', 'A weekly check-in takes about 30 seconds: weight, resting heart rate and waist.',
      h('button.btn.primary', { type: 'button', onclick: () => checkInSheet() }, 'Check in'), 'heart')));
    return;
  }
  const rest = (m) => METRICS.filter((d) => d.key !== 'weightKg' && Number.isFinite(m[d.key])).map((d) => `${SHORT[d.key] || d.label} ${fmtMetric(d, m[d.key], units)}`).join(' · ');
  stack.append(h('section.card', { 'aria-label': 'Check-ins' }, h('div.card-head', h('h2', 'Check-ins'), h('span.small.muted', `${entries.length} logged`)),
    h('div', entries.slice(0, ui.allCheckins ? entries.length : 5).map((m) => h('button.list-btn', { type: 'button', 'aria-label': `Edit check-in ${fmtDate(m.date, { weekday: true, year: true })}`, onclick: () => checkInSheet(m.id) },
      h('span.grow', h('span.ex-name', fmtDate(m.date, { weekday: true, year: m.date.slice(0, 4) !== today.slice(0, 4) })), rest(m) ? h('span.small.muted.block', rest(m)) : null),
      Number.isFinite(m.weightKg) ? h('b.num', fmtMetric(METRICS[0], m.weightKg, units)) : null, icon('chev_r', '.go')))),
    entries.length > 5 ? moreButton(ctx, 'allCheckins', `Show all ${entries.length}`) : null));
}

const SHORT = { weightKg: 'Weight', restingHr: 'Resting HR', waistCm: 'Waist', stepsAvg: 'Steps', hrvMs: 'HRV', vo2max: 'VO₂ max', sleepHrs: 'Sleep', bodyFatPct: 'Body fat' };

/** Every metric in one row: the ones you log first, the rest after. */
function metricChips(ctx, def) {
  const logged = (m) => m.key === 'weightKg' || ctx.state.metrics.some((x) => Number.isFinite(x[m.key]));
  const list = [...METRICS.filter(logged), ...METRICS.filter((m) => !logged(m))];
  return chipScroll({ role: 'group', 'aria-label': 'Metric' }, list.map((m) => h('button.chip', { type: 'button', class: logged(m) ? '' : 'empty-chip', 'aria-pressed': String(m.key === def.key), onclick: () => { ui.metric = m.key; ctx.rerender(); } }, SHORT[m.key] || m.label)));
}

function goalCard(ctx) {
  const st = ctx.state;
  const g = st.weightGoal;
  const units = st.settings.units;
  const today = todayFn();
  const series = S.metricSeries(st.metrics, 'weightKg');
  const avg7 = S.recentAverage(series, today, 7);
  const trend = W.weightTrend(st.metrics, today);
  const pct = W.progressPct(g, avg7);
  const proj = trend.reason ? null : W.projectDate(trend, avg7, g.targetKg, today);
  const change = avg7 === null ? null : round(fromKg(avg7 - g.startKg, units), 1);
  const slope = trend.reason ? null : trend.pacePct;
  const pace = slope === null ? `Weigh in ${Math.max(1, 4 - trend.n14)} more time${4 - trend.n14 > 1 ? 's' : ''} in the next few days to see your trend.`
    : slope > 0 ? `Losing ${slope.toFixed(2)}% a week, aiming for ${g.pacePct}%.` : slope < 0 ? `Up ${Math.abs(slope).toFixed(2)}% a week, aiming to lose ${g.pacePct}%.` : `Holding steady, aiming to lose ${g.pacePct}% a week.`;
  return h('section.card.goal-card', { 'aria-label': 'Weight goal' },
    h('div.card-head', h('h2', 'Weight goal'), h('a.link-btn.small', { href: '#/plan' }, 'Edit in Plan')),
    h('div.headline', h('div', h('div.big-num', avg7 !== null ? fmtBodyWeight(avg7, units) : '–'), h('div.small.muted', 'Now, 7-day average')),
      change === null ? null : h('span.badge', { class: change < 0 ? 'good' : '' }, `${change > 0 ? '+' : change < 0 ? '−' : '±'}${Math.abs(change)} ${units} so far`)),
    h('div.stack.tight', bar(pct, 100, { cls: '.good.thick', label: 'Progress to weight target' }),
      h('div.row.between.small', h('span', h('b.num', fmtBodyWeight(g.startKg, units)), h('span.muted', ` ${fmtDate(g.startDate)}`)), h('b.num', `${Math.round(pct)}%`), h('span', h('b.num', fmtBodyWeight(g.targetKg, units)), h('span.muted', ` ${fmtDate(g.targetDate)}`)))),
    h('p.small', pace, proj ? h('span.muted', ` At this rate you get there on ${fmtDate(proj, { year: true })}.`) : null));
}

export function checkInSheet(id = null) {
  const st = store.get();
  const units = st.settings.units;
  const existing = id ? st.metrics.find((m) => m.id === id) : null;
  const d = existing ? { ...existing } : { date: todayFn() };
  const showSteps = st.weightGoal?.active;
  const prevEntry = [...st.metrics].sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
  let more = !!existing && METRICS.some((m) => !m.core && m.key !== 'stepsAvg' && Number.isFinite(existing[m.key]));
  const body = h('div.stack');
  const input = (def) => field(`${def.label}${def.key === 'stepsAvg' ? ', average' : ` (${unitOf(def, units)})`}${def.appOnly ? ' · app only' : ''}`,
    numInput({ value: d[def.key] !== undefined && d[def.key] !== null ? String(round(toDisplay(def, d[def.key], units), def.dp)) : '', decimal: def.dp > 0, label: def.label,
      onInput: (v) => { d[def.key] = fromDisplay(def, parseNum(v), units); } }), def.hint);
  const draw = (close) => {
    body.replaceChildren(h('div.stack',
      field('Date', h('input', { type: 'date', value: d.date, max: todayFn(), onchange: (e) => { d.date = e.target.value; } })),
      input(METRICS[0]),
      h('div.grid2.top', METRICS.filter((m) => m.core && m.key !== 'weightKg').map(input)),
      showSteps ? input(metricDef('stepsAvg')) : null,
      st.weightGoal?.active ? h('p.tiny.muted', 'Weigh in 3 or more times a week, same time of day, for a reliable trend.') : null,
      h('div.row',
        h('button.btn.small', { type: 'button', onclick: () => { more = !more; draw(close); } }, more ? 'Fewer fields' : 'More fields'),
        !existing && prevEntry ? h('button.btn.small', { type: 'button', onclick: () => {
          for (const m of METRICS) if (m.key !== 'weightKg' && Number.isFinite(prevEntry[m.key]) && !Number.isFinite(d[m.key])) d[m.key] = prevEntry[m.key];
          more = true; draw(close); toast('Filled from your last check-in. Change anything that\'s different.');
        } }, 'Same as last time') : null),
      more ? METRICS.filter((m) => !m.core && (m.key !== 'stepsAvg' || !showSteps)).map(input) : null,
      h('div.sheet-foot', h('div.row.nowrap',
        existing ? h('button.btn.danger.big', { type: 'button', onclick: async () => {
          if (await confirmSheet('Delete check-in?', `Delete the entry for ${fmtDate(d.date, { year: true })}?`, { ok: 'Delete', danger: true })) {
            store.commit((s) => { s.metrics = s.metrics.filter((m) => m.id !== id); }); close();
          }
        } }, 'Delete') : null,
        h('button.btn.primary.big.grow', { type: 'button', onclick: () => {
          const vals = Object.fromEntries(METRICS.map((m) => [m.key, Number.isFinite(d[m.key]) ? d[m.key] : null]));
          if (!Object.values(vals).some((v) => v !== null)) { toast('Enter at least one value'); return; }
          store.commit((s) => {
            const clean = Object.fromEntries(Object.entries(vals).filter(([, v]) => v !== null));
            if (existing) {
              const i = s.metrics.findIndex((m) => m.id === id);
              s.metrics[i] = { id, date: d.date, ...clean };
            } else {
              const same = s.metrics.find((m) => m.date === d.date);
              if (same) Object.assign(same, clean);
              else s.metrics.push({ id: uid(), date: d.date, ...clean });
            }
          });
          close();
          toast('Check-in saved');
        } }, 'Save')))));
  };
  const close = sheet(existing ? 'Edit check-in' : 'Check-in', body);
  draw(close);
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
          exIcon(exById(st, id)), h('span.grow', h('span.ex-name.block', exName(st, id)), h('span.small.muted.num', `${b.kg ? `Best ${fmtWeight(b.kg, units)} · ` : ''}${b.sessions} session${b.sessions === 1 ? '' : 's'}`)),
          gains[id] ? h('strong.good.num', `+${Math.round(gains[id].pct)}%`) : null, id === ui.lift ? icon('check', '.on') : null);
      }) : [h('p.muted.pad', 'No lift matches.')]));
    };
    draw();
    return h('div.stack', ids.length > 8 ? h('input', { type: 'search', placeholder: 'Search your lifts', 'aria-label': 'Search your lifts', oninput: (e) => draw(e.target.value.trim().toLowerCase()) }) : null,
      Object.keys(gains).length ? h('p.small.muted', 'Most improved in the last 8 weeks first.') : null, items);
  });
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
  for (const g of activeGoals(st.liftGoals)) stack.append(goalProgressCard(st, g, today));
  const gains = gainsCard(ctx, today);
  if (gains) stack.append(gains);
  if (S.isBodyweightOnly(ui.lift, st.workouts)) { renderRepsLift(stack, ctx, ids); return; }
  const series = S.e1rmSeries(ui.lift, st.workouts);
  const from = C.rangeStart(ui.range, today, series[0]?.x);
  const pts = C.filterRange(series, from, today).map((p) => ({ x: p.x, y: fromKg(p.y, units) }));
  const key = `lift:${ui.lift}:e1rm`;
  const target = st.targets[key];
  const chart = C.lineChart({ series: [{ points: pts, cls: 's0', dots: true, area: true }], target: target !== undefined ? fromKg(target, units) : null, from, to: today, fmt: (v) => String(round(v, 1)), title: 'Estimated max chart', goal: goalLine(st, 'kg') });
  const bests = S.exerciseBests(ui.lift, st.workouts);
  const prs = st.workouts.flatMap((w) => (w.prs || []).filter((p) => p.exId === ui.lift).map((p) => ({ ...p, date: w.date }))).sort((a, b) => (a.date < b.date ? 1 : -1));
  stack.append(h('section.card', { 'aria-label': exName(st, ui.lift) },
    liftButton(ctx, ids),
    h('div.tiles.three', tile(fmtWeight(bests.e1rm, units), 'Est. max'), tile(fmtWeight(bests.kg, units), 'Heaviest'), tile(String(bests.sessions), 'Sessions')),
    chartBox(chart),
    rangePicker(ctx),
    h('p.tiny.muted', 'Est. max (1RM) is the most you could probably lift once, worked out from your best set of 12 reps or fewer.'),
    goalLink(st, target)));
  stack.append(h('section.card', { 'aria-label': 'Records' }, h('div.card-head', h('h2', 'Records'), h('span.small.muted', `${prs.length} so far`)),
    prs.length ? h('div', prs.slice(0, ui.allPrs ? prs.length : 6).map((p) => h('div.line',
      icon('trophy', '.gold'), h('span.grow', p.type === 'e1rm' ? `Est. max ${fmtWeight(p.value, units)}` : p.type === 'weight' ? `Heaviest ${fmtWeight(p.kg, units)} × ${p.reps}` : `${p.reps} reps at ${fmtWeight(p.kg, units)}`),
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

/** The most improved lifts. Tap one to see its chart. */
function gainsCard(ctx, today) {
  const st = ctx.state;
  const u = st.settings.units;
  const gains = liftGains(st.workouts, today);
  if (!gains.length) return null;
  return h('section.card', { 'aria-label': 'Getting stronger' },
    h('div', h('h2', 'Getting stronger'), h('p.small.muted.sub', 'Most improved in the last 8 weeks. Tap one for its chart.')),
    h('div.vol.pick', gains.map((g) => h('button.gain-row', { type: 'button', 'aria-pressed': String(g.exId === ui.lift), 'aria-label': `${exName(st, g.exId)}, up ${Math.round(g.pct)}%. Show chart`, onclick: () => { ui.lift = g.exId; ctx.rerender(); } },
      exIcon(exById(st, g.exId)), h('span.grow', h('span.ex-name.block', exName(st, g.exId)), h('span.small.muted.num.block', `${Math.round(fromKg(g.from, u))} → ${Math.round(fromKg(g.to, u))} ${u} est. max`)), spark(g.series), h('strong.good.num', `+${Math.round(g.pct)}%`)))));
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
  stack.append(h('section.card', { 'aria-label': exName(st, ui.lift) },
    liftButton(ctx, ids),
    h('div.tiles', tile(String(best), 'Best reps in a set'), tile(String(series.length), 'Sessions')),
    chartBox(C.lineChart({ series: [{ points: pts, cls: 's0', dots: true, area: true }], target: target ?? null, from, to: today, fmt: (v) => String(Math.round(v)), title: 'Best reps chart', goal: goalLine(st, 'reps') })),
    rangePicker(ctx),
    h('p.tiny.muted', 'Bodyweight exercise: progress is your best set each session.'),
    goalLink(st, target)));
}

// ---------- Consistency and badges ----------

function consistencyCard(st, today) {
  const weeks = 16;
  const { from, days } = activityByDay(st.workouts, today, weeks);
  const cells = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(from, i);
    const n = days[d] || 0;
    cells.push(h('span.hm', { class: d > today ? 'future' : n >= 2 ? 'l2' : n ? 'l1' : '', title: `${fmtDate(d, { weekday: true })}: ${n ? n + ' workout' + (n > 1 ? 's' : '') : 'rest'}` }));
  }
  const streak = E.trainingWeekStreak(st.workouts, today, null);
  const active = Object.keys(days).length;
  return h('section.card', { 'aria-label': 'Consistency' },
    h('div', h('h2', 'Consistency'), h('p.small.muted.sub', `${active} training days in ${weeks} weeks, ${streak} week${streak === 1 ? '' : 's'} in a row`)),
    h('div.heat', h('div.heat-days', { 'aria-hidden': 'true' }, ['M', '', 'W', '', 'F', '', 'S'].map((d) => h('span', d))),
      h('div.heatmap', { role: 'img', 'aria-label': `Trained on ${active} days in the last ${weeks} weeks` }, cells)));
}

function badgesCard(st, ctx) {
  const ic = { consistency: 'medal', strength: 'trophy', cardio: 'heart', body: 'target' };
  const got = milestones({ workouts: st.workouts, metrics: st.metrics, weightGoal: st.weightGoal }).reverse();
  const badge = (b, sub, cls = '') => h('div.badge-tile' + cls, h('span.badge-ic', { class: b.kind }, icon(ic[b.kind] || 'medal')), h('b', b.title), sub);
  const toGo = (b) => (b.target - b.value < 1000 && b.id !== 'volume' ? `${b.target - b.value} to go` : `${b.pct}%`);
  return h('section.card', { 'aria-label': 'Badges' },
    h('div.card-head', h('h2', 'Badges'), h('span.small.muted', `${got.length} earned`)),
    h('div.badge-shelf', { tabindex: '0', role: 'group', 'aria-label': 'Badges, next ones first' },
      nextMilestones(st).map((b) => badge(b, h('div.stack.tight', bar(b.value, b.target, { cls: '.xp', label: b.title }), h('small', toGo(b))), '.locked')),
      got.slice(0, 8).map((b) => badge(b, h('small', fmtDate(b.date))))),
    ui.allBadges ? h('div', got.map((m) => h('div.line', icon(ic[m.kind] || 'medal', '.gold'), h('span.grow', m.title), h('span.small.muted', fmtDate(m.date, { year: true }))))) : null,
    got.length > 8 ? moreButton(ctx, 'allBadges', `Show all ${got.length}`) : null);
}

// ---------- Training volume ----------

function summaryCard(st, plan, today, wk) {
  const units = st.settings.units;
  const weekW = st.workouts.filter((w) => w.date >= wk && w.date <= addDays(wk, 6));
  const planned = (plan?.sessions || []).filter((s) => !s.skipped);
  const done = planned.filter((s) => weekW.some((w) => w.sessionId === s.id)).length + weekW.filter((w) => !w.sessionId).length;
  const prs = S.liftsWithPRs(weekW);
  const wt = S.weekOverWeek(st.metrics, 'weightKg', today);
  const rhr = S.weekOverWeek(st.metrics, 'restingHr', today);
  const delta = (d, f) => (d === null ? '–' : `${d > 0 ? '+' : d < 0 ? '−' : '±'}${f(Math.abs(d))}`);
  const tiles = [
    h('div.tile', h('div.v', plan ? `${done}/${planned.length}` : String(done)), h('div.l', 'Sessions')),
    h('div.tile', h('div.v', String(prs)), h('div.l', 'Lifts with a record')),
    h('div.tile', h('div.v', delta(wt.delta, (v) => `${round(fromKg(v, units), 1)} ${units}`)), h('div.l', 'Weight vs last week')),
    h('div.tile', h('div.v', delta(rhr.delta, (v) => `${Math.round(v)}`)), h('div.l', 'Resting HR vs last week')),
  ];
  return h('section.card', { 'aria-label': 'This week' }, h('h2', 'This week'), h('div.tiles', tiles));
}

/** Sets per muscle this week. Tap one for its history. */
function musclesCard(ctx, sets, plan, today, weeks) {
  const wk = weekStart(today);
  const t = plan ? E.weeklyTargets(plan.goal, plan.focus) : null;
  const now = (m) => sets[wk]?.[m] || 0;
  const max = Math.max(1, ...MUSCLES.map((m) => Math.max(t?.[m].max || 0, now(m))));
  const tgt = t?.[ui.muscle];
  return h('section.card', { 'aria-label': 'Sets per muscle' },
    h('div', h('h2', 'Sets per muscle'), h('p.small.muted.sub', `Done this week${t ? '. The tick marks your target.' : '.'} Tap a muscle for its history.`)),
    h('div.vol.pick', MUSCLES.map((m) => volRow(MUSCLE_LABEL[m], now(m), t?.[m] || { min: 1, max: 1 }, max, { 'aria-pressed': String(m === ui.muscle), 'aria-label': `${MUSCLE_LABEL[m]}, ${now(m)} sets this week. Show history`, onclick: () => { ui.muscle = m; ctx.rerender(); } }))),
    h('div.hr'),
    h('h3', `${MUSCLE_LABEL[ui.muscle]}, sets each week`),
    chartBox(C.barChart({ bars: weekBars(weeks, wk, (w) => sets[w]?.[ui.muscle] || 0), target: tgt ? tgt.min : null, fmt: (v) => `${Math.round(v)}`, title: `Weekly ${ui.muscle} sets` }),
      { legend: tgt ? legend([['accent', 'Sets done'], ['text', `Target ${tgt.min === tgt.max ? tgt.max : `${tgt.min}–${tgt.max}`}`]]) : null }));
}

/** One bar per week. The current week is lighter: it isn't finished. */
const weekBars = (weeks, thisWk, value, cls = '') => weeks.map((wk) => ({ label: `${Number(wk.slice(8))}/${Number(wk.slice(5, 7))}`, full: wk === thisWk ? 'This week so far' : `Week of ${fmtDate(wk)}`, y: value(wk), cls: `${cls}${wk === thisWk ? ' partial' : ''}` }));

/** Sessions, weight lifted or cardio by week: one chart, one question at a time. */
function trendCard(ctx, plan, today, weeks) {
  const st = ctx.state;
  const units = st.settings.units;
  const wk = weekStart(today);
  const cardio = S.cardioMinutesByWeek(st.workouts);
  const hasCardio = Object.keys(cardio).length || st.weightGoal;
  if (ui.trend === 'cardio' && !hasCardio) ui.trend = 'sessions';
  const vol = ui.trend === 'volume' ? S.volumeByWeek(st.workouts) : null;
  const by = ui.trend === 'sessions' ? S.sessionsByWeek(st.workouts) : null;
  const planned = plan ? plan.sessions.filter((s) => !s.skipped).length : null;
  const chart = ui.trend === 'sessions' ? C.barChart({ bars: weekBars(weeks, wk, (w) => by[w] || 0), target: planned, title: 'Sessions per week' })
    : ui.trend === 'volume' ? C.barChart({ bars: weekBars(weeks, wk, (w) => fromKg(vol[w] || 0, units)), fmt: (v) => (v >= 1000 ? `${round(v / 1000, 1)}k` : String(Math.round(v))), title: `Weight lifted per week in ${units}` })
      : C.barChart({ bars: weekBars(weeks, wk, (w) => cardio[w] || 0, 'cardio'), target: plan?.cardioTargetMin || null, title: 'Cardio minutes per week' });
  const target = ui.trend === 'sessions' ? planned : ui.trend === 'cardio' ? plan?.cardioTargetMin : null;
  return h('section.card', { 'aria-label': 'Week by week' }, h('h2', 'Week by week'),
    segmented({ small: true, label: 'Show', value: ui.trend, options: [{ value: 'sessions', label: 'Sessions' }, { value: 'volume', label: `Lifted (${units})` }, ...(hasCardio ? [{ value: 'cardio', label: 'Cardio (min)' }] : [])], onChange: (v) => { ui.trend = v; ctx.rerender(); } }),
    chartBox(chart, { legend: target ? legend([[ui.trend === 'cardio' ? 'cardio' : 'accent', 'Done'], ['text', `Planned ${target}`]]) : null }),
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
  const curPlan = planFor(st, wk) || Object.values(st.plans).sort((a, b) => (a.weekStart < b.weekStart ? 1 : -1))[0];
  const sets = S.weeklySetsByMuscle(st.workouts, (id) => exById(st, id)?.primary);
  stack.append(summaryCard(st, planFor(st, wk), today, wk), trendCard(ctx, curPlan, today, weeks), musclesCard(ctx, sets, curPlan, today, weeks), consistencyCard(st, today), recordCard(st, today), badgesCard(st, ctx));
}
