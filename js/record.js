// Looking back: a month on one page, the year, this time last year and lifetime totals. Pure.
import { MUSCLES, MUSCLE_LABEL } from './data.js';
import { isWorking, liftsWithPRs, weeklySetsByMuscle, workoutVolume } from './stats.js';
import { values } from './trends.js';
import { isAwayWeek } from './away.js';
import { goalFor } from './game.js';
import { addDays, weekStart, weekday } from './util.js';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m) => MONTHS[Number(m.slice(5)) - 1];
export const monthOf = (date) => date.slice(0, 7);
export const shiftMonth = (m, n) => { const k = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + n; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; };
const range = (m) => [`${m}-01`, addDays(`${shiftMonth(m, 1)}-01`, -1)];
const within = (ws, from, to) => ws.filter((w) => w.date >= from && w.date <= to);
const top = (xs) => Math.max(...xs.map((x) => x.y));

/** Plain totals for some workouts. */
export function totals(ws) {
  const t = { workouts: ws.length, days: new Set(ws.map((w) => w.date)).size, minutes: 0, volume: 0, sets: 0, reps: 0, cardio: 0, km: 0, records: liftsWithPRs(ws) };
  for (const w of ws) {
    // An app left open overnight isn't a nine-hour workout.
    t.minutes += Math.min(180, (w.durationSec || 0) / 60);
    const v = workoutVolume(w);
    t.volume += v.volume; t.sets += v.sets;
    for (const e of w.exercises || []) for (const s of e.sets || []) if (isWorking(s)) t.reps += s.reps;
    for (const c of w.cardio || []) { t.cardio += c.minutes || 0; t.km += c.distanceKm || 0; }
  }
  return { ...t, minutes: Math.round(t.minutes), km: Math.round(t.km * 10) / 10 };
}

/** Every lift done in a period against the two months before it: [{exId, from, to, pct, n}], biggest change first. */
function changes(workouts, from, to) {
  const ids = [...new Set(within(workouts, from, to).flatMap((w) => (w.exercises || []).map((e) => e.exId)))];
  return ids.map((exId) => {
    const now = values(exId, workouts, from, to);
    const was = values(exId, workouts, addDays(from, -62), addDays(from, -1));
    if (now.length < 2 || was.length < 2) return null;
    return { exId, from: top(was), to: top(now), pct: (top(now) / top(was) - 1) * 100, n: now.length };
  }).filter(Boolean).sort((a, b) => b.pct - a.pct);
}

/**
 * One month on a page: {month, totals, before, improved, stuck, change}
 * args: {workouts, goals, away, targets: {muscle: {min}}, exMuscle(id), name(id), today}
 */
export function monthReview(month, { workouts, goals = [], away = [], targets = {}, exMuscle, name, today }) {
  const [from, end] = range(month);
  const to = end > today ? today : end;
  const ws = within(workouts, from, to);
  if (!ws.length) return null;
  const all = changes(workouts, from, to);
  const improved = all.filter((c) => c.pct >= 1.5).slice(0, 3);
  const stuck = all.filter((c) => c.pct < 1 && c.n >= 3).sort((a, b) => b.n - a.n).slice(0, 2);

  // Full weeks inside the month, leaving out time away.
  const weeks = [];
  for (let w = weekStart(addDays(from, 6)); addDays(w, 6) <= to; w = addDays(w, 7)) if (!isAwayWeek(away, w)) weeks.push(w);
  const daysIn = (w) => new Set(within(ws, w, addDays(w, 6)).map((x) => x.date)).size;
  const short = weeks.filter((w) => daysIn(w) < goalFor(goals, w));
  const sets = weeklySetsByMuscle(ws, exMuscle);
  const avg = (m) => weeks.reduce((a, w) => a + (sets[w]?.[m] || 0), 0) / (weeks.length || 1);
  const low = MUSCLES.filter((m) => targets[m]?.min && avg(m) < targets[m].min * 0.6).sort((a, b) => avg(a) / targets[a].min - avg(b) / targets[b].min)[0];

  let change;
  if (weeks.length >= 2 && short.length > weeks.length / 2) {
    change = { kind: 'days', text: `You hit your weekly goal in ${weeks.length - short.length} of ${weeks.length} weeks. Fewer planned days that you finish beat more that you miss.` };
  } else if (weeks.length >= 2 && low) {
    const a = Math.round(avg(low));
    change = { kind: 'muscle', text: `${MUSCLE_LABEL[low]} got ${a ? `about ${a} set${a === 1 ? '' : 's'}` : 'no sets'} a week, against a target of ${targets[low].min}. Add an exercise for it.` };
  } else if (stuck.length) {
    change = { kind: 'lift', text: `${name(stuck[0].exId)} stayed where it was over ${stuck[0].n} sessions. Try a similar exercise, or one more set.` };
  } else change = { kind: 'none', text: 'Nothing. What you\'re doing is working, so keep going.' };
  const [pf, pt] = range(shiftMonth(month, -1));
  const prev = within(workouts, pf, pt);
  return { month, partial: end > today, totals: totals(ws), before: prev.length ? totals(prev) : null, improved, stuck, change };
}

