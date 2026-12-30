// Plan, progression and deload rules. Pure and DOM-free: callers pass `today` and data in.
import { stalledLifts } from './trends.js';
import { MUSCLES, findExercise, needsWork, inSeconds, isMain, isTimed } from './data.js';
import { loadKind, usesWeight, addIncrement, easeWeight, fewerReps, fmtWeight, fromKg, gridOf, isHarder, lighten, nextRung, repsToEarn, toKg } from './units.js';
import { addDays, clamp, daysBetween, weekStart as weekOf, clone } from './util.js';
import { sessionFromDay } from './routine.js';

// ---------- Tables ----------

export const SET_TARGETS = {
  muscle: { priority: { min: 12, max: 14 }, maintain: { min: 8, max: 8 }, minimal: { min: 4, max: 4 } },
  strength: { priority: { min: 10, max: 10 }, maintain: { min: 6, max: 6 }, minimal: { min: 3, max: 3 } },
  general: { priority: { min: 10, max: 10 }, maintain: { min: 7, max: 7 }, minimal: { min: 4, max: 4 } },
};

export const REP_REST = {
  muscle: { compound: { repMin: 6, repMax: 10, restSec: 120 }, isolation: { repMin: 10, repMax: 15, restSec: 75 } },
  strength: { compound: { repMin: 3, repMax: 6, restSec: 180 }, isolation: { repMin: 6, repMax: 10, restSec: 90 } },
  general: { compound: { repMin: 8, repMax: 12, restSec: 90 }, isolation: { repMin: 10, repMax: 15, restSec: 60 } },
};

/** How heavy a workout someone makes is, whatever the plan's style. Each brings its own rests. */
export const HEFT = {
  heavy: { compound: { repMin: 4, repMax: 6, restSec: 180 }, isolation: { repMin: 6, repMax: 10, restSec: 90 } },
  medium: { compound: { repMin: 8, repMax: 12, restSec: 90 }, isolation: { repMin: 8, repMax: 12, restSec: 60 } },
  light: { compound: { repMin: 12, repMax: 20, restSec: 60 }, isolation: { repMin: 12, repMax: 20, restSec: 45 } },
};

/** Holds: seconds, whatever the style. */
export const HOLD = { repMin: 30, repMax: 60 };
/** One step up or down: a rep, or 5 seconds of a hold. */
export const repStep = (exId) => (isTimed(exId) ? 5 : 1);

export const GOALS = ['muscle', 'strength', 'general'];

export const WARMUP_SEC = 300;
export const SEC_PER_SET = 40;
/** Moving between stations and setting up, per exercise. */
export const CHANGEOVER_SEC = 60;
export const MIN_SETS_PER_EXERCISE = 2;

/** Most exercises that make sense in a session of this length (supersets allow two more). */
export function maxExercises(minutes, supersets = false) {
  const base = minutes <= 30 ? 4 : minutes <= 45 ? 6 : minutes <= 60 ? 7 : 9;
  return base + (supersets ? 2 : 0);
}

/** Most sets worth doing in a workout this long. Past this, more adds soreness and little else, most of all for someone coming back. */
export const mostSets = (minutes) => (minutes <= 15 ? 9 : minutes <= 30 ? 12 : minutes <= 45 ? 15 : minutes <= 60 ? 18 : 22);

const onBar = (e) => e.type === 'compound' && loadKind(e) === 'barbell';
const LOWER = ['squat', 'lunge', 'hinge', 'hip_ext'];
/** Pulled from the floor: as hard on the back as a squat, so never on the same day as one. */
export const FLOOR = ['deadlift', 'sumo_dl', 'trap_bar_dl'];
/**
 * Does an exercise go with what's already in a workout? Not a third press or row, nor a fourth lift with a barbell, nor a third for the legs, nor squats and
 * deadlifts together. chosen: exercises from the library.
 */
export function goesWith(ex, chosen) {
  if (ex.type !== 'compound') return chosen.filter((e) => e.primary === ex.primary && e.pattern === ex.pattern).length < 2;
  if (chosen.filter((e) => e.type === 'compound' && e.pattern === ex.pattern).length >= 2) return false;
  if (!onBar(ex)) return true;
  const bars = chosen.filter(onBar);
  if (bars.length >= 3 || (LOWER.includes(ex.pattern) && bars.filter((e) => LOWER.includes(e.pattern)).length >= 2)) return false;
  const clash = (a, b) => FLOOR.includes(a.id) && (b.pattern === 'squat' || FLOOR.includes(b.id));
  return !bars.some((b) => clash(ex, b) || clash(b, ex));
}

/** Opposing muscle groups that pair well in a superset. */
export const ANTAGONIST = { chest: 'back', back: 'chest', biceps: 'triceps', triceps: 'biceps', quads: 'hamstrings', hamstrings: 'quads', shoulders: 'back', glutes: 'chest', calves: 'core', core: 'calves' };

// ---------- Selection ----------

export function weeklyTargets(goal, focus) {
  const t = SET_TARGETS[goal];
  if (!t) throw new RangeError(`Unknown goal ${goal}`);
  // An optional muscle has no target until it's picked, and then it's the usual one.
  const usual = (m) => (needsWork(m, focus) ? { ...t.maintain } : { min: 0, max: 0 });
  return Object.fromEntries(MUSCLES.map((m) => [m, needsWork(m) ? { ...t[focus?.[m] || 'maintain'] } : usual(m)]));
}

