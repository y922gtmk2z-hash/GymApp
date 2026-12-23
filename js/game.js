// Points, levels, weekly streaks and quests. Pure: everything is worked out from logged history,
// so editing or deleting a workout always gives the right answer.
import { isWorking, bestPRsByLift, e1rmSeries } from './stats.js';
import { isAwayWeek } from './away.js';
import { milestones } from './milestones.js';
import { addDays, daysBetween, weekStart } from './util.js';

export const XP = { trainingDay: 50, set: 5, setCap: 30, cardioMin: 2, cardioCap: 60, pr: 25, prCap: 3, planned: 20, weekGoal: 100, quest: 50 };
export const MAX_SHIELDS = 2;
const SHIELD_EVERY = 4;
const LOWER = new Set(['quads', 'hamstrings', 'glutes', 'calves']);

/** Total XP needed to reach a level. Level 1 = 0. */
export const xpForLevel = (l) => 60 * l * (l - 1);

export function levelFor(xp) {
  let l = 1;
  while (xpForLevel(l + 1) <= xp) l++;
  return { level: l, into: xp - xpForLevel(l), need: xpForLevel(l + 1) - xpForLevel(l) };
}

const TITLES = [[1, 'Starter'], [3, 'Regular'], [6, 'Committed'], [10, 'Strong'], [15, 'Athlete'], [20, 'Powerhouse'], [30, 'Legend']];
export const titleFor = (level) => TITLES.filter(([l]) => l <= level).pop()[1];

/** Weekly training-day goal in force for a week. goals: [{from, n}] */
export function goalFor(goals, wk) {
  const g = [...(goals || [])].sort((a, b) => (a.from < b.from ? -1 : 1)).filter((x) => x.from <= wk).pop();
  return g?.n || 3;
}

/** Change the goal from this week on; past weeks keep the goal they had. */
export function setGoal(goals, wk, n) {
  return [...(goals || []).filter((g) => g.from < wk), { from: wk, n: Math.max(1, Math.min(7, Math.round(n))) }];
}

const byDate = (a, b) => (a.date === b.date ? (a.endedAt || 0) - (b.endedAt || 0) : a.date < b.date ? -1 : 1);

function weekStats(ws, metrics, wk, exMuscle) {
  const end = addDays(wk, 6);
  const out = { days: new Set(), sets: 0, muscles: {}, lowerDays: new Set(), cardio: 0, prs: 0, checkins: 0 };
  for (const w of ws) {
    out.days.add(w.date);
    for (const e of w.exercises || []) {
      const n = (e.sets || []).filter(isWorking).length;
      const m = exMuscle(e.exId);
      out.sets += n;
      if (m && n) { out.muscles[m] = (out.muscles[m] || 0) + n; if (LOWER.has(m)) out.lowerDays.add(w.date); }
    }
    out.cardio += (w.cardio || []).reduce((a, c) => a + (c.minutes || 0), 0);
    out.prs += bestPRsByLift(w.prs).length;
  }
  out.checkins = new Set(metrics.filter((m) => m.date >= wk && m.date <= end).map((m) => m.date)).size;
  return out;
}

/** Three quests for a week. Chosen by week number and by history before that week, so they never change midweek. */
function questsFor(wk, goal, s, priorCount, priorSets) {
  const i = Math.round(daysBetween('2024-01-01', wk) / 7);
  const setsTarget = priorSets.length ? Math.max(10, Math.round(priorSets.reduce((a, b) => a + b, 0) / priorSets.length / 5) * 5) : goal * 10;
  const second = [
    { id: 'sets', title: `Complete ${setsTarget} working sets`, value: s.sets, target: setsTarget },
    priorCount >= 3 ? { id: 'pr', title: 'Set a personal record', value: s.prs, target: 1 } : { id: 'sets', title: `Complete ${setsTarget} working sets`, value: s.sets, target: setsTarget },
    { id: 'muscles', title: 'Train 6 different muscle groups', value: Object.keys(s.muscles).length, target: 6 },
  ];
  const third = [
    { id: 'cardio', title: 'Do 30 minutes of cardio', value: s.cardio, target: 30 },
    { id: 'legs', title: 'Train legs on 2 days', value: s.lowerDays.size, target: 2 },
    { id: 'checkin', title: 'Log 2 body check-ins', value: s.checkins, target: 2 },
  ];
  const mod = (k) => ((i % k) + k) % k;
  return [
    { id: 'days', title: `Train ${goal} day${goal > 1 ? 's' : ''} this week`, value: s.days.size, target: goal, xp: XP.weekGoal },
    { ...second[mod(3)], xp: XP.quest },
    { ...third[Math.floor(((i % 9) + 9) % 9 / 3)], xp: XP.quest },
  ].map((q) => ({ ...q, value: Math.min(q.value, q.target), done: q.value >= q.target }));
}

