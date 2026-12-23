// Suggested changes to the plan: the card on Home and Plan. The rules are in ../coach.js.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import * as C from '../coach.js';
import { setGoal } from '../streak.js';
import * as T from '../trends.js';
import { applyDeload } from '../engine.js';
import { fmtWeight } from '../units.js';
import { today as todayFn, weekStart, addDays, clone, fmtDate, uid } from '../util.js';
import { exName, icon, planCtx } from './common.js';
import { rebuildWeek, replanFrom } from './plan.js';

/** Everything the rules need. */
export const coachArgs = (st, today) => ({ ...planCtx(st), st, today, name: (id) => exName(st, id) });

const lower = (s) => s[0].toLowerCase() + s.slice(1);
const snapshot = (s) => clone({ routine: s.routine, plans: s.plans, coach: s.coach, game: s.game, liftGoals: s.liftGoals, lastDeloadWeek: s.lastDeloadWeek });

/** Change the weekly plan and every week still to come. This week keeps any changes made to it by hand. */
export function changePlan(edits, more = () => {}) {
  const before = snapshot(store.get());
  const wk = weekStart(todayFn());
  store.commit((s) => {
    if (!edits.length) { more(s); return; }
    const n = s.routine.sessions.length;
    s.routine = { ...s.routine, ...C.applyEdits(s.routine, edits, coachArgs(s, todayFn())) };
    s.builder.days = s.routine.sessions.map((d) => ({ weekday: d.weekday, profileId: d.profileId, minutes: d.minutes, startTime: d.startTime }));
    if (s.routine.sessions.length !== n && !s.game.custom) s.game.goals = setGoal(s.game.goals, wk, s.routine.sessions.length);
    more(s);
  }, { silent: true });
  const p = store.get().plans[wk];
  if (p && !p.edited && !p.adapted) rebuildWeek(wk, { fresh: true, silent: true });
  replanFrom(addDays(wk, 7));
  store.commit(() => {});
  return () => store.commit((s) => { Object.assign(s, before); });
}

const effect = (m) => (Math.abs(m) < 2 ? 'Takes about the same time.' : `About ${Math.abs(m)} minutes ${m > 0 ? 'longer' : 'shorter'} a week.`);

/** What a suggestion says and offers. after() runs once it's answered. */
function body(s, today, after = () => {}) {
  const say = (answer) => (x) => { x.coach = C.answered(x.coach, s.key, answer, today); };
  const pick = (o, trial = 0) => {
    after();
    if (o.light) {
      const undo = makeLighter(o.light, say('yes'));
      toast('Next week will be lighter', { action: 'Undo', ms: 7000, onAction: undo });
      return;
    }
    const st = store.get();
    const t = trial && { id: uid(), key: s.key, title: s.title, since: today, weeks: trial, undo: C.undoEdits(st.routine, o.edits), watch: s.watch, before: T.baseline(s.watch, st.workouts, today), lines: o.lines };
    const undo = changePlan(o.edits || [], (x) => {
      say(trial ? 'trial' : 'yes')(x);
      if (t) x.coach.trials = [...x.coach.trials, t];
      if (o.goal) x.liftGoals = x.liftGoals.map((g) => (g.id === o.goal.id ? { ...g, ...o.goal } : g));
    });
    toast(trial ? `Trying it for ${trial} weeks. You'll see if it worked.` : 'Your plan is updated', { action: 'Undo', ms: 7000, onAction: undo });
  };
  const [main, ...rest] = s.options;
  return [
    h('p.small', s.evidence),
    main.lines?.length ? h('ul.changes', main.lines.map((l) => h('li', l)), main.edits ? h('li.muted', effect(main.minutes)) : null) : null,
    s.trial ? h('button.btn.primary.block.big', { type: 'button', onclick: () => pick(main, s.trial) }, `Try it for ${s.trial} weeks`) : null,
    h(s.trial ? 'button.btn.block' : 'button.btn.primary.block.big', { type: 'button', onclick: () => pick(main) }, main.label),
    h('div.row.even', rest.map((o) => h('button.btn', { type: 'button', onclick: () => pick(o) }, o.label)),
      h('button.btn', { type: 'button', onclick: () => { after(); store.commit(say('no')); toast('OK. Your plan stays as it is.'); } }, 'No thanks'))];
}

