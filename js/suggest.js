// One more workout for a plan: what it's short of, or what a goal needs. Only ever offered. Pure and deterministic.
import { LEGS, MUSCLES } from './data.js';
import { weeklyTargets, placeFor, isAvailable } from './engine.js';
import { cardsWith, goalsOf, liftIn, perWeek, problems, timesOn, typical, weekSets } from './balance.js';
import { cardsOf, mostDays } from './schedule.js';
import { fillDay, newDay, list as L } from './routine.js';
import { goalFor } from './streak.js';
import { weekStart } from './util.js';

const AREAS = [LEGS, ['chest', 'shoulders', 'triceps'], ['back', 'biceps']];
const ALL = [...AREAS.flat(), 'core'];
/** Fewer sets short than this isn't worth naming. */
const NAMED = 2;
/** Nobody needs a whole workout for the sake of these. */
const SMALL = ['calves', 'core', 'forearms'];
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const setsOf = (xs) => sum(xs, (e) => e.sets);

/**
 * A workout that gives the plan what it's missing: {day, why}. why: {type, muscles, goal?}. type: 'start' when there's no plan yet, 'goal' when a goal's
 * lift isn't in it, 'short' for muscles under their weekly target (muscles), or 'more' when nothing much is missing. turn: how many ideas have been turned down.
 * args are the coach's: planCtx(st) with st and today, and `known` as in fill.js.
 */
export function suggestWorkout(args, turn = 0) {
  const { st, today, library, goal, focus, profiles } = args;
  const ctx = { ...args, prefs: args.prefs || {}, workouts: st.workouts };
  const routine = st.routine?.active && st.routine.sessions.length ? st.routine : null;
  const sessions = routine?.sessions || [];
  const like = sessions[0] || { profileId: args.profileId || profiles[0].id, minutes: args.minutes || 45 };
  const cards = routine ? cardsOf(routine) : [];
  const work = cards.filter((c) => c.day).length;
  const need = weeklyTargets(goal, focus);
  // With one more to share the week, the others come round less often.
  const now = routine ? weekSets(routine, args) : {};
  const share = routine ? (Math.min(goalFor(st.game.goals, weekStart(today)), mostDays(work + 1, cards.length - work)) / (work + 1)) / (perWeek(routine, st, today) / work) : 0;
  const short = (m) => Math.max(0, need[m].min - (now[m] || 0) * share);
  const goals = goalsOf(st, ctx.prefs, library).map((g) => ({ g, m: library.find((e) => e.id === g.exId)?.primary, times: routine ? timesOn(g, routine, ctx) : 0 }));
  const wants = (area) => goals.filter((x) => area.includes(x.m) && x.times < 2);
  const score = (area) => sum(area, short) + sum(wants(area), (x) => (x.times ? 3 : 8));
  /** What's wrong with the plan once it's in. One that leaves less to fix comes first. */
  const leaves = (day) => problems({ ...routine, sessions: [...sessions, day], cards: cardsWith(st, day, { today, library }) }, args).reduce((a, p) => a + (['missing', 'light'].includes(p.type) ? p.muscles.length : 1), 0);
  const fresh = [...AREAS, ALL].map((area, i) => ({ area, i, score: area === ALL ? -1 : score(area) }));
  const ideas = !routine ? [ALL, ...fresh.filter((x) => x.area !== ALL).sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.area)]
    : fresh.map((x) => ({ ...x, left: leaves(made(x.area, 0).day) })).sort((a, b) => a.left - b.left || b.score - a.score || a.i - b.i).map((x) => x.area);
  const area = ideas[turn % ideas.length];
  const { day, muscles } = made(area, Math.floor(turn / ideas.length));
  const lacks = muscles.filter((m) => need[m].min - (now[m] || 0) >= NAMED); // as it is now: that's what's said
  const first = wants(area).find((x) => !x.times);
  const why = !routine ? { type: 'start', muscles } : first ? { type: 'goal', muscles: lacks, goal: first.g } : lacks.some((m) => !SMALL.includes(m)) ? { type: 'short', muscles: lacks } : { type: 'more', muscles };
  return { day, why };

  function made(area, shuffle) {
    const muscles = MUSCLES.filter((m) => (area.includes(m) || (m === 'core' && short(m) >= NAMED)) && need[m].min);
    const empty = { ...newDay({ muscles, profileId: like.profileId, minutes: like.minutes }), shuffle };
    const items = wants(area).map((x) => liftIn(x.g, empty, ctx)).filter((x) => x && isAvailable(library.find((e) => e.id === x.exId), placeFor(empty, profiles)));
    const { day } = fillDay(empty, sessions, { ...ctx, must: items.map((x) => x.exId) });
    // About the size of the others, with a goal's lift first and in its own reps.
    let xs = day.exercises.map((e) => { const x = items.find((i) => i.exId === e.exId); return x ? { ...e, repMin: x.repMin, repMax: x.repMax } : e; });
    xs = [...xs.filter((e) => items.some((i) => i.exId === e.exId)), ...xs.filter((e) => !items.some((i) => i.exId === e.exId))];
    const most = sessions.length ? Math.max(12, (1.2 * sum(typical(sessions), (d) => setsOf(d.exercises))) / typical(sessions).length) : Infinity;
    for (let i = xs.length - 1; i > 0 && setsOf(xs) > most; i--) if (xs.filter((e) => e.muscle === xs[i].muscle).length > 1) xs = L.remove(xs, i);
    return { muscles, day: { ...day, exercises: xs } };
  }
}
