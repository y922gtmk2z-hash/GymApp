// The rotation: whose turn it is, whatever the day. Pure, DOM-free.
// The plan is a schedule of workout and rest cards (schedule.js). Where someone is in it comes from history, so nothing is ever
// missed: a day off only means the same workout is still next.
// routine.since = {date, at} is the last time the order was changed by hand. routine.pick = {day, date, at}: one chosen to go first.
// plans[wk] holds this week's finished workouts, plus one still to do for each workout in the plan. Those have no date.
import { buildWeek } from './engine.js';
import { applyResting, isAway, isOff, isRestDay } from './away.js';
import { applyGoals, isLightWeek, isTestWeek } from './goals.js';
import { moveToPlace } from './place.js';
import { dayIdOf, setExercises } from './routine.js';
import { LEGS, findExercise } from './data.js';
import { isWorking } from './stats.js';
import { bring, coming, dayCards, dayOff, inOrder, startCards, train, whereNow } from './schedule.js';
import { goalFor } from './streak.js';
import { addDays, clone, weekStart } from './util.js';

const later = (a, b) => (a.date !== b.date ? a.date > b.date : a.at > b.at);

/** The workout in the plan that a finished one belongs to, from its session id. */
export const dayOfId = (id) => /^s-\d{4}-\d\d-\d\d-(.+?)(~\d+)?$/.exec(id || '')?.[1] || null;

/** The workout in the plan that something else amounts to: one made on the spot, or from an earlier plan. It covers all of the
 * workout's muscles, and they're at least half of what was trained. Null when nothing's close. */
function dayLike(w, st) {
  const groups = (ms) => [...new Set(ms.map((m) => (LEGS.includes(m) ? 'legs' : m)))];
  const got = groups((w.exercises || []).filter((e) => (e.sets || []).some(isWorking)).map((e) => findExercise(e.exId, st.customExercises)?.primary).filter(Boolean));
  const fits = (st.routine?.sessions || []).map((d) => ({ id: d.id, ms: groups(d.muscles || []) }))
    .filter(({ ms }) => ms.length && ms.every((m) => got.includes(m)) && ms.length * 2 >= got.length);
  return fits.sort((a, b) => b.ms.length - a.ms.length)[0]?.id || null;
}

/** The workout in the plan that doing these exercises would count as, or null. */
export function countsAs(st, exIds) {
  const id = dayLike({ exercises: exIds.map((exId) => ({ exId, sets: [{ done: true, reps: 1 }] })) }, st);
  return st.routine?.sessions.find((d) => d.id === id) || null;
}

/** A short one from Quick workout is on top of the plan, so it never takes a planned workout's turn. More exercises added make it a workout like any other. */
const isExtra = (w) => !!w.extra && (w.exercises || []).filter((e) => (e.sets || []).some(isWorking)).length <= 3;

/** Every finished workout that's in the plan: [{id, date, at}]. */
function turns(st) {
  const inPlan = new Set((st.routine?.sessions || []).map((d) => d.id));
  const known = {};
  for (const p of Object.values(st.plans)) for (const s of p.sessions) if (s.kind !== 'cardio') known[s.id] = dayIdOf(s);
  return st.workouts.flatMap((w) => {
    const from = inPlan.has(w.mine) ? w.mine : w.sessionId && (known[w.sessionId] || dayOfId(w.sessionId));
    if (w.part) return []; // stopped early, to do again
    const id = inPlan.has(from) ? from : isExtra(w) ? null : dayLike(w, st);
    return id ? [{ id, date: w.date, at: w.endedAt || 0 }] : [];
  });
}

/** When each workout was last done: {dayId: {date, at}}. */
export function lastDone(st) {
  const out = {};
  for (const { id, ...x } of turns(st)) if (!out[id] || later(x, out[id])) out[id] = x;
  return out;
}

const liftedOn = (st, date) => st.workouts.some((w) => w.date === date && w.exercises?.length);

