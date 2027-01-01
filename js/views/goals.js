// Strength goals: setting one, how it's going, and the week-by-week path. The rules are in ../goals.js.
import { weightUnit } from '../counting.js';
import { h, sheet, toast, field, numInput, bar } from '../ui.js';
import * as store from '../store.js';
import * as G from '../goals.js';
import { QUIET_DAYS, applyEdits, describe, goalOptions, minutesChange } from '../coach.js';
import { helpLeft, nearLifts } from '../ready.js';
import { epley, isWorking } from '../stats.js';
import { isAssisted, isTimed } from '../data.js';
import { countText, fmtWeight, fromKg, loadText, rangeText, setsText, toKg, usesWeight } from '../units.js';
import { askFor } from '../steps.js';
import { today as todayFn, addDays, daysBetween, fmtDate, weekStart, parseNum, round, uid, clone } from '../util.js';
import { exercisePicker } from './edit.js';
import { exById, exIcon, exName, exNames, howBtn, icon, library } from './common.js';
import { changePlan, coachArgs, effect, newTrial, TRYING } from './coach.js';
import { takingItEasy } from '../day.js';
import { answeredToday } from './insight.js';
import { upNext } from '../rotation.js';
import { activeTrial } from '../trends.js';
import { goalFor } from '../streak.js';

const fmtGoal = (g, v, u) => (g.kind === 'reps' ? countText(Math.round(v), isTimed(g.exId)) : fmtWeight(v, u));
/** An estimate, in whole numbers: '62 kg'. The exact figure would say more than anyone knows. */
const nearly = (g, v, u) => (g.kind === 'reps' ? fmtGoal(g, v, u) : `${unitless(g, v, u)} ${u}`);
export const goalTitle = (st, g) => `${exName(st, g.exId)}: ${fmtGoal(g, g.target, st.settings.units)}`;
const args = (st, today) => ({ workouts: st.workouts, today, goals: G.activeGoals(st.liftGoals), away: st.away });
/** `first`: for one that starts from none, how close the first is. */
export function goalStatus(st, g, today) {
  const first = G.fromNone(g, st.workouts) ? howClose(st, g, today) : null;
  const s = G.status(g, { ...args(st, today), first });
  s.outlook = G.outlook(g, s, { today, units: st.settings.units });
  return first ? { ...s, first, state: first.ready && s.state !== 'late' ? 'ready' : s.state } : s;
}
const howClose = (st, g, today) => G.firstOne(g, { ...st, library: library(st), today });

/** Why it's worth a try, in a sentence. */
export function readyText(st, r) {
  const u = st.settings.units;
  if (r.why === 'strength' && isAssisted(r.lift)) return `With the machine's help you're lifting about as much as you weigh, ${near(r.need, u)}.`;
  if (r.why === 'strength') return `Your ${exName(st, r.lift).toLowerCase()} points to about ${near(r.have, u)}, and a first one can come from about ${near(r.need, u)} at your weight.`;
  if (r.why === 'gain') return 'Lifts for the same muscles have moved up since you started.';
  return 'You\'ve been building up to it for a while, so it\'s worth a go.';
}
/** Whole numbers: these are estimates. */
const near = (kg, u) => `${Math.round(fromKg(kg, u))} ${u}`;

const helpText = (s, u) => `${fmtWeight(s.kg, u)} of help × ${s.reps}`;
/** How far off, while it's too soon. */
function buildingText(st, r) {
  const u = st.settings.units;
  if (r.set) return `Your best is ${helpText(r.set, u)}. At about ${helpText(helpLeft(r.weight, u), u)}, you try a full one.`;
  if (r.have && r.need) return `Your ${exName(st, r.lift).toLowerCase()} is at about ${near(r.have, u)} for one rep. From about ${near(r.need, u)}, you try a full one.`;
  if (r.have && !r.weight) return 'Building strength. Add your weight with Check in to see how close you are.';
  return 'Building strength. You\'ll be asked to try a full one when your lifts have moved up.';
}

/** Then and now for the lifts that work the same muscles. */
export function liftsList(st, gain, title) {
  if (!gain?.lifts.length) return null;
  const u = st.settings.units;
  const v = (x, n) => (x.body ? countText(Math.round((n - 1) * 30)) : near(n, u));
  return h('div', h('h3', title), gain.lifts.slice(0, 5).map((x) => h('div.week-line', h('span.grow', exName(st, x.exId)),
    h('span.small.num', { class: x.pct >= 1.5 ? 'good' : 'muted' }, `${v(x, x.was)} → ${v(x, x.now)}`))), h('p.tiny.muted', 'Weights are what you could lift once, worked out from your sets.'));
}
/** Test weeks and lighter weeks come from goals, so what's next follows a change. */
const saveGoals = (fn, edits = [], more = () => {}) => changePlan(edits, (s) => { s.liftGoals = fn(s.liftGoals); more(s); });

const STATE = {
  reached: ['good', 'Done'], ready: ['good', 'Ready to test'], early: ['good', 'Ahead'], on_track: ['good', 'On track'], behind: ['warn', 'Behind'], late: ['warn', 'Date passed'], new: ['', 'Just started'],
};
const PAUSED = { resting: 'Paused: resting this lift', away: 'Paused: away' };

function stateBadge(st, g, s, today) {
  const p = G.pausedNow(g, { resting: st.resting, away: st.away, today });
  const [cls, label] = p ? ['', PAUSED[p]] : stateText(s);
  return h('span.badge' + (cls ? '.' + cls : ''), label);
}
/** A date, with its year when it's far enough off to need one. */
const farDate = (d, today) => fmtDate(d, { year: daysBetween(today, d) > 300 });
const weeksText = (n) => `${n} week${n === 1 ? '' : 's'}`;
/** [tone, words]: how late or early it's heading, when that's known. */
function stateText(s) {
  if (s.first?.ready && s.state === 'ready') return ['good', 'Worth a try'];
  if (s.first && s.state === 'new') return ['', 'Building strength'];
  const o = s.outlook;
  if (o?.weeks && o.kind === 'late') return ['warn', `${weeksText(o.weeks)} behind`];
  if (o?.kind === 'early') return ['good', `${weeksText(o.weeks)} ahead`];
  return STATE[s.state];
}