export function repRest(goal, type, exId, settings = {}) {
  const base = (HEFT[goal] || REP_REST[goal] || REP_REST.general)[type];
  const ex = findExercise(exId);
  const body = type === 'compound' && ex && !usesWeight(ex);
  const override = settings.restOverrides?.[exId] ?? settings.restDefaults?.[type] ?? null;
  return { repMin: base.repMin, repMax: base.repMax, ...(isTimed(exId) ? HOLD : OWN_REPS[exId] || (body ? BODY : {})), restSec: override ?? base.restSec };
}

/**
 * Reps and rest for an exercise that takes another's place. It gets its own, unless the two would have had the same: then what the old one had stays, as
 * it may have been changed by hand. A rest cut short for a quick workout stays short.
 */
export function swapFor(old, was, ex, goal, settings) {
  const now = repRest(goal, ex.type, ex.id, settings);
  if (!was) return now;
  const then = repRest(goal, was.type, was.id, settings);
  const reps = then.repMin === now.repMin && then.repMax === now.repMax && old.repMin ? { repMin: old.repMin, repMax: old.repMax } : { repMin: now.repMin, repMax: now.repMax };
  return { ...reps, restSec: settings.restOverrides?.[ex.id] ?? (then.restSec === now.restSec ? old.restSec : old.restSec < then.restSec ? Math.min(old.restSec, now.restSec) : now.restSec) };
}

/** Big lifts with nothing but body weight: there's no lighter one to pick, so there's more room in the range, and never heavy sets of 3. */
const BODY = { repMin: 6, repMax: 12 };
/** These only make sense for so many reps, however heavy the workout: a swing is quick, and a get-up is a long way there and back. */
const OWN_REPS = { kb_swing: { repMin: 10, repMax: 20 }, turkish_getup: { repMin: 2, repMax: 5 } };

/** What a workout can be limited to. Racks, benches and pull-up bars only help with these, so they're always there. */
export const KIT = ['barbell', 'dumbbell', 'kettlebell', 'cable', 'machine', 'bands'];
/** Limited to nothing at all. */
export const BARE = 'bodyweight';
/** The place a workout's done at, with only the weights it's limited to. Anything that picks an exercise for one goes by this. */
export function placeFor(w, profiles) {
  const p = profiles.find((x) => x.id === w.profileId) || profiles[0];
  if (!w.kit?.length) return p;
  return { ...p, equipment: w.kit.includes(BARE) ? [BARE] : p.equipment.filter((t) => !KIT.includes(t) || w.kit.includes(t)) };
}
/** The reps and rests a new exercise in it gets: [goal, settings]. How heavy it was asked to be comes before the training style. */
export const styleFor = (w, goal, settings = {}) => (w.heft ? [w.heft, { ...settings, restDefaults: null }] : [goal, settings]);

/** True if the profile has any of the exercise's equipment alternatives. Bodyweight is always available. */
export function isAvailable(ex, profile) {
  const have = new Set([...(profile?.equipment || []), 'bodyweight']);
  if (!ex.equip || !ex.equip.length) return true;
  return ex.equip.some((alt) => alt.every((t) => have.has(t)));
}

export function availableExercises(library, profile) {
  return library.filter((ex) => isAvailable(ex, profile));
}

/** The ones worth suggesting: stand-ins for having no equipment only count for a muscle nothing here trains with a weight. */
export const worthwhile = (list) => list.filter((e) => !e.noKit || !list.some((x) => x.primary === e.primary && usesWeight(x)));

// ---------- Time budget ----------

/** pace: this person's extra seconds per set (paceOf()), or nothing for the standard time. Left out where one plan is only compared with another. */
export function estimateSessionSec(session, pace = 0) {
  if (session.kind === 'cardio') return sumCardio(session) * 60;
  const exs = session.exercises || [];
  let t = (session.warmupSec ?? WARMUP_SEC) + exs.length * CHANGEOVER_SEC + (pace || 0) * setsIn(exs);
  const groups = {};
  for (const e of exs) {
    if (e.group) (groups[e.group] ||= []).push(e);
    else t += e.sets * (SEC_PER_SET + e.restSec);
  }
  // Superset: work every set back to back, rest once per round.
  for (const g of Object.values(groups)) {
    t += g.reduce((a, e) => a + e.sets * SEC_PER_SET, 0);
    t += Math.max(...g.map((e) => e.sets)) * Math.max(...g.map((e) => e.restSec));
  }
  return t;
}

const setsIn = (exs) => exs.reduce((a, e) => a + e.sets, 0);

/** How many workouts to learn someone's pace from, and how many it takes to start. */
const PACE_LAST = 8;
const PACE_MIN = 3;
/**
 * How much longer each set takes this person than the standard time: seconds, less than nothing for someone quick, or null until there's enough to go by.
 * By the set, so it holds for a long workout and a short one, and still does when the rests are changed. The middle one of the last few, so one odd day doesn't move it.
 */
export function paceOf(workouts) {
  const by = [];
  const latest = [...workouts].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.endedAt || 0) - (a.endedAt || 0)));
  for (const w of latest) {
    if (by.length === PACE_LAST) break;
    const exercises = (w.exercises || []).map((e) => ({ ...e, sets: workingSets(e).length })).filter((e) => e.sets);
    const n = setsIn(exercises);
    // Quick ones have a shorter warm-up, and in a handful of sets that's most of the difference.
    if (w.extra || n < 6 || !(w.durationSec > 0) || exercises.some((e) => !(e.restSec >= 0))) continue;
    const took = w.durationSec - sumCardio(w) * 60;
    const usual = estimateSessionSec({ exercises });
    // Far too long is an app left open. Far too short was logged all at once.
    if (took > usual * 2.5 || took < usual * 0.4) continue;
    by.push((took - usual) / n);
  }
  if (by.length < PACE_MIN) return null;
  by.sort((a, b) => a - b);
  const mid = by.length / 2;
  return Math.round(clamp(by.length % 2 ? by[Math.floor(mid)] : (by[mid - 1] + by[mid]) / 2, -30, 150));
}