/** Where someone is in the schedule (schedule.js), or null without a plan. */
export function whereIn(st, today) {
  if (!st.routine?.sessions?.length) return null;
  const days = new Set(st.workouts.filter((w) => w.exercises?.length).map((w) => w.date));
  const s = whereNow(st.routine, today, { turns: turns(st).sort((a, b) => (later(a, b) ? 1 : -1)), lifted: (d) => days.has(d), off: (d) => isOff(st.away, d),
    early: (d, at) => st.workouts.some((w) => w.date === d && w.exercises?.length && (w.endedAt || 0) <= at) });
  return s && isPicked(st) ? bring(s, st.routine.pick.day) : s;
}

/** The rest day the schedule has now: its date, today or tomorrow, or null. */
export function restDay(st, today) {
  const s = whereIn(st, today);
  return !s?.cards[s.i].rest ? null : liftedOn(st, today) ? addDays(today, 1) : today;
}

/** Is today, or tomorrow, a rest day? 'chosen' by hand, 'due' in the schedule, or null. */
export function restOn(st, date, today) {
  if (isRestDay(st.away, date) && !liftedOn(st, date)) return 'chosen';
  const due = restDay(st, today);
  if (due === date) return 'due';
  // Two in a row: resting today, and tomorrow as well.
  return due === today && date === addDays(today, 1) && coming(whereIn(st, today), 2)[1].rest ? 'due' : null;
}

/** The rest days in a list of dates: those chosen, and those in the schedule, as each day saw it. Nothing past tomorrow is due yet. */
export function restDays(st, dates, today) {
  const { from } = st.routine || {};
  const due = (d) => (d > today ? d === addDays(today, 1) && !!restOn(st, d, today) : from && d < from.date ? !!from.rested?.includes(d)
    : !!restOn({ ...st, workouts: st.workouts.filter((w) => w.date <= d) }, d, d));
  return dates.filter((d) => !st.workouts.some((w) => w.date === d) && (isOff(st.away, d) || due(d)));
}

const isPicked = (st) => {
  const { pick } = st.routine;
  return !!pick && st.routine.sessions.some((d) => d.id === pick.day) && !turns(st).some((t) => t.id === pick.day && later(t, pick));
};

/** The plan's workouts, each once, next one first. */
export function upNext(st, today) {
  const s = whereIn(st, today);
  if (!s) return [];
  const ids = [...coming(s, 2 * s.cards.length).filter((c) => c.day).map((c) => c.day), ...st.routine.sessions.map((d) => d.id)];
  return [...new Set(ids)].map((id) => st.routine.sessions.find((d) => d.id === id));
}

/** The cards after `main` (a workout's id, or null), leaving out today's rest. A rest chosen for today or tomorrow counts as the next one. */
export function cardsAfter(st, today, main = null, n = 4) {
  const s = whereIn(st, today);
  if (!s) return [];
  if (!liftedOn(st, today) && !main && (s.cards[s.i].rest || isOff(st.away, today))) dayOff(s, isOff(st.away, today));
  if (main) train(s, main);
  const off = isRestDay(st.away, addDays(today, 1)) && !liftedOn(st, addDays(today, 1));
  if (off) dayOff(s, true);
  return [...(off ? [{ id: 'chosen', rest: true }] : []), ...coming(s, n)].slice(0, n);
}

/**
 * The days ahead from today, if every workout is done on its day: [{date, done} | {date, day} | {date, rest: true} | {date, away: true}].
 * Only a guess at dates, so never stored: a day missed moves the rest along. It goes by the same steps as whereNow(). main: today's workout, when it's been started or picked.
 */
export function daysAhead(st, today, n, main = null) {
  const s = whereIn(st, today);
  if (!s) return [];
  return Array.from({ length: n }, (_, k) => {
    const date = addDays(today, k);
    const done = liftedOn(st, date);
    const day = !k && main ? main : done || isOff(st.away, date) || s.cards[s.i].rest ? null : s.cards[s.i].day;
    if (day) train(s, day);
    if (done) return { date, done };
    if (day) return { date, day };
    dayOff(s, isOff(st.away, date));
    return isAway(st.away, date) ? { date, away: true } : { date, rest: true };
  });
}

