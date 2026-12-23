// The week as it really went: what's been missed, cut short or done as extra, and the best way to
// still cover everything. Pure. Only ever proposes; nothing changes until the user accepts.
//
// Session flags used here: skipped (won't happen), settled (its missing work has been dealt with),
// adapted (exercises differ from the usual plan, this week only).
import { MUSCLES, dayName, muscleGroups } from './data.js';
import { MUSCLE_PRIORITY, estimateSessionSec, orderSession, cleanGroups, isAvailable, suggestAlternatives, moveSession, maxExercises } from './engine.js';
import { musclesIn, splitKeyFor, dayCap } from './routine.js';
import { fillSession } from './fill.js';
import { isWorking } from './stats.js';
import { isAway } from './away.js';
import { addDays, clone } from './util.js';

/** Smaller gaps than this aren't worth interrupting anyone for. */
export const MIN_GAP = 3;
const RECOVERS_FAST = new Set(['core', 'calves']);
const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const sumSets = (xs) => xs.reduce((a, e) => a + e.sets, 0);
const addTo = (o, m, n) => { o[m] = (o[m] || 0) + n; };

function setsDone(w, exMuscle) {
  const out = {};
  for (const e of w.exercises || []) {
    const n = (e.sets || []).filter(isWorking).length;
    const m = exMuscle(e.exId);
    if (n && m) addTo(out, m, n);
  }
  return out;
}

/** Where the week stands. activeId: a session being trained right now, which is never touched. */
export function weekState({ plan, workouts, today, exMuscle, activeId = null }) {
  const end = addDays(plan.weekStart, 6);
  const week = workouts.filter((w) => w.date >= plan.weekStart && w.date <= end);
  const lifts = plan.sessions.filter((s) => s.kind !== 'cardio');
  const byId = Object.fromEntries(week.filter((w) => w.sessionId).map((w) => [w.sessionId, w]));
  const done = {};
  const trainedOn = {};
  for (const w of week) {
    for (const [m, n] of Object.entries(setsDone(w, exMuscle))) { addTo(done, m, n); (trainedOn[w.date] ||= new Set()).add(m); }
  }
  const missed = [];
  const short = [];
  const upcoming = [];
  const planned = {};
  for (const s of lifts) {
    for (const e of s.exercises) if (!(s.skipped && s.settled)) addTo(planned, e.muscle, e.sets);
    const w = byId[s.id];
    if (w) {
      if (s.settled) continue;
      // Compare by muscle, so swapping an exercise mid-workout doesn't count as missing it.
      const got = setsDone(w, exMuscle);
      const items = [];
      for (const m of musclesIn(s.exercises)) {
        const mine = s.exercises.filter((e) => e.muscle === m);
        let n = sumSets(mine) - (got[m] || 0);
        for (const e of [...mine].reverse()) { const k = Math.min(n, e.sets); if (k > 0) { items.push({ ...e, sets: k }); n -= k; } }
      }
      if (sumSets(items) >= MIN_GAP) short.push({ session: s, items });
    } else if (s.id === activeId) continue;
    else if (s.skipped || s.date < today) { if (!s.settled && s.exercises.length) missed.push({ session: s, items: clone(s.exercises) }); }
    else upcoming.push(s);
  }
  // Workouts outside the plan (quick workouts) that haven't been taken into account yet.
  const ids = new Set(lifts.map((s) => s.id));
  const counted = new Set(plan.counted || []);
  const extras = week.filter((w) => !ids.has(w.sessionId) && !counted.has(w.id) && (w.exercises || []).length);
  const extra = {};
  for (const w of extras) for (const [m, n] of Object.entries(setsDone(w, exMuscle))) addTo(extra, m, n);
  return { done, planned, trainedOn, missed, short, upcoming, extra, extraIds: extras.map((w) => w.id), end };
}

/** Done, still to come or at risk, for each muscle in the week's plan (plus anything else trained). */
export function muscleStatus(args) {
  const s = weekState(args);
  const active = args.plan.sessions.find((x) => x.id === args.activeId);
  const coming = new Set([...s.upcoming, ...(active ? [active] : [])].flatMap((x) => musclesIn(x.exercises)));
  const all = new Set([...args.plan.sessions.filter((x) => x.kind !== 'cardio' && !x.away).flatMap((x) => musclesIn(x.exercises)), ...(args.plan.lost || []), ...Object.keys(s.done)]);
  const out = { done: [], started: [], coming: [], risk: [] };
  for (const m of MUSCLES) {
    if (!all.has(m)) continue;
    out[s.done[m] ? (coming.has(m) ? 'started' : 'done') : coming.has(m) ? 'coming' : 'risk'].push(m);
  }
  return out;
}

