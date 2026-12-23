// Plan, progression and deload rules. Pure and DOM-free: callers pass `today` and data in.
import { MUSCLES, findExercise } from './data.js';
import { loadKind, addIncrement, roundDownToIncrement } from './units.js';
import { dateForWeekday, addDays, daysBetween, weekStart as weekOf, clone } from './util.js';
import * as weight from './weight.js';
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

export const GOALS = ['muscle', 'strength', 'general'];
export const FOCI = ['priority', 'maintain', 'minimal'];

export const SPLITS = {
  2: ['full_a', 'full_b'],
  3: ['full_a', 'full_b', 'full_c'],
  4: ['upper_a', 'lower_a', 'upper_b', 'lower_b'],
  5: ['upper', 'lower', 'push', 'pull', 'legs'],
  6: ['push_a', 'pull_a', 'legs_a', 'push_b', 'pull_b', 'legs_b'],
};

export const SPLIT_MUSCLES = {
  full: [...MUSCLES],
  upper: ['chest', 'back', 'shoulders', 'biceps', 'triceps'],
  lower: ['quads', 'hamstrings', 'glutes', 'calves', 'core'],
  push: ['chest', 'shoulders', 'triceps'],
  pull: ['back', 'biceps', 'core'],
  legs: ['quads', 'hamstrings', 'glutes', 'calves', 'core'],
};

export const MAX_SETS_PER_EXERCISE = 4;
export const MAX_SETS_PER_MUSCLE_SESSION = 12;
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

/** Opposing muscle groups that pair well in a superset. */
export const ANTAGONIST = { chest: 'back', back: 'chest', biceps: 'triceps', triceps: 'biceps', quads: 'hamstrings', hamstrings: 'quads', shoulders: 'back', glutes: 'chest', calves: 'core', core: 'calves' };

export const splitType = (key) => key.split('_')[0];
export function splitName(key) {
  const [t, v] = key.split('_');
  const base = t[0].toUpperCase() + t.slice(1);
  return v ? `${base} ${v.toUpperCase()}` : base;
}
export const isLowerDay = (key) => ['lower', 'legs', 'full'].includes(splitType(key));

// ---------- Selection ----------

export function selectSplit(nDays) {
  const s = SPLITS[nDays];
  if (!s) throw new RangeError(`Training days must be 2-6, got ${nDays}`);
  return [...s];
}

export function weeklyTargets(goal, focus) {
  const t = SET_TARGETS[goal];
  if (!t) throw new RangeError(`Unknown goal ${goal}`);
  return Object.fromEntries(MUSCLES.map((m) => [m, { ...t[focus?.[m] || 'maintain'] }]));
}

export function repRest(goal, type, exId, settings = {}) {
  const base = REP_REST[goal]?.[type] || REP_REST.general[type];
  const override = settings.restOverrides?.[exId] ?? settings.restDefaults?.[type] ?? null;
  return { repMin: base.repMin, repMax: base.repMax, restSec: override ?? base.restSec };
}

/** True if the profile has any of the exercise's equipment alternatives. Bodyweight is always available. */
export function isAvailable(ex, profile) {
  const have = new Set([...(profile?.equipment || []), 'bodyweight']);
  if (!ex.equip || !ex.equip.length) return true;
  return ex.equip.some((alt) => alt.every((t) => have.has(t)));
}

export function availableExercises(library, profile) {
  return library.filter((ex) => isAvailable(ex, profile));
}

// ---------- Volume allocation ----------

/**
 * Spread weekly targets over sessions.
 * Returns { perSession: [{muscle: sets}], deficits: {muscle: sets} }.
 */
export function allocateVolume(targets, splitKeys) {
  const perSession = splitKeys.map(() => ({}));
  const deficits = {};
  for (const m of MUSCLES) {
    const total = targets[m]?.max || 0;
    if (!total) continue;
    let apps = splitKeys.map((k, i) => (SPLIT_MUSCLES[splitType(k)].includes(m) ? i : -1)).filter((i) => i >= 0);
    if (!apps.length) { deficits[m] = total; continue; }
    while (apps.length > 1 && total / apps.length < 2) apps = apps.slice(0, -1);
    const n = apps.length;
    const base = Math.floor(total / n);
    const rem = total % n;
    const alloc = apps.map((_, j) => base + (j < rem ? 1 : 0));
    // Cap per session, move overflow to other appearances under the cap.
    let overflow = 0;
    for (let j = 0; j < n; j++) if (alloc[j] > MAX_SETS_PER_MUSCLE_SESSION) { overflow += alloc[j] - MAX_SETS_PER_MUSCLE_SESSION; alloc[j] = MAX_SETS_PER_MUSCLE_SESSION; }
    for (let j = 0; j < n && overflow > 0; j++) {
      const room = MAX_SETS_PER_MUSCLE_SESSION - alloc[j];
      const add = Math.min(room, overflow);
      alloc[j] += add; overflow -= add;
    }
    if (overflow > 0) deficits[m] = overflow;
    apps.forEach((si, j) => { perSession[si][m] = alloc[j]; });
  }
  return { perSession, deficits };
}

