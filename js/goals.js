// Strength goals: a lift, a number and a date. Weekly milestones, lighter weeks, a test day, and how it's going. Pure.
// goal = { id, exId, kind: 'kg'|'reps', start, target, from, by, plan, done? }
//   start/target: kg for a single rep (or reps in one set). from/by: dates. plan: false only tracks it. done: the day it was reached or ended.
import { fromKg, loadKind, roundDownToIncrement, toKg } from './units.js';
import { LEGS } from './data.js';
import { estimateSessionSec, isAvailable, orderSession, repRest } from './engine.js';
import { e1rmSeries, isBodyweightOnly, repsSeries, isWorking } from './stats.js';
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

// ---------- From none ----------

/** Lifts most people can't do one of at first, and what builds up to it. */
const BUILD_UP = { pullup: 'pullup_neg', chinup: 'pullup_neg' };
export const canStartAtZero = (exId) => !!BUILD_UP[exId];
/** Rough guides: weeks to a first rep, and reps gained a week while there are only a few. */
export const FIRST_WEEKS = 8;
const FEW = 0.2;
/** What to do beside the build-up, best first. */
const HELPS = ['lat_pulldown', 'cable_row', 'machine_row', 'cs_row_db', 'row_db', 'band_row'];
/** Doing few reps: small sets, more of them. */
const SMALL = { repMin: 1, repMax: 5 };

/** Still working up to the first rep. */
export const fromNone = (g, workouts) => g.kind === 'reps' && g.start === 0 && canStartAtZero(g.exId) && !lifted(g, workouts);
/** The exercise that's trained for a goal at the moment. */
export const trainedBy = (g, workouts) => (fromNone(g, workouts) ? BUILD_UP[g.exId] : g.exId);

/** Lowering well enough (three sets of five) that a full one is worth trying: the goal it's for, or null. */
export function tryGoal(goals, exId, workouts) {
  const g = activeGoals(goals).find((x) => BUILD_UP[x.exId] === exId && fromNone(x, workouts));
  if (!g) return null;
  const last = workouts.filter((w) => w.date >= g.from).sort((a, b) => (a.date < b.date ? 1 : -1)).flatMap((w) => (w.exercises || []).filter((e) => e.exId === exId && !e.eased))[0];
  return last && last.sets.filter((s) => isWorking(s) && s.reps >= 5).length >= 3 ? g : null;
}

/** The first full rep is done, but the plan still has the build-up in it. */
export const moveOn = (g, routine, workouts) => !!g.plan && g.start === 0 && canStartAtZero(g.exId) && !fromNone(g, workouts) && !!routine?.active
  && routine.sessions.some((d) => d.exercises.some((e) => e.exId === BUILD_UP[g.exId]));

