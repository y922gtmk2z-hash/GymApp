// The weekly plan the user owns. Pure, DOM-free.
// routine = { active, sessions: [day], spare?: [weekday] }  (spare: extra days used for catching up)
// day = { id, name, named?, muscles, weekday, profileId, minutes, startTime, splitKey, tuned?, shuffle?,
//         exercises: [{exId, muscle, type, sets, repMin, repMax, restSec, group?}] }
// named: the user typed the name, so it no longer follows the muscles. tuned: exercises edited by hand, so never refilled.
import { clone, dateForWeekday, weekday, uid } from './util.js';
import { cleanGroups, repRest, applyDeload, maxExercises, orderSession, pairSupersets, estimateSessionSec, REP_REST } from './engine.js';
import { MUSCLES, LEGS, dayName, muscleGroups } from './data.js';
import { fillSession } from './fill.js';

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

export function newDay(wd, { muscles = [], name = dayName(muscles), profileId = 'gym', minutes = 60, startTime = '18:00', exercises = [] } = {}) {
  return { id: 'd_' + uid(), name, muscles: [...muscles], weekday: wd, profileId, minutes, startTime, splitKey: splitKeyFor(exercises), exercises: clone(exercises) };
}

function dayFromSession(s) {
  const muscles = s.muscles?.length ? s.muscles : musclesIn(s.exercises);
  return { id: dayIdOf(s), name: s.named ? s.name : dayName(muscles), ...(s.named ? { named: true } : {}), muscles: [...muscles], weekday: weekday(s.date), profileId: s.profileId, minutes: s.minutes, startTime: s.startTime,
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
    ...(day.named ? { named: true } : {}), muscles: [...(day.muscles || musclesIn(day.exercises))],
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
  if (i >= 0) base.sessions[i] = { ...day, tuned: true, weekday: base.sessions[i].weekday };
  else {
    if (!freeWeekdays(base).includes(day.weekday)) day.weekday = freeWeekdays(base)[0];
    base.sessions.push({ ...day, tuned: true });
  }
  base.sessions.sort((a, b) => a.weekday - b.weekday);
  return base;
}

/** Move a day to another weekday. If that one is taken the two swap. Start times stay with the weekday in a swap. */
export function moveDay(routine, id, wd) {
  const r = clone(routine);
  const d = r.sessions.find((x) => x.id === id);
  const other = d && r.sessions.find((x) => x !== d && x.weekday === wd);
  if (!d || d.weekday === wd) return r;
  if (other) { other.weekday = d.weekday; [d.startTime, other.startTime] = [other.startTime, d.startTime]; }
  d.weekday = wd;
  r.sessions.sort((a, b) => a.weekday - b.weekday);
  return r;
}

/** Sessions that are on a different day than before. */
export const movedSessions = (before, after) => after.sessions.filter((s) => before.sessions.some((b) => b.id === s.id && b.date !== s.date));

/** Make a week's moves permanent. */
export function keepDays(routine, before, after) {
  return movedSessions(before, after).filter((s) => s.kind === 'lift').reduce((r, s) => moveDay(r, dayIdOf(s), weekday(s.date)), routine);
}

/** Problems that stop a routine being used. */
export function routineErrors(routine) {
  const errs = [];
  if (!routine?.sessions?.length) return ['Add at least one day.'];
  for (const d of routine.sessions) if (!d.exercises.length) errs.push(d.muscles?.length ? `${WD[d.weekday - 1]} has no exercises. Add some, or pick other muscles.` : `Pick muscles for ${WD[d.weekday - 1]}.`);
  const wd = routine.sessions.map((d) => d.weekday);
  if (new Set(wd).size !== wd.length) errs.push('Two days are on the same weekday.');
  return errs;
}

// ---------- Filling days from muscles ----------

const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const musclesIn = (exercises) => MUSCLES.filter((m) => (exercises || []).some((e) => e.muscle === m));

/** Most sets a muscle gets in one day: up to 12, fewer when it's trained on several days. */
export const dayCap = (appearances) => (appearances <= 1 ? 12 : Math.max(3, Math.ceil(20 / appearances)));

/**
 * Exercises for one day from its muscles, time and place.
 * others: the plan's other days. ctx: {goal, focus, supersets, library, profiles, settings, prefs}
 */
export function fillDay(day, others, ctx) {
  const profile = ctx.profiles.find((p) => p.id === day.profileId) || ctx.profiles[0];
  const load = {};
  for (const d of others) for (const e of d.exercises) load[e.muscle] = (load[e.muscle] || 0) + e.sets;
  const { exercises, warnings } = fillSession({
    ...ctx, minutes: day.minutes, muscles: day.muscles, equipment: profile.equipment, shuffle: day.shuffle || 0,
    load, avoid: others.flatMap((d) => d.exercises.map((e) => e.exId)), slots: maxExercises(day.minutes, ctx.supersets), maxSets: 4,
    capOf: (m) => dayCap(1 + others.filter((d) => d.muscles.includes(m)).length),
  });
  return { day: { ...day, exercises, splitKey: splitKeyFor(exercises), tuned: false }, warnings };
}

/** Fill every day in turn, so later days cover what earlier ones had no time for. */
export function fillAll(days, ctx) {
  const out = days.map((d) => ({ ...d, exercises: [] }));
  out.forEach((d, i) => { out[i] = fillDay(d, out.filter((_, k) => k !== i), ctx).day; });
  return out;
}

/** Refill the days nobody has edited by hand, e.g. after a change of goal or priorities. */
export function refresh(routine, ctx) {
  const r = clone(routine);
  r.sessions.forEach((d, i) => { if (!d.tuned && d.muscles?.length) r.sessions[i] = fillDay(d, r.sessions.filter((x) => x !== d), ctx).day; });
  return r;
}

/** Pair or unpair every day's exercises. */
export function setSupersets(routine, on, goal) {
  const r = clone(routine);
  for (const d of r.sessions) d.exercises = on ? pairSupersets(d.exercises, goal) : d.exercises.map(({ group, ...e }) => e);
  return r;
}

/** Change a day's muscles. Hand-edited exercises for muscles that stay are kept. */
export function setMuscles(day, muscles, others, ctx) {
  const next = { ...day, muscles: MUSCLES.filter((m) => muscles.includes(m)) };
  if (!next.named) next.name = dayName(next.muscles);
  if (!day.tuned) return fillDay(next, others, ctx).day;
  const kept = cleanGroups(day.exercises.filter((e) => next.muscles.includes(e.muscle)));
  const added = next.muscles.filter((m) => !kept.some((e) => e.muscle === m));
  let exercises = kept;
  if (added.length) {
    const left = Math.max(5 * added.length, day.minutes - Math.round(estimateSessionSec({ exercises: kept }) / 60));
    exercises = orderSession([...kept, ...fillDay({ ...next, muscles: added, minutes: left + 5 }, others, ctx).day.exercises]);
  }
  return { ...next, exercises, splitKey: splitKeyFor(exercises) };
}

/**
 * Exercises for more muscles, to go after what's already in a session: two for one muscle, one each for several (legs).
 * others: the week's other sessions, so a different exercise is picked where there's a choice. A muscle this equipment can't train gets none.
 */
export function extraFor(muscles, exercises, others, { profile, deload = false, prefs = {}, ...ctx }) {
  const ids = (xs) => xs.map((e) => e.exId);
  if (!muscles.length) return [];
  const more = fillSession({ ...ctx, minutes: 120, muscles, equipment: profile.equipment, supersets: false, slots: Math.max(2, muscles.length), maxSets: 3,
    avoid: others.flatMap((s) => ids(s.exercises || [])), prefs: { ...prefs, exclude: [...(prefs.exclude || []), ...ids(exercises)] } }).exercises;
  return deload ? applyDeload({ sessions: [{ exercises: more }] }).sessions[0].exercises : more;
}

const splitsPair = (list, i) => i >= 0 && !!list[i].group && list[i + 1]?.group === list[i].group;

/**
 * Change which muscles one session trains. Muscles that stay keep their exercises exactly as they are, in order.
 * stash: {muscle: exercises} taken out earlier, so turning a muscle back on returns the same ones. order: the exercise ids then, so they go back where they were.
 * Returns { exercises, added, removed }.
 */
export function pickMuscles(exercises, muscles, others, ctx, stash = {}, order = []) {
  const kept = cleanGroups(exercises.filter((e) => muscles.includes(e.muscle)));
  const missing = MUSCLES.filter((m) => muscles.includes(m) && !kept.some((e) => e.muscle === m));
  const back = missing.flatMap((m) => stash[m] || []).map(({ group, ...e }) => e);
  const fresh = extraFor(missing.filter((m) => !stash[m]?.length), [...kept, ...back], others, ctx);
  const list = [...kept];
  for (const e of back) {
    const before = order.slice(0, order.indexOf(e.exId));
    const after = Math.max(-1, ...before.map((id) => list.findIndex((x) => x.exId === id)));
    if (order.includes(e.exId)) list.splice(splitsPair(list, after) ? after + 2 : after + 1, 0, e); else list.push(e);
  }
  return { exercises: [...list, ...fresh], added: [...back, ...fresh], removed: exercises.filter((e) => !muscles.includes(e.muscle)) };
}

/** Store hand-edited exercises./** Store hand-edited exercises. The day's muscles, and so its name, follow what was added or removed. */
export function setExercises(day, exercises) {
  const before = musclesIn(day.exercises);
  const after = musclesIn(exercises);
  const muscles = MUSCLES.filter((m) => (day.muscles || []).includes(m) ? after.includes(m) || !before.includes(m) : after.includes(m));
  return { ...day, exercises, muscles, tuned: true, splitKey: splitKeyFor(exercises), name: day.named ? day.name : dayName(muscles) };
}

/** A new goal changes rep ranges and rests, except where they were set by hand. */
export function retarget(routine, from, to, settings = {}) {
  if (from === to) return routine;
  const r = clone(routine);
  for (const d of r.sessions) for (const e of d.exercises) {
    const was = REP_REST[from]?.[e.type];
    if (!was) continue;
    const now = repRest(to, e.type, e.exId, settings);
    if (e.repMin === was.repMin && e.repMax === was.repMax) Object.assign(e, { repMin: now.repMin, repMax: now.repMax });
    if (e.restSec === repRest(from, e.type, e.exId, settings).restSec) e.restSec = now.restSec;
  }
  return r;
}

/**
 * Change rest times for what's still to come: settings, the plan and planned weeks. Returns {settings, routine, plans}.
 * all: every exercise, replacing rests saved for single ones. exId: that exercise. type: one kind of lift, except where a rest was set by hand.
 */
export function setRest(st, sec, { today, all = false, exId = null, type = null }) {
  const s = clone({ settings: st.settings, routine: st.routine, plans: st.plans });
  const set = s.settings;
  const was = set.restDefaults[type];
  if (all) { set.restDefaults = { compound: sec, isolation: sec }; set.restOverrides = {}; }
  else if (exId) set.restOverrides = { ...set.restOverrides, [exId]: sec };
  else set.restDefaults = { ...set.restDefaults, [type]: sec };
  const hit = (e) => all || (exId ? e.exId === exId : e.type === type && e.restSec === was && !set.restOverrides?.[e.exId]);
  const each = (xs) => { for (const e of xs || []) if (hit(e)) e.restSec = sec; };
  for (const d of s.routine?.sessions || []) each(d.exercises);
  for (const p of Object.values(s.plans)) for (const x of p.sessions) if (x.date >= today) each(x.exercises);
  return s;
}

// ---------- Ready-made plans ----------

const M = {
  full: MUSCLES, upper: ['chest', 'back', 'shoulders', 'biceps', 'triceps'], legs: LEGS, legsCore: [...LEGS, 'core'],
  chest: ['chest'], back: ['back'], shoulders: ['shoulders'], arms: ['biceps', 'triceps'], core: ['core'],
  chestTri: ['chest', 'triceps'], backBi: ['back', 'biceps'], legsShoulders: [...LEGS, 'shoulders'], chestLegs: ['chest', ...LEGS],
  shouldersCore: ['shoulders', 'core'], armsCore: ['biceps', 'triceps', 'core'],
  backBiCore: ['back', 'biceps', 'core'], shouldersArmsCore: ['shoulders', 'biceps', 'triceps', 'core'],
  chestShouldersTri: ['chest', 'shoulders', 'triceps'],
};
const GROUPS = {
  1: ['full'], 2: ['upper', 'legsCore'], 3: ['chestTri', 'backBiCore', 'legsShoulders'], 4: ['chestTri', 'backBi', 'legs', 'shouldersCore'],
  5: ['chestTri', 'backBi', 'legs', 'shouldersCore', 'upper'], 6: ['chestShouldersTri', 'backBi', 'legsCore', 'chestShouldersTri', 'backBi', 'legsCore'],
  7: ['chestTri', 'backBi', 'legs', 'shouldersCore', 'chest', 'back', 'legs'],
};
const SINGLE = { 4: ['chest', 'back', 'legs', 'shouldersArmsCore'], 5: ['chest', 'back', 'legs', 'shoulders', 'armsCore'], 6: ['chest', 'back', 'legs', 'shoulders', 'arms', 'core'], 7: ['chest', 'back', 'legs', 'shoulders', 'arms', 'core', 'legs'] };

/** Ready-made weeks for a number of days: [{id, label, hint, days: [muscles]}]. The first is the default. */
export function templates(n) {
  const pick = (keys) => keys.map((k) => [...M[k]]);
  const out = [];
  if (n >= 3) out.push({ id: 'groups', label: 'Muscle groups', hint: 'Two or three muscles a day', days: pick(GROUPS[n]) });
  if (SINGLE[n]) out.push({ id: 'single', label: 'One a day', hint: 'One main muscle each day', days: pick(SINGLE[n]) });
  if (n <= 4) out.push({ id: 'full', label: 'Full body', hint: 'Everything, every time', days: pick(Array(n).fill('full')) });
  if (n === 3) out.push({ id: 'chest_legs', label: 'Chest & legs first', hint: '', days: pick(['chestLegs', 'backBi', 'shouldersArmsCore']) });
  if (n >= 2 && n !== 3) out.push({ id: 'upper_legs', label: 'Upper & legs', hint: 'Alternate top and bottom', days: pick(Array.from({ length: n }, (_, i) => (i % 2 ? 'legsCore' : 'upper'))) });
  return out;
}

/** Friendly notes on a week. Advice only. */
export function balance(days) {
  const notes = [];
  const all = new Set(days.flatMap((d) => d.muscles || []));
  const missing = MUSCLES.filter((m) => !all.has(m));
  if (missing.length && missing.length < MUSCLES.length) {
    const g = muscleGroups(missing).map((x) => x.toLowerCase());
    notes.push(`Not in your week: ${g.length > 1 ? `${g.slice(0, -1).join(', ')} and ${g[g.length - 1]}` : g[0]}.`);
  }
  return [...notes, ...inARow(days)];
}

/** The same muscle two days running. */
export function inARow(days) {
  const by = Object.fromEntries(days.map((d) => [d.weekday, d]));
  const runs = {};
  for (let w = 1; w < 7; w++) {
    if (!by[w] || !by[w + 1]) continue;
    const both = (by[w].muscles || []).filter((m) => m !== 'core' && m !== 'calves' && (by[w + 1].muscles || []).includes(m));
    if (both.length) (runs[dayName(both)] ||= []).push(`${WD[w - 1].slice(0, 3)} and ${WD[w].slice(0, 3)}`);
  }
  const [what] = Object.keys(runs);
  return what ? [`${what} two days in a row (${runs[what][0]}). A rest day between helps them grow.`] : [];
}

// ---------- Exercise list edits (each returns a new list) ----------

export const list = {
  add: (xs, ex, goal, settings = {}) => [...xs, { exId: ex.id, muscle: ex.primary, type: ex.type, sets: 3, ...repRest(goal, ex.type, ex.id, settings) }],
  remove: (xs, i) => cleanGroups(xs.filter((_, k) => k !== i)),
  move: (xs, i, dir) => list.moveTo(xs, i, i + dir),
  /** Take the exercise at `from` out and put it back in at `to`. */
  moveTo: (xs, from, to) => {
    const out = [...xs];
    if (from === to || from < 0 || from >= out.length || to < 0 || to >= out.length) return out;
    out.splice(to, 0, ...out.splice(from, 1));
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
  Object.assign(s, { name: day.name, muscles: fresh.muscles, exercises: one.exercises, profileId: day.profileId, minutes: day.minutes });
  return p;
}

