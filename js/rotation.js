// The rotation: workouts take turns, whatever the day. Pure, DOM-free.
// Whose turn it is comes from history, so nothing is ever missed: a day off only means the same workout is still next.
// routine.sessions is the order. routine.since = {date, at} is when someone last changed that order by hand.
// plans[wk] holds this week's finished workouts, plus one still to do for each workout in the plan. Those have no date.
import { buildWeek } from './engine.js';
import { applyResting } from './away.js';
import { applyGoals, isLightWeek, isTestWeek } from './goals.js';
import { moveToPlace } from './place.js';
import { dayIdOf, setExercises } from './routine.js';
import { isWorking } from './stats.js';
import { goalFor } from './streak.js';
import { clone, weekStart } from './util.js';

const later = (a, b) => (a.date !== b.date ? a.date > b.date : a.at > b.at);

/** The workout in the plan that a finished one belongs to, from its session id. */
const dayOfId = (id) => /^s-\d{4}-\d\d-\d\d-(.+?)(~\d+)?$/.exec(id || '')?.[1] || null;

/** When each workout was last done: {dayId: {date, at}}. */
export function lastDone(st) {
  const known = {};
  for (const p of Object.values(st.plans)) for (const s of p.sessions) if (s.kind !== 'cardio') known[s.id] = dayIdOf(s);
  const out = {};
  for (const w of st.workouts) {
    const id = w.sessionId && (known[w.sessionId] || dayOfId(w.sessionId));
    const x = { date: w.date, at: w.endedAt || 0 };
    if (id && (!out[id] || later(x, out[id]))) out[id] = x;
  }
  return out;
}

/** The plan's workouts, next one first. Each goes to the back once it's done; the rest keep their order. */
export function upNext(routine, last) {
  const { since } = routine;
  const done = (d) => (last[d.id] && !(since && later(since, last[d.id])) ? last[d.id] : null);
  const waiting = routine.sessions.filter((d) => !done(d));
  const had = routine.sessions.filter(done).sort((a, b) => (later(done(a), done(b)) ? 1 : later(done(b), done(a)) ? -1 : 0));
  return [...waiting, ...had];
}

/** Put the workouts in this order from now on. now: {date, at}. Any left out go last. */
export function reorder(routine, ids, now) {
  const rank = (d) => (ids.includes(d.id) ? ids.indexOf(d.id) : ids.length);
  return { ...routine, sessions: [...routine.sessions].sort((a, b) => rank(a) - rank(b)), since: { ...now } };
}

/** Was the next workout picked by hand after the last one was finished? Then it's meant for today. */
export const pickedSince = (routine, last, today) => routine.since?.date === today && Object.values(last).every((x) => later(routine.since, x));

const isDoneIn = (workouts) => { const ids = new Set(workouts.map((w) => w.sessionId).filter(Boolean)); return (s) => ids.has(s.id); };

/** What's still to do in a week's plan. */
export const openSessions = (plan, workouts) => { const done = isDoneIn(workouts); return (plan?.sessions || []).filter((s) => !s.date && s.kind !== 'cardio' && !done(s)); };

/** Changed by hand for next time only. A test is only worth keeping in its own week. */
const own = (s, goals, wk) => (!!s.edited || !!s.usual)
  && s.exercises.every((e) => !e.test || (goals || []).some((g) => g.id === e.test.goalId && isTestWeek(g, wk)));

/** The first plan made this way still has dates. Changes made to a day that hadn't come yet carry over. */
function fromDated(plan, routine, today, done) {
  if (!plan?.edited || plan.adapted || plan.deload) return [];
  const same = (a, b) => JSON.stringify(a.map((e) => [e.exId, e.sets, e.repMin, e.repMax])) === JSON.stringify(b.map((e) => [e.exId, e.sets, e.repMin, e.repMax]));
  return plan.sessions.filter((s) => s.date >= today && s.kind !== 'cardio' && !s.skipped && !s.usual && !s.test && s.exercises.length && !done(s)).flatMap((s) => {
    const d = routine.sessions.find((x) => x.id === dayIdOf(s));
    if (!d || same(d.exercises, s.exercises.map((e) => e.was || e))) return [];
    const { date, startTime, settled, adapted, ...rest } = s;
    return [{ ...rest, dayId: d.id, edited: true }];
  });
}

/**
 * This week's plan as it stands: what's finished, then every workout in turn, next one first.
 * Worked out afresh each time from the weekly plan, so any change to it, a goal, or an exercise being rested just shows.
 * ctx: {goal, focus, supersets, library, profiles, settings, prefs}.
 */
