// What a weight and a number of reps mean for each exercise, in words. Pure.
// Bars count as the total, dumbbells as one of them, and work done with each arm or leg as one side's reps.
import { EZ_BAR, displayWeight, loadKind, usesWeight } from './units.js';
import { eitherBar, eitherBell, isAssisted, isTimed } from './data.js';
import { loadingFor } from './loading.js';
import { round } from './util.js';

/** One in each hand (or a pulley on each side). */
const PAIRS = ['bench_db', 'incline_db', 'db_fly', 'cs_row_db', 'ohp_db', 'arnold_press', 'lat_raise_db', 'rear_delt_fly', 'curl_db', 'incline_curl', 'hammer_curl',
  'split_squat_db', 'lunge_db', 'step_up', 'rdl_db', 'sl_rdl_db', 'cable_fly', 'reverse_wrist_curl', 'farmer_hold', 'floor_press'];
/** Only ever one. */
const SINGLES = ['row_db', 'oh_ext_db', 'goblet_squat', 'hip_thrust_db', 'kb_swing', 'calf_sl_db', 'side_bend_db', 'kb_press', 'kb_clean', 'kb_clean_press', 'kb_deadlift', 'turkish_getup'];
/** Each arm or leg does its own reps. */
const SIDES = {
  arm: ['curl_db', 'incline_curl', 'hammer_curl', 'row_db', 'lat_raise_cable', 'kb_press', 'kb_clean', 'kb_clean_press', 'turkish_getup'],
  leg: ['split_squat_db', 'split_squat_bw', 'lunge_db', 'lunge_bb', 'step_up', 'sl_rdl_db', 'sl_glute_bridge', 'cable_kickback', 'calf_sl_db', 'lunge_rev_bw', 'hinge_sl_bw', 'side_leg_raise', 'calf_sl_bw'],
  side: ['pallof', 'side_plank', 'dead_bug', 'band_walk', 'side_bend_db', 'woodchop', 'bird_dog'],
};
/** Both arms can go together, or take turns. */
const EITHER_WAY = ['curl_db', 'incline_curl', 'hammer_curl'];

export const isPair = (ex) => PAIRS.includes(ex?.id);
/** 'arm', 'leg' or 'side' when reps are counted for each, or null. */
export const sideOf = (ex) => Object.keys(SIDES).find((k) => SIDES[k].includes(ex?.id)) || null;
/** How many times over a logged weight and rep is really lifted: two dumbbells, both sides, or both. None when the weight is help, or held still. Curls with each arm are one dumbbell an arm. */
export const timesLifted = (exId) => (isAssisted(exId) || isTimed(exId) ? 0 : (PAIRS.includes(exId) ? 2 : 1) * (sideOf({ id: exId }) && !EITHER_WAY.includes(exId) ? 2 : 1));
const oneOf = (ex) => ['dumbbell', 'kettlebell'].includes(loadKind(ex));
/** What it's held as: 'dumbbell', or 'dumbbell or kettlebell' where either will do. */
const held = (ex) => (eitherBell(ex) ? 'dumbbell or kettlebell' : loadKind(ex));

/** Under the number being typed: 'kg with bar', 'kg each'. */
export const weightUnit = (ex, units) => (!usesWeight(ex) ? `+${units}` : isAssisted(ex?.id) ? `${units} help` : loadKind(ex) === 'barbell' ? `${units} with bar` : isPair(ex) ? `${units} each` : units);
/** 'reps', 'per arm', 'sec per side'. Short, to stay on one line. */
export const repsUnit = (ex, timed = false) => { const side = sideOf(ex); return side ? `${timed ? 'sec ' : ''}per ${side}` : timed ? 'sec' : 'reps'; };

