// Putting right a plan that needs it: too much one day, too little the next, the same muscles two days running, or a muscle or goal
// nothing trains. planCheck() says nothing about a plan without one of those, and changes no more than it takes. Pure and deterministic.
import { LEGS, MUSCLES, findExercise, needsWork, setShares } from './data.js';
import { cleanGroups, estimateSessionSec, goesWith, isAvailable, maxExercises, mostSets, placeFor, styleFor, weeklyTargets, worthwhile, WARMUP_SEC, SEC_PER_SET, CHANGEOVER_SEC } from './engine.js';
import { cardsOf, daysApart, mostDays, mostOf, newCard } from './schedule.js';
import { fillDay, isTheirs, newDay, setExercises, list as L } from './routine.js';
import { cardsNow, lastDone, openSessions, pickedSince, restOn, upNext } from './rotation.js';
import { isWorking } from './stats.js';
import { activeGoals, fromNone, goalEdits, goalRole, liftFor, notYet, tooSoon } from './goals.js';
import { applyEdits } from './coach.js';
import { keepIds } from './ideas.js';
import { nearLifts } from './ready.js';
import { goalFor } from './streak.js';
import { addDays, clone, daysBetween, weekStart } from './util.js';

/** Muscles that go well together, so a workout stays about something. Core goes anywhere. */
const WITH = { chest: ['shoulders', 'triceps'], back: ['biceps'], shoulders: ['chest', 'triceps'], biceps: ['back', 'triceps', 'forearms'], triceps: ['chest', 'shoulders', 'biceps', 'forearms'], forearms: ['back', 'biceps', 'triceps'], core: MUSCLES,
  ...Object.fromEntries(LEGS.map((m) => [m, LEGS])) };
/** Better by less than this isn't worth changing a plan for. */
const WORTH = 4;
/** Workouts this many sets apart are as good as even. */
const EVEN = 2;
/** Less than this share of what a muscle needs in a week is worth saying. */
const SHORT = 0.55;
const ARMS = ['biceps', 'triceps'];
const MOST_IN_ONE = 12; // sets for one muscle in one workout
const setsOf = (xs) => xs.reduce((a, e) => a + e.sets, 0);
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const bare = ({ group, ...e }) => e;

const apart = (routine, a, b) => daysApart(cardsOf(routine), a, b);

/** After the others for its muscle, or after the big lifts if it's one. Never inside a superset. */
function insert(xs, item, type) {
  let at = xs.map((e) => e.muscle).lastIndexOf(item.muscle);
  if (at < 0) at = type === 'compound' ? xs.map((e) => e.type).lastIndexOf('compound') : xs.length - 1;
  while (at >= 0 && xs[at].group && xs[at + 1]?.group === xs[at].group) at++;
  return [...xs.slice(0, at + 1), item, ...xs.slice(at + 1)];
}

/** What a goal trains in a workout: the lift, or its stand-in until the first full one. */
export const liftIn = (g, d, { library, settings, workouts, profiles, prefs }) => liftFor(g, { library, settings, workouts,
  can: (e) => isAvailable(e, placeFor(d, profiles)) && !prefs.exclude?.includes(e.id) });
// One not to be suggested yet can still be what someone's working up to.
export const goalsOf = (st, prefs, library) => activeGoals(st.liftGoals).filter((g) => (!prefs.exclude?.includes(g.exId) || prefs.quiet?.includes(g.exId)) && (library.find((e) => e.id === g.exId) || findExercise(g.exId)));
/** What a workout has for a goal: an exercise's id, or null. Until the first full one any of the closest lifts will do: a better one is offered (closerEdits()), not a problem. */
const trainedBy = (g, d, ctx) => { const ids = [liftIn(g, d, ctx)?.exId, ...(fromNone(g, ctx.workouts) ? nearLifts(g.exId) : [])]; return ids.find((id) => id && d.exercises.some((e) => e.exId === id)) || null; };
/** How many times each time round a goal is trained. */
export const timesOn = (g, routine, ctx) => sum(routine.sessions, (d) => (trainedBy(g, d, ctx) ? cardsOf(routine).filter((c) => c.day === d.id).length : 0));

/** The same plan, with the workouts that aren't to be touched as they were. */
const held = (was, now, hold) => (hold?.length ? { ...now, sessions: now.sessions.map((d) => (hold.includes(d.id) ? was.sessions.find((x) => x.id === d.id) || d : d)) } : now);

/**
 * Every goal's lift in the plan, with the reps that suit it: twice each time round where there's a workout that suits it, at least two days apart.
 * It takes the place of nothing here. Making room is part of evening out.
 */
function withGoals(routine, goals, ctx) {
  let r = routine;
  const { library } = ctx;
  const lifts = [];
  for (const g of goals) {
    const kinds = (types) => { r = applyEdits(r, goalEdits(r, g, ctx).filter((e) => types.includes(e.type)), ctx); };
    const early = tooSoon(r, g, ctx); // a stand-in until the first full one
    r = applyEdits(r, goalEdits(r, g, ctx).filter((e) => ['swap', 'drop'].includes(e.type) && early.includes(e.exId)), ctx);
    const lift = (d) => liftIn(g, d, ctx);
    const on = () => r.sessions.filter((d) => trainedBy(g, d, ctx));
    for (let n = on().length; n < 2; n++) {
      const has = on();
      // On two cards already comes round twice.
      if (sum(has, (d) => cardsOf(r).filter((c) => c.day === d.id).length) >= 2) break;
      const suits = (d) => {
        const { muscle, exId } = lift(d);
        const own = routine.sessions.find((x) => x.id === d.id).exercises; // not what another goal has just brought in
        const mine = own.filter((e) => e.muscle === muscle).length;
        const near = own.filter((e) => e.muscle !== 'core' && !goals.some((x) => x !== g && x.exId === e.exId) && library.find((x) => x.id === exId).secondary.includes(e.muscle)).length;
        return mine ? 20 + mine : near ? 10 + near : 0;
      };
      const [best] = r.sessions.filter((d) => !has.includes(d) && !ctx.hold?.includes(d.id) && lift(d) && has.every((x) => apart(r, x.id, d.id) >= 2)).map((d) => [d, suits(d) - setsOf(d.exercises) / 100]).filter(([, s]) => s > 5 || !has.length).sort((a, b) => b[1] - a[1]);
      if (!best) break;
      const item = lift(best[0]);
      r = { ...r, sessions: r.sessions.map((d) => (d === best[0] ? { ...d, exercises: [item, ...d.exercises] } : d)) };
    }
    kinds(['reps']);
    r = held(routine, r, ctx.hold);
    lifts.push({ goal: g, ids: [...new Set(on().map((d) => trainedBy(g, d, ctx)))] });
  }
  // Goals come first in a workout, while they're fresh. Two in one keep the order they're in.
  const ids = lifts.flatMap((l) => l.ids);
  const sessions = r.sessions.map((d) => {
    const mine = d.exercises.filter((e) => ids.includes(e.exId));
    return mine.every((e, i) => d.exercises[i] === e) ? d : { ...d, exercises: cleanGroups([...mine.map(bare), ...d.exercises.filter((e) => !mine.includes(e))]) };
  });
  return { routine: held(routine, { ...r, sessions }, ctx.hold), lifts };
}

