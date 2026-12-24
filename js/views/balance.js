// The card at the top of Plan when the plan really needs a change: what's wrong, one tap to fix it. The rules are in ../balance.js.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import { CHECK_QUIET, daysApart, planCheck } from '../balance.js';
import { muscleGroups } from '../data.js';
import { rangeText } from '../units.js';
import { clone, today as todayFn } from '../util.js';
import { arrange } from '../rotation.js';
import { coachArgs } from './coach.js';
import { exName, icon, sessionMinutes } from './common.js';
import { dropNext } from './setup.js';

const lower = (s) => s[0].toLowerCase() + s.slice(1);
const upper = (s) => s[0].toUpperCase() + s.slice(1);
const listed = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const parts = (muscles) => listed(muscleGroups(muscles).map(lower));
/** Lines on the card. The rest are a tap away. */
const MOST = 3;
/** Set changes past this many are added up. */
const FEW = 2;

let last = {};
/** Worked out once for each version of the plan and what it depends on: Plan draws often. */
function check(st, today) {
  const { routine, liftGoals, profiles, builder, game, resting, exercisePrefs, customExercises, coach, dismissed, settings, workouts } = st;
  const key = JSON.stringify([today, routine, liftGoals, profiles, builder, game, resting, exercisePrefs, customExercises, coach, dismissed, settings, workouts.length, workouts[workouts.length - 1]]);
  if (last.key !== key) last = { key, r: planCheck(coachArgs(st, today)) };
  return last.r;
}

/** Null when there's nothing worth saying, which is most of the time. */
export function balanceCard(st, today) {
  const r = check(st, today);
  if (!r) return null;
  const lines = r.fixes.map((p) => says(st, r, p));
  return h('section.card.catchup', { 'aria-label': 'Suggested fix for your plan' }, h('div.row.nowrap', icon('balance'), h('h2', 'Your plan needs a tweak')),
    h('ul.changes', lines.slice(0, MOST).map((l) => h('li', l)), lines.length > MOST ? h('li.muted', `And ${lines.length - MOST} more`) : null),
    h('div.row.nowrap', h('button.btn.primary.big.grow', { type: 'button', onclick: () => fix(r) }, 'Fix it'),
      h('button.btn.big', { type: 'button', onclick: () => putOff(r) }, 'Not now')),
    h('button.link-btn', { type: 'button', onclick: () => details(st, r) }, 'See every change'));
}

/** What's wrong, then what fixing it does. */
function says(st, r, p) {
  if (p.type === 'goal') return `${exName(st, p.goal.exId)} goal isn't in your plan: add it${r.goals.find((g) => g.goal.id === p.goal.id).times > 1 ? ' twice' : ''}`;
  if (p.type === 'twice') return `${exName(st, p.goal.exId)} goal is trained once: make it twice`;
  if (p.type === 'missing') return `Nothing trains ${parts(p.muscles)}: add a workout`;
  if (p.type === 'light') return `Too little for ${parts(p.muscles)}: add more`;
  if (p.type === 'close') return `${upper(parts(p.muscles))} two days running: ${daysApart(r.schedule.after, p.a, p.b) > 1 ? 'space them out' : 'ease one of them'}`;
  const { before, after } = r.days.find((d) => d.id === p.day);
  const [was, now] = [before, after].map((d) => ({ n: d.exercises.length, min: sessionMinutes(d) }));
  return `${before.name} is too ${p.type === 'long' ? 'long' : 'short'}: ${was.n === now.n ? `${was.min} to ${now.min} min` : `${count(was.n, 'exercise')} to ${now.n}`}`;
}

/** Hidden for a while, unless something else comes up. */
function putOff(r) {
  const { dismissed } = clone(store.get());
  store.commit((s) => { s.dismissed.balance = todayFn(); for (const p of r.fixes) s.dismissed[`balance:${p.key}`] = todayFn(); });
  toast(`Hidden for ${CHECK_QUIET / 7} weeks`, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.dismissed = dismissed; }) });
}

