// Evening out a plan someone made themselves: too much one day, too little the next, and goals that aren't being trained.
// It keeps what's there wherever it can. The schedule changes only when it has to: the same muscles two days running, or something
// no workout suits. Pure and deterministic.
import { LEGS, MUSCLES, findExercise } from './data.js';
import { cleanGroups, estimateSessionSec, isAvailable, maxExercises, weeklyTargets, WARMUP_SEC, SEC_PER_SET, CHANGEOVER_SEC } from './engine.js';
import { cardsOf, mostDays, mostOf, newCard } from './schedule.js';
import { fillDay, newDay, setExercises, list as L } from './routine.js';
import { cardsNow, lastDone } from './rotation.js';
import { activeGoals, goalEdits, goalRole, liftFor } from './goals.js';
import { applyEdits } from './coach.js';
import { keepIds } from './ideas.js';
import { notYet } from './quick.js';
import { goalFor } from './streak.js';
import { clone, daysBetween, weekStart } from './util.js';

/** Muscles that go well together, so a workout stays about something. Core goes anywhere. */
const WITH = { chest: ['shoulders', 'triceps'], back: ['biceps'], shoulders: ['chest', 'triceps'], biceps: ['back', 'triceps'], triceps: ['chest', 'shoulders', 'biceps'], core: MUSCLES,
  ...Object.fromEntries(LEGS.map((m) => [m, LEGS])) };
/** Better by less than this isn't worth changing a plan for. */
const WORTH = 4;
/** Workouts this many sets apart are as good as even. */
const EVEN = 2;
/** Less than this share of what a muscle needs in a week is worth saying. */
const SHORT = 0.55;
const MOST_IN_ONE = 12; // sets for one muscle in one workout
const setsOf = (xs) => xs.reduce((a, e) => a + e.sets, 0);
const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const bare = ({ group, ...e }) => e;

/** How many days apart two workouts ever get in the schedule, rest days counted. */
function apart(routine, a, b) {
  const cs = cardsOf(routine);
  const at = (id) => cs.map((c, i) => (c.day === id ? i : -1)).filter((i) => i >= 0);
  return Math.min(...at(a).flatMap((i) => at(b).map((j) => { const k = Math.abs(i - j); return Math.min(k, cs.length - k); })));
}

/** After the others for its muscle, or after the big lifts if it's one. Never inside a superset. */
function insert(xs, item, type) {
  let at = xs.map((e) => e.muscle).lastIndexOf(item.muscle);
  if (at < 0) at = type === 'compound' ? xs.map((e) => e.type).lastIndexOf('compound') : xs.length - 1;
  while (at >= 0 && xs[at].group && xs[at + 1]?.group === xs[at].group) at++;
  return [...xs.slice(0, at + 1), item, ...xs.slice(at + 1)];
}

/**
 * Every goal's lift in the plan, with the reps that suit it: twice each time round where there's a workout that suits it, at least two days apart.
 * It takes the place of nothing here. Making room is part of evening out.
 */
function withGoals(routine, goals, ctx) {
  let r = routine;
  const { library, profiles, workouts, settings } = ctx;
  const lifts = [];
  for (const g of goals) {
    const kinds = (types) => { r = applyEdits(r, goalEdits(r, g, ctx).filter((e) => types.includes(e.type)), ctx); };
    kinds(['swap', 'drop']); // a stand-in until the first full one
    const lift = (d) => liftFor(g, { library, settings, workouts, can: (e) => isAvailable(e, profiles.find((p) => p.id === d.profileId) || profiles[0]) && !ctx.prefs.exclude?.includes(e.id) });
    const on = () => r.sessions.filter((d) => d.exercises.some((e) => e.exId === lift(d)?.exId));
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
      const [best] = r.sessions.filter((d) => !has.includes(d) && lift(d) && has.every((x) => apart(r, x.id, d.id) >= 2)).map((d) => [d, suits(d) - setsOf(d.exercises) / 100]).filter(([, s]) => s > 5 || !has.length).sort((a, b) => b[1] - a[1]);
      if (!best) break;
      const item = lift(best[0]);
      r = { ...r, sessions: r.sessions.map((d) => (d === best[0] ? { ...d, exercises: [item, ...d.exercises] } : d)) };
    }
    kinds(['reps']);
    lifts.push({ goal: g, exId: (on()[0] && lift(on()[0]).exId) || null });
  }
  // Goals come first in a workout, while they're fresh. Two in one keep the order they're in.
  const ids = lifts.map((l) => l.exId);
  const sessions = r.sessions.map((d) => {
    const mine = d.exercises.filter((e) => ids.includes(e.exId));
    return mine.every((e, i) => d.exercises[i] === e) ? d : { ...d, exercises: cleanGroups([...mine.map(bare), ...d.exercises.filter((e) => !mine.includes(e))]) };
  });
  return { routine: { ...r, sessions }, lifts };
}

