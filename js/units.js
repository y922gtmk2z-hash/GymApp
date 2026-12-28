// Weight units. Storage is always kg; lb is display only. Pure.

import { eitherBar, isAssisted, isTimed } from './data.js';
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
  const w = (s) => (s.warmup ? 'W ' : s.drop ? 'drop ' : '');
  if (!sets.some((s) => s.kg)) return `${sets.map((s) => `${w(s)}${s.reps}`).join(', ')} ${timed ? 'sec' : 'reps'}`;
  return sets.map((s) => `${w(s)}${s.kg ? `${displayWeight(s.kg, units)}×${s.reps}${timed ? ' sec' : ''}` : countText(s.reps, timed)}`).join(', ');
}

/** The same, a line for each weight: ['45 kg × 10, 10, 8', 'drop 30 kg × 5']. */
export function setLinesText(sets, units, timed = false) {
  const runs = [];
  for (const s of sets) {
    const last = runs.at(-1);
    if (last && (last.kg || 0) === (s.kg || 0) && !!last.drop === !!s.drop) last.reps.push(s.reps);
    else runs.push({ kg: s.kg, drop: s.drop, reps: [s.reps] });
  }
  return runs.map(({ kg, drop, reps }) => `${drop ? 'drop ' : ''}${kg ? `${fmtWeight(kg, units)} × ` : ''}${reps.join(', ')}${timed ? ' sec' : kg ? '' : reps.length === 1 && reps[0] === 1 ? ' rep' : ' reps'}`);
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

// ---------- The weights there are ----------
// Every change of weight goes through these, so nobody's ever asked for one that isn't on the rack.

const LB_BAR = 45;
/** What an EZ bar usually weighs: [least, most]. */
export const EZ_BAR = { kg: [7, 10], lb: [15, 25] };
const onStep = (v, step) => Math.abs(v / step - Math.round(v / step)) < 1e-3;
/**
 * The weights there are for an exercise: {step, low}, in display units. kgs: what's been lifted, latest first. Racks of dumbbells go up in 2 kg or
 * in 2.5, so the latest weight that's only on one says which: 7.5 goes to 10, and 8 to 10 as well, but then to 12. Light ones can go up in 1.
 * low: nothing's below it. A barbell is never lighter than the bar, unless what's lifted already is (a short bar), or exId can be done with an EZ bar.
 */
export function gridOf(kind, units, kgs = [], barKg = 20, exId = null) {
  let step = increment(kind, units);
  if (kind === 'dumbbell' && units === 'kg') {
    const only = kgs.flatMap((kg) => { const [two, half] = [onStep(kg, 2), onStep(kg, 2.5)]; return !kg || two === half ? (kg < 10 && kg && !two && onStep(kg, 1) ? [1] : []) : [two ? 2 : 2.5]; })[0];
    step = only || step;
  }
  const bar = eitherBar(exId) ? Math.ceil(EZ_BAR[units][0] / step) * step : units === 'lb' ? LB_BAR : barKg || 20;
  return { step, low: kind === 'barbell' && !(kgs[0] && fromKg(kgs[0], units) < bar * 0.95) ? bar : step };
}

/** The next weight there is, dir 1 for heavier and -1 for lighter. gap: at least this much of a step away, so 32 goes to 35 and not 32.5. */
export function nextRung(kg, dir, units, { step, low }, gap = 0.5) {
  const v = Math.round(fromKg(kg, units) * 100) / 100;
  const s = step === 1 && (dir > 0 ? v >= 10 : v > 10) ? 2 : step;
  const off = gap ? s * gap - 1e-6 : s * 1e-3;
  return toKg(dir > 0 ? Math.max(low, Math.ceil((v + off) / s - 1e-6) * s) : Math.max(0, Math.floor((v - off) / s + 1e-6) * s), units);
}

/** One step harder: more weight, or less help. The last step of help stays. */
export function addIncrement(kg, kind, units, grid = gridOf(kind, units, [kg])) {
  const inc = increment(kind, units);
  if (!inc) return kg;
  if (kind === 'assisted') { const v = fromKg(kg, units) - inc; return v > 1e-6 ? toKg(v, units) : kg; }
  return nextRung(kg, 1, units, grid);
}

/** Easier by about a share (0.1 is 10%): the nearest weight there is, always at least a step down, or a step or two more help. The lightest there is stays. */
export function easeWeight(kg, by, kind, units, grid = gridOf(kind, units, [kg])) {
  if (kind === 'assisted') return toKg(fromKg(kg, units) + increment(kind, units) * (by >= 0.2 ? 2 : 1), units);
  if (!increment(kind, units)) return kg;
  const near = Math.round((fromKg(kg, units) * (1 - by)) / grid.step + 1e-9) * grid.step;
  const to = Math.max(toKg(grid.low, units), Math.min(toKg(near, units), nextRung(kg, -1, units, grid)));
  return to < kg - 1e-6 ? to : kg;
}

/** How far past what was meant a drop can go before it's too much. */
const TOO_FAR = 0.05;
/** The same for an easier day: {kg, kept}. kept: the next weight down is far too light, or there isn't one, so it stays and there should be fewer reps instead. */
export function lighten(kg, by, kind, units, grid = gridOf(kind, units, [kg])) {
  const to = easeWeight(kg, by, kind, units, grid);
  return kind !== 'assisted' && (to === kg || 1 - to / kg > by + TOO_FAR + 1e-6) ? { kg, kept: true } : { kg: to, kept: false };
}
/** Reps in place of a lighter weight. */
export const fewerReps = (r) => (r ? Math.max(1, Math.round(r * 0.8)) : r);

/** At most this many more than the plan asks for. */
const EXTRA = 5;
/**
 * Reps on every set before the next weight up. The top of the range, unless the jump is a big one, as from 10 kg to 12: then a few more first,
 * so the heavier one can be done for repMin.
 */
export function repsToEarn(kg, next, { repMin, repMax }, kind) {
  let r = repMax;
  if (kind === 'assisted' || !(kg > 0)) return r;
  while (r < Math.min(repMax + EXTRA, Math.max(20, repMax)) && kg * (1 + r / 30) * 1.02 < next * (1 + repMin / 30)) r++;
  return r;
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