/** Take n sets of a muscle out of a list, last exercise first. Never leaves a one-set exercise. */
function takeSets(xs, m, n) {
  const out = clone(xs);
  let left = n;
  for (const e of out.filter((x) => x.muscle === m).reverse()) {
    if (left <= 0) break;
    const k = Math.min(left, e.sets);
    e.sets -= k; left -= k;
    if (e.sets < 2) e.sets = 0;
  }
  return { xs: cleanGroups(out.filter((e) => e.sets > 0)), left };
}

/** The best plan for the rest of the week, or null when there's nothing worth saying. */
export function propose(args) {
  const { plan, today, focus = {}, library, profiles, prefs = {} } = args;
  if (plan.deload) return null; // a light week is meant to be light
  const st = weekState(args);
  const valueOf = (m) => (focus[m] === 'priority' ? 150 : 100);
  const profileOf = (id) => profiles.find((p) => p.id === id) || profiles[0];

  // Extra work covers missed work first.
  const extra = { ...st.extra };
  let owed = [...st.missed, ...st.short].flatMap((x) => x.items.map((e) => { const { group, ...rest } = e; return rest; }));
  for (const m of Object.keys(extra)) {
    const have = sumSets(owed.filter((e) => e.muscle === m));
    if (!have) continue;
    owed = takeSets(owed, m, extra[m]).xs;
    extra[m] = Math.max(0, extra[m] - have);
  }
  const eased = MUSCLES.filter((m) => extra[m] >= MIN_GAP && st.upcoming.some((s) => s.exercises.some((e) => e.muscle === m)));
  const owes = sumSets(owed) >= MIN_GAP;
  if (!owes && !eased.length) return null;

  const muscles = MUSCLES.filter((m) => st.planned[m]);
  const near = (m, date, sessions) => !RECOVERS_FAST.has(m) && [addDays(date, -1), addDays(date, 1)].some((d) => st.trainedOn[d]?.has(m)
    || sessions.some((s) => s.date === d && s.exercises.some((e) => e.muscle === m)));

  /** Fit a session into its time: fewer sets, then doubles, then the muscle that matters least here. */
  const trim = (s, sessions) => {
    const elsewhere = (m) => st.done[m] || sessions.some((x) => x !== s && x.exercises.some((e) => e.muscle === m));
    const keep = (m) => (focus[m] === 'priority' ? 1000 : 0) + (elsewhere(m) ? 0 : 500) - MUSCLE_PRIORITY.indexOf(m);
    const over = () => estimateSessionSec(s) > s.minutes * 60 || s.exercises.length > maxExercises(s.minutes, s.exercises.some((e) => e.group));
    const tooMany = () => s.exercises.length > maxExercises(s.minutes, s.exercises.some((e) => e.group));
    while (over() && s.exercises.length) {
      const count = (m) => s.exercises.filter((e) => e.muscle === m).length;
      const least = [...s.exercises].sort((a, b) => keep(a.muscle) - keep(b.muscle) || (a.type === 'compound') - (b.type === 'compound'));
      const big = least.filter((e) => e.sets > 2).sort((a, b) => b.sets - a.sets)[0];
      const double = [...s.exercises].reverse().filter((e) => count(e.muscle) > 1).sort((a, b) => count(b.muscle) - count(a.muscle) || keep(a.muscle) - keep(b.muscle))[0];
      if (big && !tooMany()) big.sets -= 1;
      else s.exercises = cleanGroups(s.exercises.filter((e) => e !== (double || least[0])));
    }
  };

  /** Put exercises for one muscle on a day, using what that day's equipment allows. */
  const place = (s, items) => {
    for (const it of items) {
      const prof = profileOf(s.profileId);
      let ex = library.find((e) => e.id === it.exId);
      if (!ex || !isAvailable(ex, prof)) ex = suggestAlternatives(it.exId, prof, library, prefs).find((e) => !s.exercises.some((x) => x.exId === e.id));
      if (!ex) continue;
      const same = s.exercises.find((e) => e.exId === ex.id);
      const room = dayCap(1) - sumSets(s.exercises.filter((e) => e.muscle === it.muscle));
      const n = Math.min(it.sets, room);
      if (n <= 0) continue;
      if (same) same.sets = Math.min(5, same.sets + n);
      else if (n > 1) s.exercises.push({ ...it, exId: ex.id, type: ex.type, sets: n });
    }
  };

  const insert = (sessions, items) => {
    for (const m of [...MUSCLE_PRIORITY].sort((a, b) => valueOf(b) - valueOf(a))) {
      const mine = items.filter((e) => e.muscle === m);
      if (!mine.length) continue;
      const fill = (s) => estimateSessionSec(s) / (s.minutes * 60);
      const cost = (s) => (near(m, s.date, sessions.filter((x) => x !== s)) ? 10 : 0) + (s.exercises.some((e) => e.muscle === m) ? -0.3 : 0) + fill(s);
      const day = [...sessions].sort((a, b) => cost(a) - cost(b) || (a.date < b.date ? -1 : 1))[0];
      if (day) place(day, mine);
    }
  };

  const finish = (sessions) => {
    for (const s of sessions) trim(s, sessions);
    for (const s of sessions) {
      if (!s.exercises.some((e) => e.group)) s.exercises = orderSession(s.exercises);
      s.splitKey = splitKeyFor(s.exercises);
      const before = st.upcoming.find((x) => x.id === s.id);
      const was = musclesIn(before.exercises).join();
      s.muscles = musclesIn(s.exercises);
      if (s.muscles.join() !== was) { s.name = dayName(s.muscles); delete s.named; } else { s.name = before.name; s.muscles = before.muscles || s.muscles; }
    }
    return sessions;
  };

  const ease = (sessions) => {
    for (const m of eased) {
      let left = extra[m];
      for (const s of sessions) { if (left <= 0) break; const r = takeSets(s.exercises, m, left); s.exercises = r.xs; left = r.left; }
    }
    return sessions;
  };

  /** A day that quick workouts already covered gets whatever has had the least work instead. */
  const refill = (sessions) => {
    for (const s of sessions) {
      if (s.exercises.length) continue;
      const load = { ...st.done };
      for (const x of sessions) for (const e of x.exercises) addTo(load, e.muscle, e.sets);
      const pick = [...MUSCLE_PRIORITY].filter((m) => !near(m, s.date, sessions) && !st.trainedOn[s.date]?.has(m)).sort((a, b) => (load[a] || 0) - (load[b] || 0)).slice(0, 2);
      s.exercises = fillSession({ minutes: s.minutes, muscles: pick, equipment: profileOf(s.profileId).equipment, goal: plan.goal, library, settings: args.settings, prefs, capOf: () => 8, maxSets: 4 }).exercises;
    }
    return sessions;
  };

  const score = (sessions, isLeave) => {
    let v = 0;
    for (const m of muscles) {
      const up = sumSets(sessions.flatMap((s) => s.exercises.filter((e) => e.muscle === m)));
      if ((st.done[m] || 0) + up >= 2) v += valueOf(m);
      v += Math.min(st.planned[m], (st.done[m] || 0) + up);
    }
    for (const s of sessions) {
      const before = st.upcoming.find((x) => x.id === s.id);
      for (const m of musclesIn(s.exercises)) if (near(m, s.date, sessions.filter((x) => x !== s))) v -= 20;
      if (!isLeave && musclesIn(before.exercises).join() !== musclesIn(s.exercises).join()) v -= 3;
      v -= 8 * Math.max(0, muscleGroups(musclesIn(s.exercises)).length - Math.max(3, muscleGroups(musclesIn(before.exercises)).length));
    }
    return v;
  };

  const leave = clone(st.upcoming);
  const options = [];
  if (st.upcoming.length) {
    const a = ease(clone(st.upcoming));
    insert(a, owed);
    options.push(finish(refill(a)));
    if (st.missed.length && owes) {
      // Everything moves along a day, and what's left over is shared out.
      const queue = [...st.missed.map((x) => x.session), ...ease(clone(st.upcoming))].map((s) => ({ exercises: s.exercises.map((e) => ({ ...e })) }));
      for (const [i] of st.missed.entries()) queue[i].exercises = queue[i].exercises.map((e) => ({ ...e, sets: Math.min(e.sets, sumSets(owed.filter((o) => o.exId === e.exId))) })).filter((e) => e.sets > 1);
      const full = queue.filter((q) => q.exercises.length);
      const b = clone(st.upcoming).map((s, i) => { const t = { ...s, exercises: [] }; const src = full[i]?.exercises || []; place(t, src.map(({ group, ...e }) => e)); return t; });
      insert(b, [...full.slice(b.length).flatMap((q) => q.exercises), ...st.short.flatMap((x) => x.items)].map(({ group, ...e }) => e));
      options.push(finish(refill(b)));
    }
  }
  const base = score(leave, true);
  const best = options.sort((a, b) => score(b) - score(a))[0];
  const better = !!best && (score(best) - base >= MIN_GAP || eased.length > 0);
  const changes = better ? best.map((s) => {
    const b = st.upcoming.find((x) => x.id === s.id);
    if (JSON.stringify(b.exercises) === JSON.stringify(s.exercises)) return null;
    return { id: s.id, date: s.date, before: b.name, after: s.name, sameMuscles: musclesIn(b.exercises).join() === musclesIn(s.exercises).join(), more: sumSets(s.exercises) >= sumSets(b.exercises), session: s };
  }).filter(Boolean) : [];
  const uncovered = (sessions) => muscles.filter((m) => !st.done[m] && !sessions.some((s) => s.exercises.some((e) => e.muscle === m)));

  // A whole missed session can also simply move to a free day.
  const first = st.missed[0]?.session || null;
  let days = [];
  if (first && owes) {
    const busy = new Set([...plan.sessions.filter((s) => s.kind !== 'cardio' && !s.skipped && s.date >= today).map((s) => s.date), ...Object.keys(st.trainedOn), first.date]);
    for (let d = today; d <= st.end; d = addDays(d, 1)) if (!busy.has(d)) days.push(d);
    const rested = days.filter((d) => !musclesIn(first.exercises).some((m) => near(m, d, st.upcoming)));
    if (rested.length) days = rested;
  }
  // Nothing better to offer and nothing left out: say nothing.
  if (!changes.length && !days.length && !uncovered(leave).length) return null;
  if (!owes && !changes.length) return null;
  return {
    missed: st.missed.map((x) => x.session), short: st.short.map((x) => ({ session: x.session, muscles: musclesIn(x.items) })), eased,
    changes, days, lost: uncovered(changes.length ? best : leave), atRisk: uncovered(leave),
    settle: [...st.missed, ...st.short].map((x) => x.session.id), counted: st.extraIds, moveId: days.length ? first.id : null,
  };
}