// ---------- The schedule ----------

/** These recover quickly enough to train two days running. */
const QUICK = ['core', 'calves'];
/** Hard sets for a muscle, on both of two days running, before it's worth saying. */
const CLOSE = 4;

/** How hard a workout works each muscle: its own sets, and half for muscles that only help. */
function loads(d, library) {
  const out = {};
  for (const e of d.exercises) {
    out[e.muscle] = (out[e.muscle] || 0) + e.sets;
    for (const m of (library.find((x) => x.id === e.exId) || findExercise(e.exId))?.secondary || []) out[m] = (out[m] || 0) + e.sets / 2;
  }
  return out;
}

/** Workouts a day apart, going round, that work the same muscles hard: [{a, b, muscles, bad}], a then b. */
function clashes(cards, load) {
  const out = [];
  const n = cards.length;
  for (let i = 0; i < (n > 1 ? n : 0); i++) {
    const [a, b] = [cards[i].day, cards[(i + 1) % n].day];
    if (!a || !b) continue;
    const both = MUSCLES.filter((m) => !QUICK.includes(m)).map((m) => [m, Math.min(load[a][m] || 0, load[b][m] || 0)]).filter(([, x]) => x > 2.5);
    if (both.length) out.push({ a, b, muscles: both.filter(([, x]) => x >= CLOSE).map(([m]) => m), bad: sum(both, ([, x]) => x - 2.5) });
  }
  return out;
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

/** A workout for muscles nothing in the plan suits, such as legs when there's no leg day, or a goal with nowhere to go. Null when there's no need. */
function missing(routine, ctx, need) {
  const { st, focus, library } = ctx;
  const all = routine.sessions;
  const wants = new Set(activeGoals(st.liftGoals).filter((g) => !ctx.prefs.exclude?.includes(g.exId)).map((g) => library.find((e) => e.id === g.exId)?.primary));
  const suits = (m) => all.some((d) => d.exercises.some((e) => e.muscle === m || WITH[m].includes(e.muscle)));
  const muscles = MUSCLES.filter((m) => (focus?.[m] !== 'minimal' || wants.has(m)) && !suits(m));
  if (!muscles.length) return null;
  const like = all[0];
  const sets = (m) => sum(all, (d) => sum(d.exercises, (e) => (e.muscle === m ? e.sets : 0)));
  const mates = MUSCLES.filter((m) => m !== 'core' && !muscles.includes(m) && muscles.some((x) => WITH[x].includes(m)) && sets(m) < need[m].min / 2);
  const day = newDay({ muscles: MUSCLES.filter((m) => muscles.includes(m) || mates.includes(m)), profileId: like.profileId, minutes: like.minutes });
  const out = fillDay(day, all, { ...ctx, prefs: { ...ctx.prefs, exclude: [...(ctx.prefs.exclude || []), ...notYet({ goals: st.liftGoals, workouts: st.workouts, known: all.flatMap((d) => d.exercises.map((e) => e.exId)) })] } }).day;
  return out.exercises.length ? { ...out, tuned: true } : null;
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
/** The best place for one more workout: away from the same muscles, in the shortest run. A rest day comes with it if that run would be too long, or it's only the second. */
function fitIn(cards, day, load, goal) {
  const best = (list, card) => list.map((_, i) => [...list.slice(0, i + 1), card, ...list.slice(i + 1)])
    .map((l, i) => [l, sum(clashes(l, load), (c) => c.bad) + longest(l) - i / 100]).sort((a, b) => a[1] - b[1])[0][0];
  const list = best(cards, newCard(day.id));
  const work = list.filter((c) => c.day).length;
  return (cards.length === 1 || longest(list) > Math.max(3, longest(cards))) && mostDays(work, list.length - work + 1) >= goal ? best(list, newCard()) : list;
}

/**
 * The plan, evened out: {routine, changed, short: [muscles], days: [{id, before, after, lines}], goals: [{goal, exId, days: [ids]}], schedule}.
 * short: muscles that still get far too little, because nothing here suits them or has room.
 * lines: what changes that day, [{type: 'in'|'out'|'to'|'from'|'sets'|'reps'|'first', exId, sets?, was?, day?}]. before is null for a new workout.
 * schedule: {before, after: cards, next one first, moved: [the fewest cards that explain it], fixed: clashes that go, left: those that stay}. routine.cards only changes when it does.
 * keep: true to leave the schedule as it is: no moving and nothing new. args are the coach's: planCtx(st) with st, today.
 */
export function balancePlan({ keep = false, ...args }) {
  const { st, today, library } = args;
  const old = st.routine;
  const ctx = { ...args, prefs: args.prefs || {}, workouts: st.workouts };
  const start = cardsNow(st, today);
  const need = weeklyTargets(args.goal, args.focus);
  const last = lastDone(st);
  const ago = Object.fromEntries(Object.entries(last).map(([id, l]) => [id, daysBetween(l.date, today)]));
  const weekly = goalFor(st.game.goals, weekStart(today));
  const loadOf = (r) => Object.fromEntries(r.sessions.map((d) => [d.id, loads(d, library)]));
  let now = { ...old, cards: start };
  let r = null;
  // One change can open up another, so look again until it settles: asking twice never gives a second answer.
  for (let n = 0; n < 6; n++) {
    const was = now;
    for (let k = 0; !keep && k < 2; k++) {
      const day = missing(now, ctx, need);
      if (!day) break;
      const sessions = [...now.sessions, day];
      now = { ...now, sessions, cards: fitIn(now.cards, day, loadOf({ sessions }), weekly) };
    }
    if (!keep) now = { ...now, cards: reorder(now.cards, loadOf(now), { ago, goal: weekly }) };
    const next = once({ ...args, st: { ...st, routine: now } });
    now = next.routine;
    if (!r || next.changed || was.cards !== now.cards) r = next;
    if (!next.changed && n && was.cards === now.cards) break;
  }
  const same = now.cards.length === start.length && now.cards.every((c, i) => c === start[i]);
  const [before, after] = [clashes(start, loadOf(old)), clashes(now.cards, loadOf(now))].map((l) => l.filter((c) => c.muscles.length));
  const stays = start.filter((c) => now.cards.includes(c));
  return { ...r, routine: { ...now, cards: same ? old.cards : now.cards }, days: changes(old.sessions, now.sessions),
    changed: !same || JSON.stringify(old.sessions.map((d) => d.exercises)) !== JSON.stringify(now.sessions.map((d) => d.exercises)),
    schedule: { before: start, after: now.cards, changed: !same, moved: movedIn(stays, now.cards), fixed: before.filter((c) => !after.some((x) => x.a === c.a && x.b === c.b)), left: after } };
}

function once({ st, today, ...rest }) {
  const ctx = { ...rest, st, today, workouts: st.workouts, prefs: rest.prefs || {} };
  const { library, profiles, goal, focus, settings, prefs, supersets } = ctx;
  const was = clone(st.routine);
  const byId = (id) => library.find((e) => e.id === id) || findExercise(id);
  const no = new Set(prefs.exclude || []);
  const hard = notYet({ goals: st.liftGoals, workouts: st.workouts, known: was.sessions.flatMap((d) => d.exercises.map((e) => e.exId)) });
  const goals = activeGoals(st.liftGoals).filter((g) => !no.has(g.exId) && byId(g.exId));
  const start = withGoals(was, goals, ctx);
  const goalIds = start.lifts.map((l) => l.exId).filter(Boolean);
  const keep = new Set([...keepIds(st, library), ...goalIds]);
  const fav = new Set(prefs.favourite || []);
  const role = Object.fromEntries(library.map((e) => [e.id, goalRole(e.id, { goals, library, workouts: st.workouts })?.kind]));

  // What each muscle needs in a week, with a bit more for those a goal is built on.
  const lead = Object.fromEntries(goals.map((g) => [byId(g.exId).primary, 'priority']));
  const need = weeklyTargets(goal, { ...focus, ...lead });
  const perWeek = Math.min(goalFor(st.game.goals, weekStart(today)), mostOf(was));
  const cards = cardsOf(was).filter((c) => c.day);
  const times = Object.fromEntries(was.sessions.map((d) => [d.id, cards.filter((c) => c.day === d.id).length]));
  const week = (n) => (n * perWeek) / cards.length;

  const place = Object.fromEntries(was.sessions.map((d) => [d.id, profiles.find((p) => p.id === d.profileId) || profiles[0]]));
  const pool = Object.fromEntries(was.sessions.map((d) => [d.id, library.filter((e) => isAvailable(e, place[d.id]) && !no.has(e.id) && !hard.includes(e.id))]));
  const slots = (d) => maxExercises(d.minutes, supersets);

  // How big each workout should be: the same share of what the plan has now, but enough for every muscle and no more than fits.
  const rests = was.sessions.flatMap((d) => d.exercises.map((e) => e.restSec)).sort((a, b) => a - b);
  const rest1 = rests[Math.floor(rests.length / 2)] || 60;
  const fits = (d) => Math.min(slots(d) * 3.5, (d.minutes * 60 - WARMUP_SEC) / (SEC_PER_SET + rest1 + CHANGEOVER_SEC / 3.5));
  const there = MUSCLES.filter((m) => was.sessions.some((d) => d.exercises.some((e) => e.muscle === m)));
  const enough = Math.max(sum(start.routine.sessions, (d) => setsOf(d.exercises)) / was.sessions.length, sum(there, (m) => need[m].min) / perWeek);
  const usual = sum(was.sessions, (d) => d.minutes) / was.sessions.length;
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
      c += 0.15 * Math.max(0, Math.abs(n - size[d.id]) - EVEN) ** 2;
      c += Math.max(0, estimateSessionSec(d) / 60 - d.minutes) * 1.5 + Math.max(0, d.exercises.length - slots(d)) * 6 + Math.max(0, 3 - d.exercises.length) * 4;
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
    return all.filter((e) => e.primary === m && !d.exercises.some((x) => x.exId === e.id)).sort((a, b) => score(a) - score(b) || all.indexOf(a) - all.indexOf(b))[0];
  };
  /** Every way to change one thing. */
  const options = (days, strict) => {
    const out = [];
    const put = (...pairs) => out.push(days.map((d) => { const p = pairs.find(([x]) => x === d); return p ? { ...d, exercises: p[1] } : d; }));
    for (const d of days) {
      d.exercises.forEach((e, i) => {
        if (e.sets > (keep.has(e.exId) ? 3 : 2) && !goalIds.includes(e.exId)) put([d, L.patch(d.exercises, i, { sets: e.sets - 1 })]);
        if (e.sets < 4) put([d, L.patch(d.exercises, i, { sets: e.sets + 1 })]);
        if (keep.has(e.exId)) return;
        const less = L.remove(d.exercises, i);
        put([d, less]);
        for (const x of days) {
          if (x === d || x.exercises.some((y) => y.exId === e.exId) || !isAvailable(byId(e.exId), place[x.id])) continue;
          if (strict ? about[x.id].includes(e.muscle) : goes(e.muscle, x.id)) put([d, less], [x, insert(x.exercises, bare(e), e.type)]);
        }
      });
      for (const m of MUSCLES) {
        if (!(strict ? about[d.id].includes(m) : goes(m, d.id))) continue;
        const ex = pick(d, m);
        if (ex) put([d, insert(d.exercises, L.add([], ex, goal, settings)[0], ex.type)]);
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
  const light = (days) => MUSCLES.filter((m) => focus?.[m] !== 'minimal' && week(sum(days, (d) => times[d.id] * sum(d.exercises, (e) => (e.muscle === m ? e.sets : 0)))) < need[m].min * SHORT);
  const days = cost(first) - won.now < WORTH && light(won.days).length >= light(first).length ? first : won.days;

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const sessions = was.sessions.map((d) => { const n = days.find((x) => x.id === d.id); return same(d.exercises, n.exercises) ? d : setExercises(d, n.exercises); });
  return { routine: { ...st.routine, sessions }, short: light(sessions), changed: sessions.some((d) => !was.sessions.includes(d)),
    goals: start.lifts.map((l) => ({ ...l, days: sessions.filter((d) => d.exercises.some((e) => e.exId === l.exId)).map((d) => d.id) })) };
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
