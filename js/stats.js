// Training and body statistics. Pure, DOM-free.
import { timesLifted } from './counting.js';
import { findExercise, inSeconds, isAssisted, isMain, isTimed } from './data.js';
import { addDays, daysBetween, weekStart as weekOf } from './util.js';

export const E1RM_MAX_REPS = 12;
/** Sessions of an exercise before its weight, or a record, says much about someone. */
export const BASELINE = 3;

/** Epley estimated 1RM. r = 1 gives w. */
export function epley(kg, reps) {
  if (!kg || !reps) return 0;
  if (reps === 1) return kg;
  return kg * (1 + reps / 30);
}

/** Sets of up to this many reps say how strong someone is. After that it's stamina. */
const COUNTS_TO = 20;
/**
 * How good a set was: what it's worth for one rep. The one way to compare sets, whether for records, best sets, how much stronger or stuck.
 * Up to 12 reps it's the estimated max. Above that an estimate reads too high, so each rep adds half as much. For kg goals and
 * levels, which are a real number, use sets of 12 or fewer (`most` in e1rmSeries()).
 */
export function worth(kg, reps) {
  return epley(kg, Math.min(reps, E1RM_MAX_REPS) + Math.max(0, Math.min(reps, COUNTS_TO) - E1RM_MAX_REPS) / 2);
}

/**
 * What could be lifted once, going by a whole session: {y, set}. Not for comparing sets or saying how much stronger: that's worth(), or an extra set would look like a gain.
 *
 * A set done after others at that weight, or heavier, was done tired, so there was more in it. Each one before adds a tenth of its reps, three sets at most:
 * 10, 10, 10, 10 says about as much as one set of 13. That's on the careful side: going all out, later sets lose far more than that with rests of up to 3 minutes
 * (18 to 24 reps in all over three sets with a weight good for 10), so it says no more than the first set did. With 5 minutes it can be a few percent over.
 *
 * A set is worth at least what it would be at any lighter weight that day, so going up for the last set never says less than staying put.
 */
export function onceFrom(sets, most = Infinity) {
  let best = { y: 0, set: null };
  const done = sets.filter(isWorking);
  done.forEach((s, i) => {
    if (s.reps > most) return;
    for (const kg of new Set(done.slice(0, i + 1).map((x) => x.kg || 0))) {
      if (kg > (s.kg || 0)) continue;
      const before = done.slice(0, i).filter((x) => (x.kg || 0) >= kg).map((x) => Math.min(x.reps, s.reps)).sort((a, b) => b - a).slice(0, 3);
      const y = worth(kg, s.reps === 1 ? 1 : s.reps + before.reduce((a, r) => a + r, 0) / 10);
      if (y > best.y) best = { y, set: s };
    }
  });
  return best;
}

/**
 * Going up in weight and doing the reps asked isn't getting weaker, though a set of 8 is worth a little less than the 12 that earned it.
 * was: {y, kg}, what the last session was worth and the weight it was done at. now: the same for this one, and `ok`: it had the reps asked. Returns this one, no lower than it should be.
 */
export const steady = (was, { y, kg, ok }) => (was && ok && kg > was.kg && y < was.y ? was : { y, kg });
/** The heaviest a set was done at with the reps asked, or 0. */
export const askedKg = (sets, repMin) => Math.max(0, ...sets.filter((s) => isWorking(s) && s.reps >= (repMin || 1)).map((s) => s.kg || 0));

/** Holds logged as reps, before they were timed, can't be compared with seconds. */
const oldHold = (e) => isTimed(e.exId) && !inSeconds(e);

const lifted = (s) => s.done && !s.warmup && Number.isFinite(s.reps) && s.reps > 0;
/** A set that says how strong someone is. A drop set doesn't: it's done tired, at a lighter weight. */
export const isWorking = (s) => isMain(s) && lifted(s);

/** What could be lifted once, going by an exercise entry (working sets of up to `most` reps). */
export function entryE1rm(entry, most = E1RM_MAX_REPS) {
  if (isAssisted(entry.exId) || isTimed(entry.exId)) return 0; // that weight is help, or held still, not something lifted
  return onceFrom(entry.sets || [], most).y;
}

