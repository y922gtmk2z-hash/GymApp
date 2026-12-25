// Training and body statistics. Pure, DOM-free.
import { timesLifted } from './counting.js';
import { inSeconds, isAssisted, isTimed } from './data.js';
import { addDays, daysBetween, weekStart as weekOf } from './util.js';

export const E1RM_MAX_REPS = 12;

/** Epley estimated 1RM. r = 1 gives w. */
export function epley(kg, reps) {
  if (!kg || !reps) return 0;
  if (reps === 1) return kg;
  return kg * (1 + reps / 30);
}

/** Holds logged as reps, before they were timed, can't be compared with seconds. */
const oldHold = (e) => isTimed(e.exId) && !inSeconds(e);

export const isWorking = (s) => s.done && !s.warmup && Number.isFinite(s.reps) && s.reps > 0;

/** Best e1RM for an exercise entry (working sets up to 12 reps). */
export function entryE1rm(entry) {
  let best = 0;
  if (isAssisted(entry.exId)) return best; // that weight is help, not something lifted
  for (const s of entry.sets || []) {
    if (!isWorking(s) || s.reps > E1RM_MAX_REPS) continue;
    best = Math.max(best, epley(s.kg || 0, s.reps));
  }
  return best;
}

/** e1RM series [{x: date, y}] for an exercise, one point per workout (best of the day). */
export function e1rmSeries(exId, workouts) {
  const byDate = {};
  for (const w of workouts) for (const e of w.exercises || []) {
    if (e.exId !== exId) continue;
    const v = entryE1rm(e);
    if (v > 0) byDate[w.date] = Math.max(byDate[w.date] || 0, v);
  }
  return Object.entries(byDate).sort(([a], [b]) => (a < b ? -1 : 1)).map(([x, y]) => ({ x, y }));
}

/** Least help used on an assisted machine, per workout date: [{x, y}]. */
export function helpSeries(exId, workouts) {
  const byDate = {};
  for (const w of workouts) for (const e of w.exercises || []) if (e.exId === exId) for (const s of e.sets || []) if (isWorking(s) && s.kg) byDate[w.date] = Math.min(byDate[w.date] ?? Infinity, s.kg);
  return Object.entries(byDate).sort(([a], [b]) => (a < b ? -1 : 1)).map(([x, y]) => ({ x, y }));
}

export function cardioMinutesByWeek(workouts) {
  const out = {};
  for (const w of workouts) for (const c of w.cardio || []) {
    const wk = weekOf(w.date);
    out[wk] = (out[wk] || 0) + (c.minutes || 0);
  }
  return out;
}

/** Metric series [{x, y}] sorted by date, skipping null values. */
export function metricSeries(metrics, key) {
  return metrics.filter((m) => m[key] !== null && m[key] !== undefined && Number.isFinite(m[key]))
    .sort((a, b) => (a.date < b.date ? -1 : 1)).map((m) => ({ x: m.date, y: m[key] }));
}

/** Rolling mean over the trailing `days` calendar days at each point. */
export function rollingAverage(series, days = 7) {
  return series.map((p) => {
    const win = series.filter((q) => q.x <= p.x && daysBetween(q.x, p.x) < days);
    return { x: p.x, y: win.reduce((a, q) => a + q.y, 0) / win.length };
  });
}

/** Mean of values dated within the last `days` days up to today; falls back to the latest value. */
export function recentAverage(series, today, days = 7) {
  const win = series.filter((p) => p.x <= today && daysBetween(p.x, today) < days);
  if (win.length) return win.reduce((a, p) => a + p.y, 0) / win.length;
  const past = series.filter((p) => p.x <= today);
  return past.length ? past[past.length - 1].y : null;
}

// ---------- Workouts and PRs ----------

/** Bests for one exercise across workouts: {e1rm, kg, repsAt: {kg: reps}}. On an assisted machine kg is the least help, and there's no e1rm. */
export function exerciseBests(exId, workouts) {
  const b = { e1rm: 0, kg: 0, repsAt: {}, sessions: 0 };
  const help = isAssisted(exId);
  for (const w of workouts) for (const e of w.exercises || []) {
    if (e.exId !== exId || oldHold(e)) continue;
    let any = false;
    for (const s of e.sets || []) {
      if (!isWorking(s)) continue;
      any = true;
      const kg = s.kg || 0;
      if (help) { if (kg) b.kg = Math.min(b.kg || Infinity, kg); } else {
        if (s.reps <= E1RM_MAX_REPS) b.e1rm = Math.max(b.e1rm, epley(kg, s.reps));
        b.kg = Math.max(b.kg, kg);
      }
      b.repsAt[kg] = Math.max(b.repsAt[kg] || 0, s.reps);
    }
    if (any) b.sessions++;
  }
  return b;
}

