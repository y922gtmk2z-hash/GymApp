// Adjusting to the day: a light workout or a harder one, a new weight when a set surprises, and why each number is what it is. Pure.
import { addIncrement, easeWeight, fewerReps, gridOf, isHarder, lighten, loadKind, repsToEarn } from './units.js';
import { isMain } from './data.js';
import { isWorking } from './stats.js';
import { keptWords, easingBack } from './engine.js';
import { clone, daysBetween, weekStart } from './util.js';

/** Was it a light workout? 'rough' is what it was called at first. */
export const isLight = (feel) => feel === 'light' || feel === 'rough';

/**
 * Is it a time to take it easy: a light workout, a lighter week, or just back from a break? Everything that asks for more (a heavier weight, more
 * reps, a try at a first pull-up, pushing, a harder plan) asks this first, so they can't disagree. w: the workout that's running, or null.
 */
export const takingItEasy = ({ workouts = [], plans = {} }, today, w = null) => !!(w ? w.deload || isLight(w.feel) : plans[weekStart(today)]?.deload) || easingBack(workouts, today);

/** A light workout: about 15% less weight and one set fewer. Sets already done, and test days, stay as they are. */
export function ease(entries, exOf, units) {
  return entries.map((entry) => {
    if (entry.test || !entry.suggestion || entry.eased) return entry;
    const e = clone(entry);
    const kind = loadKind(exOf(e.exId));
    const grid = e.suggestion.grid || gridOf(kind, units, [e.suggestion.kg]);
    const less = (kg) => (kg ? lighten(kg, 0.15, kind, units, grid) : { kg, kept: true });
    const open = (s) => !s.done;
    if (e.sets.filter(isMain).length > 2) {
      const last = e.sets.map((s, i) => (open(s) && isMain(s) ? i : -1)).filter((i) => i >= 0).pop();
      if (last !== undefined) e.sets.splice(last, 1);
    }
    // With no weight to take off, or none that isn't far too light, do fewer reps.
    e.sets = e.sets.map((s) => { if (!open(s)) return s; const { kg, kept } = less(s.kg); return { ...s, kg, reps: kept && !(s.warmup && s.kg) ? fewerReps(s.reps) : s.reps }; });
    const { reps, kept: _, ...was } = e.suggestion;
    const { kg, kept } = less(was.kg);
    e.suggestion = { ...was, kg, reps: kept ? reps.map(fewerReps) : reps, reason: 'light', ...(kept && kg ? { kept } : {}) };
    e.eased = true;
    return e;
  });
}

const MOST_SETS = 6;
/**
 * A harder workout: one more set on the `main` lifts (exercise ids), and the next weight up where it's nearly earned.
 * soon: {exId: kg}. Only touches exercises going on as usual: not test days, or ones easing back.
 */
export function push(entries, { main = [], soon = {} } = {}) {
  return entries.map((entry) => {
    if (entry.test || entry.eased || !entry.suggestion) return entry;
    const e = clone(entry);
    const kg = e.suggestion.reason === 'reps' ? soon[e.exId] : null;
    if (kg) {
      e.sets = e.sets.map((s) => (!isMain(s) || s.done ? s : { ...s, kg, reps: e.repMin }));
      e.suggestion = { ...e.suggestion, kg, reps: e.suggestion.reps.map(() => e.repMin), reason: 'push', usual: e.suggestion.kg };
    }
    const work = e.sets.filter(isMain);
    if (main.includes(e.exId) && work.length && work.length < MOST_SETS) e.sets.push({ ...work[work.length - 1], done: false });
    return e;
  });
}

/** How many of the latest workouts with lifting in them were pushed, in a row. None after a week off. */
export function pushedInRow(workouts, today) {
  const list = workouts.filter((w) => w.exercises?.length && w.date <= today).sort((a, b) => (a.date === b.date ? (b.endedAt || 0) - (a.endedAt || 0) : a.date < b.date ? 1 : -1));
  if (!list.length || daysBetween(list[0].date, today) > 7) return 0;
  const n = list.findIndex((w) => w.feel !== 'push');
  return n < 0 ? list.length : n;
}

/**
 * The set just done was far better or worse than planned: a weight for the ones left, or null.
 * Returns {dir: 'up'|'down', kg, reps, diff}. Asked once per exercise. easy: today isn't for going heavier (takingItEasy()), so it only ever offers less.
 */
