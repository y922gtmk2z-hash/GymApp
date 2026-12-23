// Strength goals: a lift, a number and a date. Weekly milestones, lighter weeks, a test day, and how it's going. Pure.
// goal = { id, exId, kind: 'kg'|'reps', start, target, from, by, plan, done? }
//   start/target: kg for a single rep (or reps in one set). from/by: dates. plan: false only tracks it. done: the day it was reached or ended.
import { loadKind, roundDownToIncrement } from './units.js';
import { estimateSessionSec, isAvailable, orderSession, repRest } from './engine.js';
import { e1rmSeries, repsSeries, isWorking } from './stats.js';
import { isAway, isAwayWeek } from './away.js';
import { addDays, clone, daysBetween, weekStart } from './util.js';

export const MAX_GOALS = 3;
export const MIN_WEEKS = 4;
/** A lighter week after this many harder ones. */
const HARD_WEEKS = 4;
export const TEST_REST = 180;

export const activeGoals = (goals) => (goals || []).filter((g) => !g.done);
/** The goal that sets the rhythm of harder and lighter weeks: the first one that shapes the plan. */
const lead = (goals) => activeGoals(goals).find((g) => g.plan);

const weeksOf = (g) => { const out = []; for (let w = weekStart(g.from); w <= weekStart(g.by); w = addDays(w, 7)) out.push(w); return out; };

/** Lighter weeks the goal plans: every fifth, and the one before the test. */
export function lightWeeks(goals) {
  const g = lead(goals);
  if (!g) return [];
  const ws = weeksOf(g);
  const last = ws.length - 1;
  return ws.filter((_, k) => k < last && ((k % (HARD_WEEKS + 1) === HARD_WEEKS && last - 1 - k >= 3) || (last >= 5 && k === last - 1)));
}
export const isLightWeek = (goals, wk) => lightWeeks(goals).includes(wk);
export const isTestWeek = (g, wk) => !g.done && g.plan && weekStart(g.by) === wk;

/** Week by week: [{wk, value, kind: 'build'|'light'|'away'|'test'}]. Only harder weeks move the number. */
export function milestones(g, goals = [g], away = []) {
  const light = new Set(lightWeeks(goals));
  const ws = weeksOf(g);
  const kind = (w, k) => (k === ws.length - 1 ? 'test' : isAwayWeek(away, w) ? 'away' : light.has(w) ? 'light' : 'build');
  const kinds = ws.map(kind);
  const steps = Math.max(1, kinds.filter((x) => x === 'build' || x === 'test').length);
  let n = 0;
  return ws.map((wk, i) => {
    if (kinds[i] === 'build' || kinds[i] === 'test') n++;
    const v = g.start + ((g.target - g.start) * n) / steps;
    return { wk, kind: kinds[i], value: g.kind === 'reps' ? Math.round(v) : Math.round(v * 10) / 10 };
  });
}

export const goalSeries = (g, workouts) => (g.kind === 'reps' ? repsSeries : e1rmSeries)(g.exId, workouts);

/** Best actually lifted since the goal began: the bar itself for kg, reps in a set for reps. */
function lifted(g, workouts) {
  let best = 0;
  for (const w of workouts) if (w.date >= g.from) for (const e of w.exercises || []) if (e.exId === g.exId) for (const s of e.sets) if (isWorking(s)) best = Math.max(best, g.kind === 'reps' ? s.reps : s.kg || 0);
  return best;
}

/**
 * Where a goal stands: {state, now, expected, next, weeksLeft, pct, perWeek, eta, best}
 * state: reached · ready (strong enough to try it) · late (date gone) · new (too soon to say) · on_track · behind
 */