export function planNow(st, today, ctx) {
  const wk = weekStart(today);
  const was = st.plans[wk] || null;
  const done = isDoneIn(st.workouts);
  const running = st.activeWorkout?.sessionId || null;
  const light = isLightWeek(st.liftGoals, wk);
  const deload = light || st.lastDeloadWeek === wk || (!!was?.deload && !was.forGoal);
  const kept = (was?.sessions || []).filter((s) => done(s) || s.id === running);
  // Changes for next time wait as long as it takes, unless they were for a lighter week that's over.
  const from = was || st.plans[Object.keys(st.plans).filter((k) => k < wk).sort().pop()];
  const mine = [...openSessions(from, st.workouts).filter((s) => own(s, st.liftGoals, wk) && s.id !== running && !!from.deload === deload), ...fromDated(was, st.routine, today, done)];
  const used = new Set([...st.workouts.map((w) => w.sessionId), ...kept.map((s) => s.id)]);
  const idFor = (dayId) => { const base = `s-${wk}-${dayId}`; let id = base; for (let n = 2; used.has(id); n++) id = `${base}~${n}`; return id; };

  const live = runningSession(st);
  const order = upNext(st.routine, lastDone(st)).filter((d) => !live || dayIdOf(live) !== d.id);
  const plan = buildWeek({ ...ctx, weekStart: wk, routine: { ...st.routine, sessions: order }, deload });
  const place = { ...ctx, resting: st.resting, deload };
  plan.sessions = plan.sessions.map((s) => {
    const m = mine.find((x) => x.dayId === s.dayId);
    if (!m) return { ...s, id: idFor(s.dayId) };
    // Being somewhere else was for that day only.
    if (m.usual && m.placedOn !== today) {
      const { placedOn, ...back } = moveToPlace(m, m.usual.profileId, [], place).session;
      return back.edited ? back : { ...s, id: m.id };
    }
    return clone(m);
  });
  if (light) plan.forGoal = true;
  const ready = applyGoals(applyResting(plan, st.resting, ctx), st.liftGoals, { library: ctx.library, done: kept });
  return { ...ready, sessions: [...kept, ...testInTime(ready.sessions, st, today)] };
}

/** The planned workout being done right now. It can belong to last week, when it runs past midnight on Sunday. */
export function runningSession(st) {
  const id = st.activeWorkout?.sessionId;
  return (id && Object.values(st.plans).flatMap((p) => p.sessions).find((s) => s.id === id)) || null;
}

/** A goal's test comes forward if it would otherwise fall outside its week. Not once the order has been changed by hand this week. */
function testInTime(sessions, st, today) {
  const wk = weekStart(today);
  const i = sessions.findIndex((s) => s.test);
  if (i < 1 || st.routine.since?.date >= wk) return sessions;
  const trained = new Set(st.workouts.filter((w) => w.date >= wk).map((w) => w.date)).size;
  const left = Math.max(1, goalFor(st.game?.goals, wk) - trained);
  if (i < left) return sessions;
  const out = [...sessions];
  out.splice(left - 1, 0, ...out.splice(i, 1));
  return out;
}

/** Past weeks keep only what was done: anything still to do has moved on to this week. */
export function tidyPast(plans, wk, workouts, running = null) {
  const done = isDoneIn(workouts);
  return Object.fromEntries(Object.entries(plans).map(([k, p]) => (k < wk && p.sessions.some((s) => !s.date && !done(s) && s.id !== running)
    ? [k, { ...p, sessions: p.sessions.filter((s) => s.date || done(s) || s.id === running) }] : [k, p])));
}

/** Use one session's version of a workout every time. */
export function saveSession(routine, session) {
  return { ...routine, sessions: routine.sessions.map((d) => (d.id === dayIdOf(session) ? setExercises(d, clone(session.exercises)) : d)) };
}

/** Days since a workout, or any of its muscles, was last trained: {date, muscles?}. Muscles only when they were worked more recently, elsewhere. */
export function lastTrained(st, session, today, exMuscle, last = lastDone(st)) {
  const mine = last[dayIdOf(session)]?.date || null;
  const muscles = new Set(session.exercises.map((e) => e.muscle));
  const near = {};
  for (const w of st.workouts) {
    if (w.date > today || (mine && w.date <= mine)) continue;
    for (const e of w.exercises || []) {
      const m = exMuscle(e.exId);
      if (muscles.has(m)) (near[w.date] ||= {})[m] = (near[w.date][m] || 0) + (e.sets || []).filter(isWorking).length;
    }
  }
  const hit = Object.keys(near).sort().reverse().find((d) => Object.values(near[d]).some((n) => n >= 3));
  return hit ? { date: hit, muscles: Object.keys(near[hit]).filter((m) => near[hit][m] >= 3) } : { date: mine };
}

/** Sets per muscle in a normal week: the plan's workouts, at this many a week. */
export function weeklySets(routine, perWeek) {
  const out = {};
  for (const d of routine.sessions) for (const e of d.exercises) out[e.muscle] = (out[e.muscle] || 0) + e.sets;
  for (const m of Object.keys(out)) out[m] = Math.round(out[m] * perWeek / routine.sessions.length);
  return out;
}

/** The latest lighter week so far, whether asked for or planned by a goal. */
export function lastLighterWeek(st, wk) {
  const planned = Object.keys(st.plans).filter((k) => k <= wk && st.plans[k].deload).sort().pop() || null;
  return [st.lastDeloadWeek, planned].filter(Boolean).sort().pop() || null;
}