/** What the next workout with a goal's lift opens with, in words, or null when it isn't in the plan. */
function nextAsk(st, g, today) {
  const ask = askFor(st, library(st), today, g.exId);
  if (!ask) return null;
  return ask.kg ? `${loadText(ask.kg, exById(st, g.exId), st.settings.units)} × ${ask.reps.join(', ')}` : setsText(ask.reps.map((reps) => ({ reps })), st.settings.units, isTimed(g.exId));
}

/** This week, in a sentence: what the next workout asks for, so the two never disagree. Without the lift in the plan, a set that would keep to the path. */
function thisWeek(st, g, s, today) {
  const u = st.settings.units;
  if (s.next.kind !== 'test' && s.next.kind !== 'away' && G.fromNone(g, st.workouts)) {
    return s.first?.ready ? `${readyText(st, s.first)} Your next workout for those muscles asks you.` : s.first ? buildingText(st, s.first) : '';
  }
  if (s.next.kind === 'test') return 'This is test week. Your first session with it is the day.';
  if (s.next.kind === 'light') return 'A lighter week. Recover, then push on.';
  if (s.next.kind === 'away') return 'You\'re away this week.';
  const ask = nextAsk(st, g, today);
  if (ask) return `Next time: ${ask}.`;
  const aim = Math.max(s.next.value, Math.min(s.now, g.target));
  if (g.kind === 'reps') return `This week: aim for ${countText(Math.round(aim), isTimed(g.exId))} in one set.`;
  const set = G.asSet(aim, exById(st, g.exId), u);
  return `This week: aim for about ${fmtWeight(set.kg, u)} × ${set.reps}.`;
}

// ---------- Cards ----------

/** What the Goals tab in Progress shows: the main goal in full, a line for each other one, then ideas for more. */
export function renderGoals(stack, ctx) {
  const st = ctx.state;
  const today = todayFn();
  const gs = G.activeGoals(st.liftGoals);
  const main = mainGoal(gs);
  if (main) stack.append(goalCard(st, main, today));
  const rest = gs.filter((g) => g !== main);
  if (rest.length) stack.append(h('section.card.rows', { 'aria-label': 'Your other goals' }, rest.map((g) => goalRow(st, g, today))));
  const add = newGoal(st, today);
  if (add) stack.append(add);
}
const mainGoal = (gs) => gs.find((x) => x.plan) || gs[0];
/** Where a goal is now, in whole numbers, because it's worked out. Never rounded up to a target that isn't reached, or down from one that is. */
function unitless(g, v, u) {
  if (g.kind === 'reps') return String(Math.round(v));
  const [now, to] = [fromKg(v, u), fromKg(g.target, u)];
  const n = Math.round(now);
  return v < g.target ? String(n >= to ? Math.floor(now) : n) : now - to < 0.5 ? fmtWeight(g.target, u, { unit: false }) : String(n);
}
/** A weight goal goes by an estimate until it's reached. Then it's what was really lifted. {about, value} */
function standing(g, s, u) {
  const got = g.kind === 'kg' && s.state === 'reached';
  return { about: g.kind === 'kg' && !got, value: got ? fmtWeight(s.best, u, { unit: false }) : unitless(g, s.now, u), word: got ? 'lifted' : 'now' };
}

/** Where it is now, where it should be, where it's heading, and what to do about it. */
function goalCard(st, g, today) {
  const u = st.settings.units;
  const s = goalStatus(st, g, today);
  const at = standing(g, s, u);
  const span = g.target - g.start || 1;
  const mark = ['on_track', 'behind'].includes(s.state) && s.expected > g.start ? Math.min(100, ((s.expected - g.start) / span) * 100) : null;
  const unit = g.kind === 'reps' ? (isTimed(g.exId) ? 'sec' : Math.round(s.now) === 1 ? 'rep' : 'reps') : u;
  return h('section.card.goal-main', { 'aria-label': `Goal: ${goalTitle(st, g)}` },
    h('div.row.between.nowrap', h('h2', exName(st, g.exId)), stateBadge(st, g, s, today)),
    h('div.goal-now', h('div', at.about ? h('b', 'About ') : null, h('span.big.num', at.value), h('b', ` ${unit} ${at.word}`)), h('div.to', h('b.num', fmtGoal(g, g.target, u)), h('span.small.muted', `by ${farDate(g.by, today)}`))),
    h('div.stack.tight', bar(s.pct, 100, { cls: `.thick${s.state === 'behind' ? '.warn' : '.good'}`, mark, label: `Progress to ${goalTitle(st, g)}` }),
      mark !== null ? h('p.tiny.muted', `The line is where the plan has you by now: ${nearly(g, s.expected, u)}.`) : null,
      at.about ? h('p.tiny.muted', `Estimated from your sets. Reached when you lift ${fmtGoal(g, g.target, u)}.`) : null),
    heading(st, g, s, today),
    h('button.goal-open', { type: 'button', onclick: () => weeksSheet(g.id) }, h('span.grow.small', thisWeek(st, g, s, today) || 'Week by week'), icon('chev_r', '.go')));
}

function goalRow(st, g, today) {
  const u = st.settings.units;
  const s = goalStatus(st, g, today);
  const at = standing(g, s, u);
  return h('button.nav-row', { type: 'button', onclick: () => weeksSheet(g.id) }, h('span.grow', h('b', exName(st, g.exId)), h('span.small.muted.num', `${at.about ? 'About ' : ''}${at.value} of ${fmtGoal(g, g.target, u)} `, h('span.part', `by ${fmtDate(g.by)}`))), stateBadge(st, g, s, today), icon('chev_r', '.go'));
}

const paused = (st, g, today) => !!G.pausedNow(g, { resting: st.resting, away: st.away, today });
/** What a month's gain comes to: '3 kg', '1.5 reps'. */
const monthly = (st, g, v) => { const n = g.kind === 'reps' ? round(v, isTimed(g.exId) ? 0 : 1) : round(fromKg(v, st.settings.units), 1); return `${n} ${g.kind === 'reps' ? (isTimed(g.exId) ? 'sec' : n === 1 ? 'rep' : 'reps') : st.settings.units}`; };