function makeLighter(wk, more) {
  const before = snapshot(store.get());
  store.commit((s) => { more(s); s.lastDeloadWeek = wk; if (s.plans[wk] && !s.plans[wk].deload) s.plans[wk] = applyDeload(s.plans[wk]); });
  return () => store.commit((s) => { Object.assign(s, before); });
}

/** One suggestion with its evidence, for the Plan page. Null when there's nothing worth saying. */
export function coachCard(ctx, { today }) {
  const s = C.suggest(coachArgs(ctx.state, today));
  if (!s) return null;
  return h('section.card.catchup', { 'aria-label': 'Suggested change to your plan' }, h('div.row.nowrap', icon('bolt'), h('h2', s.title)), body(s, today));
}

/** The same on Home, kept short: the details open in a sheet. */
export function coachBanner(ctx, { today }) {
  const s = C.suggest(coachArgs(ctx.state, today));
  if (!s) return null;
  return h('div.banner.info', { role: 'region', 'aria-label': 'Suggested change to your plan' },
    h('strong', s.title), h('span.small', s.evidence),
    h('div.row', h('button.btn.small', { type: 'button', onclick: () => { const close = sheet(s.title, h('div.stack', body(s, today, () => close()))); } }, 'See what would change')));
}

// ---------- Trials ----------

const endTrial = (id, done) => (s) => { s.coach.trials = s.coach.trials.map((t) => (t.id === id ? { ...t, done, ended: todayFn() } : t)); };

function goBack(t, msg = 'Your plan is back as it was') {
  const undo = changePlan(t.undo, endTrial(t.id, 'undone'));
  toast(msg, { action: 'Undo', ms: 7000, onAction: undo });
}

/** Home, once a trial has had long enough: what happened, then keep it or go back. */
export function trialBanner(ctx, { today }) {
  const st = ctx.state;
  const t = T.activeTrial(st.coach);
  if (!t || today < T.trialEnds(t, st.away)) return null;
  const r = T.trialResult(t, st.workouts, today);
  const u = st.settings.units;
  const loaded = (l) => l.to > 25;
  const line = (l) => `${exName(st, l.exId)}: ${loaded(l) ? `${fmtWeight(l.from, u)} to ${fmtWeight(l.to, u)} est. max` : `${Math.round(l.from)} to ${Math.round(l.to)}`} (${l.pct >= 0 ? '+' : '−'}${Math.abs(Math.round(l.pct * 10) / 10)}%).`;
  const keep = () => { store.commit(endTrial(t.id, 'kept')); toast('Kept. It\'s part of your plan now.'); };
  const btn = (label, onclick, main) => h('button.btn.small' + (main ? '.primary' : ''), { type: 'button', onclick }, label);
  const name = t.title.replace(/\?$/, '');
  if (!r.enough) {
    return h('div.banner.info', { role: 'region', 'aria-label': 'Trial finished' }, h('strong', 'Too soon to tell'),
      h('span.small', `You tried “${lower(name)}”, but haven't done it often enough to see a difference.`),
      h('div.row', btn('2 more weeks', () => store.commit((s) => { s.coach.trials = s.coach.trials.map((x) => (x.id === t.id ? { ...x, weeks: x.weeks + 2 } : x)); }), true), btn('Keep it', keep), btn('Go back', () => goBack(t))));
  }
  return h('div.banner.' + (r.worked ? 'good' : 'info'), { role: 'region', 'aria-label': 'Trial finished' },
    h('strong', r.worked ? 'It looks like it worked' : 'Not much difference'),
    h('span.small', `${t.weeks} weeks of “${lower(name)}”. ${r.lifts.slice(0, 2).map(line).join(' ')}${r.worked ? '' : ' You could go back to how it was.'}`),
    h('div.row', r.worked ? [btn('Keep it', keep, true), btn('Go back', () => goBack(t))] : [btn('Go back', () => goBack(t), true), btn('Keep it anyway', keep)]));
}

/** On the Plan page while a trial runs. */
export function trialNote(st) {
  const t = T.activeTrial(st.coach);
  if (!t) return null;
  return h('div.banner.info', { role: 'region', 'aria-label': 'Trial running' }, h('strong', `Trying until ${fmtDate(T.trialEnds(t, st.away))}`),
    h('span.small', `${(t.lines || []).join('. ')}.`), h('div.row', h('button.btn.small', { type: 'button', onclick: () => goBack(t, 'Trial stopped. Your plan is back as it was.') }, 'Stop now')));
}
