// How ready you are for a bodyweight exercise, going by every lift that trains the same muscles, and your weight. Pure.
// A guess to act on, not a measurement: people differ, so what's really been done always counts for more.
import { inSeconds, isAssisted, isTimed } from './data.js';
import { isWorking, isBodyweightOnly, worth } from './stats.js';
import { historyAt, exerciseHistory } from './engine.js';
import { loadKind, roundDownToIncrement, usesWeight } from './units.js';
import { addDays, daysBetween } from './util.js';

/**
 * The closest lift with a weight, and how much of your own weight you need on it for one full rep.
 * Pull-ups: people's best pulldown is about 0.8 of their best pull-up. Push-ups: you lift about two thirds of yourself.
 */
const MATCH = { pullup: { lifts: ['lat_pulldown'], share: 0.8 }, chinup: { lifts: ['lat_pulldown'], share: 0.8 }, pushup: { lifts: ['bench_bb', 'chest_press_m'], share: 0.65 } };
/** The same movement with a machine's help: what to train until the first full one. What you lift is the rest of you, and a full one takes all of it. */
const HELPED = { pullup: 'assisted_pullup', chinup: 'assisted_pullup' };
const RECENT = 42;
const NOW = 28;
/** How much of a gain elsewhere shows up here. Half, to be careful. */
const CARRY = 0.5;
/** Up this much since you started (percent), or this long without a try, is reason enough to have a go. */
const CLEAR_GAIN = 10;
const TRY_EVERY = 42;
/** After a try that didn't come off. */
export const TRY_AGAIN = 21;

/** Done with body weight alone, and counted in reps. */
export const isBodyLift = (ex) => !!ex && loadKind(ex) === 'bodyweight' && !isTimed(ex.id);

/** Best at a lift between two dates (from is left out): kg for one rep, or for bodyweight how many times your weight. */
function bestBetween(ex, workouts, from, to) {
  // Machines and dumbbells differ from place to place, so only where it was last done counts.
  const all = exerciseHistory(ex.id, workouts).filter((h) => h.date <= to);
  const free = isBodyLift(ex);
  let best = 0;
  for (const h of historyAt(all, all[0]?.place, loadKind(ex))) {
    if (h.date <= from) continue;
    for (const s of h.sets) {
      if (!isWorking(s)) continue;
      if (free) { if (!s.kg) best = Math.max(best, 1 + s.reps / 30); } else best = Math.max(best, worth(s.kg || 0, s.reps));
    }
  }
  return best;
}

/** How much of your own weight was lifted with a machine's help, as kg for one rep: [{x, y, set}], the best set each day. Only where it was last done: machines differ. */
export function helpedSeries(exId, weight, workouts) {
  const all = exerciseHistory(exId, workouts);
  const days = historyAt(all, all[0]?.place, 'assisted').flatMap((h) => {
    const [best] = h.sets.filter((s) => isWorking(s) && s.kg < weight).map((s) => ({ x: h.date, y: worth(weight - s.kg, s.reps), set: { kg: s.kg, reps: s.reps } })).sort((a, b) => b.y - a.y);
    return best ? [best] : [];
  });
  return days.sort((a, b) => (a.x < b.x ? -1 : 1));
}
/** The help left when a full one is worth a try, doing 10 reps: that's what goes in the plan. */
const HELP_REPS = 10;
export const helpLeft = (weight, units) => ({ kg: roundDownToIncrement(weight * (1 - 1 / (1 + HELP_REPS / 30)), 'assisted', units), reps: HELP_REPS });

/** How much a lift says about another: the same movement most, then the same muscle, then the muscles that help. */
function says(ex, other) {
  if (other.id === ex.id || isTimed(other.id) || isAssisted(other.id) || loadKind(other) === 'bands') return 0;
  if (other.primary === ex.primary) return other.pattern === ex.pattern ? 3 : other.type === 'compound' ? 2 : 1;
  return other.primary !== 'core' && ex.secondary.includes(other.primary) ? 0.5 : 0;
}

/** The last check-in with a weight up to a date, or null without one from the last six months. */
export function weighIn(metrics, date) {
  return (metrics || []).filter((x) => Number.isFinite(x.weightKg) && x.date <= date && x.date > addDays(date, -180)).sort((a, b) => (a.date < b.date ? 1 : -1))[0] || null;
}

/** Your weight around a date, or null. */
export const weightAt = (metrics, date) => weighIn(metrics, date)?.weightKg ?? null;

/** Lifts for the same muscles, then and now: {pct, lifts: [{exId, was, now, pct, body}]}, closest first. Null with too little to go on. */
export function gains(ex, { workouts, library, since, today }) {
  const lifts = library.map((e) => ({ e, w: says(ex, e) })).filter((x) => x.w).flatMap(({ e, w }) => {
    const was = bestBetween(e, workouts, addDays(since, -RECENT), since);
    const now = bestBetween(e, workouts, since > addDays(today, -NOW) ? since : addDays(today, -NOW), today);
    return was && now ? [{ exId: e.id, was, now, pct: (now / was - 1) * 100, w, body: isBodyLift(e) }] : [];
  }).sort((a, b) => b.w - a.w || b.pct - a.pct);
  if (lifts.length < 2 && !(lifts[0]?.w >= 3)) return null;
  const sum = lifts.reduce((a, x) => a + x.w, 0);
  // One odd number shouldn't decide it.
  return { pct: lifts.reduce((a, x) => a + Math.max(-20, Math.min(30, x.pct)) * x.w, 0) / sum, lifts: lifts.map(({ w, ...x }) => x) };
}

