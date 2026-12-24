// Adjusting to the day: a lighter session when you feel rough, a new weight when a set surprises, and why each number is what it is. Pure.
import { addIncrement, easeWeight, isHarder, loadKind } from './units.js';
import { isWorking } from './stats.js';
import { clone } from './util.js';

/** A rough day: about 10% less weight and one set fewer. Sets already done, and test days, stay as they are. */
export function ease(entries, exOf, units) {
  return entries.map((entry) => {
    if (entry.test || !entry.suggestion || entry.eased) return entry;
    const e = clone(entry);
    const kind = loadKind(exOf(e.exId));
    const less = (kg) => (kg ? easeWeight(kg, 0.1, kind, units) : kg);
    const open = (s) => !s.done;
    if (e.sets.filter((s) => !s.warmup).length > 2) {
      const last = e.sets.map((s, i) => (open(s) && !s.warmup ? i : -1)).filter((i) => i >= 0).pop();
      if (last !== undefined) e.sets.splice(last, 1);
    }
    const easier = (r) => (r ? Math.max(1, Math.round(r * 0.8)) : r);
    // With no weight to take off, do fewer reps.
    e.sets = e.sets.map((s) => (!open(s) ? s : s.kg ? { ...s, kg: less(s.kg) } : { ...s, reps: easier(s.reps) }));
    const { kg, reps } = e.suggestion;
    e.suggestion = { ...e.suggestion, kg: less(kg), reps: kg ? reps : reps.map(easier), reason: 'rough' };
    e.eased = true;
    return e;
  });
}

/**
 * The set just done was far better or worse than planned: a weight for the ones left, or null.
 * Returns {dir: 'up'|'down', kg, reps, diff}. Asked once per exercise.
 */
export function surprise(entry, j, ex, units, maxKg = null) {
  const s = entry.sets[j];
  if (!s || entry.test || entry.asked || !isWorking(s) || !s.kg || !ex) return null;
  const left = entry.sets.filter((x, k) => k > j && !x.done && !x.warmup);
  if (!left.length || !left.some((x) => x.kg === s.kg)) return null;
  const kind = loadKind(ex);
  if (s.reps >= entry.repMax + 2 || (s.reps >= entry.repMax && s.rir >= 4)) {
    const kg = Math.min(maxKg || Infinity, addIncrement(s.kg, kind, units));
    return isHarder(kg, s.kg, kind) ? { dir: 'up', kg, reps: entry.repMin, diff: s.reps - entry.repMax } : null;
  }
  if (s.reps <= entry.repMin - 2) {
    const kg = easeWeight(s.kg, 0.1, kind, units);
    return kg > 0 && isHarder(s.kg, kg, kind) ? { dir: 'down', kg, reps: entry.repMin, diff: entry.repMin - s.reps } : null;
  }
  return null;
}

/** Use a new weight for the sets still to do. */
export function retune(entry, j, { kg, reps }) {
  const e = clone(entry);
  e.sets = e.sets.map((s, k) => (k > j && !s.done && !s.warmup ? { ...s, kg, reps } : s));
  return { ...e, asked: true };
}

// ---------- Why this? ----------

const WHY = {
  increase: 'You reached the top of your rep range on every set last time, so the weight goes up one step and the reps start again from the bottom.',
  increase_easy: 'You reached the top of your rep range with plenty left, so the weight goes up two steps.',
  reps: 'You\'re inside your rep range but not at the top yet. Same weight, one more rep on each set. Reach the top on every set and the weight goes up.',
  repeat: 'Some sets fell short of your rep range last time. Same weight, and one more rep on those.',
  stuck: 'You\'ve been at this weight for four sessions without gaining a rep, so it drops about 10%. Building back up usually gets things moving.',
  range: 'Your plan asks for different reps than last time, so the weight is worked out again to suit. It starts on the easy side.',
  short_rest: 'Your rests got shorter recently, which costs a few reps at first. Same weight while you get used to it.',
  stall: 'Two sessions in a row fell short, so it drops about 10%. A short step back usually gets things moving again.',
  deload: 'This is a lighter week, so it\'s about 10% down. Next week carries on from where you were.',
  top_hard: 'You reached the top of your range, but with nothing left. One more session here before the weight goes up.',
  reps_only: 'You\'re at the top of your range and there\'s no weight to add here, so aim for an extra rep.',
  max_weight: 'This is the heaviest weight listed for where you are, so it adds reps instead.',
  rebuild: 'You\'re building back after a break. Strength returns faster than it was built, so the steps are bigger until you\'re back where you were.',
  rough: 'You said today feels rough, so it\'s about 10% lighter with a set less. Next time carries on from your usual weight.',
  test: 'Test day. The singles build up from about 90% of your best, so the last one is your best shot. Stop if your form goes.',
  test_reps: 'Test day. One all-out set, then another try if you want it.',
};

