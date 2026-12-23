// Learns from what really happens and suggests changes to the plan. Pure: only ever proposes.
// Every suggestion shows its evidence, and nothing changes until it's accepted. At most one a week.
// st.coach = { log: [{key, date, answer}], trials: [...] }
import { MUSCLE_LABEL } from './data.js';
import { MUSCLE_PRIORITY, cleanGroups, estimateSessionSec, isAvailable } from './engine.js';
import { dayIdOf, freeWeekdays, list as L, musclesIn, setExercises, setMuscles } from './routine.js';
import { isWorking } from './stats.js';
import { isAwayWeek } from './away.js';
import { activeGoals, goalEdits, pausedNow, status } from './goals.js';
import { addDays, clone, daysBetween, fmtDate, weekStart, weekday } from './util.js';
import { fmtWeight } from './units.js';

export const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** After an answer, the same suggestion stays quiet for this long. */
export const QUIET_DAYS = 56;
const MIN_WEEKS = 4;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const lower = (s) => s[0].toLowerCase() + s.slice(1);

/** Full weeks before this one that say something about habits, newest first: not away, not a lighter week. */
export function normalWeeks(st, today, max = 8) {
  const out = [];
  const first = st.workouts.reduce((a, w) => (w.date < a ? w.date : a), today);
  for (let wk = addDays(weekStart(today), -7); wk >= weekStart(first) && out.length < max; wk = addDays(wk, -7)) {
    const plan = st.plans[wk];
    if (!plan || plan.deload || isAwayWeek(st.away, wk)) continue;
    const end = addDays(wk, 6);
    out.push({ wk, plan, workouts: st.workouts.filter((w) => w.date >= wk && w.date <= end) });
  }
  return out;
}

// ---------- Changes to the plan ----------

/** Take sets, then spare exercises, out of a day until it fits. Small lifts give way first; no muscle is lost. */
export function trimDay(day, sec, focus = {}, keep = null) {
  const d = { ...day, exercises: clone(day.exercises) };
  const rank = (e) => (focus[e.muscle] === 'priority' ? -100 : 0) + (e.type === 'compound' ? 0 : 20) + MUSCLE_PRIORITY.indexOf(e.muscle);
  while (estimateSessionSec(d) > sec) {
    const byLeast = d.exercises.filter((e) => e.exId !== keep).sort((a, b) => rank(b) - rank(a));
    const big = byLeast.filter((e) => e.sets > 2).sort((a, b) => b.sets - a.sets)[0];
    const spare = byLeast.find((e) => d.exercises.filter((x) => x.muscle === e.muscle).length > 1);
    if (big) big.sets -= 1;
    else if (spare) d.exercises = cleanGroups(d.exercises.filter((e) => e !== spare));
    else break;
  }
  return d;
}

/**
 * Apply edits to the weekly plan. Each names a day by id:
 *   weekday {to} · minutes {to} · trim {sec, keep} · add {item} · first {exId} · reps {exId, repMin, repMax} · sets {exId, by} · swap {exId, to} · put {exId, item} · drop {exId} · removeDay
 * ctx is planCtx() from the views.
 */
export function applyEdits(routine, edits, ctx) {
  const r = clone(routine);
  for (const e of edits) {
    const i = r.sessions.findIndex((d) => d.id === e.dayId);
    if (i < 0) continue;
    const d = r.sessions[i];
    const k = d.exercises.findIndex((x) => x.exId === e.exId);
    if (e.type === 'weekday') { if (freeWeekdays(r, d.id).includes(e.to)) d.weekday = e.to; continue; }
    if (e.type === 'minutes') { d.minutes = e.to; continue; }
    if (e.type === 'removeDay') {
      r.sessions.splice(i, 1);
      const left = d.muscles.filter((m) => !r.sessions.some((x) => x.muscles.includes(m)));
      if (left.length && r.sessions.length) {
        const j = r.sessions.reduce((b, x, n) => (x.muscles.length < r.sessions[b].muscles.length ? n : b), 0);
        r.sessions[j] = setMuscles(r.sessions[j], [...r.sessions[j].muscles, ...left], r.sessions.filter((_, n) => n !== j), ctx);
      }
      continue;
    }
    let xs = d.exercises;
    if (e.type === 'trim') xs = trimDay(d, e.sec, ctx.focus, e.keep).exercises;
    else if (e.type === 'add') { if (k >= 0) continue; xs = [{ ...e.item }, ...xs]; }
    else if (k < 0) continue;
    else if (e.type === 'sets') xs = xs[k].sets + e.by < 1 ? L.remove(xs, k) : L.patch(xs, k, { sets: xs[k].sets + e.by });
    else if (e.type === 'first') { const it = xs[k]; const rest = xs.filter((_, n) => n !== k); xs = cleanGroups([(({ group, ...x }) => x)(it), ...rest]); }
    else if (e.type === 'reps') xs = L.patch(xs, k, { repMin: e.repMin, repMax: e.repMax });
    else if (e.type === 'drop') xs = L.remove(xs, k);
    else if (e.type === 'put') xs = xs.map((x, n) => (n === k ? { ...e.item, ...(x.group ? { group: x.group } : {}) } : x));
    else if (e.type === 'swap') {
      const ex = ctx.library.find((x) => x.id === e.to);
      if (!ex || xs.some((x) => x.exId === e.to)) continue;
      xs = L.swap(xs, k, ex, ctx.goal, ctx.settings);
    }
    r.sessions[i] = setExercises(d, xs);
  }
  r.sessions.sort((a, b) => a.weekday - b.weekday);
  return r;
}