/** A workout's time in standard seconds: what a trim may leave in it, or its size now when it's already over. */
export const roomSec = (day, pace = 0) => Math.max(estimateSessionSec(day), day.minutes * 60 - (pace || 0) * setsIn(day.exercises));

/** Drop group labels that no longer have two members. */
export function cleanGroups(exercises) {
  const count = {};
  for (const e of exercises) if (e.group) count[e.group] = (count[e.group] || 0) + 1;
  const kept = exercises.map((e) => (e.group && count[e.group] < 2 ? (({ group, ...rest }) => rest)(e) : e));
  // Relabel in order of appearance: A, B, C...
  const map = {};
  let n = 0;
  return kept.map((e) => (e.group ? { ...e, group: (map[e.group] ||= 'ABCDEFGHIJ'[n++]) } : e));
}

/**
 * Pair exercises into supersets: antagonists first, then any two isolations for different muscles.
 * Strength mode never supersets compounds. Pairs are placed next to each other.
 */
export function pairSupersets(exercises, goal) {
  const list = exercises.map((e) => { const { group, ...rest } = e; return rest; });
  const canPair = (e) => !(['strength', 'heavy'].includes(goal) && typeOf(e) === 'compound');
  const paired = new Set();
  const pairs = [];
  const tryPair = (match) => {
    for (let i = 0; i < list.length; i++) {
      if (paired.has(i) || !canPair(list[i])) continue;
      for (let j = i + 1; j < list.length; j++) {
        if (paired.has(j) || !canPair(list[j]) || list[j].muscle === list[i].muscle) continue;
        if (match(list[i], list[j])) { paired.add(i); paired.add(j); pairs.push([i, j]); break; }
      }
    }
  };
  tryPair((a, b) => ANTAGONIST[a.muscle] === b.muscle || ANTAGONIST[b.muscle] === a.muscle);
  tryPair((a, b) => typeOf(a) === 'isolation' && typeOf(b) === 'isolation');
  const letters = 'ABCDEFGHIJ';
  pairs.sort((x, y) => x[0] - y[0]);
  pairs.forEach(([i, j], k) => { list[i].group = letters[k]; list[j].group = letters[k]; });
  // Reorder: partner directly after the first member.
  const out = [];
  const placed = new Set();
  list.forEach((e, i) => {
    if (placed.has(i)) return;
    out.push(e); placed.add(i);
    const pair = pairs.find((p) => p[0] === i);
    if (pair) { out.push(list[pair[1]]); placed.add(pair[1]); }
  });
  return out;
}

const sumCardio = (session) => (session.cardio || []).reduce((a, c) => a + c.minutes, 0);

function typeOf(item) {
  return item.type || (item.repMin <= 6 || item.restSec >= 120 ? 'compound' : 'isolation');
}

const ORDER_RANK = (item) => {
  if (item.muscle === 'core') return 2;
  if (item.muscle === 'calves') return 3;
  if (item.muscle === 'forearms') return 4; // a tired grip spoils everything after it
  return typeOf(item) === 'compound' ? 0 : 1;
};

