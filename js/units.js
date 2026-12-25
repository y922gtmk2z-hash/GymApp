// Weight units. Storage is always kg; lb is display only. Pure.

import { isAssisted, isTimed } from './data.js';
// 'assisted' is a machine's help: a weight like any other to log, but less of it is harder.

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

/** '40 kg', or '40 kg help' on an assisted machine. */
export const loadText = (kg, ex, units) => fmtWeight(kg, units) + (loadKind(ex) === 'assisted' ? ' help' : '');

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
  if (kind === 'assisted') return units === 'lb' ? 10 : 5;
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

/** One step harder, in display units and converted back to kg: more weight, or less help. The last step of help stays. */
export function addIncrement(kg, kind, units) {
  const inc = increment(kind, units);
  if (!inc) return kg;
  if (kind === 'assisted') { const v = fromKg(kg, units) - inc; return v > 1e-6 ? toKg(v, units) : kg; }
  return toKg(fromKg(kg, units) + inc, units);
}

/** Easier by a share (0.1 is 10%): less weight, or a step or two more help. */
export function easeWeight(kg, by, kind, units) {
  return kind === 'assisted' ? toKg(fromKg(kg, units) + increment(kind, units) * (by >= 0.2 ? 2 : 1), units) : roundDownToIncrement(kg * (1 - by), kind, units);
}

/** Is one weight harder than another? */
export const isHarder = (a, b, kind) => (kind === 'assisted' ? a < b - 1e-6 : a > b + 1e-6);

/** Body weight to one decimal place (lifting weights use plate rounding instead). */

/** A record in plain words: {what, was}. what: the set that made it; was: the best before, or null when there's nothing to compare. */
export function recordText(p, units) {
  const timed = isTimed(p.exId);
  const help = isAssisted(p.exId);
  const set = p.kg ? `${fmtWeight(p.kg, units)}${help ? ' help' : ''}` : '';
  const from = (now, before, word = 'Up') => (p.previous && now !== before ? `${word} from ${before}` : null);
  // Past 12 reps an estimate for one rep means little, so it's the set it beat.
  if (p.type === 'e1rm' && p.reps > 12) return { what: `${set} × ${p.reps}: your strongest set yet`, was: p.beat ? `Better than ${setText(p.beat, units)}` : null };
  if (p.type === 'e1rm') {
    const [now, before] = [p.value, p.previous || 0].map((v) => `${Math.round(fromKg(v, units))} ${units}`); // an estimate, so no decimals
    const was = from(now, before);
    return { what: `${set} × ${p.reps}: your strongest set yet`, was: `Worth about ${now} for one rep${was ? `, ${was[0].toLowerCase()}${was.slice(1)}` : ''}` };
  }
  if (p.type === 'weight') return { what: `${set}: ${help ? 'the least yet' : 'your heaviest yet'}`, was: from(fmtWeight(p.kg, units), fmtWeight(p.previous || 0, units), help ? 'Down' : 'Up') };
  return { what: `${countText(p.reps, timed)}${set ? ` ${help ? 'with' : 'at'} ${set}` : ''}: your ${timed ? 'longest' : 'most'} yet`, was: from(countText(p.reps, timed), countText(p.previous || 0, timed)) };
}