/** What changes between two versions of the plan, in plain words. */
export function describe(before, after, name) {
  const out = [];
  for (const d of before.sessions) {
    const n = after.sessions.find((x) => x.id === d.id);
    const day = DAY[d.weekday - 1];
    if (!n) { out.push(`${day}'s ${lower(d.name)} goes`); continue; }
    if (n.weekday !== d.weekday) out.push(`${d.name} moves from ${day} to ${DAY[n.weekday - 1]}`);
    if (n.minutes !== d.minutes) out.push(`${day}: ${d.minutes} becomes ${n.minutes} minutes`);
    const gone = d.exercises.filter((e) => !n.exercises.some((x) => x.exId === e.exId));
    const added = n.exercises.filter((e) => !d.exercises.some((x) => x.exId === e.exId));
    for (const e of gone) {
      const k = added.findIndex((x) => x.muscle === e.muscle);
      if (k >= 0) out.push(`${day}: ${name(e.exId)} becomes ${lower(name(added.splice(k, 1)[0].exId))}`);
      else out.push(`${day}: ${lower(name(e.exId))} comes out`);
    }
    if (added.length > 2) out.push(`${day}: adds ${added.length} exercises for ${musclesIn(added).map((m) => MUSCLE_LABEL[m].toLowerCase()).join(', ')}`);
    else for (const e of added) out.push(`${day}: adds ${lower(name(e.exId))}`);
    const less = []; const more = [];
    for (const e of n.exercises) { const o = d.exercises.find((x) => x.exId === e.exId); if (o && o.sets !== e.sets) (e.sets > o.sets ? more : less).push([e, o]); }
    if (less.length > 2) out.push(`${day}: ${less.reduce((a, [e, o]) => a + o.sets - e.sets, 0)} fewer sets across ${less.length} exercises`);
    else for (const [e, o] of less) out.push(`${day}: ${lower(name(e.exId))} goes from ${o.sets} to ${e.sets} sets`);
    for (const e of n.exercises) {
      const o = d.exercises.find((x) => x.exId === e.exId);
      if (o && (o.repMin !== e.repMin || o.repMax !== e.repMax)) out.push(`${day}: ${lower(name(e.exId))} in heavier sets of ${e.repMin}–${e.repMax}`.replace('heavier ', e.repMax < o.repMax ? 'heavier ' : ''));
    }
    const top = n.exercises[0]?.exId;
    if (top && d.exercises.some((x) => x.exId === top) && d.exercises[0].exId !== top && !gone.some((x) => x.exId === d.exercises[0].exId)) out.push(`${day}: ${lower(name(top))} goes first`);
    for (const [e, o] of more) out.push(`${day}: ${lower(name(e.exId))} goes from ${o.sets} to ${e.sets} sets`);
  }
  return out;
}

/** Minutes a week the plan grows (or shrinks) by. */
export const minutesChange = (before, after) => Math.round((after.sessions.reduce((a, d) => a + estimateSessionSec(d), 0) - before.sessions.reduce((a, d) => a + estimateSessionSec(d), 0)) / 60);

// ---------- Habits ----------

const sessionOf = (w, day) => w.plan.sessions.find((s) => s.kind !== 'cardio' && dayIdOf(s) === day.id && !s.away);

