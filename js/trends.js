// Which lifts are going up, stuck or slipping, and whether a change to the plan worked. Pure.
import { isAway } from './away.js';
import { isAssisted, isTimed } from './data.js';
import { exerciseHistory } from './engine.js';
import { askedKg, isWorking, steady, worth } from './stats.js';
import { loadKind } from './units.js';
import { addDays, daysBetween } from './util.js';

export const DEEP_DAYS = 56;
const RECENT = 21;

/** One value per session, newest first: what the best set was worth, or reps for bodyweight work. Lighter and test sessions don't count. */
export function values(exId, workouts, from, to) {
  if (isAssisted(exId)) return []; // its weight is help: js/steps.js follows it instead
  const h = exerciseHistory(exId, workouts, { before: to }).filter((x) => x.date >= from);
  const loaded = !!h[0]?.sets.some((s) => s.kg > 0); // by reps once it's done without weight
  if (loaded && isTimed(exId)) return []; // longer or heavier: there's no one number for both
  return h.map((x) => ({ date: x.date, restSec: x.restSec || 0,
    y: Math.max(0, ...x.sets.map((s) => (loaded ? worth(s.kg || 0, s.reps) : s.reps))) })).filter((x) => x.y > 0);
}
const best = (xs) => Math.max(...xs.map((x) => x.y));
const mean = (xs, f) => xs.reduce((a, x) => a + f(x), 0) / xs.length;

/**
 * How a lift is going over eight weeks: {exId, state: 'up'|'flat'|'down', pct, weeks, now} or null with too little to go on.
 * weeks: how long since it last improved.
 */
export function liftTrend(exId, workouts, today) {
  const v = values(exId, workouts, addDays(today, -DEEP_DAYS), today);
  const now = v.filter((x) => x.date > addDays(today, -RECENT));
  const old = v.filter((x) => x.date <= addDays(today, -RECENT));
  if (now.length < 2 || old.length < 3 || daysBetween(old[old.length - 1].date, today) < 35) return null;
  // Much shorter rests make every lift look weaker than it is.
  const [r0, r1] = [mean(now, (x) => x.restSec), mean(old, (x) => x.restSec)];
  if (r0 && r1 && r0 < r1 * 0.67) return null;
  const pct = (best(now) / best(old) - 1) * 100;
  const top = best(v);
  const first = [...v].reverse().find((x) => x.y >= top * 0.99);
  return { exId, pct, now: best(now), weeks: Math.floor(daysBetween(first.date, today) / 7), state: pct >= 1.5 ? 'up' : pct <= -4 ? 'down' : 'flat' };
}

const liftsSince = (workouts, from, today) => [...new Set(workouts.filter((w) => w.date >= from && w.date <= today).flatMap((w) => (w.exercises || []).map((e) => e.exId)))];

/** Lifts still being trained that haven't improved for three weeks or more, longest first: [{exId, state, weeks, ...}]. */
export function stalledLifts(workouts, today, max = 2) {
  return liftsSince(workouts, addDays(today, -RECENT), today).map((id) => liftTrend(id, workouts, today))
    .filter((t) => t && t.state !== 'up' && t.weeks >= 3).sort((a, b) => b.weeks - a.weeks).slice(0, max);
}

// ---------- Overall ----------

/** Sessions of one exercise before it says anything about getting stronger: two to start from, then one to compare. */
export const START = 3;
/** Not done for this many days and training days: no longer part of the average. Both, so a break doesn't hide what it cost. */
const GONE = { days: 42, sessions: 12 };
/** What holds a weight that can go up. */
export const WEIGHTED = ['barbell', 'machine', 'cable', 'dumbbell', 'kettlebell'];

/**
 * Getting stronger, over everything with a weight: {points: [{x, y}], pct, need, lifts: {exId: pct}}.
 * y: percent up on where someone started, for each day trained. need: sessions of one
 * exercise still to go before there's a line, or 0.
 *
 * Each exercise is its best estimated max from the last two sessions, against its first. Best set against best set, so doing more sets isn't getting stronger. A heavier weight for the reps asked never counts as a loss (steady()). The line is their average, big
 * lifts counting double. One that's new, or comes back after a long time, joins where the line is, and one that's dropped leaves without
 * moving it, so only getting stronger or weaker does. Machines and dumbbells differ between places, so each place counts apart.
 */