// ---------- The schedule ----------

/** These recover quickly enough to train two days running. */
const QUICK = ['core', 'calves', 'forearms'];
/** Hard sets for a muscle, on both of two days running, before it's worth saying. */
const CLOSE = 4;
/** And when each muscle gets little but most of the body does, as in two full-body workouts, this many shared sets in all. */
const ALL_OVER = 9;

/** How hard a workout works each muscle: its own sets, and half for muscles that only help. */
function loads(d, library) {
  const out = {};
  // The same exercise again tomorrow is too soon however few sets it is.
  out.lifts = d.exercises.filter((e) => !QUICK.includes(e.muscle)).map((e) => [e.exId, e.muscle]);
  for (const e of d.exercises) for (const [m, share] of Object.entries(setShares(library.find((x) => x.id === e.exId) || findExercise(e.exId) || { primary: e.muscle }))) out[m] = (out[m] || 0) + e.sets * share;
  return out;
}

/** Workouts a day apart, going round, that work the same muscles hard: [{a, b, muscles, bad}], a then b. */
function clashes(cards, load) {
  const out = [];
  const n = cards.length;
  for (let i = 0; i < (n > 1 ? n : 0); i++) {
    const [a, b] = [cards[i].day, cards[(i + 1) % n].day];
    if (!a || !b) continue;
    const again = load[a].lifts.filter(([id]) => load[b].lifts.some(([x]) => x === id)).map(([, m]) => m);
    const both = MUSCLES.filter((m) => !QUICK.includes(m)).map((m) => [m, Math.max(again.includes(m) ? CLOSE : 0, Math.min(load[a][m] || 0, load[b][m] || 0))]).filter(([, x]) => x > 2.5);
    const all = both.length > 2 && sum(both, ([, x]) => x) >= ALL_OVER;
    if (both.length) out.push({ a, b, muscles: both.filter(([, x]) => all || x >= CLOSE).map(([m]) => m), bad: sum(both, ([, x]) => x - 2.5) + (all ? 2 : 0) });
  }
  return out;
}

/**
 * Did a workout of their own yesterday leave the next one's muscles tired? {muscles, next, instead: a workout with nothing for them, or null}, or null.
 * The plan's own workouts are spaced already, and one picked by hand is up to them.
 */
export function tiredNext(st, today, library) {
  if (!st.routine?.active || st.workouts.some((w) => w.date === today && w.exercises?.length) || restOn(st, today, today) || pickedSince(st, today)) return null;
  const done = st.workouts.filter((w) => w.date === addDays(today, -1));
  const work = (ws) => loads({ exercises: ws.flatMap((w) => w.exercises || []).filter((e) => !e.eased).flatMap((e) => {
    const sets = (e.sets || []).filter(isWorking).length;
    return sets ? [{ exId: e.exId, muscle: (library.find((x) => x.id === e.exId) || findExercise(e.exId))?.primary, sets }] : [];
  }) }, library);
  const tired = (was, d) => clashes([{ day: 'was' }, { day: d.id }], { was, [d.id]: loads(d, library) }).find((c) => c.a === 'was')?.muscles || [];
  // As it stands this week: anything changed for next time counts.
  const open = openSessions(st.plans[weekStart(today)], st.workouts);
  const [next, ...others] = upNext(st, today).map((d) => ({ ...d, exercises: (open.find((s) => s.dayId === d.id) || d).exercises }));
  const muscles = next ? tired(work(done.filter((w) => !w.sessionId && !w.part)), next) : [];
  if (!muscles.length) return null;
  const all = work(done);
  return { muscles, next, instead: others.find((d) => !tired(all, d).length && !d.exercises.some((e) => muscles.includes(e.muscle))) || null };
}

const orders = (xs) => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));
const swaps = (xs) => [xs, ...xs.flatMap((_, i) => xs.slice(i + 1).map((_y, k) => { const o = [...xs]; [o[i], o[i + 1 + k]] = [o[i + 1 + k], o[i]]; return o; }))];

/**
 * The cards in an order that gives muscles time to recover, or the same cards when that's fine already.
 * Workouts change places first, with the rest days where they are. If that can't do it, a rest day moves, and then one more goes in,
 * as long as the weekly goal still fits. ago: {day: days since it was last done}, so it's not next again too soon.
 */
function reorder(cards, load, { ago, goal }) {
  const at = (list, c) => list.indexOf(c);
  const cost = (list) => sum(clashes(list, load), (c) => c.bad) + sum(list, (c) => (c.day && at(cards, c) !== at(list, c) ? 0.6 : 0)) + (list[0] === cards[0] ? 0 : 0.5)
    + sum(list, (c) => (c.day && ago[c.day] !== undefined ? Math.max(0, 3 - ago[c.day] - at(list, c)) : 0));
  /** The best places for the workouts, given where the rest days are. */
  const place = (list) => {
    const work = list.filter((c) => c.day);
    let best = { list, now: cost(list) };
    const go = (xs) => { let k = 0; const o = list.map((c) => (c.day ? xs[k++] : c)); const now = cost(o); if (now < best.now - 1e-9) best = { list: o, now }; };
    if (work.length <= 6) orders(work).forEach(go);
    else for (let n = 0, was = null; n < 20 && was !== best.list; n++) { was = best.list; swaps(was.filter((c) => c.day)).forEach(go); }
    return best;
  };
  const bad = (list) => sum(clashes(list, load).filter((c) => c.muscles.length), (c) => c.bad);
  if (!bad(cards)) return cards;
  let best = place(cards);
  const better = (list, price) => { const o = place(list); if (bad(o.list) < bad(best.list) - 1 && o.now + price < best.now) best = { list: o.list, now: o.now + price }; };
  if (bad(best.list)) for (const c of cards.filter((x) => x.rest)) { const less = cards.filter((x) => x !== c); less.forEach((_, i) => better([...less.slice(0, i + 1), c, ...less.slice(i + 1)], 2)); }
  for (let n = 0; n < 3 && bad(best.list); n++) {
    const from = best.list;
    const work = from.filter((c) => c.day).length;
    if (mostDays(work, from.length - work + 1) < goal) break;
    const rest = newCard();
    from.forEach((_, i) => better([...from.slice(0, i + 1), rest, ...from.slice(i + 1)], 3 * (n + 1)));
    if (best.list === from) break;
  }
  return bad(cards) - bad(best.list) > 1 ? best.list : cards;
}