/** The year so far, or a past one. */
export function yearReview(year, { workouts, exMuscle, today }) {
  const from = `${year}-01-01`;
  const to = `${year}-12-31` > today ? today : `${year}-12-31`;
  const ws = within(workouts, from, to).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (!ws.length) return null;
  const count = (keys) => { const c = {}; for (const k of keys) if (k) c[k] = (c[k] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]); };
  const lifts = [...new Set(ws.flatMap((w) => (w.exercises || []).map((e) => e.exId)))].map((exId) => {
    const v = values(exId, ws, from, to);
    if (v.length < 6) return null;
    const start = top(v.slice(-3));
    const end = top(v.slice(0, 3));
    return { exId, from: start, to: end, pct: (end / start - 1) * 100 };
  }).filter((x) => x && x.pct >= 2).sort((a, b) => b.pct - a.pct);
  const weeks = new Set(ws.map((w) => weekStart(w.date)));
  let run = 0; let longest = 0;
  for (let w = weekStart(ws[0].date); w <= to; w = addDays(w, 7)) { run = weeks.has(w) ? run + 1 : 0; longest = Math.max(longest, run); }
  return {
    year, totals: totals(ws), gains: lifts.slice(0, 3), longest,
    months: MONTHS.map((_, i) => ({ month: i, n: ws.filter((w) => Number(w.date.slice(5, 7)) === i + 1).length })),
    weekday: Number(count(ws.map((w) => String(weekday(w.date))))[0][0]),
    exercise: count(ws.flatMap((w) => (w.exercises || []).map((e) => e.exId)))[0] || null,
    muscle: count(ws.flatMap((w) => (w.exercises || []).flatMap((e) => e.sets.filter(isWorking).map(() => exMuscle(e.exId)))))[0] || null,
  };
}

/** The same weeks last year against now, or null. */
export function lastYear({ workouts, today }) {
  const then = addDays(today, -364);
  const old = within(workouts, addDays(then, -13), addDays(then, 14));
  const now = within(workouts, addDays(today, -27), today);
  if (!old.length || !now.length) return null;
  const lifts = [...new Set(old.flatMap((w) => (w.exercises || []).map((e) => e.exId)))].map((exId) => {
    const [a, b] = [values(exId, workouts, addDays(then, -13), addDays(then, 14)), values(exId, workouts, addDays(today, -27), today)];
    return a.length && b.length ? { exId, from: top(a), to: top(b), pct: (top(b) / top(a) - 1) * 100 } : null;
  }).filter(Boolean).sort((a, b) => b.pct - a.pct);
  return { from: addDays(then, -13), then: totals(old), now: totals(now), lifts: lifts.slice(0, 3) };
}

/** Something to picture a total weight by. */
export function likeWhat(kg) {
  const things = [[1.5e8, 'cruise ship', 1.2e8], [4e5, 'jumbo jet', 4e5], [1.2e5, 'blue whale', 1.2e5], [12000, 'double-decker bus', 12000], [5000, 'elephant', 5000], [1200, 'small car', 1200]];
  const t = things.find(([min]) => kg >= min);
  if (!t) return null;
  const n = Math.floor(kg / t[2]);
  return `About the weight of ${n === 1 ? (/^[aeiou]/.test(t[1]) ? 'an' : 'a') : n.toLocaleString('en-GB')} ${t[1]}${n === 1 ? '' : t[1].endsWith('bus') ? 'es' : 's'}.`;
}
