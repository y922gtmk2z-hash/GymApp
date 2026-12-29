// Workouts tab: My plan (#/plan), the workouts done regularly in the order they come round, and My workouts (#/plan/mine), all of them. Also editing one for next time only, and the plan's goal. Setting up and changing the plan itself is in setup.js.
import { h, segmented, sheet, toast, empty, dragToReorder } from '../ui.js';
import * as E from '../engine.js';
import { MUSCLES, MUSCLE_LABEL } from '../data.js';
import { addDays, daysBetween, today as todayFn, weekStart, clone } from '../util.js';
import * as store from '../store.js';
import * as R from '../routine.js';
import * as Rot from '../rotation.js';
import { activeGoals } from '../goals.js';
import { goalFor, setGoal } from '../streak.js';
import { moveToPlace } from '../place.js';
import { exerciseListEditor, musclePick } from './edit.js';
import { mostOf } from '../schedule.js';
import { STYLES, addSheet, setupWizard } from './setup.js';
import { coachCard, trialNote } from './coach.js';
import { awayNext, awayRow, openAway } from './away.js';
import { balanceCard, topUpRow } from './balance.js';
import { editAny, mineSection, named } from './mine.js';
import { perWeek, plannedSets } from '../balance.js';
import { exName, profileOf, sessionMinutes, icon, bodyFig, sessionLevels, muscleText, planCtx, volRow, dragGrip, agoText, library } from './common.js';

export function render(root, ctx) {
  const st = ctx.state;
  const today = todayFn();
  ctx.setTitle('Workouts');
  const mine = ctx.params[0] === 'mine';
  root.append(h('div.plan-which', segmented({ label: 'Workouts', value: mine, options: [{ value: true, label: 'My workouts' }, { value: false, label: 'My plan' }], onChange: (v) => ctx.navigate(v ? 'plan/mine' : 'plan') })));
  if (mine) { root.append(mineSection(st)); return; }
  const plan = ensurePlan();
  if (!plan) {
    root.append(h('div.card', empty('No plan yet', 'Your plan is the workouts you do regularly, in order, with rest days. The app can build it, or you can choose what goes in.',
      h('div.stack.tight', h('button.btn.primary.block.big', { type: 'button', onclick: () => setupWizard() }, icon('spark'), 'Build it all for me'), h('button.btn.block.big', { type: 'button', onclick: addSheet }, 'Choose the workouts myself')))));
    return;
  }
  const stack = h('div.stack');
  root.append(stack);
  // One thing at a time: what's wrong with the plan comes before ideas for it.
  const check = balanceCard(st, today);
  const coach = check || st.dismissed.balance === today ? null : coachCard(ctx, { today });
  stack.append(...[check || coach, trialNote(st), blockNote(st, today),
    plan.deload ? h('div.note', icon('moon'), h('span', h('b', 'Lighter week. '), plan.forGoal ? 'Fewer sets and lower weights, so your goal lift can climb after it.' : 'Fewer sets and lower weights, to recover.')) : null].filter(Boolean));

  stack.append(h('p.small.muted', 'The top one is next, then it repeats. Drag to reorder, tap to change.'), queue(st, today),
    h('button.btn.block', { type: 'button', 'aria-label': 'Add to my plan', onclick: addSheet }, icon('plus'), 'Add'));
  const fits = check || coach?.dataset.kind === 'aim' ? null : goalFits(st, today); // it's already being asked about
  if (fits) stack.append(fits);
  stack.append(volumeCard(st, today, !check), moreRow(today));
}

