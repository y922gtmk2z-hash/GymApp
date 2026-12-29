// Time away (holiday, illness) and exercises being rested because they hurt. Pure, DOM-free.
// away = [{from, to}] inclusive dates. One or two days are rest days someone chose, more is time away. resting = [{exId, since, until, use, back?}]: `use` stands in for it (null: go without), `until` is when
// to ask about bringing it back, `back` is the day it returned.
import { addDays, clone, daysBetween } from './util.js';
import { isAvailable, painAlternatives, placeFor, repRest, styleFor } from './engine.js';

// ---------- Away ----------

/** A week with this many days away doesn't count for or against anyone. Fewer days off than this are rest days: the plan waits, and that's all. */
export const AWAY_WEEK = 3;
export const isRest = (a) => daysBetween(a.from, a.to) + 1 < AWAY_WEEK;
const covers = (a, date) => date >= a.from && date <= a.to;

/** Any day off, a rest day or longer. */
export const isOff = (away, date) => (away || []).some((a) => covers(a, date));
/** A rest day someone chose. */
export const isRestDay = (away, date) => (away || []).some((a) => isRest(a) && covers(a, date));

/** The time away that covers a date, if any. Rest days aren't time away. */
export const awayOn = (away, date) => (away || []).find((a) => !isRest(a) && covers(a, date)) || null;
export const isAway = (away, date) => !!awayOn(away, date);

/** Days away in a week (0-7). */
export function awayDays(away, wk) {
  let n = 0;
  if (away?.length) for (let i = 0; i < 7; i++) if (isAway(away, addDays(wk, i))) n++;
  return n;
}

export const isAwayWeek = (away, wk) => awayDays(away, wk) >= AWAY_WEEK;

/** Add time away, joining it to any it touches. */
export function addAway(away, from, to) {
  let a = { from, to };
  const rest = [];
  for (const x of away || []) {
    if (x.to < addDays(a.from, -1) || x.from > addDays(a.to, 1)) rest.push(x);
    else a = { from: x.from < a.from ? x.from : a.from, to: x.to > a.to ? x.to : a.to };
  }
  return [...rest, a].sort((x, y) => (x.from < y.from ? -1 : 1));
}

/** One day back on: the days either side stay off. */
export const dayOn = (away, date) => (away || []).flatMap((a) => (covers(a, date) ? [{ ...a, to: addDays(date, -1) }, { ...a, from: addDays(date, 1) }] : [a])).filter((a) => a.from <= a.to);

/** Back from this day on: the days before stay as time away. */
export function endAway(away, date) {
  return (away || []).map((a) => (covers(a, date) ? { ...a, to: addDays(date, -1) } : a)).filter((a) => a.from <= a.to);
}

/** A gap in training long enough to have been time away: {from, to}, or null. */
export function unexplainedGap(workouts, away, today, days = 10) {
  const last = workouts.reduce((a, w) => (w.date <= today && w.date > a ? w.date : a), '');
  if (!last || daysBetween(last, today) < days) return null;
  const from = addDays(last, 1);
  const to = addDays(today, -1);
  return (away || []).some((a) => !isRest(a) && a.to >= from && a.from <= to) ? null : { from, to };
}

// ---------- Resting an exercise ----------

export const activeResting = (resting) => (resting || []).filter((r) => !r.back);
export const restingIds = (resting) => activeResting(resting).map((r) => r.exId);

export function restExercise(resting, exId, { today, weeks, use }) {
  return [...(resting || []).filter((r) => r.exId !== exId), { exId, since: today, until: addDays(today, 7 * weeks), use: use || null }];
}

/** Put stand-ins into a plan for exercises being rested. The original is kept beside each one as `was`. */
export function applyResting(plan, resting, { library, profiles, settings = {}, prefs = {} }) {
  const list = activeResting(resting);
  if (!list.length) return plan;
  const p = clone(plan);
  // The stand-in can't be done there, or already is: a different movement, never one like the one that hurts.
  const other = (exId, profile, free) => { const r = painAlternatives(exId, profile, library, prefs); return r.same ? null : r.list.find(free); };
  for (const s of p.sessions) {
    if (!s.exercises.some((e) => list.some((r) => r.exId === e.exId))) continue;
    const profile = placeFor(s, profiles);
    s.exercises = s.exercises.flatMap((e) => {
      const r = list.find((x) => x.exId === e.exId);
      if (!r) return [e];
      if (!r.use) return []; // chosen to go without
      const free = (x) => !s.exercises.some((y) => y.exId === x.id) && !list.some((y) => y.exId === x.id);
      const mine = library.find((x) => x.id === r.use);
      const ex = mine && isAvailable(mine, profile) && free(mine) ? mine : other(e.exId, profile, free);
      if (!ex) return []; // nothing else trains it here, so that day goes without
      const [goal, set] = styleFor(s, p.goal, settings);
      const rr = repRest(goal, ex.type, ex.id, set);
      return [{ exId: ex.id, muscle: ex.primary, type: ex.type, sets: e.sets, ...rr, ...(e.group ? { group: e.group } : {}), was: e }];
    });
  }
  return p;
}

const each = (sessions, fn) => sessions.map((s) => (s.exercises?.some((e) => e.was) ? { ...s, exercises: s.exercises.map(fn) } : s));

/** Undo the stand-ins for one exercise in a list of days. */
export const bringBack = (sessions, exId) => each(sessions, (e) => (e.was?.exId === exId ? { ...e.was, ...(e.group ? { group: e.group } : {}) } : e));

/** Make the stand-in the real thing. */
export function keepSwap(sessions, exId, ex, goal, settings) {
  return sessions.map((s) => (s.exercises?.some((e) => e.exId === exId || e.was?.exId === exId) ? { ...s, exercises: s.exercises.flatMap((e) => {
    if (e.was?.exId === exId) { const { was, ...now } = e; return [now]; }
    if (e.exId !== exId) return [e];
    if (s.exercises.some((x) => x.exId === ex.id)) return []; // already done that day
    return [{ exId: ex.id, muscle: ex.primary, type: ex.type, sets: e.sets, ...repRest(goal, ex.type, ex.id, settings), ...(e.group ? { group: e.group } : {}) }];
  }) } : s));
}
