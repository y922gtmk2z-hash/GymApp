// "My plan": a weekly routine the user owns. Pure, DOM-free.
// routine = { active, sessions: [day] }
// day = { id, name, weekday, profileId, minutes, startTime, splitKey, exercises: [{exId, muscle, type, sets, repMin, repMax, restSec, group?}] }
import { clone, dateForWeekday, weekday, uid } from './util.js';
import { cleanGroups, repRest, applyDeload } from './engine.js';

const LOWER = new Set(['quads', 'hamstrings', 'glutes']);

/** Weekly identity of a planned session: stays the same from week to week. */
export const dayIdOf = (s) => s.dayId || s.splitKey;

/** Cardio scheduling needs to know which days are heavy on legs. */
export function splitKeyFor(exercises) {
  const sets = exercises.reduce((a, e) => a + e.sets, 0);
  const low = exercises.filter((e) => LOWER.has(e.muscle)).reduce((a, e) => a + e.sets, 0);
  if (!sets || low === 0) return 'upper';
  return low / sets > 0.6 ? 'lower' : 'full';
}

export function newDay(wd, { name = 'New day', profileId = 'gym', minutes = 60, startTime = '18:00', exercises = [] } = {}) {
  return { id: 'd_' + uid(), name, weekday: wd, profileId, minutes, startTime, splitKey: splitKeyFor(exercises), exercises: clone(exercises) };
}

function dayFromSession(s) {
  return { id: dayIdOf(s), name: s.name, weekday: weekday(s.date), profileId: s.profileId, minutes: s.minutes, startTime: s.startTime,
    splitKey: s.dayId ? splitKeyFor(s.exercises) : s.splitKey, exercises: clone(s.exercises) };
}

export function routineFromPlan(plan) {
  return { active: true, sessions: plan.sessions.filter((s) => s.kind === 'lift').map(dayFromSession).sort((a, b) => a.weekday - b.weekday) };
}

/** Free weekdays (1-7) in a routine. */
export function freeWeekdays(routine, exceptId = null) {
  const used = new Set(routine.sessions.filter((d) => d.id !== exceptId).map((d) => d.weekday));
  return [1, 2, 3, 4, 5, 6, 7].filter((w) => !used.has(w));
}

export function sessionFromDay(day, weekStart) {
  return { id: `s-${weekStart}-${day.id}`, dayId: day.id, kind: 'lift', date: dateForWeekday(weekStart, day.weekday), name: day.name,
    splitKey: splitKeyFor(day.exercises), profileId: day.profileId, minutes: day.minutes, startTime: day.startTime || '18:00', skipped: false,
    exercises: clone(day.exercises), cardio: [] };
}

/** Copy one planned session into the routine (creating it from that week if there isn't one). */
export function saveSession(routine, plan, sessionId) {
  const s = plan.sessions.find((x) => x.id === sessionId);
  const base = routine?.active ? clone(routine) : routineFromPlan(plan);
  const day = dayFromSession(s);
  const i = base.sessions.findIndex((d) => d.id === day.id);
  // Keep the routine's own weekday: a one-off move shouldn't stick just because sets were edited.
  if (i >= 0) base.sessions[i] = { ...day, weekday: base.sessions[i].weekday };
  else {
    if (!freeWeekdays(base).includes(day.weekday)) day.weekday = freeWeekdays(base)[0];
    base.sessions.push(day);
  }
  base.sessions.sort((a, b) => a.weekday - b.weekday);
  return base;
}

/** Copy the weekdays of a plan's lifting sessions into the routine. */
export function saveWeekdays(routine, plan) {
  const base = routine?.active ? clone(routine) : routineFromPlan(plan);
  for (const s of plan.sessions) {
    const d = s.kind === 'lift' && base.sessions.find((x) => x.id === dayIdOf(s));
    if (d) d.weekday = weekday(s.date);
  }
  base.sessions.sort((a, b) => a.weekday - b.weekday);
  return base;
}

/** Problems that stop a routine being used. */
export function routineErrors(routine) {
  const errs = [];
  if (!routine?.sessions?.length) return ['Add at least one day.'];
  for (const d of routine.sessions) if (!d.exercises.length) errs.push(`${d.name} has no exercises yet.`);
  const wd = routine.sessions.map((d) => d.weekday);
  if (new Set(wd).size !== wd.length) errs.push('Two days are on the same weekday.');
  return errs;
}

// ---------- Exercise list edits (each returns a new list) ----------

export const list = {
  add: (xs, ex, goal, settings = {}) => [...xs, { exId: ex.id, muscle: ex.primary, type: ex.type, sets: 3, ...repRest(goal, ex.type, ex.id, settings) }],
  remove: (xs, i) => cleanGroups(xs.filter((_, k) => k !== i)),
  move: (xs, i, dir) => {
    const out = [...xs];
    const j = i + dir;
    if (j < 0 || j >= out.length) return out;
    [out[i], out[j]] = [out[j], out[i]];
    // A superset only makes sense for neighbours.
    return cleanGroups(out.map((e, k) => (e.group && out[k - 1]?.group !== e.group && out[k + 1]?.group !== e.group ? (({ group, ...rest }) => rest)(e) : e)));
  },
  swap: (xs, i, ex, goal, settings = {}) => xs.map((e, k) => (k !== i ? e : {
    exId: ex.id, muscle: ex.primary, type: ex.type, sets: e.sets, ...repRest(goal, ex.type, ex.id, settings), ...(e.group ? { group: e.group } : {}) })),
  patch: (xs, i, p) => xs.map((e, k) => {
    if (k !== i) return e;
    const n = { ...e, ...p };
    n.sets = Math.max(1, Math.min(10, n.sets));
    n.repMin = Math.max(1, Math.min(50, n.repMin));
    n.repMax = Math.max(1, Math.min(50, n.repMax));
    if (n.repMin > n.repMax) { if ('repMin' in p) n.repMax = n.repMin; else n.repMin = n.repMax; }
    n.restSec = Math.max(15, Math.min(600, n.restSec));
    return n;
  }),
  pair: (xs, i) => (xs[i + 1] ? cleanGroups(xs.map((e, k) => (k === i || k === i + 1 ? { ...e, group: 'Z' } : e))) : xs),
  unpair: (xs, i) => xs.map((e) => (e.group && e.group === xs[i].group ? (({ group, ...rest }) => rest)(e) : e)),
};

/** Apply the routine's version of one day to an already planned week. */
export function applyDay(plan, day) {
  const p = clone(plan);
  const s = p.sessions.find((x) => x.kind === 'lift' && dayIdOf(x) === day.id);
  if (!s) return p;
  const fresh = sessionFromDay(day, p.weekStart);
  const one = p.deload ? applyDeload({ sessions: [fresh] }).sessions[0] : fresh;
  Object.assign(s, { name: day.name, exercises: one.exercises, profileId: day.profileId, minutes: day.minutes });
  return p;
}

