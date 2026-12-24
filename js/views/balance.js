// "Balance my plan": what would change in each workout, then use it or leave it. The rules are in ../balance.js.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import { balancePlan } from '../balance.js';
import { muscleGroups } from '../data.js';
import { rangeText } from '../units.js';
import { clone, today as todayFn } from '../util.js';
import { arrange } from '../rotation.js';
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
  const args = coachArgs(st, todayFn());
  const best = balancePlan(args);
  let r = best;
  const body = h('div.stack');
  const close = sheet(best.changed ? 'Balance my plan' : 'Your plan is balanced', body);
  const pick = (keep) => { r = keep ? balancePlan({ ...args, keep }) : best; draw(); body.querySelector('input')?.focus(); };
  const draw = () => {
    const nameOf = (id) => r.days.find((d) => d.id === id).after.name;
    const changed = r.days.filter((d) => d.lines.length);
    const same = r.days.filter((d) => !d.lines.length);
    const goals = r.goals.length ? h('section.stack.tight', { 'aria-label': 'Your goals' }, h('h3', 'Your goals'),
      r.goals.map((g) => goalRow(st, g, nameOf))) : null;
    // What this can't fix: no workout has room for it, or suits it.
    const short = r.short.length ? h('p.small.muted', `Still light on ${listed(muscleGroups(r.short).map(lower))}. ${best.routine.sessions.length > r.routine.sessions.length ? 'A new workout would fix that.' : 'There\'s no room in these workouts.'}`) : null;
    const left = r.schedule.left.map((c) => h('p.small.muted', `${inWords(c)} ${verb(c)} still worked two days running, in ${nameOf(c.a)} and ${nameOf(c.b)}.`));
    body.replaceChildren(...[
      best.changed ? h('p.small.muted', 'Nothing changes until you say so.')
        : h('p', `Your workouts are a similar size and fit your time${r.short.length ? '' : ', and every muscle gets enough'}. Nothing to change.`),
      best.schedule.changed ? scheduleCard(r, nameOf, pick) : null,
      ...changed.map((d) => dayRow(st, d, nameOf)),
      best.changed && same.length ? h('p.small.muted', `No changes to the exercises in ${listed(same.map((d) => d.after.name))}.`) : null,
      goals, ...left, short,
      h('div.sheet-foot', r.changed ? h('div.row.nowrap',
        h('button.btn.big', { type: 'button', onclick: () => close() }, 'Keep mine'),
        h('button.btn.primary.big.grow', { type: 'button', onclick: () => { close(); use(r); } }, 'Use this'))
        : h('button.btn.primary.block.big', { type: 'button', onclick: () => close() }, 'Done'))].filter(Boolean));
  };
  draw();
}

const inWords = (c) => { const s = listed(muscleGroups(c.muscles).map(lower)); return s[0].toUpperCase() + s.slice(1); };
const verb = (c) => (/ and |s$/.test(inWords(c)) ? 'are' : 'is');

/** The new order and why, with a way to keep the one there is. */
function scheduleCard({ schedule: s, days }, nameOf, pick) {
  const added = days.filter((d) => !d.before);
  const rests = s.after.filter((c) => c.rest && !s.before.includes(c)).length;
  const why = [
    ...s.fixed.map((c) => `${inWords(c)} ${verb(c)} worked two days running now, in ${nameOf(c.a)} and ${nameOf(c.b)}. This gives them time to recover.`),
    ...added.map((d) => `Nothing in your plan suits ${listed(muscleGroups(d.after.muscles).map(lower))}, so there's a new workout.`),
    rests ? `${rests > 1 ? `${rests} rest days are` : 'One rest day is'} new.` : null].filter(Boolean);
  const tag = (c) => (!s.before.includes(c) ? 'New' : s.moved.includes(c.id) ? 'Moved' : null);
  return h('section.bal', { 'aria-label': 'Your schedule' }, h('b', 'Your schedule'),
    s.changed ? why.map((t) => h('p.small.muted', t)) : h('p.small.muted', 'Stays as it is.'),
    s.changed ? h('ol', s.after.map((c) => h('li', icon(c.rest ? 'moon' : 'dumbbell'), h('span.grow', c.rest ? 'Rest day' : nameOf(c.day)), tag(c) ? h('span.small.accent-text', tag(c)) : null))) : null,
    h('label.check', h('input', { type: 'checkbox', checked: s.changed, onchange: (e) => pick(!e.target.checked) }), h('span', 'Change my schedule too')));
}

/** Take it. Changes made for next time only give way in the workouts that change, as when a workout is edited by hand. */
function use(r) {
  const before = clone((({ routine, plans }) => ({ routine, plans }))(store.get()));
  store.commit((s) => {
    const sessions = r.routine.sessions.map(clone);
    if (r.schedule.changed) s.routine = arrange(s, clone(r.schedule.after), { date: todayFn(), at: Date.now() }, { sessions });
    else s.routine.sessions = sessions;
    for (const d of r.days) if (d.lines.length) dropNext(s, d.id);
  });
  toast('Your plan is balanced', { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, before); }) });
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

/** Where a goal is trained. */
function goalRow(st, { goal, exId, days }, nameOf) {
  const lift = exName(st, goal.exId);
  const where = days.length ? `${exId === goal.exId ? 'In' : `${exName(st, exId)} builds up to it, in`} ${listed(days.map(nameOf))}` : 'Nothing at this place trains it';
  return h('div.goal-in', icon('target'), h('span.grow', h('b', lift), h('div.small.muted', where)));
}
