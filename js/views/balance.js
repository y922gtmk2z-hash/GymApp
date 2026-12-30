// When the plan really needs a change, a card at the top of the Workouts tab: what's wrong, one tap to fix it. And on Home, when a workout
// of their own has tired the muscles that are up next. The rules are in ../balance.js.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import { CHECK_QUIET, planCheck, plannedSets, tiredNext, topUp } from '../balance.js';
import { daysApart } from '../schedule.js';
import { MUSCLE_LABEL, muscleGroups } from '../data.js';
import { weeklyTargets } from '../engine.js';
import { rangeText } from '../units.js';
import { clone, listed, lower, today as todayFn } from '../util.js';
import { arrange } from '../rotation.js';
import { isTheirs } from '../routine.js';
import { coachArgs } from './coach.js';
import { exName, exNames, icon, library, sessionMinutes } from './common.js';
import { takeRest } from './away.js';
import { dropNext } from './setup.js';

const upper = (s) => s[0].toUpperCase() + s.slice(1);
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const parts = (muscles) => listed(muscleGroups(muscles).map(lower));
/** Lines on the card. The rest are a tap away. */
const MOST = 3;
/** Set changes past this many are added up. */
const FEW = 2;

/** Longer names than this don't fit on a button. */
const SHORT_NAME = 18;
/** Home, the day after a workout of their own: something else first, or a rest. Worth knowing today only. */
export function tiredInsight(ctx, { today }) {
  const t = tiredNext(ctx.state, today, library(ctx.state));
  if (!t) return null;
  const { next, instead } = t;
  const again = `${next.name} works ${t.muscles.length > 1 ? 'them' : 'the same muscles'} hard again.`;
  const long = instead?.name.length > SHORT_NAME;
  const first = () => {
    const { routine, dismissed } = clone(store.get());
    store.commit((s) => { s.routine = { ...s.routine, pick: { day: instead.id, date: today, at: Date.now() } }; });
    toast(`${instead.name} is next`, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, { routine, dismissed }); }) });
  };
  return { key: instead ? 'tired' : 'tired:rest', tone: 'info', about: 'Today', title: `You trained ${parts(t.muscles)} yesterday`,
    text: !instead ? `${again} Nothing else in your plan is fresh either.` : `${again} ${long ? `${instead.name} can go first.` : 'It can wait a turn.'}`,
    acts: [instead ? { label: long ? 'Swap them round' : `Do ${instead.name} first`, run: first } : { label: 'Rest today', run: () => takeRest(today) }],
    no: { label: 'Keep it', say: `${next.name} stays next` } };
}

const kept = new Map();
/** Worked out once for each version of the plan and what it depends on: Plan draws often. rule: planCheck or topUp. */
function once(rule, st, today) {
  const { routine, liftGoals, profiles, builder, game, resting, exercisePrefs, customExercises, coach, dismissed, settings, workouts } = st;
  const key = JSON.stringify([today, routine, liftGoals, profiles, builder, game, resting, exercisePrefs, customExercises, coach, dismissed, settings, workouts.length, workouts[workouts.length - 1]]);
  if (kept.get(rule)?.key !== key) kept.set(rule, { key, r: rule(coachArgs(st, today)) });
  return kept.get(rule).r;
}

/** Null when there's nothing worth saying, which is most of the time. */
export function balanceCard(st, today) {
  const r = once(planCheck, st, today);
  if (!r) return null;
  const lines = r.fixes.map((p) => says(st, r, p));
  return h('section.card.catchup', { 'aria-label': 'Suggested fix for your plan' }, h('div.row.nowrap', icon('balance'), h('h2', 'Your plan needs a tweak')),
    h('ul.changes', lines.slice(0, MOST).map((l) => h('li', l)), lines.length > MOST ? h('li.muted', `And ${lines.length - MOST} more`) : null),
    alsoTheirs(r),
    // Nothing they made changes without being seen first.
    h('div.row.nowrap', h('button.btn.primary.big.grow', { type: 'button', onclick: () => (theirs(r).length ? details(st, r) : fix(r, fixed(r))) }, theirs(r).length ? 'See the changes' : 'Fix it'),
      h('button.btn.big', { type: 'button', onclick: () => putOff(r) }, 'Not now')),
    theirs(r).length ? null : h('button.link-btn', { type: 'button', onclick: () => details(st, r) }, 'See every change'));
}

/** The workouts they made that a change touches, which is only when nothing else would do. */
const theirs = (r) => r.days.filter((d) => d.lines.length && d.before && isTheirs(d.before)).map((d) => d.before.name);
const alsoTheirs = (r) => (theirs(r).length ? h('p.small', `You added ${listed(theirs(r))} yourself, so it's up to you.`) : null);

