// "Balance my plan": what would change in each workout, then use it or leave it. The rules are in ../balance.js.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import { balancePlan } from '../balance.js';
import { muscleGroups } from '../data.js';
import { rangeText } from '../units.js';
import { clone, today as todayFn } from '../util.js';
import { coachArgs } from './coach.js';
import { exName, icon, sessionMinutes } from './common.js';
import { dropNext } from './setup.js';

const lower = (s) => s[0].toLowerCase() + s.slice(1);
const listed = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0]);
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Set changes past this many are added up. */
const FEW = 2;

export function balanceSheet() {
  const st = store.get();
  const today = todayFn();
  const r = balancePlan(coachArgs(st, today));
  const nameOf = (id) => r.days.find((d) => d.id === id).after.name;
  const goals = r.goals.length ? h('section.stack.tight', { 'aria-label': 'Your goals' }, h('h3', 'Your goals'),
    r.goals.map((g) => goalRow(st, g, nameOf))) : null;
  // What evening out can't fix: no workout has room for it, or suits it.
  const short = r.short.length ? h('p.small.muted', `Still light on ${listed(muscleGroups(r.short).map(lower))}. An extra workout for ${r.short.length > 1 ? 'them' : 'it'} would fix that.`) : null;
  const close = sheet(r.changed ? 'Balance my plan' : 'Your plan is balanced', r.changed ? h('div.stack',
    h('p.small.muted', 'Your workouts and rest days stay in the same order. Nothing changes until you say so.'),
    r.days.map((d) => dayRow(st, d, nameOf)), goals, short,
    h('div.sheet-foot', h('div.row.nowrap',
      h('button.btn.big', { type: 'button', onclick: () => close() }, 'Keep mine'),
      h('button.btn.primary.big.grow', { type: 'button', onclick: () => { close(); use(r); } }, 'Use this'))))
    : h('div.stack', h('p', `Your workouts are a similar size and fit your time${r.short.length ? '' : ', and every muscle gets enough'}. Nothing to change.`), goals, short,
      h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => close() }, 'Done'))));
}

/** Take it. Changes made for next time only give way in the workouts that change, as when a workout is edited by hand. */
function use(r) {
  const before = clone((({ routine, plans }) => ({ routine, plans }))(store.get()));
  store.commit((s) => {
    s.routine.sessions = r.routine.sessions.map(clone);
    for (const d of r.days) if (d.lines.length) dropNext(s, d.id);
  });
  toast('Your plan is balanced', { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, before); }) });
}

function dayRow(st, { before, after, lines }, nameOf) {
  const [was, now] = [before, after].map((d) => ({ n: d.exercises.length, min: sessionMinutes(d) }));
  const size = was.n === now.n ? count(now.n, 'exercise') : `${count(was.n, 'exercise')} to ${now.n}`;
  const time = Math.abs(was.min - now.min) < 2 ? `${now.min} min` : `${was.min} to ${now.min} min`;
  return h('section.bal', { 'aria-label': after.name }, h('b', after.name), h('div.small.muted', `${size} · ${time}`),
    lines.length ? h('ul', words(st, lines, nameOf).map(([ic, text]) => h('li', icon(ic), h('span', text)))) : h('div.small.muted', 'No changes'));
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

/** Where a goal is trained. */
function goalRow(st, { goal, exId, days }, nameOf) {
  const lift = exName(st, goal.exId);
  const where = days.length ? `${exId === goal.exId ? 'In' : `${exName(st, exId)} builds up to it, in`} ${listed(days.map(nameOf))}` : 'Nothing at this place trains it';
  return h('div.goal-in', icon('target'), h('span.grow', h('b', lift), h('div.small.muted', where)));
}