/** One point per day trained: [{x: date, y}], the best of valueOf(entry). A lighter session only counts when it beat everything before it, so taking it easy never looks like getting weaker. */
function daily(exId, workouts, valueOf, less = false) {
  const better = (a, b) => (less ? a < b : a > b);
  const by = {};
  for (const w of workouts) for (const e of w.exercises || []) {
    const v = e.exId === exId ? valueOf(e) : 0;
    if (!v || !Number.isFinite(v)) continue;
    const kind = e.eased ? 'eased' : 'real';
    const d = (by[w.date] ||= {});
    if (d[kind] === undefined || better(v, d[kind])) d[kind] = v;
  }
  const out = [];
  let top = null;
  for (const [x, { real, eased }] of Object.entries(by).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const y = eased !== undefined && (real === undefined ? top !== null && better(eased, top) : better(eased, real)) ? eased : real;
    if (y === undefined) continue;
    out.push({ x, y });
    if (top === null || better(y, top)) top = y;
  }
  // Only ever done lightly: that's all there is to show.
  return out.length ? out : Object.entries(by).sort(([a], [b]) => (a < b ? -1 : 1)).map(([x, d]) => ({ x, y: d.eased }));
}
const setsOf = (e) => (e.sets || []).filter(isWorking);

/**
 * Every time an exercise was done, newest first: [{id, date, place, sets, eased, test, timed, y}]. Everything done, drop sets and lighter sessions too.
 * est: about what could be lifted once, going by that day, or null when the graph leaves the day out.
 */
export function sessionsOf(exId, workouts) {
  const at = new Map(e1rmSeries(exId, workouts, Infinity).map((p) => [p.x, p.y]));
  return workouts.flatMap((w) => (w.exercises || []).filter((e) => e.exId === exId).map((e) => {
    const est = entryE1rm(e, Infinity);
    return { id: w.id, date: w.date, ended: w.endedAt || 0, place: w.place ?? null, sets: (e.sets || []).filter(lifted), eased: !!e.eased, test: !!e.test, timed: inSeconds(e), est: est && at.get(w.date) === est ? est : null };
  })).filter((s) => s.sets.length).sort((a, b) => (a.date === b.date ? b.ended - a.ended : a.date < b.date ? 1 : -1));
}

/** e1RM series [{x: date, y}] for an exercise, one point per day. most: Infinity counts sets of any length, for how it's going rather than what could be lifted once. */
export const e1rmSeries = (exId, workouts, most = E1RM_MAX_REPS) => daily(exId, workouts, (e) => entryE1rm(e, most));

/**
 * For a lift's graph: the heaviest weight really lifted each day, and about what could be lifted once: [{x, y, est}].
 * est goes by the last two sessions, like the graphs of the main lifts: nobody loses strength in a few days, so one day of fewer reps isn't a drop.
 */
export function liftedSeries(exId, workouts) {
  let was = null;
  let last = 0;
  return e1rmSeries(exId, workouts, Infinity).map(({ x, y }) => {
    const all = workouts.filter((w) => w.date === x).flatMap((w) => (w.exercises || []).filter((e) => e.exId === exId));
    const real = all.filter((e) => !e.eased);
    const did = real.length ? real : all;
    const kg = Math.max(...did.map((e) => askedKg(e.sets || [], e.repMin)));
    was = steady(was, { y, kg, ok: kg > 0 });
    const est = Math.max(last, was.y);
    last = was.y;
    return { x, y: Math.max(...did.flatMap(setsOf).map((s) => s.kg || 0)), est };
  });
}

/** Least help used on an assisted machine, per workout date: [{x, y}]. */
export const helpSeries = (exId, workouts) => daily(exId, workouts, (e) => Math.min(...setsOf(e).filter((s) => s.kg).map((s) => s.kg)), true);

/** Heaviest weight held each workout date: [{x, y}]. */
export const heldSeries = (exId, workouts) => daily(exId, workouts, (e) => Math.max(0, ...setsOf(e).map((s) => s.kg || 0)));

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

