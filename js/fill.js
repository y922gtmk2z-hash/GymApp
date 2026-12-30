// Choose exercises for a session from its muscles, time and equipment. Pure and deterministic.
import { MUSCLE_LABEL } from './data.js';
import { availableExercises, estimateSessionSec, goesWith, mostSets, FLOOR, repRest, pairSupersets, orderSession, MUSCLE_PRIORITY as PRIORITY, worthwhile } from './engine.js';

/** This many sets on other days, and a muscle isn't going without. */
const COVERED = 3;
/** Worked by the big lifts for others, so when those are in it too, these are the last to need something of their own. */
const HELPED = { biceps: ['back'], triceps: ['chest', 'shoulders'], glutes: ['quads', 'hamstrings'] };
/** Most exercises for one muscle when a workout trains others too: fewer for those the big lifts work already, and core. */
const PER_MUSCLE = { much: 3, little: 2 };
/** And most sets for those. */
const LITTLE_SETS = 7;

/**
 * args:
 *   minutes, muscles[], equipment[], goal, supersets, library, settings, prefs
 *   shuffle    pick a different, still valid, mix
 *   focus      {muscle: 'priority'} goes first when time is short
 *   load       {muscle: sets} already planned on other days, half for ones that help: muscles short of work go before covered ones
 *   avoid      exercise ids used on other days (chosen last, for variety)
 *   capOf(m)   most sets for one muscle in this session
 *   known      exercise ids done before: first among equals, so there's a weight to go by
 *   must       exercise ids that are in it whatever else is, and go last when it's too long
 *   lead       exercise ids that go before any others, shuffled or not: the ones that use the weights someone asked for
 *   slots      most exercises; maxSets most sets per exercise; restCap; warmupSec
 * Returns { exercises, warnings, missed }: missed is the muscles there was no time for.
 */
