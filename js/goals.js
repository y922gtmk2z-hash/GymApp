// Strength goals: a lift, a number and a date. Weekly milestones, lighter weeks, a test day, and how it's going. Pure.
// goal = { id, exId, kind: 'kg'|'reps', start, target, from, by, plan, done? }
//   start/target: kg for a single rep (or reps in one set). from/by: dates. plan: false only tracks it. done: the day it was reached or ended.
import { fromKg, isHarder, loadKind, roundDownToIncrement, toKg } from './units.js';
import { LEGS, isAssisted, isTimed } from './data.js';
import { cardsOf, daysApart } from './schedule.js';
import { buildWith, helpedSeries, isBodyLift, nearLifts, readyFor } from './ready.js';
import { exerciseHistory, isAvailable, mainWeight, orderSession, placeFor, repRest, repStep, roomSec } from './engine.js';
import { isTheirs } from './routine.js';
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

/** Rough guides: the fewest weeks to a first rep when it isn't known how far off it is, and reps gained a week while there are only a few. */
export const FIRST_WEEKS = 8;
/** Percent a week a lift goes up while building up to a first rep: usually, and the least and most to believe of someone's own pace. */
const CLIMB = { usual: 1, least: 0.4, most: 2 };
/** Weeks until the closest lift is enough for a first one, or null when it's not known what they weigh or lift. r: firstOne(). */
export function firstIn(r) {
  if (!r?.have || !r.need) return null;
  const own = r.own ? Math.min(CLIMB.most, Math.max(CLIMB.least, (r.own / r.have) * 100)) : CLIMB.usual;
  return Math.max(2, Math.ceil(Math.log(Math.max(1, r.need / r.have)) / Math.log(1 + own / 100)));
}
const FEW = 0.2;
/** Doing few reps: small sets, more of them. */
const SMALL = { repMin: 1, repMax: 5 };
/** While building up: heavy enough to get stronger, light enough to see how it's going. */
const BUILD = { repMin: 6, repMax: 10 };

/** Still working up to the first full rep. */
export const fromNone = (g, workouts) => g.kind === 'reps' && g.start === 0 && !lifted(g, workouts);
/** What many people can't do one of yet. Nothing puts these in a workout until they've been done or picked: search still finds them. */
const HARD = ['pullup', 'chinup', 'dips', 'nordic_curl'];
/** Can't do one, can't do the other. */
const SAME = [['pullup', 'chinup']];
const doneIn = (workouts) => new Set(workouts.flatMap((w) => (w.exercises || []).filter((e) => e.sets?.some(isWorking)).map((e) => e.exId)));
/** While a goal is still at 0: its lift, and the ones that need the same strength. */
const blockedBy = (g, workouts) => { const did = doneIn(workouts); return [g.exId, ...SAME.filter((xs) => xs.includes(g.exId)).flat().filter((id) => id !== g.exId && !did.has(id))]; };
/**
 * "Can they do this yet?", asked everywhere something is chosen for someone: setup, swaps, shuffles, ideas, quick workouts and fixes.
 * known: exercises they've picked (in the plan, favourites). Returns the ids to leave out.
 */
export function notYet({ goals = [], workouts, known = [] }) {
  const open = activeGoals(goals);
  const seen = new Set([...known, ...open.map((g) => g.exId), ...doneIn(workouts)]);
  return [...new Set([...open.filter((g) => fromNone(g, workouts)).flatMap((g) => blockedBy(g, workouts)), ...HARD.filter((id) => !seen.has(id))])];
}

/** How close the first one is (ready.js). `tried:<exId>` is the last go that didn't come off. */
export const firstOne = (g, { workouts, metrics, library, dismissed = {}, today }) => {
  const ex = library.find((e) => e.id === g.exId);
  if (!ex) return null;
  const r = readyFor(ex, { workouts, metrics, library, since: g.from, tried: dismissed[`tried:${g.exId}`] || null, today });
  const series = !r.lift ? [] : isAssisted(r.lift) ? helpedSeries(r.lift, r.weight, workouts) : e1rmSeries(r.lift, workouts);
  return { ...r, own: pace(series.filter((p) => p.x >= addDays(today, -56) && p.x <= today)) };
};
/** Does one lift help another? The same movement for muscles it uses, or another big lift for the same main muscle. Smaller ones help too little to say so. */
const helps = (ex, goal) => (ex.pattern === goal.pattern ? ex.primary === goal.primary || goal.secondary.includes(ex.primary) : ex.type === 'compound' && ex.primary === goal.primary);

