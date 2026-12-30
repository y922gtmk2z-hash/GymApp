// The plan the user owns: workouts that take turns, in this order. Pure, DOM-free. Whose turn it is: rotation.js.
// routine = { active, sessions: [day], cards: [the order they come round, with rest days], from?, since?, pick? }  (see schedule.js and rotation.js)
// day = { id, name, named?, muscles, profileId, minutes, tuned?, shuffle?,
//         exercises: [{exId, muscle, type, sets, repMin, repMax, restSec, group?}] }
// Made in My workouts (mine.js), it also has the answers it was made from: heft? (how heavy), kit? (the only weights to use), must? (exercises it has to have),
// and own: true when they picked the exercises themselves. One that isn't in the plan is in state.mine, and moves here when it joins.
// named: the user typed the name, so it no longer follows the muscles. tuned: exercises edited by hand, so never refilled.
import { clone, weekday, uid } from './util.js';
import { cleanGroups, placeFor, repRest, applyDeload, maxExercises, orderSession, pairSupersets, estimateSessionSec, REP_REST } from './engine.js';
import { MAIN_MUSCLES, MUSCLES, LEGS, dayName, findExercise, muscleGroups, isTimed, setShares } from './data.js';
import { fillSession } from './fill.js';

/** Made to order: by hand, or from someone's answers. The app changes these last, and only when asked to. */
export const isTheirs = (d) => !!(d.own || d.heft || d.kit?.length);

/** Which workout in the plan a session is: stays the same every time it comes round. Very old ones only have a splitKey. */
export const dayIdOf = (s) => s.dayId || s.splitKey;

export function newDay({ muscles = [], name = dayName(muscles), profileId = 'gym', minutes = 60, exercises = [] } = {}) {
  return { id: 'd_' + uid(), name, muscles: [...muscles], profileId, minutes, exercises: clone(exercises) };
}

function dayFromSession(s) {
  const muscles = s.muscles?.length ? s.muscles : musclesIn(s.exercises);
  return { id: dayIdOf(s), name: s.named ? s.name : dayName(muscles), ...(s.named ? { named: true } : {}), muscles: [...muscles], weekday: weekday(s.date), profileId: s.profileId, minutes: s.minutes, startTime: s.startTime,
    exercises: clone(s.exercises) };
}

/** For upgrading old data: a dated week becomes the plan. */
export function routineFromPlan(plan) {
  return { active: true, sessions: plan.sessions.filter((s) => s.kind === 'lift').map(dayFromSession).sort((a, b) => a.weekday - b.weekday) };
}

export function sessionFromDay(day, weekStart) {
  return { id: `s-${weekStart}-${day.id}`, dayId: day.id, kind: 'lift', name: day.name,
    ...(day.named ? { named: true } : {}), muscles: [...(day.muscles || musclesIn(day.exercises))],
    profileId: day.profileId, minutes: day.minutes, ...(day.kit ? { kit: [...day.kit] } : {}), ...(day.heft ? { heft: day.heft } : {}), ...(day.warmupSec ? { warmupSec: day.warmupSec, warm: !!day.warm } : {}),
    exercises: clone(day.exercises), cardio: [] };
}

/**
 * Workouts named after their muscles can end up with the same name: 'Full body 1', 'Full body 2'. A number stays with its workout until it's not needed.
 * Names someone gave are never touched, though nothing else gets one of those. Changes them in place.
 */
export function nameApart(workouts) {
  const named = new Set(workouts.filter((d) => d.named).map((d) => d.name));
  const by = {};
  for (const d of workouts) if (!d.named && d.muscles?.length) (by[dayName(d.muscles)] ||= []).push(d);
  for (const [name, same] of Object.entries(by)) {
    if (same.length === 1 && !named.has(name)) { same[0].name = name; continue; }
    const of = (d) => { const n = d.name?.startsWith(`${name} `) ? Number(d.name.slice(name.length + 1)) : 0; return Number.isInteger(n) && n > 0 && !named.has(d.name) ? n : 0; };
    const used = new Set();
    const wait = [];
    for (const d of same) { const n = of(d); if (n && !used.has(n)) { used.add(n); d.name = `${name} ${n}`; } else wait.push(d); }
    let n = 1;
    for (const d of wait) { while (used.has(n) || named.has(`${name} ${n}`)) n++; used.add(n); d.name = `${name} ${n}`; }
  }
}

/** A name without its number. */
export const plainName = (name) => name.replace(/ \d+$/, '');

// ---------- Filling days from muscles ----------

export const musclesIn = (exercises) => MUSCLES.filter((m) => (exercises || []).some((e) => e.muscle === m));

/** Most sets a muscle gets in one day: up to 10, fewer when it's trained on several days. */
export const dayCap = (appearances) => (appearances <= 1 ? 10 : Math.max(3, Math.ceil(20 / appearances)));

/**
 * Exercises for one day from its muscles, time and place.
 * others: the plan's other days. ctx: {goal, focus, supersets, library, profiles, settings, prefs, pace}
 */