/**
 * Ready to try a first full one? since: when building up to it began. tried: the last go that didn't come off.
 * {ready, why: 'strength'|'gain'|'time'|null, lift, have, need, weight, gain, set}: have and need are on the closest lift, when it and your weight are known.
 * set: the best one with a machine's help, when that's the lift.
 */
export function readyFor(ex, { workouts, metrics, library, since, tried = null, today }) {
  const m = MATCH[ex.id];
  const weight = weightAt(metrics, today);
  const near = m ? m.lifts.map((id) => ({ lift: id, have: bestBetween(library.find((e) => e.id === id) || { id }, workouts, addDays(today, -RECENT), today) })).sort((a, b) => b.have - a.have)[0] : null;
  let [lift, have, need] = near?.have ? [near.lift, near.have, weight ? weight * m.share : null] : [m?.lifts[0] || null, null, weight && m ? weight * m.share : null];
  // The same movement with some help says more than any other lift, once it's been done.
  const [helped] = weight && HELPED[ex.id] ? helpedSeries(HELPED[ex.id], weight, workouts).filter((p) => p.x > addDays(today, -RECENT) && p.x <= today).sort((a, b) => b.y - a.y) : [];
  if (helped) [lift, have, need] = [HELPED[ex.id], helped.y, weight];
  const from = tried && tried > since ? tried : since;
  const gain = gains(ex, { workouts, library, since, today });
  const days = daysBetween(from, today);
  const trained = workouts.filter((w) => w.date > from && w.date <= today && (w.exercises || []).some((e) => library.find((x) => x.id === e.exId)?.primary === ex.primary)).length;
  const why = tried && daysBetween(tried, today) < TRY_AGAIN ? null
    : have && need && have >= need ? 'strength'
      : gain?.pct >= CLEAR_GAIN && daysBetween(since, today) >= 28 ? 'gain'
        : days >= TRY_EVERY && trained >= 6 ? 'time' : null;
  return { ready: !!why, why, lift, have, need, weight, gain, set: helped?.set || null };
}

/**
 * More reps than last time, because everything else has moved on: {now, target, since, gain, lighter} or null.
 * Only what's better since that number was first reached counts, so ordinary progress never sets it off.
 */
export function moreReps(ex, { workouts, metrics, library, today }) {
  if (!isBodyLift(ex) || !isBodyweightOnly(ex.id, workouts)) return null;
  const all = exerciseHistory(ex.id, workouts).filter((h) => h.date <= today && !inSeconds(h)).map((h) => ({ date: h.date, reps: Math.max(0, ...h.sets.filter((s) => !s.kg).map((s) => s.reps)) })).reverse();
  const recent = all.filter((h) => h.date > addDays(today, -RECENT) && h.reps);
  if (!recent.length) return null;
  const now = Math.max(...recent.map((h) => h.reps));
  const since = recent.find((h) => h.reps === now).date;
  if (daysBetween(since, today) < 14) return null;
  const gain = gains(ex, { workouts, library, since, today });
  if (!gain || gain.pct <= 0) return null;
  const [w0, w1] = [weightAt(metrics, since), weightAt(metrics, today)];
  const lighter = w0 && w1 ? w0 - w1 : 0;
  const can = 30 * ((1 + now / 30) * (1 + (gain.pct * CARRY) / 100) * (lighter ? w0 / w1 : 1) - 1);
  const target = Math.min(now + 3, Math.floor(can));
  return target > now ? { now, target, since, gain, lighter } : null;
}

/** What to train while a full one is out of reach: the same movement with a machine's help, or the closest lift with a weight that this place has. */
export function buildWith(ex, library, can) {
  const near = nearLifts(ex.id);
  const rank = (e) => (near.includes(e.id) ? near.indexOf(e.id) : e.pattern === ex.pattern ? 10 : 20) + (e.type === ex.type ? 0 : 5);
  return library.map((e, i) => [e, i]).filter(([e]) => e.primary === ex.primary && usesWeight(e) && (!isAssisted(e.id) || e.id === HELPED[ex.id]) && can(e)).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])[0]?.[0] || null;
}
/** The closest lifts for one that's being built up to, best first. */
export const nearLifts = (exId) => [HELPED[exId], ...(MATCH[exId]?.lifts || [])].filter(Boolean);

/** The next step up from a bodyweight exercise, easiest first. A pull-up isn't here: it has weight added instead. */
const HARDER = { incline_pushup: ['pushup'], pushup: ['deficit_pushup', 'decline_pushup'], bench_dip: ['diamond_pushup'], pike_pushup: ['pike_pushup_up'],
  crunch: ['reverse_crunch'], reverse_crunch: ['hanging_leg_raise'], glute_bridge: ['sl_glute_bridge'], squat_bw: ['split_squat_bw'], split_squat_bw: ['split_squat_db'], lunge_rev_bw: ['split_squat_db'],
  hinge_sl_bw: ['sl_rdl_db'], slide_curl: ['nordic_curl'], calf_bw: ['calf_sl_db', 'calf_sl_bw'], calf_sl_bw: ['calf_sl_db'] };
export const harderThan = (exId) => HARDER[exId] || [];