/** When it gets there at this pace, and the choices that go with it. after() runs once one is taken. */
function heading(st, g, s, today, after = () => {}) {
  if (paused(st, g, today) || ['reached', 'late', 'ready'].includes(s.state)) return null;
  const u = st.settings.units;
  const r = goalOptions(g, s, coachArgs(st, today));
  if (s.first && r?.outlook.kind !== 'late') return null;
  if (!r) return s.state === 'new' ? h('p.small.muted', 'Too soon for a forecast. That needs about three weeks of sets.') : null;
  const o = r.outlook;
  const by = o.eta ? farDate(o.eta, today) : null;
  const text = s.first ? [h('b', `At this pace, your first is likely ${by ? `around ${by}` : 'more than two years off'}.`), ` That's a guess${s.first.set ? '' : ' from your other lifts'}, and people vary a lot.`] : by ? [h('b', `At this pace: ${fmtGoal(g, g.target, u)} around ${by}.`), o.kind === 'late' ? ` You're gaining about ${monthly(st, g, o.gain)} a month, and need about ${monthly(st, g, o.need)}.` : o.kind === 'early' ? ` That's ${weeksText(o.weeks)} early.` : '']
    : o.kind === 'late' ? [h('b', 'Hardly moving at the moment.'), ' It happens. Here\'s what you could do.'] : [h('b', 'On schedule so far.')];
  return h('div.stack.tight', h('p.forecast.small.' + ({ late: 'warn', early: 'good', on: 'good' }[o.kind]), text),
    r.options.length ? h('div.choices', r.options.map((x) => h('div.choice', h('span.grow', h('b', x.label), h('span.small.muted', `${x.lines.join('. ')}${x.trial ? `. Checked after ${x.trial} weeks` : ''}.`)),
      h('button.btn.small', { type: 'button', 'aria-label': `${x.act}: ${x.label}`, onclick: () => { after(); takeOption(g, x, today); } }, x.act)))) : null);
}

/** Do one of the choices about a goal. More work is a trial, so it's checked later and can be undone. */
function takeOption(g, o, today) {
  const t = o.trial ? newTrial(o, { key: `goal:${g.id}`, title: o.title, weeks: o.trial, watch: o.watch }, today) : null;
  const undo = saveGoals((gs) => gs.map((x) => (x.id === g.id ? { ...x, ...o.goal } : x)), o.edits || [], (s) => {
    if (t) s.coach.trials = [...s.coach.trials, t];
    s.dismissed[`late:${g.id}`] = today;
    answeredToday(s, today);
  });
  toast(t ? TRYING(o.trial) : 'Goal updated', { action: 'Undo', ms: 7000, onAction: undo });
}

/** One line for Home: the goal the plan works towards. Amber when it needs a look, green once it's there. */
export function goalLine(st, today) {
  const g = mainGoal(G.activeGoals(st.liftGoals));
  if (!g) return null;
  const s = goalStatus(st, g, today);
  const u = st.settings.units;
  const path = `${unitless(g, s.now, u)} → ${fmtGoal(g, g.target, u)}`;
  const [tone, state] = paused(st, g, today) ? ['', 'Paused'] : stateText(s);
  const others = G.activeGoals(st.liftGoals).length - 1;
  return { id: g.id, others, name: exName(st, g.exId), path, target: fmtGoal(g, g.target, u), tone, state, label: `Goal: ${exName(st, g.exId)}, ${path}. ${state}${others ? `. And ${others} more` : ''}`, open: () => (others ? goalsSheet() : weeksSheet(g.id)) };
}

/** Every goal, when there's more than one. */
function goalsSheet() {
  const st = store.get();
  const gs = G.activeGoals(st.liftGoals);
  const main = mainGoal(gs);
  sheet('Your goals', h('div.card.rows.flat', [main, ...gs.filter((g) => g !== main)].map((g) => goalRow(st, g, todayFn()))));
}

/** A suggested goal: the number, the date and what it's based on. Nothing changes until it's started. */
function ideaRow(st, g, today, after = () => {}) {
  const u = st.settings.units;
  const month = g.kind === 'reps' ? round(g.own * 4, 0) : round(fromKg(g.own * 4, u), 1);
  const why = g.now === 0 ? 'Your lifts suggest you\'re close to your first' : `Now ${g.kind === 'reps' ? '' : 'about '}${nearly(g, g.now, u)}${month > 0 ? `, up ${month} a month` : ''}`;
  const name = exName(st, g.exId);
  return h('div.idea', h('button.nav-row', { type: 'button', onclick: () => { after(); goalSheet({ exId: g.exId, start: g.now === 0 ? 0 : null }); } }, exIcon(exById(st, g.exId)),
    h('span.grow', h('b', name), h('span.small.block', h('b.num.accent-text', fmtGoal(g, g.target, u)), ` by ${fmtDate(g.by)}`), h('span.small.muted.block', why))),
  h('button.icon-btn', { type: 'button', 'aria-label': `Don't suggest ${name}`, onclick: () => {
    after();
    store.commit((s) => { s.dismissed[`goal:${g.exId}`] = today; });
    toast(`${name} won't be suggested for a while`, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { delete s.dismissed[`goal:${g.exId}`]; }) });
  } }, icon('close')));
}

const goalIdeas = (st, today) => G.suggestGoals({ workouts: st.workouts, goals: st.liftGoals, library: library(st), routine: st.routine, resting: st.resting, dismissed: st.dismissed, focus: st.builder.focus, metrics: st.metrics, profiles: st.profiles, today, units: st.settings.units });

