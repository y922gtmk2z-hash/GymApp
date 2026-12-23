// This week as seven fixed days: drag a workout to a free day, or onto another to swap them. Opened from Home.
import { h, sheet, toast, dragToSlot } from '../ui.js';
import * as store from '../store.js';
import * as A from '../adapt.js';
import * as R from '../routine.js';
import { isAway } from '../away.js';
import { addDays, clone, fmtDate, today as todayFn, weekStart, weekday, WEEKDAY_SHORT } from '../util.js';
import { replanFrom } from './plan.js';
import { actIcon, bodyFig, dayGrip, icon, sessionLevels, sessionMinutes, workoutForSession } from './common.js';

export const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayName = (date) => DAY[weekday(date) - 1];
const moveCtx = (st) => ({ today: todayFn(), workouts: st.workouts, away: st.away, activeId: st.activeWorkout?.sessionId || null });
const WHY = { past: 'That day has gone.', away: 'You\'re away that day.', done: 'You\'ve already trained that day.' };
const why = (r) => (r.reason === 'late' ? `Pick a free day. ${r.other} is already there.` : WHY[r.reason] || null);

/** Move a session within its week and save it. */
function move(wk, id, date) {
  const st = store.get();
  const r = A.moveTo(st.plans[wk], id, date, moveCtx(st));
  if (r.ok) store.commit((s) => { s.plans[wk] = r.plan; });
  return r;
}

/** Whether this week's moves can be repeated every week. A week the app reworked is a one-off. */
function canKeep(st, wk, before) {
  const plan = st.plans[wk];
  if (!st.routine?.active || plan.adapted) return false;
  return R.movedSessions(before, plan).some((s) => (s.kind === 'lift' ? st.routine.sessions.some((d) => d.id === R.dayIdOf(s))
    : st.weightGoal?.cardioDays?.some((c) => c.weekday === weekday(before.sessions.find((b) => b.id === s.id).date))));
}

/** Use this week's days every week. Returns an undo. */
function keep(wk, before) {
  const st = store.get();
  const was = clone({ routine: st.routine, weightGoal: st.weightGoal, builder: st.builder, plans: st.plans });
  store.commit((s) => {
    const k = R.keepDays(s.routine, s.weightGoal?.cardioDays, before, s.plans[wk]);
    s.routine = { ...s.routine, sessions: k.routine.sessions };
    if (s.weightGoal?.cardioDays) s.weightGoal.cardioDays = k.cardioDays;
    s.builder.days = s.routine.sessions.map((d) => ({ weekday: d.weekday, profileId: d.profileId, minutes: d.minutes, startTime: d.startTime }));
  }, { silent: true });
  replanFrom(addDays(wk, 7));
  store.commit(() => {});
  return () => store.commit((s) => { Object.assign(s, was); });
}

/** Pick a day from a list: the way to move a workout without dragging. */
export function openMove(wk, id, after = null) {
  const st = store.get();
  const plan = clone(st.plans[wk]);
  const s = plan.sessions.find((x) => x.id === id);
  sheet('Move workout', (close) => h('div.stack',
    h('p.small.muted', `Move ${s.name} to another day this week.`),
    h('div', Array.from({ length: 7 }, (_, i) => {
      const date = addDays(wk, i);
      const r = A.moveTo(plan, id, date, moveCtx(st));
      const note = date === s.date ? 'Now' : r.ok ? (r.swapped ? `Swap with ${r.swapped}` : '') : r.reason === 'late' ? r.other : { past: 'Gone', away: 'Away', done: 'Done' }[r.reason];
      return h('button.list-btn', { type: 'button', disabled: !r.ok, onclick: () => {
        const did = move(wk, id, date);
        close();
        if (after) { after(did); return; }
        const text = did.swapped ? 'Swapped for this week' : 'Moved for this week';
        toast(text, canKeep(store.get(), wk, plan) ? { action: 'Every week', ms: 7000, onAction: () => { const undo = keep(wk, plan); toast('Your plan now uses these days every week', { action: 'Undo', ms: 7000, onAction: undo }); } } : {});
      } }, h('span', fmtDate(date, { weekday: true })), h('span.small.muted.right', note));
    }))));
}

