// The next weight for each exercise: what it goes up to, and how close that is. Pure.
// The workout asks nextFor() too, so what's promised here is what it opens with.
import { exerciseHistory, historyAt, liftDates, mainWeight, suggestNext } from './engine.js';
import { upNext } from './rotation.js';
import { lightWeeks } from './goals.js';
import { addIncrement, isHarder, loadKind } from './units.js';
import { addDays, daysBetween, weekStart } from './util.js';

/** Sessions before the weight says much about someone. */
export const BASELINE = 3;
/** After this long without an exercise, it's back to finding a level. */
const AGES = 56;
const RECENT = 42;
const NEAR = 3;

/** The heaviest weight there is at a place, when it's known. */
export function maxKgAt(profile, ex) {
  const kind = loadKind(ex);
  return (kind === 'dumbbell' && profile?.weights?.dumbbellMaxKg) || (kind === 'kettlebell' && profile?.weights?.kettlebellMaxKg) || null;
}

/** What to do next time. planned: {sets, repMin, repMax}. */
export function nextFor(st, ex, planned, { today, profile = null, deload = false }) {
  return suggestNext(ex, exerciseHistory(ex.id, st.workouts), planned, st.settings.units, { deload, maxKg: maxKgAt(profile, ex), place: profile?.id || null, today,
    // Just back from resting this exercise: go by its own gap, even if everything else carried on.
    dates: st.resting.some((r) => r.exId === ex.id) ? [] : liftDates(st.workouts) });
}

/**
 * Where an exercise with a weight stands, or null without one: {exId, kg, to, state, toGo, sessions, finding, next, repMax, last}
 * state: up (earned) · hold (toGo reps short of `to`) · down (easing back) · range (new reps) · max (nothing heavier).
 */
export function stepOf(st, ex, planned, { today, profile = null }) {
  const hist = historyAt(exerciseHistory(ex.id, st.workouts), profile?.id || null, loadKind(ex));
  const next = hist.length ? nextFor(st, ex, planned, { today, profile }) : null;
  if (!next) return null;
  const units = st.settings.units;
  const kind = loadKind(ex);
  const kg = mainWeight(hist[0].sets, hist[0].repMin ?? planned.repMin, kind);
  const more = addIncrement(kg, kind, units);
  if (!(kg > 0) || more === kg) return null;
  const max = maxKgAt(profile, ex);
  const state = next.reason === 'range' ? 'range' : isHarder(next.kg, kg, kind) ? 'up' : isHarder(kg, next.kg, kind) ? 'down' : max && kg >= max - 1e-9 ? 'max' : 'hold';
  const toGo = hist[0].sets.filter((s) => (s.kg || 0) === kg).reduce((a, s) => a + Math.max(0, planned.repMax - s.reps), 0);
  let sessions = 1;
  while (hist[sessions] && daysBetween(hist[sessions].date, hist[sessions - 1].date) < AGES) sessions++;
  return { exId: ex.id, kg, to: state === 'hold' ? Math.min(max || Infinity, more) : next.kg, state, toGo, sessions, finding: sessions < BASELINE, next, repMax: planned.repMax, last: hist.slice(0, 3) };
}

const RANK = { up: 0, hold: 1, range: 2, down: 3, max: 4 };
const byNearest = (a, b) => (a.state !== 'up' && a.finding) - (b.state !== 'up' && b.finding) || RANK[a.state] - RANK[b.state] || a.toGo - b.toGo;

/** Every exercise in the plan that has a weight, closest to going up first. Without a plan, those done lately. */
export function steps(st, library, today) {
  const on = st.routine?.active;
  const items = on ? upNext(st, today).flatMap((d) => d.exercises.map((e) => [e, d.profileId]))
    : [...st.workouts].filter((w) => w.date >= addDays(today, -RECENT)).reverse().flatMap((w) => (w.exercises || []).filter((e) => !e.test && !e.eased && e.repMax).map((e) => [{ ...e, sets: e.sets.length }, w.place]));
  const seen = new Set(st.resting.map((r) => r.exId));
  const out = [];
  for (const [e, place] of items) {
    const ex = library.find((x) => x.id === e.exId);
    if (!ex || seen.has(e.exId)) continue;
    seen.add(e.exId);
    const s = stepOf(st, ex, e, { today, profile: st.profiles.find((p) => p.id === place) || null });
    if (s) out.push(s);
  }
  return out.sort(byNearest);
}

/** After a workout: what goes up next time, or else the one that's nearly there. */
export function earned(st, w, library, today) {
  const profile = st.profiles.find((p) => p.id === w.place) || null;
  const all = [];
  for (const e of w.exercises) {
    const ex = library.find((x) => x.id === e.exId);
    if (!ex || e.test || e.eased || !e.sets.some((s) => s.done && !s.warmup)) continue;
    const planned = st.routine?.active ? st.routine.sessions.flatMap((d) => d.exercises).find((x) => x.exId === e.exId) : null;
    const s = stepOf(st, ex, planned || { ...e, sets: e.sets.length }, { today, profile });
    if (s && !all.some((x) => x.exId === s.exId)) all.push(s);
  }
  const up = all.filter((s) => s.state === 'up');
  return { up, near: up.length ? null : all.filter((s) => s.state === 'hold' && s.toGo > 0 && s.toGo <= NEAR && !s.finding).sort(byNearest)[0] || null };
}

/** How many lifts went better than the time before: more weight, or more reps with the same. {up, of}: `of` had a time before to compare with. */
export function liftsUp(st, w, library) {
  let up = 0;
  let of = 0;
  for (const id of new Set(w.exercises.map((e) => e.exId))) {
    const ex = library.find((x) => x.id === id);
    const hist = historyAt(exerciseHistory(id, st.workouts), w.place ?? null, loadKind(ex)).filter((h) => h.date <= w.date);
    const now = hist.find((h) => h.workoutId === w.id);
    const was = hist.find((h) => h.date < w.date);
    if (!now || !was) continue;
    of++;
    const [a, b] = [now, was].map((h) => { const kg = mainWeight(h.sets, h.repMin ?? 1, loadKind(ex)); return { kg, reps: h.sets.filter((s) => (s.kg || 0) === kg).map((s) => s.reps).sort((x, y) => y - x) }; });
    // An extra set isn't doing better, so only as many as both had count.
    const n = Math.min(a.reps.length, b.reps.length);
    const sum = (x) => x.reps.slice(0, n).reduce((t, r) => t + r, 0);
    if (isHarder(a.kg, b.kg, loadKind(ex)) || (Math.abs(a.kg - b.kg) <= 1e-6 && sum(a) > sum(b))) up++;
  }
  return { up, of };
}

/** Is this week, or the next one, a lighter week? Its weights come first. */
export function lighterSoon(st, today) {
  const wk = weekStart(today);
  const after = addDays(wk, 7);
  if (st.plans[wk]?.deload) return 'now';
  return st.lastDeloadWeek === after || lightWeeks(st.liftGoals).includes(after) ? 'next' : null;
}