/** Week by week: [{wk, value, kind: 'build'|'light'|'away'|'test'}]. Only harder weeks move the number. */
export function milestones(g, goals = [g], away = []) {
  const light = new Set(lightWeeks(goals));
  const ws = weeksOf(g);
  const kind = (w, k) => (k === ws.length - 1 ? 'test' : isAwayWeek(away, w) ? 'away' : light.has(w) ? 'light' : 'build');
  const kinds = ws.map(kind);
  const steps = Math.max(1, kinds.filter((x) => x === 'build' || x === 'test').length);
  // From none, nothing counts until the first rep: that takes the longest.
  const first = g.start === 0 ? Math.max(1, Math.round((steps * FIRST_WEEKS) / (FIRST_WEEKS + (g.target - 1) / FEW))) : 0;
  let n = 0;
  return ws.map((wk, i) => {
    if (kinds[i] === 'build' || kinds[i] === 'test') n++;
    const v = !first ? g.start + ((g.target - g.start) * n) / steps : n < first ? 0 : first === steps ? g.target : 1 + ((g.target - 1) * (n - first)) / (steps - first);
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
  // Starting from none, anything logged before says nothing.
  const all = goalSeries(g, workouts).filter((p) => g.start > 0 || p.x >= g.from);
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
  const none = fromNone(g, workouts);
  const since = all.filter((p) => p.x >= g.from).length;
  const slack = Math.max(g.kind === 'reps' ? 1 : g.target * 0.015, (g.target - g.start) * 0.1);
  const state = best >= g.target ? 'reached' : today > g.by ? 'late' : now >= g.target ? 'ready'
    : daysBetween(g.from, today) < 21 || (since < 3 && !none) ? 'new' : now >= expected - (none ? 0 : slack) ? 'on_track' : 'behind';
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
export function check({ kind, start, target, from, by, own = 0, exId = null }) {
  const none = start === 0 && kind === 'reps' && canStartAtZero(exId);
  if (start === 0 && kind === 'reps' && !none) return { ok: false, reason: 'Start with an easier version, and set a goal once you can do one.' };
  if (!none && (!start || start <= 0)) return { ok: false, reason: kind === 'reps' ? 'Enter the most you can do now.' : 'Enter your best now.' };
  if (!target || target <= start) return { ok: false, reason: 'Pick a number above your best now.' };
  if (!by) return { ok: false, reason: 'Pick a date.' };
  const weeks = Math.round(daysBetween(weekStart(from), weekStart(by)) / 7);
  if (weeks < MIN_WEEKS) return { ok: false, reason: `Give it at least ${MIN_WEEKS} weeks.` };
  if (weeks > 104) return { ok: false, reason: 'Pick a date within two years.' };
  const perWeek = (target - start) / weeks;
  if (none) {
    const need = FIRST_WEEKS + (target - 1) / FEW;
    const level = weeks >= need ? 'fine' : weeks >= need / 2 ? 'ambitious' : 'fast';
    return { ok: true, level, perWeek, pctWeek: null, weeks, none, ...(level === 'fast' && need <= 104 ? { suggest: addDays(weekStart(from), 7 * Math.ceil(need / 1.5) + 6) } : {}) };
  }
  const pctWeek = (perWeek / start) * 100;
  // Your own recent pace counts for more than a rule of thumb.
  const fine = Math.max(kind === 'reps' ? Math.max(2, (FEW / start) * 100) : 0.6, (own / start) * 110);
  const level = pctWeek <= fine ? 'fine' : pctWeek <= fine * 2 ? 'ambitious' : 'fast';
  const out = { ok: true, level, perWeek, pctWeek, weeks };
  const need = Math.ceil((((target - start) / start) * 100) / (fine * 1.5));
  // Further off than two years: a smaller number first beats a date nobody can plan for.
  if (level === 'fast' && need <= 104) out.suggest = addDays(weekStart(from), 7 * need + 6);
  return out;
}

// ---------- Suggested goals ----------

const RECENT_DAYS = 42;
/** Sessions with a lift in the last six weeks before a goal for it is more than a guess. */
const ENOUGH = 3;
/** How long a suggestion stays away after it's turned down. */
export const QUIET_DAYS = 56;
const WEEKS = [8, 12, 16, 24];
/** The lifts people measure themselves by, best known first. */
const MAIN = ['bench_bb', 'squat_bb', 'deadlift', 'ohp_bb', 'row_bb'];
/** Better for reps: a heavy single with these is awkward or risky. */
const NO_SINGLES = ['good_morning', 'kb_swing', 'lunge_db', 'step_up', 'sl_rdl_db', 'split_squat_db', 'goblet_squat', 'arnold_press'];
const KIND_RANK = { barbell: 3, machine: 2, cable: 2, dumbbell: 1 };
const PULL = ['back', 'biceps'];
const areaOf = (m) => (LEGS.includes(m) ? 'legs' : PULL.includes(m) ? 'pull' : m === 'core' ? 'core' : 'push');

/** weighted: whether it normally has a weight, for one that's never been done. */
const kindFor = (exId, workouts, weighted) => (isBodyweightOnly(exId, workouts) || (!weighted && !workouts.some((w) => (w.exercises || []).some((e) => e.exId === exId && e.sets?.some(isWorking)))) ? 'reps' : 'kg');
const series = (exId, kind, workouts) => (kind === 'reps' ? repsSeries : e1rmSeries)(exId, workouts);

/** Where a lift is now: {kind, now, own, times}. now: best of the last six weeks, null without any. own: gain a week lately. */
export function standing(exId, workouts, today, weighted = true) {
  const kind = kindFor(exId, workouts, weighted);
  const all = series(exId, kind, workouts).filter((p) => p.x <= today);
  const recent = all.filter((p) => p.x > addDays(today, -RECENT_DAYS));
  return { kind, now: recent.length ? Math.max(...recent.map((p) => p.y)) : null, own: pace(all.filter((p) => p.x >= addDays(today, -56))), times: recent.length };
}

/** A round number within reach, and a date that's realistic at your own pace: {target, by}. Null when there isn't one. */
export function recommend({ kind, now, own = 0 }, { today, units = 'kg' }) {
  const reps = kind === 'reps';
  if (!now || (reps && now >= 20)) return null; // past 20 reps it's time for something harder, not a bigger number
  // Percent a week. Yours if it's quicker than the usual, but nobody keeps up a fast start.
  const rate = reps ? Math.max(2, (FEW / now) * 100) : Math.min(1, Math.max(0.5, (own / now) * 90));
  const v = reps ? now : fromKg(now, units);
  const [low, high] = [reps ? v + 1 : v * 1.03, v * (1 + (rate * 16) / 100)];
  // The roundest number in reach, as near as it can be to twelve weeks' work.
  const aim = v * (1 + (rate * 12) / 100);
  const inReach = (x) => { const out = []; for (let n = Math.ceil(low / x - 1e-9) * x; n <= high; n += x) out.push(n); return out; };
  const round = (reps ? [5, 2, 1] : units === 'lb' ? [25, 10, 5] : [10, 5, 2.5]).map(inReach).find((xs) => xs.length);
  const target = round ? round.sort((a, b) => Math.abs(a - aim) - Math.abs(b - aim))[0] : reps ? v + 1 : null;
  if (!target) return null;
  const need = ((target / v - 1) * 100) / rate;
  const weeks = WEEKS.find((w) => w >= need - 1e-9);
  return weeks ? { target: reps ? target : toKg(target, units), by: addDays(weekStart(today), 7 * weeks + 6) } : null;
}

/**
 * Goals worth setting, from what's being trained now: [{exId, kind, now, own, target, by}], best first, one for each area of the body.
 * Big lifts done often come first, then ones in the plan. Skips lifts and areas that have a goal, and any turned down lately.
 */
export function suggestGoals({ workouts, goals = [], library, routine = null, resting = [], dismissed = {}, focus = {}, today, units = 'kg' }) {
  const active = activeGoals(goals);
  const room = Math.min(MAX_GOALS - active.length, active.length ? 2 : 3);
  if (room <= 0) return [];
  const find = (id) => library.find((e) => e.id === id);
  const areas = new Set(active.map((g) => find(g.exId)).filter(Boolean).map((e) => areaOf(e.primary)));
  const planned = new Set((routine?.active ? routine.sessions : []).flatMap((d) => d.exercises.map((e) => e.exId)));
  const since = addDays(today, -RECENT_DAYS);
  const ids = [...new Set(workouts.filter((w) => w.date > since && w.date <= today).flatMap((w) => (w.exercises || []).map((e) => e.exId)))];
  const quiet = (id) => { const d = dismissed[`goal:${id}`]; return d && daysBetween(d, today) < QUIET_DAYS; };
  const out = ids.flatMap((exId) => {
    const ex = find(exId);
    if (!ex || ex.type !== 'compound' || ex.buildUp || quiet(exId) || active.some((g) => g.exId === exId) || resting.some((r) => r.exId === exId && !r.back)) return [];
    const at = standing(exId, workouts, today);
    const load = loadKind(ex);
    // Added weight on a pull-up says little without knowing what you weigh.
    if (at.times < ENOUGH || (at.kind === 'kg' && (!KIND_RANK[load] || NO_SINGLES.includes(exId)))) return [];
    const goal = recommend(at, { today, units });
    if (!goal) return [];
    const score = (MAIN.includes(exId) ? 5 - MAIN.indexOf(exId) * 0.4 : 0) + (KIND_RANK[load] || 1) + (planned.has(exId) ? 3 : 0) + (focus[ex.primary] === 'priority' ? 2 : 0) + Math.min(at.times, 6) / 6;
    return [{ exId, kind: at.kind, now: at.now, own: at.own, ...goal, score, area: areaOf(ex.primary) }];
  }).sort((a, b) => b.score - a.score || (a.exId < b.exId ? -1 : 1));
  const picks = [];
  for (const g of out) if (picks.length < room && !areas.has(g.area)) { areas.add(g.area); picks.push(g); }
  return picks.map(({ score, area, ...g }) => g);
}

/** A weight and reps that would match a milestone: {kg, reps}. */
export function asSet(value, ex, units, reps = 5) {
  return { kg: roundDownToIncrement(value / (1 + reps / 30), loadKind(ex), units), reps };
}

/**
 * Changes that make the weekly plan work towards a goal: the lift first, twice a week, in heavier sets. For applyEdits().
 * From none it's the build-up that goes in, with another pull beside it, and the lift takes its place once the first rep is done.
 */
export function goalEdits(plan, g, { library, profiles, settings = {}, st = null, workouts = st?.workouts || [] }) {
  const id = trainedBy(g, workouts);
  const ex = library.find((e) => e.id === id);
  if (!ex || !plan?.sessions.length) return [];
  const range = (e) => { const { repMin, repMax } = repRest('general', e.type, e.id, settings); return { repMin, repMax }; };
  const from = BUILD_UP[g.exId] === id ? g.exId : BUILD_UP[g.exId];
  const edits = [];
  // The build-up and the lift itself take each other's place. The rest is worked out as if that's done.
  const routine = { ...plan, sessions: plan.sessions.map((d) => {
    if (!from || !d.exercises.some((e) => e.exId === from)) return d;
    const both = d.exercises.some((e) => e.exId === id);
    edits.push(both ? { type: 'drop', dayId: d.id, exId: from } : { type: 'swap', dayId: d.id, exId: from, to: id });
    return { ...d, exercises: both ? d.exercises.filter((e) => e.exId !== from) : d.exercises.map((e) => (e.exId === from ? { ...e, exId: id, muscle: ex.primary, ...range(ex) } : e)) };
  }) };
  const has = routine.sessions.filter((d) => d.exercises.some((e) => e.exId === id));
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
  const few = id === g.exId && canStartAtZero(id) && g.kind === 'reps' && Math.max(g.start, lifted(g, workouts)) < SMALL.repMax;
  for (const d of on) {
    const was = d.exercises.find((e) => e.exId === id);
    const reps = few ? SMALL : heavy ? { repMin: rr.repMin, repMax: rr.repMax } : was ? { repMin: was.repMin, repMax: was.repMax } : { repMin: rr.repMin, repMax: rr.repMax };
    // Lowering is only a few reps, so something else has to do the rest of the work.
    const other = id !== g.exId && !d.exercises.some((e) => e.exId !== id && e.muscle === ex.primary && e.type === 'compound')
      ? HELPS.map((x) => library.find((e) => e.id === x)).find((e) => e && isAvailable(e, profiles.find((p) => p.id === d.profileId))) : null;
    if (other) edits.push({ type: 'add', dayId: d.id, exId: other.id, item: { exId: other.id, muscle: other.primary, type: other.type, sets: 3, ...repRest('general', other.type, other.id, settings) } });
    if (add.includes(d)) {
      edits.push({ type: 'add', dayId: d.id, exId: ex.id, item: { exId: ex.id, muscle: ex.primary, type: ex.type, sets: few ? 4 : 3, restSec: rr.restSec, ...reps } });
      edits.push({ type: 'trim', dayId: d.id, sec: Math.max(d.minutes * 60, estimateSessionSec(d)), keep: ex.id });
      continue;
    }
    if (other || d.exercises[0].exId !== ex.id) edits.push({ type: 'first', dayId: d.id, exId: ex.id });
    if (was.repMin !== reps.repMin || was.repMax !== reps.repMax) edits.push({ type: 'reps', dayId: d.id, exId: ex.id, ...reps });
    if (few && was.sets < 4) edits.push({ type: 'sets', dayId: d.id, exId: ex.id, by: 4 - was.sets });
    if (other || (few && was.sets < 4)) edits.push({ type: 'trim', dayId: d.id, sec: Math.max(d.minutes * 60, estimateSessionSec(d)), keep: ex.id });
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
    const s = open.find((x) => x.exercises.some((e) => e.exId === g.exId)) || open.find((x) => x.exercises.some((e) => e.exId === BUILD_UP[g.exId])) || open.find((x) => x.exercises.some((e) => e.muscle === ex?.primary));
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