/** More days a week asked for than the rest days leave room for: say so, with one tap to put it right. */
function goalFits(st, today) {
  const wk = weekStart(today);
  const goal = goalFor(st.game.goals, wk);
  const most = mostOf(st.routine);
  if (goal <= most) return null;
  return h('div.note', icon('target'), h('span.grow', `This fits ${most} day${most > 1 ? 's' : ''} a week. Your goal is ${goal}.`),
    h('button.btn.small', { type: 'button', onclick: () => {
      const { goals } = clone(st.game);
      store.commit((s) => { s.game.goals = setGoal(s.game.goals, wk, most); });
      toast(`Weekly goal is now ${most}`, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.game.goals = goals; }) });
    } }, `Aim for ${most}`));
}

/** The schedule, next card first. Drag or use the arrow keys to change the order. */
function queue(st, today) {
  const last = Rot.lastDone(st);
  const open = Rot.openSessions(st.plans[weekStart(today)], st.workouts);
  const { had } = Rot.whereIn(st, today);
  const cards = Rot.cardsNow(st, today);
  const n = cards.length;
  const now = () => ({ date: today, at: Date.now() });
  const move = (from, to) => {
    const list = [...cards];
    list.splice(to, 0, ...list.splice(from, 1));
    store.commit((s) => { s.routine = Rot.arrange(s, list, now(), { moved: list[to].id }); });
  };
  const grip = (c, i, name) => (n > 1 ? dragGrip(name, i, n, (d) => { move(i, i + d); document.querySelector(`[data-card="${c.id}"] .grip`)?.focus(); }) : null);
  const tomorrow = addDays(today, 1);
  const restNow = Rot.restOn(st, today, today);
  const restNext = Rot.restOn(st, tomorrow, today);
  // A rest day chosen for today or tomorrow comes first, unless that's what the next card is anyway.
  const chosen = cards[0].rest ? null : restNow === 'chosen' ? 'Today' : restNext === 'chosen' ? 'Tomorrow' : null;
  const daysOff = [restNow ? 'Today' : null, restNext ? 'Tomorrow' : null].filter(Boolean);
  const next = cards.findIndex((c) => c.day);
  const takeOut = (c) => {
    const before = clone(st.routine);
    store.commit((s) => { s.routine = Rot.arrange(s, cards.filter((x) => x.id !== c.id), now()); });
    toast('Rest day taken out', { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.routine = before; }) });
  };
  const restCard = (c, i) => {
    const when = had.has(c.id) ? 'Already taken' : cards.slice(0, i).every((x) => x.rest) ? daysOff[i] : null;
    return h('div.rest-row.sortable', { role: 'listitem', 'data-card': c.id, class: when && i < 2 && !had.has(c.id) ? 'due' : '', 'aria-label': 'Rest day' }, icon('moon'), h('b.grow', 'Rest day'), when ? h('span.small.muted', when) : null,
      h('button.btn.icon.small.bare', { type: 'button', 'aria-label': 'Take this rest day out', onclick: () => takeOut(c) }, icon('close')), grip(c, i, 'Rest day'));
  };
  const seen = new Set();
  const workCard = (c, i) => {
    const d = st.routine.sessions.find((x) => x.id === c.day);
    // Done today shows once: on the card that's just gone to the back.
    const did = last[d.id]?.date === today && !cards.slice(i + 1).some((x) => x.day === c.day);
    const first = !seen.has(d.id);
    seen.add(d.id);
    const s = first ? open.find((x) => x.dayId === d.id) : null;
    const facts = [did ? h('span.done-tag', icon('check'), 'Done today') : i === next ? h('span.accent-text', 'Next') : null,
      `${sessionMinutes(d)} min`, did || !first ? null : last[d.id] ? `Done ${agoText(last[d.id].date, today)}` : 'Not done yet', s?.edited ? 'Changed for next time' : null, s?.test ? 'Test day' : null];
    return h('section.card.day.sortable', { role: 'listitem', 'data-id': d.id, 'data-card': c.id, class: i === next && !did && !daysOff.length ? 'today' : '', 'aria-label': d.name }, h('div.row.nowrap',
      h('button.day-head', { type: 'button', onclick: () => editAny(d.id, c.id) }, bodyFig(sessionLevels(st, d), '.small-fig'),
        h('span.grow', h('b.day-title', named(d)), h('span.small.muted.dot-list', facts.filter(Boolean).map((f) => h('span', f)))), n > 1 ? null : icon('chev_r', '.go')),
      grip(c, i, d.name)));
  };
  const list = h('div.days', { role: 'list' }, chosen ? h('div.rest-row.one-off.due', { role: 'listitem' }, icon('moon'), h('b.grow', 'Rest day'), h('span.small.muted', chosen)) : null,
    cards.map((c, i) => (c.rest ? restCard(c, i) : workCard(c, i))));
  dragToReorder(list, move);
  return list;
}