/**
 * The best set ever for each exercise: [{exId, kg, reps, date, heaviest}], in the order they were first done. The first time it was done, if more than once.
 * Best is the same as for a record: worth the most for one rep; the least help on an assisted machine; the most reps, or seconds, without a weight.
 * heaviest: the most ever lifted when that was in another set, or null.
 */
export function bestSets(workouts) {
  const by = new Map();
  for (const w of [...workouts].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.endedAt || 0) - (b.endedAt || 0)))) for (const e of w.exercises || []) {
    if (oldHold(e)) continue;
    const help = isAssisted(e.exId);
    for (const s of e.sets || []) if (isWorking(s) && (!help || s.kg)) { if (!by.has(e.exId)) by.set(e.exId, []); by.get(e.exId).push({ kg: s.kg || 0, reps: s.reps, date: w.date }); }
  }
  return [...by].map(([exId, sets]) => {
    const help = isAssisted(exId);
    const plain = !help && isBodyweightOnly(exId, workouts);
    // Sets of more reps than an estimate is good for only count when there's nothing else.
    const worth = (s) => (help ? [-s.kg, s.reps] : plain ? [s.reps, s.kg] : [s.reps <= E1RM_MAX_REPS ? epley(s.kg, s.reps) : 0, s.kg, s.reps]);
    const top = (rank) => sets.reduce((a, s) => { const [x, y] = [rank(s), rank(a)]; const i = x.findIndex((v, k) => Math.abs(v - y[k]) > 1e-9); return i >= 0 && x[i] > y[i] ? s : a; });
    const best = top(worth);
    const heavy = top((s) => [s.kg, s.reps]);
    return { exId, ...best, heaviest: !help && !plain && heavy.kg > best.kg ? heavy.kg : null };
  });
}

/** Most reps ever done at weight >= kg, or with no more help than this. */
function bestRepsAtOrAbove(bests, kg, help) {
  let r = 0;
  for (const [w, reps] of Object.entries(bests.repsAt)) if (help ? Number(w) <= kg : Number(w) >= kg) r = Math.max(r, reps);
  return r;
}

/**
 * PRs in `workout` compared with `prior` workouts. No PRs for an exercise's first-ever session.
 * Returns [{exId, type: 'e1rm'|'weight'|'reps', value, kg, reps, previous}]
 */
export function detectPRs(workout, prior) {
  const prs = [];
  for (const e of workout.exercises || []) {
    const help = isAssisted(e.exId);
    const sets = (e.sets || []).filter((s) => isWorking(s) && (!help || s.kg));
    if (!sets.length || oldHold(e)) continue;
    const before = exerciseBests(e.exId, prior);
    if (!before.sessions) continue;
    let bestE = null;
    for (const s of sets) {
      if (help || s.reps > E1RM_MAX_REPS) continue;
      const v = epley(s.kg || 0, s.reps);
      if (v > before.e1rm + 1e-9 && (!bestE || v > bestE.value)) bestE = { exId: e.exId, type: 'e1rm', value: v, kg: s.kg, reps: s.reps, previous: before.e1rm };
    }
    if (bestE) prs.push(bestE);
    const heaviest = sets.reduce((a, s) => ((help ? s.kg < a.kg : (s.kg || 0) > (a.kg || 0)) ? s : a), sets[0]);
    if (help ? before.kg && heaviest.kg < before.kg - 1e-9 : (heaviest.kg || 0) > before.kg + 1e-9) prs.push({ exId: e.exId, type: 'weight', value: heaviest.kg, kg: heaviest.kg, reps: heaviest.reps, previous: before.kg });
    let bestR = null;
    for (const s of sets) {
      const prev = bestRepsAtOrAbove(before, s.kg || 0, help);
      if (prev > 0 && s.reps > prev && (!bestR || s.reps - prev > bestR.value - bestR.previous)) {
        bestR = { exId: e.exId, type: 'reps', value: s.reps, kg: s.kg, reps: s.reps, previous: prev };
      }
    }
    if (bestR) prs.push(bestR);
  }
  return prs;
}

/** Recompute PRs for every workout in date order (after an edit or delete). */
export function recomputeAllPRs(workouts) {
  const sorted = [...workouts].sort((a, b) => (a.date === b.date ? (a.endedAt || 0) - (b.endedAt || 0) : a.date < b.date ? -1 : 1));
  const done = [];
  const out = new Map();
  for (const w of sorted) {
    out.set(w.id, detectPRs(w, done));
    done.push(w);
  }
  return workouts.map((w) => ({ ...w, prs: out.get(w.id) || [] }));
}

/** Everything lifted, counting both dumbbells and both sides, though they're logged as one. */
export function workoutVolume(w) {
  let v = 0, sets = 0;
  for (const e of w.exercises || []) for (const s of e.sets || []) if (isWorking(s)) { v += (s.kg || 0) * s.reps * timesLifted(e.exId); sets++; }
  return { volume: v, sets };
}

