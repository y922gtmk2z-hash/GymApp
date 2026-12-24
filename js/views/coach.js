// Suggested changes to the plan: the card on Home and Plan. The rules are in ../coach.js.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import * as C from '../coach.js';
import { setGoal } from '../streak.js';
import * as T from '../trends.js';
import { fmtWeight } from '../units.js';
import { today as todayFn, weekStart, clone, fmtDate, uid } from '../util.js';
import { exName, howBtn, icon, planCtx } from './common.js';
import { setRest } from '../routine.js';
import { answeredToday } from './insight.js';

/** Everything the rules need. */
export const coachArgs = (st, today) => ({ ...planCtx(st), st, today, name: (id) => exName(st, id) });

const lower = (s) => s[0].toLowerCase() + s.slice(1);
const snapshot = (s) => clone({ routine: s.routine, coach: s.coach, game: s.game, liftGoals: s.liftGoals, lastDeloadWeek: s.lastDeloadWeek, dismissed: s.dismissed });

/** Change the plan. Everything still to come follows, except a workout changed by hand for next time. Returns an undo. */
export function changePlan(edits, more = () => {}) {
  const before = snapshot(store.get());
  store.commit((s) => {
    if (edits.length) s.routine = C.applyEdits(s.routine, edits, coachArgs(s, todayFn()));
    more(s);
  });
  return () => store.commit((s) => { Object.assign(s, before); });
}

const effect = (m) => (Math.abs(m) < 2 ? 'Takes about the same time.' : `About ${Math.abs(m)} minutes ${m > 0 ? 'longer' : 'shorter'} over all your workouts.`);

/** A change being tried for a while: what undoes it, and what to compare. */
export const newTrial = (o, { key, title, weeks, watch }, today) => {
  const st = store.get();
  return { id: uid(), key, title, since: today, weeks, undo: C.undoEdits(st.routine, o.edits, coachArgs(st, today)), watch, before: T.baseline(watch, st.workouts, today), lines: o.lines };
};
export const TRYING = (weeks) => `Trying it for ${weeks} weeks. You'll see if it worked.`;

const say = (s, answer, today) => (x) => { x.coach = C.answered(x.coach, s.key, answer, today); answeredToday(x, today); };

/** Do what a suggestion offers, for good or as a trial. */
function choose(s, o, today, trial = 0) {
  if (o.light) {
    const undo = makeLighter(o.light, say(s, 'yes', today));
    toast('Next week will be lighter', { action: 'Undo', ms: 7000, onAction: undo });
    return;
  }
  if (o.rest) {
    const was = clone((({ settings, plans }) => ({ settings, plans }))(store.get()));
    const undo = changePlan([], (x) => { say(s, 'yes', today)(x); for (const exId of o.rest.exIds) Object.assign(x, setRest(x, o.rest.sec, { exId })); });
    toast(`${o.rest.sec} sec rests from your next workout`, { action: 'Undo', ms: 7000, onAction: () => { undo(); store.commit((x) => { Object.assign(x, was); }); } });
    return;
  }
  const t = trial ? newTrial(o, { ...s, weeks: trial }, today) : null;
  const undo = changePlan(o.edits || [], (x) => {
    say(s, trial ? 'trial' : 'yes', today)(x);
    if (t) x.coach.trials = [...x.coach.trials, t];
    if (o.aim) x.game.goals = setGoal(x.game.goals, weekStart(today), o.aim);
  });
  toast(trial ? TRYING(trial) : o.aim ? `Your weekly goal is ${o.aim}` : 'Your plan is updated', { action: 'Undo', ms: 7000, onAction: undo });
}

/** What a suggestion says and offers. after() runs once it's answered. */
function body(s, today, after = () => {}) {
  const pick = (o, trial = 0) => { after(); choose(s, o, today, trial); };
  const [main, ...rest] = s.options;
  return [
    h('p.small', s.evidence),
    main.lines?.length ? h('ul.changes', main.lines.map((l) => h('li', l)), main.edits ? h('li.muted', effect(main.minutes)) : null) : null,
    s.how ? h('div.row', howBtn(store.get(), s.how), h('span.small', `How to do ${lower(exName(store.get(), s.how))}`)) : null,
    s.trial ? h('button.btn.primary.block.big', { type: 'button', onclick: () => pick(main, s.trial) }, `Try it for ${s.trial} weeks`) : null,
    h(s.trial ? 'button.btn.block' : 'button.btn.primary.block.big', { type: 'button', onclick: () => pick(main) }, main.label),
    h('div.row.even', rest.map((o) => h('button.btn', { type: 'button', onclick: () => pick(o) }, o.label)),
      h('button.btn', { type: 'button', onclick: () => { after(); store.commit(say(s, 'no', today)); toast('OK. Your plan stays as it is.'); } }, 'No thanks'))];
}