let everyMuscle = false; // the full table, once it's been asked for

/** Only the muscles that are short, then a line for the rest: tap it for all of them. canFix: offer to make up what's short. Not while the plan needs a tweak: that comes first. */
function volumeCard(st, today, canFix) {
  const n = perWeek(st.routine, st, today);
  const targets = E.weeklyTargets(st.builder.goal, st.builder.focus);
  const planned = plannedSets(st.routine, { st, today, library: library(st) });
  const shown = MUSCLES.filter((m) => targets[m].min || planned[m]); // an optional muscle only once there's something to say
  const max = Math.max(...shown.map((m) => Math.max(targets[m].max, planned[m] || 0)));
  const short = MUSCLES.filter((m) => (planned[m] || 0) < targets[m].min);
  const fine = shown.filter((m) => targets[m].min).length - short.length;
  const body = h('div.stack');
  const draw = () => {
    const rows = everyMuscle ? shown : short;
    const text = everyMuscle ? 'Show less' : !short.length ? 'Every muscle is on target' : fine === 1 ? 'The other one is on target' : `The other ${fine} are on target`;
    body.replaceChildren(...[
      rows.length ? h('p.small.muted.sub', `In a week with ${n} workout${n > 1 ? 's' : ''}. The tick marks your target.`) : null,
      rows.length ? h('div.vol', rows.map((m) => volRow(MUSCLE_LABEL[m], planned[m] || 0, targets[m], max))) : null,
      canFix ? topUpRow(st, today) : null,
      fine ? h('button.more-line', { type: 'button', 'aria-expanded': String(everyMuscle), onclick: () => { everyMuscle = !everyMuscle; draw(); body.querySelector('.more-line').focus(); } },
        everyMuscle ? null : icon('check'), h('span.grow', text), icon('chev_d', '.go')) : null,
      everyMuscle ? h('p.tiny.muted', 'Exercises that also work a muscle count for half. Targets are a guide.') : null].filter(Boolean));
  };
  draw();
  return h('section.card', { 'aria-label': 'Sets planned per muscle' }, h('h2', 'Sets per muscle'), body);
}

/** What's changed now and then, out of the way. Time off that's booked stays in sight. */
function moreRow(today) {
  const row = (close, ic, label, sub, run) => h('button.list-btn.menu', { type: 'button', onclick: () => { close(); run(); } }, icon(ic), h('span.grow', label, h('span.small.muted.block', sub)));
  const more = h('button.btn.block', { type: 'button', 'aria-label': 'More for your plan', onclick: () => sheet('Your plan', (close) => h('div',
    row(close, 'dumbbell', 'Training style', 'Fitness, muscle or strength, and muscles to focus on', openBuilder),
    row(close, 'moon', 'Time off', 'A rest day, a holiday, or ill', () => openAway(today)),
    row(close, 'plan', 'Start a new plan', 'Set it up again from the beginning', () => setupWizard()))) }, icon('dots'), 'More');
  return awayNext(today) ? h('div.row.nowrap.even', awayRow(today), more) : more;
}

/** The training block that covers this week, if any: {startWeek, weeks, deloadLast, n}. */
function blockNow(st, today) {
  const b = st.block;
  const n = b ? Math.round(daysBetween(b.startWeek, weekStart(today)) / 7) + 1 : 0;
  return n >= 1 && n <= b?.weeks ? { ...b, n } : null;
}