/** A way to add a goal, with some worked out from recent training, or what one is for if there are none yet. */
export function newGoal(st, today) {
  const n = G.activeGoals(st.liftGoals).length;
  if (n >= G.MAX_GOALS) return null;
  const ideas = goalIdeas(st, today);
  const list = (after) => h('div', ideas.map((g) => ideaRow(st, g, today, after)));
  const own = (after = () => {}) => h('button.btn.block', { type: 'button', onclick: () => { after(); goalSheet(); } }, icon('plus'), 'Set your own');
  const basis = 'Worked out from your recent sets. Tap one to check or change it before you start.';
  // With a goal already, ideas for more are a line: they shouldn't crowd it.
  if (ideas.length && n) return h('section.card.rows', { 'aria-label': 'Suggested goals' }, h('button.nav-row', { type: 'button', onclick: () => {
    const close = sheet('More goals for you', h('div.stack', h('p.small.muted', basis), list(() => close()), own(() => close())));
  } }, h('span.grow', h('b', `${ideas.length} more goal${ideas.length > 1 ? 's' : ''} for you`), h('span.small.muted', ideas.map((g, i) => (i ? exName(st, g.exId).toLowerCase() : exName(st, g.exId))).join(', '))), icon('chev_r', '.go')));
  if (ideas.length) return h('section.card', { 'aria-label': 'Suggested goals' }, h('div', h('h2', 'Goals for you'), h('p.small.muted.sub', basis)), list(), own());
  if (n) return h('button.btn.block', { type: 'button', onclick: () => goalSheet() }, icon('plus'), 'Add another goal');
  return h('section.card', { 'aria-label': 'Strength goals' },
    h('div', h('h2', 'Strength goals'), h('p.small.muted.sub', 'Aim for a number, like a 100 kg bench by June. Your plan works towards it. Once you\'ve done a lift a few times, goals are suggested here.')),
    h('button.btn.block', { type: 'button', onclick: () => goalSheet() }, icon('target'), 'Set a goal'));
}

const KIND = { light: 'Lighter week', away: 'Away', test: 'Test day' };

/** The path: what each week should look like, and how it went. */
export function weeksSheet(id) {
  const st = store.get();
  const today = todayFn();
  const g = st.liftGoals.find((x) => x.id === id);
  if (!g) return;
  const u = st.settings.units;
  const a = args(st, today);
  const s = goalStatus(st, g, today);
  const wk = weekStart(today);
  const series = G.goalSeries(g, st.workouts);
  const ex = exById(st, g.exId);
  const none = G.fromNone(g, st.workouts);
  // Got the first one early: no more weeks that ask for none.
  const row = (w0) => {
    const m = g.start === 0 && !none && w0.wk >= wk ? { ...w0, value: Math.max(1, w0.value) } : w0;
    const best = Math.max(0, ...series.filter((p) => p.x >= m.wk && p.x <= addDays(m.wk, 6)).map((p) => p.y));
    const past = m.wk < wk;
    const set = g.kind === 'kg' ? G.asSet(m.value, ex, u) : null;
    // Before the first full one, what counts is the build-up getting done.
    const zero = g.start === 0 && m.value === 0;
    const n = zero ? st.workouts.filter((w) => w.date >= m.wk && w.date <= addDays(m.wk, 6) && w.exercises.some((e) => exById(st, e.exId)?.primary === ex.primary)).length : 0;
    const ask = m.wk === wk && m.kind === 'build' && !zero ? nextAsk(st, g, today) : null;
    const what = ask || (m.kind === 'test' && !g.plan ? 'Goal date' : KIND[m.kind] || (zero ? 'Building strength' : g.kind === 'reps' ? countText(m.value, isTimed(g.exId)) : `${fmtWeight(set.kg, u)} × ${set.reps}`));
    return h('div.week-line', { 'aria-current': m.wk === wk ? 'true' : undefined },
      h('span.grow', h('span.block', { class: m.wk === wk ? 'accent-text' : '' }, m.wk === wk ? 'This week' : fmtDate(m.wk)), h('span.small.muted.block', what)),
      zero && !best ? h('span.small', { class: n ? 'good' : 'muted' }, n ? `done ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}` : past ? 'not done' : '')
        : best && (past || m.wk === wk) ? h('span.small.num', { class: best >= m.value * 0.985 ? 'good' : 'muted' }, `did ${nearly(g, best, u)}`) : past ? h('span.small.muted', 'not done') : h('span.small.muted.num', nearly(g, m.value, u)));
  };
  const all = G.milestones(g, a.goals, st.away);
  const past = all.filter((m) => m.wk < wk).reverse();
  // Weeks that would all say the same are one line.
  const weeks = G.weeksAhead(g, all, s.now, wk);
  const same = (m) => none && g.start === 0 && m.value === 0;
  const from = weeks.findIndex((m) => m.wk > wk && same(m));
  const upTo = from < 0 ? -1 : weeks.findIndex((m, i) => i > from && !same(m));
  const run = from < 0 ? 0 : (upTo < 0 ? weeks.length : upTo) - from;
  const buildUp = run > 1 ? run : 0;
  const ahead = buildUp ? weeks.slice(0, from) : weeks;
  const later = buildUp ? weeks.slice(from + run) : [];
  sheet(goalTitle(st, g), (close) => h('div.stack',
    h('div.row.between', h('span.small.muted', `${nearly(g, g.start, u)} to ${fmtGoal(g, g.target, u)} by ${fmtDate(g.by, { year: true })}`), stateBadge(st, g, s, today)),
    h('p', thisWeek(st, g, s, today)),
    heading(st, g, s, today, () => close()),
    s.first ? liftsList(st, s.first.gain, 'Since you started') : null,
    h('h3', 'Week by week'),
    h('div.weeks', ahead.map(row), buildUp > 1 ? h('div.week-line', h('span.grow', h('span.block', `The ${buildUp} weeks after`), h('span.small.muted.block', 'Building strength for your first'))) : null, later.map(row)),
    past.length ? h('h3', 'So far') : null,
    past.length ? h('div.weeks', past.map(row)) : null,
    g.kind === 'kg' ? h('p.tiny.muted', 'Numbers on the right are your estimated one-rep best. A guide, not a promise: some weeks jump, some don\'t move.') : null,
    h('button.btn.block', { type: 'button', onclick: () => { close(); goalSheet({ id }); } }, 'Change this goal')));
}

// ---------- Setting one ----------