/** The week, day by day. */
export function weekSheet(ctx) {
  const wk = weekStart(todayFn());
  const first = clone(store.get().plans[wk]); // to tell what has moved since it opened
  let last = null; // {text, undo, keep}
  const body = h('div.stack');
  let close = () => {};

  const moved = (before, r, date, id) => {
    if (!r.ok) { const m = why(r); if (m) toast(m); return false; }
    const s = r.plan.sessions.find((x) => x.id === id);
    const st = store.get();
    last = { text: r.swapped ? `${s.name} and ${r.swapped} swapped.` : `${s.name} moved to ${dayName(date)}.`, keep: canKeep(st, wk, first), undo: () => store.commit((x) => { x.plans[wk] = before; }) };
    draw();
    return true;
  };
  const go = (id, date) => { const before = clone(store.get().plans[wk]); return moved(before, move(wk, id, date), date, id); };

  const card = (st, s, today) => {
    const done = workoutForSession(st, s.id);
    const running = st.activeWorkout?.sessionId === s.id;
    const cardio = s.kind === 'cardio';
    const late = !done && s.date < today;
    const pic = cardio ? actIcon(s.cardio[0].activityId, '.sm') : bodyFig(sessionLevels(st, s), '.tiny-fig');
    const text = h('span.grow', h('b.block', s.name), h('span.small.block', { class: done ? 'good' : late ? 'warn' : 'muted' }, done ? 'Done' : running ? 'In progress' : late ? 'Missed' : [s.startTime, `${cardio ? s.minutes : sessionMinutes(s)} min`].filter(Boolean).join(' · ')));
    if (done || running) return h('div.slot-item.fixed', pic, text, done ? icon('check', '.good') : null);
    const step = (d) => {
      for (let x = addDays(s.date, d); x >= wk && x <= addDays(wk, 6); x = addDays(x, d)) {
        if (A.moveTo(store.get().plans[wk], s.id, x, moveCtx(store.get())).ok) { go(s.id, x); body.querySelector(`[data-id="${s.id}"] .grip`)?.focus(); return; }
      }
    };
    return h('div.slot-item', { 'data-id': s.id }, dayGrip(s.name, dayName(s.date), step),
      h('button.slot-main', { type: 'button', 'aria-label': `${s.name}, ${dayName(s.date)}. Choose another day`, onclick: () => { const before = clone(store.get().plans[wk]); openMove(wk, s.id, (r) => moved(before, r, r.plan?.sessions.find((x) => x.id === s.id).date, s.id)); } }, pic, text));
  };

  function draw() {
    const st = store.get();
    const today = todayFn();
    const plan = st.plans[wk];
    const c = moveCtx(st);
    const list = h('div.slots', { role: 'list' }, Array.from({ length: 7 }, (_, i) => {
      const date = addDays(wk, i);
      const on = plan.sessions.filter((s) => s.date === date && !s.skipped);
      const extra = st.workouts.filter((w) => w.date === date && !on.some((s) => s.id === w.sessionId));
      const empty = isAway(st.away, date) ? 'Away' : plan.sessions.some((s) => s.date === date) ? 'Skipped' : 'Rest';
      return h('div.slot', { role: 'listitem', class: [date === today ? 'today' : '', A.dayLock(plan, date, c) ? 'locked' : ''].join(' ') },
        h('div.slot-day', h('span', WEEKDAY_SHORT[i]), h('b.num', String(Number(date.slice(8))))),
        h('div.slot-body', on.map((s) => card(st, s, today)), extra.map((w) => h('div.slot-item.fixed', h('span.grow', h('b.block', w.name), h('span.small.good.block', 'Done')), icon('check', '.good'))),
          on.length || extra.length ? null : h('div.slot-rest', empty)));
    }));
    dragToSlot(list, (item, i) => go(item.dataset.id, addDays(wk, i)));
    const lifts = plan.sessions.filter((s) => s.kind === 'lift' && !s.skipped).map((s) => ({ weekday: weekday(s.date), muscles: s.muscles || [] }));
    body.replaceChildren(
      h('p.small.muted', 'Drag a workout to another day, or onto another workout to swap them.'),
      list,
      // Always the same height, so the days don't jump after a drop.
      h('div.slots-foot',
        h('div', { role: 'status' }, last ? h('p.small', h('b', last.text), ` ${last.kept ? 'Your plan now uses these days every week.' : 'This week only.'}`) : null),
        last ? h('div.row.nowrap.even',
          h('button.btn', { type: 'button', onclick: () => { last.undo(); last = null; draw(); } }, 'Undo'),
          last.keep && !last.kept ? h('button.btn', { type: 'button', onclick: () => { const undo = keep(wk, first); last = { ...last, kept: true, undo }; draw(); } }, 'Every week') : null)
          : h('button.btn.block', { type: 'button', onclick: () => { close(); ctx.navigate('plan'); } }, 'See the full plan')),
      ...R.inARow(lifts).map((n) => h('p.small.muted', n)));
  }
  draw();
  close = sheet('This week', body);
}
