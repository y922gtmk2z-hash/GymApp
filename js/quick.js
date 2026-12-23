// Quick workout: one stand-alone session from time, muscles and equipment. Pure, deterministic.
import { MUSCLES, dayName, LEGS } from './data.js';
import { MUSCLE_PRIORITY as PRIORITY } from './engine.js';
import { fillSession } from './fill.js';
import { addDays } from './util.js';

export const QUICK_MINUTES = [10, 15, 20, 30, 45, 60];

export const MUSCLE_PRESETS = [
  ['full', 'Full body', [...MUSCLES]],
  ['upper', 'Upper body', ['chest', 'back', 'shoulders', 'biceps', 'triceps']],
  ['legs', 'Legs', [...LEGS]],
  ['chest', 'Chest', ['chest']],
  ['chest_tri', 'Chest & triceps', ['chest', 'triceps']],
  ['back_bi', 'Back & biceps', ['back', 'biceps']],
  ['arms', 'Arms', ['biceps', 'triceps']],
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

export const quickName = (muscles) => `Quick ${dayName(muscles).toLowerCase()}`;

/**
 * args: {minutes, muscles[], equipment[], goal, supersets, library, settings, prefs, shuffle}
 * Returns {session|null, warnings[]}. `shuffle` picks a different, still valid, mix.
 */
export function buildQuick(args) {
  const { minutes, muscles } = args;
  const warmupSec = warmupFor(minutes);
  const { exercises, warnings } = fillSession({ ...args, warmupSec, slots: slots(minutes), restCap: minutes <= 15 ? 45 : minutes <= 20 ? 60 : minutes <= 30 ? 90 : Infinity });
  if (!exercises.length) return { session: null, warnings };
  return { session: { kind: 'lift', name: quickName(muscles), minutes, warmupSec, profileId: null, cardio: [], exercises }, warnings };
}
