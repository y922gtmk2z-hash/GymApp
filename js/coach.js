// Learns from what really happens and suggests changes to the plan. Pure: only ever proposes.
// Every suggestion shows its evidence, and nothing changes until it's accepted. At most one a week.
// st.coach = { log: [{key, date, answer}], trials: [...] }
import { MUSCLE_LABEL, isTimed } from './data.js';
import { MUSCLE_PRIORITY, SET_TARGETS, cleanGroups, estimateSessionSec, isAvailable, suggestAlternatives } from './engine.js';
import { list as L, musclesIn, setExercises } from './routine.js';
import { lastLighterWeek, weeklySets } from './rotation.js';
import { goalFor } from './streak.js';
import { isWorking } from './stats.js';
import { isAwayWeek } from './away.js';
import { activeGoals, fromNone, goalEdits, pausedNow, status } from './goals.js';
import { addDays, clone, daysBetween, fmtDate, weekStart } from './util.js';
import { nearLifts } from './ready.js';
import { countText, fmtWeight } from './units.js';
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
 *   minutes {to} · trim {sec, keep} · add {item} · first {exId} · reps {exId, repMin, repMax} · sets {exId, by} · swap {exId, to} · put {exId, item} · drop {exId}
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
    options: [{ label: `Aim for ${to}`, aim: to }] };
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

/** A strength goal that's slipping: do more of the lift, or give it longer. */
function goalBehind(a) {
  const { st, today, settings, name } = a;
  const goals = activeGoals(st.liftGoals);
  for (const g of goals) {
    if (pausedNow(g, { resting: st.resting, away: st.away, today })) continue;
    if (a.quiet.has(`goal:${g.id}`)) continue;
    const s = status(g, { workouts: st.workouts, today, goals, away: st.away });
    if (s.state !== 'behind') continue;
    const f = (v) => (g.kind === 'reps' ? `${countText(Math.round(v), isTimed(g.exId))}` : fmtWeight(v, settings.units));
    const id = g.exId;
    const none = fromNone(g, st.workouts);
    const days = st.routine.sessions.filter((d) => d.exercises.some((e) => e.exId === id));
    const sets = days.reduce((n, d) => n + d.exercises.find((e) => e.exId === id).sets, 0);
    const all = goalEdits(st.routine, g, a);
    const setup = !none && all.some((e) => e.type === 'add' && e.exId === id) ? all.filter((e) => e.type === 'add' || e.type === 'trim') : [];
    const more = setup.length ? setup : sets < 10 ? days.filter((d) => d.exercises.find((e) => e.exId === id).sets < 5).flatMap((d) => [{ type: 'sets', dayId: d.id, exId: id, by: 1 },
      // Same time as before: the set comes from muscles you're only maintaining.
      { type: 'trim', dayId: d.id, sec: Math.max(d.minutes * 60, estimateSessionSec(d)), keep: id }]) : [];
    const least = addDays(g.by, 28);
    const by = addDays(weekStart(s.eta && s.eta > least ? s.eta : least), 6);
    return { key: `goal:${g.id}`, kind: 'goal', title: `${name(g.exId)} is behind your goal`,
      evidence: s.now === 0 ? `No full one yet. On track for ${f(g.target)} by ${fmtDate(g.by)} would be ${f(s.expected)} by now.` : `You're at about ${f(s.now)}. On track for ${f(g.target)} by ${fmtDate(g.by)} would be ${f(s.expected)} by now.`,
      options: [...(more.length ? [{ label: setup.length ? 'Do it more often' : 'Add a set each time', edits: more }] : []),
        ...(by <= addDays(today, 730) ? [{ label: `Move the date to ${fmtDate(by)}`, goal: { id: g.id, by }, lines: [`Goal date moves from ${fmtDate(g.by)} to ${fmtDate(by, { year: true })}`] }] : [])] };
  }
  return null;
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
  const rough = recent.filter((w) => w.feel === 'rough').length;
  const rir = (ws) => { const r = ws.flatMap((w) => w.exercises.flatMap((e) => e.sets.map((s) => s.rir).filter(Number.isFinite))); return r.length >= 10 ? r.reduce((x, y) => x + y, 0) / r.length : null; };
  const [now, was] = [rir(recent), rir(st.workouts.filter((w) => w.date <= addDays(today, -21) && w.date > addDays(today, -56)))];
  const harder = now !== null && was !== null && now <= was - 0.7;
  if (down.length < (rough >= 3 || harder ? 2 : 3)) return null;
  const extra = rough >= 3 ? `, and you've felt rough before ${rough} of your last ${recent.length} workouts` : harder ? ', and your sets are feeling harder' : '';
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
      evidence: `It hasn't moved in ${x.weeks} weeks, while ${lower(name(up.exId))} is up ${Math.round(up.pct)}%. A similar exercise can get things going again.`,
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

/** Edits that put things back as they were. Swaps restore the exact exercise, with its sets and rests. */
export function undoEdits(routine, edits) {
  return edits.map((e) => {
    if (e.type === 'sets') return { ...e, by: -e.by };
    const item = routine.sessions.find((d) => d.id === e.dayId)?.exercises.find((x) => x.exId === e.exId);
    return e.type === 'swap' && item ? { type: 'put', dayId: e.dayId, exId: e.to, item: clone(item) } : null;
  }).filter(Boolean);
}

export const HABITS = [aimTooHigh, longWorkouts, repeatedSwaps];
export const RULES = [slipping, goalBehind, ...HABITS, oneStuck, stalledMuscle];

// ---------- What to say, and when to keep quiet ----------

/**
 * The one thing worth suggesting now, or null.
 * args: {st, today, library, profiles, settings, goal, focus, name(id)}
 * Returns {key, kind, title, evidence, options: [{label, edits, lines, minutes}], trial?, watch?}. An option has edits, or `goal` (a goal to change), `aim` (days a week) or `light` (a week to make lighter).
 * trial: weeks to try it for. watch: lifts that show whether it worked.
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
  // One experiment at a time, or there's no telling what worked.
  const trying = activeTrial(st.coach);
  for (const rule of rules) {
    if (trying && !HABITS.includes(rule)) continue;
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