export function fillDay(day, others, ctx) {
  const profile = placeFor(day, ctx.profiles);
  const load = {};
  for (const d of others) for (const e of d.exercises) for (const [m, share] of Object.entries(setShares(findExercise(e.exId, ctx.library) || { primary: e.muscle }))) load[m] = (load[m] || 0) + e.sets * share;
  const { exercises, warnings, missed = [] } = fillSession({
    ...ctx, minutes: day.minutes, muscles: day.muscles, equipment: profile.equipment, shuffle: day.shuffle || 0,
    load, avoid: others.flatMap((d) => d.exercises.map((e) => e.exId)), slots: maxExercises(day.minutes, ctx.supersets), maxSets: 4,
    capOf: (m) => dayCap(1 + others.filter((d) => d.muscles.includes(m)).length),
  });
  return { day: { ...day, exercises, tuned: false }, warnings, missed };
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
  r.sessions.forEach((d, i) => { if (!d.tuned && !isTheirs(d) && d.muscles?.length) r.sessions[i] = fillDay(d, r.sessions.filter((x) => x !== d), ctx).day; });
  return r;
}

/** Pair or unpair every day's exercises. */
export function setSupersets(routine, on, goal) {
  const r = clone(routine);
  for (const d of r.sessions) if (!d.own) d.exercises = on ? pairSupersets(d.exercises, goal) : d.exercises.map(({ group, ...e }) => e);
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
    const left = Math.max(5 * added.length, day.minutes - Math.round(estimateSessionSec({ exercises: kept }, ctx.pace) / 60));
    exercises = orderSession([...kept, ...fillDay({ ...next, muscles: added, minutes: left + 5 }, others, ctx).day.exercises]);
  }
  return { ...next, exercises };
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

/** Store hand-edited exercises. The day's muscles, and so its name, follow what was added or removed. */
export function setExercises(day, exercises) {
  const before = musclesIn(day.exercises);
  const after = musclesIn(exercises);
  const muscles = MUSCLES.filter((m) => (day.muscles || []).includes(m) ? after.includes(m) || !before.includes(m) : after.includes(m));
  return { ...day, exercises, muscles, tuned: true, name: day.named ? day.name : dayName(muscles) };
}

/** A new goal changes rep ranges and rests, except where they were set by hand. */
export function retarget(routine, from, to, settings = {}, keep = []) {
  if (from === to) return routine;
  const r = clone(routine);
  // One made heavy or light stays that way.
  for (const d of r.sessions) if (!d.heft) for (const e of d.exercises) {
    const was = REP_REST[from]?.[e.type];
    if (!was || keep.includes(e.exId)) continue;
    const now = repRest(to, e.type, e.exId, settings);
    if (e.repMin === was.repMin && e.repMax === was.repMax) Object.assign(e, { repMin: now.repMin, repMax: now.repMax });
    if (e.restSec === repRest(from, e.type, e.exId, settings).restSec) e.restSec = now.restSec;
  }
  return r;
}

/**
 * Change rest times for what's still to come: settings, the plan and workouts changed for next time. Returns {settings, routine, mine, plans}.
 * all: every exercise, replacing rests saved for single ones. exId: that exercise. type: one kind of lift, except where a rest was set by hand.
 */
export function setRest(st, sec, { all = false, exId = null, type = null }) {
  const s = clone({ settings: st.settings, routine: st.routine, mine: st.mine || [], plans: st.plans });
  const set = s.settings;
  const was = set.restDefaults[type];
  if (all) { set.restDefaults = { compound: sec, isolation: sec }; set.restOverrides = {}; }
  else if (exId) set.restOverrides = { ...set.restOverrides, [exId]: sec };
  else set.restDefaults = { ...set.restDefaults, [type]: sec };
  const hit = (e) => all || (exId ? e.exId === exId : e.type === type && e.restSec === was && !set.restOverrides?.[e.exId]);
  const each = (xs) => { for (const e of xs || []) if (hit(e)) e.restSec = sec; };
  for (const d of [...(s.routine?.sessions || []), ...s.mine]) each(d.exercises);
  for (const p of Object.values(s.plans)) for (const x of p.sessions) if (!x.date && !st.workouts.some((w) => w.sessionId === x.id)) each(x.exercises);
  return s;
}

// ---------- Ready-made plans ----------

const M = {
  full: MAIN_MUSCLES, upper: ['chest', 'back', 'shoulders', 'biceps', 'triceps'], legs: LEGS, legsCore: [...LEGS, 'core'],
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

/** A friendly note on what the plan leaves out. Advice only. */
export function balance(days) {
  const all = new Set(days.flatMap((d) => d.muscles || []));
  const missing = MAIN_MUSCLES.filter((m) => !all.has(m));
  if (!missing.length || missing.length === MAIN_MUSCLES.length) return null;
  const g = muscleGroups(missing).map((x) => x.toLowerCase());
  return `Not in your plan: ${g.length > 1 ? `${g.slice(0, -1).join(', ')} and ${g[g.length - 1]}` : g[0]}.`;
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
    const [least, most] = isTimed(n.exId) ? [5, 600] : [1, 50];
    n.repMin = Math.max(least, Math.min(most, n.repMin));
    n.repMax = Math.max(least, Math.min(most, n.repMax));
    if (n.repMin > n.repMax) { if ('repMin' in p) n.repMax = n.repMin; else n.repMin = n.repMax; }
    n.restSec = Math.max(15, Math.min(600, n.restSec));
    return n;
  }),
  pair: (xs, i) => (xs[i + 1] ? cleanGroups(xs.map((e, k) => (k === i || k === i + 1 ? { ...e, group: 'Z' } : e))) : xs),
  unpair: (xs, i) => xs.map((e) => (e.group && e.group === xs[i].group ? (({ group, ...rest }) => rest)(e) : e)),
};