/** Set a new goal, or change one. exId starts with that lift; from an old chart target, `target` carries its number over. */
export function goalSheet({ id = null, exId = null, target = null, start = null } = {}) {
  const st = store.get();
  const u = st.settings.units;
  const today = todayFn();
  const old = id ? st.liftGoals.find((g) => g.id === id) : null;
  const taken = new Set(G.activeGoals(st.liftGoals).filter((g) => g.id !== id).map((g) => g.exId));
  const lib = library(st);
  const inPlan = [...new Set((st.routine?.sessions || []).flatMap((d) => d.exercises.map((e) => e.exId)))];
  const logged = [...new Set(st.workouts.flatMap((w) => w.exercises.map((e) => e.exId)))].filter((x) => !inPlan.includes(x));
  const order = (ids) => ids.filter((x) => exById(st, x) && !isAssisted(x) && !(isTimed(x) && usesWeight(exById(st, x))) && !taken.has(x)).sort((a, b) => (exById(st, a).type === 'compound' ? 0 : 1) - (exById(st, b).type === 'compound' ? 0 : 1) || exName(st, a).localeCompare(exName(st, b)));
  // What's in the plan first, then what's been done before.
  const choices = [...order(inPlan), ...order(logged), ...order(lib.map((e) => e.id).filter((x) => !inPlan.includes(x) && !logged.includes(x)))].map((x) => exById(st, x));
  const g = old ? { ...old } : { id: uid(), exId: exId || choices[0].id, from: today, by: addDays(weekStart(today), 7 * 12 + 6), plan: !!st.routine?.active, target };
  let known = null;
  const pickLift = () => {
    const at = G.standing(g.exId, st.workouts, today, usesWeight(exById(st, g.exId)));
    g.kind = at.kind;
    known = at.now;
    g.start = known;
    if (start === 0 && known === null && g.exId === exId) { g.kind = 'reps'; g.start = 0; g.target ??= 1; return; }
    if (g.target !== null || !known) return;
    // The same number and date as it's suggested with, or else a round number a bit above.
    const idea = G.recommend(at, { today, units: u });
    if (idea) Object.assign(g, idea);
    else g.target = isTimed(g.exId) ? Math.ceil((known * 1.2) / 5) * 5 : g.kind === 'reps' ? Math.round(known) + 3 : toKg(Math.ceil((fromKg(known, u) * 1.06) / 5) * 5, u);
  };
  if (!old) pickLift(); else known = old.start;
  let typed = { kg: null, reps: 5 };
  const lift = () => exName(st, g.exId).toLowerCase();
  const own = () => G.standing(g.exId, st.workouts, today).own;

  const body = h('div.stack');
  const verdict = h('div.stack.tight', { role: 'status' });
  const changes = h('div.stack.tight');
  const save = h('button.btn.primary.block.big', { type: 'button' }, old ? 'Save' : 'Start this goal');
  const others = () => G.activeGoals(st.liftGoals).filter((x) => x.id !== g.id);
  const edits = () => (g.plan && st.routine?.active ? G.goalEdits(st.routine, g, coachArgs(st, today)) : []);
  const checked = () => G.check({ kind: g.kind, start: g.start, target: g.target, from: g.from, by: g.by, own: old ? 0 : own(), timed: isTimed(g.exId), first: firstWeeks() });
  /** Weeks to a first one, going by their other lifts, or null when that can't be told. */
  const near1 = () => howClose(st, g, today);
  const firstWeeks = () => (g.kind === 'reps' && g.start === 0 ? G.firstIn(near1()) : null);
  const firstText = (r = near1(), n = G.firstIn(r)) => (n ? `Your ${exName(st, r.lift).toLowerCase()} points to about ${weeksText(n)} for the first one${g.target > 1 ? ', then about one more a month' : ''}. People vary a lot.`
    : `How long the first one takes varies a lot. ${!r?.weight ? 'Add your weight with Check in' : r.lift ? `Log a few sets of ${exName(st, r.lift).toLowerCase()}` : 'Keep training the same muscles'} and you'll see how far off it is.`);

  const refresh = () => {
    const c = checked();
    const per = !c.ok ? '' : c.none ? firstText() : (g.kind === 'reps' ? `About ${round(c.perWeek * 4, 1)} ${isTimed(g.exId) ? 'seconds' : 'reps'} a month.` : `About ${round(fromKg(c.perWeek, u), 1)} ${u} a week.`);
    verdict.replaceChildren(...(!c.ok ? [h('p.small.muted', c.reason)] : [
      h('p.small', { class: { fine: 'good', unknown: 'muted' }[c.level] || 'warn' }, `${per} ${{ fine: c.none ? 'Your date allows for that.' : 'A realistic pace.', ambitious: 'Ambitious, but worth trying.', fast: c.none ? 'Your date is sooner than that.' : 'Faster than most people manage.', unknown: '' }[c.level]}`.trim()),
      c.level === 'fast' && !c.suggest ? h('p.small.muted', 'Try a smaller number first.') : null,
      c.suggest ? h('button.btn.small', { type: 'button', onclick: () => { g.by = c.suggest; draw(); } }, `Use ${fmtDate(c.suggest, { year: true })} instead`) : null].filter(Boolean)));
    save.disabled = !c.ok;
    if (!c.ok || !g.plan || !st.routine?.active) { changes.replaceChildren(); return; }
    const all = [...others(), g].sort((a, b) => (st.liftGoals.findIndex((x) => x.id === a.id) + 1 || 99) - (st.liftGoals.findIndex((x) => x.id === b.id) + 1 || 99));
    const light = G.lightWeeks(all).filter((w) => w > weekStart(today));
    const lines = describe(st.routine, applyEdits(st.routine, edits(), coachArgs(st, today)), (x) => exName(st, x));
    const r = c.none ? howClose(st, g, today) : null;
    const build = c.none ? edits().find((e) => e.type === 'first' || e.type === 'add' || e.type === 'reps')?.exId || r?.lift : null;
    const twice = build && applyEdits(st.routine, edits(), coachArgs(st, today)).sessions.filter((d) => d.exercises.some((e) => e.exId === build)).length > 1;
    changes.replaceChildren(...(c.none ? [h('h3', 'How you\'ll get there'), h('ol.steps-list', [
      `Your plan puts ${build ? exName(st, build).toLowerCase() : 'a lift for the same muscles'} first${twice ? ', in two workouts' : ''}. Everything else you do for those muscles counts too.`,
      r?.set ? buildingText(st, r) : r?.weight && build && isAssisted(build) ? `The first time, pick enough help for 6 to 10 good reps. At about ${helpText(helpLeft(r.weight, u), u)}, your workout asks you to try a full ${lift()}.` : r?.need && r.have ? `From about ${near(r.need, u)} for one rep, your workout asks you to try a full ${lift()}. You're at about ${near(r.have, u)}.`
        : `When your lifts have moved up enough, your workout asks you to try a full ${lift()}.${r && !r.weight && r.lift ? ' Add your weight with Check in for a better guess.' : ''}`,
      `After your first, Home offers to add small sets of ${exNames(st, g.exId).toLowerCase()}${g.target > 1 ? `, building up to ${g.target}` : ''}.`].map((t) => h('li', h('span.small', t)))),
      h('h3', 'What changes in your plan')] : []), h('ul.changes', lines.map((l) => h('li', l)),
      light.length ? h('li', `Lighter week${light.length > 1 ? 's' : ''}: ${light.slice(0, 4).map((w) => fmtDate(w)).join(', ')}${light.length > 4 ? ' and on' : ''}`) : null,
      h('li', `Test day in the week of ${fmtDate(weekStart(g.by))}`)));
  };

  const draw = () => {
    const none = !isTimed(g.exId);
    const date = h('input', { type: 'date', value: g.by, min: addDays(today, 28), onchange: (e) => { g.by = e.target.value || g.by; draw(); } });
    const count = isTimed(g.exId) ? 'Seconds' : 'Reps';
    const unit = g.kind === 'reps' ? `${count.toLowerCase()} in one set` : `${weightUnit(exById(st, g.exId), u)}, for one rep`;
    const goalIn = numInput({ value: g.target ? round(g.kind === 'reps' ? g.target : fromKg(g.target, u), 1) : '', decimal: g.kind !== 'reps', label: 'Goal', onInput: (v) => { const n = parseNum(v); g.target = n && (g.kind === 'reps' ? n : toKg(n, u)); refresh(); } });
    body.replaceChildren(...[
      old ? null : h('button.nav-row.lift-pick', { type: 'button', 'aria-label': `Exercise: ${exName(st, g.exId)}. Change it`, onclick: () => exercisePicker({ title: 'A goal for', from: choices, onPick: (ex) => { g.exId = ex.id; g.target = null; pickLift(); draw(); } }) },
        exIcon(exById(st, g.exId)), h('b.grow', exName(st, g.exId)), h('span.small.accent', 'Change'), icon('chev_r', '.go')),
      known !== null ? h('p.small.muted', old ? `You started at ${nearly(g, g.start, u)}.` : `Your best now is about ${nearly(g, known, u)}${g.kind === 'reps' ? '' : ' for one rep, going by your recent sets'}.`)
        : h('div.stack.tight', h('p.small.muted', 'Nothing logged for this lately. What can you do now?'), g.kind === 'reps'
          ? field(`${count} in one set`, numInput({ value: g.start ?? '', decimal: false, label: `${count} now`, onInput: (v) => {
            g.start = parseNum(v);
            // Can't do one yet: the first one is the goal, unless they've picked another.
            if (g.start === 0 && none && !g.target) { g.target = 1; goalIn.value = '1'; }
            refresh();
          } }), none ? 'Can\'t do one yet? Put 0, and your plan builds up to it.' : null) : h('div.grid2',
          field(`Weight (${weightUnit(exById(st, g.exId), u)})`, numInput({ value: typed.kg === null ? '' : round(fromKg(typed.kg, u), 1), label: 'Weight now', onInput: (v) => { typed.kg = toKg(parseNum(v), u); g.start = epley(typed.kg, typed.reps) || null; refresh(); } })),
          field('Reps', numInput({ value: typed.reps, decimal: false, label: 'Reps now', onInput: (v) => { typed.reps = parseNum(v); g.start = epley(typed.kg, typed.reps) || null; refresh(); } })))),
      field(`Goal (${unit})`, goalIn),
      field('By', date),
      h('div.row', [8, 12, 16, 24].map((n) => { const by = addDays(weekStart(today), 7 * n + 6); return h('button.chip', { type: 'button', 'aria-pressed': String(g.by === by), onclick: () => { g.by = by; draw(); } }, `${n} weeks`); })),
      verdict,
      st.routine?.active ? h('label.check', h('input', { type: 'checkbox', checked: g.plan, onchange: (e) => { g.plan = e.target.checked; refresh(); } }), h('span', 'Make my plan work towards it')) : null,
      changes,
      h('div.sheet-foot', save),
      old ? h('button.link-btn.bad', { type: 'button', onclick: () => { close(); finishGoal(old); } }, 'End this goal') : null,
    ].filter(Boolean));
    refresh();
  };
  save.addEventListener('click', () => {
    if (!checked().ok) return;
    close();
    const undo = saveGoals((gs) => (old ? gs.map((x) => (x.id === g.id ? { ...g } : x)) : [...gs, { ...g }]), edits());
    store.commit((s) => { delete s.targets[`lift:${g.exId}:${g.kind === 'reps' ? 'reps' : 'e1rm'}`]; }, { silent: true });
    toast(old ? 'Goal updated' : 'Goal set', { action: 'Undo', ms: 7000, onAction: undo });
  });
  draw();
  const close = sheet(old ? goalTitle(st, old) : 'Set a goal', body);
}