function blockNote(st, today) {
  const b = blockNow(st, today);
  return b ? h('p.small.muted', `Week ${b.n} of ${b.weeks}${b.deloadLast && b.n < b.weeks ? '. The last one is lighter' : ''}.`) : null;
}

// ---------- What's to come ----------

/** This week's plan, brought up to date with everything that shapes it. Null without a plan. */
export function ensurePlan() {
  const st = store.get();
  if (!st.routine?.active || !st.routine.sessions.length) return null;
  const today = todayFn();
  const wk = weekStart(today);
  const next = Rot.planNow(st, today, planCtx(st));
  if (JSON.stringify(next) !== JSON.stringify(st.plans[wk])) {
    store.commit((s) => { s.plans = { ...Rot.tidyPast(s.plans, wk, s.workouts, s.activeWorkout?.sessionId), [wk]: next }; }, { silent: true });
  }
  return next;
}

/** Change a workout that's still to come, for next time only. fn gets the session and returns the new one. */
const updateSession = (id, fn) => store.commit((st) => {
  const p = st.plans[weekStart(todayFn())];
  p.sessions = p.sessions.map((x) => (x.id === id ? fn(x) : x));
});
const findOpen = (id) => store.get().plans[weekStart(todayFn())]?.sessions.find((x) => x.id === id);

// ---------- Session editor ----------

/**
 * Change the next workout: tap muscles on or off, then adjust the exercises if you like. Saved as you go, for this time only,
 * with one tap to keep it for every time. startWith(exId) offers to start with an exercise; after() runs when it closes without one.
 */
export function editSession(id, { startWith = null, after = null } = {}) {
  const plan = ensurePlan();
  const s0 = clone(findOpen(id));
  const start = JSON.stringify(s0.exercises);
  const profile = E.placeFor(s0, store.get().profiles);
  const [goal, settings] = E.styleFor(s0, plan.goal, store.get().settings);
  const others = Rot.openSessions(plan, store.get().workouts).filter((x) => x.id !== id);
  const stash = {};
  let order = [];
  let xs = s0.exercises;
  let body = null;
  let close = () => {};

  const time = h('p.small');
  const said = h('p.small.muted', { role: 'status' }, 'Tap a muscle to add it or take it out.');
  const muscles = h('div');
  const done = h('button.btn.primary.block.big', { type: 'button', onclick: () => close() }, 'Done');
  const refresh = () => {
    const m = xs.length ? sessionMinutes({ ...s0, exercises: xs }) : 0;
    const over = m > s0.minutes;
    time.textContent = xs.length ? `${profile.name} · about ${m} min${over ? `, over your ${s0.minutes} min` : ` of ${s0.minutes}`}` : 'Pick at least one muscle.';
    time.className = `small ${over || !xs.length ? 'warn' : 'muted'}`;
    done.disabled = !xs.length;
    const title = body?.closest('.sheet')?.querySelector('.sheet-head h2');
    if (title) title.textContent = xs.length ? findOpen(id).name : 'Edit workout';
    const at = muscles.contains(document.activeElement) ? document.activeElement.dataset.m : null;
    muscles.replaceChildren(musclePick(R.musclesIn(xs), change, { pictures: true }));
    if (at) muscles.querySelector(`[data-m="${at}"]`)?.focus();
  };
  // A workout with nothing in it is never saved: what was there last stays until a muscle is picked.
  const save = (next) => {
    xs = next;
    if (xs.length) updateSession(id, (x) => ({ ...R.setExercises(x, xs), edited: true }));
  };
  const change = (want) => {
    const st = store.get();
    const r = R.pickMuscles(xs, want, others, { ...planCtx(st, goal), settings, profile, deload: !!plan.deload }, stash, order);
    if (r.removed.length) order = xs.map((e) => e.exId);
    for (const m of R.musclesIn(r.removed)) stash[m] = r.removed.filter((e) => e.muscle === m);
    save(r.exercises);
    const none = want.filter((m) => !r.exercises.some((e) => e.muscle === m));
    said.textContent = [
      r.added.length ? `Added ${r.added.map((e) => exName(st, e.exId)).join(', ')}.` : null,
      r.removed.length ? `Took out ${r.removed.length} exercise${r.removed.length > 1 ? 's' : ''}. Tap again to bring ${r.removed.length > 1 ? 'them' : 'it'} back.` : null,
      none.length ? `No ${muscleText(none).toLowerCase()} exercises for this equipment.` : null,
    ].filter(Boolean).join(' ');
    list.redraw();
  };
  const list = exerciseListEditor({ get: () => xs, set: save, profile, goal, onDraw: () => refresh(),
    action: startWith ? (exId) => ({ label: 'Start with this exercise', run: () => { after = null; close(); startWith(exId); } }) : null });
  body = h('div.stack', time, muscles, said, list, h('div.sheet-foot', done));
  refresh();
  close = sheet(s0.name, body, { onClose: () => {
    // Once this sheet has gone.
    setTimeout(() => after?.());
    const s = findOpen(id);
    if (!s || JSON.stringify(s.exercises) === start) return;
    const oneOff = s.usual || s.test || plan.deload || s.exercises.some((e) => e.was);
    toast('Saved for this time', oneOff ? {} : { action: 'Every time', ms: 7000, onAction: () => {
      const { routine } = clone(store.get());
      store.commit((x) => { x.routine = Rot.saveSession(x.routine, s); });
      updateSession(id, ({ edited, ...x }) => x);
      toast('Your plan now uses this every time', { action: 'Undo', ms: 7000, onAction: () => { store.commit((x) => { x.routine = routine; }, { silent: true }); updateSession(id, () => s); } });
    } });
  } });
}