/** A day that keeps not happening when it's planned. */
function missedDay({ st, weeks }) {
  const { routine } = st;
  for (const d of routine.sessions) {
    // Only weeks when it was planned for the day it's on now.
    const rel = weeks.filter((w) => sessionOf(w, d) && w.plan.days?.some((x) => x.weekday === d.weekday)).slice(0, 6);
    if (rel.length < MIN_WEEKS) continue;
    const doneOn = rel.map((w) => { const x = w.workouts.find((y) => y.sessionId === sessionOf(w, d).id); return x ? weekday(x.date) : null; });
    if (doneOn.slice(0, 4).filter((x) => x !== d.weekday).length < 3) continue;
    const off = doneOn.filter((x) => x !== d.weekday).length;
    const free = freeWeekdays(routine);
    const used = Object.fromEntries(free.map((x) => [x, rel.filter((w) => w.workouts.some((y) => (y.exercises || []).length && weekday(y.date) === x)).length]));
    const to = [...free].sort((a, b) => used[b] - used[a])[0];
    const base = { key: `day:${d.id}`, kind: 'day' };
    const evidence = `It hasn't happened on a ${DAY[d.weekday - 1]} in ${off} of the last ${rel.length} weeks`;
    if (to && used[to] >= 2) {
      return { ...base, title: `Move ${lower(d.name)} to ${DAY[to - 1]}?`, evidence: `${evidence}, and you've trained on a ${DAY[to - 1]} in ${used[to]} of them.`,
        options: [{ label: `Move it to ${DAY[to - 1]}`, edits: [{ type: 'weekday', dayId: d.id, to }] }] };
    }
    if (doneOn.slice(0, 4).filter((x) => x === null).length < 3 || routine.sessions.length < 3) continue;
    const n = routine.sessions.length - 1;
    const move = free.find((x) => !routine.sessions.some((y) => y.id !== d.id && Math.abs(y.weekday - x) <= 1)) || free[0];
    return { ...base, title: `Plan ${n} days a week instead of ${n + 1}?`, evidence: `${DAY[d.weekday - 1]}'s ${lower(d.name)}: ${lower(evidence)}. A plan you finish works better than one you don't.`,
      options: [{ label: `Plan ${n} days`, edits: [{ type: 'removeDay', dayId: d.id }] }, ...(move ? [{ label: `Move it to ${DAY[move - 1]}`, edits: [{ type: 'weekday', dayId: d.id, to: move }] }] : [])] };
  }
  return null;
}

/** Workouts that keep running over the time set aside for them. */
function longWorkouts({ st, weeks }) {
  const runs = [];
  for (const w of weeks) for (const x of [...w.workouts].reverse()) {
    const s = w.plan.sessions.find((y) => y.id === x.sessionId && y.kind !== 'cardio');
    const mins = (x.durationSec || 0) / 60;
    // Far too long means the app was left open, not a long workout.
    if (s && mins > 5 && mins < s.minutes * 2.2) runs.push({ over: mins - s.minutes, ratio: mins / s.minutes });
  }
  const last = runs.slice(0, 6);
  if (last.length < 5 || last.filter((r) => r.over >= 10).length < 4) return null;
  const over = Math.round(median(last.map((r) => r.over)));
  const ratio = median(last.map((r) => r.ratio));
  const days = st.routine.sessions;
  return { key: 'long', kind: 'time', title: 'Workouts are running long', evidence: `Your last ${last.length} ran about ${over} minutes over the time you set.`,
    options: [
      { label: 'Trim my plan to fit', edits: days.map((d) => ({ type: 'trim', dayId: d.id, sec: Math.min(estimateSessionSec(d), d.minutes * 60) / ratio })) },
      { label: `Plan for ${over} more minutes`, edits: days.map((d) => ({ type: 'minutes', dayId: d.id, to: Math.min(120, Math.ceil((d.minutes + over) / 5) * 5) })) },
    ] };
}

/** An exercise that's planned but keeps being swapped for another, or left out. */
function repeatedSwaps({ st, weeks, library, profiles, name }) {
  const resting = new Set((st.resting || []).map((r) => r.exId));
  const primary = (id) => library.find((e) => e.id === id)?.primary;
  const seen = {};
  for (const w of weeks) for (const x of [...w.workouts].sort((a, b) => (a.date < b.date ? 1 : -1))) {
    const s = w.plan.sessions.find((y) => y.id === x.sessionId && y.kind !== 'cardio');
    if (!s) continue;
    const did = x.exercises.filter((e) => e.sets.some(isWorking)).map((e) => e.exId);
    const extra = did.filter((id) => !s.exercises.some((e) => e.exId === id));
    for (const e of s.exercises) {
      if (e.was || resting.has(e.exId)) continue;
      const sub = did.includes(e.exId) ? null : extra.find((id) => primary(id) === primary(e.exId)) || (did.length >= s.exercises.length - 1 ? 'none' : 'short');
      if (sub !== 'short') (seen[e.exId] ||= []).push(sub);
    }
  }
  for (const [exId, all] of Object.entries(seen)) {
    const last = all.slice(0, 6);
    const days = st.routine.sessions.filter((d) => d.exercises.some((e) => e.exId === exId));
    if (!days.length || !last[0]) continue;
    const subs = last.filter((x) => x && x !== 'none');
    const to = [...new Set(subs)].sort((a, b) => subs.filter((x) => x === b).length - subs.filter((x) => x === a).length)[0];
    if (subs.length >= 3 && last[0] !== 'none') {
      const ex = library.find((e) => e.id === to);
      const ok = days.filter((d) => !d.exercises.some((e) => e.exId === to) && isAvailable(ex, profiles.find((p) => p.id === d.profileId)));
      if (ok.length) return { key: `swap:${exId}`, kind: 'swap', title: `Swap ${lower(name(exId))} for good?`, evidence: `You've done something else instead ${subs.length} of the last ${last.length} times, most often ${lower(name(to))}.`,
        options: [{ label: `Use ${lower(name(to))}`, edits: ok.map((d) => ({ type: 'swap', dayId: d.id, exId, to })) }] };
    }
    if (last.length >= 5 && last.slice(0, 5).filter((x) => x === 'none').length >= 4) {
      return { key: `drop:${exId}`, kind: 'swap', title: `Take ${lower(name(exId))} out?`, evidence: `It's been left out ${last.filter((x) => x === 'none').length} of the last ${last.length} times. Your workouts get shorter without it.`,
        options: [{ label: 'Take it out', edits: days.filter((d) => d.exercises.length > 1).map((d) => ({ type: 'drop', dayId: d.id, exId })) }] };
    }
  }
  return null;
}