/** What a goal leaves in the plan when it's over: {edits, text}. Said before it's done, and done in the same tap. */
function afterGoal(st, g) {
  const lift = exName(st, g.exId);
  const many = exNames(st, g.exId) === lift; // dips
  const edits = G.endEdits(st.routine, g, coachArgs(st, todayFn()));
  const reps = edits.find((e) => e.type === 'reps');
  const planned = g.plan && st.routine?.active && st.routine.sessions.some((d) => d.exercises.some((e) => e.exId === g.exId));
  return { edits, text: edits.some((e) => e.type === 'add') ? `${exNames(st, g.exId)} go in your plan: 4 small sets of 1 to 5.` : reps ? `${lift} ${many ? 'stay' : 'stays'} in your plan, in sets of ${rangeText(reps)} from now on.` : planned ? `${lift} ${many ? 'stay in your plan as they are' : 'stays in your plan as it is'}.` : '' };
}

/** The one way a goal ends, however it went. */
function finishGoal(g, then = null) {
  const { edits, text } = afterGoal(store.get(), g);
  const undo = saveGoals((gs) => gs.map((x) => (x.id === g.id ? { ...x, done: todayFn() } : x)), edits);
  toast(['Goal finished.', text].filter(Boolean).join(' '), { action: 'Undo', ms: 7000, onAction: undo });
  then?.();
}