export function exerciseCountForSets(sets) {
  if (sets <= 0) return 0;
  const n = sets <= 4 ? 1 : sets <= 8 ? 2 : 3;
  return Math.max(n, Math.ceil(sets / MAX_SETS_PER_EXERCISE));
}

const rotate = (arr, k) => (arr.length ? [...arr.slice(k % arr.length), ...arr.slice(0, k % arr.length)] : arr);

/**
 * Choose exercises for one muscle in one session.
 * candidates: available exercises (any muscle); filtered here by primary muscle.
 * Returns { items: [{exId, muscle, sets, repMin, repMax, restSec}], unfilled }.
 */
export function pickExercises({ muscle, sets, candidates, appearanceIndex = 0, goal, settings = {}, used = new Set(), preferred = [] }) {
  const mine = candidates.filter((e) => e.primary === muscle && !used.has(e.id));
  const compounds = mine.filter((e) => e.type === 'compound');
  const isos = mine.filter((e) => e.type === 'isolation');
  let pool;
  if (goal === 'strength' && compounds.length) pool = [compounds[0], ...rotate(compounds.slice(1), appearanceIndex), ...rotate(isos, appearanceIndex)];
  else if (compounds.length) pool = [...rotate(compounds, appearanceIndex), ...rotate(isos, appearanceIndex)];
  else pool = rotate(isos, appearanceIndex);
  // Preferred (e.g. last week's choices) go first if still available.
  const pref = preferred.map((id) => mine.find((e) => e.id === id)).filter(Boolean);
  pool = [...pref, ...pool.filter((e) => !pref.includes(e))];

  const want = exerciseCountForSets(sets);
  const chosen = [];
  const take = (list, limit, uniquePattern) => {
    for (const ex of list) {
      if (chosen.length >= limit) return;
      if (chosen.includes(ex)) continue;
      if (uniquePattern && chosen.some((c) => c.pattern === ex.pattern)) continue;
      chosen.push(ex);
    }
  };
  // Preferred first, then compounds (varying movement pattern where possible). With 3 exercises
  // and isolations available, the last slot is an isolation.
  take(pref, want, false);
  const poolC = pool.filter((e) => e.type === 'compound');
  const poolI = pool.filter((e) => e.type === 'isolation');
  const compoundSlots = want >= 3 && poolI.length ? want - 1 : want;
  take(poolC, compoundSlots, true);
  take(poolC, compoundSlots, false);
  take(poolI, want, true);
  take(poolI, want, false);
  take(poolC, want, false);
  // Order: compounds first, keep pool order otherwise.
  chosen.sort((a, b) => (a.type === b.type ? pool.indexOf(a) - pool.indexOf(b) : a.type === 'compound' ? -1 : 1));
  if (!chosen.length) return { items: [], unfilled: sets };
  const n = chosen.length;
  const capacity = n * MAX_SETS_PER_EXERCISE;
  const give = Math.min(sets, capacity);
  const base = Math.floor(give / n);
  const rem = give % n;
  const items = chosen.map((ex, j) => ({
    exId: ex.id, muscle, sets: base + (j < rem ? 1 : 0),
    ...repRest(goal, ex.type, ex.id, settings),
  })).filter((it) => it.sets > 0);
  for (const it of items) used.add(it.exId);
  return { items, unfilled: sets - give };
}

// ---------- Time budget ----------

export function estimateSessionSec(session) {
  if (session.kind === 'cardio') return sumCardio(session) * 60;
  const exs = session.exercises || [];
  let t = (session.warmupSec ?? WARMUP_SEC) + exs.length * CHANGEOVER_SEC;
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
  return t + finisherMinutes(session) * 60;
}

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
  const canPair = (e) => !(goal === 'strength' && typeOf(e) === 'compound');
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

export const finisherMinutes = (session) => (session.cardio || []).filter((c) => c.finisher).reduce((a, c) => a + c.minutes, 0);
const sumCardio = (session) => (session.cardio || []).reduce((a, c) => a + c.minutes, 0);

const TIER = { minimal: 0, maintain: 1, priorityAbove: 2, priority: 3 };

/**
 * Remove sets until the session fits its time budget.
 * floors: {muscle: sets} — Priority muscles above their floor are cut before Priority at floor.
 * Returns { session, trimmed: {muscle: n} }.
 */