/** On a machine that helps. Its number goes down as you get stronger. */
const WHY_HELP = {
  increase: 'You reached the top of your rep range on every set, so the machine helps a little less. Fewer reps at first is normal.',
  increase_easy: 'You reached the top of your rep range with plenty left, so the help drops by two steps.',
  reps: 'You\'re inside your rep range but not at the top yet. Same help, one more rep on each set. Reach the top on every set and the help goes down.',
  repeat: 'Some sets fell short of your rep range last time. Same help, and one more rep on those.',
  reps_only: 'The machine is hardly helping now, so try a full one without it.',
  stall: 'Two sessions in a row fell short, so it gives you a step more help. A short step back usually gets things moving again.',
  stuck: 'You\'ve been at this help for four sessions without gaining a rep, so it gives you a step more. Building back up usually gets things moving.',
  deload: 'This is a lighter week, so you get a step more help. Next week carries on from where you were.',
  range: 'Your plan asks for different reps than last time, so the help is worked out again to suit.',
  short_rest: 'Your rests got shorter recently, which costs a few reps at first. Same help while you get used to it.',
  rebuild: 'You\'re building back after a break, so the help comes down a step each time until you\'re back where you were.',
  rough: 'You said today feels rough, so you get a step more help with a set less. Next time carries on from your usual.',
};

/** For exercises without a weight. */
const WHY_REPS = {
  reps: 'You\'re inside your rep range but not at the top yet, so aim for one more rep on each set.',
  repeat: 'Some sets fell short of your rep range last time, so aim for one more rep on those.',
  reps_only: 'You\'re at the top of your range, so aim for an extra rep. If that\'s easy, try a harder variation or add some weight.',
  top_hard: 'You reached the top of your range, but with nothing left. Repeat it once more before doing extra.',
  stuck: 'You\'ve been at the same reps for four sessions, so it drops back a little. Building up again usually gets things moving.',
  deload: 'This is a lighter week, so take it easy. Next week carries on from where you were.',
  short_rest: 'Your rests got shorter recently, which costs a few reps at first. Aim for the same while you get used to it.',
};

/** And for holds. */
const WHY_HOLD = {
  reps: 'You\'re inside your range but not at the top yet, so aim for 5 seconds more on each set.',
  repeat: 'Some sets fell short of your range last time, so aim for 5 seconds more on those.',
  reps_only: 'You\'re at the top of your range, so aim for 5 seconds more. If that\'s easy, try a harder variation.',
  short_rest: 'Your rests got shorter recently, which costs a few seconds at first. Aim for the same while you get used to it.',
};

/** Why the weight is what it is, in a sentence or two. */
export function whyWeight(sug, days = null, weighted = true) {
  if (sug?.help && WHY_HELP[sug.reason]) return WHY_HELP[sug.reason];
  if (sug?.help && ['layoff', 'rusty'].includes(sug.reason)) return `It's been ${sug.days || days || 14} days since this one, so it starts with more help. It comes back quickly.`;
  if (!sug && !weighted) return 'There\'s no history for this one yet. Do as much as you can with good form. From next time the app works it out from what you did.';
  if (sug?.timed && !sug.kg && WHY_HOLD[sug.reason]) return WHY_HOLD[sug.reason];
  if (sug && !sug.kg && WHY_REPS[sug.reason]) return WHY_REPS[sug.reason];
  if (sug && !sug.kg && ['layoff', 'rusty'].includes(sug.reason)) return `It's been ${sug.days || days || 14} days since this one, so it starts with ${sug.timed ? 'shorter holds' : 'fewer reps'}. It comes back quickly.`;
  if (!sug) return 'There\'s no history for this one yet. Pick a weight you can control for every rep. From next time the app works it out from what you did.';
  if (sug.reason === 'layoff') return `It's been ${sug.days || days || 14} days since you last did this, so it starts lighter. If it goes well you'll be back to your old weight within a few sessions.`;
  if (sug.reason === 'rusty') return `You've kept training, but it's been ${sug.days || days} days since this one, so it starts a little lighter.`;
  return WHY[sug.reason] || '';
}
