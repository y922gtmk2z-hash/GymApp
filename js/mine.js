// My workouts: ones someone makes for themselves, to do instead of what's planned. Pure, DOM-free.
// state.mine = [day] as in routine.js, plus kit?: the only weights to use, out of what the place has,
// and warmupSec and warm from a short one kept from Quick workout. They're never part of state.routine,
// so they don't take turns, need no rest days and count towards no targets. Done ones are workouts like any other, with `mine` saying which it was.
import { applyDeload } from './engine.js';
import { applyResting } from './away.js';
import { fillDay, newDay, setMuscles } from './routine.js';
import { loadKind } from './units.js';

/** What a workout can be limited to. Racks, benches and pull-up bars only help with these, so they're always there. */
export const KIT = ['barbell', 'dumbbell', 'kettlebell', 'cable', 'machine', 'bands'];

export const newMine = ({ profileId, minutes }) => newDay({ muscles: [], profileId, minutes });

/** The place it's done at, with only the weights it's limited to. */
export function placeFor(w, profiles) {
  const p = profiles.find((x) => x.id === w.profileId) || profiles[0];
  return w.kit?.length ? { ...p, equipment: p.equipment.filter((t) => !KIT.includes(t) || w.kit.includes(t)) } : p;
}
/** Limited to some weights, exercises that use them come first: a cable workout isn't all press-ups because those come first in the library. */
const at = (w, ctx) => ({ ...ctx, profiles: [placeFor(w, ctx.profiles)], lead: w.kit?.length ? ctx.library.filter((e) => w.kit.includes(loadKind(e))).map((e) => e.id) : [] });

/** ctx: planCtx(). The plan's own exercises don't matter here: it's done instead of them. */
export const fillMine = (w, ctx) => fillDay(w, [], at(w, ctx));
export const musclesTo = (w, muscles, ctx) => setMuscles(w, muscles, [], at(w, ctx));

/** Limit it to these weights. All of them, or none, is no limit. */
export function kitTo(w, kit, profiles) {
  const { kit: old, ...x } = w;
  const has = KIT.filter((t) => placeFor(x, profiles).equipment.includes(t));
  const want = has.filter((t) => kit.includes(t));
  return want.length && want.length < has.length ? { ...x, kit: want } : x;
}

/** As it would be done today: something else for an exercise being rested, and lighter in a lighter week. ctx: planCtx(). */
export function readyMine(w, ctx, { resting = [], deload = false } = {}) {
  const [s] = applyResting({ goal: ctx.goal, sessions: [w] }, resting, at(w, ctx)).sessions;
  const { exercises } = deload ? applyDeload({ sessions: [s] }).sessions[0] : s;
  return { kind: 'lift', name: w.name, minutes: w.minutes, profileId: w.profileId, cardio: [], exercises, mine: w.id, deload, ...(w.warmupSec ? { warmupSec: w.warmupSec, warm: !!w.warm } : {}) };
}

/** When each was last done: {id: date}. */
export function mineDone(workouts) {
  const out = {};
  for (const w of workouts) if (w.mine && !(out[w.mine] > w.date)) out[w.mine] = w.date;
  return out;
}