export function status(g, { workouts, today, goals = [g], away = [] }) {
  const wk = weekStart(today);
  const ms = milestones(g, goals, away);
  const all = goalSeries(g, workouts);
  const recent = all.filter((p) => p.x > addDays(today, -28) && p.x <= today);
  const now = recent.length ? Math.max(...recent.map((p) => p.y)) : all.length ? all[all.length - 1].y : g.start;
  const gone = ms.filter((m) => m.wk < wk);
  const expected = gone.length ? gone[gone.length - 1].value : g.start;
  const next = ms.find((m) => m.wk === wk) || ms[ms.length - 1];
  const weeksLeft = Math.max(0, Math.round(daysBetween(wk, weekStart(g.by)) / 7));
  const best = lifted(g, workouts);
  const pct = Math.max(0, Math.min(100, ((now - g.start) / (g.target - g.start || 1)) * 100));
  const perWeek = pace(all.filter((p) => p.x >= addDays(today, -56) && p.x <= today));
  const need = g.target - now;
  const eta = perWeek > 0 && need > 0 ? addDays(today, Math.ceil(need / perWeek) * 7) : null;
  const since = all.filter((p) => p.x >= g.from).length;
  const slack = Math.max(g.kind === 'reps' ? 1 : g.target * 0.015, (g.target - g.start) * 0.1);
  const state = best >= g.target ? 'reached' : today > g.by ? 'late' : now >= g.target ? 'ready'
    : daysBetween(g.from, today) < 21 || since < 3 ? 'new' : now >= expected - slack ? 'on_track' : 'behind';
  return { state, now, expected, next, weeksLeft, pct, perWeek, eta, best };
}

/** Straight-line gain per week through a series, or 0 with too little to go on. */
export function pace(series) {
  if (series.length < 4 || daysBetween(series[0].x, series[series.length - 1].x) < 21) return 0;
  const xs = series.map((p) => daysBetween(series[0].x, p.x) / 7);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = series.reduce((a, p) => a + p.y, 0) / series.length;
  const d = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return d ? xs.reduce((a, x, i) => a + (x - mx) * (series[i].y - my), 0) / d : 0;
}

/** How realistic a goal is: {ok, level: 'fine'|'ambitious'|'fast', perWeek, pctWeek, suggest?} or {ok: false, reason}. */
export function check({ kind, start, target, from, by, own = 0 }) {
  if (!start || start <= 0) return { ok: false, reason: kind === 'reps' ? 'Enter the most reps you can do now.' : 'Enter your best now.' };
  if (!target || target <= start) return { ok: false, reason: 'Pick a number above your best now.' };
  if (!by) return { ok: false, reason: 'Pick a date.' };
  const weeks = Math.round(daysBetween(weekStart(from), weekStart(by)) / 7);
  if (weeks < MIN_WEEKS) return { ok: false, reason: `Give it at least ${MIN_WEEKS} weeks.` };
  if (weeks > 104) return { ok: false, reason: 'Pick a date within two years.' };
  const perWeek = (target - start) / weeks;
  const pctWeek = (perWeek / start) * 100;
  // Your own recent pace counts for more than a rule of thumb.
  const fine = Math.max(kind === 'reps' ? 2 : 0.6, (own / start) * 110);
  const level = pctWeek <= fine ? 'fine' : pctWeek <= fine * 2 ? 'ambitious' : 'fast';
  const out = { ok: true, level, perWeek, pctWeek, weeks };
  const need = Math.ceil((((target - start) / start) * 100) / (fine * 1.5));
  // Further off than two years: a smaller number first beats a date nobody can plan for.
  if (level === 'fast' && need <= 104) out.suggest = addDays(weekStart(from), 7 * need + 6);
  return out;
}

/** A weight and reps that would match a milestone: {kg, reps}. */
export function asSet(value, ex, units, reps = 5) {
  return { kg: roundDownToIncrement(value / (1 + reps / 30), loadKind(ex), units), reps };
}