export function fillSession({ minutes, muscles, equipment, goal = 'general', supersets = false, library, settings = {}, prefs = {}, shuffle = 0,
  focus = {}, load = {}, avoid = [], lead = [], known = [], must = [], capOf = () => Infinity, slots = 8, maxSets = 5, restCap = Infinity, warmupSec, pace = 0 }) {
  const warnings = [];
  const exclude = new Set(prefs.exclude || []);
  const fav = new Set(prefs.favourite || []);
  const elsewhere = new Set(avoid);
  const pool = worthwhile(availableExercises(library, { equipment }).filter((e) => !exclude.has(e.id)));
  const order = (m) => (focus[m] === 'priority' ? 0 : load[m] >= COVERED ? 200 : 100) + PRIORITY.indexOf(m);
  const wanted = PRIORITY.filter((m) => muscles.includes(m)).sort((a, b) => order(a) - order(b));
  const byMuscle = {};
  for (const m of wanted) {
    const mine = pool.filter((e) => e.primary === m);
    // New to the week first, then favourites, then big lifts, then ones done before. Library order is preference order.
    // Deadlifts from the floor aren't for sets of 15.
    const long = (e) => FLOOR.includes(e.id) && repRest(goal, e.type, e.id, settings).repMin >= 12;
    const rank = (e) => (elsewhere.has(e.id) ? 8 : 0) + (long(e) ? 5 : 0) + (fav.has(e.id) ? 0 : 4) + (e.type === 'compound' ? 0 : 2) + (known.includes(e.id) ? 0 : 1);
    const sorted = mine.map((e, i) => [e, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
    const turned = (xs) => { const k = xs.length ? shuffle % xs.length : 0; return [...xs.slice(k), ...xs.slice(0, k)]; };
    byMuscle[m] = [...turned(sorted.filter((e) => lead.includes(e.id))), ...turned(sorted.filter((e) => !lead.includes(e.id)))];
  }
  const asked = must.map((id) => library.find((e) => e.id === id)).filter(Boolean);
  const none = wanted.filter((m) => !byMuscle[m].length && !asked.some((e) => e.primary === m));
  if (none.length) warnings.push(`No ${none.map((m) => MUSCLE_LABEL[m].toLowerCase()).join(' or ')} exercises for this equipment.`);
  const usable = wanted.filter((m) => byMuscle[m].length);
  if (!usable.length && !asked.length) return { exercises: [], warnings: warnings.length ? warnings : ['Pick at least one muscle.'] };

  // Round-robin over muscles, avoiding the same movement twice for one muscle while there's a choice.
  const chosen = [...asked];
  const most = mostSets(minutes);
  const helped = (m) => HELPED[m]?.some((x) => usable.includes(x) || chosen.some((c) => c.primary === x));
  const little = (m) => usable.length > 1 && focus[m] !== 'priority' && (m === 'core' || helped(m));
  const cap = (m) => Math.min(capOf(m), little(m) ? LITTLE_SETS : Infinity);
  const give = (m, round) => {
    if (chosen.length >= slots) return;
    const mine = chosen.filter((c) => c.primary === m);
    if (mine.length > round) return; // asked for, so that's its turn
    if (mine.length && (mine.length * 3 >= capOf(m) || (usable.length > 1 && mine.length >= PER_MUSCLE[little(m) ? 'little' : 'much']))) return;
    const left = byMuscle[m].filter((e) => !chosen.includes(e));
    const go = left.filter((e) => goesWith(e, chosen));
    // Arms after presses and rows: something just for them, not one more press.
    const small = m !== 'glutes' && helped(m) ? go.filter((e) => e.type !== 'compound') : [];
    const from = small.length ? small : go;
    const ex = from.find((e) => !mine.some((c) => c.pattern === e.pattern)) || from[0] || (mine.length ? null : left[0]);
    if (ex) chosen.push(ex);
  };
  for (let round = 0; round < 4 && chosen.length < slots; round++) {
    // One the big lifts work already waits until the rest have had their turn.
    const wait = [];
    for (const m of usable) if (round === 0 && focus[m] !== 'priority' && helped(m)) wait.push(m); else give(m, round);
    for (const m of wait) give(m, round);
  }

  let xs = chosen.map((ex) => {
    const rr = repRest(goal, ex.type, ex.id, settings);
    return { exId: ex.id, muscle: ex.primary, type: ex.type, sets: Math.min(3, cap(ex.primary)), ...rr, restSec: Math.min(rr.restSec, restCap) };
  });
  const arrange = (list) => (supersets ? pairSupersets(orderSession(list), goal) : orderSession(list));
  const est = (list) => estimateSessionSec({ warmupSec, exercises: arrange(list) }, pace);
  const budget = minutes * 60;
  const total = (list) => list.reduce((a, e) => a + e.sets, 0);
  const over = (list) => est(list) > budget || total(list) > most;
  // Too much: a second exercise for a muscle goes before every big lift is down to two sets, then sets, then whatever was picked last.
  while (over(xs)) {
    const big = [...xs].reverse().find((e) => e.sets > 2 && e.type !== 'compound') || [...xs].reverse().find((e) => e.sets > 2);
    const spare = xs.length > 3 && big?.type === 'compound' ? xs.findLastIndex((e, i) => !must.includes(e.exId) && xs.some((x, k) => k < i && x.muscle === e.muscle)) : -1;
    if (spare >= 0) xs = xs.filter((_, i) => i !== spare);
    else if (big) big.sets -= 1;
    else if (xs.length > 1) xs = xs.slice(0, -1);
    else if (xs[0].sets > 1) xs[0].sets -= 1;
    else break;
  }
  // Time to spare: add sets, biggest lifts first.
  const setsOf = (m) => xs.reduce((a, e) => a + (e.muscle === m ? e.sets : 0), 0);
  for (let grew = true; grew;) {
    grew = false;
    for (const e of xs) {
      if (e.sets >= maxSets || setsOf(e.muscle) >= cap(e.muscle)) continue;
      e.sets += 1;
      if (over(xs)) e.sets -= 1; else grew = true;
    }
  }
  const missed = usable.filter((m) => !xs.some((e) => e.muscle === m));
  if (missed.length) warnings.push(`Not enough time for ${missed.map((m) => MUSCLE_LABEL[m].toLowerCase()).join(', ')}.`);
  return { exercises: arrange(xs), warnings, missed };
}