const agoOf = (st, today) => Object.fromEntries(Object.entries(lastDone(st)).map(([id, l]) => [id, daysBetween(l.date, today)]));
/** A new plan's cards, with time for muscles to recover. */
export function spaced(routine, { st, today, library }) {
  return reorder(cardsOf(routine), Object.fromEntries(routine.sessions.map((d) => [d.id, loads(d, library)])), { ago: agoOf({ ...st, routine }, today), goal: goalFor(st.game.goals, weekStart(today)) });
}

/** Muscles nothing in the plan suits. */
function unsuited(routine, { st, focus, library, prefs }) {
  const wants = new Set(goalsOf(st, prefs, library).map((g) => library.find((e) => e.id === g.exId)?.primary));
  const suits = (m) => routine.sessions.some((d) => d.exercises.some((e) => e.muscle === m || WITH[m].includes(e.muscle)));
  return MUSCLES.filter((m) => ((needsWork(m, focus) && focus?.[m] !== 'minimal') || wants.has(m)) && !suits(m));
}

/** A workout for muscles nothing in the plan suits, such as legs when there's no leg day, or a goal with nowhere to go. Null when there's no need. */
function missing(routine, ctx, need) {
  const { st, library } = ctx;
  const all = routine.sessions;
  const muscles = unsuited(routine, ctx);
  if (!muscles.length) return null;
  const like = all.find((d) => !isTheirs(d)) || all[0];
  const sets = (m) => sum(all, (d) => sum(d.exercises, (e) => (e.muscle === m ? e.sets : 0)));
  const mates = MUSCLES.filter((m) => m !== 'core' && !muscles.includes(m) && muscles.some((x) => WITH[x].includes(m)) && sets(m) < need[m].min / 2);
  const day = newDay({ muscles: MUSCLES.filter((m) => muscles.includes(m) || mates.includes(m)), profileId: like.profileId, minutes: like.minutes });
  const out = fillDay(day, all, { ...ctx, prefs: { ...ctx.prefs, exclude: [...(ctx.prefs.exclude || []), ...notYet({ goals: st.liftGoals, workouts: st.workouts, known: all.flatMap((d) => d.exercises.map((e) => e.exId)) })] } }).day;
  // About the size of the others.
  let xs = out.exercises;
  const most = Math.max(12, (1.2 * sum(typical(all), (d) => setsOf(d.exercises))) / typical(all).length);
  for (let i = xs.length - 1; i > 0 && setsOf(xs) > most; i--) if (xs.filter((e) => e.muscle === xs[i].muscle).length > 1) xs = L.remove(xs, i);
  return xs.length ? { ...setExercises(out, xs), tuned: true } : null;
}

/** The muscles that get far too little in a week. */
function lightIn(routine, { st, today, focus, library }, need) {
  const got = weekSets(routine, { st, today, library });
  return MUSCLES.filter((m) => focus?.[m] !== 'minimal' && got[m] < need[m].min * SHORT);
}

/** The fewest cards that moved to get from one order to the other: ids. Only workouts, when the rest days are where they were. */
function movedIn(before, after) {
  if (before.length === after.length && before.every((c, i) => !c.rest === !after[i].rest)) [before, after] = [before, after].map((l) => l.filter((c) => c.day));
  const at = after.filter((c) => before.includes(c)).map((c) => before.indexOf(c));
  const runs = [];
  at.forEach((x, i) => { runs[i] = [...at.slice(0, i).map((y, k) => (y < x ? runs[k] : [])).reduce((a, b) => (b.length > a.length ? b : a), []), x]; });
  const still = runs.reduce((a, b) => (b.length > a.length ? b : a), []);
  return at.filter((x) => !still.includes(x)).map((x) => before[x].id);
}

/** The most workouts in a row without a rest day, going round. */
function longest(cards) {
  let most = 0;
  let n = 0;
  for (const c of [...cards, ...cards]) { n = c.rest ? 0 : n + 1; most = Math.max(most, Math.min(n, cards.length)); }
  return most;
}
/** The cards with one more, never first: away from the same muscles, in the shortest run. */
const bestSpot = (list, card, load) => list.map((_, i) => [...list.slice(0, i + 1), card, ...list.slice(i + 1)])
  .map((l, i) => [l, sum(clashes(l, load), (c) => c.bad) + longest(l) - i / 100]).sort((a, b) => a[1] - b[1])[0][0];
/** The plan's cards from the next one on, with a workout added where it leaves muscles the most time to recover. When that isn't enough, a rest day goes in too, as long as the weekly goal still fits. */
export function cardsWith(st, day, { today, library }) {
  const load = Object.fromEntries([...st.routine.sessions, day].map((d) => [d.id, loads(d, library)]));
  const close = (l) => clashes(l, load).filter((c) => c.muscles.length).length;
  const was = cardsNow(st, today);
  // The second goes straight after the first, or after a rest day when they train the same muscles.
  const [one, ...others] = was.filter((c) => c.day);
  const [rest = newCard(), ...more] = was.filter((c) => c.rest);
  if (!others.length && !more.length) { const two = [one, newCard(day.id), rest]; return clashes(two, load).length ? [one, rest, two[1], newCard()] : two; }
  const list = bestSpot(was, newCard(day.id), load);
  const work = list.filter((c) => c.day).length;
  if (close(list) <= close(was) || mostDays(work, list.length - work + 1) < goalFor(st.game.goals, weekStart(today))) return list;
  const rested = bestSpot(list, newCard(), load);
  return close(rested) < close(list) ? rested : list;
}
/** The best place for one more workout: away from the same muscles, in the shortest run. A rest day comes with it if that run would be too long, or it's only the second. */
function fitIn(cards, day, load, goal) {
  const best = (list, card) => bestSpot(list, card, load);
  const list = best(cards, newCard(day.id));
  const work = list.filter((c) => c.day).length;
  return (cards.length === 1 || longest(list) > Math.max(3, longest(cards))) && mostDays(work, list.length - work + 1) >= goal ? best(list, newCard()) : list;
}

// ---------- What's wrong, and putting it right ----------

