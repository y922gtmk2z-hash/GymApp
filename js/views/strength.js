// How strong you are: one line on Home and in Progress, and what's behind it. The rules are in ../level.js, and how much stronger is in ../trends.js.
import { h, sheet, segmented, field, numInput, toast, icon } from '../ui.js';
import * as store from '../store.js';
import { AREA_MOVES, LEVELS, LEAST, MOVEMENTS, levelOf, mainLifts, share, strength } from '../level.js';
import { BASELINE } from '../stats.js';
import { overall } from '../trends.js';
import { countText, fromKg, toKg } from '../units.js';
import { isPair } from '../counting.js';
import { weighIn } from '../ready.js';
import { today as todayFn, daysBetween, fmtDate, parseNum, uid } from '../util.js';
import { exById, exName, howBtn, library } from './common.js';

/** Asked for once. After "Not now", it stays away this long. */
const QUIET = 28;

export const strengthNow = (st, today) => strength({ workouts: st.workouts, metrics: st.metrics, library: library(st), standards: st.settings.standards, today });
/** The same number as the graph in Progress, so they never disagree. */
const gainNow = (st, today) => overall(st.workouts, library(st), today).pct;

/** Four parts, one for each level: full ones are behind you. */
const levelBar = (score) => h('span.level-bar', { 'aria-hidden': 'true' }, LEVELS.map((_, i) => h('i', h('b', { style: { width: `${Math.round((score >= LEVELS.length - 1 ? 1 : Math.max(0, Math.min(1, score - i))) * 100)}%` } }))));
const gainText = (pct) => (pct >= 1 ? `${Math.round(pct)}% stronger than when you started` : null);

/** The line on Home. Null only while setting it up has been put off: it never makes way for anything else. `small`: a half or a third of a line. */
export function strengthLine(st, today, { small = false } = {}) {
  const s = strengthNow(st, today);
  const put = st.dismissed.strength;
  if (s.need === 'setup' && put && daysBetween(put, today) < QUIET) return null;
  const open = () => (s.need === 'setup' ? setupSheet() : strengthSheet());
  const say = s.need === 'setup' ? 'See how strong you are' : s.need ? `Strength: finding your level. ${leftText(s)}` : null;
  if (s.need && small) {
    return h('button.home-line.two', { type: 'button', onclick: open, 'aria-label': say }, h('span.grow', h('span', 'Strength'), h('span.small.muted', s.need === 'setup' ? 'See your level' : 'Finding your level')));
  }
  if (s.need) {
    return h('button.home-line', { type: 'button', onclick: open, 'aria-label': say }, icon('dumbbell'),
      h('span.grow', s.need === 'setup' ? 'See how strong you are' : [h('span.muted', 'Strength: '), 'finding your level']), icon('chev_r', '.go'));
  }
  const pct = small ? 0 : gainNow(st, today);
  const gain = gainText(pct);
  const name = LEVELS[s.level - 1];
  const label = `Strength: ${name}, level ${s.level} of ${LEVELS.length}.${gain ? ` ${gain}.` : ''} What's behind it`;
  if (small) return h('button.home-line.two', { type: 'button', onclick: open, 'aria-label': label }, h('span.grow', h('span', name), h('span.small.muted', `Level ${s.level} strength`)));
  return h('button.home-line.strength-line', { type: 'button', onclick: open, 'aria-label': label }, icon('dumbbell'),
    h('span.grow', h('span.level-top', h('span', h('span.muted', 'Strength: '), h('b', name)), h('span.small.muted.num', `Level ${s.level}`, gain ? h('span.gain-short', ` · up ${Math.round(pct)}%`) : null)), levelBar(s.score), gain ? h('span.small.muted.gain', gain) : null), icon('chev_r', '.go'));
}

/**
 * For the graph in Progress, all of it or one area of the body. row: the level, or what it takes to have one.
 * marks: where each level starts, in kg on the graph's lifts. Shoulders, arms and core have no level, so nothing.
 */