/** Compounds, then isolations, then core, calves and forearms. Stable. */
export function orderSession(exercises) {
  return exercises.map((e, i) => [e, i]).sort((a, b) => ORDER_RANK(a[0]) - ORDER_RANK(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

// ---------- Week building ----------

/**
 * The plan's workouts as sessions still to do, in the order given and exactly as they were set up.
 * args: { weekStart, goal, focus, library, routine, deload?, supersets? }
 */
export function buildWeek({ weekStart, goal, focus, library, routine, deload = false, supersets = false }) {
  if (!routine?.active || !routine.sessions?.length) throw new RangeError('A week needs a plan');
  const sessions = routine.sessions.map((d) => {
    const s = sessionFromDay(d, weekStart);
    return { ...s, exercises: s.exercises.filter((e) => findExercise(e.exId, library)) };
  });
  const plan = { weekStart, goal, focus: { ...focus }, deload: false, supersets, sessions };
  return deload ? applyDeload(plan) : plan;
}

// ---------- Plan queries and edits ----------

/** Same-muscle alternatives available in the profile: same pattern, then listed alternatives, then the rest. */
export function suggestAlternatives(exId, profile, library, prefs = {}) {
  const ex = library.find((e) => e.id === exId) || findExercise(exId);
  if (!ex) return [];
  const exclude = new Set(prefs.exclude || []);
  const fav = new Set(prefs.favourite || []);
  const cands = worthwhile(availableExercises(library, profile).filter((e) => !exclude.has(e.id))).filter((e) => e.primary === ex.primary && e.id !== exId);
  const rank = (e) => (fav.has(e.id) ? -1 : e.pattern === ex.pattern ? 0 : ex.alternatives?.includes(e.id) ? 1 : 2);
  return cands.map((e, i) => [e, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

/**
 * What to do instead of something that hurts: same muscle, different movement, and nothing already being done.
 * If only the same movement is left, that's returned with `same: true`: never pick one of those for anybody.
 */
export function painAlternatives(exId, profile, library, prefs = {}, used = []) {
  const ex = library.find((e) => e.id === exId) || findExercise(exId);
  const all = suggestAlternatives(exId, profile, library, prefs).filter((e) => !used.includes(e.id));
  const other = all.filter((e) => e.pattern !== ex?.pattern);
  return other.length ? { list: other, same: false } : { list: all, same: true };
}

/** Biggest movers first: when time is short these are kept. */
export const MUSCLE_PRIORITY = ['quads', 'back', 'chest', 'hamstrings', 'shoulders', 'glutes', 'core', 'triceps', 'biceps', 'calves', 'forearms'];

/**
 * Shorten one session for a tight day. Keeps focus muscles first, then compound lifts, then the
 * biggest muscles. Shorter rests first, then fewer sets, then fewer exercises.
 */
export function shortenSession(session, minutes, focus = {}, pace = 0) {
  const s = clone(session);
  Object.assign(s, { minutes, warmupSec: minutes <= 15 ? 60 : minutes <= 30 ? 120 : WARMUP_SEC });
  const restCap = minutes <= 15 ? 45 : minutes <= 20 ? 60 : minutes <= 30 ? 90 : Infinity;
  for (const e of s.exercises) e.restSec = Math.min(e.restSec, restCap);
  const focusRank = { priority: 0, maintain: 1, minimal: 2 };
  const score = (e) => (focusRank[focus?.[e.muscle]] ?? 1) * 100 + (typeOf(e) === 'compound' ? 0 : 20) + MUSCLE_PRIORITY.indexOf(e.muscle);
  while (estimateSessionSec(s, pace) > minutes * 60) {
    const least = [...s.exercises].sort((a, b) => score(b) - score(a));
    const trim = least.find((e) => e.sets > MIN_SETS_PER_EXERCISE);
    if (trim) trim.sets -= 1;
    else if (s.exercises.length > 1) s.exercises = cleanGroups(s.exercises.filter((e) => e !== least[0]));
    else if (s.exercises[0]?.sets > 1) s.exercises[0].sets -= 1;
    else break;
  }
  return s;
}

// ---------- Deload ----------

export function applyDeload(plan) {
  const p = clone(plan);
  p.deload = true;
  for (const s of p.sessions) for (const e of s.exercises) e.sets = Math.max(1, Math.round(e.sets * 0.6));
  return p;
}

// ---------- Progression ----------

export const workingSets = (entry) => (entry?.sets || []).filter((s) => s.done && isMain(s) && Number.isFinite(s.reps) && s.reps > 0);

/** History for one exercise: newest first, [{date, workoutId, sets, repMin, repMax, place}] with working sets only. */
export function exerciseHistory(exId, workouts, { before = null, excludeId = null } = {}) {
  const out = [];
  for (const w of workouts) {
    if (excludeId && w.id === excludeId) continue;
    if (before && w.date > before) continue;
    for (const e of w.exercises || []) {
      if (e.exId !== exId || e.test || e.eased) continue; // test days and lighter sessions say nothing about normal sets
      if (isTimed(exId) && !inSeconds(e)) continue; // reps say nothing about seconds
      const sets = workingSets(e);
      if (sets.length) out.push({ date: w.date, endedAt: w.endedAt || 0, workoutId: w.id, sets, repMin: e.repMin, repMax: e.repMax, restSec: e.restSec, place: w.place ?? null });
    }
  }
  return out.sort((a, b) => (a.date === b.date ? b.endedAt - a.endedAt : a.date < b.date ? 1 : -1));
}

/** Much shorter rests than a session or two ago: fewer reps are expected at first. */
const restsCut = (history) => history.slice(2, 4).some((h) => h.restSec >= (history[0].restSec || Infinity) * 1.5);

/** Two most recent sessions each had at least half their working sets below repMin. */
export function isStalled(history, repMin) {
  if (history.length < 2 || restsCut(history)) return false;
  return history.slice(0, 2).every((h) => {
    const min = h.repMin ?? repMin;
    const below = h.sets.filter((s) => s.reps < min).length;
    return below >= h.sets.length / 2;
  });
}

/**
 * The weight a session was really about: the heaviest one lifted for the reps planned. A set that went
 * badly before dropping the weight, or one heavy single, doesn't count. Falls back to the heaviest. On an assisted machine it's the least help.
 */
export function mainWeight(sets, repMin, kind = null) {
  const kgs = [...new Set(sets.map((s) => s.kg || 0))].sort((a, b) => (kind === 'assisted' ? a - b : b - a));
  const held = (kg) => { const at = sets.filter((s) => (s.kg || 0) === kg); return at.filter((s) => s.reps >= repMin).length >= at.length / 2; };
  return kgs.find(held) ?? kgs[0];
}

/** Four sessions in a row at one weight, always with a set short and no more reps than at the start. */
const STUCK = 4;
export function isStuck(history, repMin, kind = null) {
  const h = history.slice(0, STUCK);
  if (h.length < STUCK || restsCut(history)) return false;
  const kg = mainWeight(h[0].sets, h[0].repMin ?? repMin, kind);
  const reps = (x) => x.sets.reduce((a, s) => a + s.reps, 0);
  return kg > 0 && h.every((x) => mainWeight(x.sets, x.repMin ?? repMin, kind) === kg && x.sets.some((s) => s.reps < (x.repMin ?? repMin))) && reps(h[0]) <= reps(h[STUCK - 1]);
}

/**
 * Each place remembers its own weights: machines and cables aren't alike, and home dumbbells may stop short.
 * Somewhere new starts from what was lifted elsewhere. Barbells and body weight are the same everywhere.
 * planned: with quite different reps last time, it goes by the last one with reps like these, if that isn't long ago. A heavy workout and a light
 * one then each go up on their own, instead of being worked out from the other every time.
 */
const PLACE_KINDS = ['machine', 'assisted', 'cable', 'dumbbell', 'kettlebell'];
export function historyAt(history, place, kind, planned = null, today = null) {
  const mine = place && PLACE_KINDS.includes(kind) ? history.filter((h) => h.place == null || h.place === place) : [];
  const here = mine.length ? mine : history;
  if (!planned || !here.length || likeReps(here[0], planned)) return here;
  const like = here.filter((h) => likeReps(h, planned));
  return like.length && daysBetween(like[0].date, today || here[0].date) < RUSTY_DAYS ? like : here;
}
/** Do two rep ranges ask for much the same? Not when they only touch, like 4 to 6 and 6 to 10. */
export const likeReps = (a, b) => !a.repMin || !a.repMax || !b.repMin || !b.repMax || Math.min(a.repMax, b.repMax) > Math.max(a.repMin, b.repMin)
  || (a.repMin >= b.repMin && a.repMax <= b.repMax) || (b.repMin >= a.repMin && b.repMax <= a.repMax);

// ---------- Time off ----------

/** Days without lifting before weights start lower. */
export const LAYOFF_DAYS = 14;
const REBUILD_DAYS = 42;
const REBUILD_STEP = 1.1; // at most 10% a session on the way back
const layoffCut = (days) => (days >= 56 ? 0.3 : days >= 28 ? 0.2 : 0.1);
/** Days without one exercise, while training others, before it starts lighter. */
export const RUSTY_DAYS = 28;
const rustyCut = (days) => (days >= 56 ? 0.2 : 0.1);

/** Dates of workouts with lifting in them, oldest first. */
export const liftDates = (workouts) => [...new Set(workouts.filter((w) => (w.exercises || []).some((e) => workingSets(e).length)).map((w) => w.date))].sort();

/** Days of training after a break before anyone's asked for more. */
const EASE_IN = 3;
/** Just back from time off, or about to be: a time to build back up, not to push. */
export function easingBack(workouts, today) {
  const dates = liftDates(workouts).filter((d) => d <= today);
  if (!dates.length) return false;
  if (daysBetween(dates[dates.length - 1], today) >= LAYOFF_DAYS) return true;
  const since = dates.findLastIndex((d, i) => i > 0 && daysBetween(dates[i - 1], d) >= LAYOFF_DAYS);
  return since > 0 && dates.length - since < EASE_IN;
}

/** Longest stretch without lifting between two dates. */
function longestGap(dates, from, to) {
  let at = from;
  let max = 0;
  for (const d of [...dates.filter((x) => x > from && x < to), to]) { max = Math.max(max, daysBetween(at, d)); at = d; }
  return max;
}

/** The break between two dates, if there was one: from training altogether, or just from this exercise. */
function breakBetween(dates, from, to) {
  const off = longestGap(dates, from, to);
  if (off >= LAYOFF_DAYS) return { days: off, cut: layoffCut(off), reason: 'layoff' };
  const own = daysBetween(from, to);
  return own >= RUSTY_DAYS ? { days: own, cut: rustyCut(own), reason: 'rusty' } : null;
}

/** What a set says about the weight for repMin reps, a couple of reps short of the limit. */
const fits = (kg, reps, repMin) => (kg * (1 + reps / 30)) / (1 + (repMin + 2) / 30);
/** Up through the weights there are, as far as `to`. */
function climb(kg, to, kind, units, grid) {
  for (let at = kg; ;) { const n = addIncrement(at, kind, units, grid); if (n <= at || n > to + 1e-6) return at; at = n; }
}
/** Only these say what another weight would be like: not help from a machine, a weight added to the body, or a hold. */
const tells = (ex, kind) => !['assisted', 'bodyweight', 'bands'].includes(kind) && !isTimed(ex.id);

/** This many reps past the range is far too light. Reps beyond 20 say little more, and it's never more than a quarter heavier at once. */
const FAR_PAST = 3;
const [MOST_REPS, MOST_UP] = [20, 1.25];
/** Reps far past the range: the weight to go to when that's more than one step up, or null. */
export function tooLight(ex, kg, reps, { repMin, repMax }, units, grid, maxKg = null) {
  const kind = loadKind(ex);
  if (!(kg > 0) || !tells(ex, kind) || reps < repMax + FAR_PAST) return null;
  const to = climb(kg, Math.min(maxKg || Infinity, kg * MOST_UP, fits(kg, Math.min(reps, MOST_REPS), repMin)), kind, units, grid);
  return to > addIncrement(kg, kind, units, grid) + 1e-6 ? to : null;
}

/** Fewer than this is a test of strength, and says little about sets. */
const FEW_REPS = 3;
/**
 * The weights went up or down to find the right one, and the heaviest was too much: what it says about the weight for these reps, or null.
 * kg: mainWeight(). Never more than halfway from there to the heavy one. When nothing was in the range, and most sets were lighter, it's less than kg.
 */
function fromHeavy(ex, sets, kg, held, repMin, kind, units, grid) {
  if (!(kg > 0) || !tells(ex, kind)) return null;
  if (held) {
    const to = climb(kg, Math.max(0, ...sets.filter((s) => s.kg > kg && s.reps >= FEW_REPS).map((s) => Math.min(fits(s.kg, s.reps, repMin), (kg + s.kg) / 2))), kind, units, grid);
    return to > kg ? to : null;
  }
  const at = sets.filter((s) => s.kg === kg);
  if (sets.length - at.length <= at.length) return null;
  const to = fits(kg, Math.max(...at.map((s) => s.reps)), repMin);
  let down = kg;
  while (down > to + 1e-6) { const n = nextRung(down, -1, units, grid); if (n >= down || n < toKg(grid.low, units) - 1e-6) break; down = n; }
  return down < kg ? down : null;
}

/** Sets that were lighter than the main weight when they were meant to be at it, as when working up to it. The weight isn't earned until they're there too. */
export const setsMissing = (sets, kg, planned, kind) => Math.max(0, Math.min(sets.filter((s) => isHarder(kg, s.kg || 0, kind)).length, planned - sets.filter((s) => (s.kg || 0) === kg).length));

/** A weight for a new rep range from what was lifted in the old one, a couple of reps short of the limit. */
function forNewRange(kg, sets, repMin, units, grid) {
  const to = Math.min(Math.max(...sets.map((s) => fits(kg, Math.min(s.reps, MOST_REPS), repMin))), kg * MOST_UP);
  return Math.max(toKg(grid.low, units), toKg(Math.floor(fromKg(to, units) / grid.step + 1e-9) * grid.step, units));
}

/** The first weight for a lift, from what someone said they can do when they set a goal for it: on the easy side, so the first day goes well. best: for one rep. */
export function firstWeight(ex, best, planned, units, { maxKg = null, barKg = undefined, bell = false } = {}) {
  const grid = gridOf(bell ? 'kettlebell' : loadKind(ex), units, [], barKg, ex.id);
  const kg = Math.max(toKg(grid.low, units), toKg(Math.floor(fromKg(best / (1 + planned.repMax / 30), units) / grid.step + 1e-6) * grid.step, units));
  return { kg: maxKg ? Math.min(kg, maxKg) : kg, reps: Array.from({ length: planned.sets || 3 }, () => planned.repMin), reason: 'told', grid };
}

/**
 * Suggest the next weight and reps for an exercise.
 * planned: {sets, repMin, repMax}. Returns null with no history, else {kg, reps[], reason}.
 * today and dates (liftDates) let it ease back in after time off. dates: [] looks at this exercise alone.
 * place is the profile it's done with, and maxKg the heaviest weight there: never suggest more than that. barKg is what the bar weighs.
 * bell: it's done with a kettlebell there, though it could be a dumbbell, so only weights they come in.
 * `earn`: {reps, kg}, when the next weight is a big jump: the reps on every set that get there, so that's said from the start.
 * The result says which weights there are (`grid`, see gridOf()), and `kept` when it's easier by reps because the next weight down is too light.
 */
export function suggestNext(ex, fullHistory, planned, units = 'kg', { deload = false, maxKg = null, today = null, dates = null, place = null, barKg = undefined, bell = false } = {}) {
  if (!fullHistory?.length) return null;
  const history = historyAt(fullHistory, place, loadKind(ex), planned, today);
  const grid = gridOf(bell ? 'kettlebell' : loadKind(ex), units, history.flatMap((h) => h.sets.map((x) => x.kg || 0)), barKg, ex.id);
  const s = nextFrom(ex, history, planned, units, { deload, maxKg, today, dates, grid });
  // Last done with a dumbbell of a weight kettlebells don't come in: the nearest one down.
  if (bell && s.kg) {
    const kg = toKg(Math.max(grid.low, Math.floor(fromKg(s.kg, units) / grid.step + 1e-6) * grid.step), units);
    if (Math.abs(kg - s.kg) > 0.05) Object.assign(s, { kg }, isHarder(kg, mainWeight(history[0].sets, history[0].repMin ?? planned.repMin, loadKind(ex)), loadKind(ex)) ? {} : { reason: 'bell' });
  }
  if (s.kg) s.grid = grid;
  if (isTimed(ex.id)) s.timed = true;
  if (loadKind(ex) === 'assisted') s.help = true;
  if (s.kg && ['reps', 'repeat', 'earn', 'short_rest'].includes(s.reason)) {
    const next = addIncrement(s.kg, loadKind(ex), units, grid);
    const need = repsToEarn(s.kg, next, planned, loadKind(ex));
    if (need > planned.repMax && !(maxKg && next > maxKg + 1e-9)) s.earn = { reps: need, kg: next };
  }
  if (!maxKg || s.kg <= maxKg + 1e-9) return s;
  const lighter = ['deload', 'layoff', 'rusty'].includes(s.reason);
  return { ...s, kg: maxKg, ...(lighter ? {} : { reps: s.reps.map(() => planned.repMax), reason: 'max_weight' }) };
}

function nextFrom(ex, fullHistory, planned, units, { deload, maxKg, today, dates, grid }) {
  let history = fullHistory;
  let before = null; // the last session before a break we're still building back from
  let off = null;
  if (today && dates) {
    off = breakBetween(dates, history[0].date, today);
    const k = off ? -1 : history.findIndex((h, i) => i > 0 && breakBetween(dates, h.date, history[i - 1].date));
    if (k > 0) {
      if (daysBetween(history[k - 1].date, today) <= REBUILD_DAYS) before = history[k];
      history = history.slice(0, k);
    }
  }
  const { repMin, repMax } = planned;
  const step = repStep(ex.id);
  const last = history[0];
  const kind = loadKind(ex);
  const main = (h) => mainWeight(h.sets, h.repMin ?? repMin, kind);
  let kg = main(last);
  const top = last.sets.filter((s) => (s.kg || 0) === kg);
  const nSets = planned?.sets || last.sets.length;
  // The plan now asks for quite different reps, so last time's weight doesn't fit.
  const newRange = kg > 0 && !likeReps(last, planned);
  if (newRange) kg = kind !== 'assisted' ? forNewRange(kg, top, repMin, units, grid) : last.repMax < repMin ? easeWeight(kg, 0.1, kind, units) : kg;
  const lastReps = (i) => (newRange ? repMin : (top[i] ?? top[top.length - 1]).reps);
  const repsArr = (f) => Array.from({ length: nSets }, (_, i) => f(lastReps(i), i));
  const soft = (by) => (kg ? lighten(kg, by, kind, units, grid) : { kg, kept: false });
  // Back a step after falling short. When that's a big one, it starts further up the range.
  const back = () => {
    const to = kg ? easeWeight(kg, 0.1, kind, units, grid) : kg;
    const can = to && to < kg * 0.85 ? Math.floor((kg / to) * (30 + top.reduce((a, s) => a + s.reps, 0) / top.length) - 30) - 2 : repMin;
    return { kg: to, reps: repsArr(() => Math.max(repMin, Math.min(repMax, can))) };
  };

  if (off) { const s = soft(off.cut); return { ...s, days: off.days, reason: off.reason,
    reps: repsArr((r) => (s.kept ? fewerReps(Math.min(repMax, r)) : kg ? Math.max(repMin, Math.min(repMax, r)) : Math.max(step, Math.round((Math.min(repMax, r) * (1 - off.cut)) / step) * step))) }; }
  if (deload) { const s = soft(0.1); return { ...s, reps: repsArr((r) => (s.kept ? fewerReps : (x) => x)(Math.min(r, repMax))), reason: 'deload' }; }
  if (newRange) return { kg, reps: repsArr(() => repMin), reason: 'range' };
  const allTop = top.every((s) => s.reps >= repMax);
  const allMin = top.every((s) => s.reps >= repMin);
  const heavy = fromHeavy(ex, last.sets, kg, top.filter((s) => s.reps >= (last.repMin ?? repMin)).length >= top.length / 2, repMin, kind, units, grid);
  if (heavy) return { kg: heavy, reps: repsArr(() => repMin), reason: 'fit' };
  const lower = kind === 'assisted' || !kg || back().kg < kg; // with nothing lighter there's nowhere to step back to
  // A big jump takes a while to grow into: short of the range at first, but not losing reps, isn't a stall.
  const from = history.map(main).find((x) => x !== kg);
  const count = (h) => h.sets.reduce((a, s) => a + s.reps, 0);
  const settling = kind !== 'assisted' && from && from < kg * 0.87 && main(history[1]) === kg && count(history[0]) >= count(history[1]);
  if (kg && lower && !settling && isStalled(history, repMin)) return { ...back(), reason: 'stall' };
  if (lower && isStuck(history, repMin, kind)) return { ...back(), reason: 'stuck' };
  const least = Math.min(...top.map((s) => s.reps));
  const far = tooLight(ex, kg, least, planned, units, grid, maxKg);
  if (allMin && !far && setsMissing(last.sets, kg, nSets, kind)) {
    const most = repsToEarn(kg, addIncrement(kg, kind, units, grid), planned, kind);
    return { kg, reps: repsArr((r, i) => Math.min(most, top[i] ? r : least)), reason: 'all_sets' };
  }
  // Strength comes back faster than it was built: climb in bigger steps until the old weight.
  const old = before ? main(before) : 0;
  if (allMin && old && kind === 'assisted' && isHarder(old, kg, kind)) return { kg: addIncrement(kg, kind, units), reps: repsArr(() => repMin), reason: 'rebuild' };
  if (allMin && old > kg && kind !== 'assisted') {
    const half = toKg(Math.floor(fromKg(Math.min(kg + (old - kg) / 2, kg * REBUILD_STEP), units) / grid.step + 1e-9) * grid.step, units);
    return { kg: Math.min(old, Math.max(half, addIncrement(kg, kind, units, grid))), reps: repsArr(() => repMin), reason: 'rebuild' };
  }
  if (far) return { kg: far, reps: repsArr(() => repMin), reason: 'jump' };
  if (allTop) {
    let next = addIncrement(kg, kind, units, grid);
    // A big jump, as on small dumbbells, takes a few more reps first.
    const need = maxKg && next > maxKg + 1e-9 ? repMax : repsToEarn(kg, next, planned, kind);
    if (next !== kg && top.some((s) => s.reps < need)) return { kg, reps: repsArr((r) => Math.min(need, r + step)), reason: 'earn' };
    if (maxKg && next > maxKg + 1e-9) {
      if (kg >= maxKg - 1e-9) return { kg, reps: repsArr((r) => r + step), reason: 'max_weight' };
      next = maxKg;
    }
    if (next === kg) return { kg, reps: repsArr((r) => r + step), reason: 'reps_only' };
    return { kg: next, reps: repsArr(() => repMin), reason: 'increase' };
  }
  if (allMin) return { kg, reps: repsArr((r) => Math.min(repMax, r + step)), reason: 'reps' };
  // Sets that fell short aim for one more. The rest stay as they were.
  return { kg, reps: repsArr((r) => (r < repMin ? r + step : r)), reason: restsCut(history) ? 'short_rest' : 'repeat' };
}

export const REASON_TEXT = {
  increase: 'Add weight: you hit the top of the range',
  reps: 'Same weight, one more rep',
  earn: 'Same weight, a few more reps: the next one up is a big jump',
  all_sets: 'You\'ve worked up to this: now do it on every set',
  fit: 'Worked out from your heaviest set last time',
  jump: 'Too easy last time: a bigger step up',
  repeat: 'Same weight: one more rep on the sets that fell short',
  stall: 'Stalled twice: a step lighter, then build back up',
  deload: 'Lighter week: less weight',
  reps_only: 'Top of range: add reps, load or a harder variation',
  layoff: 'After a break: start lighter, then build back up',
  rusty: 'A while since this one: start lighter',
  range: 'New rep range: weight changed to suit',
  told: 'From what you said you can lift',
  bell: 'The nearest kettlebell to what you lift',
  stuck: 'Stuck here: a step lighter, then build back up',
  rebuild: 'Building back up to where you were',
  short_rest: 'Shorter rests cost a few reps at first: repeat this weight',
  test: 'Test day: build up in singles, resting a few minutes. Use safety bars or a spotter',
  test_reps: 'Test day: one all-out set. Stop when your form goes',
  light: 'Light workout: less weight and a set fewer',
  push: 'Pushing: the next weight up, a little early',
  max_weight: 'Heaviest weight you have: add reps instead',
};
/** The same, on a machine that helps: less help is harder. */
const HELP_TEXT = {
  increase: 'Less help: you hit the top of the range',
  reps: 'Same help, one more rep',
  all_sets: 'You\'ve worked down to this: now do it on every set',
  repeat: 'Same help: one more rep on the sets that fell short',
  reps_only: 'Hardly any help left: try one without the machine',
  stall: 'Stalled twice: a step more help, then build back up',
  stuck: 'Stuck here: a step more help, then build back up',
  deload: 'Lighter week: a step more help',
  layoff: 'After a break: more help, then build back up',
  rusty: 'A while since this one: more help to start',
  range: 'New rep range: help changed to suit',
  short_rest: 'Shorter rests cost a few reps at first: same help',
  light: 'Light workout: a step more help',
  push: 'Pushing: less help, a little early',
};
/** The same, for exercises without a weight. */
const REPS_TEXT = {
  reps: 'One more rep than last time',
  repeat: 'One more rep on the sets that fell short',
  reps_only: 'Top of range: one more rep, or a harder variation',
  stuck: 'Stuck here: drop back a little and build up again',
  deload: 'Lighter week: take it easy',
  light: 'Light workout: take it easy',
  layoff: 'After a break: fewer reps, then build back up',
  rusty: 'A while since this one: fewer reps to start',
  short_rest: 'Shorter rests cost a few reps at first: repeat these',
};
/** And for holds. */
const HOLD_TEXT = {
  reps: 'A little longer than last time',
  repeat: 'A little longer on the sets that fell short',
  reps_only: 'Top of range: hold a little longer, or try a harder variation',
  layoff: 'After a break: shorter holds, then build back up',
  rusty: 'A while since this one: shorter holds to start',
  short_rest: 'Shorter rests cost a few seconds at first: repeat these',
};
/** And with one, as in a farmer's hold. */
const HELD_TEXT = {
  reps: 'Same weight, 5 seconds more',
  repeat: 'Same weight: 5 seconds more on the sets that fell short',
  reps_only: 'Top of range: hold a little longer',
  range: 'New times: weight changed to suit',
  short_rest: 'Shorter rests cost a few seconds at first: repeat this weight',
  max_weight: 'Heaviest weight you have: hold for longer instead',
};
/** The same weight on an easier day, because the next one down is far too light. */
const KEPT_TEXT = {
  deload: 'Lighter week: same weight, fewer reps',
  layoff: 'After a break: fewer reps, then build back up',
  rusty: 'A while since this one: fewer reps to start',
  light: 'Light workout: fewer reps and a set less',
};
/** A hold is made easier by holding it for less time. */
export const keptWords = (text, timed) => (timed ? text.replace('fewer reps', 'shorter holds') : text);
/** Why a weight is what it is, in a few words. units: for the next one up, when it takes more reps than the plan asks for. */
export const reasonText = (sug, units = 'kg') => (sug.earn && sug.kg && ['reps', 'earn'].includes(sug.reason) ? `Get ${sug.earn.reps} reps on every set, then ${fmtWeight(sug.earn.kg, units)}` : null) || (sug.kept && KEPT_TEXT[sug.reason] && keptWords(KEPT_TEXT[sug.reason], sug.timed)) || (sug.help && HELP_TEXT[sug.reason]) || (sug.timed && (sug.kg ? HELD_TEXT : HOLD_TEXT)[sug.reason]) || (!sug.kg && REPS_TEXT[sug.reason]) || REASON_TEXT[sug.reason];

/** Consecutive calendar weeks with >=1 workout, ending this week or last, after the last deload. */
export function trainingWeekStreak(workouts, today, lastDeloadWeek = null) {
  const weeks = new Set(workouts.filter((w) => w.endedAt || w.durationSec).map((w) => weekOf(w.date)));
  let wk = weekOf(today);
  if (!weeks.has(wk)) wk = addDays(wk, -7);
  let n = 0;
  while (weeks.has(wk) && (!lastDeloadWeek || wk > lastDeloadWeek)) { n++; wk = addDays(wk, -7); }
  return n;
}

/** Deload suggestion or null. Stuck means what it does everywhere else (stalledLifts()): weeks without a gain, not two bad days. */
export function deloadSuggestion(workouts, today, lastDeloadWeek = null) {
  const thisWeek = weekOf(today);
  if (!workouts.some((w) => w.date > addDays(today, -7) && w.date <= today)) return null; // a week off was the rest
  if (lastDeloadWeek && daysBetween(lastDeloadWeek, thisWeek) <= 7) return null;
  const streak = trainingWeekStreak(workouts, today, lastDeloadWeek);
  if (streak >= 6) return { reason: 'weeks', weeks: streak };
  const stalled = stalledLifts(workouts, today, Infinity);
  if (stalled.length >= 3) return { reason: 'stalls', exIds: stalled.map((t) => t.exId) };
  return null;
}