/** Seconds a workout may take: its time, and what it already runs over by when that's only someone's own pace. Learning that never cuts a plan by itself. */
const timeFor = (d, pace) => d.minutes * 60 + Math.max(0, estimateSessionSec(d, pace) - Math.max(d.minutes * 60, estimateSessionSec(d)));

/** The ones that say how big a workout usually is. One made to order is the size it was asked to be, so it says nothing about the others. */
export const typical = (days) => { const own = days.filter((d) => !isTheirs(d)); return own.length ? own : days; };

/** This far from the usual size, both as a share and in sets, is too much or too little. */
const [TOO_MUCH, TOO_LITTLE, BY] = [1.35, 0.6, 6];
/** Hidden this long after "Not now". */
export const CHECK_QUIET = 28;

/** What really needs changing: [{key, type: 'goal'|'missing'|'close'|'long'|'thin'|'light', ...}], what matters most first. */
export function problems(routine, args) {
  const { st, library, focus } = args;
  const ctx = { ...args, prefs: args.prefs || {}, workouts: st.workouts };
  const days = routine.sessions;
  const out = goalsOf(st, ctx.prefs, library).filter((g) => !timesOn(g, routine, ctx)).map((g) => ({ key: `goal:${g.id}`, type: 'goal', goal: g }));
  // What someone picked by hand, they mean to do.
  const early = new Set(goalsOf(st, ctx.prefs, library).flatMap((g) => tooSoon({ ...routine, sessions: days.filter((d) => !d.own) }, g, ctx)));
  out.push(...[...early].map((exId) => ({ key: `early:${exId}`, type: 'early', exId })));
  // One workout is a plan being started, not one with something missing.
  const none = days.length > 1 ? unsuited(routine, ctx) : [];
  if (none.length) out.push({ key: `missing:${none}`, type: 'missing', muscles: none });
  const load = Object.fromEntries(days.map((d) => [d.id, loads(d, library)]));
  out.push(...clashes(cardsOf(routine), load).filter((c) => c.muscles.length).map((c) => ({ key: `close:${c.a}:${c.b}`, type: 'close', ...c })));
  const usual = sum(typical(days), (d) => setsOf(d.exercises)) / sum(typical(days), (d) => d.minutes);
  for (const d of days) {
    const [n, mean] = [setsOf(d.exercises), usual * d.minutes];
    // One that only runs over at someone's own pace isn't a bad plan: the coach asks whether to trim it or allow longer.
    if (estimateSessionSec(d, Math.min(0, args.pace || 0)) > d.minutes * 66 || (!isTheirs(d) && n > mean * TOO_MUCH && n - mean >= BY)) out.push({ key: `long:${d.id}`, type: 'long', day: d.id });
    else if (!isTheirs(d) && n < mean * TOO_LITTLE && mean - n >= BY) out.push({ key: `thin:${d.id}`, type: 'thin', day: d.id });
  }
  // Work that helps counts for half, as squats do for glutes. Nobody needs telling about calves, core or forearms, nor about arms when presses and rows
  // work them: Plan lists what's short of its target either way.
  const all = cardsOf(routine).filter((c) => c.day);
  const week = perWeek(routine, st, args.today) / all.length;
  const need = weeklyTargets(args.goal, focus);
  const few = MUSCLES.filter((m) => !none.includes(m) && !QUICK.includes(m) && !(ARMS.includes(m) && sum(all, (c) => load[c.day][m] || 0) > 0 && focus?.[m] !== 'priority') && focus?.[m] !== 'minimal' && sum(all, (c) => load[c.day][m] || 0) * week < need[m].min * SHORT);
  if (few.length && days.length > 1) out.push({ key: `light:${few}`, type: 'light', muscles: few });
  const order = ['goal', 'early', 'missing', 'close', 'long', 'thin', 'light'];
  return out.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}

/**
 * The app's own workouts change first. One made to order (isTheirs()) only when that puts right more than leaving it alone would,
 * and what's said about it says so. rule: check or fill, each with `hold`: the ids it can't touch. count: how much a result leaves undone.
 */
function gently(rule, args, count) {
  const hold = (args.st.routine?.sessions || []).filter(isTheirs).map((d) => d.id);
  if (!hold.length) return rule(args);
  const first = rule({ ...args, hold });
  if (first && !count(first)) return first;
  const any = rule(args);
  return first && (!any || count(any) >= count(first)) ? first : any;
}
export const planCheck = (args) => gently(check, args, (r) => problems(r.routine, args).length);

/**
 * A plan that needs a change, put right: {routine, fixes, days, goals, schedule, short}. Null when it's fine, there's nothing to be done, or it
 * was all put off lately (dismissed['balance:<key>']). args are the coach's: planCtx(st) with st, today.
 * fixes: the problems it solves. A goal only trained once that's now trained twice is one too, but never on its own.
 * Every change that isn't needed to solve them is left out. left: what it couldn't solve, to be said and never passed off as fixed.
 */
