// How strong someone is, in four levels: Weak, Capable, Strong, Powerful. Pure.
// Four movements, each judged by what could be lifted once (worked out from normal sets) for someone of that weight.
// A guide, not a measurement: published standards differ a lot, so the numbers behind a level are always shown.
import { exerciseHistory, historyAt } from './engine.js';
import { BASELINE } from './steps.js';
import { weightAt } from './ready.js';
import { E1RM_MAX_REPS, epley, isWorking } from './stats.js';
import { loadKind } from './units.js';
import { addDays, daysBetween } from './util.js';

export const LEVELS = ['Weak', 'Capable', 'Strong', 'Powerful'];
/** The best from this long counts, so a bad day or a lighter week changes nothing, but a long break can. */
export const WINDOW = 84;
/** With fewer movements than this, there's no overall level. */
export const LEAST = 2;

/**
 * Where Capable, Strong and Powerful start: kg for one rep, for someone weighing `at`. Chosen from published tables, which
 * disagree: Capable is around their "novice", Powerful around "intermediate" to "advanced".
 */
const STANDARDS = {
  male: { at: 80, push: [60, 80, 100], pull: [55, 75, 95], squat: [80, 100, 120], hinge: [100, 120, 160] },
  female: { at: 65, push: [32.5, 42.5, 52.5], pull: [32.5, 45, 57.5], squat: [50, 65, 80], hinge: [60, 80, 100] },
};
/** Heavier people lift more, but not in step with their weight: muscle strength goes up by about this power of it. */
const SCALE = 2 / 3;
const PULLUP = 0.8; // people's best pulldown is about 0.8 of their best pull-up, as in ready.js

/**
 * What counts for each movement. `lifts` are what the standards are about. `like` are close enough to turn into one of
 * them: [id, times], and only used without the real thing. Dumbbells are logged as one of the two. Anything else is left
 * out: push-ups, lunges, goblet squats and dumbbell deadlifts say too little about a best single lift.
 */
export const MOVEMENTS = [
  { id: 'push', label: 'Push', name: 'bench press', lifts: ['bench_bb'], like: { incline_bb: 1.2, cgbp: 1.1, chest_press_m: 0.9, bench_db: 2.35, incline_db: 2.7 } },
  { id: 'pull', label: 'Pull', name: 'row or pulldown', lifts: ['lat_pulldown', 'row_bb', 'pullup', 'chinup'], like: { cable_row: 0.95, machine_row: 0.95, row_db: 1.6, cs_row_db: 2 } },
  { id: 'squat', label: 'Squat', name: 'squat', lifts: ['squat_bb'], like: { front_squat: 1.2, hack_squat: 0.8, leg_press: 0.6 } },
  { id: 'hinge', label: 'Deadlift', name: 'deadlift', lifts: ['deadlift', 'sumo_dl'], like: { rdl_bb: 1.2 } },
];
/** Your own weight counts, so these are read as the pulldown they're worth. */
const BODY = ['pullup', 'chinup'];

/** Where each level after the first starts, in kg for one rep, to the nearest 2.5 kg. */
export function targets(movement, standards, weightKg) {
  const s = STANDARDS[standards];
  return s[movement].map((kg) => Math.round((kg * (weightKg / s.at) ** SCALE) / 2.5) * 2.5);
}

/** 0 to 3: whole numbers are where a level starts, and the rest is how far it is to the next. */
function scoreOf(kg, t) {
  if (kg < t[0]) return kg / t[0];
  if (kg < t[1]) return 1 + (kg - t[0]) / (t[1] - t[0]);
  return kg < t[2] ? 2 + (kg - t[1]) / (t[2] - t[1]) : 3;
}
export const levelAt = (score) => Math.min(LEVELS.length, Math.floor(score + 1e-9) + 1);

/** Every day a lift was done, latest first: {date, kg} for one rep, and the reps when it's body weight alone. Test days count: they're the real thing. */
function days(ex, workouts, weightKg, today) {
  const seen = workouts.filter((w) => w.date <= today).map((w) => ({ ...w, exercises: (w.exercises || []).map(({ test, eased, ...e }) => e) }));
  const all = exerciseHistory(ex.id, seen);
  // Machines and dumbbells differ from place to place, so only where it was last done counts.
  return historyAt(all, all[0]?.place, loadKind(ex)).flatMap((h) => {
    let best = { kg: 0 };
    for (const s of h.sets.filter(isWorking)) {
      const body = BODY.includes(ex.id);
      if (!body && s.reps > E1RM_MAX_REPS) continue;
      const kg = body ? PULLUP * epley(weightKg + (s.kg || 0), Math.min(s.reps, E1RM_MAX_REPS)) : epley(s.kg || 0, s.reps);
      if (kg > best.kg) best = { kg, ...(body && !s.kg ? { reps: s.reps } : {}) };
    }
    return best.kg ? [{ date: h.date, ...best }] : [];
  });
}