export function fitTimeBudget(session, focus, floors = {}, { cap = Infinity, offset = 0 } = {}) {
  const s = clone(session);
  const trimmed = {};
  const budget = s.minutes * 60;
  const setsOf = (m) => s.exercises.filter((e) => e.muscle === m).reduce((a, e) => a + e.sets, 0);
  const countOf = (m) => s.exercises.filter((e) => e.muscle === m).length;
  const tierOf = (m) => {
    const f = focus?.[m] || 'maintain';
    if (f !== 'priority') return TIER[f];
    return setsOf(m) > (floors[m] ?? 0) ? TIER.priorityAbove : TIER.priority;
  };
  // Rotating tie-break so different sessions drop different muscles.
  const tie = (m) => (MUSCLES.indexOf(m) + offset) % MUSCLES.length;
  const removeEx = (e) => {
    trimmed[e.muscle] = (trimmed[e.muscle] || 0) + e.sets;
    s.exercises = cleanGroups(s.exercises.filter((x) => x !== e));
  };
  const lastOf = (m) => {
    const exs = s.exercises.filter((e) => e.muscle === m);
    return [...exs].reverse().find((e) => typeOf(e) === 'isolation') || exs[exs.length - 1];
  };
  // 1. Exercise cap: drop whole exercises, preferring muscles that still keep another exercise.
  let guard = 200;
  while (s.exercises.length > cap && guard-- > 0) {
    const muscles = [...new Set(s.exercises.map((e) => e.muscle))];
    muscles.sort((a, b) => tierOf(a) - tierOf(b) || (countOf(b) > 1) - (countOf(a) > 1) || tie(b) - tie(a));
    removeEx(lastOf(muscles[0]));
  }
  // 2. Time: remove sets, never leaving a one-set exercise behind.
  guard = 500;
  while (estimateSessionSec(s) > budget && guard-- > 0) {
    const muscles = [...new Set(s.exercises.filter((e) => e.sets > 0).map((e) => e.muscle))];
    if (!muscles.length) break;
    const minTier = Math.min(...muscles.map(tierOf));
    const inTier = muscles.filter((m) => tierOf(m) === minTier);
    inTier.sort((a, b) => setsOf(b) - setsOf(a) || tie(b) - tie(a));
    const target = lastOf(inTier[0]);
    if (target.sets <= MIN_SETS_PER_EXERCISE) { removeEx(target); continue; }
    target.sets -= 1;
    trimmed[target.muscle] = (trimmed[target.muscle] || 0) + 1;
  }
  return { session: s, trimmed };
}

function typeOf(item) {
  return item.type || (item.repMin <= 6 || item.restSec >= 120 ? 'compound' : 'isolation');
}

const ORDER_RANK = (item) => {
  if (item.muscle === 'core') return 2;
  if (item.muscle === 'calves') return 3;
  return typeOf(item) === 'compound' ? 0 : 1;
};

/** Compounds, then isolations, then core, then calves. Stable. */
export function orderSession(exercises) {
  return exercises.map((e, i) => [e, i]).sort((a, b) => ORDER_RANK(a[0]) - ORDER_RANK(b[0]) || a[1] - b[1]).map((x) => x[0]);
}

// ---------- Week building ----------

/**
 * Build a week plan.
 * args: { weekStart, goal, focus, days:[{weekday, profileId, minutes, startTime}], profiles, library,
 *         settings, previousPlan?, deload?, weightGoal?, activities?, stepCap? }
 */