function check(args) {
  const { st, today } = args;
  if (!st.routine?.sessions?.length) return null;
  const ctx = { ...args, prefs: args.prefs || {}, workouts: st.workouts };
  const old = st.routine;
  const start = { ...old, cards: cardsNow(st, today) };
  const quiet = (p) => { const no = st.dismissed?.[`balance:${p.key}`]; return !!no && daysBetween(no, today) < CHECK_QUIET; };
  const wrong = problems(start, args);
  if (wrong.every(quiet)) return null;
  const goals = goalsOf(st, ctx.prefs, args.library);
  // A workout that doesn't fit its time matters more than a muscle or two left just under target, so it's never kept to fill one.
  const score = (r) => sum(problems(r, args), (p) => (p.type === 'long' ? 25 : 10)) - sum(goals, (g) => Math.min(2, timesOn(g, r, ctx)));

  let now = start;
  const orig = (id) => old.sessions.find((d) => d.id === id);
  const changed = () => changes(old.sessions, now.sessions).filter((d) => d.before && d.lines.length);
  // Making room can open up a place for something else, so look again until it settles: a plan put right stays right.
  for (let n = 0; n < 4; n++) {
    const next = toTime(evenOut(now, args), args, ctx);
    const best = score(next);
    if (best > score(now) - (n ? 10 : 0)) break;
    now = next;
    /** Without some of the changes, when that solves as much. */
    const without = (r) => { if (score(r) <= best) now = r; };
    const put = (ids) => ({ ...now, sessions: now.sessions.map((d) => (ids.includes(d.id) ? orig(d.id) : d)) });
    if (now.sessions.length === old.sessions.length) without({ ...now, cards: start.cards });
    without(put(changed().map((d) => d.id)));
    // Workouts that swap exercises go back together.
    for (const { id } of changed()) {
      const group = new Set([id]);
      for (let k = 0; k !== group.size;) { k = group.size; for (const d of changed()) if (group.has(d.id)) for (const l of d.lines) if (l.day && orig(l.day)) group.add(l.day); }
      without(put([...group]));
    }
    // A set here or there makes no difference to anyone.
    const sized = wrong.filter((p) => p.day).map((p) => p.day);
    for (const d of changed()) for (const l of d.lines) if (l.type === 'sets' && !sized.includes(d.id)) {
      without({ ...now, sessions: now.sessions.map((x) => (x.id === d.id ? { ...x, exercises: x.exercises.map((e) => (e.exId === l.exId ? { ...e, sets: l.was } : e)) } : x)) });
    }
  }

  const still = problems(now, args);
  const touched = changed().map((d) => d.id);
  // One that's only fine now because the others changed wasn't a problem.
  const fixes = wrong.filter((p) => !still.some((x) => x.key === p.key || (x.type === 'light' && p.type === 'light' && p.muscles.every((m) => x.muscles.includes(m)))) && (!p.day || touched.includes(p.day)));
  if (!fixes.length || fixes.every(quiet)) return null;
  const twice = goals.filter((g) => timesOn(g, start, ctx) === 1 && timesOn(g, now, ctx) > 1).map((g) => ({ key: `twice:${g.id}`, type: 'twice', goal: g }));
  const same = now.cards.length === start.cards.length && now.cards.every((c, i) => c === start.cards[i]);
  return { routine: same ? { ...now, cards: old.cards } : now, fixes: [...fixes, ...twice], days: changes(old.sessions, now.sessions),
    goals: goals.map((g) => { const on = now.sessions.filter((d) => trainedBy(g, d, ctx)); return { goal: g, exId: on[0] ? trainedBy(g, on[0], ctx) : null, days: on.map((d) => d.id), times: timesOn(g, now, ctx) }; }),
    schedule: { before: start.cards, after: now.cards, changed: !same, moved: movedIn(start.cards.filter((c) => now.cards.includes(c)), now.cards) }, left: still.filter((p) => ['close', 'long', 'light'].includes(p.type)) };
}

/** Evening out can stop just short of the time. The last of it comes off a set at a time, from what there's most of and what comes last. Goals are never cut. */
function toTime(routine, args, ctx) {
  const mine = goalsOf(args.st, ctx.prefs, args.library);
  let r = routine;
  for (let n = 0; n < 12; n++) {
    const long = problems(r, args).filter((p) => p.type === 'long').map((p) => p.day);
    if (!long.length) break;
    const cut = (d) => {
      const goals = mine.map((g) => trainedBy(g, d, ctx));
      const i = d.exercises.reduce((a, e, k) => (e.sets > 2 && !goals.includes(e.exId) && (a < 0 || e.sets >= d.exercises[a].sets) ? k : a), -1);
      if (i >= 0) return { ...d, exercises: L.patch(d.exercises, i, { sets: d.exercises[i].sets - 1 }) };
      const last = d.exercises.findLastIndex((e) => !goals.includes(e.exId));
      return d.exercises.length > 3 && last >= 0 ? { ...d, exercises: L.remove(d.exercises, last) } : d;
    };
    r = { ...r, sessions: r.sessions.map((d) => (long.includes(d.id) && !args.hold?.includes(d.id) ? cut(d) : d)) };
  }
  return r;
}

/** The plan as even as it gets, with its schedule seen to. */
function evenOut(routine, args) {
  const { st, today, library } = args;
  const ctx = { ...args, prefs: args.prefs || {}, workouts: st.workouts };
  const need = weeklyTargets(args.goal, args.focus);
  const ago = agoOf(st, today);
  const weekly = goalFor(st.game.goals, weekStart(today));
  const loadOf = (r) => Object.fromEntries(r.sessions.map((d) => [d.id, loads(d, library)]));
  let now = routine;
  // One change can open up another, so look again until it settles.
  for (let n = 0; n < 6; n++) {
    const was = now;
    for (let k = 0; k < 2; k++) {
      const day = missing(now, ctx, need);
      if (!day) break;
      const sessions = [...now.sessions, day];
      now = { ...now, sessions, cards: fitIn(now.cards, day, loadOf({ sessions }), weekly) };
    }
    now = { ...now, cards: reorder(now.cards, loadOf(now), { ago, goal: weekly }) };
    const next = once({ ...args, st: { ...st, routine: now } });
    now = next.routine;
    if (!next.changed && was.cards === now.cards) break;
  }
  return now;
}