/** Everything the home screen shows. args: {workouts, metrics, goals, exMuscle(id), away, today} */
export function gameState({ workouts = [], metrics = [], goals = [], away = [], exMuscle = () => null, today }) {
  const ws = workouts.filter((w) => w.date <= today).sort(byDate);
  const thisWk = weekStart(today);
  const firstWk = ws.length ? weekStart(ws[0].date) : thisWk;
  const byWeek = {};
  for (const w of ws) (byWeek[weekStart(w.date)] ||= []).push(w);

  let xp = 0;
  const seenDays = new Set();
  const cardioByDay = {};
  for (const w of ws) {
    const sets = (w.exercises || []).reduce((a, e) => a + (e.sets || []).filter(isWorking).length, 0);
    if (!seenDays.has(w.date)) { xp += XP.trainingDay; seenDays.add(w.date); }
    xp += Math.min(sets, XP.setCap) * XP.set;
    const mins = (w.cardio || []).reduce((a, c) => a + (c.minutes || 0), 0);
    const add = Math.max(0, Math.min(mins, XP.cardioCap - (cardioByDay[w.date] || 0)));
    cardioByDay[w.date] = (cardioByDay[w.date] || 0) + add;
    xp += Math.round(add) * XP.cardioMin;
    xp += Math.min(XP.prCap, bestPRsByLift(w.prs).length) * XP.pr;
    if (w.sessionId) xp += XP.planned;
  }

  let streak = 0, best = 0, shields = 0, hits = 0, prior = 0;
  const priorSets = [];
  let quests = [];
  let current = null;
  for (let wk = firstWk; wk <= thisWk; wk = addDays(wk, 7)) {
    const list = byWeek[wk] || [];
    const goal = goalFor(goals, wk);
    const s = weekStats(list, metrics, wk, exMuscle);
    const qs = questsFor(wk, goal, s, prior, priorSets.slice(-4));
    for (const q of qs) if (q.done) xp += q.xp;
    const hit = s.days.size >= goal;
    if (hit) {
      streak++; hits++;
      if (hits % SHIELD_EVERY === 0) shields = Math.min(MAX_SHIELDS, shields + 1);
    } else if (wk !== thisWk && streak > 0 && !isAwayWeek(away, wk)) { // a week away is neither good nor missed
      if (shields > 0) shields--; // a missed week is covered; the streak is kept, not extended
      else { streak = 0; hits = 0; }
    }
    best = Math.max(best, streak);
    prior += list.length;
    if (s.sets) priorSets.push(s.sets);
    if (wk === thisWk) { quests = qs; current = { goal, days: s.days.size, hit, away: !hit && isAwayWeek(away, wk), muscles: s.muscles, sets: s.sets, cardio: s.cardio, prs: s.prs }; }
  }
  return { xp, ...levelFor(xp), title: titleFor(levelFor(xp).level), streak, best, shields, quests, week: current };
}

/** What one workout earned: compares history with and without it. */
export function rewardFor(input, workoutId) {
  const without = { ...input, workouts: input.workouts.filter((w) => w.id !== workoutId) };
  const a = gameState(without);
  const b = gameState(input);
  const had = new Set(milestones(without).map((m) => m.id));
  return {
    xp: b.xp - a.xp, before: a, after: b, levelUp: b.level > a.level,
    quests: b.quests.filter((q) => q.done && !a.quests.find((x) => x.id === q.id)?.done),
    badges: milestones(input).filter((m) => !had.has(m.id)),
  };
}

/** Lifts that improved most over the last `weeks` weeks: [{exId, from, to, pct, series}]. */
export function liftGains(workouts, today, weeks = 8, max = 3) {
  const from = addDays(today, -7 * weeks);
  const recent = workouts.filter((w) => w.date >= from && w.date <= today);
  const ids = [...new Set(recent.flatMap((w) => (w.exercises || []).map((e) => e.exId)))];
  return ids.map((exId) => {
    const s = e1rmSeries(exId, recent);
    if (s.length < 3) return null;
    const last = Math.max(s[s.length - 1].y, s[s.length - 2].y);
    return { exId, from: s[0].y, to: last, pct: ((last - s[0].y) / s[0].y) * 100, series: s };
  }).filter((g) => g && g.pct >= 1).sort((a, b) => b.pct - a.pct).slice(0, max);
}