/** Do the next workout somewhere else today, or back where it was planned. */
export function changePlace(id, to) {
  const st = store.get();
  const plan = ensurePlan();
  const place = profileOf(st, to);
  const others = Rot.openSessions(plan, st.workouts);
  const r = moveToPlace(others.find((x) => x.id === id), to, others.filter((x) => x.id !== id), { ...planCtx(st, plan.goal), resting: st.resting, deload: !!plan.deload });
  if (!r) { toast(`Nothing here works with your ${place.name} equipment. Check it in Settings.`, { ms: 5000 }); return; }
  updateSession(id, () => { const { placedOn, ...s } = r.session; return s.usual ? { ...s, placedOn: todayFn() } : s; });
  toast(!r.session.usual ? 'Back to your usual exercises' : [r.swapped ? `${r.swapped} exercise${r.swapped > 1 ? 's' : ''} swapped for ${place.name.toLowerCase()}.` : 'Every exercise works there.',
    r.missing.length ? `Nothing there for ${muscleText(r.missing).toLowerCase()}.` : null].filter(Boolean).join(' '));
}

// ---------- Training style ----------
// How workouts are built. What they're for, like an 80 kg bench by June, is a goal, in Progress.

function openBuilder() {
  const st0 = store.get();
  const wk = weekStart(todayFn());
  const running = blockNow(st0, todayFn());
  const d = { ...clone(st0.builder), weeks: running?.weeks || 1, deloadLast: running ? running.deloadLast : true };
  const lifts = activeGoals(st0.liftGoals).filter((g) => g.plan);
  const body = h('div.stack');

  const drawAll = () => {
    body.replaceChildren(h('div.stack',
      h('p.small.muted', 'How your workouts are built. Targets like an 80 kg bench are in Progress.'),
      h('div.field', h('label', 'Style'), segmented({ label: 'Style', value: d.goal,
        options: [{ value: 'general', label: 'Fitness' }, { value: 'muscle', label: 'Muscle' }, { value: 'strength', label: 'Strength' }],
        onChange: (v) => { d.goal = v; drawAll(); } }),
        h('small.hint', `${STYLES.find(([v]) => v === d.goal)[2]}.${lifts.length ? ` ${lifts.map((g) => exName(st0, g.exId)).join(' and ')} keep${lifts.length > 1 ? '' : 's'} the reps for your goal.` : ''}`)),
      h('div.field', h('label', 'Extra work on (optional)'),
        h('div.row', { role: 'group', 'aria-label': 'Extra work on' }, MUSCLES.map((m) => h('button.chip', { type: 'button', 'aria-pressed': String(d.focus[m] === 'priority'),
          onclick: (e) => { d.focus[m] = d.focus[m] === 'priority' ? 'maintain' : 'priority'; e.currentTarget.setAttribute('aria-pressed', String(d.focus[m] === 'priority')); } }, MUSCLE_LABEL[m]))),
        h('small.hint', 'These get more sets, and go first when time is short.')),
      h('label.check', h('input', { type: 'checkbox', checked: !!d.supersets, onchange: (e) => { d.supersets = e.target.checked; } }),
        h('span', 'Pair exercises ', h('span.small.muted', '(two back to back, to save time)'))),
      // A goal plans its own lighter weeks, so there's nothing to set here.
      lifts.length && !running ? h('p.small.muted', 'Lighter weeks follow your goal.') : [
        h('div.section-title', 'Training block'),
        segmented({ label: 'Length of the block', value: d.weeks, options: [1, 4, 5, 6].map((n) => ({ value: n, label: n === 1 ? 'None' : `${n} weeks` })), onChange: (v) => { d.weeks = v; drawAll(); } }),
        d.weeks > 1 ? h('label.check', h('input', { type: 'checkbox', checked: d.deloadLast, onchange: (e) => { d.deloadLast = e.target.checked; } }),
          h('span', 'Make the last week lighter ', h('span.small.muted', '(to recover)'))) : h('p.small.muted', 'Optional: train for 4 to 6 weeks, then finish with a lighter one to recover.')],
      h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: save }, 'Save'))));
  };

  function save() {
    const st = store.get();
    // The plan follows the new goal. Workouts edited by hand keep their exercises.
    const same = MUSCLES.every((m) => (d.focus[m] === 'priority') === (st.builder.focus[m] === 'priority'));
    const to = (x) => R.retarget(x, st.builder.goal, d.goal, st.settings, lifts.map((g) => g.exId));
    let routine = to(st.routine);
    if (!same) routine = R.refresh(routine, { ...planCtx(st, d.goal), focus: d.focus, supersets: !!d.supersets });
    if (!!d.supersets !== !!st.builder.supersets) routine = R.setSupersets(routine, !!d.supersets, d.goal);
    const startWeek = running?.weeks === d.weeks ? running.startWeek : wk;
    const ends = (b) => (b?.deloadLast ? addDays(b.startWeek, 7 * (b.weeks - 1)) : null);
    store.commit((s) => {
      s.routine = routine;
      // One made heavy or light stays that way, whatever the plan's style.
      s.mine = st.mine.map((w) => (w.heft ? w : to({ sessions: [w] }).sessions[0]));
      s.builder = { ...s.builder, goal: d.goal, focus: { ...d.focus }, supersets: !!d.supersets };
      // A lighter week the old block had coming goes with it.
      if (running && s.lastDeloadWeek === ends(running) && s.lastDeloadWeek > wk) s.lastDeloadWeek = null;
      s.block = d.weeks > 1 ? { startWeek, weeks: d.weeks, deloadLast: d.deloadLast } : null;
      if (ends(s.block)) s.lastDeloadWeek = ends(s.block);
    });
    close();
    toast('Saved');
  }

  drawAll();
  const close = sheet('Training style', body);
}
