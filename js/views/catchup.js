// When the week hasn't gone to plan: one clear suggestion, one tap to accept.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import * as A from '../adapt.js';
import { today as todayFn, weekStart, weekday, addDays, clone } from '../util.js';
import { isAway } from '../away.js';
import { bodyFig, exById, icon, muscleText, planCtx, sessionLevels, sessionLines } from './common.js';

const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayOf = (date, today) => (date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : DAY[weekday(date) - 1]);
const lower = (s) => s[0].toLowerCase() + s.slice(1);

function suggestion() {
  const st = store.get();
  const today = todayFn();
  const plan = st.plans[weekStart(today)];
  if (!plan || !st.routine || st.activeWorkout) return null;
  const p = A.propose({ ...planCtx(st), goal: plan.goal, plan, workouts: st.workouts, today, exMuscle: (id) => exById(st, id)?.primary || null });
  const here = (d) => !isAway(st.away, d);
  if (p) return { p: { ...p, days: p.days.filter(here) } };
  const c = A.missedCardio({ plan, workouts: st.workouts, today });
  const days = c?.days.filter(here) || [];
  return days.length ? { c: { ...c, days } } : null;
}

export const hasCatchUp = () => !!suggestion();

/** Change this week's plan, with a way back. */
function change(fn, message) {
  const wk = weekStart(todayFn());
  const before = clone(store.get().plans[wk]);
  store.commit((s) => { s.plans[wk] = fn(s.plans[wk], s); });
  toast(message, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.plans[wk] = before; }) });
}

function wording(p, today) {
  const many = p.missed.length > 1;
  const m = p.missed[0];
  if (m) {
    const title = many ? `${p.missed.length} workouts didn't happen` : m.date === today ? `Skipping ${lower(m.name)}` : m.date > today ? `Skipping ${DAY[weekday(m.date) - 1]}'s ${lower(m.name)}` : `${DAY[weekday(m.date) - 1]}'s ${lower(m.name)} didn't happen`;
    const text = p.changes.length ? (p.lost.length ? 'No problem. This covers as much as your week has room for.' : 'No problem. Here\'s how to still cover everything this week.')
      : p.atRisk.length ? (p.days.length ? 'No problem. Pick another day for it.' : `There's no room left this week, so ${lower(muscleText(p.atRisk, 10))} will go first next week.`)
        : 'No problem. Your other days still cover every muscle, or pick another day for it.';
    return [title, text];
  }
  if (p.short.length) return [`${dayOf(p.short[0].session.date, today) === 'Today' ? 'Today\'s' : `${DAY[weekday(p.short[0].session.date) - 1]}'s`} workout ended early`,
    p.changes.length ? `Here's where the rest can go: ${lower(muscleText(p.short.flatMap((x) => x.muscles), 10))}.` : `${muscleText(p.atRisk, 10)} will go first next week.`];
  return [`You've already trained ${lower(muscleText(p.eased, 10))}`, 'So the rest of your week can make room for something else.'];
}

function changeRow(st, c, today) {
  const what = c.sameMuscles ? h('b', c.after, h('span.small.muted', c.more ? ' + a few extra sets' : ' (lighter)')) : h('span', h('span.was', c.before), h('b', c.after));
  return h('button.swap-row', { type: 'button', 'aria-label': `${dayOf(c.date, today)}: ${c.sameMuscles ? c.after : `${c.before} becomes ${c.after}`}. See exercises`, onclick: () => sheet(`${dayOf(c.date, today)}: ${c.after}`, h('div.stack.tight', sessionLines(st, c.session))) },
    bodyFig(sessionLevels(st, c.session), '.small-fig'), h('span.grow', h('span.small.muted', dayOf(c.date, today)), what), icon('chev_r', '.go'));
}

function content(st, s, today, after) {
  if (s.c) {
    const c = s.c;
    return [`${DAY[weekday(c.session.date) - 1]}'s cardio didn't happen`, h('p.small', `Fit your ${c.session.minutes} minutes in on another day?`),
      h('div.row', c.days.map((d) => h('button.chip', { type: 'button', onclick: () => { change((p) => A.moveMissed(p, c.session.id, d), `Cardio moved to ${lower(dayOf(d, today))}`); after(); } }, dayOf(d, today)))),
      h('button.link-btn', { type: 'button', onclick: () => { change((p) => ({ ...p, sessions: p.sessions.map((x) => (x.id === c.session.id ? { ...x, settled: true } : x)) }), 'Leaving your week as it is'); after(); } }, 'Leave it')];
  }
  const { p } = s;
  const [title, text] = wording(p, today);
  const move = (d) => {
    change((plan, x) => {
      const wd = weekday(d);
      // Remember days used for catching up, and suggest them first next time.
      if (!x.routine.sessions.some((r) => r.weekday === wd)) x.routine.spare = [...new Set([...(x.routine.spare || []), wd])];
      return A.moveMissed(plan, p.moveId, d);
    }, `Moved to ${lower(dayOf(d, today))}`);
    after();
  };
  const accept = () => { change((plan) => A.applyProposal(plan, p), 'Your week is updated'); after(); };
  const leave = () => { change((plan) => A.leaveWeek(plan, p), p.changes.length || p.days.length ? 'Leaving your week as it is' : 'Noted for next week'); after(); };
  const spare = p.days.find((d) => st.routine.spare?.includes(weekday(d)));
  const name = p.missed.length > 1 ? `${DAY[weekday(p.missed[0].date) - 1]}'s workout` : 'it';
  const only = p.changes.length ? 'Update my week' : null;
  return [title, h('p.small', text),
    p.changes.length ? h('div.stack.tight', p.changes.map((c) => changeRow(st, c, today))) : null,
    p.changes.length && p.lost.length ? h('p.small.muted', `No room for ${lower(muscleText(p.lost, 10))}. ${p.lost.length > 1 ? 'They\'ll' : 'It\'ll'} go first next week.`) : null,
    spare ? h('button.btn.primary.block.big', { type: 'button', onclick: () => move(spare) }, `Do ${name} ${lower(dayOf(spare, today))}`) : null,
    only ? h('button.btn.block.big' + (spare ? '' : '.primary'), { type: 'button', onclick: accept }, only) : null,
    p.days.length ? h('div.stack.tight', h('div.small.muted', only || spare ? `Or do ${name} on another day` : `Do ${name} on`),
      h('div.chip-scroll', p.days.filter((d) => d !== spare).map((d) => h('button.chip', { type: 'button', onclick: () => move(d) }, dayOf(d, today))))) : null,
    h('button.link-btn', { type: 'button', onclick: leave }, p.changes.length || p.days.length ? 'Leave my week as it is' : 'OK')];
}

/** Card for Home and Plan, or null when the week is on track. */
export function catchUpCard() {
  const s = suggestion();
  if (!s) return null;
  const [title, ...kids] = content(store.get(), s, todayFn(), () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  return h('section.card.catchup', { 'aria-label': 'Suggested change' }, h('div.row.nowrap', icon('swap'), h('h2', title)), kids);
}

/** The same suggestion straight after skipping a session. */
export function catchUpSheet() {
  const s = suggestion();
  if (!s) return;
  const [title, ...kids] = content(store.get(), s, todayFn(), () => close());
  const close = sheet(title, h('div.stack', kids));
}
