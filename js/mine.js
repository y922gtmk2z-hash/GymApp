// My workouts: ones someone makes for themselves, to do instead of what's planned. Pure, DOM-free.
// state.mine = [day] as in routine.js, plus the answers it was made from: heft? (how heavy), must? (exercises it has to have) and
// kit? (the only weights to use, out of what the place has). A short one has warmupSec and warm. They're never part of state.routine, so they don't take turns, need no rest days and count towards no targets. Done ones are workouts like any other, with `mine` saying which it was.
import { applyDeload } from './engine.js';
import { applyResting } from './away.js';
import { LEGS, MUSCLES, dayName, findExercise } from './data.js';
import { activeGoals } from './goals.js';
import { TIRED_DAYS, lastWorked } from './quick.js';
import { fillDay, newDay } from './routine.js';
import { addDays } from './util.js';

/** What a workout can be limited to. Racks, benches and pull-up bars only help with these, so they're always there. */
export const KIT = ['barbell', 'dumbbell', 'kettlebell', 'cable', 'machine', 'bands'];
/** Limited to nothing at all. */
export const BARE = 'bodyweight';
export const HEAVY = ['heavy', 'medium', 'light'];
export const MINUTES = [15, 30, 45, 60];

export const newMine = ({ profileId, minutes }) => ({ ...newDay({ muscles: [], profileId, minutes }), heft: 'medium' });

/** The place it's done at, with only the weights it's limited to. */
export function placeFor(w, profiles) {
  const p = profiles.find((x) => x.id === w.profileId) || profiles[0];
  if (!w.kit?.length) return p;
  return { ...p, equipment: w.kit.includes(BARE) ? [BARE] : p.equipment.filter((t) => !KIT.includes(t) || w.kit.includes(t)) };
}

/** Limit it to these weights, or to none ([BARE]). All of them, or an empty list, is no limit. */
export function kitTo(w, kit, profiles) {
  const { kit: old, ...x } = w;
  if (kit.includes(BARE)) return { ...x, kit: [BARE] };
  const has = KIT.filter((t) => placeFor(x, profiles).equipment.includes(t));
  const want = has.filter((t) => kit.includes(t));
  return want.length && want.length < has.length ? { ...x, kit: want } : x;
}

/** Up to this long there's only time to warm up for the first lift, and no time for long rests. */
const SHORT = 30;
const SHORT_WARMUP = 180;
const restCap = (w) => (w.minutes <= 15 ? (w.heft === 'heavy' ? 90 : 60) : w.minutes <= SHORT ? 120 : Infinity);

/**
 * What filling it goes by. Limited to some weights, exercises that use them come first: a cable workout isn't all press-ups because those come
 * first in the library. How heavy it is brings its own reps and rests, whatever the plan's are.
 */
const at = (w, ctx) => ({ ...ctx, profiles: [placeFor(w, ctx.profiles)], must: w.must || [], restCap: restCap(w), warmupSec: w.warmupSec,
  lead: w.kit?.length ? ctx.library.filter((e) => e.equip?.some((alt) => alt.some((t) => t !== BARE && w.kit.includes(t)))).map((e) => e.id) : [],
  ...(w.heft ? { goal: w.heft, settings: { ...ctx.settings, restDefaults: null } } : {}) });

/**
 * The exercises for the answers given: muscles, minutes, profileId, kit, heft and must (exercises it has to have). Returns {day, missing}: missing is the muscles there was no time for, leaving out any that
 * something else in it works too. With nothing that fits, day has no exercises.
 * ctx: planCtx(), with `known`: exercises done before. The plan's own exercises don't matter here: it's done instead of them.
 */
export function build(w, ctx) {
  const { warmupSec, warm, ...x } = w;
  const asked = (w.must || []).map((id) => ctx.library.find((e) => e.id === id)?.primary);
  const muscles = MUSCLES.filter((m) => w.muscles.includes(m) || asked.includes(m));
  const d = { ...x, muscles, ...(w.named ? {} : { name: dayName(muscles) }), ...(w.minutes <= SHORT ? { warmupSec: SHORT_WARMUP, warm: true } : {}) };
  const { day, missed } = fillDay(d, [], at(d, ctx));
  const helped = day.exercises.flatMap((e) => ctx.library.find((l) => l.id === e.exId)?.secondary || []);
  return { day, missing: (missed || []).filter((m) => !helped.includes(m)) };
}

/** Is there nothing to lift with, at the place it's done or because that's what was asked? */
export const isBare = (w, profiles) => !placeFor(w, profiles).equipment.some((t) => KIT.includes(t));

/** Every exercise done before. */
export const knownIds = (workouts) => [...new Set(workouts.flatMap((w) => (w.exercises || []).map((e) => e.exId)))];

const AREAS = [['chest', 'shoulders', 'triceps'], ['back', 'biceps'], LEGS];
const ALL = [...AREAS.flat(), 'core'];
/**
 * What to train, for someone who'd rather not say: a goal's muscles if they're rested, or else the ones trained longest ago. Everything when there's nothing to go by.
 * With nothing to lift, one area has too few exercises to fill the time, so it's everything that's rested.
 * Returns {muscles, why: 'goal'|'rested'|'all', exId?}.
 */
export function choose({ goals, workouts, library, today, bare = false }) {
  const last = lastWorked(workouts, library, today);
  const latest = (ms) => ms.map((m) => last[m] || '').sort().pop();
  const rested = AREAS.filter((ms) => latest(ms) <= addDays(today, -TIRED_DAYS));
  if (bare && rested.length && rested.length < AREAS.length) return { muscles: [...rested.flat(), 'core'], why: 'rested' };
  if (bare) return { muscles: ALL, why: 'all' };
  for (const g of activeGoals(goals)) {
    const m = findExercise(g.exId, library)?.primary;
    const area = rested.find((ms) => ms.includes(m));
    if (area) return { muscles: area, why: 'goal', exId: g.exId };
  }
  if (!Object.keys(last).length || !rested.length) return { muscles: ALL, why: 'all' };
  return { muscles: rested.sort((a, b) => (latest(a) < latest(b) ? -1 : latest(a) > latest(b) ? 1 : 0))[0], why: 'rested' };
}

/** As it would be done today: something else for an exercise being rested, and lighter in a lighter week. ctx: planCtx(). */
export function readyMine(w, ctx, { resting = [], deload = false } = {}) {
  const [s] = applyResting({ goal: w.heft || ctx.goal, sessions: [w] }, resting, at(w, ctx)).sessions;
  const { exercises } = deload ? applyDeload({ sessions: [s] }).sessions[0] : s;
  return { kind: 'lift', name: w.name, minutes: w.minutes, profileId: w.profileId, cardio: [], exercises, mine: w.id, deload, ...(w.heft ? { goal: w.heft } : {}), ...(w.warmupSec ? { warmupSec: w.warmupSec, warm: !!w.warm } : {}) };
}

/** When each was last done: {id: date}. */
export function mineDone(workouts) {
  const out = {};
  for (const w of workouts) if (w.mine && !(out[w.mine] > w.date)) out[w.mine] = w.date;
  return out;
}
