// Evening out a plan someone made themselves: too much one day, too little the next, and goals that aren't being trained.
// It keeps what's there wherever it can. The workouts, their order and the rest days never change. Pure and deterministic.
import { LEGS, MUSCLES, findExercise } from './data.js';
import { cleanGroups, estimateSessionSec, isAvailable, maxExercises, weeklyTargets, WARMUP_SEC, SEC_PER_SET, CHANGEOVER_SEC } from './engine.js';
import { cardsOf, mostOf } from './schedule.js';
import { setExercises, list as L } from './routine.js';
import { activeGoals, goalEdits, goalRole, liftFor } from './goals.js';
import { applyEdits } from './coach.js';
import { keepIds } from './ideas.js';
import { notYet } from './quick.js';
import { goalFor } from './streak.js';
import { clone, weekStart } from './util.js';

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

/**
 * The plan, evened out: {routine, changed, short: [muscles], days: [{id, before, after, lines}], goals: [{goal, exId, days: [ids]}]}.
 * short: muscles that still get far too little, because nothing here suits them or has room.
 * lines: what changes that day, [{type: 'in'|'out'|'to'|'from'|'sets'|'reps'|'first', exId, sets?, was?, day?}].
 * args are the coach's: planCtx(st) with st, today.
 */
export function balancePlan(args) {
  const old = args.st.routine;
  let r = once(args);
  // Making room can open up a place for something, so look again until it settles: asking twice never gives a second answer.
  for (let n = 0, more = r; more.changed && n < 4; n++) { more = once({ ...args, st: { ...args.st, routine: more.routine } }); if (more.changed) r = more; }
  return { ...r, changed: r.routine.sessions.some((d, k) => JSON.stringify(d.exercises) !== JSON.stringify(old.sessions[k].exercises)), days: changes(old.sessions, r.routine.sessions) };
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
  const days = cost(first) - won.now < WORTH ? first : won.days;

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const sessions = was.sessions.map((d) => { const n = days.find((x) => x.id === d.id); return same(d.exercises, n.exercises) ? d : setExercises(d, n.exercises); });
  const got = (m) => week(sum(sessions, (d) => times[d.id] * sum(d.exercises, (e) => (e.muscle === m ? e.sets : 0))));
  return { routine: { ...st.routine, sessions }, short: MUSCLES.filter((m) => focus?.[m] !== 'minimal' && got(m) < need[m].min * SHORT), changed: sessions.some((d) => !was.sessions.includes(d)),
    goals: start.lifts.map((l) => ({ ...l, days: sessions.filter((d) => d.exercises.some((e) => e.exId === l.exId)).map((d) => d.id) })) };
}

/** What changes in each workout. An exercise that changes workouts is said where it leaves, and where it goes. */
function changes(old, next) {
  const has = (d, id) => d.exercises.find((e) => e.exId === id);
  const gone = old.flatMap((d, i) => d.exercises.filter((e) => !has(next[i], e.exId)).map((e) => ({ e, d })));
  const come = next.flatMap((d, i) => d.exercises.filter((e) => !has(old[i], e.exId)).map((e) => ({ e, d })));
  const pairs = [];
  for (const g of gone) { const c = come.find((x) => x.e.exId === g.e.exId && !pairs.some((p) => p.c === x)); if (c) pairs.push({ g, c }); }
  return old.map((d, i) => {
    const n = next[i];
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
