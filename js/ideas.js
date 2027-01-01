// Other exercises for a workout in the plan: a shuffle, and a couple worth a try with the reason. Pure and deterministic.
// Neither ever touches an exercise in `keep`: lifts with a goal, and changes being tried out.
import { availableExercises, estimateSessionSec, exerciseHistory, maxExercises, placeFor, worthwhile } from './engine.js';
import { dayCap, list as L } from './routine.js';
import { LIBRARY, MUSCLE_LABEL, findExercise } from './data.js';
import { isWorking } from './stats.js';
import { usesWeight } from './units.js';
import { buildWith, nearLifts } from './ready.js';
import { activeGoals, fromNone, notYet } from './goals.js';
import { activeTrial } from './trends.js';
import { daysBetween } from './util.js';

/** Exercises to keep quiet about: kit many gyms don't have, or a hard move, until it's been done, or is in the plan, one of their own workouts, a goal or a favourite. And what can't be done yet (notYet()). */
export function quietIds({ workouts = [], routine = null, mine = [], liftGoals = [], exercisePrefs = {} }) {
  const chosen = [...(exercisePrefs.favourite || []), ...[...(routine?.sessions || []), ...mine].flatMap((d) => d.exercises.map((e) => e.exId))];
  const known = new Set([...chosen, ...activeGoals(liftGoals).map((g) => g.exId),
    ...workouts.flatMap((w) => (w.exercises || []).filter((e) => (e.sets || []).some(isWorking)).map((e) => e.exId))]);
  return [...new Set([...LIBRARY.filter((e) => e.seldom && !known.has(e.id)).map((e) => e.id), ...notYet({ goals: liftGoals, workouts, known: chosen })])];
}

/** After "Not now". */
export const IDEAS_QUIET = 28;
/** Done this often, over this many days, is long enough to fancy a change. */
const OFTEN = 8, LONG = 56;
/** Before this many days of training, everything's still new. */
const SETTLE = 21;

/** Each movement in plain words: 'works your back by rowing'. */
export const MOVES = {
  h_push: 'pressing', v_push: 'pressing overhead', h_pull: 'rowing', v_pull: 'pulling down', squat: 'squatting', hinge: 'bending at the hips', lunge: 'using one leg at a time',
  hip_ext: 'pushing your hips up', knee_flex: 'bending your knees', knee_ext: 'straightening your knees', elbow_flex: 'curling', elbow_ext: 'straightening your arms',
  lateral: 'lifting your arms out to the side', rear_delt: 'pulling your arms back', fly: 'bringing your arms together', calf: 'going up on your toes',
  core_flex: 'curling up', core_anti: 'keeping your body still', hip_abd: 'pushing your legs apart', wrist: 'bending your wrists', grip: 'gripping', shrug: 'lifting your shoulders',
};

/** Exercises not to change for someone: what their goals are built on, and whatever's being tried out. */
export function keepIds(st, library) {
  const out = new Set();
  for (const g of activeGoals(st.liftGoals)) {
    out.add(g.exId);
    const ex = library.find((e) => e.id === g.exId);
    if (ex && fromNone(g, st.workouts)) for (const id of [buildWith(ex, library, () => true)?.id, ...nearLifts(ex.id)]) if (id) out.add(id);
  }
  const t = activeTrial(st.coach);
  for (const id of [...(t?.watch || []), ...(t?.undo || []).flatMap((e) => [e.exId, e.to, e.item?.exId])]) if (id) out.add(id);
  return [...out];
}

const setting = (day, { library, profiles, prefs = {} }) => {
  const profile = placeFor(day, profiles);
  const no = new Set(prefs.exclude || []);
  return { profile, pool: worthwhile(availableExercises(library, profile).filter((e) => !no.has(e.id))), byId: (id) => library.find((e) => e.id === id) || findExercise(id) };
};
const idsIn = (days) => new Set(days.flatMap((d) => d.exercises.map((e) => e.exId)));
const losesWeight = (from, to, profile) => usesWeight(from, profile.equipment) && !usesWeight(to, profile.equipment);
/** 0 for the same kind of lift, still with a weight if this one has it. */
const step = (from, to, profile) => (to.type === from.type ? 0 : 2) + (losesWeight(from, to, profile) ? 1 : 0);

/**
 * A different exercise for the same muscle in every place. Sets, order and supersets stay as they are.
 * seen: ids already shown, so shuffling again brings up others first. A lift never becomes a push-up for want of kit: it stays.
 * Returns { exercises, changed, stuck }. stuck: how many had nothing else to change to.
 */
export function shuffleDay(day, others, ctx, { keep = [], seen = [] } = {}) {
  const { profile, pool, byId } = setting(day, ctx);
  const now = idsIn([day]);
  const elsewhere = idsIn(others);
  let exercises = day.exercises;
  let changed = 0, stuck = 0;
  day.exercises.forEach((e, i) => {
    const from = byId(e.exId);
    if (!from || keep.includes(e.exId)) return;
    const mine = pool.filter((x) => x.primary === from.primary);
    const at = mine.findIndex((x) => x.id === e.exId);
    const taken = exercises.map((x) => x.exId);
    const same = exercises.filter((x, k) => k !== i && (k < i || keep.includes(x.exId))).map((x) => byId(x.exId)?.pattern);
    const score = (x) => (x.type === from.type ? 0 : 16) + (losesWeight(from, x, profile) ? 3 : 0) + (seen.includes(x.id) ? 4 : 0) + (elsewhere.has(x.id) ? 2 : 0) + (same.includes(x.pattern) ? 1 : 0);
    const far = (x) => (mine.indexOf(x) - at + mine.length) % mine.length;
    const [to] = mine.filter((x) => !now.has(x.id) && !taken.includes(x.id) && !(losesWeight(from, x, profile) && (from.type === 'compound' || x.type === 'compound'))).sort((a, b) => score(a) - score(b) || far(a) - far(b));
    if (!to) { stuck++; return; }
    exercises = L.swap(exercises, i, to, ctx.goal, ctx.settings);
    changed++;
  });
  return { exercises, changed, stuck };
}