/** A strength goal that's slipping: do more of the lift, or give it longer. */
function goalBehind(a) {
  const { st, today, settings, name } = a;
  const goals = activeGoals(st.liftGoals);
  for (const g of goals) {
    if (pausedNow(g, { resting: st.resting, away: st.away, today })) continue;
    const s = status(g, { workouts: st.workouts, today, goals, away: st.away });
    if (s.state !== 'behind') continue;
    const f = (v) => (g.kind === 'reps' ? `${Math.round(v)} reps` : fmtWeight(v, settings.units));
    const days = st.routine.sessions.filter((d) => d.exercises.some((e) => e.exId === g.exId));
    const sets = days.reduce((n, d) => n + d.exercises.find((e) => e.exId === g.exId).sets, 0);
    const setup = goalEdits(st.routine, g, a).filter((e) => e.type === 'add' || e.type === 'trim');
    const more = setup.length ? setup : sets < 10 ? days.filter((d) => d.exercises.find((e) => e.exId === g.exId).sets < 5).map((d) => ({ type: 'sets', dayId: d.id, exId: g.exId, by: 1 })) : [];
    const least = addDays(g.by, 28);
    const by = addDays(weekStart(s.eta && s.eta > least ? s.eta : least), 6);
    return { key: `goal:${g.id}`, kind: 'goal', title: `${name(g.exId)} is behind your goal`,
      evidence: `You're at about ${f(s.now)}. On track for ${f(g.target)} by ${fmtDate(g.by)} would be ${f(s.expected)} by now.`,
      options: [...(more.length ? [{ label: setup.length ? 'Do it more often' : 'Add a set each time', edits: more }] : []),
        ...(by <= addDays(today, 730) ? [{ label: `Move the date to ${fmtDate(by)}`, goal: { id: g.id, by }, lines: [`Goal date moves from ${fmtDate(g.by)} to ${fmtDate(by, { year: true })}`] }] : [])] };
  }
  return null;
}

export const RULES = [goalBehind, missedDay, longWorkouts, repeatedSwaps];

// ---------- What to say, and when to keep quiet ----------

/**
 * The one thing worth suggesting now, or null.
 * args: {st, today, library, profiles, settings, goal, focus, name(id)}
 * Returns {key, kind, title, evidence, options: [{label, edits, lines, minutes}], trial?}.
 */
export function suggest(args, rules = RULES) {
  const { st, today, name } = args;
  if (!st.routine?.active || !st.routine.sessions.length || st.activeWorkout) return null;
  const wk = weekStart(today);
  if (st.plans[wk]?.deload || isAwayWeek(st.away, wk)) return null;
  const log = st.coach?.log || [];
  if (log.some((x) => x.date >= wk)) return null;
  const weeks = normalWeeks(st, today);
  if (weeks.filter((w) => w.workouts.length).length < MIN_WEEKS - 1) return null;
  const quiet = new Set(log.filter((x) => daysBetween(x.date, today) < QUIET_DAYS).map((x) => x.key));
  for (const rule of rules) {
    const s = rule({ ...args, weeks, quiet });
    if (!s || quiet.has(s.key)) continue;
    const options = s.options.map((o) => {
      if (!o.edits) return o;
      const after = applyEdits(st.routine, o.edits, args);
      return { ...o, lines: describe(st.routine, after, name), minutes: minutesChange(st.routine, after) };
    }).filter((o) => !o.edits || o.lines.length);
    if (options.length) return { ...s, options };
  }
  return null;
}

/** Remember an answer. Old ones are dropped once they no longer matter. */
export const answered = (coach, key, answer, today) => ({ ...coach, log: [...(coach?.log || []).filter((x) => daysBetween(x.date, today) < 2 * QUIET_DAYS), { key, date: today, answer }] });