export function levelsFor(st, today, area) {
  const ids = area ? AREA_MOVES[area] : undefined;
  if (area && !ids) return { row: null, marks: [] };
  const s = strengthNow(st, today);
  const l = s.need === 'setup' || (!area && s.need) ? null : levelOf(s.moves, ids);
  const row = (label, ...body) => h('button.goal-open.level-open', { type: 'button', onclick: () => (s.need === 'setup' ? setupSheet() : strengthSheet()), 'aria-label': label }, ...body, icon('chev_r', '.go'));
  if (!l) return { marks: [], row: row(undefined, h('span.grow.small', s.need === 'setup' ? 'See how strong you are for your weight' : area ? areaLeft(st, s, ids) : `Finding your level: ${leftText(s)}`)) };
  const name = LEVELS[l.level - 1];
  const on = s.moves.filter((m) => !m.finding && (!ids || ids.includes(m.id)));
  const kg = on.reduce((a, m) => a + m.kg * share(exById(st, m.exId), on.length), 0) / on.length;
  const marks = l.times.map((x, i) => {
    const y = fromKg(kg * x, st.settings.units);
    const at = `${LEVELS[i + 1]} starts at ${Math.round(y)} ${st.settings.units}`;
    return { y, label: i + 1 < l.level ? LEVELS[i + 1] : at, far: at };
  });
  return {
    marks,
    row: row(`${area ? `${area}: ` : ''}${name}, level ${l.level} of ${LEVELS.length}.${marks[l.level - 1] ? ` ${marks[l.level - 1].far}.` : ''} What's behind it`,
      h('span.grow', h('span.level-top', h('b', name), h('span.small.num', `Level ${l.level}`)), levelBar(l.score))),
  };
}

/** What the graph shows: {points, what}, in kg for one rep on the main lifts. */
export function strengthGraph(st, today, area, muscles) {
  const { lifts, points } = mainLifts({ workouts: st.workouts, metrics: st.metrics, library: library(st), today, area, muscles });
  const and = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
  const low = (x) => x.toLowerCase();
  const names = lifts.map((l) => exName(st, l.exId) + (l.body ? ' (as a pulldown)' : ''));
  const what = lifts.length === 1 ? `${names[0]}: what you could lift once${isPair(exById(st, lifts[0].exId)) ? ', each dumbbell' : ''}`
    : area ? `The average of your ${and(names.map(low))}: what you could lift once` : `The average of your ${and(lifts.map((l) => low(labelOf({ id: l.move }).label)))}: what you could lift once`;
  return { what, points: points.map((p) => ({ x: p.x, y: fromKg(p.y, st.settings.units) })) };
}

/** The same for one area: the lift nearest to having enough sessions. */
function areaLeft(st, s, ids) {
  const m = s.moves.filter((x) => ids.includes(x.id)).sort((a, b) => b.sessions - a.sessions)[0];
  const left = BASELINE - m.sessions;
  return m.exId ? `Finding your level: ${left} more session${left > 1 ? 's' : ''} of ${exName(st, m.exId).toLowerCase()}` : `Your level needs ${BASELINE} sessions of ${labelOf(m).name}`;
}

/** What's left before there's a level: '2 more sessions each of push and pull', '1 more push and 2 more pull sessions to go'. The nearest movements only. */
function leftText(s) {
  const need = LEAST - s.moves.filter((m) => !m.finding).length;
  const near = s.moves.filter((m) => m.finding).sort((a, b) => b.sessions - a.sessions).slice(0, need).map((m) => [BASELINE - m.sessions, labelOf(m).label.toLowerCase()]);
  if (near.length > 1 && near[0][0] === near[1][0]) return `${near[0][0]} more session${near[0][0] > 1 ? 's' : ''} each of ${near[0][1]} and ${near[1][1]}`;
  return `${near.map(([n, x]) => `${n} more ${x}`).join(' and ')} session${near[near.length - 1][0] > 1 ? 's' : ''} to go`;
}

/** What the app can't know: whose standards to use, and body weight when it isn't logged. */
function setupSheet() {
  const st = store.get();
  const u = st.settings.units;
  const today = todayFn();
  const known = strengthNow(st, today).weightKg;
  let who = st.settings.standards;
  let kg = null;
  const save = () => {
    if (!who || !(known || kg > 0)) { toast(who ? 'Enter your weight' : 'Choose men or women'); return; }
    store.commit((s) => {
      s.settings.standards = who;
      if (!(kg > 0)) return;
      const m = s.metrics.find((x) => x.date === today);
      if (m) m.weightKg = kg; else s.metrics.push({ id: uid(), date: today, weightKg: kg });
    });
    close();
    strengthSheet();
  };
  const close = sheet('How strong are you?', h('div.stack',
    h('p', `The app compares what you lift with what's expected at your weight, in four levels: ${LEVELS.join(', ')}.`),
    h('div.field', h('span.lab', 'Compare me with'), segmented({ label: 'Compare me with', value: who, options: [{ value: 'male', label: 'Men' }, { value: 'female', label: 'Women' }], onChange: (v) => { who = v; } })),
    known ? null : field(`Your weight (${u})`, numInput({ value: '', label: `Your weight in ${u}`, onInput: (v) => { kg = toKg(parseNum(v), u); } }), 'Saved as a check-in for today.'),
    h('p.small.muted', known ? 'This stays on your phone.' : 'Both stay on your phone.'),
    h('div.sheet-foot', h('div.row.nowrap',
      st.settings.standards ? null : h('button.btn.big', { type: 'button', onclick: () => { store.commit((s) => { s.dismissed.strength = today; }); close(); } }, 'Not now'),
      h('button.btn.primary.big.grow', { type: 'button', onclick: save }, 'Show my level')))));
}