/** What was done today isn't next again until it comes round. */
function doneLast(st, sessions, cards, date) {
  const today = new Set(turns({ ...st, routine: { ...st.routine, sessions } }).filter((t) => t.date === date).map((t) => t.id));
  const list = [...cards];
  if (list.some((c) => c.day && !today.has(c.day))) while (today.has(list[0].day)) list.push(list.shift());
  return list;
}
/** Rest days earlier this week, which only the order until now can tell. */
const restedSoFar = (st, date) => (st.routine?.sessions?.length ? restDays(st, Array.from({ length: 7 }, (_, i) => addDays(weekStart(date), i)).filter((d) => d < date), date) : []);

/** Change the schedule: the first card is next. Workouts without a card leave the plan. moved: a card put somewhere by hand comes round there, even if it was already done. now: {date, at}. */
export function arrange(st, cards, now, { sessions = st.routine.sessions, moved = null } = {}) {
  const { pick, ...routine } = st.routine;
  const list = doneLast(st, sessions, cards, now.date);
  const had = whereIn(st, now.date)?.had || new Set();
  const at = (d) => list.findIndex((c) => c.day === d.id);
  return { ...routine, cards: list, sessions: sessions.filter((d) => at(d) >= 0).sort((a, b) => at(a) - at(b)), since: { ...now },
    from: { ...now, had: list.filter((c) => c.id !== moved && had.has(c.id)).map((c) => c.id), rested: restedSoFar(st, now.date) } };
}

/** A new plan: every workout, then a rest day. */
export const newPlan = (st, sessions, now) => ({ active: true, sessions, cards: doneLast(st, sessions, startCards(sessions), now.date), since: { ...now }, from: { ...now, had: [], rested: restedSoFar(st, now.date) } });

/** The cards as they stand, next one first. */
export const cardsNow = (st, today) => { const s = whereIn(st, today); return s ? inOrder(s) : []; };

/** Was the next workout picked in Something else, with nothing lifted since? Then it's meant for today. */
export const pickedSince = ({ routine, workouts }, today) => routine.pick?.date === today && routine.sessions.some((d) => d.id === routine.pick.day)
  && workouts.every((w) => w.date !== today || !w.exercises?.length || (w.endedAt || 0) < routine.pick.at);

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

/** For a workout that was done but never logged: the plan's workouts, whose turn it was that day first. */
export function whoseTurn(st, date) {
  return upNext({ ...st, workouts: st.workouts.filter((w) => w.date < date), routine: { ...st.routine, pick: undefined } }, date);
}

/** An id for one of those, so it counts as that workout. Never the one that's been changed for next time. */
export function pastId(st, dayId, date) {
  const base = `s-${weekStart(date)}-${dayId}`;
  const used = new Set([...st.workouts.map((w) => w.sessionId), ...Object.values(st.plans).flatMap((p) => p.sessions).filter((s) => s.edited || s.usual || s.test).map((s) => s.id)]);
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}~${n}`;
  return id;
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
  const plan = buildWeek({ ...ctx, weekStart: wk, routine: { ...st.routine, sessions: upNext(st, today) }, deload });
  const place = { ...ctx, resting: st.resting, deload };
  plan.sessions = plan.sessions.filter((s) => !live || dayIdOf(live) !== s.dayId).map((s) => {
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
  if (i < 1 || st.routine.since?.date >= wk || isPicked(st)) return sessions;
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
  const days = dayCards(routine);
  for (const d of days) for (const e of d.exercises) out[e.muscle] = (out[e.muscle] || 0) + e.sets;
  for (const m of Object.keys(out)) out[m] = Math.round(out[m] * perWeek / days.length);
  return out;
}

/** The latest lighter week so far, whether asked for or planned by a goal. */
export function lastLighterWeek(st, wk) {
  const planned = Object.keys(st.plans).filter((k) => k <= wk && st.plans[k].deload).sort().pop() || null;
  return [st.lastDeloadWeek, planned].filter(Boolean).sort().pop() || null;
}