export function surprise(entry, j, ex, units, maxKg = null, { easy = false } = {}) {
  const s = entry.sets[j];
  if (!s || entry.test || entry.asked || !isWorking(s) || !s.kg || !ex) return null;
  const left = entry.sets.filter((x, k) => k > j && !x.done && isMain(x));
  if (!left.length || !left.some((x) => x.kg === s.kg)) return null;
  const kind = loadKind(ex);
  const grid = entry.suggestion?.grid || gridOf(kind, units, [s.kg]);
  const top = repsToEarn(s.kg, addIncrement(s.kg, kind, units, grid), entry, kind);
  if (s.reps >= top + 2) {
    if (easy || entry.eased || ['layoff', 'rusty'].includes(entry.suggestion?.reason)) return null;
    const kg = Math.min(maxKg || Infinity, addIncrement(s.kg, kind, units, grid));
    return isHarder(kg, s.kg, kind) ? { dir: 'up', kg, reps: entry.repMin, diff: s.reps - entry.repMax } : null;
  }
  if (s.reps <= entry.repMin - 2) {
    // Pushed too far: back to the usual weight, not below it.
    const { reason, usual } = entry.suggestion || {};
    const kg = reason === 'push' && isHarder(s.kg, usual, kind) ? usual : easeWeight(s.kg, 0.1, kind, units, grid);
    return kg > 0 && isHarder(s.kg, kg, kind) ? { dir: 'down', kg, reps: entry.repMin, diff: entry.repMin - s.reps } : null;
  }
  return null;
}

/** Use a new weight for the sets still to do. */
export function retune(entry, j, { kg, reps }) {
  const e = clone(entry);
  e.sets = e.sets.map((s, k) => (k > j && !s.done && isMain(s) ? { ...s, kg, reps, aim: reps } : s));
  return { ...e, asked: true };
}

// ---------- Why this? ----------

const WHY = {
  increase: 'You reached the top of your rep range on every set last time, so the weight goes up one step and the reps start again from the bottom.',
  reps: 'You\'re inside your rep range but not at the top yet. Same weight, one more rep on each set. Reach the top on every set and the weight goes up.',
  earn: 'You\'re at the top of your rep range, but the next weight up is a big jump. A few more reps here first, so you\'re ready for it.',
  repeat: 'Some sets fell short of your rep range last time. Same weight, and one more rep on those.',
  stuck: 'You\'ve been at this weight for four sessions without gaining a rep, so it goes back a step. Building back up usually gets things moving.',
  range: 'Your plan asks for different reps than last time, so the weight is worked out again to suit. It starts on the easy side.',
  short_rest: 'Your rests got shorter recently, which costs a few reps at first. Same weight while you get used to it.',
  stall: 'Two sessions in a row fell short, so it drops back. A short step down usually gets things moving again.',
  deload: 'This is a lighter week, so it\'s about 10% down. Next week carries on from where you were.',
  reps_only: 'You\'re at the top of your range and there\'s no weight to add here, so aim for an extra rep.',
  max_weight: 'This is the heaviest weight listed for where you are, so it adds reps instead.',
  rebuild: 'You\'re building back after a break. Strength returns faster than it was built, so the steps are bigger until you\'re back where you were.',
  light: 'You chose a light workout, so it\'s about 15% lighter with a set less. It doesn\'t count towards your strength, and next time carries on from your usual weight.',
  push: 'You chose to push, and you were only a few reps from earning this weight, so you\'re trying it early. If it\'s too heavy, you\'ll be offered less for the sets left.',
  test: 'Test day. The singles build up from about 90% of your best, so the last one is your best shot. Stop if your form goes.',
  test_reps: 'Test day. One all-out set, then another try if you want it.',
};

/** On a machine that helps. Its number goes down as you get stronger. */
const WHY_HELP = {
  increase: 'You reached the top of your rep range on every set, so the machine helps a little less. Fewer reps at first is normal.',
  reps: 'You\'re inside your rep range but not at the top yet. Same help, one more rep on each set. Reach the top on every set and the help goes down.',
  repeat: 'Some sets fell short of your rep range last time. Same help, and one more rep on those.',
  reps_only: 'The machine is hardly helping now, so try a full one without it.',
  stall: 'Two sessions in a row fell short, so it gives you a step more help. A short step back usually gets things moving again.',
  stuck: 'You\'ve been at this help for four sessions without gaining a rep, so it gives you a step more. Building back up usually gets things moving.',
  deload: 'This is a lighter week, so you get a step more help. Next week carries on from where you were.',
  range: 'Your plan asks for different reps than last time, so the help is worked out again to suit.',
  short_rest: 'Your rests got shorter recently, which costs a few reps at first. Same help while you get used to it.',
  rebuild: 'You\'re building back after a break, so the help comes down a step each time until you\'re back where you were.',
  light: 'You chose a light workout, so you get a step more help with a set less. Next time carries on from your usual.',
  push: 'You chose to push, and you were only a few reps from earning less help, so you\'re trying it early.',
};