/**
 * Bests for one exercise across workouts: {e1rm, kg, repsAt: {kg: reps}, top}. On an assisted machine kg is the least help, and there's no e1rm.
 * e1rm is what the best set was worth, and top is that set. Lighter sessions don't count.
 */
export function exerciseBests(exId, workouts) {
  const b = { e1rm: 0, kg: 0, repsAt: {}, sessions: 0, top: null };
  const help = isAssisted(exId);
  for (const w of workouts) for (const e of w.exercises || []) {
    if (e.exId !== exId || e.eased || oldHold(e)) continue;
    let any = false;
    for (const s of e.sets || []) {
      if (!isWorking(s)) continue;
      any = true;
      const kg = s.kg || 0;
      if (help) { if (kg) b.kg = Math.min(b.kg || Infinity, kg); } else {
        const v = worth(kg, s.reps);
        if (v > b.e1rm) Object.assign(b, { e1rm: v, top: { kg, reps: s.reps } });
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
 * heaviest: {kg, reps}, the most ever lifted when that was in another set, or null. Lighter sessions only count when there's nothing else.
 */
export function bestSets(workouts) {
  const by = new Map();
  for (const w of [...workouts].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.endedAt || 0) - (b.endedAt || 0)))) for (const e of w.exercises || []) {
    if (oldHold(e)) continue;
    const help = isAssisted(e.exId);
    for (const s of e.sets || []) if (isWorking(s) && (!help || s.kg)) { if (!by.has(e.exId)) by.set(e.exId, []); by.get(e.exId).push({ kg: s.kg || 0, reps: s.reps, date: w.date, eased: !!e.eased }); }
  }
  return [...by].map(([exId, all]) => {
    const real = all.filter((s) => !s.eased);
    const sets = (real.length ? real : all).map(({ eased, ...s }) => s);
    const help = isAssisted(exId);
    const plain = !help && isBodyweightOnly(exId, workouts);
    const rank = (s) => (help ? [-s.kg, s.reps] : plain ? [s.reps, s.kg] : [worth(s.kg, s.reps), s.kg, s.reps]);
    const top = (by) => sets.reduce((a, s) => { const [x, y] = [by(s), by(a)]; const i = x.findIndex((v, k) => Math.abs(v - y[k]) > 1e-9); return i >= 0 && x[i] > y[i] ? s : a; });
    const best = top(rank);
    const heavy = top((s) => [s.kg, s.reps]);
    return { exId, ...best, heaviest: !help && !plain && heavy.kg > best.kg ? { kg: heavy.kg, reps: heavy.reps } : null };
  });
}

/** Most reps ever done at weight >= kg, or with no more help than this. */
function bestRepsAtOrAbove(bests, kg, help) {
  let r = 0;
  for (const [w, reps] of Object.entries(bests.repsAt)) if (help ? Number(w) <= kg : Number(w) >= kg) r = Math.max(r, reps);
  return r;
}

/**
 * PRs in `workout` compared with `prior` workouts. None until an exercise's third session, while nearly every set beats the last, or for a lighter one.
 * A record is always the best there's been: a set worth more than any other, or the heaviest. More reps than before at an easy weight isn't one,
 * so 'reps' is for exercises without a weight, and for the least help on an assisted machine.
 * Returns [{exId, type: 'e1rm'|'weight'|'reps', value, kg, reps, previous, beat?}]. beat: the set it was better than.
 */
export function detectPRs(workout, prior) {
  const prs = [];
  for (const e of workout.exercises || []) {
    const help = isAssisted(e.exId);
    const sets = (e.sets || []).filter((s) => isWorking(s) && (!help || s.kg));
    if (!sets.length || e.eased || oldHold(e)) continue;
    const before = exerciseBests(e.exId, prior);
    if (before.sessions < BASELINE - 1) continue;
    const small = findExercise(e.exId)?.type === 'isolation';
    let bestE = null;
    for (const s of help || isTimed(e.exId) ? [] : sets) {
      const v = worth(s.kg || 0, s.reps);
      // On a small exercise an extra rep comes most weeks, so only more weight is worth calling a record.
      if (small && (s.kg || 0) <= before.kg + 1e-9) continue;
      if (v > before.e1rm + 1e-9 && (!bestE || v > bestE.value)) bestE = { exId: e.exId, type: 'e1rm', value: v, kg: s.kg, reps: s.reps, previous: before.e1rm, ...(before.top ? { beat: before.top } : {}) };
    }
    if (bestE) prs.push(bestE);
    const heaviest = sets.reduce((a, s) => ((help ? s.kg < a.kg : (s.kg || 0) > (a.kg || 0)) ? s : a), sets[0]);
    if (help ? before.kg && heaviest.kg < before.kg - 1e-9 : (heaviest.kg || 0) > before.kg + 1e-9) prs.push({ exId: e.exId, type: 'weight', value: heaviest.kg, kg: heaviest.kg, reps: heaviest.reps, previous: before.kg });
    let bestR = null;
    for (const s of sets) {
      if (help ? s.kg > before.kg + 1e-9 : s.kg && (!isTimed(e.exId) || s.kg < before.kg - 1e-9)) continue;
      const prev = bestRepsAtOrAbove(before, s.kg || 0, help);
      if (prev > 0 && s.reps > prev && (!bestR || s.reps - prev > bestR.value - bestR.previous)) {
        bestR = { exId: e.exId, type: 'reps', value: s.reps, kg: s.kg, reps: s.reps, previous: prev };
      }
    }
    if (bestR) prs.push(bestR);
  }
  return prs;
}

/** Oldest first. */
const byDate = (workouts) => [...workouts].sort((a, b) => (a.date === b.date ? (a.endedAt || 0) - (b.endedAt || 0) : a.date < b.date ? -1 : 1));

/** Put a workout in, new or changed: in its place by date, with every record worked out again. */
export const putWorkout = (workouts, w) => recomputeAllPRs(byDate([...workouts.filter((x) => x.id !== w.id), w]));

/** Recompute PRs for every workout in date order (after an edit or delete). */
export function recomputeAllPRs(workouts) {
  const sorted = byDate(workouts);
  const done = [];
  const out = new Map();
  for (const w of sorted) {
    out.set(w.id, detectPRs(w, done));
    done.push(w);
  }
  return workouts.map((w) => ({ ...w, prs: out.get(w.id) || [] }));
}

/** Everything lifted, counting both dumbbells and both sides, though they're logged as one, and drop sets, though they aren't sets of their own. */
export function workoutVolume(w) {
  let v = 0, sets = 0;
  for (const e of w.exercises || []) for (const s of e.sets || []) if (lifted(s)) { v += (s.kg || 0) * s.reps * timesLifted(e.exId); if (isMain(s)) sets++; }
  return { volume: v, sets };
}

/** What a lost phone would cost: {workouts, days, due}. last: date of the last backup, or null. Due after the first few workouts, then every 8, or once a month. */
export function backupState({ workouts = [], lastExportAt = null }, last, today) {
  const n = workouts.filter((w) => !lastExportAt || (w.endedAt || 0) > lastExportAt || (!w.endedAt && w.date > last)).length;
  const days = last ? daysBetween(last, today) : null;
  return { workouts: n, days, due: days === null ? n >= 3 : n >= 8 || (n > 0 && days >= 30) };
}
/** Should it be asked about today? Once a week at most: `asked` is the day it last was, and it stays up that day unless it was put off (`later`). */
export const askBackup = (b, { asked = null, later = null }, today) => b.due && later !== today && (!asked || asked === today || daysBetween(asked, today) >= 7);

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

/** The same, most worth saying first: a goal's lift, then a big one, then the one that moved furthest. */
export function rankedPRs(prs, goals = []) {
  const rank = (p) => (goals.includes(p.exId) ? 0 : findExercise(p.exId)?.type === 'compound' ? 1 : 2);
  const gain = (p) => (p.previous ? Math.abs(p.value - p.previous) / p.previous : 0);
  return bestPRsByLift(prs).sort((a, b) => rank(a) - rank(b) || gain(b) - gain(a));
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
export const repsSeries = (exId, workouts) => daily(exId, workouts, (e) => (oldHold(e) ? 0 : Math.max(0, ...setsOf(e).map((s) => s.reps))));
