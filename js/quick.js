// Quick workout: one stand-alone session from time, muscles and equipment, or ready made from goals and what's rested. Pure, deterministic.
import { MUSCLES, dayName, findExercise, LEGS } from './data.js';
import { MUSCLE_PRIORITY as PRIORITY, estimateSessionSec, isAvailable, orderSession, repRest } from './engine.js';
import { fillSession } from './fill.js';
import { activeGoals, fromNone, isTestWeek, liftFor, pausedNow } from './goals.js';
import { isWorking } from './stats.js';
import { usesWeight } from './units.js';
import { addDays, weekStart } from './util.js';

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

// ---------- Ready made ----------

const MADE_MINUTES = 15;
/** These start with a big lift, so it's warmed up for. */
const LIFT_WARMUP = 180;
/** Many people can't do one yet. */
const HARD = ['pullup', 'chinup'];
/** Trained on this many days, today included, is too recent to train again. */
const TIRED_DAYS = 2;
const AREAS = [
  ['upper', 'Upper body', ['chest', 'back', 'shoulders']],
  ['legs', 'Legs', ['quads', 'hamstrings', 'glutes']],
  ['push', 'Chest, shoulders & triceps', ['chest', 'shoulders', 'triceps']],
  ['pull', 'Back & biceps', ['back', 'biceps']],
  ['full', 'Full body', ['quads', 'chest', 'back']],
];

/** The day each muscle was last trained directly: {muscle: date}. */
function lastWorked(workouts, library, today) {
  const out = {};
  for (const w of workouts) for (const e of w.date <= today ? w.exercises || [] : []) {
    const m = e.sets?.some(isWorking) && findExercise(e.exId, library)?.primary;
    if (m && !(out[m] >= w.date)) out[m] = w.date;
  }
  return out;
}

/** Three exercises for a goal: its lift, then one for each muscle that helps it most. */
function forGoal(g, { library, equipment, settings, prefs, known, workouts, shuffle }) {
  const can = (e) => !prefs.exclude.includes(e.id) && isAvailable(e, { equipment });
  const lift = liftFor(g, { library, can, settings, workouts });
  const goal = library.find((e) => e.id === g.exId);
  if (!lift) return null;
  const xs = [library.find((e) => e.id === lift.exId)];
  const rank = (e) => (prefs.favourite?.includes(e.id) ? 0 : 4) + (e.type === 'compound' ? 0 : 2) + (known.includes(e.id) ? 0 : 1);
  const others = goal.secondary.filter((m) => m !== goal.primary && m !== 'core').slice(0, 2);
  for (const m of [...others, goal.primary, goal.primary, ...goal.secondary]) {
    if (xs.length > 2) break;
    const mine = library.filter((e) => e.primary === m && can(e) && !xs.includes(e));
    const fresh = mine.filter((e) => !xs.some((x) => x.primary === m && x.pattern === e.pattern));
    const from = (fresh.length ? fresh : mine).map((e, i) => [e, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]);
    if (from.length) xs.push(from[shuffle % from.length][0]);
  }
  const rest = orderSession(xs.slice(1).map((e) => { const rr = repRest('general', e.type, e.id, settings); return { exId: e.id, muscle: e.primary, type: e.type, sets: 3, ...rr, restSec: Math.min(rr.restSec, 45) }; }));
  const heavy = usesWeight(xs[0]);
  const session = { kind: 'lift', name: quickName([...new Set(xs.map((e) => e.primary))]), minutes: MADE_MINUTES, warmupSec: heavy ? LIFT_WARMUP : warmupFor(MADE_MINUTES), warm: heavy, profileId: null, cardio: [], exercises: [lift, ...rest] };
  for (const e of [...rest].reverse()) if (estimateSessionSec(session) > (MADE_MINUTES + 2) * 60) e.sets = 2;
  return session;
}

/** What can't be done yet never fills a gap: a goal still at 0, or a pull-up nobody's seen them do. known: exercises in the plan. */
export function notYet({ goals = [], workouts, known = [] }) {
  const open = activeGoals(goals);
  const seen = new Set([...known, ...open.map((g) => g.exId), ...workouts.flatMap((w) => (w.exercises || []).filter((e) => e.sets?.some(isWorking)).map((e) => e.exId))]);
  return [...open.filter((g) => fromNone(g, workouts)).map((g) => g.exId), ...HARD.filter((id) => !seen.has(id))];
}