/** Whole numbers: these are estimates. */
const near = (st, kg) => `${Math.round(fromKg(kg, st.settings.units))} ${st.settings.units}`;
const each = (st, m) => (isPair(exById(st, m.exId)) ? ' each' : '');
const labelOf = (m) => MOVEMENTS.find((x) => x.id === m.id);

function moveRow(st, m) {
  const { label, name } = labelOf(m);
  if (m.finding) {
    const left = BASELINE - m.sessions;
    return h('div.level-row', h('div.level-top', h('b', label), h('span.small.muted', 'Finding your level')),
      h('div.small.muted', m.exId ? `${exName(st, m.exId)}: ${left} more session${left > 1 ? 's' : ''} to go.` : `Needs ${BASELINE} sessions of ${name}.`));
  }
  const next = m.level < LEVELS.length ? `${LEVELS[m.level]} starts at about ${near(st, m.targets[m.level - 1])}${each(st, m)}.` : 'Top level.';
  const did = m.body ? `${m.reps ? `${countText(m.reps)}, ` : ''}like ${near(st, m.kg)} on a pulldown` : `about ${near(st, m.kg)}${each(st, m)}`;
  return h('div.level-row', h('div.level-top', h('b', label), h('b', LEVELS[m.level - 1])), levelBar(m.score),
    h('div.small', `${exName(st, m.exId)}: ${did}. `, h('span.muted', next)));
}

/** Whose levels they are: the weight is theirs, and says where it came from. */
function weightText(st, kg) {
  const { date } = weighIn(st.metrics, todayFn());
  const on = date === todayFn() ? 'today' : `on ${fmtDate(date)}`;
  return `The levels are set for you: a ${st.settings.standards === 'male' ? 'man' : 'woman'} weighing ${near(st, kg)}, which you logged ${on}. When you log a new weight, they change with it.`;
}

/** The four movements, what's holding the level back, and how it's worked out. */
export function strengthSheet() {
  const st = store.get();
  const s = strengthNow(st, todayFn());
  if (s.need === 'setup') { setupSheet(); return; }
  const known = s.moves.filter((m) => !m.finding);
  const b = s.behind;
  const gain = s.need ? null : gainText(gainNow(st, todayFn()));
  sheet('Your strength', h('div.stack',
    s.need ? h('div', h('h2', 'Finding your level'), h('p.muted', `It shows once ${LEAST} of these have ${BASELINE} sessions each.`))
      : h('div.level-now', h('div.level-top', h('h2', LEVELS[s.level - 1]), h('span.muted.num', `Level ${s.level}`)), levelBar(s.score),
        gain ? h('div.small.muted', gain) : null,
        known.length < MOVEMENTS.length ? h('div.small.muted', `From ${known.length} of ${MOVEMENTS.length} movements so far.`) : null),
    s.heavier ? h('div.banner', h('span.small', `You've put on about ${near(st, s.heavier)}, so more is expected at each level. That's what lowered yours, not your lifts.`)) : null,
    !s.need && b && known.length > 1 ? h('div.level-next', howBtn(st, b.exId), h('span.grow', h('b', `${labelOf(b).label} has the most room`), h('span.small.muted.block', b.body ? `More reps on your ${exName(st, b.exId).toLowerCase()} take it towards ${LEVELS[b.level]}.` : `About ${near(st, Math.max(1, Math.ceil(b.targets[b.level - 1] - b.kg)))} more${each(st, b)} on your ${exName(st, b.exId).toLowerCase()} takes it to ${LEVELS[b.level]}.`))) : null,
    h('div', s.moves.map((m) => moveRow(st, m))),
    h('div.stack.tight', h('h3', 'How it works'),
      h('p.small.muted', `Weights are what you could lift once, worked out from your best sets in the last 12 weeks. You never need to test it. Your level is their average.`),
      h('p.small.muted', weightText(st, s.weightKg)),
      h('p.small.muted', 'The levels on your graphs in Progress are where they start at that weight. Chest, back and legs have their own. Shoulders, arms and core don\'t, because there\'s no fair standard to use.'),
      h('p.small.muted', `It's a guide: published standards differ.${known.some((m) => m.rough) ? ' Some of your lifts are converted from a similar exercise, so they\'re rougher.' : ''}`))));
}