/** For exercises without a weight. */
const WHY_REPS = {
  reps: 'You\'re inside your rep range but not at the top yet, so aim for one more rep on each set.',
  repeat: 'Some sets fell short of your rep range last time, so aim for one more rep on those.',
  reps_only: 'You\'re at the top of your range, so aim for an extra rep. If that\'s easy, try a harder variation or add some weight.',
  stuck: 'You\'ve been at the same reps for four sessions, so it drops back a little. Building up again usually gets things moving.',
  deload: 'This is a lighter week, so take it easy. Next week carries on from where you were.',
  light: 'You chose a light workout, so do less than usual. Next time carries on from where you were.',
  short_rest: 'Your rests got shorter recently, which costs a few reps at first. Aim for the same while you get used to it.',
};

/** And for holds. */
const WHY_HOLD = {
  reps: 'You\'re inside your range but not at the top yet, so aim for 5 seconds more on each set.',
  repeat: 'Some sets fell short of your range last time, so aim for 5 seconds more on those.',
  reps_only: 'You\'re at the top of your range, so aim for 5 seconds more. If that\'s easy, try a harder variation.',
  short_rest: 'Your rests got shorter recently, which costs a few seconds at first. Aim for the same while you get used to it.',
};

/** And holds with a weight, as in a farmer's hold. */
const WHY_HELD = {
  ...WHY_HOLD,
  increase: 'You reached the top of your range on every set last time, so the weight goes up one step and the holds get shorter again.',
  reps: 'You\'re inside your range but not at the top yet. Same weight, 5 seconds more on each set. Reach the top on every set and the weight goes up.',
  repeat: 'Some sets fell short of your range last time. Same weight, and 5 seconds more on those.',
  stuck: 'You\'ve been at this weight for four sessions without holding it for longer, so it goes back a step. Building back up usually gets things moving.',
  max_weight: 'This is the heaviest weight listed for where you are, so hold it for longer instead.',
};

/** The same weight on an easier day. */
const WHY_KEPT = {
  light: 'You chose a light workout. The next weight down is a big drop, so it\'s the same one with fewer reps and a set less. It doesn\'t count towards your strength.',
  deload: 'This is a lighter week. The next weight down is a big drop, so it\'s the same one with fewer reps. Next week carries on from where you were.',
};

/** Why the weight is what it is, in a sentence or two. */
export function whyWeight(sug, days = null, weighted = true) {
  if (sug?.kept && WHY_KEPT[sug.reason]) return keptWords(WHY_KEPT[sug.reason], sug.timed);
  if (sug?.kept && ['layoff', 'rusty'].includes(sug.reason)) return keptWords(`It's been ${sug.days || days || 14} days since this one. The next weight down is a big drop, so it's the same one with fewer reps.`, sug.timed);
  if (sug?.help && WHY_HELP[sug.reason]) return WHY_HELP[sug.reason];
  if (sug?.help && ['layoff', 'rusty'].includes(sug.reason)) return `It's been ${sug.days || days || 14} days since this one, so it starts with more help. It comes back quickly.`;
  if (!sug && !weighted) return 'There\'s no history for this one yet. Do as much as you can with good form. From next time the app works it out from what you did.';
  if (sug?.timed && (sug.kg ? WHY_HELD : WHY_HOLD)[sug.reason]) return (sug.kg ? WHY_HELD : WHY_HOLD)[sug.reason];
  if (sug && !sug.kg && WHY_REPS[sug.reason]) return WHY_REPS[sug.reason];
  if (sug && !sug.kg && ['layoff', 'rusty'].includes(sug.reason)) return `It's been ${sug.days || days || 14} days since this one, so it starts with ${sug.timed ? 'shorter holds' : 'fewer reps'}. It comes back quickly.`;
  if (!sug) return 'There\'s no history for this one yet. Pick a weight you can control for every rep. From next time the app works it out from what you did.';
  if (sug.reason === 'layoff') return `It's been ${sug.days || days || 14} days since you last did this, so it starts lighter. If it goes well you'll be back to your old weight within a few sessions.`;
  if (sug.reason === 'rusty') return `You've kept training, but it's been ${sug.days || days} days since this one, so it starts a little lighter.`;
  return WHY[sug.reason] || '';
}