function settle(plan, p, lost) {
  const out = clone(plan);
  for (const s of out.sessions) if (p.settle.includes(s.id)) s.settled = true;
  out.counted = [...new Set([...(out.counted || []), ...p.counted])];
  out.lost = lost;
  return out;
}

/** Accept the proposal, for this week only. */
export function applyProposal(plan, p) {
  const out = settle(plan, p, p.lost);
  const gone = new Set(p.missed.map((s) => s.id));
  out.sessions = out.sessions.map((s) => {
    if (gone.has(s.id)) return { ...s, skipped: true };
    const c = p.changes.find((x) => x.id === s.id);
    return c ? { ...clone(c.session), adapted: true } : s;
  });
  out.adapted = true;
  return out;
}

/** Keep the week as it is and stop asking about this. */
export const leaveWeek = (plan, p) => settle(plan, p, p.atRisk);

/** Do a missed session on another day instead. */
export function moveMissed(plan, id, date) {
  const p = clone(plan);
  const s = p.sessions.find((x) => x.id === id);
  s.skipped = false;
  s.settled = false;
  const r = moveSession(p, id, date);
  return r.ok ? r.plan : plan;
}

/** The latest missed cardio session and the days it could move to. */
export function missedCardio({ plan, workouts, today }) {
  if (plan.deload) return null;
  const end = addDays(plan.weekStart, 6);
  const cardio = plan.sessions.filter((s) => s.kind === 'cardio');
  const done = (s) => workouts.some((w) => w.sessionId === s.id);
  const extra = workouts.filter((w) => w.date >= plan.weekStart && w.date <= end && !w.sessionId && (w.cardio || []).length).length;
  const missed = cardio.filter((s) => s.date < today && !s.skipped && !s.settled && !done(s)).slice(extra);
  if (!missed.length) return null;
  const s = missed[missed.length - 1];
  const busy = new Set(cardio.filter((x) => x !== s && !x.skipped).map((x) => x.date));
  const days = [];
  for (let d = today; d <= end; d = addDays(d, 1)) if (!busy.has(d)) days.push(d);
  return days.length ? { session: s, days } : null;
}