/** One go at evening out the exercises. */
function once({ st, today, ...rest }) {
  const ctx = { ...rest, st, today, workouts: st.workouts, prefs: rest.prefs || {} };
  const { library, profiles, goal, focus, settings, prefs, supersets, pace, hold = [] } = ctx;
  const was = clone(st.routine);
  const byId = (id) => library.find((e) => e.id === id) || findExercise(id);
  const no = new Set(prefs.exclude || []);
  const hard = notYet({ goals: st.liftGoals, workouts: st.workouts, known: was.sessions.flatMap((d) => d.exercises.map((e) => e.exId)) });
  const goals = goalsOf(st, prefs, library);
  const start = withGoals(was, goals, ctx);
  const goalIds = start.lifts.flatMap((l) => l.ids);
  const keep = new Set([...keepIds(st, library), ...goalIds]);
  const fav = new Set(prefs.favourite || []);
  const role = Object.fromEntries(library.map((e) => [e.id, goalRole(e.id, { goals, library, workouts: st.workouts, no: [...no] })?.kind]));

  // What each muscle needs in a week, with a bit more for those a goal is built on.
  const lead = Object.fromEntries(goals.map((g) => [byId(g.exId).primary, 'priority']));
  const need = weeklyTargets(goal, { ...focus, ...lead });
  const weekly = perWeek(was, st, today);
  const cards = cardsOf(was).filter((c) => c.day);
  const times = Object.fromEntries(was.sessions.map((d) => [d.id, cards.filter((c) => c.day === d.id).length]));
  const week = (n) => (n * weekly) / cards.length;

  const place = Object.fromEntries(was.sessions.map((d) => [d.id, placeFor(d, profiles)]));
  const pool = Object.fromEntries(was.sessions.map((d) => [d.id, library.filter((e) => isAvailable(e, place[d.id]) && !no.has(e.id) && !hard.includes(e.id))]));
  const slots = (d) => maxExercises(d.minutes, supersets);
  const limit = Object.fromEntries(was.sessions.map((d) => [d.id, timeFor(d, pace)]));

  // How big each workout should be: the same share of what the plan has now, but enough for every muscle and no more than fits.
  const rests = was.sessions.flatMap((d) => d.exercises.map((e) => e.restSec)).sort((a, b) => a - b);
  const rest1 = rests[Math.floor(rests.length / 2)] || 60;
  const fits = (d) => Math.min(slots(d) * 3.5, (limit[d.id] - WARMUP_SEC) / (SEC_PER_SET + (pace || 0) + rest1 + CHANGEOVER_SEC / 3.5));
  const there = MUSCLES.filter((m) => was.sessions.some((d) => d.exercises.some((e) => e.muscle === m)));
  const enough = Math.max(sum(typical(start.routine.sessions), (d) => setsOf(d.exercises)) / typical(was.sessions).length, sum(there, (m) => need[m].min) / weekly);
  const usual = sum(typical(was.sessions), (d) => d.minutes) / typical(was.sessions).length;
  const size = Object.fromEntries(was.sessions.map((d) => [d.id, Math.min(fits(d), (enough * d.minutes) / usual)]));
  // What each one is about. Only what goes with that can come in.
  const about = Object.fromEntries(was.sessions.map((d) => [d.id, [...new Set(d.exercises.map((e) => e.muscle))]]));
  const goes = (m, id) => about[id].includes(m) || about[id].some((x) => WITH[m].includes(x));
  const nextTo = Object.fromEntries(was.sessions.map((d) => [d.id, was.sessions.filter((x) => x !== d && apart(was, x.id, d.id) === 1).map((x) => x.id)]));

  const first = start.routine.sessions;
  const from = (day, exId) => first.find((d) => d.id === day).exercises.find((e) => e.exId === exId);
  const homes = {};
  for (const d of first) for (const e of d.exercises) (homes[e.exId] ||= []).push(d.id);
  const leads = new Set(was.sessions.map((d) => d.exercises[0]?.exId)); // what someone puts first matters to them
  const loses = (e) => 3 + (role[e.exId] ? 2 : 0) + (leads.has(e.exId) ? 1.5 : 0) + (fav.has(e.exId) ? 1.5 : 0) + (e.type === 'compound' ? 0.5 : 0);

  /** How far a plan is from even, and how much of someone's own work it changes. Lower is better. */
  const cost = (days) => {
    let c = 0;
    const got = {};
    for (const d of days) {
      const n = setsOf(d.exercises);
      c += 0.15 * Math.max(0, Math.abs(n - size[d.id]) - EVEN) ** 2 + Math.max(0, n - Math.max(mostSets(d.minutes), setsOf(first.find((x) => x.id === d.id).exercises)));
      c += Math.max(0, estimateSessionSec(d, pace) - limit[d.id]) / 40 + Math.max(0, d.exercises.length - slots(d)) * 6 + Math.max(0, 3 - d.exercises.length) * 4;
      const by = {};
      for (const e of d.exercises) {
        by[e.muscle] = (by[e.muscle] || 0) + e.sets;
        got[e.muscle] = (got[e.muscle] || 0) + e.sets * times[d.id];
        const same = d.exercises.find((x) => x !== e && x.muscle === e.muscle && byId(x.exId)?.pattern === byId(e.exId)?.pattern && d.exercises.indexOf(x) < d.exercises.indexOf(e));
        if (same) c += 1;
        const o = from(d.id, e.exId);
        if (o) c += 0.3 * Math.abs(o.sets - e.sets) + (o.sets > 2 && e.sets < 3 ? (e.type === 'compound' ? 1 : 0.3) : 0);
        else c += homes[e.exId]?.some((id) => !days.find((x) => x.id === id).exercises.some((x) => x.exId === e.exId)) ? 1.5 + (leads.has(e.exId) ? 2 : 0) - loses(e) : 2.5; // moved, or new
      }
      for (const m of Object.keys(by)) {
        c += Math.max(0, by[m] - MOST_IN_ONE);
        if (!about[d.id].includes(m)) c += (there.includes(m) ? 4 : 1) * d.exercises.filter((e) => e.muscle === m && !goalIds.includes(e.exId)).length;
        // One lone exercise for a muscle another workout is about.
        if (d.exercises.filter((e) => e.muscle === m).length === 1 && !d.exercises.some((e) => e.muscle === m && keep.has(e.exId)) && !WITH[m].some((x) => x !== m && by[x])
          && days.some((x) => x !== d && x.exercises.filter((e) => e.muscle === m).length > 1)) c += 2;
        // Hard work for the same muscle two days running.
        for (const id of nextTo[d.id]) if (by[m] >= 6 && sum(days.find((x) => x.id === id).exercises, (e) => (e.muscle === m ? e.sets : 0)) >= 6) c += 0.75;
      }
    }
    // The same exercise two days running.
    for (const d of days) for (const id of nextTo[d.id]) c += 1.5 * d.exercises.filter((e) => !QUICK.includes(e.muscle) && days.find((x) => x.id === id).exercises.some((x) => x.exId === e.exId)).length;
    for (const m of MUSCLES) {
      const n = week(got[m] || 0);
      c += Math.max(0, need[m].min - n) + 0.4 * Math.max(0, n - Math.max(16, 2 * need[m].max));
    }
    for (const id of Object.keys(homes)) for (const day of homes[id]) if (!days.find((d) => d.id === day).exercises.some((e) => e.exId === id)) c += loses(from(day, id));
    return c;
  };

  /** The best exercise to add for a muscle: one that helps a goal, then one the plan doesn't have, for a movement this workout lacks. */
  const pick = (d, m) => {
    const all = pool[d.id];
    const score = (e) => (homes[e.id] ? 4 : 0) + (d.exercises.some((x) => byId(x.exId)?.pattern === e.pattern) ? 3 : 0) - (role[e.id] ? 3 : 0) - (fav.has(e.id) ? 2 : 0) - (e.type === 'compound' ? 1 : 0);
    const there = d.exercises.map((x) => byId(x.exId)).filter(Boolean);
    return all.filter((e) => e.primary === m && !there.includes(e) && goesWith(e, there)).sort((a, b) => score(a) - score(b) || all.indexOf(a) - all.indexOf(b))[0];
  };
  /** Every way to change one thing. */
  const options = (days, strict) => {
    const out = [];
    const put = (...pairs) => out.push(days.map((d) => { const p = pairs.find(([x]) => x === d); return p ? { ...d, exercises: p[1] } : d; }));
    for (const d of days) {
      if (hold.includes(d.id)) continue;
      d.exercises.forEach((e, i) => {
        if (e.sets > (keep.has(e.exId) ? 3 : 2) && !goalIds.includes(e.exId)) put([d, L.patch(d.exercises, i, { sets: e.sets - 1 })]);
        if (e.sets < 4) put([d, L.patch(d.exercises, i, { sets: e.sets + 1 })]);
        if (keep.has(e.exId)) return;
        const less = L.remove(d.exercises, i);
        put([d, less]);
        for (const x of days) {
          if (x === d || hold.includes(x.id) || x.exercises.some((y) => y.exId === e.exId) || !isAvailable(byId(e.exId), place[x.id])) continue;
          if (strict ? about[x.id].includes(e.muscle) : goes(e.muscle, x.id)) put([d, less], [x, insert(x.exercises, bare(e), e.type)]);
        }
      });
      for (const m of MUSCLES) {
        if (!(strict ? about[d.id].includes(m) : goes(m, d.id))) continue;
        const ex = pick(d, m);
        if (ex) put([d, insert(d.exercises, L.add([], ex, ...styleFor(d, goal, settings))[0], ex.type)]);
      }
    }
    return out;
  };

  /** The best single change, again and again, until none helps. */
  const improve = (days, strict = false) => {
    let now = cost(days);
    for (let n = 0; n < 120; n++) {
      let best = null;
      let least = now - 0.05;
      for (const o of options(days, strict)) { const c = cost(o); if (c < least) { least = c; best = o; } }
      if (!best) break;
      days = best;
      now = least;
    }
    return { days, now };
  };
  // Straight at it, or first keeping every workout to its own muscles: whichever ends up better.
  const [won] = [improve(improve(first, true).days), improve(first)].sort((a, b) => a.now - b.now);
  const light = (days) => lightIn({ ...was, sessions: days }, ctx, need);
  const days = cost(first) - won.now < WORTH && light(won.days).length >= light(first).length ? first : won.days;

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const sessions = was.sessions.map((d) => { const n = days.find((x) => x.id === d.id); return same(d.exercises, n.exercises) ? d : setExercises(d, n.exercises); });
  return { routine: { ...st.routine, sessions }, changed: sessions.some((d) => !was.sessions.includes(d)) };
}