/** A short reminder, only where there are two ways to count: 'Weight of one dumbbell. Reps for each arm.' Bars have barText(). */
export function countLine(ex, { weight = usesWeight(ex), timed = false } = {}) {
  const side = sideOf(ex);
  const one = weight && usesWeight(ex) && !SINGLES.includes(ex.id) && (oneOf(ex) ? `Weight of one ${held(ex)}` : isPair(ex) ? 'Weight on one side' : null);
  return [isAssisted(ex?.id) && 'Help from the machine. Less is harder', one, side && `${timed ? 'Seconds' : 'Reps'} for each ${side}`].filter(Boolean).map((t) => `${t}.`).join(' ') || null;
}

const barsText = (u, bar) => `An EZ bar is usually ${EZ_BAR[u].join(' to ')} ${u}, a barbell ${bar} ${u}.`;
/**
 * '60 kg in total: 20 kg bar + 20 each side.' `low` when it's lighter than the bar, so the bar was probably left out.
 * With an exercise for either bar nobody's asked which one it is: it says what both weigh, and only a weight under both is `low`.
 */
export function barText(kg, settings, exId = null) {
  const u = settings.units;
  const l = loadingFor(kg || 0, settings);
  const w = displayWeight(kg, u);
  if (eitherBar(exId)) {
    const low = kg > 0 && Number(w) < Math.min(EZ_BAR[u][0], l.bar);
    return { low, text: low ? `${w} ${u} is less than most bars weigh. Did you count the bar?` : `${kg ? `${w} ${u} in total` : 'Enter the total'}, bar included. ${barsText(u, l.bar)}` };
  }
  if (!kg) return { low: false, text: `Enter the total, bar included. The bar alone is ${l.bar} ${u}.` };
  if (Number(w) < l.bar) return { low: true, text: `${w} ${u} is less than your ${l.bar} ${u} bar. Did you count the bar?` };
  if (!l.perSide.length && !l.remainder) return { low: false, text: `${w} ${u} in total: just the bar.` };
  const plates = l.perSide.length ? `${l.perSide.join(' + ')} each side` : 'no plates that fit';
  return { low: false, text: `${w} ${u} in total: ${l.bar} ${u} bar + ${plates}${l.remainder ? ` (${round(l.remainder * 2, 2)} ${u} short)` : ''}.` };
}

/** What to enter, with an example: [['Weight', text], ['Reps', text]]. Nothing for what can only be counted one way. */
export function countHelp(ex, { settings, weight = usesWeight(ex) }) {
  if (!ex) return [];
  const u = settings.units;
  const kind = loadKind(ex);
  const side = sideOf(ex);
  const out = [];
  if (weight && usesWeight(ex)) {
    const { bar } = loadingFor(0, settings);
    const plate = u === 'lb' ? 25 : 10;
    out.push(['Weight', isAssisted(ex.id) ? 'How much the machine helps you: the number on the weight stack. Less help is harder, so it goes down as you get stronger.' : eitherBar(ex.id) ? `The total, bar included. ${barsText(u, bar)} A 10 ${u} bar with ${plate} ${u} on each side is ${10 + 2 * plate} ${u}.` : kind === 'barbell' ? `The total, bar included. A ${bar} ${u} bar with ${plate} ${u} on each side is ${bar + 2 * plate} ${u}.`
      : isPair(ex) && kind === 'cable' ? 'The weight on one side, not both added up.'
        : isPair(ex) ? `The weight of one ${held(ex)}, not both added up. Two ${plate} ${u} dumbbells are ${plate} ${u}.`
          : SINGLES.includes(ex.id) ? `The weight of the ${held(ex)} you're holding.`
            : oneOf(ex) ? `The weight of one ${held(ex)}, even if you hold two.`
              : kind === 'machine' ? 'The number on the weight stack. If you put plates on it, add up all the plates.'
                : 'The number on the weight stack.']);
  }
  if (isTimed(ex.id)) { if (side) out.push(['Seconds', `How long you hold each ${side}, not both added up. The timer does one, then the other, and that's one set.`]); } else if (side) {
    out.push(['Reps', `Count each ${side}, not both added up. 10 left and 10 right is 10 reps, and one set.${EITHER_WAY.includes(ex.id) ? ' So is 10 with both arms together.' : ''}`]);
  }
  return out;
}