/** Planned muscles that got no work at all in a week. Empty after a week off, when nothing stands out. */
export function untrained(plan, workouts, exMuscle) {
  if (!plan) return [];
  const end = addDays(plan.weekStart, 6);
  const done = {};
  for (const w of workouts) if (w.date >= plan.weekStart && w.date <= end) for (const [m, n] of Object.entries(setsDone(w, exMuscle))) addTo(done, m, n);
  const want = MUSCLES.filter((m) => plan.sessions.some((s) => s.kind !== 'cardio' && s.exercises.some((e) => e.muscle === m)) || plan.lost?.includes(m));
  const out = want.filter((m) => !done[m]);
  return total(done) && out.length <= want.length / 2 ? out : [];
}

/** Start a week with what last week missed: those exercises go first on the first day that has them. */
export function bringForward(plan, muscles) {
  const p = clone(plan);
  const moved = [];
  for (const m of muscles) {
    const s = p.sessions.find((x) => x.kind !== 'cardio' && x.exercises.some((e) => e.muscle === m));
    if (!s) continue;
    const groups = new Set(s.exercises.filter((e) => e.muscle === m && e.group).map((e) => e.group));
    const up = (e) => e.muscle === m || (e.group && groups.has(e.group));
    s.exercises = [...s.exercises.filter(up), ...s.exercises.filter((e) => !up(e))];
    moved.push(m);
  }
  if (moved.length) p.first = moved;
  return p;
}