/** Doing only a few reps of it so far. */
const doesFew = (g, ex, workouts) => g.kind === 'reps' && ex.type === 'compound' && isBodyLift(ex) && Math.max(g.start, lifted(g, workouts)) < SMALL.repMax;
/** The lift to train for a goal at a place, set out as an exercise: itself, its stand-in until the first full one, or the closest there is here. can(ex): is it possible here? Null when nothing is. */
export function liftFor(g, { library, can, settings = {}, workouts = [] }) {
  const ex = library.find((e) => e.id === g.exId);
  if (!ex) return null;
  const none = fromNone(g, workouts);
  const ok = (e) => e.id !== ex.id && can(e);
  const near = library.filter((e) => ok(e) && helps(e, ex)).sort((a, b) => (a.primary === ex.primary ? 0 : 2) + (a.pattern === ex.pattern ? 0 : 1) - (b.primary === ex.primary ? 0 : 2) - (b.pattern === ex.pattern ? 0 : 1))[0];
  const use = none ? buildWith(ex, library, ok) || near : can(ex) ? ex : near;
  if (!use) return null;
  const few = use === ex && doesFew(g, ex, workouts);
  const rr = repRest(use === ex && g.kind === 'kg' && ex.type === 'compound' ? 'strength' : 'general', use.type, use.id, settings);
  return { exId: use.id, muscle: use.primary, type: use.type, sets: few ? 4 : 3, ...rr, ...(few ? SMALL : none && use !== near ? BUILD : {}) };
}

/**
 * What an exercise does for the goals someone has: {kind, goals} or null.
 * 'goal': the lift itself. 'build': what's trained until the first full one. 'helps': a different lift that carries over; `goals` can be several.
 * no: ids they've said not to use, so the next best is what builds up to it.
 */
export function goalRole(exId, { goals, library, workouts = [], no = [] }) {
  const open = activeGoals(goals);
  const own = open.find((g) => g.exId === exId);
  if (own) return { kind: 'goal', goals: [own] };
  const ex = open.length && library.find((e) => e.id === exId);
  if (!ex) return null;
  const at = open.map((g) => [g, library.find((e) => e.id === g.exId)]).filter(([, e]) => e);
  const first = at.find(([g, e]) => fromNone(g, workouts) && buildWith(e, library, (x) => !no.includes(x.id))?.id === exId);
  if (first) return { kind: 'build', goals: [first[0]] };
  const to = at.filter(([, e]) => helps(ex, e)).map(([g]) => g);
  return to.length ? { kind: 'helps', goals: to } : null;
}

/** The first full rep is done, but it isn't in the plan yet. */
export const moveOn = (g, routine, workouts) => !!g.plan && g.start === 0 && !fromNone(g, workouts) && !!routine?.active && !routine.sessions.some((d) => d.exercises.some((e) => e.exId === g.exId));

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

/**
 * The weeks still to come, for showing. When someone's already past this week's number, they climb from there instead: never ask for less than what's been done.
 * now: where they are (status().now). Weeks gone by, and what counts as on track, stay as they were.
 */