/** What a lost phone would cost: {workouts, days, due}. last: date of the last backup, or null. */
export function backupState({ workouts = [], metrics = [], lastExportAt = null }, last, today) {
  const n = workouts.filter((w) => !lastExportAt || (w.endedAt || 0) > lastExportAt || (!w.endedAt && w.date > last)).length;
  const days = last ? daysBetween(last, today) : null;
  const any = workouts.length > 0 || metrics.length > 0;
  return { workouts: n, days, due: any && (days === null ? n >= 3 || metrics.length > 0 && !workouts.length : n >= 8 || days >= 30) };
}

// ---------- Weekly aggregates ----------

/** Working sets per muscle per week: {weekStart: {muscle: sets}}. sharesOf(id) -> what one set counts towards (setShares()). */
export function weeklySetsByMuscle(workouts, sharesOf) {
  const out = {};
  for (const w of workouts) {
    const wk = weekOf(w.date);
    for (const e of w.exercises || []) {
      const n = (e.sets || []).filter(isWorking).length;
      if (!n) continue;
      for (const [m, share] of Object.entries(sharesOf(e.exId))) (out[wk] ||= {})[m] = (out[wk][m] || 0) + n * share;
    }
  }
  return out;
}

export function sessionsByWeek(workouts) {
  const out = {};
  for (const w of workouts) { const wk = weekOf(w.date); out[wk] = (out[wk] || 0) + 1; }
  return out;
}

export function volumeByWeek(workouts) {
  const out = {};
  for (const w of workouts) {
    const wk = weekOf(w.date);
    out[wk] = (out[wk] || 0) + workoutVolume(w).volume;
  }
  return out;
}

/** List of week starts from `from` to `to` inclusive. */
export function weeksBetween(from, to) {
  const out = [];
  for (let w = weekOf(from); w <= to; w = addDays(w, 7)) out.push(w);
  return out;
}

/** Mean of a metric over [from, to], or null. */
export function meanInWindow(metrics, key, from, to) {
  const v = metrics.filter((m) => m.date >= from && m.date <= to && Number.isFinite(m[key])).map((m) => m[key]);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Change in a metric's 7-day mean vs the previous 7 days, ending today. */
export function weekOverWeek(metrics, key, today) {
  const cur = meanInWindow(metrics, key, addDays(today, -6), today);
  const prev = meanInWindow(metrics, key, addDays(today, -13), addDays(today, -7));
  return { cur, prev, delta: cur !== null && prev !== null ? cur - prev : null };
}

/** One PR per lift (est. 1RM preferred, then heaviest, then reps), in the order lifts first appear. */
export function bestPRsByLift(prs = []) {
  const rank = { e1rm: 0, weight: 1, reps: 2 };
  const best = new Map();
  for (const p of prs) {
    const cur = best.get(p.exId);
    if (!cur || rank[p.type] < rank[cur.type]) best.set(p.exId, p);
  }
  return [...best.values()];
}

/** Number of distinct lifts with a PR across workouts. */
export const liftsWithPRs = (workouts) => workouts.reduce((a, w) => a + bestPRsByLift(w.prs).length, 0);

/** True when an exercise is done without added load. The last session decides: weight used, or typed in, before that doesn't. */
export function isBodyweightOnly(exId, workouts) {
  let last = null;
  let loaded = false;
  for (const w of workouts) for (const e of w.exercises || []) {
    const sets = e.exId === exId ? (e.sets || []).filter(isWorking) : [];
    if (!sets.length || (last && (w.date < last.date || (w.date === last.date && (w.endedAt || 0) < (last.endedAt || 0))))) continue;
    last = w;
    loaded = sets.some((s) => (s.kg || 0) > 0);
  }
  return !!last && !loaded;
}

/** Best reps in a single working set, per workout date: [{x, y}]. */
export function repsSeries(exId, workouts) {
  const byDate = {};
  for (const w of workouts) for (const e of w.exercises || []) {
    if (e.exId !== exId || oldHold(e)) continue;
    for (const s of e.sets || []) if (isWorking(s)) byDate[w.date] = Math.max(byDate[w.date] || 0, s.reps);
  }
  return Object.entries(byDate).sort(([a], [b]) => (a < b ? -1 : 1)).map(([x, y]) => ({ x, y }));
}

/** Days trained in the last `weeks` weeks ending this week: {date: count}. */
export function activityByDay(workouts, today, weeks = 16) {
  const from = addDays(weekOf(today), -7 * (weeks - 1));
  const out = {};
  for (const w of workouts) if (w.date >= from && w.date <= today) out[w.date] = (out[w.date] || 0) + 1;
  return { from, days: out };
}