/** Every other workout in this week's plan that could be done today. `done` ones can be repeated. */
export function otherWorkouts(plan, workouts, today) {
  const done = (s) => workouts.some((w) => w.sessionId === s.id);
  return plan.sessions.filter((s) => (done(s) ? true : s.date !== today && !(s.skipped && s.settled))).map((session) => ({ session, done: done(session) }));
}

/**
 * Do a planned session today instead. Whatever was planned today takes its place: the other day if that is still
 * to come, else the next free day, else it stays today too. Returns {plan, displaced: {name, date}|null}.
 */
export function doToday(plan, id, today, workouts) {
  const p = clone(plan);
  const end = addDays(p.weekStart, 6);
  const s = p.sessions.find((x) => x.id === id);
  const from = s.date;
  const done = (x) => workouts.some((w) => w.sessionId === x.id);
  const out = p.sessions.find((x) => x !== s && x.date === today && x.kind === s.kind && !x.skipped && !done(x));
  Object.assign(s, { date: today, skipped: false, settled: false });
  if (out) {
    const free = (d) => !p.sessions.some((x) => x.date === d && x.kind === s.kind && !x.skipped);
    if (from > today) out.date = from;
    else for (let d = addDays(today, 1); d <= end; d = addDays(d, 1)) if (free(d)) { out.date = d; break; }
  }
  p.sessions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'lift' ? -1 : 1));
  p.edited = true;
  return { plan: p, displaced: out ? { name: out.name, date: out.date } : null };
}

// ---------- Moving a session to another day ----------

/** Why nothing can be moved onto a day: 'past', 'away' or 'done'. Null when it's open. ctx: {today, workouts, away, activeId} */
export function dayLock(plan, date, { today, workouts, away = [], activeId = null }) {
  if (date < today) return 'past';
  if (isAway(away, date)) return 'away';
  return plan.sessions.some((s) => s.date === date && (s.id === activeId || workouts.some((w) => w.sessionId === s.id))) ? 'done' : null;
}

export const canMove = (s, { workouts, activeId = null }) => !s.skipped && s.id !== activeId && !workouts.some((w) => w.sessionId === s.id);

/**
 * Move a session to another day of its week. If something is already there, the two swap; start times stay with the day.
 * Returns {ok, plan, swapped: name|null} or {ok: false, reason, other?}. 'late': a missed session can't push another into the past.
 */
export function moveTo(plan, id, date, ctx) {
  const p = clone(plan);
  const s = p.sessions.find((x) => x.id === id);
  if (!s || !canMove(s, ctx) || s.date === date) return { ok: false, reason: 'same' };
  const lock = dayLock(plan, date, ctx);
  if (lock) return { ok: false, reason: lock };
  const there = p.sessions.filter((x) => x.date === date && canMove(x, ctx));
  const stays = p.sessions.filter((x) => x !== s && x.date === s.date && !x.skipped);
  let other = there.find((x) => x.kind === s.kind);
  if (other && s.date < ctx.today) return { ok: false, reason: 'late', other: other.name };
  // Lifting and cardio swap too, unless that would leave two of a kind on one day or put one in the past.
  if (!other && there.length === 1 && s.date >= ctx.today && !stays.some((x) => x.kind === there[0].kind)) other = there[0];
  if (other) { other.date = s.date; [s.startTime, other.startTime] = [other.startTime, s.startTime]; }
  s.date = date;
  s.settled = false;
  p.sessions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'lift' ? -1 : 1));
  p.edited = true;
  return { ok: true, plan: p, swapped: other?.name || null };
}
