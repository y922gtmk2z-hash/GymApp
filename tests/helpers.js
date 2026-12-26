// Shared by the tests: workouts built the way the app builds them, from a filled-in plan.
import { buildWeek } from '../js/engine.js';
import { fillAll, newDay, templates } from '../js/routine.js';
import { LIBRARY, defaultProfiles } from '../js/data.js';
import { defaultFocus } from '../js/schema.js';

/** A plan with n workouts. Ids are day1, day2... */
export function routineOf(n = 3, { goal = 'muscle', focus = defaultFocus(), profileId = 'gym', minutes = 60, supersets = false, prefs = {}, profiles = defaultProfiles(), settings = {}, pace = 0 } = {}) {
  const days = templates(n)[0].days.map((muscles, i) => ({ ...newDay({ muscles, profileId, minutes }), id: `day${i + 1}` }));
  return { active: true, sessions: fillAll(days, { goal, focus, supersets, library: LIBRARY, profiles, settings, prefs, pace }) };
}

export const weekOf = ({ weekStart = '2026-11-16', n = 3, routine = null, deload = false, ...o } = {}) => buildWeek({
  weekStart, goal: o.goal || 'muscle', focus: o.focus || defaultFocus(), library: LIBRARY, supersets: !!o.supersets, routine: routine || routineOf(n, o), deload });