/** Home, when a goal needs a decision: reached, ready to try, or out of time. */
export function goalInsight(ctx, { today, wk }) {
  const st = ctx.state;
  const u = st.settings.units;
  for (const g of G.activeGoals(st.liftGoals)) {
    if (paused(st, g, today)) continue;
    const s = goalStatus(st, g, today);
    const lift = exName(st, g.exId);
    const name = lift.toLowerCase();
    const about = `Your ${name} goal`;
    const hush = (key) => () => store.commit((x) => { x.dismissed[key] = wk; });
    if (s.state === 'reached') return { key: `done:${g.id}`, tone: 'good', always: true, about, title: `You did it: ${fmtGoal(g, g.target, u)}`, text: g.start ? `Up from ${nearly(g, g.start, u)} on ${fmtDate(g.from)}. ${afterGoal(st, g).text}` : `You started from none on ${fmtDate(g.from)}. ${afterGoal(st, g).text}`,
      acts: [{ label: 'Set the next one', run: () => finishGoal(g, () => goalSheet({ exId: g.exId })) }, { label: 'Done', run: () => finishGoal(g) }] };
    if (G.moveOn(g, st.routine, st.workouts) && st.dismissed[`move:${g.id}`] !== wk) return { key: `move:${g.id}`, tone: 'good', always: true, about, title: `You've done your first ${name}`, text: `Add ${exNames(st, g.exId).toLowerCase()} to your plan? 4 small sets of 1 to 5${G.goalEdits(st.routine, g, coachArgs(st, today)).filter((e) => e.type === 'add').length > 1 ? ', in two workouts' : ''}.`,
      acts: [{ label: 'Update my plan', run: () => { const undo = changePlan(G.goalEdits(st.routine, g, coachArgs(st, today))); toast(`Your plan has ${exNames(st, g.exId).toLowerCase()} now`, { action: 'Undo', ms: 7000, onAction: undo }); } }], no: { run: hush(`move:${g.id}`), say: 'Hidden until next week' } };
    if (s.state === 'late') {
      if (st.dismissed[`over:${g.id}`] && daysBetween(st.dismissed[`over:${g.id}`], today) < G.LATE_QUIET) continue;
      return { key: `over:${g.id}`, tone: 'warn', about, title: `The date for ${fmtGoal(g, g.target, u)} has passed`, text: s.now === 0 ? 'No full one yet, and that\'s common: the first takes the longest.' : `You got to about ${nearly(g, s.now, u)}, from ${nearly(g, g.start, u)}.`,
        acts: [{ label: 'Pick a new date', run: () => goalSheet({ id: g.id }), opens: true }, { label: 'Finish here', run: () => finishGoal(g) }],
        no: { run: () => store.commit((x) => { x.dismissed[`over:${g.id}`] = today; }), say: `Hidden for ${G.LATE_QUIET / 7} weeks` } };
    }
    if (st.dismissed[`ready:${g.id}`] === wk || takingItEasy(st, today)) continue;
    if (s.first?.ready) return { key: `ready:${g.id}`, tone: 'good', about, title: `Worth trying a ${name}`, text: readyText(st, s.first),
      acts: [{ label: 'Try it next workout', run: () => tryNext(g, wk) }, { label: 'See the goal', run: () => weeksSheet(g.id), opens: true }], no: { run: hush(`ready:${g.id}`), say: 'Hidden until next week' } };
    if (s.state === 'ready' && g.plan && !G.isTestWeek(g, wk)) return { key: `ready:${g.id}`, tone: 'good', about, title: `Ready to try ${fmtGoal(g, g.target, u)}?`, text: `Your recent sets point to about ${nearly(g, s.now, u)}.`,
      acts: [{ label: 'Test it next', run: () => { const undo = saveGoals((gs) => gs.map((x) => (x.id === g.id ? { ...x, by: testWeekEnd(st, g, wk) } : x))); toast('Test day added to your plan', { action: 'Undo', ms: 7000, onAction: undo }); } }], no: { run: hush(`ready:${g.id}`), say: 'Hidden until next week' } };
  }
  return null;
}

/** Home, when there's something closer to a first full one than what the plan leads with. What would change is seen first. */
export function closerInsight(ctx, { today }) {
  const st = ctx.state;
  for (const g of G.activeGoals(st.liftGoals)) {
    const key = `closer:${g.id}`;
    if (paused(st, g, today) || (st.dismissed[key] && daysBetween(st.dismissed[key], today) < QUIET_DAYS)) continue;
    const a = coachArgs(st, today);
    const edits = G.closerEdits(st.routine, g, a);
    if (!edits.length) continue;
    const name = exName(st, g.exId).toLowerCase();
    const to = exName(st, nearLifts(g.exId)[0]);
    const title = `Put ${to.toLowerCase()}s first?`;
    const text = `They're the closest thing to a full ${name}, and your plan leads with ${exName(st, nearLifts(g.exId)[1]).toLowerCase()}.`;
    const after = applyEdits(st.routine, edits, a);
    const no = () => store.commit((x) => { x.dismissed[key] = today; });
    const open = () => { const close = sheet(title, h('div.stack', h('p.small', text),
      h('ul.changes', describe(st.routine, after, (x) => exName(st, x)).map((l) => h('li', l)), h('li.muted', effect(minutesChange(st.routine, after, a.pace)))),
      h('p.small.muted', 'The first time, pick enough help for 6 to 10 good reps. It comes down as you get stronger.'),
      h('div.row', howBtn(st, nearLifts(g.exId)[0]), h('span.small', `How to do ${to.toLowerCase()}s`)),
      h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); const undo = changePlan(edits, (x) => answeredToday(x, today)); toast('Your plan is updated', { action: 'Undo', ms: 7000, onAction: undo }); } }, 'Change my plan'),
      h('button.btn.block', { type: 'button', onclick: () => { close(); no(); toast('OK. Your plan stays as it is.'); } }, 'No thanks'))); };
    return { key, tone: 'info', about: `Your ${name} goal`, title, text, acts: [{ label: 'See the change', run: open, opens: true }], no: { run: no, say: `Hidden for ${QUIET_DAYS / 7} weeks` } };
  }
  return null;
}

