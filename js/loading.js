// Bar loading, warm-up sets and interval timing. Pure, DOM-free.
import { eitherBar } from './data.js';
import { easeWeight, fromKg, gridOf, toKg, increment, roundDownToIncrement } from './units.js';

export const LB_PLATES = [45, 35, 25, 10, 5, 2.5];
export const LB_BAR = 45;

/**
 * Plates per side for a barbell total, greedy from the heaviest plate.
 * All values in the display unit. Returns { perSide: number[], remainder } (remainder per side, 0 if exact).
 */
export function platesPerSide(total, bar, plates) {
  let side = (total - bar) / 2;
  if (side <= 0) return { perSide: [], remainder: 0 };
  const perSide = [];
  for (const p of [...plates].sort((a, b) => b - a)) {
    while (side >= p - 1e-9) { perSide.push(p); side -= p; }
  }
  return { perSide, remainder: Math.round(side * 1000) / 1000 };
}

/** Plate loading for a weight stored in kg, using settings and display units. */
export function loadingFor(kg, settings) {
  const units = settings.units;
  const bar = units === 'lb' ? LB_BAR : settings.barKg ?? 20;
  const plates = units === 'lb' ? LB_PLATES : settings.plates;
  const total = Math.round(fromKg(kg, units) * 100) / 100;
  return { bar, units, ...platesPerSide(total, bar, plates) };
}

/**
 * Warm-up sets leading to a working weight (kg). Barbell: empty bar then 40/60/80%.
 * Dumbbell/kettlebell: 50% and 75%. Machine/cable: 50%. Bodyweight/bands: none.
 * Returns [{kg, reps}] ascending, each lighter than the working weight.
 */
export function warmupSets(workKg, kind, units = 'kg', barKg = 20) {
  if (!workKg || kind === 'bodyweight' || kind === 'bands') return [];
  const steps = kind === 'barbell' ? [[0.4, 8], [0.6, 5], [0.8, 3]]
    : kind === 'dumbbell' || kind === 'kettlebell' ? [[0.5, 8], [0.75, 4]]
      : [[0.5, 8]];
  const out = [];
  const bar = units === 'lb' ? toKg(LB_BAR, 'lb') : barKg;
  if (kind === 'barbell' && workKg > bar * 1.5) out.push({ kg: bar, reps: 10 });
  for (const [pct, reps] of steps) {
    let kg = roundDownToIncrement(workKg * pct, kind, units);
    if (kind === 'barbell') kg = Math.max(kg, bar);
    if (kg <= 0 || kg >= workKg - 1e-9) continue;
    if (out.some((s) => Math.abs(s.kg - kg) < 1e-6)) continue;
    out.push({ kg, reps });
  }
  return out;
}

/** The bar on its own, in kg: where a barbell lift starts the first time. Null when it could be an EZ bar: nobody's asked which, so nothing's guessed. */
export const barOnly = (settings, exId = null) => (eitherBar(exId) ? null : settings.units === 'lb' ? toKg(LB_BAR, 'lb') : settings.barKg ?? 20);
/** Building up on that first day: two bigger weights to go to next, in kg. Legs are stronger, so they go up faster. */
export const buildSteps = (kg, legs, units = 'kg') => (units === 'lb' ? [10, 20] : [5, 10]).map((n) => roundDownToIncrement(toKg(fromKg(kg, units) + n * (legs ? 2 : 1), units), 'barbell', units));

/** The last drop set: {by, reps}. by: how much lighter it was than the set before it (0.4 is 40%), so the next one starts there. A fifth, and 5 reps, without one. entries: this exercise, newest first. */
export function lastDrop(entries) {
  for (const { sets } of entries) {
    for (let j = sets.length - 1; j > 0; j--) if (sets[j].drop && sets[j].done && sets[j].kg > 0 && sets[j].kg < sets[j - 1].kg) return { by: 1 - sets[j].kg / sets[j - 1].kg, reps: sets[j].reps };
  }
  return { by: 0.2, reps: 5 };
}
/** The weight for a drop set: lighter by about that share, from the weights there are. Added weight comes off altogether. Null when there's nothing lighter. */
export function dropWeight(kg, kind, units = 'kg', { by = 0.2, grid = gridOf(kind, units, [kg]) } = {}) {
  if (!(kg > 0)) return null;
  const to = increment(kind, units) ? easeWeight(kg, by, kind, units, grid) : 0;
  return to === kg ? null : to;
}

/**
 * State of an interval session at `now`.
 * cfg: {work, rest, rounds, startedAt} (seconds, ms). Returns {phase, round, remaining, total, elapsed}.
 */
export function intervalState(cfg, now) {
  const total = cfg.rounds * cfg.work + (cfg.rounds - 1) * cfg.rest;
  const t = Math.max(0, (now - cfg.startedAt) / 1000);
  if (t >= total) return { phase: 'done', round: cfg.rounds, remaining: 0, total, elapsed: total };
  const cycle = cfg.work + cfg.rest;
  const round = Math.floor(t / cycle) + 1;
  const inCycle = t - (round - 1) * cycle;
  if (inCycle < cfg.work) return { phase: 'work', round, remaining: cfg.work - inCycle, total, elapsed: t };
  return { phase: 'rest', round, remaining: cycle - inCycle, total, elapsed: t };
}

export { increment };