// ---------- Reaching the weekly targets ----------

/** Workouts in a normal week: the weekly goal, or what the rest days leave room for. */
export const perWeek = (routine, st, today) => Math.min(goalFor(st.game.goals, weekStart(today)), mostOf(routine));
/** Sets for each muscle in a normal week, unrounded. Exercises that also work a muscle count for half. */
export function weekSets(routine, { st, today, library }) {
  const cards = cardsOf(routine).filter((c) => c.day);
  const load = Object.fromEntries(routine.sessions.map((d) => [d.id, loads(d, library)]));
  const share = perWeek(routine, st, today) / cards.length;
  return Object.fromEntries(MUSCLES.map((m) => [m, sum(cards, (c) => load[c.day][m] || 0) * share]));
}
/** The same in whole sets, as shown: {muscle: sets}. */
export const plannedSets = (routine, args) => Object.fromEntries(Object.entries(weekSets(routine, args)).map(([m, n]) => [m, Math.round(n)]));

const LONGER = 15;
/**
 * The fewest changes that bring every muscle up to its weekly target: {routine, days, before, after, short, left}. short: the muscles under it now;
 * left: those still under it after. Null when none is. Nothing is taken out: when a workout has no room, a muscle with sets to spare
 * gives one up, and when that isn't enough it gets up to `longer` minutes more (15 unless it's said otherwise). A goal's lifts never give any up, and it never makes a
 * plan that needs a tweak.
 */