function makeLighter(wk, more) {
  const before = snapshot(store.get());
  store.commit((s) => { more(s); s.lastDeloadWeek = wk; });
  return () => store.commit((s) => { Object.assign(s, before); });
}

/** One suggestion with its evidence, for the Plan page. Null when there's nothing worth saying. */
export function coachCard(ctx, { today }) {
  const s = C.suggest(coachArgs(ctx.state, today));
  if (!s) return null;
  return h('section.card.catchup', { 'aria-label': 'Suggested change to your plan', 'data-kind': s.kind }, h('div.row.nowrap', icon('bolt'), h('h2', s.title)), body(s, today));
}

const ABOUT = { recover: 'Recovery', aim: 'Your week', time: 'Your week', swap: 'Your plan', rest: 'Your rests', order: 'Your plan', more: 'Your progress', gap: 'Your last 4 weeks' };

/** The same on Home. One tap when the button says it all, otherwise it opens to show what would change. */
export function coachInsight(ctx, { today }, rules) {
  const s = C.suggest(coachArgs(ctx.state, today), rules);
  if (!s) return null;
  const open = () => { const close = sheet(s.title, h('div.stack', body(s, today, () => close()))); };
  return { key: s.key, tone: s.kind === 'recover' ? 'warn' : 'info', about: ABOUT[s.kind] || 'Your plan', title: s.title, text: s.evidence,
    acts: [s.act ? { label: s.act, run: () => choose(s, s.options[0], today, s.trial) } : { label: 'See the change', run: open, opens: true }],
    no: { run: () => store.commit(say(s, 'no', today)), say: `Hidden for ${C.QUIET_DAYS / 7} weeks` } };
}

// ---------- Trials ----------

const endTrial = (id, done) => (s) => { s.coach.trials = s.coach.trials.map((t) => (t.id === id ? { ...t, done, ended: todayFn() } : t)); };

function goBack(t, msg = 'Your plan is back as it was') {
  const undo = changePlan(t.undo, endTrial(t.id, 'undone'));
  toast(msg, { action: 'Undo', ms: 7000, onAction: undo });
}

/** Home, once a trial has had long enough: what happened, then keep it or go back. */
export function trialInsight(ctx, { today }) {
  const st = ctx.state;
  const t = T.activeTrial(st.coach);
  if (!t || today < T.trialEnds(t, st.away)) return null;
  const r = T.trialResult(t, st.workouts, today);
  const u = st.settings.units;
  const loaded = (l) => l.to > 25;
  const line = (l) => `${exName(st, l.exId)}: ${loaded(l) ? `${fmtWeight(l.from, u)} to ${fmtWeight(l.to, u)} for one rep` : `${Math.round(l.from)} to ${Math.round(l.to)}`}.`;
  const keep = () => { store.commit(endTrial(t.id, 'kept')); toast('Kept. It\'s part of your plan now.'); };
  const name = lower(t.title.replace(/\?$/, ''));
  const back = { label: 'Go back', run: () => goBack(t) };
  const about = `You tried: ${name}`;
  if (!r.enough) return { key: 'trial', tone: 'info', about, title: 'Too soon to tell', text: 'You haven\'t done it often enough to see a difference.',
    acts: [{ label: '2 more weeks', run: () => store.commit((s) => { s.coach.trials = s.coach.trials.map((x) => (x.id === t.id ? { ...x, weeks: x.weeks + 2 } : x)); }) }, { label: 'Keep it', run: keep }, back], no: {} };
  return { key: 'trial', tone: r.worked ? 'good' : 'info', about, title: r.worked ? 'It looks like it worked' : 'Not much difference',
    text: `After ${t.weeks} weeks: ${r.lifts.slice(0, 2).map(line).join(' ')}`,
    acts: r.worked ? [{ label: 'Keep it', run: keep }, back] : [back, { label: 'Keep it anyway', run: keep }] };
}

/** On the Plan page while a trial runs. */
export function trialNote(st) {
  const t = T.activeTrial(st.coach);
  if (!t) return null;
  return h('div.banner.info', { role: 'region', 'aria-label': 'Trial running' }, h('strong', `Trying until ${fmtDate(T.trialEnds(t, st.away))}`),
    h('span.small', `${(t.lines || []).join('. ')}.`), h('div.row', h('button.btn.small', { type: 'button', onclick: () => goBack(t, 'Trial stopped. Your plan is back as it was.') }, 'Stop now')));
}
