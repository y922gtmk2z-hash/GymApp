// Weight units. Storage is always kg; lb is display only. Pure.

import { isTimed } from './data.js';

export const LB = 0.45359237;

export const toKg = (v, units) => (v === null || v === undefined ? null : units === 'lb' ? Math.round((v * LB) * 1000) / 1000 : v);
export const fromKg = (kg, units) => (kg === null || kg === undefined ? null : units === 'lb' ? kg / LB : kg);

/** Display value rounded to 0.5 kg / 0.5 lb-ish precision (kg 0.25 steps shown to 2dp max). */
export function displayWeight(kg, units) {
  if (kg === null || kg === undefined) return '';
  const v = fromKg(kg, units);
  const r = units === 'lb' ? Math.round(v * 2) / 2 : Math.round(v * 4) / 4;
  return String(Number(r.toFixed(2)));
}

export function fmtWeight(kg, units, { unit = true } = {}) {
  if (kg === null || kg === undefined) return '–';
  return displayWeight(kg, units) + (unit ? ' ' + units : '');
}

/** Total weight lifted: whole units with thousands separators, e.g. '13,386 kg'. */
export function fmtVolume(kg, units) {
  return `${Math.round(fromKg(kg || 0, units)).toLocaleString('en-GB')} ${units}`;
}

/** Increment kind for an exercise from its first equipment alternative. */
export function loadKind(ex) {
  if (ex?.load) return ex.load;
  const first = ex?.equip?.[0] || [];
  if (first.includes('barbell')) return 'barbell';
  if (first.includes('machine')) return 'machine';
  if (first.includes('cable')) return 'cable';
  if (first.includes('dumbbell')) return 'dumbbell';
  if (first.includes('kettlebell')) return 'kettlebell';
  if (first.includes('bands')) return 'bands';
  return 'bodyweight';
}

const LOADS = ['barbell', 'machine', 'cable', 'dumbbell', 'kettlebell'];
/** Is there a weight to enter? Not for bodyweight or bands, nor for an exercise that can only be done that way with this kit. */
export function usesWeight(ex, kit = null) {
  if (!ex) return true;
  if (['bodyweight', 'bands'].includes(loadKind(ex))) return false;
  const ways = (kit && ex.equip?.filter((alt) => alt.every((t) => t === 'bodyweight' || kit.includes(t)))) || [];
  return !ways.length || ways.some((alt) => alt.some((t) => LOADS.includes(t)));
}

/** '12 reps', or '45 sec' for a hold. */
export const countText = (n, timed = false) => (timed ? `${n} sec` : `${n} rep${n === 1 ? '' : 's'}`);

/** '8–12', or '30–60 sec' for a hold (not one still in reps, from before holds were timed). */
export const rangeText = (e) => `${e.repMin === e.repMax ? e.repMin : `${e.repMin}–${e.repMax}`}${isTimed(e.exId) && (e.timed || e.repMax >= 20) ? ' sec' : ''}`;

/** '71.5×12, 71.5×11', or '12, 11 reps' without any weight. */
export function setsText(sets, units, timed = false) {
  const w = (s) => (s.warmup ? 'W ' : '');
  if (!sets.some((s) => s.kg)) return `${sets.map((s) => `${w(s)}${s.reps}`).join(', ')} ${timed ? 'sec' : 'reps'}`;
  return sets.map((s) => `${w(s)}${s.kg ? `${displayWeight(s.kg, units)}×${s.reps}${timed ? ' sec' : ''}` : countText(s.reps, timed)}`).join(', ');
}

/** '71.5 kg × 12', or '12 reps' without any weight. */
export const setText = (s, units, timed = false) => (s.kg ? `${fmtWeight(s.kg, units)} × ${timed ? countText(s.reps, true) : s.reps}` : countText(s.reps, timed));

/** Weight increment in the DISPLAY unit, or 0 for reps-only kinds. */
export function increment(kind, units) {
  if (kind === 'bodyweight' || kind === 'bands') return 0;
  if (units === 'lb') return 5;
  if (kind === 'dumbbell') return 2;
  if (kind === 'kettlebell') return 4;
  return 2.5;
}

/** Round a kg value down to a multiple of the increment, in the display unit, return kg. */
export function roundDownToIncrement(kg, kind, units) {
  const inc = increment(kind, units) || (units === 'lb' ? 1 : 0.5);
  const v = fromKg(kg, units);
  const r = Math.floor(v / inc + 1e-9) * inc;
  return toKg(Math.max(0, r), units);
}

/** Add the increment in display units and convert back to kg. */
export function addIncrement(kg, kind, units) {
  const inc = increment(kind, units);
  if (!inc) return kg;
  return toKg(fromKg(kg, units) + inc, units);
}

/** Body weight to one decimal place (lifting weights use plate rounding instead). */