export const topUp = (args) => gently(fill, args, (r) => r.left.length);
function fill(args) {
  const { st, library, profiles, goal, focus, settings, supersets, pace, longer = LONGER, hold = [] } = args;
  const prefs = args.prefs || {};
  if (!st.routine?.sessions?.length) return null;
  const need = weeklyTargets(goal, focus);
  const under = (r) => { const got = plannedSets(r, args); return MUSCLES.filter((m) => got[m] < need[m].min); };
  const short = under(st.routine);
  if (!short.length) return null;
  const byId = (id) => library.find((e) => e.id === id) || findExercise(id);
  const orig = (id) => st.routine.sessions.find((d) => d.id === id);
  const goals = goalsOf(st, prefs, library);
  const keep = new Set([...keepIds(st, library), ...goals.map((g) => g.exId)]);
  const helps = (id) => !!goalRole(id, { goals, library, workouts: st.workouts });
  const hard = notYet({ goals: st.liftGoals, workouts: st.workouts, known: st.routine.sessions.flatMap((d) => d.exercises.map((e) => e.exId)) });
  // Anything already wrong stays the business of planCheck().
  const wrong = (r) => problems(r, args).filter((p) => !['light', 'missing'].includes(p.type)).map((p) => p.key);
  const was = new Set(wrong(st.routine));
  let extra = 0;
  // The app's own plans stay a sensible size. Reaching every target by asking for it can take more.
  const room = (d) => { const o = orig(d.id); return (longer > 0 || setsOf(d.exercises) <= Math.max(setsOf(o.exercises), mostSets(o.minutes) + 2)) && d.exercises.length <= maxExercises(o.minutes + extra, supersets) + 1 && estimateSessionSec(d, pace) <= timeFor(o, pace) + extra * 60; };
  /** The time it's given goes up with it, in quarters of an hour. */
  const timed = (d) => { const sec = estimateSessionSec(d, pace); return sec > timeFor(orig(d.id), pace) ? { ...d, minutes: Math.ceil(sec / 900) * 15 } : d; };
  const missingSets = (r) => { const got = weekSets(r, args); return sum(MUSCLES, (m) => Math.max(0, need[m].min - 0.5 - got[m])); };
  const swapIn = (r, d) => ({ ...r, sessions: r.sessions.map((x) => (x.id === d.id ? d : x)) });

  /** A workout as it is if that fits, and with up to four sets fewer for muscles with plenty: [{d, cuts}]. */
  const eased = (r, d, added) => {
    const out = [];
    for (let cuts = 0; ; cuts++) {
      if (room(d)) out.push({ d, cuts });
      if (cuts === 4) return out;
      const got = weekSets(swapIn(r, d), args);
      const spare = (e) => Math.min(...Object.entries(setShares(byId(e.exId) || { primary: e.muscle })).map(([m, share]) => (got[m] - share * cardsOf(r).filter((c) => c.day === d.id).length - need[m].min) / (share === 1 ? 1 : 0.5)));
      const [from] = d.exercises.filter((e) => e.sets > 2 && !keep.has(e.exId) && e.exId !== added && spare(e) >= 0).sort((a, b) => spare(b) - spare(a) || b.sets - a.sets);
      if (!from) return out;
      d = { ...d, exercises: L.patch(d.exercises, d.exercises.indexOf(from), { sets: from.sets - 1 }) };
    }
  };
  /** The best new exercise for a muscle in a workout: one a goal needs, for a movement it lacks. */
  const pick = (r, d, m) => {
    const profile = placeFor(d, profiles);
    const planned = r.sessions.flatMap((x) => x.exercises.map((e) => e.exId));
    const pool = library.filter((e) => isAvailable(e, profile) && !prefs.exclude?.includes(e.id) && !hard.includes(e.id));
    const score = (e) => (planned.includes(e.id) ? 4 : 0) + (d.exercises.some((x) => byId(x.exId)?.pattern === e.pattern) ? 3 : 0) - (helps(e.id) ? 3 : 0) - (prefs.favourite?.includes(e.id) ? 2 : 0) - (e.type === 'compound' ? 1 : 0);
    const there = d.exercises.map((x) => byId(x.exId)).filter(Boolean);
    const mine = pool.filter((e) => e.primary === m && !there.includes(e) && goesWith(e, there));
    return worthwhile(mine).sort((a, b) => score(a) - score(b) || pool.indexOf(a) - pool.indexOf(b))[0];
  };
  /** Every way to do one more thing for a muscle. */
  const ways = (r, m) => r.sessions.filter((d) => !hold.includes(d.id)).flatMap((d) => {
    const own = d.exercises.filter((e) => e.muscle === m);
    const more = own.filter((e) => e.sets < 4).map((e) => ({ d: { ...d, exercises: L.patch(d.exercises, d.exercises.indexOf(e), { sets: e.sets + 1 }) }, exId: e.exId, price: 1 }));
    // Something new only goes where most of the workout goes with it: no squats on a back day for the sake of one deadlift.
    const suits = m === 'core' || sum(d.exercises, (e) => (e.muscle === m || WITH[m].includes(e.muscle) ? e.sets : 0)) * 2 >= setsOf(d.exercises);
    const ex = suits ? pick(r, d, m) : null;
    const [item] = ex ? L.add([], ex, ...styleFor(d, goal, settings)) : [];
    return [...more, ...(item ? [2, 3].map((sets) => ({ d: { ...d, exercises: insert(d.exercises, { ...item, sets }, ex.type) }, exId: ex.id, price: own.length ? 2 : 2.5 })) : [])];
  });

  let now = st.routine;
  for (let n = 0; n < 24; n++) {
    const start = missingSets(now);
    const best = under(now).flatMap((m) => ways(now, m)).flatMap((w) => eased(now, w.d, w.exId).flatMap((e) => {
      const next = swapIn(now, timed(e.d));
      const gain = start - missingSets(next);
      return gain > 0.01 ? [{ next, worth: gain / (w.price + e.cuts / 2) - estimateSessionSec(e.d, pace) / 1e5 }] : [];
    })).sort((a, b) => b.worth - a.worth).find(({ next }) => wrong(next).every((k) => was.has(k)));
    if (best) now = best.next;
    else if (extra < longer && under(now).length) extra = longer;
    else break;
  }
  const sessions = now.sessions.map((d) => (d === orig(d.id) ? d : { ...setExercises(orig(d.id), d.exercises), minutes: d.minutes }));
  const routine = { ...st.routine, sessions };
  return { routine, days: changes(st.routine.sessions, sessions), before: plannedSets(st.routine, args), after: plannedSets(routine, args), short, left: under(routine) };
}

/**
 * A plan that's just been made, as good as it gets in the time that was chosen: muscles spaced out, nothing the tweak card would want changed,
 * and every muscle as close to its target as it can be. Plan says what's still short, and what that would take.
 */
export function madeWell(routine, args) {
  let now = { ...routine, cards: spaced(routine, args) };
  const at = () => ({ ...args, st: { ...args.st, routine: now, dismissed: {} }, longer: 0 });
  // Filling a gap can open up a better fix, and the other way round.
  for (let n = 0; n < 4; n++) {
    const fixed = planCheck(at());
    if (fixed) now = fixed.routine;
    const full = topUp(at());
    const more = !!full?.days.some((d) => d.lines.length);
    if (more) now = full.routine;
    if (!more || !planCheck(at())) break;
  }
  return { ...now, sessions: now.sessions.map((d) => ({ ...d, tuned: false })) };
}

/** What changes in each workout. An exercise that changes workouts is said where it leaves, and where it goes. */
function changes(old, next) {
  const has = (d, id) => d.exercises.find((e) => e.exId === id);
  const gone = old.flatMap((d, i) => d.exercises.filter((e) => !has(next[i], e.exId)).map((e) => ({ e, d })));
  const come = next.flatMap((d, i) => d.exercises.filter((e) => !old[i] || !has(old[i], e.exId)).map((e) => ({ e, d })));
  const pairs = [];
  for (const g of gone) { const c = come.find((x) => x.e.exId === g.e.exId && !pairs.some((p) => p.c === x)); if (c) pairs.push({ g, c }); }
  return next.map((n, i) => {
    const d = old[i];
    if (!d) return { id: n.id, before: null, after: n, lines: n.exercises.map((e) => ({ type: 'in', exId: e.exId, sets: e.sets })) };
    const lines = [];
    for (const { e } of gone.filter((x) => x.d === d)) { const p = pairs.find((x) => x.g.e === e); lines.push(p ? { type: 'to', exId: e.exId, day: p.c.d.id } : { type: 'out', exId: e.exId }); }
    for (const { e } of come.filter((x) => x.d === n)) { const p = pairs.find((x) => x.c.e === e); lines.push(p ? { type: 'from', exId: e.exId, day: p.g.d.id } : { type: 'in', exId: e.exId, sets: e.sets }); }
    for (const e of n.exercises) {
      const o = has(d, e.exId);
      if (o && o.sets !== e.sets) lines.push({ type: 'sets', exId: e.exId, was: o.sets, sets: e.sets });
      if (o && (o.repMin !== e.repMin || o.repMax !== e.repMax)) lines.push({ type: 'reps', exId: e.exId, repMin: e.repMin, repMax: e.repMax });
    }
    const stay = (xs, other) => xs.filter((e) => has(other, e.exId))[0]?.exId;
    if (stay(n.exercises, d) !== stay(d.exercises, n)) lines.push({ type: 'first', exId: stay(n.exercises, d) });
    return { id: d.id, before: d, after: n, lines };
  });
}