/** Changes that make the weekly plan work towards a goal: the lift first, twice a week, in heavier sets. For applyEdits(). */
export function goalEdits(routine, g, { library, profiles, settings = {} }) {
  const ex = library.find((e) => e.id === g.exId);
  if (!ex || !routine?.sessions.length) return [];
  const has = routine.sessions.filter((d) => d.exercises.some((e) => e.exId === g.exId));
  const can = routine.sessions.filter((d) => !has.includes(d) && isAvailable(ex, profiles.find((p) => p.id === d.profileId)));
  const rr = repRest(g.kind === 'kg' ? 'strength' : 'general', ex.type, ex.id, settings);
  const heavy = g.kind === 'kg' && ex.type === 'compound';
  // How many workouts apart two are, going round. Next to each other is too soon, unless the plan is too short to help it.
  const n = routine.sessions.length;
  const gap = (a, b) => { const k = Math.abs(routine.sessions.indexOf(a) - routine.sessions.indexOf(b)); return Math.min(k, n - k); };
  const least = n > 3 ? 2 : 1;
  const on = [...has];
  const add = [];
  while (on.length < 2 && can.length) {
    const score = (d) => (on.length ? Math.min(3, ...on.map((o) => gap(o, d))) * 10 : 0) + (d.muscles.includes(ex.primary) ? 5 : 0) - d.exercises.length * 0.1;
    can.sort((a, b) => score(b) - score(a));
    const d = can.shift();
    if (on.length && Math.min(...on.map((o) => gap(o, d))) < least) continue;
    on.push(d); add.push(d);
  }
  const edits = [];
  for (const d of on) {
    const was = d.exercises.find((e) => e.exId === g.exId);
    const reps = heavy ? { repMin: rr.repMin, repMax: rr.repMax } : was ? { repMin: was.repMin, repMax: was.repMax } : { repMin: rr.repMin, repMax: rr.repMax };
    if (add.includes(d)) {
      edits.push({ type: 'add', dayId: d.id, exId: ex.id, item: { exId: ex.id, muscle: ex.primary, type: ex.type, sets: 3, restSec: rr.restSec, ...reps } });
      edits.push({ type: 'trim', dayId: d.id, sec: Math.max(d.minutes * 60, estimateSessionSec(d)), keep: ex.id });
      continue;
    }
    if (d.exercises[0].exId !== ex.id) edits.push({ type: 'first', dayId: d.id, exId: ex.id });
    if (was.repMin !== reps.repMin || was.repMax !== reps.repMax) edits.push({ type: 'reps', dayId: d.id, exId: ex.id, ...reps });
  }
  return edits;
}

/** In a goal's last week, the next session with the lift becomes a test: a few heavy singles (or one all-out set), well rested. done: this week's finished ones. */
export function applyGoals(plan, goals, { library, done = [] }) {
  const tests = activeGoals(goals).filter((g) => isTestWeek(g, plan.weekStart));
  if (!tests.length) return plan;
  const p = clone(plan);
  for (const g of tests) {
    const ex = library.find((e) => e.id === g.exId);
    if ([...done, ...p.sessions].some((s) => s.exercises.some((e) => e.test?.goalId === g.id))) continue;
    const open = p.sessions.filter((s) => s.exercises.length);
    const s = open.find((x) => x.exercises.some((e) => e.exId === g.exId)) || open.find((x) => x.exercises.some((e) => e.muscle === ex?.primary));
    if (!ex || !s) continue;
    const reps = g.kind === 'reps';
    const item = { exId: ex.id, muscle: ex.primary, type: ex.type, sets: reps ? 2 : 3, repMin: reps ? g.target : 1, repMax: reps ? g.target : 1, restSec: TEST_REST, test: { goalId: g.id, target: g.target, kind: g.kind } };
    s.exercises = [item, ...orderSession(s.exercises.filter((e) => e.exId !== g.exId))];
    s.test = true;
  }
  return p;
}

/** What to try on test day, from how strong you are now: [{kg, reps}]. The last try is the goal if it's within reach. */
export function attempts(test, best, ex, units) {
  if (test.kind === 'reps') return [{ kg: 0, reps: test.target }, { kg: 0, reps: test.target }];
  const kind = loadKind(ex);
  const near = test.target <= best * 1.05;
  const top = near ? test.target : best;
  return [0.9, 0.96, 1].map((x) => ({ kg: x === 1 && near ? test.target : roundDownToIncrement(top * x, kind, units), reps: 1 }));
}

/** Goals only count days you were training. */
export const pausedNow = (g, { resting = [], away = [], today }) => (resting.some((r) => r.exId === g.exId && !r.back) ? 'resting' : isAway(away, today) ? 'away' : null);