export function buildWeek(args) {
  const { weekStart, goal, focus, profiles, settings = {}, previousPlan = null, deload = false, supersets = false, prefs = {} } = args;
  const exclude = new Set(prefs.exclude || []);
  const favourites = prefs.favourite || [];
  const library = args.library.filter((e) => !exclude.has(e.id));
  // The user's own plan replaces the generated split, exercises and sets.
  const own = args.routine?.active && args.routine.sessions?.length ? args.routine.sessions.map((d) => sessionFromDay(d, weekStart)) : null;
  if (!own && !args.days) throw new RangeError('A week needs a routine or training days');
  const days = (own ? own.map((s, i) => ({ ...args.routine.sessions[i], date: s.date, own: s })) : [...args.days])
    .map((d) => ({ ...d, date: d.date || dateForWeekday(weekStart, d.weekday) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const splitKeys = own ? days.map((d) => d.own.splitKey) : selectSplit(days.length);
  const targets = weeklyTargets(goal, focus);
  const { perSession, deficits: allocDeficits } = own ? { perSession: [], deficits: {} } : allocateVolume(targets, splitKeys);
  const warnings = [];
  const deficits = { ...allocDeficits };
  const profileById = (id) => profiles.find((p) => p.id === id) || profiles[0];

  // Weight-loss cardio (finishers reduce lifting budgets).
  let cardio = null;
  const wg = args.weightGoal?.active ? args.weightGoal : null;
  if (wg) {
    const weekIndex = weight.weekIndex(wg, weekStart);
    const cardioMin = weight.cardioTarget(wg, weekIndex);
    cardio = weight.allocateCardio({
      cardioMin, weekStart, weekIndex, finishers: wg.finishers,
      liftSessions: days.map((d, i) => ({ date: d.date, minutes: d.minutes, splitKey: splitKeys[i], profileId: d.profileId })),
      cardioDays: (wg.cardioDays || []).map((c) => ({ ...c, date: dateForWeekday(weekStart, c.weekday) }))
        .filter((c) => !days.some((d) => d.date === c.date)),
      profiles, activities: args.activities || [],
    });
    warnings.push(...cardio.warnings);
  }

  const appearances = {};
  const finisherOf = (i) => {
    const fin = cardio?.finishers.find((f) => f.index === i);
    return fin ? [{ activityId: fin.activityId, minutes: fin.minutes, intensity: 'steady', finisher: true }] : [];
  };
  const sessions = days.map((d, i) => {
    if (d.own) return { ...d.own, exercises: d.own.exercises.filter((e) => findExercise(e.exId, args.library)), cardio: finisherOf(i) };
    const key = splitKeys[i];
    const profile = profileById(d.profileId);
    const available = availableExercises(library, profile);
    const prev = previousPlan?.sessions?.find((s) => s.splitKey === key && s.kind !== 'cardio');
    const used = new Set();
    let exercises = [];
    for (const m of MUSCLES) {
      const sets = perSession[i][m];
      if (!sets) continue;
      const appearanceIndex = appearances[m] = (appearances[m] ?? -1) + 1;
      const preferred = [...(prev?.exercises || []).filter((e) => e.muscle === m).map((e) => e.exId), ...favourites];
      const { items, unfilled } = pickExercises({ muscle: m, sets, candidates: available, appearanceIndex, goal, settings, used, preferred });
      if (!items.length) warnings.push(`No ${m} exercise available in ${profile.name}`);
      if (unfilled) deficits[m] = (deficits[m] || 0) + unfilled;
      exercises.push(...items.map((it) => ({ ...it, type: findType(library, it.exId) })));
    }
    const session = {
      id: `s-${weekStart}-${key}`, kind: 'lift', date: d.date, name: splitName(key), splitKey: key,
      profileId: profile.id, minutes: d.minutes, startTime: d.startTime || '18:00', skipped: false,
      exercises,
      cardio: finisherOf(i),
    };
    const floors = priorityFloors(targets, perSession[i], focus);
    session.exercises = orderSession(session.exercises);
    if (supersets) session.exercises = pairSupersets(session.exercises, goal);
    const fitted = fitTimeBudget(session, focus, floors, { cap: maxExercises(d.minutes, supersets), offset: i * 3 });
    for (const [m, n] of Object.entries(fitted.trimmed)) deficits[m] = (deficits[m] || 0) + n;
    fitted.session.exercises = supersets ? cleanGroups(fitted.session.exercises) : orderSession(fitted.session.exercises);
    return fitted.session;
  });
  // Muscles that appear but have no exercises at all: count whole allocation as deficit (already warned).
  if (cardio) sessions.push(...cardio.sessions);
  sessions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'lift' ? -1 : 1));

  let plan = {
    weekStart, goal, focus: { ...focus }, deload: false, supersets, ...(own ? { own: true } : {}),
    days: days.map((d) => ({ date: d.date, weekday: d.weekday, profileId: d.profileId, minutes: d.minutes, startTime: d.startTime })),
    sessions, warnings: [...new Set(warnings)], deficits,
    cardioTargetMin: cardio ? cardio.target : 0,
    stepTarget: wg ? wg.levels.steps : null,
    icsSequence: previousPlan?.weekStart === weekStart ? (previousPlan.icsSequence || 0) + 1 : 0,
  };
  if (deload) plan = applyDeload(plan);
  return plan;
}

function findType(library, id) {
  return library.find((e) => e.id === id)?.type || 'isolation';
}

/** Per-session floor for Priority muscles: allocation scaled by min/max. */
function priorityFloors(targets, alloc, focus) {
  const floors = {};
  for (const [m, sets] of Object.entries(alloc)) {
    if (focus?.[m] === 'priority') floors[m] = Math.round((sets * targets[m].min) / targets[m].max);
  }
  return floors;
}

// ---------- Plan queries and edits ----------

export function plannedSetsByMuscle(plan) {
  const out = Object.fromEntries(MUSCLES.map((m) => [m, 0]));
  for (const s of plan.sessions) {
    if (s.skipped || s.kind === 'cardio') continue;
    for (const e of s.exercises) out[e.muscle] = (out[e.muscle] || 0) + e.sets;
  }
  return out;
}

export function plannedCardioMinutes(plan) {
  let t = 0;
  for (const s of plan.sessions) if (!s.skipped) t += (s.cardio || []).reduce((a, c) => a + c.minutes, 0);
  return t;
}

/** Budget for the lifting part of a session (seconds). */
export const sessionBudgetSec = (s) => s.minutes * 60;

function editSession(plan, sessionId, fn) {
  const p = clone(plan);
  const s = p.sessions.find((x) => x.id === sessionId);
  if (!s) throw new Error(`No session ${sessionId}`);
  fn(s, p);
  return p;
}

export function swapExercise(plan, sessionId, idx, newEx, settings = {}) {
  return editSession(plan, sessionId, (s, p) => {
    const old = s.exercises[idx];
    const rr = repRest(p.goal, newEx.type, newEx.id, settings);
    s.exercises[idx] = { exId: newEx.id, muscle: newEx.primary, type: newEx.type, sets: old.sets, ...rr, ...(old.group ? { group: old.group } : {}) };
    const fitted = fitTimeBudget(s, p.focus, {});
    s.exercises = fitted.session.exercises;
  });
}

export function setSets(plan, sessionId, idx, sets) {
  return editSession(plan, sessionId, (s) => {
    s.exercises[idx].sets = Math.max(0, Math.min(10, sets));
    if (s.exercises[idx].sets === 0) { s.exercises.splice(idx, 1); s.exercises = cleanGroups(s.exercises); }
  });
}

export function removeExercise(plan, sessionId, idx) {
  return editSession(plan, sessionId, (s) => { s.exercises.splice(idx, 1); s.exercises = cleanGroups(s.exercises); });
}

export function addExercise(plan, sessionId, ex, sets = 3, settings = {}) {
  return editSession(plan, sessionId, (s, p) => {
    s.exercises.push({ exId: ex.id, muscle: ex.primary, type: ex.type, sets, ...repRest(p.goal, ex.type, ex.id, settings) });
  });
}

export function moveExercise(plan, sessionId, idx, dir) {
  return editSession(plan, sessionId, (s) => {
    const j = idx + dir;
    if (j < 0 || j >= s.exercises.length) return;
    [s.exercises[idx], s.exercises[j]] = [s.exercises[j], s.exercises[idx]];
  });
}

export function setCardio(plan, sessionId, idx, patch) {
  return editSession(plan, sessionId, (s) => { Object.assign(s.cardio[idx], patch); });
}

/** Move a session to another date. Fails if a session of the same kind already occupies that date. */
export function moveSession(plan, sessionId, newDate) {
  const s = plan.sessions.find((x) => x.id === sessionId);
  const clash = plan.sessions.find((x) => x.id !== sessionId && x.date === newDate && !x.skipped && x.kind === s.kind);
  if (clash) return { ok: false, conflictId: clash.id, plan };
  const p = editSession(plan, sessionId, (x) => { x.date = newDate; });
  p.sessions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'lift' ? -1 : 1));
  return { ok: true, plan: p };
}