export function overall(workouts, library, today) {
  const byId = new Map(library.map((e) => [e.id, e]));
  const list = workouts.filter((w) => w.date <= today && w.exercises?.length).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.endedAt || 0) - (b.endedAt || 0)));
  const placeOf = {}; // where each was last done: older workouts didn't say
  for (const w of list) for (const e of w.exercises) if (w.place) placeOf[e.exId] = w.place;
  const dates = new Map(); // date -> {key: best that day}
  for (const w of list) for (const e of w.exercises) {
    const ex = byId.get(e.exId);
    const kind = loadKind(ex);
    if (!ex || e.eased || isTimed(e.exId) || !WEIGHTED.includes(kind)) continue;
    const y = Math.max(0, ...(e.sets || []).filter(isWorking).map((s) => worth(s.kg || 0, s.reps)));
    if (!y) continue;
    const key = kind === 'barbell' ? e.exId : `${e.exId}|${w.place || placeOf[e.exId] || ''}`;
    if (!dates.has(w.date)) dates.set(w.date, {});
    const day = dates.get(w.date);
    const kg = askedKg(e.sets || [], e.repMin);
    day[key] = { y: Math.max(day[key]?.y || 0, y), kg: Math.max(day[key]?.kg || 0, kg) };
  }

  const all = {}; // key -> {ys, at, n, count, first, scale}: scale is there while it's part of the line
  const points = [];
  const level = (x) => Math.max(...x.ys.slice(-2));
  const weight = (key) => (byId.get(key.split('|')[0]).type === 'compound' ? 2 : 1);
  const members = () => Object.keys(all).filter((k) => all[k].scale);
  const mean = (keys) => keys.reduce((a, k) => a + weight(k) * all[k].scale * level(all[k]), 0) / keys.reduce((a, k) => a + weight(k), 0);
  let fix = 1; // keeps the line where it is when an exercise leaves
  let now = 1;
  [...dates].forEach(([date, day], n) => {
    const gone = (x) => daysBetween(x.at, date) >= GONE.days && n - x.n > GONE.sessions;
    const stay = members().filter((k) => day[k] || !gone(all[k]));
    if (stay.length && stay.length < members().length) {
      for (const k of members()) if (!stay.includes(k)) delete all[k].scale;
      fix = now / mean(stay);
    }
    for (const [k, d] of Object.entries(day)) {
      const x = (all[k] ||= { ys: [], first: null, count: 0 });
      if (x.at && !x.scale && gone(x)) Object.assign(x, { ys: [], was: null });
      x.was = steady(x.was, { ...d, ok: d.kg > 0 });
      x.ys.push(x.was.y);
      Object.assign(x, { at: date, n, count: x.count + 1 });
      x.first ??= d.y;
    }
    if (members().length) now = fix * mean(members());
    for (const k of Object.keys(day)) if (!all[k].scale && all[k].ys.length) all[k].scale = now / (fix * level(all[k]));
    if (members().length) points.push({ x: date, y: (now - 1) * 100 });
  });

  const lifts = {};
  for (const [k, x] of Object.entries(all).sort(([, a], [, b]) => (a.at < b.at ? -1 : 1))) if (x.first && x.ys.length >= START) lifts[k.split('|')[0]] = (level(x) / x.first - 1) * 100;
  const need = Math.max(0, START - Math.max(0, ...Object.values(all).map((x) => x.count)));
  return { points: need ? [] : points, pct: need ? 0 : (now - 1) * 100, need, lifts };
}

/** How much stronger since a day, from overall()'s points: {pct, points}, starting from 0 where the line was on that day. Null when nothing's been done since. */
export function gainSince(points, from) {
  const was = points.filter((p) => p.x <= from).pop();
  if (!was) return points.length ? { pct: points.at(-1).y, points } : null;
  const since = points.filter((p) => p.x > from).map((p) => ({ x: p.x, y: ((100 + p.y) / (100 + was.y) - 1) * 100 }));
  return since.length ? { pct: since.at(-1).y, points: [{ x: from, y: 0 }, ...since] } : null;
}

// ---------- Trials ----------
// trial = { id, key, title, since, weeks, undo: [edits], watch: [exId], before: {exId: value}, done?: 'kept'|'undone' }

export const activeTrial = (coach) => (coach?.trials || []).find((t) => !t.done) || null;

/** The day a trial has had long enough. Days away don't count. */
export function trialEnds(t, away = []) {
  let end = addDays(t.since, 7 * t.weeks);
  for (let d = t.since; d < end; d = addDays(d, 1)) if (isAway(away, d)) end = addDays(end, 1);
  return end;
}

/** Best recent value of each lift, to compare with later. */
export const baseline = (exIds, workouts, today) => Object.fromEntries(exIds.map((id) => [id, values(id, workouts, addDays(today, -28), today)]).filter(([, v]) => v.length).map(([id, v]) => [id, best(v)]));

/** Did it work? {enough, worked, lifts: [{exId, from, to, pct}]} */
export function trialResult(t, workouts, today) {
  const lifts = [];
  for (const id of t.watch) {
    const v = values(id, workouts, t.since, today);
    if (v.length < 3) continue;
    // A new exercise has nothing to compare with but its own first sessions.
    const from = t.before[id] ?? best(v.slice(-1));
    const to = best(v.slice(0, 3));
    lifts.push({ exId: id, from, to, pct: (to / from - 1) * 100 });
  }
  if (!lifts.length) return { enough: false, worked: false, lifts };
  return { enough: true, worked: mean(lifts, (l) => l.pct) >= 1.5, lifts };
}
