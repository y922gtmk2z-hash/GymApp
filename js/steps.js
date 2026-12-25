// The next weight for each exercise: what it goes up to, and how close that is. Pure.
// The workout asks nextFor() too, so what's promised here is what it opens with.
import { exerciseHistory, historyAt, liftDates, mainWeight, suggestNext } from './engine.js';
import { upNext } from './rotation.js';
import { lightWeeks } from './goals.js';
import { isWorking, worth } from './stats.js';
import { addIncrement, isHarder, loadKind, repsToEarn } from './units.js';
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
  return suggestNext(ex, exerciseHistory(ex.id, st.workouts), planned, st.settings.units, { deload, maxKg: maxKgAt(profile, ex), place: profile?.id || null, today, barKg: st.settings.barKg,
    // Just back from resting this exercise: go by its own gap, even if everything else carried on.
    dates: st.resting.some((r) => r.exId === ex.id) ? [] : liftDates(st.workouts) });
}

/**
 * Where an exercise with a weight stands, or null without one: {exId, kg, to, state, toGo, sessions, finding, next, repMax, last}. repMax: reps on every set to earn it, more than planned when it's a big jump
 * state: up (earned) · hold (toGo reps short of `to`) · down (easing back) · range (new reps) · max (nothing heavier).
 */
export function stepOf(st, ex, planned, { today, profile = null }) {
  const hist = historyAt(exerciseHistory(ex.id, st.workouts), profile?.id || null, loadKind(ex));
  const next = hist.length ? nextFor(st, ex, planned, { today, profile }) : null;
  if (!next) return null;
  const units = st.settings.units;
  const kind = loadKind(ex);
  const kg = mainWeight(hist[0].sets, hist[0].repMin ?? planned.repMin, kind);
  const more = addIncrement(kg, kind, units, next.grid);
  if (!(kg > 0) || more === kg) return null;
  const max = maxKgAt(profile, ex);
  const state = next.reason === 'range' ? 'range' : isHarder(next.kg, kg, kind) ? 'up' : isHarder(kg, next.kg, kind) ? 'down' : max && kg >= max - 1e-9 ? 'max' : 'hold';
  const top = state === 'max' ? planned.repMax : repsToEarn(kg, more, planned, kind);
  const toGo = hist[0].sets.filter((s) => (s.kg || 0) === kg).reduce((a, s) => a + Math.max(0, top - s.reps), 0);
  let sessions = 1;
  while (hist[sessions] && daysBetween(hist[sessions].date, hist[sessions - 1].date) < AGES) sessions++;
  return { exId: ex.id, kg, to: state === 'hold' ? Math.min(max || Infinity, more) : next.kg, state, toGo, sessions, finding: sessions < BASELINE, next, repMax: top, last: hist.slice(0, 3) };
}

const RANK = { up: 0, hold: 1, range: 2, down: 3, max: 4 };
const byNearest = (a, b) => (a.state !== 'up' && a.finding) - (b.state !== 'up' && b.finding) || RANK[a.state] - RANK[b.state] || a.toGo - b.toGo;

/** Where one exercise stands, as it comes up next in the plan. Without a plan, as it was last done. Null when it isn't coming up or is being rested. */
export function stepFor(st, library, today, exId) {
  const ex = library.find((x) => x.id === exId);
  if (!ex || st.resting.some((r) => r.exId === exId)) return null;
  const items = st.routine?.active ? upNext(st, today).flatMap((d) => d.exercises.map((e) => [e, d.profileId]))
    : [...st.workouts].filter((w) => w.date >= addDays(today, -RECENT)).reverse().flatMap((w) => (w.exercises || []).filter((e) => !e.test && !e.eased && e.repMax).map((e) => [{ ...e, sets: e.sets.length }, w.place]));
  const item = items.find(([e]) => e.exId === exId);
  return item ? stepOf(st, ex, item[0], { today, profile: st.profiles.find((p) => p.id === item[1]) || null }) : null;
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

/** For pushing: the next weight up on exercises that are only a few reps from it. {exId: kg}. */
export function soon(st, entries, library, { today, profile = null }) {
  return Object.fromEntries(entries.flatMap((e) => {
    const ex = library.find((x) => x.id === e.exId);
    const s = ex && !e.test && stepOf(st, ex, { sets: e.sets.filter((x) => !x.warmup).length, repMin: e.repMin, repMax: e.repMax }, { today, profile });
    return s && s.state === 'hold' && s.toGo > 0 && s.toGo <= NEAR && s.to !== s.kg && s.repMax === e.repMax ? [[e.exId, s.to]] : []; // never a big jump early
  }));
}

/**
 * Exercises done with clearly less than usual, and less than was suggested: maybe on purpose. Never having touched the usual weight
 * is what counts: starting there and dropping it is just a hard day. entries: from the workout before it's saved, with suggestions.
 */
export function wentLight(st, entries, library, place) {
  return entries.filter((e) => {
    const ex = library.find((x) => x.id === e.exId);
    const kind = loadKind(ex);
    const sets = e.sets.filter((s) => s.done && isWorking(s) && s.kg > 0);
    if (!ex || kind === 'assisted' || e.test || e.eased || !e.suggestion?.kg || !sets.length) return false;
    const last = historyAt(exerciseHistory(e.exId, st.workouts), place, kind)[0];
    if (!last) return false;
    const heavy = Math.max(...sets.map((s) => s.kg));
    const best = (xs) => Math.max(...xs.map((s) => worth(s.kg || 0, s.reps)));
    return heavy < e.suggestion.kg - 1e-6 && heavy <= mainWeight(last.sets, last.repMin ?? e.repMin, kind) * 0.92 && best(sets) <= best(last.sets) * 0.95;
  }).map((e) => e.exId);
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
