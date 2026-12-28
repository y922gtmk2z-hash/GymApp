// Deterministic demo data: 12 weeks of training on Mondays, Wednesdays and Fridays, some cardio and weigh-ins. Pure.
import { buildWeek } from './engine.js';
import { fillAll, newDay, templates } from './routine.js';
import { recomputeAllPRs } from './stats.js';
import { LIBRARY, isTimed } from './data.js';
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
const hash = (s) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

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
        const base = 20 + (hash(e.exId) % 40);
        const kg = Math.round((base + 2.5 * Math.floor(i / 2)) * 2) / 2;
        const span = e.repMax - e.repMin + 1;
        w.exercises.push({ exId: e.exId, ...(isTimed(e.exId) ? { timed: true } : {}), note: '', restSec: e.restSec, repMin: e.repMin, repMax: e.repMax,
          sets: Array.from({ length: e.sets }, (_, j) => ({ kg, reps: e.repMin + ((i + j) % span), done: true, warmup: false })) });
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
