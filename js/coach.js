// Learns from what really happens and suggests changes to the plan. Pure: only ever proposes.
// Every suggestion shows its evidence, and nothing changes until it's accepted. At most one a week.
// st.coach = { log: [{key, date, answer}], trials: [...] }
import { MUSCLE_LABEL, inSeconds, isTimed } from './data.js';
import { MUSCLE_PRIORITY, SET_TARGETS, availableExercises, cleanGroups, estimateSessionSec, exerciseHistory, isAvailable, repRest, suggestAlternatives, weeklyTargets } from './engine.js';
import { list as L, musclesIn, setExercises } from './routine.js';
import { lastLighterWeek, weeklySets } from './rotation.js';
import { isLight, takingItEasy } from './day.js';
import { dayCards, mostOf } from './schedule.js';
import { goalFor } from './streak.js';
import { isWorking } from './stats.js';
import { isAwayWeek } from './away.js';
import { activeGoals, fromNone, goalEdits, outlook } from './goals.js';
import { addDays, clone, daysBetween, fmtDate, weekStart } from './util.js';
import { harderThan, isBodyLift, nearLifts } from './ready.js';
import { countText, fmtWeight, usesWeight } from './units.js';
import { activeTrial, liftTrend } from './trends.js';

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
 * Apply edits to the plan. Each names a workout by id:
 *   minutes {to} · trim {sec, keep} · add {item, last} · order {ids} · first {exId} · reps {exId, repMin, repMax} · sets {exId, by} · swap {exId, to} · put {exId, item} · drop {exId}
 * ctx is planCtx() from the views.
 */
export function applyEdits(routine, edits, ctx) {
  const r = clone(routine);
  for (const e of edits) {
    const i = r.sessions.findIndex((d) => d.id === e.dayId);
    if (i < 0) continue;
    const d = r.sessions[i];
    const k = d.exercises.findIndex((x) => x.exId === e.exId);
    if (e.type === 'minutes') { d.minutes = e.to; continue; }
    let xs = d.exercises;
    if (e.type === 'trim') xs = trimDay(d, e.sec, ctx.focus, e.keep).exercises;
    else if (e.type === 'add') { if (k >= 0) continue; xs = e.last ? [...xs, { ...e.item }] : [{ ...e.item }, ...xs]; }
    else if (e.type === 'order') { const at = (x) => { const n = e.ids.indexOf(x.exId); return n < 0 ? 99 : n; }; xs = cleanGroups([...xs].sort((x, y) => at(x) - at(y))); }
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
  return r;
}

/** What changes between two versions of the plan, in plain words. */
export function describe(before, after, name) {
  const out = [];
  for (const d of before.sessions) {
    const n = after.sessions.find((x) => x.id === d.id);
    const day = d.name;
    if (!n) continue;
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
      if (o && (o.repMin !== e.repMin || o.repMax !== e.repMax)) out.push(`${day}: ${lower(name(e.exId))} in heavier sets of ${e.repMin}–${e.repMax}`.replace('heavier ', e.repMax >= o.repMax ? '' : e.repMin === 1 ? 'small ' : 'heavier '));
    }
    const top = n.exercises[0]?.exId;
    if (top && d.exercises.some((x) => x.exId === top) && d.exercises[0].exId !== top && !gone.some((x) => x.exId === d.exercises[0].exId)) out.push(`${day}: ${lower(name(top))} goes first`);
    for (const [e, o] of more) out.push(`${day}: ${lower(name(e.exId))} goes from ${o.sets} to ${e.sets} sets`);
  }
  return out;
}

/** Minutes the plan grows (or shrinks) by, once through every workout. */
export const minutesChange = (before, after) => Math.round((after.sessions.reduce((a, d) => a + estimateSessionSec(d), 0) - before.sessions.reduce((a, d) => a + estimateSessionSec(d), 0)) / 60);

// ---------- Habits ----------

