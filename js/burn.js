// About how many calories a workout burned, on top of what resting would have. Pure.
// A guide for comparing someone's own weeks, never for anything else: nothing here measures anything, so it can be a third to a half out.
import { timesLifted, sideOf } from './counting.js';
import { isTimed } from './data.js';
import { weekStart } from './util.js';

/**
 * How hard different work is, in multiples of resting (METs), from the 2024 Compendium of Physical Activities. It has one figure for a mix of exercises (3.5)
 * and one for squats and deadlifts (5). Nothing's published for each exercise, so small ones and core sit just under the mix.
 */
const LIFTS = { legs: 5, big: 3.5, small: 3, core: 2.8 };
/** Uphill walking, hiking and swimming are in between the ones either side of them. */
const CARDIO = { walk: 4.8, incline_walk: 6, bike: 6, rower: 5, elliptical: 5, hike: 6, swim: 5.8, stairs: 9.3, kb_circuit: 7.5, bw_circuit: 7.5, jump_rope: 11, run: 8.5 };
/** With a distance there's something better to go by: calories for each kilo of body weight, each km. */
const PER_KM = { run: 1, walk: 0.5 };
/** Seconds: a rep (as in the how-tos), and getting over a set, which costs as much as the set does. A longer rest isn't more work. */
const REP = 3;
const RECOVER = 90;
const RECOVER_EASY = 45; // warm-ups, and drop sets with the next one straight after
/** Calories for each kilo lifted. Small: 1,000 kg is about 2.5 (Lytle and others, 2019). */
const PER_KG = 0.00246;

const HEIGHT = { male: 176, female: 162 };
const AGE = 40;

/** Calories a minute at rest (Mifflin-St Jeor). Without a height, a year of birth or a sex it goes by a typical one, which moves it a few percent. */
export function atRest(weightKg, { heightCm = null, born = null, standards = null } = {}, date) {
  const height = heightCm || HEIGHT[standards] || 169;
  const age = born ? Number(date.slice(0, 4)) - born : AGE;
  return (10 * weightKg + 6.25 * height - 5 * age + (standards === 'male' ? 5 : standards === 'female' ? -161 : -78)) / 1440;
}

/** Weight on a day: the last one before it, or else the first one after. Null without any. */
function weightOn(weighIns, date) {
  let was = null;
  for (const m of weighIns) { if (m.date > date) return was ?? m.weightKg; was = m.weightKg; }
  return was;
}
const inOrder = (metrics) => (metrics || []).filter((m) => m.weightKg > 0).sort((a, b) => (a.date < b.date ? -1 : 1));

const howHard = (ex) => (!ex ? LIFTS.big : ex.primary === 'core' && ex.type !== 'compound' ? LIFTS.core : ex.type !== 'compound' ? LIFTS.small : BIG_LEGS.includes(ex.primary) ? LIFTS.legs : LIFTS.big);
const BIG_LEGS = ['quads', 'glutes', 'hamstrings'];
/** To the nearest 5, so what's shown for each one adds up to what's shown for them all. */
const five = (x) => (x > 0 ? Math.max(5, Math.round(x / 5) * 5) : 0);

function forLift(e, ex, rest) {
  const each = sideOf({ id: e.exId }) ? 2 : 1;
  let sum = 0;
  for (const s of e.sets || []) {
    if (s.done === false || !(s.reps > 0)) continue;
    const held = isTimed(e.exId) && e.timed;
    const min = (s.reps * (held ? 1 : REP) * each + (s.warmup || s.drop ? RECOVER_EASY : RECOVER)) / 60;
    sum += (howHard(ex) - 1) * rest * min + (s.kg || 0) * s.reps * timesLifted(e.exId) * PER_KG;
  }
  return sum;
}

function forCardio(c, act, rest, weightKg) {
  const speed = c.minutes > 0 ? (c.distanceKm || 0) / (c.minutes / 60) : 0;
  // A distance that can't be right for the time is left out.
  if (PER_KM[c.activityId] && speed >= 2 && speed <= 22) return c.distanceKm * weightKg * PER_KM[c.activityId];
  return ((CARDIO[c.activityId] ?? (act?.impact === 'high' ? 7.5 : 5)) - 1) * rest * (c.minutes || 0);
}

/**
 * About what one workout burned: {total, exercises: [n], cardio: [n]}, in the same order as in the workout, or null without a body weight.
 * library and activities: with their own in them. settings: heightCm, born and standards.
 */
export function burned(w, { metrics, settings, library, activities = [] }) {
  return work(w, { weighIns: inOrder(metrics), settings, library, activities });
}

function work(w, { weighIns, settings, library, activities }) {
  const weightKg = weightOn(weighIns, w.date);
  if (!weightKg) return null;
  const rest = atRest(weightKg, settings, w.date);
  const exercises = (w.exercises || []).map((e) => five(forLift(e, library.find((x) => x.id === e.exId), rest)));
  const cardio = (w.cardio || []).map((c) => five(forCardio(c, activities.find((a) => a.id === c.activityId), rest, weightKg)));
  return { total: [...exercises, ...cardio].reduce((a, x) => a + x, 0), exercises, cardio };
}

/** The same for each week, by the day it starts: {week: n}. Null without a body weight. */
export function burnedByWeek(workouts, { metrics, settings, library, activities = [] }) {
  const weighIns = inOrder(metrics);
  if (!weighIns.length) return null;
  const out = {};
  for (const w of workouts) { const wk = weekStart(w.date); out[wk] = (out[wk] || 0) + work(w, { weighIns, settings, library, activities }).total; }
  return out;
}