/**
 * Skip a session and move its volume to remaining sessions this week (date >= today) that
 * train the same muscles (or, for cardio, to remaining cardio sessions), within budgets and caps.
 */
export function skipSession(plan, sessionId, today) {
  const p = clone(plan);
  const s = p.sessions.find((x) => x.id === sessionId);
  s.skipped = true;
  const moved = {};
  const lost = {};
  const future = p.sessions.filter((x) => x.id !== sessionId && !x.skipped && x.date >= today);
  if (s.kind === 'cardio') {
    let left = s.cardio.reduce((a, c) => a + c.minutes, 0);
    for (const f of future.filter((x) => x.kind === 'cardio')) {
      const room = Math.max(0, (f.maxMinutes || f.minutes) - sumCardio(f));
      const add = Math.min(room, left);
      if (add > 0) { f.cardio[0].minutes += add; f.minutes = sumCardio(f); left -= add; }
    }
    if (left > 0) lost.cardio = left;
    p.deficits = { ...(p.deficits || {}), ...(left > 0 ? { cardio: (p.deficits?.cardio || 0) + left } : {}) };
    return { plan: p, moved, lost };
  }
  const byMuscle = {};
  for (const e of s.exercises) byMuscle[e.muscle] = (byMuscle[e.muscle] || 0) + e.sets;
  for (const [m, n] of Object.entries(byMuscle)) {
    let left = n;
    const targets = future.filter((f) => f.kind !== 'cardio' && f.exercises.some((e) => e.muscle === m));
    let progress = true;
    while (left > 0 && progress) {
      progress = false;
      for (const f of targets) {
        if (left <= 0) break;
        const musSets = f.exercises.filter((e) => e.muscle === m).reduce((a, e) => a + e.sets, 0);
        if (musSets >= MAX_SETS_PER_MUSCLE_SESSION) continue;
        const ex = f.exercises.filter((e) => e.muscle === m && e.sets < MAX_SETS_PER_EXERCISE).sort((a, b) => a.sets - b.sets)[0];
        if (!ex) continue;
        ex.sets += 1;
        if (estimateSessionSec(f) > f.minutes * 60) { ex.sets -= 1; continue; }
        left -= 1; progress = true;
        moved[m] = (moved[m] || 0) + 1;
      }
    }
    if (left > 0) lost[m] = left;
  }
  p.deficits = { ...(p.deficits || {}) };
  for (const [m, n] of Object.entries(lost)) p.deficits[m] = (p.deficits[m] || 0) + n;
  return { plan: p, moved, lost };
}

export function unskipSession(plan, sessionId) {
  return editSession(plan, sessionId, (s) => { s.skipped = false; });
}