const top = (xs) => xs.reduce((a, x) => (x.kg > a.kg ? x : a), { kg: 0 });

/** One movement: {id, exId, kg, reps, times, sessions, finding, score, level, targets}. kg is on the lift itself, and so are targets. For pull-ups (`body`) both are what it's worth on a pulldown. */
function move(m, { workouts, library, standards, weightKg, today }) {
  const t = targets(m.id, standards, weightKg);
  const read = ([id, times]) => {
    const ex = library.find((e) => e.id === id);
    const all = ex ? days(ex, workouts, weightKg, today) : [];
    if (!all.length || daysBetween(all[0].date, today) >= WINDOW) return [];
    let sessions = 1;
    while (all[sessions] && daysBetween(all[sessions].date, all[sessions - 1].date) < WINDOW) sessions++;
    const now = top(all.filter((d) => daysBetween(d.date, today) < WINDOW));
    return [{ exId: id, times, sessions, kg: now.kg, reps: now.reps ?? null }];
  };
  const real = m.lifts.map((id) => [id, 1]).flatMap(read);
  const near = Object.entries(m.like).flatMap(read);
  const known = (xs) => xs.filter((x) => x.sessions >= BASELINE).sort((a, b) => b.kg * b.times - a.kg * a.times)[0];
  const on = known(real) || known(near);
  if (!on) {
    const next = [...real, ...near].sort((a, b) => b.sessions - a.sessions)[0];
    return { id: m.id, finding: true, exId: next?.exId || null, sessions: next?.sessions || 0 };
  }
  const score = scoreOf(on.kg * on.times, t);
  return { id: m.id, finding: false, ...on, rough: on.times !== 1, body: BODY.includes(on.exId), score, level: levelAt(score), targets: t.map((x) => x / on.times) };
}

/**
 * {need: 'setup'|'sessions'|null, moves, score, level, behind, heavier}
 * need: what's missing before there's an overall level. score: the average of the movements known. behind: the movement
 * furthest from the top. heavier: kg put on, when that's why the level is lower. How much stronger that is than before is overall() in trends.js.
 */
export function strength({ workouts, metrics, library, standards, today }) {
  const weightKg = weightAt(metrics, today);
  if (!STANDARDS[standards] || !weightKg) return { need: 'setup', weightKg, moves: [] };
  const at = (kg) => {
    const moves = MOVEMENTS.map((m) => move(m, { workouts, library, standards, weightKg: kg, today }));
    const known = moves.filter((m) => !m.finding);
    return { moves, known, score: known.length ? known.reduce((a, m) => a + m.score, 0) / known.length : 0 };
  };
  const { moves, known, score } = at(weightKg);
  if (known.length < LEAST) return { need: 'sessions', weightKg, moves };
  const level = levelAt(score);
  const before = weightAt(metrics, addDays(today, -WINDOW));
  return { need: null, weightKg, moves, score, level,
    behind: known.filter((m) => m.level < LEVELS.length).sort((a, b) => a.score - b.score)[0] || null,
    heavier: before && before < weightKg && levelAt(at(before).score) > level ? weightKg - before : 0 };
}

/** Areas of the body with a level of their own, and the movements it's from. There are no sound standards here for shoulders, arms or core. */
export const AREA_MOVES = { Chest: ['push'], Back: ['pull'], Legs: ['squat', 'hinge'] };

/**
 * The level for some of the movements, and how far off each one is: {score, level, times} or null when none are known.
 * times: what every lift would have to be, against now, for Capable, Strong and Powerful to start. 1.1 is 10% more, under 1 is behind you.
 */
export function levelOf(moves, ids = MOVEMENTS.map((m) => m.id)) {
  const known = moves.filter((m) => ids.includes(m.id) && !m.finding);
  if (!known.length) return null;
  const at = (x) => known.reduce((a, m) => a + scoreOf(m.kg * x, m.targets), 0) / known.length;
  const times = LEVELS.slice(1).map((_, i) => {
    let [lo, hi] = [0, 1];
    while (at(hi) < i + 1) hi *= 2;
    for (let n = 0; n < 40; n++) { const mid = (lo + hi) / 2; if (at(mid) < i + 1) lo = mid; else hi = mid; }
    return hi;
  });
  return { score: at(1), level: levelAt(at(1)), times };
}