/** Fewer days a week than you're aiming for, week after week: aim for what really happens. */
function aimTooHigh({ st, weeks, today }) {
  const goal = goalFor(st.game?.goals, weekStart(today));
  const last = weeks.slice(0, MIN_WEEKS);
  const days = last.map((w) => new Set(w.workouts.map((x) => x.date)).size);
  if (goal < 2 || last.length < MIN_WEEKS || days.some((n, i) => n >= Math.min(goal, goalFor(st.game?.goals, last[i].wk)))) return null;
  const to = Math.max(1, Math.round(median(days)));
  const most = Math.max(...days);
  return { key: `aim:${goal}`, kind: 'aim', title: `Aim for ${to} day${to > 1 ? 's' : ''} a week instead of ${goal}?`,
    evidence: `You've trained ${most === Math.min(...days) ? '' : 'at most '}${most} day${most === 1 ? '' : 's'} in each of the last ${last.length} weeks. Your workouts still take turns, so nothing gets left out.`,
    act: `Aim for ${to}`, options: [{ label: `Aim for ${to}`, aim: to }] };
}

/** More days than you're aiming for, week after week. */
function aimTooLow({ st, weeks, today }) {
  const goal = goalFor(st.game?.goals, weekStart(today));
  const days = weeks.slice(0, MIN_WEEKS).map((w) => new Set(w.workouts.map((x) => x.date)).size);
  const to = Math.min(...days);
  if (days.length < MIN_WEEKS || to <= goal || to > Math.min(6, mostOf(st.routine))) return null; // the rest days have to fit too
  return { key: `up:${goal}`, kind: 'aim', title: `Aim for ${to} days a week instead of ${goal}?`, evidence: `You've trained at least ${to} days in each of the last ${days.length} weeks.`,
    act: `Aim for ${to}`, options: [{ label: `Aim for ${to}`, aim: to }] };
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
function repeatedSwaps({ st, weeks, library, profiles, name, quiet }) {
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
    if (!days.length || !last[0] || quiet.has(`swap:${exId}`) || quiet.has(`drop:${exId}`)) continue;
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

/** More of a goal's lift: {label, title, edits, watch}, or null when it's already plenty. */
function moreOf(g, a) {
  const { st } = a;
  if (!g.plan || !st.routine?.active || fromNone(g, st.workouts) || activeTrial(st.coach)) return null;
  const id = g.exId;
  const it = lower(a.name(id));
  const all = goalEdits(st.routine, g, a);
  if (all.some((e) => e.type === 'add' && e.exId === id)) return { label: 'Do it more often', title: `${it} more often`, edits: all.filter((e) => e.type === 'add' || e.type === 'trim'), watch: [id] };
  const days = st.routine.sessions.filter((d) => d.exercises.some((e) => e.exId === id));
  if (days.reduce((n, d) => n + d.exercises.find((e) => e.exId === id).sets, 0) >= 10) return null;
  const edits = days.filter((d) => d.exercises.find((e) => e.exId === id).sets < 5).flatMap((d) => [{ type: 'sets', dayId: d.id, exId: id, by: 1 },
    // Same time as before: the set comes from muscles you're only maintaining.
    { type: 'trim', dayId: d.id, sec: Math.max(d.minutes * 60, estimateSessionSec(d)), keep: id }]);
  return edits.length ? { label: 'Add a set each time', title: `one more set of ${it}`, edits, watch: [id] } : null;
}

/** How long more work gets before it's judged. */
export const MORE_WEEKS = 4;

/**
 * What to do about where a goal is heading: {outlook, options: [{id, label, act, lines, edits | goal}]}. Null while there's nothing to say.
 * id: more (a trial) · longer · lower · higher · sooner. goal: what changes about it.
 */
export function goalOptions(g, s, a) {
  const { settings, today, st, name } = a;
  const o = outlook(g, s, { today, units: settings.units });
  if (!o) return null;
  const f = (v) => (g.kind === 'reps' ? countText(Math.round(v), isTimed(g.exId)) : fmtWeight(v, settings.units));
  const options = [];
  const more = o.kind === 'late' ? moreOf(g, a) : null;
  if (more) {
    const lines = describe(st.routine, applyEdits(st.routine, more.edits, a), name);
    if (lines.length) options.push({ id: 'more', act: 'Add', trial: MORE_WEEKS, ...more, lines });
  }
  if (o.longer) options.push({ id: 'longer', label: 'Give it longer', act: 'Move', goal: { by: o.longer }, lines: [`Move the date to ${fmtDate(o.longer, { year: daysBetween(a.today, o.longer) > 300 })}`] });
  if (o.lower) options.push({ id: 'lower', label: 'Aim a bit lower', act: 'Change', goal: { target: o.lower }, lines: [`${f(o.lower)} by ${fmtDate(g.by)}`] });
  if (o.higher) options.push({ id: 'higher', label: 'Aim higher', act: 'Change', goal: { target: o.higher }, lines: [`${f(o.higher)} by ${fmtDate(g.by)}`] });
  if (o.sooner) options.push({ id: 'sooner', label: 'Finish sooner', act: 'Move', goal: { by: o.sooner }, lines: [`Move the date to ${fmtDate(o.sooner, { year: daysBetween(a.today, o.sooner) > 300 })}`] });
  return { outlook: o, options };
}

// ---------- What's working (about eight weeks in) ----------

const list = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
const deep = (weeks) => weeks.filter((w) => w.workouts.length).length >= 6;

/** Whether every one of these days has the kit for an exercise. */
const fits = (ex, days, profiles) => days.every((d) => isAvailable(ex, profiles.find((p) => p.id === d.profileId) || profiles[0]));

/** Every lift in the plan with enough history: {exId: trend}. */
function trends({ st, today }) {
  const ids = [...new Set(st.routine.sessions.flatMap((d) => d.exercises.map((e) => e.exId)))];
  return Object.fromEntries(ids.map((id) => [id, liftTrend(id, st.workouts, today)]).filter(([, t]) => t));
}

/** Several lifts going down, and it feels hard: do less for a while. */
function slipping(a) {
  const { st, today, weeks, name } = a;
  const light = lastLighterWeek(st, weekStart(today));
  if (!deep(weeks) || (light && daysBetween(light, today) < 28)) return null;
  const down = Object.values(trends(a)).filter((t) => t.state === 'down').sort((x, y) => x.pct - y.pct);
  const recent = st.workouts.filter((w) => w.date > addDays(today, -21));
  const easy = recent.filter((w) => isLight(w.feel)).length;
  const rir = (ws) => { const r = ws.flatMap((w) => w.exercises.flatMap((e) => e.sets.map((s) => s.rir).filter(Number.isFinite))); return r.length >= 10 ? r.reduce((x, y) => x + y, 0) / r.length : null; };
  const [now, was] = [rir(recent), rir(st.workouts.filter((w) => w.date <= addDays(today, -21) && w.date > addDays(today, -56)))];
  const harder = now !== null && was !== null && now <= was - 0.7;
  if (down.length < (easy >= 3 || harder ? 2 : 3)) return null;
  const extra = easy >= 3 ? `, and you chose to go light in ${easy} of your last ${recent.length} workouts` : harder ? ', and your sets are feeling harder' : '';
  return { key: 'slip', kind: 'recover', title: 'Time to recover?', evidence: `${name(down[0].exId)} is down ${Math.round(-down[0].pct)}% in the last few weeks. ${list(down.slice(1, 3).map((t, i) => (i ? lower(name(t.exId)) : name(t.exId))))} ${down.length > 2 ? 'have' : 'has'} slipped too${extra}. Often that means you need rest, not more work.`,
    options: [{ label: 'Make next week lighter', light: addDays(weekStart(today), 7), lines: ['Next week: about 60% of the sets, and weights down 10%', 'After that your plan carries on as it is'] },
      { label: 'Fewer sets for good', edits: st.routine.sessions.flatMap((d) => [...d.exercises].filter((e) => e.sets > 3).slice(0, 2).map((e) => ({ type: 'sets', dayId: d.id, exId: e.exId, by: -1 }))) }] };
}

/** One lift stuck while others for the same muscle move: try something similar. */
function oneStuck(a) {
  const { st, weeks, library, profiles, name, prefs } = a;
  if (!deep(weeks)) return null;
  const t = trends(a);
  const muscle = (id) => library.find((e) => e.id === id)?.primary;
  const goals = new Set(activeGoals(st.liftGoals).flatMap((g) => [g.exId, ...(fromNone(g, st.workouts) ? nearLifts(g.exId) : [])]));
  const inPlan = new Set(st.routine.sessions.flatMap((d) => d.exercises.map((e) => e.exId)));
  for (const x of Object.values(t).filter((y) => y.state !== 'up' && y.weeks >= 4 && !goals.has(y.exId)).sort((p, q) => q.weeks - p.weeks)) {
    if (a.quiet.has(`change:${x.exId}`)) continue;
    const up = Object.values(t).find((y) => y.state === 'up' && y.pct >= 3 && muscle(y.exId) === muscle(x.exId));
    if (!up) continue;
    const days = st.routine.sessions.filter((d) => d.exercises.some((e) => e.exId === x.exId));
    const to = suggestAlternatives(x.exId, profiles.find((p) => p.id === days[0].profileId) || profiles[0], library, prefs).find((e) => !inPlan.has(e.id) && fits(e, days, profiles));
    if (!to) continue;
    return { key: `change:${x.exId}`, kind: 'swap', trial: 6, watch: [to.id], title: `Try something instead of ${lower(name(x.exId))}?`,
      evidence: `It hasn't moved in ${x.weeks} weeks, while ${lower(name(up.exId))} keeps going up. A similar exercise can get things going again.`,
      options: [{ label: 'Change my plan', edits: days.map((d) => ({ type: 'swap', dayId: d.id, exId: x.exId, to: to.id })) }] };
  }
  return null;
}

/** Everything for a muscle has stopped improving, though it's trained every week: more sets, or something new. */
function stalledMuscle(a) {
  const { st, weeks, library, profiles, name, prefs, goal } = a;
  if (!deep(weeks)) return null;
  const t = trends(a);
  const primary = (id) => library.find((e) => e.id === id)?.primary;
  const planned = weeklySets(st.routine, goalFor(st.game?.goals, weekStart(a.today)));
  const last = weeks.slice(0, 5);
  for (const m of [...MUSCLE_PRIORITY].sort((x, y) => (a.focus?.[y] === 'priority') - (a.focus?.[x] === 'priority'))) {
    if (a.quiet.has(`more:${m}`)) continue;
    const mine = Object.values(t).filter((x) => primary(x.exId) === m);
    if (!mine.length || mine.some((x) => x.state !== 'flat' || x.weeks < 4)) continue;
    const did = last.map((w) => w.workouts.reduce((n, x) => n + x.exercises.reduce((k, e) => k + (primary(e.exId) === m ? e.sets.filter(isWorking).length : 0), 0), 0));
    if (last.length < 4 || did.filter((n) => n >= planned[m] * 0.75).length < last.length - 1) continue;
    const label = MUSCLE_LABEL[m].toLowerCase();
    const main = [...mine].sort((x, y) => y.weeks - x.weeks)[0];
    const evidence = `${mine.length > 1 ? list(mine.slice(0, 3).map((x, i) => (i ? lower(name(x.exId)) : name(x.exId)))) : name(main.exId)} ${mine.length > 1 ? 'haven\'t' : 'hasn\'t'} moved in ${Math.min(...mine.map((x) => x.weeks))} weeks, on ${planned[m]} ${label} sets a week.`;
    const slots = st.routine.sessions.flatMap((d) => d.exercises.filter((e) => e.muscle === m).map((e) => ({ dayId: d.id, exId: e.exId, sets: e.sets })));
    if (planned[m] < SET_TARGETS[goal].priority.max && slots.some((s) => s.sets < 5)) {
      const by = {};
      for (let n = 0; n < 2; n++) { const s = [...slots].filter((x) => x.sets < 5).sort((x, y) => x.sets - y.sets)[0]; if (s) { s.sets++; by[`${s.dayId}|${s.exId}`] = (by[`${s.dayId}|${s.exId}`] || 0) + 1; } }
      const edits = Object.entries(by).map(([k, n]) => ({ type: 'sets', dayId: k.split('|')[0], exId: k.split('|')[1], by: n }));
      const n = Object.values(by).reduce((x, y) => x + y, 0);
      return { key: `more:${m}`, kind: 'more', trial: 4, watch: mine.map((x) => x.exId), title: `${n === 1 ? 'One more set' : 'Two more sets'} for ${label}?`, evidence: `${evidence} A little more work is worth trying.`, options: [{ label: 'Change my plan', edits }] };
    }
    const days = st.routine.sessions.filter((d) => d.exercises.some((e) => e.exId === main.exId));
    const inPlan = new Set(st.routine.sessions.flatMap((d) => d.exercises.map((e) => e.exId)));
    const to = days.length && suggestAlternatives(main.exId, profiles.find((p) => p.id === days[0].profileId) || profiles[0], library, prefs).find((e) => !inPlan.has(e.id) && fits(e, days, profiles));
    if (!to || a.quiet.has(`change:${main.exId}`) || activeGoals(st.liftGoals).some((g) => g.exId === main.exId || (fromNone(g, st.workouts) && nearLifts(g.exId).includes(main.exId)))) continue;
    return { key: `change:${main.exId}`, kind: 'swap', trial: 6, watch: [to.id], title: `Something new for ${label}?`, evidence: `${evidence} That's already plenty, so a different exercise is worth trying before more sets.`,
      options: [{ label: 'Change my plan', edits: days.map((d) => ({ type: 'swap', dayId: d.id, exId: main.exId, to: to.id })) }] };
  }
  return null;
}

// ---------- Easy wins ----------

/** Reps that fall away from set to set, on short rests: rest longer. */
function restLonger(a) {
  const { st, today, library, name } = a;
  if (st.dismissed?.restTip && daysBetween(st.dismissed.restTip, today) < QUIET_DAYS) return null; // already said no in a workout
  const goals = new Set(activeGoals(st.liftGoals).map((g) => g.exId));
  const seen = new Set();
  const hits = st.routine.sessions.flatMap((d) => d.exercises).filter((e) => !seen.has(e.exId) && seen.add(e.exId)).flatMap((e) => {
    const ex = library.find((x) => x.id === e.exId);
    if (!ex || ex.type !== 'compound' || e.restSec >= 90 || !usesWeight(ex)) return [];
    // Only sets at one weight say anything about rest.
    const last = exerciseHistory(e.exId, st.workouts).filter((h) => h.date > addDays(today, -42) && h.date <= today && h.restSec < 90 && h.sets.length >= 3 && new Set(h.sets.map((s) => s.kg)).size === 1).slice(0, 4);
    const [from, to] = [median(last.map((h) => h.sets[0].reps)), median(last.map((h) => h.sets[h.sets.length - 1].reps))];
    const falls = last.filter((h) => { const [x, y] = [h.sets[0].reps, h.sets[h.sets.length - 1].reps]; return x - y >= 3 && y <= x * 0.7; }).length;
    return last.length >= 3 && falls >= last.length - 1 && falls >= 3 ? [{ exId: e.exId, was: e.restSec, from, to }] : [];
  }).sort((x, y) => goals.has(y.exId) - goals.has(x.exId) || y.from - y.to - (x.from - x.to));
  if (!hits.length) return null;
  const [x] = hits;
  const sec = x.was < 60 ? 90 : 120;
  const all = hits.filter((y) => y.was < sec);
  const it = lower(name(x.exId));
  return { key: 'rest', kind: 'rest', title: `Rest longer on ${all.length > 1 ? 'your big lifts' : it}?`,
    evidence: `${all.length > 1 ? `On ${it}, your` : 'Your'} reps fall from about ${Math.round(x.from)} to ${Math.round(x.to)} by the last set, on ${x.was} sec rests.`,
    act: `Rest ${sec} sec`, options: [{ label: `Rest ${sec} sec`, rest: { exIds: all.map((y) => y.exId), sec }, lines: all.map((y) => `${name(y.exId)}: rests go from ${y.was} to ${sec} sec`) }] };
}

/** A lift that's stuck and always comes late, when you're tired: do it first. */
function orderFirst(a) {
  const { st, weeks, library, name } = a;
  if (!deep(weeks)) return null;
  const goals = new Set(activeGoals(st.liftGoals).filter((g) => g.plan).flatMap((g) => [g.exId, ...nearLifts(g.exId)]));
  for (const t of Object.values(trends(a)).filter((x) => x.state !== 'up' && x.weeks >= 4).sort((x, y) => y.weeks - x.weeks)) {
    if (a.quiet.has(`first:${t.exId}`) || library.find((e) => e.id === t.exId)?.type !== 'compound') continue;
    const days = st.routine.sessions.filter((d) => d.exercises.some((e) => e.exId === t.exId));
    // A goal's lift keeps its place at the front.
    if (days.some((d) => d.exercises.findIndex((e) => e.exId === t.exId) < 2 || goals.has(d.exercises[0].exId))) continue;
    const it = lower(name(t.exId));
    return { key: `first:${t.exId}`, kind: 'order', trial: 4, watch: [t.exId], title: `Do ${it} first?`,
      evidence: `It hasn't moved in ${t.weeks} weeks, and it comes late in your workout, when you're already tired.`,
      act: 'Do it first', options: [{ label: 'Do it first', edits: days.map((d) => ({ type: 'first', dayId: d.id, exId: t.exId })) }] };
  }
  return null;
}

/** A bodyweight exercise that's become easy: a harder one, if there's one to move to. */
function outgrown(a) {
  const { st, today, library, profiles, name } = a;
  const goals = new Set(activeGoals(st.liftGoals).map((g) => g.exId));
  const seen = new Set();
  for (const e of st.routine.sessions.flatMap((d) => d.exercises)) {
    const ex = library.find((x) => x.id === e.exId);
    if (seen.has(e.exId) || goals.has(e.exId) || !isBodyLift(ex) || a.quiet.has(`harder:${e.exId}`)) continue;
    seen.add(e.exId);
    const last = exerciseHistory(e.exId, st.workouts).filter((h) => h.date > addDays(today, -42) && h.date <= today && !inSeconds(h)).slice(0, 3);
    if (last.length < 3 || last.some((h) => h.sets.some((s) => s.kg || s.reps < e.repMax))) continue;
    const days = st.routine.sessions.filter((d) => d.exercises.some((x) => x.exId === e.exId));
    const to = harderThan(e.exId).map((id) => library.find((x) => x.id === id)).find((x) => x && (a.prefs?.quiet?.includes(x.id) || !(a.prefs?.exclude || []).includes(x.id)) && fits(x, days, profiles) && !days.some((d) => d.exercises.some((y) => y.exId === x.id)));
    if (!to) continue;
    return { key: `harder:${e.exId}`, kind: 'swap', how: to.id, title: `Ready for something harder than ${lower(name(e.exId))}?`,
      evidence: `You've done ${e.repMax} or more in every set, the last 3 times. ${name(to.id)} is the next step up.`,
      options: [{ label: `Switch to ${lower(name(to.id))}`, edits: days.map((d) => ({ type: 'swap', dayId: d.id, exId: e.exId, to: to.id })) }] };
  }
  return null;
}

/** Big muscles that should keep pace with each other. The rest get plenty from these. */
const BIG = ['chest', 'back', 'quads', 'hamstrings'];
/** One big muscle getting far less than another, because the plan has little for it. */
function muscleGap(a) {
  const { st, weeks, library, profiles, name, goal, focus, settings } = a;
  const last = weeks.slice(0, MIN_WEEKS);
  if (last.length < MIN_WEEKS || last.some((w) => !w.workouts.length)) return null;
  const perWeek = goalFor(st.game?.goals, weekStart(a.today));
  // Helping out counts half: deadlifts are work for the back too.
  const load = (exId, m) => { const e = library.find((x) => x.id === exId); return !e ? 0 : e.primary === m ? 1 : e.secondary.includes(m) ? 0.5 : 0; };
  const did = (m) => last.reduce((n, w) => n + w.workouts.reduce((k, x) => k + x.exercises.reduce((t, e) => t + load(e.exId, m) * e.sets.filter(isWorking).length, 0), 0), 0) / last.length;
  const cards = dayCards(st.routine);
  const planned = (m) => (cards.reduce((n, d) => n + d.exercises.reduce((t, e) => t + load(e.exId, m) * e.sets, 0), 0) * perWeek) / cards.length;
  const target = weeklyTargets(goal, focus);
  const top = [...BIG].sort((x, y) => did(y) - did(x))[0];
  for (const m of [...BIG].sort((x, y) => did(x) - did(y))) {
    const few = target[m].min * 0.6;
    // Skipped workouts aren't the plan's fault, and more sets wouldn't help.
    if (a.quiet.has(`gap:${m}`) || focus?.[m] === 'minimal' || did(m) >= few || planned(m) >= few || did(top) < Math.max(target[top].min * 0.8, did(m) * 2)) continue;
    const label = MUSCLE_LABEL[m].toLowerCase();
    const evidence = `About ${Math.round(did(m))} sets a week over the last month, against ${Math.round(did(top))} for ${MUSCLE_LABEL[top].toLowerCase()}.`;
    const slot = st.routine.sessions.flatMap((d) => d.exercises.filter((e) => e.muscle === m && e.sets < 5).map((e) => ({ d, e }))).sort((x, y) => (x.e.type === 'compound' ? 0 : 1) - (y.e.type === 'compound' ? 0 : 1) || x.e.sets - y.e.sets)[0];
    const base = { key: `gap:${m}`, kind: 'gap', title: `${MUSCLE_LABEL[m]} ${m === 'quads' || m === 'hamstrings' ? 'are' : 'is'} getting less than ${MUSCLE_LABEL[top].toLowerCase()}`, evidence };
    if (slot) {
      const by = Math.min(2, 5 - slot.e.sets);
      const label2 = `Add ${by} set${by > 1 ? 's' : ''} of ${lower(name(slot.e.exId))}`;
      return { ...base, act: label2, options: [{ label: label2, edits: [{ type: 'sets', dayId: slot.d.id, exId: slot.e.exId, by }] }] };
    }
    const no = new Set(a.prefs?.exclude || []);
    const done = (id) => st.workouts.filter((w) => w.exercises.some((e) => e.exId === id)).length;
    // The shortest workout has the most room.
    for (const d of [...st.routine.sessions].sort((x, y) => estimateSessionSec(x) - estimateSessionSec(y))) {
      const place = profiles.find((p) => p.id === d.profileId) || profiles[0];
      const ex = availableExercises(library, place).filter((e) => e.primary === m && e.type === 'compound' && !no.has(e.id)).map((e, i) => [e, i]).sort((x, y) => done(y[0].id) - done(x[0].id) || x[1] - y[1])[0]?.[0];
      if (!ex) continue;
      const rr = repRest(goal, ex.type, ex.id, settings);
      return { ...base, act: `Add ${lower(ex.name)}`, how: ex.id, options: [{ label: `Add ${lower(ex.name)}`, edits: [{ type: 'add', last: true, dayId: d.id, exId: ex.id, item: { exId: ex.id, muscle: m, type: ex.type, sets: 3, repMin: rr.repMin, repMax: rr.repMax, restSec: rr.restSec } }] }] };
    }
  }
  return null;
}

/** Edits that put things back as they were. Swaps restore the exact exercise, with its sets and rests. */
export function undoEdits(routine, edits, ctx = null) {
  if (ctx && edits.some((e) => !['sets', 'swap'].includes(e.type))) return undoAll(routine, applyEdits(routine, edits, ctx));
  return edits.map((e) => {
    if (e.type === 'sets') return { ...e, by: -e.by };
    const item = routine.sessions.find((d) => d.id === e.dayId)?.exercises.find((x) => x.exId === e.exId);
    return e.type === 'swap' && item ? { type: 'put', dayId: e.dayId, exId: e.to, item: clone(item) } : null;
  }).filter(Boolean);
}

/** From one version of the plan back to another, whatever changed. */
function undoAll(before, after) {
  return before.sessions.flatMap((d) => {
    const n = after.sessions.find((x) => x.id === d.id);
    if (!n || JSON.stringify(n.exercises) === JSON.stringify(d.exercises)) return [];
    const at = { dayId: d.id };
    return [
      ...d.exercises.flatMap((e) => {
        const x = n.exercises.find((y) => y.exId === e.exId);
        if (!x) return [{ type: 'add', ...at, exId: e.exId, item: clone(e) }];
        return [...(x.sets !== e.sets ? [{ type: 'sets', ...at, exId: e.exId, by: e.sets - x.sets }] : []), ...(x.repMin !== e.repMin || x.repMax !== e.repMax ? [{ type: 'reps', ...at, exId: e.exId, repMin: e.repMin, repMax: e.repMax }] : [])];
      }),
      ...n.exercises.filter((e) => !d.exercises.some((y) => y.exId === e.exId)).map((e) => ({ type: 'drop', ...at, exId: e.exId })),
      { type: 'order', ...at, ids: d.exercises.map((e) => e.exId) }];
  });
}

/** What needs rest first, then chances to do better, then tidying up. */
export const RECOVERY = [slipping];
export const PROGRESS = [restLonger, outgrown, orderFirst, oneStuck, stalledMuscle, muscleGap];
export const HABITS = [aimTooHigh, aimTooLow, longWorkouts, repeatedSwaps];
export const RULES = [...RECOVERY, ...PROGRESS, ...HABITS];

// ---------- What to say, and when to keep quiet ----------

/**
 * The one thing worth suggesting now, or null.
 * args: {st, today, library, profiles, settings, goal, focus, name(id)}
 * Returns {key, kind, title, evidence, options: [{label, edits, lines, minutes}], trial?, watch?}. An option has edits, or `rest` ({exIds, sec}), `aim` (days a week) or `light` (a week to make lighter).
 * trial: weeks to try it for. watch: lifts that show whether it worked. act: says exactly what the first option does, so one tap is enough. how: an exercise that's new to them.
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
  // A no is to that kind of question, not just to this exercise.
  const kind = (key) => key.split(':')[0];
  const no = new Set(log.filter((x) => x.answer === 'no' && daysBetween(x.date, today) < QUIET_DAYS).map((x) => kind(x.key)));
  // One experiment at a time, or there's no telling what worked.
  const trying = activeTrial(st.coach);
  const easy = takingItEasy(st, today);
  for (const rule of rules) {
    if ((trying && !HABITS.includes(rule)) || (easy && PROGRESS.includes(rule))) continue;
    const s = rule({ ...args, weeks, quiet });
    if (!s || quiet.has(s.key) || no.has(kind(s.key))) continue;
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
