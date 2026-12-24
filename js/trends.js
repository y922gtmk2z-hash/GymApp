// Which lifts are going up, stuck or slipping, and whether a change to the plan worked. Pure.
import { isAway } from './away.js';
import { isAssisted } from './data.js';
import { exerciseHistory } from './engine.js';
import { e1rmSeries, epley, E1RM_MAX_REPS } from './stats.js';
import { addDays, daysBetween } from './util.js';

export const DEEP_DAYS = 56;
const RECENT = 21;

/** One value per session, newest first: estimated max, or reps for bodyweight work. Lighter and test sessions don't count. */
export function values(exId, workouts, from, to) {
  if (isAssisted(exId)) return []; // its weight is help: js/steps.js follows it instead
  const h = exerciseHistory(exId, workouts, { before: to }).filter((x) => x.date >= from);
  const loaded = !!h[0]?.sets.some((s) => s.kg > 0); // by reps once it's done without weight
  return h.map((x) => ({ date: x.date, restSec: x.restSec || 0,
    y: Math.max(0, ...x.sets.map((s) => (loaded ? (s.reps <= E1RM_MAX_REPS ? epley(s.kg || 0, s.reps) : 0) : s.reps))) })).filter((x) => x.y > 0);
}
const best = (xs) => Math.max(...xs.map((x) => x.y));
const mean = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;

/**
 * How a lift is going over eight weeks: {exId, state: 'up'|'flat'|'down', pct, weeks, now} or null with too little to go on.
 * weeks: how long since it last improved.
 */
export function liftTrend(exId, workouts, today) {
  const v = values(exId, workouts, addDays(today, -DEEP_DAYS), today);
  const now = v.filter((x) => x.date > addDays(today, -RECENT));
  const old = v.filter((x) => x.date <= addDays(today, -RECENT));
  if (now.length < 2 || old.length < 3 || daysBetween(old[old.length - 1].date, today) < 35) return null;
  // Much shorter rests make every lift look weaker than it is.
  const [r0, r1] = [mean(now, (x) => x.restSec), mean(old, (x) => x.restSec)];
  if (r0 && r1 && r0 < r1 * 0.67) return null;
  const pct = (best(now) / best(old) - 1) * 100;
  const top = best(v);
  const first = [...v].reverse().find((x) => x.y >= top * 0.99);
  return { exId, pct, now: best(now), weeks: Math.floor(daysBetween(first.date, today) / 7), state: pct >= 1.5 ? 'up' : pct <= -4 ? 'down' : 'flat' };
}

const liftsSince = (workouts, from, today) => [...new Set(workouts.filter((w) => w.date >= from && w.date <= today).flatMap((w) => (w.exercises || []).map((e) => e.exId)))];

/** Lifts that improved most over the last `weeks` weeks: [{exId, from, to, pct, series}]. */
export function liftGains(workouts, today, weeks = 8, max = 3) {
  const from = addDays(today, -7 * weeks);
  const recent = workouts.filter((w) => w.date >= from && w.date <= today);
  return liftsSince(workouts, from, today).map((exId) => {
    const s = e1rmSeries(exId, recent);
    if (s.length < 3) return null;
    const last = Math.max(s[s.length - 1].y, s[s.length - 2].y);
    return { exId, from: s[0].y, to: last, pct: ((last - s[0].y) / s[0].y) * 100, series: s };
  }).filter((g) => g && g.pct >= 1).sort((a, b) => b.pct - a.pct).slice(0, max);
}

/** Lifts still being trained that haven't improved for three weeks or more, longest first: [{exId, state, weeks, ...}]. */
export function stalledLifts(workouts, today, max = 2) {
  return liftsSince(workouts, addDays(today, -RECENT), today).map((id) => liftTrend(id, workouts, today))
    .filter((t) => t && t.state !== 'up' && t.weeks >= 3).sort((a, b) => b.weeks - a.weeks).slice(0, max);
}

// ---------- Trials ----------
// trial = { id, key, title, since, weeks, undo: [edits], watch: [exId], before: {exId: value}, done?: 'kept'|'undone' }

export const activeTrial = (coach) => (coach?.trials || []).find((t) => !t.done) || null;

/** The day a trial has had long enough. Days away don't count. */
export function trialEnds(t, away = []) {
  let end = addDays(t.since, 7 * t.weeks);
  for (let d = t.since; d < end; d = addDays(d, 1)) if (isAway(away, d)) end = addDays(end, 1);
  return end;
}

/** Best recent value of each lift, to compare with later. */
export const baseline = (exIds, workouts, today) => Object.fromEntries(exIds.map((id) => [id, values(id, workouts, addDays(today, -28), today)]).filter(([, v]) => v.length).map(([id, v]) => [id, best(v)]));

/** Did it work? {enough, worked, lifts: [{exId, from, to, pct}]} */
export function trialResult(t, workouts, today) {
  const lifts = [];
  for (const id of t.watch) {
    const v = values(id, workouts, t.since, today);
    if (v.length < 3) continue;
    // A new exercise has nothing to compare with but its own first sessions.
    const from = t.before[id] ?? best(v.slice(-1));
    const to = best(v.slice(0, 3));
    lifts.push({ exId: id, from, to, pct: (to / from - 1) * 100 });
  }
  if (!lifts.length) return { enough: false, worked: false, lifts };
  return { enough: true, worked: mean(lifts, (l) => l.pct) >= 1.5, lifts };
}
