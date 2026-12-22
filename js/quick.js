// Quick workout: one stand-alone session from time, muscles and equipment. Pure, deterministic.
import { MUSCLES, MUSCLE_LABEL } from './data.js';
import { availableExercises, estimateSessionSec, repRest, pairSupersets, orderSession, MUSCLE_PRIORITY as PRIORITY } from './engine.js';
import { addDays } from './util.js';

export const QUICK_MINUTES = [10, 15, 20, 30, 45, 60];

export const MUSCLE_PRESETS = [
  ['full', 'Full body', [...MUSCLES]],
  ['upper', 'Upper', ['chest', 'back', 'shoulders', 'biceps', 'triceps']],
  ['lower', 'Lower', ['quads', 'hamstrings', 'glutes', 'calves']],
  ['push', 'Push', ['chest', 'shoulders', 'triceps']],
  ['pull', 'Pull', ['back', 'biceps']],
  ['arms', 'Arms', ['biceps', 'triceps']],
  ['core', 'Core', ['core']],
];

/** Short sessions get a short warm-up. */
export const warmupFor = (minutes) => (minutes <= 15 ? 60 : minutes <= 30 ? 120 : 300);

const slots = (minutes) => (minutes <= 10 ? 2 : minutes <= 15 ? 3 : minutes <= 20 ? 4 : minutes <= 30 ? 5 : minutes <= 45 ? 6 : 8);

/** Muscles not trained directly in the last `days` days (biggest first). */
export function freshMuscles(workouts, exMuscle, today, days = 3) {
  const from = addDays(today, -(days - 1));
  const recent = new Set(workouts.filter((w) => w.date >= from && w.date <= today).flatMap((w) => (w.exercises || []).map((e) => exMuscle(e.exId))));
  return PRIORITY.filter((m) => !recent.has(m));
}

export function quickName(muscles) {
  const key = [...muscles].sort().join();
  const preset = MUSCLE_PRESETS.find(([, , ms]) => [...ms].sort().join() === key);
  const label = preset ? preset[1] : muscles.length <= 2 ? muscles.map((m) => MUSCLE_LABEL[m]).join(' & ') : 'Mixed';
  return `Quick ${label.toLowerCase()}`;
}

/**
 * args: {minutes, muscles[], equipment[], goal, supersets, library, settings, prefs, shuffle}
 * Returns {session|null, warnings[]}. `shuffle` picks a different, still valid, mix.
 */
export function buildQuick({ minutes, muscles, equipment, goal = 'general', supersets = false, library, settings = {}, prefs = {}, shuffle = 0 }) {
  const warnings = [];
  const exclude = new Set(prefs.exclude || []);
  const fav = new Set(prefs.favourite || []);
  const pool = availableExercises(library, { equipment }).filter((e) => !exclude.has(e.id));
  const wanted = PRIORITY.filter((m) => muscles.includes(m));
  const byMuscle = {};
  for (const m of wanted) {
    const mine = pool.filter((e) => e.primary === m);
    // Favourites, then big lifts, then isolation. Library order is preference order.
    const rank = (e) => (fav.has(e.id) ? 0 : 1) * 2 + (e.type === 'compound' ? 0 : 1);
    const sorted = mine.map((e, i) => [e, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
    const k = sorted.length ? shuffle % sorted.length : 0;
    byMuscle[m] = [...sorted.slice(k), ...sorted.slice(0, k)];
  }
  const none = wanted.filter((m) => !byMuscle[m].length);
  if (none.length) warnings.push(`No ${none.map((m) => MUSCLE_LABEL[m].toLowerCase()).join(' or ')} exercises for this equipment.`);
  const usable = wanted.filter((m) => byMuscle[m].length);
  if (!usable.length) return { session: null, warnings: warnings.length ? warnings : ['Pick at least one muscle.'] };

  // Round-robin over muscles, avoiding the same movement twice for one muscle while there's a choice.
  const n = slots(minutes);
  const chosen = [];
  for (let round = 0; round < 4 && chosen.length < n; round++) {
    for (const m of usable) {
      if (chosen.length >= n) break;
      const mine = chosen.filter((c) => c.primary === m);
      const left = byMuscle[m].filter((e) => !chosen.includes(e));
      const ex = left.find((e) => !mine.some((c) => c.pattern === e.pattern)) || left[0];
      if (ex) chosen.push(ex);
    }
  }

  const restCap = minutes <= 15 ? 45 : minutes <= 20 ? 60 : minutes <= 30 ? 90 : Infinity;
  const items = chosen.map((ex) => {
    const rr = repRest(goal, ex.type, ex.id, settings);
    return { exId: ex.id, muscle: ex.primary, type: ex.type, sets: 3, ...rr, restSec: Math.min(rr.restSec, restCap) };
  });
  const session = { kind: 'lift', name: quickName(wanted), minutes, warmupSec: warmupFor(minutes), profileId: null, cardio: [], exercises: [] };
  const arrange = (xs) => (supersets ? pairSupersets(orderSession(xs), goal) : orderSession(xs));
  const est = (xs) => estimateSessionSec({ ...session, exercises: arrange(xs) });
  const budget = minutes * 60;
  let xs = items;
  // Too long: fewer sets first, then fewer exercises (last picked goes first).
  while (est(xs) > budget) {
    const big = [...xs].reverse().find((e) => e.sets > 2);
    if (big) big.sets -= 1;
    else if (xs.length > 1) xs = xs.slice(0, -1);
    else if (xs[0].sets > 1) xs[0].sets -= 1;
    else break;
  }
  // Time to spare: add sets, biggest lifts first.
  for (let grew = true; grew;) {
    grew = false;
    for (const e of xs) {
      if (e.sets >= 5) continue;
      e.sets += 1;
      if (est(xs) > budget) e.sets -= 1; else grew = true;
    }
  }
  session.exercises = arrange(xs);
  const missed = usable.filter((m) => !xs.some((e) => e.muscle === m));
  if (missed.length) warnings.push(`Not enough time for ${missed.map((m) => MUSCLE_LABEL[m].toLowerCase()).join(', ')}.`);
  return { session, warnings };
}