/** Changes made for next time only give way in the workouts that change, as when a workout is edited by hand. */
function fix(r) {
  const before = clone((({ routine, plans, dismissed }) => ({ routine, plans, dismissed }))(store.get()));
  store.commit((s) => {
    const sessions = r.routine.sessions.map(clone);
    if (r.schedule.changed) s.routine = arrange(s, clone(r.schedule.after), { date: todayFn(), at: Date.now() }, { sessions });
    else s.routine.sessions = sessions;
    for (const d of r.days) if (d.lines.length) dropNext(s, d.id);
    s.dismissed.balance = todayFn();
  });
  toast('Your plan is fixed', { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, before); }) });
}

function details(st, r) {
  const nameOf = (id) => r.days.find((d) => d.id === id).after.name;
  const s = r.schedule;
  const tag = (c) => (!s.before.includes(c) ? 'New' : s.moved.includes(c.id) ? 'Moved' : null);
  const close = sheet('Every change', h('div.stack',
    s.changed ? h('section.bal', { 'aria-label': 'New order' }, h('b', 'New order'),
      h('ol', s.after.map((c) => h('li', icon(c.rest ? 'moon' : 'dumbbell'), h('span.grow', c.rest ? 'Rest day' : nameOf(c.day)), tag(c) ? h('span.small.accent-text', tag(c)) : null)))) : null,
    r.days.filter((d) => d.lines.length).map((d) => dayRow(st, d, nameOf)),
    r.left.map((p) => h('p.small.muted', p.type === 'close' ? `Not fixed: ${parts(p.muscles)} two days running, in ${nameOf(p.a)} and ${nameOf(p.b)}.` : `Not fixed: too little for ${parts(p.muscles)}.`)),
    h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); fix(r); } }, 'Fix it'))));
}

function dayRow(st, { before, after, lines }, nameOf) {
  const [was, now] = [before || after, after].map((d) => ({ n: d.exercises.length, min: sessionMinutes(d) }));
  const size = was.n === now.n ? count(now.n, 'exercise') : `${count(was.n, 'exercise')} to ${now.n}`;
  const time = Math.abs(was.min - now.min) < 2 ? `${now.min} min` : `${was.min} to ${now.min} min`;
  return h('section.bal', { 'aria-label': after.name }, h('b', after.name), h('div.small.muted', `${before ? '' : 'New · '}${size} · ${time}`),
    h('ul', words(st, lines, nameOf).map(([ic, text]) => h('li', icon(ic), h('span', text)))));
}

/** Each change in plain words, with an icon: [icon, text]. */
function words(st, lines, nameOf) {
  const name = (l) => exName(st, l.exId);
  const of = (type) => lines.filter((l) => l.type === type);
  const less = of('sets').filter((l) => l.sets < l.was);
  const more = of('sets').filter((l) => l.sets > l.was);
  const sets = (xs, word) => (xs.length > FEW ? [[word === 'fewer' ? 'minus' : 'plus', `${xs.reduce((a, l) => a + Math.abs(l.sets - l.was), 0)} ${word} sets across ${xs.length} exercises`]]
    : xs.map((l) => [word === 'fewer' ? 'minus' : 'plus', `${name(l)}: ${l.was} sets to ${l.sets}`]));
  return [
    ...of('to').map((l) => ['arrow_r', `${name(l)} moves to ${nameOf(l.day)}`]),
    ...of('out').map((l) => ['close', `${name(l)} comes out`]),
    ...sets(less, 'fewer'),
    ...of('from').map((l) => ['plus', `${name(l)}, from ${nameOf(l.day)}`]),
    ...of('in').map((l) => ['plus', `${name(l)}, ${l.sets} sets`]),
    ...sets(more, 'more'),
    ...of('reps').map((l) => ['target', `${name(l)} in sets of ${rangeText(l)}, for your goal`]),
    ...of('first').map((l) => ['arrow_u', `${name(l)} goes first`]),
  ];
}