/** A workout for the same muscles goes next, and asks for a try when it starts. */
function tryNext(g, wk) {
  const st = store.get();
  const today = todayFn();
  const m = exById(st, g.exId).primary;
  const order = st.routine?.active ? upNext(st, today) : [];
  const d = order.find((x) => x.exercises.some((e) => exById(st, e.exId)?.primary === m));
  const { routine, dismissed } = clone(st);
  store.commit((s) => {
    s.dismissed[`ready:${g.id}`] = wk;
    if (d && d.id !== order[0].id) s.routine = { ...s.routine, pick: { day: d.id, date: today, at: Date.now() } };
  });
  toast(d ? `${d.name} is next, and starts with a try` : 'Your next workout for those muscles starts with a try', { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, { routine, dismissed }); }) });
}

/** Home, when a goal is heading for the wrong date: too late, or sooner than planned. */
export const headingInsight = (kind) => (ctx, { today }) => {
  const st = ctx.state;
  if (takingItEasy(st, today)) return null;
  const [key, quiet] = kind === 'late' ? ['late', G.LATE_QUIET] : ['early', G.QUIET_DAYS];
  for (const g of G.activeGoals(st.liftGoals)) {
    const said = st.dismissed[`${key}:${g.id}`];
    // Trying something already: that gets its say first.
    if (paused(st, g, today) || (said && daysBetween(said, today) < quiet) || activeTrial(st.coach)?.watch?.includes(g.exId)) continue;
    const s = goalStatus(st, g, today);
    if (s.outlook?.kind !== kind) continue;
    const r = goalOptions(g, s, coachArgs(st, today));
    if (!r?.options.length) continue;
    const o = r.outlook;
    const u = st.settings.units;
    const name = exName(st, g.exId);
    const see = () => { const close = sheet(goalTitle(st, g), h('div.stack', heading(st, g, s, today, () => close()))); };
    const [title, text] = kind === 'early' ? [`On course for ${farDate(o.eta, today)}, ${weeksText(o.weeks)} early`, `${fmtGoal(g, g.target, u)} is coming quickly. Time for more?`]
      : s.now === 0 ? [`Your first ${name.toLowerCase()} needs longer`, `Your lifts point to ${o.eta ? `around ${farDate(o.eta, today)}` : 'a good while yet'}. A later date might suit you better.`]
        : o.eta ? [`Heading for ${farDate(o.eta, today)}, ${weeksText(o.weeks)} late`, `Gaining about ${monthly(st, g, o.gain)} a month. You need ${monthly(st, g, o.need)}.`]
          : [`${name} is hardly moving`, `You're at about ${nearly(g, s.now, u)}. The plan has you at ${nearly(g, s.expected, u)} by now.`];
    return { key: `${key}:${g.id}`, tone: kind === 'late' ? 'warn' : 'good', about: `Your ${name.toLowerCase()} goal`, title, text,
      acts: [{ label: kind === 'late' ? 'Catch up' : 'See your options', run: see, opens: true }],
      no: { run: () => store.commit((x) => { x.dismissed[`${key}:${g.id}`] = today; }), say: `Hidden for ${quiet / 7} weeks` } };
  }
  return null;
};

/** Home, with no goal yet: the best one to start with. */
export function firstGoalInsight(ctx, { today }) {
  const st = ctx.state;
  const said = st.dismissed.noGoal;
  if (G.activeGoals(st.liftGoals).length || (said && daysBetween(said, today) < G.QUIET_DAYS)) return null;
  const [g] = goalIdeas(st, today);
  if (!g) return null;
  const u = st.settings.units;
  return { key: 'goal', tone: 'info', about: 'A goal for you', title: `${exName(st, g.exId)}: ${fmtGoal(g, g.target, u)} by ${fmtDate(g.by)}`,
    text: g.now === 0 ? 'Your lifts suggest you\'re close to your first.' : `You're at about ${nearly(g, g.now, u)} now, so it's realistic.`,
    acts: [{ label: 'Set this goal', run: () => goalSheet({ exId: g.exId, start: g.now === 0 ? 0 : null }), opens: true }],
    no: { run: () => store.commit((x) => { x.dismissed.noGoal = today; }), say: `Hidden for ${G.QUIET_DAYS / 7} weeks` } };
}

/** After a workout with a goal's lift in it: where that leaves the goal. */
export function goalVerdict(st, w, today) {
  const g = G.activeGoals(st.liftGoals).find((x) => w.exercises.some((e) => e.exId === x.exId && e.sets.some(isWorking)));
  if (!g || w.date !== today || paused(st, g, today)) return null;
  const s = goalStatus(st, g, today);
  const u = st.settings.units;
  const name = exName(st, g.exId);
  if (s.state === 'reached') return `${name}: you've reached your goal of ${fmtGoal(g, g.target, u)}.`;
  if (!s.now || s.now >= g.target || s.state === 'late') return null;
  // Being behind is for Home, where there's something to do about it: not for the minute after a workout.
  const state = { early: `about ${weeksText(s.outlook?.weeks)} ahead`, on: `on track for ${fmtDate(g.by)}` }[s.outlook?.kind];
  return `${name}: ${g.kind === 'reps' ? '' : 'about '}${nearly(g, s.now, u)} now, on the way to ${fmtGoal(g, g.target, u)}${state ? `, and ${state}` : ''}.`;
}

/** This week if there's time to get to that lift, else next week. */
function testWeekEnd(st, g, wk) {
  const today = todayFn();
  const i = upNext(st, today).findIndex((d) => d.exercises.some((e) => e.exId === g.exId));
  const left = i >= 0 && (i + 1) * 7 / goalFor(st.game.goals, wk) <= daysBetween(today, addDays(wk, 6)) + 1;
  return addDays(wk, left ? 6 : 13);
}