/** What's wrong, then what fixing it does. */
function says(st, r, p) {
  if (p.type === 'goal') return `${exName(st, p.goal.exId)} goal isn't in your plan: add it${r.goals.find((g) => g.goal.id === p.goal.id).times > 1 ? ' twice' : ''}`;
  if (p.type === 'twice') return `${exName(st, p.goal.exId)} goal is trained once: make it twice`;
  if (p.type === 'early') return `${exNames(st, p.exId)} are in your plan, but you're building up to your first: swap them for now`;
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

/** What a change couldn't put right, in words. */
function leftOver(p, nameOf) {
  if (p.type === 'long') return `${nameOf(p.day)} is still too long`;
  if (p.type === 'close') return `${parts(p.muscles)} two days running, in ${nameOf(p.a)} and ${nameOf(p.b)}`;
  return `too little for ${parts(p.muscles)}`;
}
const newName = (r) => (id) => r.days.find((d) => d.id === id).after.name;
/** Is any muscle under its weekly target, once it's done? The list underneath would say so, so this does too. */
const short = (r) => { const a = coachArgs(store.get(), todayFn()); const need = weeklyTargets(a.goal, a.focus); const got = plannedSets(r.routine, a); return Object.keys(need).some((m) => got[m] < need[m].min); };
/** What's said once it's done. Only fixed when nothing's left. */
const fixed = (r) => (r.left.length ? `Changed, but not all of it could be fixed: ${leftOver(r.left[0], newName(r))}` : short(r) ? 'Fixed. Some muscles are still short of their target' : 'Your plan is fixed');

/** Changes made for next time only give way in the workouts that change, as when a workout is edited by hand. */
function fix(r, said = 'Your plan is fixed') {
  const before = clone((({ routine, plans, dismissed }) => ({ routine, plans, dismissed }))(store.get()));
  store.commit((s) => {
    const sessions = r.routine.sessions.map(clone);
    if (r.schedule?.changed) s.routine = arrange(s, clone(r.schedule.after), { date: todayFn(), at: Date.now() }, { sessions });
    else s.routine.sessions = sessions;
    for (const d of r.days) if (d.lines.length) dropNext(s, d.id);
    s.dismissed.balance = todayFn();
  });
  toast(said, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, before); }) });
}

function details(st, r) {
  const nameOf = newName(r);
  const s = r.schedule;
  const tag = (c) => (!s.before.includes(c) ? 'New' : s.moved.includes(c.id) ? 'Moved' : null);
  const close = sheet('Every change', h('div.stack',
    s.changed ? h('section.bal', { 'aria-label': 'New order' }, h('b', 'New order'),
      h('ol', s.after.map((c) => h('li', icon(c.rest ? 'moon' : 'dumbbell'), h('span.grow', c.rest ? 'Rest day' : nameOf(c.day)), tag(c) ? h('span.small.accent-text', tag(c)) : null)))) : null,
    r.days.filter((d) => d.lines.length).map((d) => dayRow(st, d, nameOf)),
    r.left.map((p) => h('p.small.muted', `Not fixed: ${leftOver(p, nameOf)}.`)),
    h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); fix(r, fixed(r)); } }, 'Fix it'))));
}

// ---------- Under target ----------

/** Under the bars in Plan: which muscles are short, and a way to do something about it. Null when none is. */
export function topUpRow(st, today) {
  const r = once(topUp, st, today);
  if (!r) return null;
  const some = r.days.some((d) => d.lines.length);
  return some ? h('button.btn.block.big', { type: 'button', onclick: () => topUpSheet(st, r) }, icon('plus'), 'Reach my targets')
    : h('p.small', 'Your workouts are full, so reaching your targets takes another one.');
}

const names = (muscles) => listed(muscles.map((m) => lower(MUSCLE_LABEL[m])));

/** Exactly what would change. Nothing does until it's tapped. */
function topUpSheet(st, r) {
  const close = sheet('Reach your targets', h('div.stack',
    h('p.muted', `${upper(listed(r.short.filter((m) => r.after[m] > r.before[m]).map((m) => `${lower(MUSCLE_LABEL[m])} from ${r.before[m]} to ${r.after[m]}`)))} sets a week.`),
    alsoTheirs(r),
    r.days.filter((d) => d.lines.length).map((d) => dayRow(st, d)),
    r.left.length ? h('p.small.muted', `Still a little under: ${names(r.left)}. Your workouts are full, so that takes another one.`) : null,
    h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); fix(r, 'Your plan is updated'); } }, 'Change my plan'))));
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