/**
 * Up to `max` exercises worth a try in this workout: [{exId, instead, why}]. instead: the one it replaces, or null to add it.
 * In order: a movement the whole plan lacks, a favourite that's not in it, a change from something done for months, something never tried.
 * turn: a number that changes now and then, so what's shown isn't always the same.
 */
export function exerciseIdeas(day, others, ctx, { workouts = [], keep = [], turn = 0, max = 2 } = {}) {
  const { profile, pool, byId } = setting(day, ctx);
  const planned = idsIn([day, ...others]);
  const moves = new Set([...planned].map((id) => byId(id)?.pattern));
  const fav = new Set(ctx.prefs?.favourite || []);
  const fresh = pool.filter((e) => !planned.has(e.id));
  const mine = day.exercises.map((e) => byId(e.exId)).filter(Boolean);
  const free = mine.filter((e) => !keep.includes(e.id));
  const muscles = [...new Set(mine.map((e) => e.primary))];
  const setsOf = (m) => day.exercises.reduce((a, e) => a + (e.muscle === m ? e.sets : 0), 0);
  const room = (ex) => day.exercises.length < maxExercises(day.minutes, ctx.supersets) && setsOf(ex.primary) + 3 <= dayCap(1 + others.filter((d) => d.muscles?.includes(ex.primary)).length)
    && estimateSessionSec({ exercises: addTo(day.exercises, ex, ctx) }, ctx.pace) <= day.minutes * 60;
  const out = [];
  const say = (ex, instead, why) => {
    if (ex && out.length < max && !out.some((x) => x.exId === ex.id || (instead && x.instead === instead.id) || byId(x.exId).primary === ex.primary)) out.push({ exId: ex.id, instead: instead?.id || null, why });
  };
  const best = (xs, like) => [...xs].sort((a, b) => fav.has(b.id) - fav.has(a.id) || (like ? step(like, a, profile) - step(like, b, profile) : usesWeight(b, profile.equipment) - usesWeight(a, profile.equipment)))[0];

  for (const m of muscles) for (const p of new Set(fresh.filter((e) => e.primary === m).map((e) => e.pattern))) {
    if (moves.has(p) || !MOVES[p]) continue;
    const ex = best(fresh.filter((e) => e.primary === m && e.pattern === p));
    const twice = free.filter((e) => e.primary === m && mine.filter((x) => x.primary === m && x.pattern === e.pattern).length > 1).pop();
    if (twice || room(ex)) say(ex, twice, `Works your ${MUSCLE_LABEL[m].toLowerCase()} by ${MOVES[p]}. Nothing in your plan does yet.`);
  }
  for (const ex of fresh.filter((e) => fav.has(e.id) && muscles.includes(e.primary))) {
    const from = free.filter((e) => e.primary === ex.primary).sort((a, b) => (a.pattern === ex.pattern ? 0 : 1) - (b.pattern === ex.pattern ? 0 : 1) || step(a, ex, profile) - step(b, ex, profile))[0];
    if (from || room(ex)) say(ex, from, 'One of your favourites, and not in your plan.');
  }
  // Big lifts are where progress shows, so only smaller ones are offered a change for its own sake.
  const small = free.filter((e) => e.type === 'isolation');
  const like = (from) => fresh.filter((e) => e.primary === from.primary && step(from, e, profile) === 0);
  const done = new Set(workouts.flatMap((w) => (w.exercises || []).map((e) => e.exId)));
  for (const from of small) {
    const h = exerciseHistory(from.id, workouts);
    if (h.length >= OFTEN && daysBetween(h[h.length - 1].date, h[0].date) >= LONG) say(best(like(from), from), from, `You've done that ${h.length} times.`);
  }
  // Nothing's been done for long enough to want a change in the first weeks.
  const dates = workouts.map((w) => w.date).sort();
  const settled = dates.length > 0 && daysBetween(dates[0], dates[dates.length - 1]) >= SETTLE;
  const untried = !settled ? [] : small.flatMap((from) => like(from).filter((e) => !done.has(e.id)).map((e) => [e, from]));
  untried.forEach((_, i) => { const [ex, from] = untried[(i + turn) % untried.length]; say(ex, from, 'You haven\'t done this one before.'); });
  return out;
}

/** Add an exercise after the others for its muscle, never in the middle of a superset. */
export function addTo(exercises, ex, { goal, settings }) {
  let at = exercises.map((e) => e.muscle).lastIndexOf(ex.primary);
  if (at < 0) at = exercises.length - 1;
  while (exercises[at]?.group && exercises[at + 1]?.group === exercises[at].group) at++;
  const added = L.add(exercises, ex, goal, settings);
  return [...added.slice(0, at + 1), added[added.length - 1], ...added.slice(at + 1, -1)];
}