/**
 * Quick workouts ready to start: one for each goal, and others for what's rested, so there are always two or more.
 * args: {goals, workouts, library, equipment, settings, prefs, known: exercises in the plan, resting, away, lighter, today, shuffle}
 * Returns [{key, title, goal?, session, tired: {muscles, date}|null, hold: 'test'|'light'|null, fresh}], best first.
 * tired: trained today or yesterday. hold: a goal's test is this week, or the week is a lighter one. Both go last, never away.
 * `extra` on the session keeps it from taking a planned workout's turn (rotation.js).
 */
export function readyMade({ goals = [], workouts, library, equipment, settings = {}, prefs: asked = {}, known = [], resting = [], away = [], lighter = false, today, shuffle = 0 }) {
  const prefs = { ...asked, exclude: [...(asked.exclude || []), ...notYet({ goals, workouts, known })] };
  const last = lastWorked(workouts, library, today);
  const from = addDays(today, 1 - TIRED_DAYS);
  const tiredOf = (ms) => {
    const muscles = ms.filter((m) => last[m] >= from);
    return muscles.length ? { muscles, date: muscles.map((m) => last[m]).sort().pop() } : null;
  };
  const musclesOf = (s) => [...new Set(s.exercises.map((e) => e.muscle))];
  const latest = (x) => musclesOf(x.session).map((m) => last[m] || '').sort().pop();
  /** Longest ago first. */
  const longest = (a, b) => (latest(a) === latest(b) ? 0 : latest(a) < latest(b) ? -1 : 1);
  const done = (key, title, session, more = {}) => ({ key, title, session: { ...session, goal: 'general', extra: true }, tired: tiredOf(musclesOf(session)), hold: null, fresh: false, ...more });

  const mine = activeGoals(goals).filter((g) => pausedNow(g, { resting, away, today }) !== 'resting').flatMap((g) => {
    const s = forGoal(g, { library, equipment, settings, prefs, known, workouts, shuffle });
    return s ? [done(`goal:${g.id}`, null, s, { goal: g, hold: isTestWeek(g, weekStart(today)) ? 'test' : lighter ? 'light' : null })] : [];
  });
  const ready = mine.filter((x) => !x.tired && !x.hold);
  const wait = mine.filter((x) => x.tired || x.hold);
  ready.sort(longest);

  const areas = AREAS.flatMap(([id, title, muscles]) => {
    const { session } = buildQuick({ minutes: MADE_MINUTES, muscles, equipment, library, settings, goal: 'general', shuffle, prefs: { ...prefs, favourite: [...(prefs.favourite || []), ...known] } });
    if (!session) return [];
    const warm = usesWeight(library.find((e) => e.id === session.exercises[0].exId));
    return [done(id, title, { ...session, warm, warmupSec: warm ? LIFT_WARMUP : session.warmupSec, name: `Quick ${title.toLowerCase()}` })];
  });
  const others = [];
  const used = new Set(mine.flatMap((x) => musclesOf(x.session)));
  const shared = (x) => musclesOf(x.session).filter((m) => used.has(m)).length;
  // Without a goal, broad ones come before splitting the upper body.
  const split = (x) => ['push', 'pull'].includes(x.key);
  const next = () => areas.filter((x) => !others.includes(x)).sort((a, b) => (a.tired?.muscles.length || 0) - (b.tired?.muscles.length || 0) || (mine.length ? 0 : split(a) - split(b)) || shared(a) - shared(b) || longest(a, b))[0];
  for (let x = next(); x; x = next()) {
    if (ready.length + others.length >= 2 || (x.tired && mine.length + others.length >= 2)) break;
    others.push(x);
    for (const m of musclesOf(x.session)) used.add(m);
  }
  // Nothing to aim for and nothing tired: a bit of everything is worth offering too.
  const full = areas.find((x) => x.key === 'full');
  if (!mine.length && full && !full.tired && !others.includes(full)) others.push(full);
  if (others[0] && !others[0].tired && latest(others[0])) others[0] = { ...others[0], fresh: true };
  return [...ready, ...others.filter((x) => !x.tired), ...wait, ...others.filter((x) => x.tired)];
}