/** Same-muscle alternatives available in the profile: same pattern, then listed alternatives, then the rest. */
export function suggestAlternatives(exId, profile, library, prefs = {}) {
  const ex = library.find((e) => e.id === exId) || findExercise(exId);
  if (!ex) return [];
  const exclude = new Set(prefs.exclude || []);
  const fav = new Set(prefs.favourite || []);
  const cands = availableExercises(library, profile).filter((e) => e.primary === ex.primary && e.id !== exId && !exclude.has(e.id));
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
export const MUSCLE_PRIORITY = ['quads', 'back', 'chest', 'hamstrings', 'shoulders', 'glutes', 'core', 'triceps', 'biceps', 'calves'];

/**
 * Shorten one session for a tight day. Keeps focus muscles first, then compound lifts, then the
 * biggest muscles. Shorter rests first, then fewer sets, then fewer exercises. The finisher is dropped.
 */
export function shortenSession(session, minutes, focus = {}) {
  const s = clone(session);
  if (s.kind === 'cardio') {
    for (const c of s.cardio) c.minutes = Math.min(c.minutes, minutes);
    s.minutes = sumCardio(s);
    return s;
  }
  Object.assign(s, { minutes, cardio: [], warmupSec: minutes <= 15 ? 60 : minutes <= 30 ? 120 : WARMUP_SEC });
  const restCap = minutes <= 15 ? 45 : minutes <= 20 ? 60 : minutes <= 30 ? 90 : Infinity;
  for (const e of s.exercises) e.restSec = Math.min(e.restSec, restCap);
  const focusRank = { priority: 0, maintain: 1, minimal: 2 };
  const score = (e) => (focusRank[focus?.[e.muscle]] ?? 1) * 100 + (typeOf(e) === 'compound' ? 0 : 20) + MUSCLE_PRIORITY.indexOf(e.muscle);
  while (estimateSessionSec(s) > minutes * 60) {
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
  for (const s of p.sessions) {
    for (const e of s.exercises || []) e.sets = Math.max(1, Math.round(e.sets * 0.6));
    for (const c of s.cardio || []) c.minutes = Math.max(c.finisher ? 5 : 10, Math.round(c.minutes * 0.6));
    if (s.kind === 'cardio') s.minutes = sumCardio(s);
  }
  if (p.cardioTargetMin) p.cardioTargetMin = Math.round(p.cardioTargetMin * 0.6);
  return p;
}

// ---------- Progression ----------

export const workingSets = (entry) => (entry?.sets || []).filter((s) => s.done && !s.warmup && Number.isFinite(s.reps) && s.reps > 0);

/** History for one exercise: newest first, [{date, workoutId, sets, repMin, repMax, place}] with working sets only. */
export function exerciseHistory(exId, workouts, { before = null, excludeId = null } = {}) {
  const out = [];
  for (const w of workouts) {
    if (excludeId && w.id === excludeId) continue;
    if (before && w.date > before) continue;
    for (const e of w.exercises || []) {
      if (e.exId !== exId || e.test || e.eased) continue; // test days and lighter sessions say nothing about normal sets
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
 * badly before dropping the weight, or one heavy single, doesn't count. Falls back to the heaviest.
 */
export function mainWeight(sets, repMin) {
  const kgs = [...new Set(sets.map((s) => s.kg || 0))].sort((a, b) => b - a);
  const held = (kg) => { const at = sets.filter((s) => (s.kg || 0) === kg); return at.filter((s) => s.reps >= repMin).length >= at.length / 2; };
  return kgs.find(held) ?? kgs[0];
}

/** Four sessions in a row at one weight, always with a set short and no more reps than at the start. */
const STUCK = 4;
export function isStuck(history, repMin) {
  const h = history.slice(0, STUCK);
  if (h.length < STUCK || restsCut(history)) return false;
  const kg = mainWeight(h[0].sets, h[0].repMin ?? repMin);
  const reps = (x) => x.sets.reduce((a, s) => a + s.reps, 0);
  return kg > 0 && h.every((x) => mainWeight(x.sets, x.repMin ?? repMin) === kg && x.sets.some((s) => s.reps < (x.repMin ?? repMin))) && reps(h[0]) <= reps(h[STUCK - 1]);
}

/**
 * Each place remembers its own weights: machines and cables aren't alike, and home dumbbells may stop short.
 * Somewhere new starts from what was lifted elsewhere. Barbells and body weight are the same everywhere.
 */
const PLACE_KINDS = ['machine', 'cable', 'dumbbell', 'kettlebell'];
export function historyAt(history, place, kind) {
  if (!place || !PLACE_KINDS.includes(kind)) return history;
  const here = history.filter((h) => h.place == null || h.place === place);
  return here.length ? here : history;
}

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

/** A weight for a new rep range from what was lifted in the old one, a couple of reps short of the limit. */
function forNewRange(kg, sets, repMin, kind, units) {
  const max = Math.max(...sets.map((s) => kg * (1 + s.reps / 30)));
  const to = Math.min(max / (1 + (repMin + 2) / 30), kg * 1.1);
  return roundDownToIncrement(to, kind, units) || kg;
}

/**
 * Suggest the next weight and reps for an exercise.
 * planned: {sets, repMin, repMax}. Returns null with no history, else {kg, reps[], reason}.
 * today and dates (liftDates) let it ease back in after time off. dates: [] looks at this exercise alone.
 * place is the profile it's done with, and maxKg the heaviest weight there: never suggest more than that.
 */
export function suggestNext(ex, fullHistory, planned, units = 'kg', { deload = false, maxKg = null, today = null, dates = null, place = null } = {}) {
  if (!fullHistory?.length) return null;
  const history = historyAt(fullHistory, place, loadKind(ex));
  const s = nextFrom(ex, history, planned, units, { deload, maxKg, today, dates });
  if (!maxKg || s.kg <= maxKg + 1e-9) return s;
  const lighter = ['deload', 'layoff', 'rusty'].includes(s.reason);
  return { ...s, kg: maxKg, ...(lighter ? {} : { reps: s.reps.map(() => planned.repMax), reason: 'max_weight' }) };
}

function nextFrom(ex, fullHistory, planned, units, { deload, maxKg, today, dates }) {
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
  const last = history[0];
  const kind = loadKind(ex);
  const main = (h) => mainWeight(h.sets, h.repMin ?? repMin);
  let kg = main(last);
  const top = last.sets.filter((s) => (s.kg || 0) === kg);
  const nSets = planned?.sets || last.sets.length;
  // The plan now asks for quite different reps, so last time's weight doesn't fit.
  const newRange = kg > 0 && last.repMin && last.repMax && (last.repMax < repMin || last.repMin > repMax);
  if (newRange) kg = forNewRange(kg, top, repMin, kind, units);
  const lastReps = (i) => (newRange ? repMin : (top[i] ?? top[top.length - 1]).reps);
  const repsArr = (f) => Array.from({ length: nSets }, (_, i) => f(lastReps(i), i));
  const less = (by) => roundDownToIncrement(kg * (1 - by), kind, units);

  if (off) return { kg: less(off.cut), days: off.days, reason: off.reason,
    reps: repsArr((r) => (kg ? Math.max(repMin, Math.min(repMax, r)) : Math.max(1, Math.round(Math.min(repMax, r) * (1 - off.cut))))) };
  if (deload) return { kg: less(0.1), reps: repsArr((r) => Math.min(r, repMax)), reason: 'deload' };
  if (newRange) return { kg, reps: repsArr(() => repMin), reason: 'range' };
  if (kg && isStalled(history, repMin)) return { kg: less(0.1), reps: repsArr(() => repMin), reason: 'stall' };
  if (isStuck(history, repMin)) return { kg: less(0.1), reps: repsArr(() => repMin), reason: 'stuck' };
  const allTop = top.every((s) => s.reps >= repMax);
  const allMin = top.every((s) => s.reps >= repMin);
  // Strength comes back faster than it was built: climb in bigger steps until the old weight.
  const old = before ? main(before) : 0;
  if (allMin && old > kg) {
    const half = roundDownToIncrement(Math.min(kg + (old - kg) / 2, kg * REBUILD_STEP), kind, units);
    return { kg: Math.min(old, Math.max(half, addIncrement(kg, kind, units))), reps: repsArr(() => repMin), reason: 'rebuild' };
  }
  // Effort (reps in reserve), when logged: a set taken to failure holds the weight; every set
  // with 3+ in reserve earns a double step.
  const rirs = top.map((s) => s.rir).filter((r) => Number.isFinite(r));
  const logged = rirs.length === top.length && rirs.length > 0;
  if (allTop) {
    if (logged && Math.min(...rirs) <= 0) return { kg, reps: repsArr((r) => Math.min(r, repMax)), reason: 'top_hard' };
    let next = addIncrement(kg, kind, units);
    if (logged && Math.min(...rirs) >= 3) next = addIncrement(next, kind, units);
    if (maxKg && next > maxKg + 1e-9) {
      if (kg >= maxKg - 1e-9) return { kg, reps: repsArr((r) => r + 1), reason: 'max_weight' };
      next = maxKg;
    }
    if (next === kg) return { kg, reps: repsArr((r) => r + 1), reason: 'reps_only' };
    return { kg: next, reps: repsArr(() => repMin), reason: logged && Math.min(...rirs) >= 3 ? 'increase_easy' : 'increase' };
  }
  if (allMin) return { kg, reps: repsArr((r) => Math.min(repMax, r + 1)), reason: 'reps' };
  // Sets that fell short aim for one more. The rest stay as they were.
  return { kg, reps: repsArr((r) => (r < repMin ? r + 1 : r)), reason: restsCut(history) ? 'short_rest' : 'repeat' };
}

export const REASON_TEXT = {
  increase: 'Add weight: you hit the top of the range',
  reps: 'Same weight, one more rep',
  repeat: 'Same weight: one more rep on the sets that fell short',
  stall: 'Stalled twice: drop 10% and build back up',
  deload: 'Deload week: lighter weight',
  reps_only: 'Top of range: add reps, load or a harder variation',
  top_hard: 'Top of range but at your limit: repeat once more',
  increase_easy: 'Felt easy: a bigger jump this time',
  layoff: 'After a break: start lighter, then build back up',
  rusty: 'A while since this one: start lighter',
  range: 'New rep range: weight changed to suit',
  stuck: 'Stuck here: drop 10% and build back up',
  rebuild: 'Building back up to where you were',
  short_rest: 'Shorter rests cost a few reps at first: repeat this weight',
  test: 'Test day: build up in singles, resting a few minutes. Use safety bars or a spotter',
  test_reps: 'Test day: one all-out set. Stop when your form goes',
  rough: 'Lighter today, because you feel rough',
  max_weight: 'Heaviest weight you have: add reps instead',
};

/** Exercises stalled with their latest session within the last 14 days. */
export function stalledExercises(workouts, today) {
  const ids = new Set();
  for (const w of workouts) for (const e of w.exercises || []) ids.add(e.exId);
  const out = [];
  for (const id of ids) {
    const h = exerciseHistory(id, workouts, { before: today });
    if (h.length && daysBetween(h[0].date, today) <= 14 && isStalled(h, h[0].repMin ?? 0)) out.push(id);
  }
  return out;
}

/** Consecutive calendar weeks with >=1 workout, ending this week or last, after the last deload. */
export function trainingWeekStreak(workouts, today, lastDeloadWeek = null) {
  const weeks = new Set(workouts.filter((w) => w.endedAt || w.durationSec).map((w) => weekOf(w.date)));
  let wk = weekOf(today);
  if (!weeks.has(wk)) wk = addDays(wk, -7);
  let n = 0;
  while (weeks.has(wk) && (!lastDeloadWeek || wk > lastDeloadWeek)) { n++; wk = addDays(wk, -7); }
  return n;
}

/** Deload suggestion or null. */
export function deloadSuggestion(workouts, today, lastDeloadWeek = null) {
  const thisWeek = weekOf(today);
  if (!workouts.some((w) => w.date > addDays(today, -7) && w.date <= today)) return null; // a week off was the rest
  if (lastDeloadWeek && daysBetween(lastDeloadWeek, thisWeek) <= 7) return null;
  const streak = trainingWeekStreak(workouts, today, lastDeloadWeek);
  if (streak >= 6) return { reason: 'weeks', weeks: streak };
  const stalled = stalledExercises(workouts, today);
  if (stalled.length >= 3) return { reason: 'stalls', exIds: stalled };
  return null;
}


// ---------- What would help ----------

/** Sets planned towards targets, counting each muscle only up to its target maximum. */
export function targetCoverage(plan) {
  const t = weeklyTargets(plan.goal, plan.focus);
  const p = plannedSetsByMuscle(plan);
  return MUSCLES.reduce((a, m) => a + Math.min(p[m] || 0, t[m].max), 0);
}

const LENGTHS = [30, 45, 60, 90];

/**
 * Concrete changes that would fit more of the weekly targets, with the sets each adds.
 * args are the buildWeek args used for `plan`. Returns [{id, label, gain}] sorted by gain.
 */
export function whatWouldHelp(args, plan) {
  const base = targetCoverage(plan);
  const out = [];
  const tryVariant = (id, label, over) => {
    try {
      const gain = targetCoverage(buildWeek({ ...args, ...over })) - base;
      if (gain > 0) out.push({ id, label, gain });
    } catch { /* invalid variant */ }
  };
  const used = new Set(args.days.map((d) => d.weekday));
  const cardio = new Set((args.weightGoal?.cardioDays || []).map((c) => c.weekday));
  if (args.days.length < 6) {
    const free = [1, 2, 3, 4, 5, 6, 7].find((w) => !used.has(w) && !cardio.has(w)) || [1, 2, 3, 4, 5, 6, 7].find((w) => !used.has(w));
    const tmpl = args.days[args.days.length - 1];
    if (free) tryVariant('add_day', `Add a ${args.days.length + 1}${['', 'st', 'nd', 'rd'][args.days.length + 1] || 'th'} training day`, { days: [...args.days, { ...tmpl, weekday: free, date: undefined }] });
  }
  const minM = Math.min(...args.days.map((d) => d.minutes));
  const next = LENGTHS.find((l) => l > minM);
  if (next) tryVariant('longer', `${next}-minute sessions`, { days: args.days.map((d) => ({ ...d, minutes: Math.max(d.minutes, next) })) });
  if (!args.supersets) tryVariant('supersets', 'Use supersets', { supersets: true });
  return out.sort((a, b) => b.gain - a.gain);
}
