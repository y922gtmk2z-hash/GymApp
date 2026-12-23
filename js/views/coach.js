// Suggested changes to the plan: the card on Home and Plan. The rules are in ../coach.js.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import * as C from '../coach.js';
import { setGoal } from '../game.js';
import { today as todayFn, weekStart, addDays, clone } from '../util.js';
import { exName, icon, planCtx } from './common.js';
import { rebuildWeek, replanFrom } from './plan.js';

/** Everything the rules need. */
export const coachArgs = (st, today) => ({ ...planCtx(st), st, today, name: (id) => exName(st, id) });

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
  const pick = (o) => {
    after();
    const undo = changePlan(o.edits || [], (x) => { say('yes')(x); if (o.goal) x.liftGoals = x.liftGoals.map((g) => (g.id === o.goal.id ? { ...g, ...o.goal } : g)); });
    toast('Your plan is updated', { action: 'Undo', ms: 7000, onAction: undo });
  };
  const [main, ...rest] = s.options;
  return [
    h('p.small', s.evidence),
    main.lines?.length ? h('ul.changes', main.lines.map((l) => h('li', l)), main.edits ? h('li.muted', effect(main.minutes)) : null) : null,
    h('button.btn.primary.block.big', { type: 'button', onclick: () => pick(main) }, main.label),
    h('div.row.even', rest.map((o) => h('button.btn', { type: 'button', onclick: () => pick(o) }, o.label)),
      h('button.btn', { type: 'button', onclick: () => { after(); store.commit(say('no')); toast('OK. Your plan stays as it is.'); } }, 'No thanks'))];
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
