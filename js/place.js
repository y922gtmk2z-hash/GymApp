// Doing a planned workout somewhere else, with what's there. Pure, DOM-free.
// session.usual = { profileId, exercises, missing: [muscle] } is how it was planned, kept so it can go straight back.
import { cleanGroups, isAvailable, placeFor, repRest, styleFor, goesWith, suggestAlternatives } from './engine.js';
import { applyResting } from './away.js';
import { musclesIn, pickMuscles, setExercises } from './routine.js';

const MOST_SETS = 4;

/** As planned, plus or minus any muscles added or taken out while it was elsewhere. */
function asPlanned(s, others, ctx) {
  const { usual, ...rest } = s;
  if (!usual) return s;
  const want = [...new Set([...musclesIn(s.exercises), ...usual.missing])];
  const there = { ...rest, profileId: usual.profileId };
  const [goal, settings] = styleFor(s, ctx.goal, ctx.settings);
  const back = setExercises(there, pickMuscles(usual.exercises, want, others, { ...ctx, goal, settings, profile: placeFor(there, ctx.profiles) }).exercises);
  // Something may have started to hurt since.
  return applyResting({ goal: ctx.goal, sessions: [back] }, ctx.resting, ctx).sessions[0];
}

/**
 * Move one session to another place. Same day, same id, same muscles and sets, so it still counts as the planned one.
 * Exercises that can be done there stay. Others become the closest one for the same muscle, though never a third of the same movement. When there's nothing more
 * worth doing, one that's there gets a set or two of it and the rest is left out: a shorter workout beats six kinds of push-up.
 * ctx: { goal, library, profiles, settings, prefs, focus, resting, today, deload }. others: the week's other sessions.
 * Returns { session, swapped, missing } or null if nothing in it can be done there.
 */
export function moveToPlace(session, to, others, ctx) {
  const base = asPlanned(session, others, ctx);
  if (to === base.profileId) return { session: base, swapped: 0, missing: [] };
  const profile = ctx.profiles.find((p) => p.id === to);
  const [goal, settings] = styleFor(session, ctx.goal, ctx.settings);
  const byId = (id) => ctx.library.find((e) => e.id === id);
  const stays = (e) => { const ex = byId(e.exId); return !!ex && isAvailable(ex, profile); };
  const used = new Set(base.exercises.filter(stays).map((e) => e.exId));
  let swapped = 0;
  const spare = [];
  const exercises = base.exercises.flatMap((e) => {
    if (stays(e)) return [{ ...e }];
    const ex = suggestAlternatives(e.exId, profile, ctx.library, ctx.prefs).find((x) => !used.has(x.id) && goesWith(x, [...used].map(byId)));
    if (!ex) { spare.push(e); return []; }
    used.add(ex.id);
    swapped += 1;
    return [{ exId: ex.id, muscle: ex.primary, type: ex.type, sets: e.sets, ...repRest(goal, ex.type, ex.id, settings), ...(e.group ? { group: e.group } : {}) }];
  });
  for (const { muscle, sets } of spare) {
    let left = sets;
    for (const x of exercises.filter((y) => y.muscle === muscle)) {
      const n = Math.min(left, Math.max(0, MOST_SETS - x.sets));
      x.sets += n;
      left -= n;
    }
  }
  if (!exercises.length) return null;
  const missing = musclesIn(base.exercises).filter((m) => !exercises.some((e) => e.muscle === m));
  return { session: { ...setExercises({ ...base, profileId: to }, cleanGroups(exercises)), usual: { profileId: base.profileId, exercises: base.exercises, missing } }, swapped, missing };
}