export function weeksAhead(g, ms, now, wk) {
  const left = ms.filter((m) => m.wk >= wk);
  if (!left.length || now <= left[0].value || now >= g.target) return now >= g.target ? left.map((m) => ({ ...m, value: g.target })) : left;
  const steps = left.filter((m) => m.kind === 'build' || m.kind === 'test').length;
  let n = 0;
  return left.map((m) => {
    if (m.kind === 'build' || m.kind === 'test') n++;
    const v = now + ((g.target - now) * n) / steps;
    return { ...m, value: g.kind === 'reps' ? Math.round(v) : Math.round(v * 10) / 10 };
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
 * first: firstOne(), for one that starts from none. Until it's known how far off that is, it's too soon to say.
 */
export function status(g, { workouts, today, goals = [g], away = [], first = null }) {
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
  const none = fromNone(g, workouts);
  const firstWeeks = none ? firstIn(first) : null;
  const eta = none ? firstWeeks && addDays(today, 7 * Math.ceil(firstWeeks + (g.target - 1) / FEW)) : perWeek > 0 && need > 0 ? addDays(today, Math.ceil(need / perWeek) * 7) : null;
  const since = all.filter((p) => p.x >= g.from).length;
  const slack = Math.max(g.kind === 'reps' ? 1 : g.target * 0.015, (g.target - g.start) * 0.1);
  // Behind is when the plan and the pace both say so. A bit under but gaining fast enough is fine.
  const late = eta ? daysBetween(g.by, eta) : null;
  const behind = none ? late >= LATE_DAYS : late === null ? now < expected - slack : now < expected && late >= LATE_DAYS;
  // Not enough sets yet to know the pace isn't the same as not moving.
  const lately = all.filter((p) => p.x > addDays(today, -56));
  const unknown = none ? !firstWeeks : !perWeek && !!lately.length && daysBetween(all[0].x, today) < 35 && daysBetween(lately[lately.length - 1].x, today) < 14;
  const state = best >= g.target ? 'reached' : today > g.by ? 'late' : now >= g.target ? 'ready'
    : daysBetween(g.from, today) < 21 || (since < 3 && !none) || (unknown && (none || behind)) ? 'new' : behind ? 'behind' : 'on_track';
  return { state, now, expected, next, weeksLeft, pct, perWeek, eta, best };
}

/** Reaching it this much later than planned counts as behind, and this much sooner as ahead. */
const LATE_DAYS = 14;
const EARLY_DAYS = 21;
const weekEnd = (d) => addDays(weekStart(d), 6);

/**
 * Where a goal is heading, from its status s: {kind, eta, weeks, gain, need, longer, lower, sooner, higher} or null while it's too soon to say.
 * kind: late · early · on. eta: when it's reached at the pace of the last eight weeks (null: not moving, or not worth saying). weeks: how late or early.
 * gain, need: a month. longer, sooner: dates. lower, higher: targets this pace reaches by the date.
 */
export function outlook(g, s, { today, units = 'kg' }) {
  if (!['on_track', 'behind'].includes(s.state)) return null;
  const left = daysBetween(today, g.by) / 7;
  // Years away is as good as not moving.
  const eta = s.eta && s.eta <= addDays(today, 730) ? s.eta : null;
  const off = eta ? daysBetween(g.by, eta) : null;
  const early = off !== null && -off >= Math.max(EARLY_DAYS, left * 7 * 0.2) && s.now >= s.expected && s.now > g.start;
  const kind = s.state === 'behind' ? 'late' : early ? 'early' : 'on';
  const out = { kind, eta: kind === 'on' && off >= LATE_DAYS ? null : eta, weeks: off === null ? null : Math.round(Math.abs(off) / 7),
    gain: Math.max(0, s.perWeek) * (30 / 7), need: left > 0 ? ((g.target - s.now) / left) * (30 / 7) : null, longer: null, lower: null, sooner: null, higher: null };
  // A round number this pace gets to by the date. Nobody keeps up a fast start, so no more than 1% a week.
  const step = g.kind === 'reps' ? repStep(g.exId) : units === 'lb' ? 5 : 2.5;
  const reach = (perWeek) => { const v = s.now + perWeek * left; return g.kind === 'reps' ? Math.floor(v / step) * step : toKg(Math.floor(fromKg(v, units) / step + 1e-6) * step, units); };
  if (kind === 'late') {
    const by = weekEnd(eta && eta > addDays(g.by, 7) ? eta : addDays(g.by, 28));
    if (by <= addDays(today, 730)) out.longer = by;
    const v = reach(s.perWeek);
    if (s.now > 0 && s.perWeek > 0 && v > s.now && v > g.start && v < g.target) out.lower = v;
  } else if (kind === 'early') {
    const by = [weekEnd(eta), weekEnd(addDays(today, 14)), weekEnd(addDays(g.from, 7 * MIN_WEEKS))].sort().pop();
    if (by <= addDays(g.by, -14)) out.sooner = by;
    const v = reach(g.kind === 'reps' ? s.perWeek : Math.min(s.perWeek, s.now * 0.01));
    if (v > g.target) out.higher = v;
  }
  return out;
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
export function check({ kind, start, target, from, by, own = 0, timed = false, first = null }) {
  const none = start === 0 && kind === 'reps' && !timed;
  if (!none && (!start || start <= 0)) return { ok: false, reason: kind === 'reps' ? 'Enter the most you can do now.' : 'Enter your best now.' };
  if (!target || target <= start) return { ok: false, reason: 'Pick a number above your best now.' };
  if (!by) return { ok: false, reason: 'Pick a date.' };
  const weeks = Math.round(daysBetween(weekStart(from), weekStart(by)) / 7);
  if (weeks < MIN_WEEKS) return { ok: false, reason: `Give it at least ${MIN_WEEKS} weeks.` };
  if (weeks > 104) return { ok: false, reason: 'Pick a date within two years.' };
  const perWeek = (target - start) / weeks;
  if (none) {
    const need = (first || FIRST_WEEKS) + (target - 1) / FEW;
    const level = weeks >= need ? (first ? 'fine' : 'unknown') : weeks >= need / 2 ? 'ambitious' : 'fast';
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
/** A goal that's behind comes back sooner: its date is getting closer. */
export const LATE_QUIET = 14;
const WEEKS = [8, 12, 16, 24];
/** The lifts people measure themselves by, best known first. */
const MAIN = ['bench_bb', 'squat_bb', 'deadlift', 'ohp_bb', 'row_bb'];
/** Better for reps: a heavy single with these is awkward or risky. */
const NO_SINGLES = ['good_morning', 'kb_swing', 'lunge_db', 'lunge_bb', 'step_up', 'sl_rdl_db', 'split_squat_db', 'goblet_squat', 'arnold_press'];
const KIND_RANK = { barbell: 3, machine: 2, cable: 2, dumbbell: 1 };
const PULL = ['back', 'biceps', 'forearms'];
const areaOf = (m) => (LEGS.includes(m) ? 'legs' : PULL.includes(m) ? 'pull' : m === 'core' ? 'core' : 'push');

/** weighted: whether it normally has a weight, for one that's never been done. */
const kindFor = (exId, workouts, weighted) => (isTimed(exId) || isBodyweightOnly(exId, workouts) || (!weighted && !workouts.some((w) => (w.exercises || []).some((e) => e.exId === exId && e.sets?.some(isWorking)))) ? 'reps' : 'kg');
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

/** Is a lift having a hard time: short of its reps last time, or gone back to a lighter weight? Not the moment to promise more. */
export function struggling(ex, workouts, today) {
  const hist = exerciseHistory(ex.id, workouts.filter((w) => w.date <= today)).slice(0, 4);
  const [last] = hist;
  if (!last) return false;
  const kind = loadKind(ex);
  const main = (h) => mainWeight(h.sets, h.repMin ?? 1, kind);
  return !!last.repMin && last.sets.some((s) => s.reps < last.repMin && !isHarder(main(last), s.kg || 0, kind)) || main(last) > 0 && hist.slice(1).some((h) => h.place === last.place && isHarder(main(h), main(last), kind));
}

/**
 * Goals worth setting, from what's being trained now: [{exId, kind, now, own, target, by}], best first, one for each area of the body.
 * Big lifts done often come first, then ones in the plan. Skips lifts and areas that have a goal, and any turned down lately.
 */
export function suggestGoals({ workouts, goals = [], library, routine = null, resting = [], dismissed = {}, focus = {}, metrics = [], profiles = [], today, units = 'kg' }) {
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
    if (!ex || ex.type !== 'compound' || quiet(exId) || active.some((g) => g.exId === exId) || resting.some((r) => r.exId === exId && !r.back)) return [];
    if (struggling(ex, workouts, today)) return [];
    const at = standing(exId, workouts, today);
    const load = loadKind(ex);
    // Added weight on a pull-up says little without knowing what you weigh.
    if (at.times < ENOUGH || (at.kind === 'kg' && (!KIND_RANK[load] || NO_SINGLES.includes(exId)))) return [];
    const goal = recommend(at, { today, units });
    if (!goal) return [];
    const score = (MAIN.includes(exId) ? 5 - MAIN.indexOf(exId) * 0.4 : 0) + (KIND_RANK[load] || 1) + (planned.has(exId) ? 3 : 0) + (focus[ex.primary] === 'priority' ? 2 : 0) + Math.min(at.times, 6) / 6;
    return [{ exId, kind: at.kind, now: at.now, own: at.own, ...goal, score, area: areaOf(ex.primary) }];
  });
  // Strong enough for something never done: a first one is a goal worth having. Push-ups only when there's nothing heavier to aim at.
  for (const [exId, score] of [['pullup', 11], ['pushup', 1]]) {
    const ex = find(exId);
    if (!ex || quiet(exId) || active.some((g) => g.exId === exId) || resting.some((r) => r.exId === exId && !r.back) || workouts.some((w) => (w.exercises || []).some((e) => e.exId === exId))) continue;
    if (!profiles.some((p) => isAvailable(ex, p)) || readyFor(ex, { workouts, metrics, library, since: today, today }).why !== 'strength') continue;
    out.push({ exId, kind: 'reps', now: 0, own: 0, target: 1, by: addDays(weekStart(today), 7 * FIRST_WEEKS + 6), score, area: areaOf(ex.primary) });
  }
  out.sort((a, b) => b.score - a.score || (a.exId < b.exId ? -1 : 1));
  const picks = [];
  for (const g of out) if (picks.length < room && !areas.has(g.area)) { areas.add(g.area); picks.push(g); }
  return picks.map(({ score, area, ...g }) => g);
}

/** A weight and reps that would match a milestone: {kg, reps}. About 5 reps, or a few more where the weight had to be rounded down. */
export function asSet(value, ex, units, reps = 5) {
  const kg = roundDownToIncrement(value / (1 + reps / 30), loadKind(ex), units);
  return { kg, reps: kg ? Math.max(reps, Math.min(12, Math.ceil((value / kg - 1) * 30 - 0.25))) : reps };
}

/** The app's own workouts change before ones made to order. */
const leaveBe = (d) => (isTheirs(d) ? 8 : 0);

/**
 * Changes that make the weekly plan work towards a goal: the lift first, twice a week, in heavier sets. For applyEdits().
 * Before the first full rep, the closest lift with a weight goes in instead (buildEdits()), and stays when the lift itself joins it.
 */
export function goalEdits(routine, g, { library, profiles, settings = {}, pace = 0, st = null, workouts = st?.workouts || [], prefs = {}, only = null }) {
  const ex = library.find((e) => e.id === g.exId);
  if (!ex || !routine?.sessions.length) return [];
  if (fromNone(g, workouts)) return buildEdits(routine, ex, { library, profiles, settings, pace, no: prefs.exclude, only, blocked: blockedBy(g, workouts) });
  const has = routine.sessions.filter((d) => d.exercises.some((e) => e.exId === g.exId));
  const can = routine.sessions.filter((d) => !has.includes(d) && isAvailable(ex, placeFor(d, profiles)));
  const rr = repRest(g.kind === 'kg' ? 'strength' : 'general', ex.type, ex.id, settings);
  const heavy = g.kind === 'kg' && ex.type === 'compound';
  const { on, add } = twiceRound(routine, has, can, (d) => (d.muscles.includes(ex.primary) ? 5 : 0) - d.exercises.length * 0.1 - leaveBe(d));
  const few = doesFew(g, ex, workouts);
  const edits = [];
  for (const d of on) {
    const was = d.exercises.find((e) => e.exId === g.exId);
    const reps = few ? SMALL : heavy ? { repMin: rr.repMin, repMax: rr.repMax } : was ? { repMin: was.repMin, repMax: was.repMax } : { repMin: rr.repMin, repMax: rr.repMax };
    if (add.includes(d)) {
      edits.push({ type: 'add', dayId: d.id, exId: ex.id, item: { exId: ex.id, muscle: ex.primary, type: ex.type, sets: few ? 4 : 3, restSec: rr.restSec, ...reps } });
      edits.push({ type: 'trim', dayId: d.id, sec: roomSec(d, pace), keep: ex.id });
      continue;
    }
    if (d.exercises[0].exId !== ex.id) edits.push({ type: 'first', dayId: d.id, exId: ex.id });
    if (!d.heft && (was.repMin !== reps.repMin || was.repMax !== reps.repMax)) edits.push({ type: 'reps', dayId: d.id, exId: ex.id, ...reps });
  }
  return edits;
}

/**
 * Where a lift goes: twice each time round, a day or more between, rest days counted. One that comes round twice by itself is enough.
 * Two days running only when there's no choice: the whole schedule is that short. has: where it is, can: where it could go. Returns {on, add}.
 */
function twiceRound(routine, has, can, score) {
  const cards = cardsOf(routine);
  const times = (ds) => ds.reduce((a, d) => a + cards.filter((c) => c.day === d.id).length, 0);
  const least = cards.length > 3 ? 2 : 1;
  const on = [...has];
  const add = [];
  const left = [...can];
  while (times(on) < 2 && left.length) {
    const gap = (d) => Math.min(3, ...on.map((o) => daysApart(cards, o.id, d.id)));
    // The first has to leave somewhere for the second.
    const open = (d) => (on.length || times([d]) > 1 || left.some((o) => o !== d && daysApart(cards, o.id, d.id) >= least) ? 1 : 0);
    const of = (d) => (on.length ? gap(d) * 10 : open(d) * 4) + score(d);
    left.sort((a, b) => of(b) - of(a));
    const d = left.shift();
    if (on.length && gap(d) < least) continue;
    on.push(d); add.push(d);
  }
  return { on, add };
}

/** What's in the plan that a goal still at 0 says can't be done, where there's something better to do: exercise ids. */
export function tooSoon(routine, g, { library, profiles, settings = {}, workouts = [], prefs = {} }) {
  const ex = library.find((e) => e.id === g.exId);
  if (!g.plan || !ex || !fromNone(g, workouts)) return [];
  const blocked = blockedBy(g, workouts);
  return [...new Set(buildEdits(routine, ex, { library, profiles, settings, no: prefs.exclude, blocked }).filter((e) => blocked.includes(e.exId) && ['swap', 'drop'].includes(e.type)).map((e) => e.exId))];
}

/**
 * What a goal leaves behind when it's over: its lift stays, in the sets and reps the plan is built on, and a first one that isn't in the plan yet goes in.
 * ctx.goal is the training style. Only for goals the plan works towards.
 */
export function endEdits(routine, g, ctx) {
  const { library, goal, settings = {}, st = null, workouts = st?.workouts || [] } = ctx;
  const ex = library.find((e) => e.id === g.exId);
  if (!g.plan || !ex || !routine?.active || fromNone(g, workouts)) return [];
  if (moveOn(g, routine, workouts)) return goalEdits(routine, g, ctx);
  if (ex.type !== 'compound' || doesFew(g, ex, workouts)) return [];
  const was = g.kind === 'kg' ? repRest('strength', ex.type, ex.id, settings) : SMALL;
  const { repMin, repMax } = repRest(goal, ex.type, ex.id, settings);
  if (was.repMin === repMin && was.repMax === repMax) return [];
  return routine.sessions.filter((d) => d.exercises.some((e) => e.exId === ex.id && e.repMin === was.repMin && e.repMax === was.repMax)).map((d) => ({ type: 'reps', dayId: d.id, exId: ex.id, repMin, repMax }));
}

/**
 * Is there something closer to a goal still at 0 than what the plan leads with? The edits that put it first, or [].
 * Only when another lift has its place: with nothing for the goal at all, that's for planCheck() to solve.
 */
export function closerEdits(routine, g, ctx) {
  const workouts = ctx.workouts || ctx.st?.workouts || [];
  if (!g.plan || !routine?.active || !fromNone(g, workouts)) return [];
  const [best, ...rest] = nearLifts(g.exId);
  const has = (d, ids) => d.exercises.some((e) => ids.includes(e.exId));
  const days = routine.sessions;
  if (!days.some((d) => has(d, rest)) || (days.some((d) => has(d, [best])) && !days.some((d) => rest.includes(d.exercises[0]?.exId)))) return [];
  // Only where something like it is done already: a workout for other muscles has nothing to give up for it.
  const edits = goalEdits(routine, g, { ...ctx, only: (d) => has(d, nearLifts(g.exId)) });
  return edits.some((e) => e.exId === best || e.to === best) ? edits : [];
}

/** Up to the first full rep: out comes what can't be done yet, and the closest lift goes first in two workouts. */
function buildEdits(routine, ex, { library, profiles, settings, pace, no = [], only = null, blocked = [ex.id] }) {
  const edits = [];
  // With the machine for it, the next closest gives up its place but stays in one workout: it's a weight really lifted, so it shows in the graphs and the level.
  const second = nearLifts(ex.id).slice(1);
  const nextTo = (d, by) => (by && isAssisted(by.id) && !d.exercises.some((e) => e.exId === by.id) ? d.exercises.find((e) => second.includes(e.exId))?.exId : null);
  const at = routine.sessions.map((d) => {
    const place = placeFor(d, profiles);
    const with_ = buildWith(ex, library, (e) => isAvailable(e, place) && !no.includes(e.id));
    const out = d.exercises.filter((e) => blocked.includes(e.exId)).map((e) => e.exId);
    const had = out.length > 0;
    const does = !!with_ && d.exercises.some((e) => e.exId === with_.id);
    if (with_) edits.push(...out.map((id, i) => (does || i ? { type: 'drop', dayId: d.id, exId: id } : { type: 'swap', dayId: d.id, exId: id, to: with_.id })));
    return { d, by: with_, was: out[0], on: !!with_ && (had || does), near: !had && nextTo(d, with_), score: (d.muscles.includes(ex.primary) ? 5 : 0) + (nextTo(d, with_) ? 4 : 0) - d.exercises.length * 0.1 - leaveBe(d) };
  });
  const of = (d) => at.find((x) => x.d === d);
  const { on, add: added } = twiceRound(routine, at.filter((x) => x.on).map((x) => x.d), at.filter((x) => !x.on && x.by && (!only || only(x.d))).map((x) => x.d), (d) => of(d).score);
  let left = routine.sessions.filter((d) => d.exercises.some((e) => second.includes(e.exId))).length;
  for (const { d, by, add, near, was: out } of on.map((x) => ({ ...of(x), add: added.includes(x) }))) {
    const was = d.exercises.find((e) => e.exId === by.id);
    const has = near && d.exercises.find((e) => e.exId === near);
    // The last one with it keeps two sets, where there's room for both.
    const swapped = out || (add && near && (left > 1 || has.sets < 3 || d.minutes < 45) ? near : null);
    if (swapped && !out) { left--; edits.push({ type: 'swap', dayId: d.id, exId: swapped, to: by.id }); }
    if (add && !swapped) {
      edits.push({ type: 'add', dayId: d.id, exId: by.id, item: { exId: by.id, muscle: by.primary, type: by.type, sets: 3, restSec: repRest('general', by.type, by.id, settings).restSec, ...BUILD } });
      if (has && has.sets > 2) edits.push({ type: 'sets', dayId: d.id, exId: near, by: 2 - has.sets }); // it's the same muscles
      edits.push({ type: 'trim', dayId: d.id, sec: roomSec(d, pace), keep: by.id });
      continue;
    }
    if (d.exercises[0].exId !== (was ? by.id : swapped)) edits.push({ type: 'first', dayId: d.id, exId: by.id });
    if (!d.heft && (was?.repMin !== BUILD.repMin || was?.repMax !== BUILD.repMax)) edits.push({ type: 'reps', dayId: d.id, exId: by.id, ...BUILD });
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
