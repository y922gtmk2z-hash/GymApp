// The weekly goal and the streak of weeks that met it. Pure: worked out from logged history,
// so editing or deleting a workout always gives the right answer.
import { isWorking } from './stats.js';
import { isAwayWeek, isOff } from './away.js';
import { addDays, weekStart } from './util.js';

/** Weekly training-day goal in force for a week. goals: [{from, n}] */
export function goalFor(goals, wk) {
  const g = [...(goals || [])].sort((a, b) => (a.from < b.from ? -1 : 1)).filter((x) => x.from <= wk).pop();
  return g?.n || 3;
}

/** Change the goal from this week on; past weeks keep the goal they had. */
export function setGoal(goals, wk, n) {
  return [...(goals || []).filter((g) => g.from < wk), { from: wk, n: Math.max(1, Math.min(7, Math.round(n))) }];
}

/**
 * {streak, best, week: {goal, days, hit, away, muscles}}. The week in progress can add to the streak but never breaks it,
 * and a week away is neither good nor missed. args: {workouts, goals, away, exMuscle(id), today}
 */
export function streakState({ workouts = [], goals = [], away = [], exMuscle = () => null, today }) {
  const ws = workouts.filter((w) => w.date <= today);
  const thisWk = weekStart(today);
  const daysIn = {};
  for (const w of ws) (daysIn[weekStart(w.date)] ||= new Set()).add(w.date);
  let streak = 0, best = 0;
  for (let wk = Object.keys(daysIn).sort()[0] || thisWk; wk <= thisWk; wk = addDays(wk, 7)) {
    if ((daysIn[wk]?.size || 0) >= goalFor(goals, wk)) streak++;
    else if (wk !== thisWk && !isAwayWeek(away, wk)) streak = 0;
    best = Math.max(best, streak);
  }
  const muscles = {};
  for (const w of ws) {
    if (w.date < thisWk) continue;
    for (const e of w.exercises || []) {
      const n = (e.sets || []).filter(isWorking).length;
      const m = exMuscle(e.exId);
      if (m && n) muscles[m] = (muscles[m] || 0) + n;
    }
  }
  const goal = goalFor(goals, thisWk);
  const days = daysIn[thisWk]?.size || 0;
  return { streak, best, week: { goal, days, hit: days >= goal, away: days < goal && isAwayWeek(away, thisWk), muscles } };
}

/** What's left of the week a date is in, days off taken out: {goal, need, left}. need: days still to train. left: days there are to do it. */
export function weekLeft({ workouts = [], goals = [], away = [] }, date, today) {
  const wk = weekStart(date);
  const trained = new Set(workouts.filter((w) => w.date >= wk && w.date <= addDays(wk, 6)).map((w) => w.date));
  const goal = goalFor(goals, wk);
  let left = 0;
  for (let i = 0; i < 7; i++) { const d = addDays(wk, i); if (d >= today && !trained.has(d) && !isOff(away, d)) left++; }
  return { goal, need: Math.max(0, goal - trained.size), left };
}
