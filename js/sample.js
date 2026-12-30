// Deterministic demo data: 12 weeks of training on Mondays, Wednesdays and Fridays, some cardio and weigh-ins. Pure.
import { buildWeek } from './engine.js';
import { fillAll, newDay, templates } from './routine.js';
import { recomputeAllPRs } from './stats.js';
import { LIBRARY, findExercise, isTimed } from './data.js';
import { gridOf, loadKind, usesWeight } from './units.js';
import { defaultFocus } from './schema.js';
import { addDays, dateForWeekday, weekStart, daysBetween, uid } from './util.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** What someone fairly new might start with, in kg: by movement, on a bar, with dumbbells or on a machine. */
const START = { h_push: [45, 16, 35], v_push: [30, 12, 25], h_pull: [40, 18, 40], v_pull: [40, 16, 40], squat: [55, 20, 90], hinge: [60, 22, 50], lunge: [35, 12, 40], hip_ext: [60, 24, 50], knee_flex: [30, 10, 30], knee_ext: [30, 10, 35] };
const SMALL = [20, 8, 15];
/** Ones the weight for their movement doesn't fit. */
const OWN = { deadlift: 80, incline_bb: 35, rdl_bb: 60, front_squat: 45 };
/** The weight in week i: up a step every few weeks, to one there is. Nothing for body weight, bands and holds. */
function weightFor(ex, i, settings) {
  if (!usesWeight(ex) || isTimed(ex.id)) return null;
  const kind = loadKind(ex);
  const kg = OWN[ex.id] ?? (START[ex.pattern] || SMALL)[kind === 'barbell' ? 0 : kind === 'dumbbell' || kind === 'kettlebell' ? 1 : 2];
  const { step, low } = gridOf(kind, 'kg', [], settings.barKg, ex.id);
  return Math.max(low, Math.round((kg * (1 + 0.02 * Math.floor(i * (ex.type === 'compound' ? 1 : 0.6)))) / step) * step);
}

export function withSampleData(base, today) {
  const rand = rng(42);
  const s = JSON.parse(JSON.stringify(base));
  const weeks = 12;
  const start = addDays(weekStart(today), -7 * weeks);
  s.user.name = s.user.name || 'Sam';
  s.onboarded = true;
  s.builder = { supersets: false, weeks: 1, goal: 'general', focus: defaultFocus() };
  const ctx = { goal: 'general', focus: s.builder.focus, library: LIBRARY, profiles: s.profiles, settings: s.settings, prefs: { ...s.exercisePrefs, exclude: LIBRARY.filter((e) => e.seldom).map((e) => e.id) } };
  s.routine = { active: true, sessions: fillAll(templates(3)[0].days.map((muscles) => newDay({ muscles })).map((d, i) => ({ ...d, id: `day${i + 1}` })), ctx) };
  s.plans = {};
  s.workouts = [];
  s.metrics = [];
  for (let i = 0; i <= weeks; i++) {
    const wk = addDays(start, 7 * i);
    const plan = buildWeek({ weekStart: wk, goal: 'general', focus: s.builder.focus, routine: s.routine, library: LIBRARY });
    s.plans[wk] = plan;
    for (const [k, sess] of plan.sessions.entries()) {
      sess.date = dateForWeekday(wk, [1, 3, 5][k]);
      if (sess.date >= today) { delete sess.date; continue; }
      if (rand() < 0.08) continue; // the odd missed session
      const w = { id: uid(), date: sess.date, startedAt: null, endedAt: 1 + i, durationSec: sess.minutes * 60 - Math.round(rand() * 300),
        sessionId: sess.id, place: sess.profileId || null, name: sess.name, note: '', exercises: [], cardio: [], prs: [] };
      for (const e of sess.exercises) {
        const kg = weightFor(findExercise(e.exId), i, s.settings);
        // A rep or two more each week, fewer on the later sets, then more weight and back to the start.
        const best = e.repMin + ((i % 4) + 1) * Math.max(1, Math.round((e.repMax - e.repMin) / 4));
        w.exercises.push({ exId: e.exId, ...(isTimed(e.exId) ? { timed: true } : {}), note: '', restSec: e.restSec, repMin: e.repMin, repMax: e.repMax,
          sets: Array.from({ length: e.sets }, (_, j) => ({ kg, reps: Math.max(e.repMin, Math.min(e.repMax, best) - (isTimed(e.exId) ? 5 : 1) * Math.floor(j / 2)), done: true, warmup: false })) });
      }
      s.workouts.push(w);
    }
    const run = addDays(wk, 5);
    if (run < today) s.workouts.push({ id: uid(), date: run, startedAt: null, endedAt: 1 + i, durationSec: 1800, sessionId: null, place: null, name: 'Run', note: '', exercises: [], prs: [],
      cardio: [{ activityId: 'run', minutes: 30, intensity: 'steady', finisher: false }] });
  }
  for (let d = 0; d <= weeks * 7; d += 2) {
    const date = addDays(start, d);
    if (date > today) break;
    const t = daysBetween(start, date) / 7;
    s.metrics.push({ id: uid(), date, weightKg: Math.round((92 - 0.42 * t + (rand() - 0.5) * 0.9) * 10) / 10,
      ...(d % 7 === 0 ? { waistCm: Math.round((99 - t * 0.35) * 10) / 10 } : {}) });
  }
  s.workouts = recomputeAllPRs(s.workouts);
  s.targets = { 'metric:weightKg': 84, 'metric:waistCm': 92 };
  return s;
}
