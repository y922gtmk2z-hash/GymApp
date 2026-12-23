// Plan tab: the week, session editing, volume bars, calendar export. Setting up the plan itself is in setup.js.
import { h, segmented, sheet, toast, confirmSheet, empty } from '../ui.js';
import * as E from '../engine.js';
import { MUSCLES, MUSCLE_LABEL } from '../data.js';
import { buildCalendar, planEvents } from '../ics.js';
import { saveFile } from '../share.js';
import { addDays, daysBetween, fmtDate, today as todayFn, weekStart, WEEKDAY_SHORT, clone, weekday } from '../util.js';
import * as store from '../store.js';
import * as R from '../routine.js';
import * as A from '../adapt.js';
import { moveToPlace } from '../place.js';
import { exerciseListEditor, musclePick } from './edit.js';
import { editPlan, setupWizard } from './setup.js';
import { openMove } from './week.js';
import { coachCard, trialNote } from './coach.js';
import { awayRow } from './away.js';
import { applyAway, applyResting, awayDays } from '../away.js';
import { applyGoals, isLightWeek } from '../goals.js';
import { catchUpCard, catchUpSheet, hasCatchUp } from './catchup.js';
import {
  library, exName, actName, exById, profileOf, planFor, sessionMinutes, sessionLines,
  workoutForSession, icon, actIcon, bodyFig, sessionLevels, muscleText, planCtx, volRow,
} from './common.js';

let viewWeek = null;

export function render(root, ctx) {
  const st = ctx.state;
  const today = todayFn();
  const p0 = ctx.params[0];
  if (p0 && /^\d{4}-\d{2}-\d{2}$/.test(p0)) viewWeek = weekStart(p0);
  if (!viewWeek) viewWeek = weekStart(today);
  const wk = viewWeek;
  ensureWeek(wk);
  const plan = planFor(st, wk);
  ctx.setTitle('Plan');
  const thisWk = weekStart(today);
  ctx.setActions(plan ? h('button.btn.small', { type: 'button', 'aria-label': 'Export to Calendar', onclick: () => exportSheet(wk) }, icon('share'), 'Export') : null);

  const go = (w) => { viewWeek = w; ctx.rerender(); };
  root.append(h('div.week-nav',
    h('button.btn.icon.round', { type: 'button', 'aria-label': 'Previous week', onclick: () => go(addDays(wk, -7)) }, icon('chev_l')),
    h('div.center.grow', h('h2', wk === thisWk ? 'This week' : wk === addDays(thisWk, 7) ? 'Next week' : `Week of ${fmtDate(wk)}`),
      h('div.small.muted', `${fmtDate(wk)} – ${fmtDate(addDays(wk, 6))}`),
      wk === thisWk ? null : h('button.link-btn', { type: 'button', onclick: () => go(thisWk) }, 'Back to this week')),
    h('button.btn.icon.round', { type: 'button', 'aria-label': 'Next week', onclick: () => go(addDays(wk, 7)) }, icon('chev_r'))));

  if (!plan) {
    root.append(h('div.card', st.routine?.active
      ? empty('Nothing planned that week', 'Your plan starts from this week.')
      : empty('No plan yet', 'Choose your days and what to train on each. The exercises are filled in for you.',
        h('button.btn.primary.block.big', { type: 'button', onclick: () => setupWizard() }, 'Set up my plan'))));
    return;
  }
  const stack = h('div.stack');
  root.append(stack);
  if (wk === weekStart(today)) { const c = catchUpCard(); const k = c ? null : coachCard(ctx, { today }); const t = trialNote(st); if (c || k) stack.append(c || k); if (t) stack.append(t); }
  if (plan.adapted && wk === weekStart(today)) stack.append(h('div.banner.info', h('span.small', 'Changed for this week only. Next week is back to your usual plan.'),
    h('button.btn.small', { type: 'button', onclick: () => { store.commit((s) => { for (const x of s.plans[wk].sessions) if (x.date < today && !workoutForSession(s, x.id)) x.settled = true; s.plans[wk].adapted = false; }, { silent: true }); rebuildWeek(wk); toast('Back to your usual week'); } }, 'Undo changes')));
  if (plan.first?.length) stack.append(h('p.small.muted', `${muscleText(plan.first)} ${plan.first.length > 1 ? 'come' : 'comes'} first this week, after missing out last week.`));

  const bc = blockCard(st, wk, today, ctx);
  if (bc) stack.append(bc);
  if (plan.deload) stack.append(h('div.note', icon('moon'), h('span', h('b', 'Lighter week. '), plan.forGoal ? 'Fewer sets and lower weights, so your goal lift can climb after it.' : 'Fewer sets and lower weights, to recover.')));

  stack.append(h('div.days', plan.sessions.map((s) => sessionCard(st, plan, s, today, ctx))));
  stack.append(h('section.card', { 'aria-label': 'My plan' },
    h('div', h('h2', 'My plan'), h('p.small.muted.sub', `Repeats every week · ${goalLabel(plan.goal)} goal`)),
    h('div.row.nowrap.even',
      h('button.btn.grow', { type: 'button', onclick: () => (st.routine?.active ? editPlan() : setupWizard()) }, icon('edit'), 'Edit plan'),
      h('button.btn.grow', { type: 'button', onclick: () => (st.routine?.active ? openBuilder(wk) : setupWizard()) }, icon('target'), 'Goals')),
    st.routine?.active ? awayRow(today) : null));
  stack.append(volumeCard(st, plan));
}

const goalLabel = (g) => ({ muscle: 'Muscle', strength: 'Strength', general: 'General' })[g] || g;

const expanded = new Set();

/** One day of the week. Collapsed to a line; tap for the exercises and what you can do with it. */
function sessionCard(st, plan, s, today, ctx) {
  const done = workoutForSession(st, s.id);
  const cardio = s.kind === 'cardio';
  const est = cardio ? s.minutes : sessionMinutes(s);
  const open = expanded.has(s.id);
  const isToday = s.date === today;
  const missed = !done && !s.skipped && s.date < today;
  const covered = s.skipped && s.settled && (plan.adapted || s.away);
  const over = !cardio && est > s.minutes;
  const status = done ? h('span.good', 'Done') : s.test && !s.skipped ? h('span.accent-text', 'Test day') : missed ? h('span.warn', 'Missed') : s.away ? 'Away' : covered ? 'Covered on other days' : s.skipped ? 'Skipped' : s.startTime || null;
  const facts = [status, `${est} min`, cardio ? actName(st, s.cardio[0].activityId) : `${s.exercises.length} exercise${s.exercises.length === 1 ? '' : 's'}`];
  const act = (ic, label, run) => h('button.act', { type: 'button', onclick: run }, icon(ic), label);
  const acts = done || (covered && !open) ? [] : s.skipped
    ? (covered ? [] : [act('undo', 'Unskip', () => updatePlan(plan.weekStart, (p) => ({ ...p, sessions: p.sessions.map((x) => (x.id === s.id ? { ...x, skipped: false, settled: false } : x)) })))])
    : [act('edit', 'Edit', () => (st.activeWorkout?.sessionId === s.id ? ctx.editMuscles() : editSession(plan.weekStart, s.id))), addDays(plan.weekStart, 6) < today ? null : act('move', 'Move', () => openMove(plan.weekStart, s.id)),
      missed ? null : act('skip', 'Skip', () => doSkip(plan.weekStart, s.id))].filter(Boolean);
  const start = !done && !s.skipped && s.date <= today && ctx.startWorkout && (isToday || open);
  const toggle = () => { if (open) expanded.delete(s.id); else expanded.add(s.id); ctx.rerender(); };
  return h('section.card.day', { class: [isToday ? 'today' : '', done ? 'is-done' : '', s.skipped ? 'skipped' : '', cardio ? 'is-cardio' : ''].join(' '), 'aria-label': `${fmtDate(s.date, { weekday: true })}: ${s.name}` },
    h('button.day-head', { type: 'button', 'aria-expanded': String(open), onclick: toggle },
      h('span.date', h('span', WEEKDAY_SHORT[weekday(s.date) - 1]), h('b.num', String(Number(s.date.slice(8))))),
      h('span.grow', h('b.day-title', s.name), h('span.small.muted.dot-list', facts.filter(Boolean).map((f) => h('span', f)))),
      done ? h('span.tick-mark', icon('check')) : cardio ? actIcon(s.cardio[0].activityId, '.lg') : bodyFig(sessionLevels(st, s), '.small-fig'),
      icon(open ? 'chev_u' : 'chev_d', '.go')),
    open ? h('div.stack.tight',
      h('p.small', { class: over ? 'warn' : 'muted' }, [`${profileOf(st, s.profileId).name}`, over ? `over your ${s.minutes} min` : `fits your ${s.minutes} min`, s.exercises?.some((e) => e.group) ? 'supersets' : null].filter(Boolean).join(' · ')),
      h('div', sessionLines(st, s))) : null,
    start ? h('button.btn.block' + (isToday ? '.primary' : ''), { type: 'button', onclick: () => ctx.startWorkout(s.id) }, icon('play'), st.activeWorkout?.sessionId === s.id ? 'Resume' : 'Start') : null,
    acts.length && (open || s.skipped) ? h('div.acts', acts) : null);
}

function volumeCard(st, plan) {
  const targets = E.weeklyTargets(plan.goal, plan.focus);
  const planned = E.plannedSetsByMuscle(plan);
  const max = Math.max(...MUSCLES.map((m) => Math.max(targets[m].max, planned[m] || 0)));
  const card = h('section.card', { 'aria-label': 'Sets planned per muscle' },
    h('div', h('h2', 'Sets per muscle'), h('p.small.muted.sub', 'Planned this week. The tick marks your target.')),
    h('div.vol', MUSCLES.map((m) => volRow(MUSCLE_LABEL[m], planned[m] || 0, targets[m], max))));
  card.append(h('p.tiny.muted', 'Targets are a guide. Muscles also get work from exercises aimed at others.'));
  return card;
}

// ---------- Plan mutations ----------

function updatePlan(wk, fn) {
  store.commit((st) => {
    const r = fn(st.plans[wk], st);
    if (r) st.plans[wk] = r;
    st.plans[wk].edited = true;
  });
}

/** Keep finished (and in-progress) sessions when a week is rebuilt. */
export function keepFinished(oldPlan, newPlan, st) {
  if (!oldPlan) return newPlan;
  const done = oldPlan.sessions.filter((s) => st.activeWorkout?.sessionId === s.id || st.workouts.some((w) => w.sessionId === s.id));
  if (!done.length) return newPlan;
  const sessions = newPlan.sessions.filter((s) => !done.some((d) => d.id === s.id || (d.date === s.date && d.kind === s.kind)));
  sessions.push(...done);
  sessions.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === 'lift' ? -1 : 1));
  return { ...newPlan, sessions };
}

/** True if rebuilding would lose something: edits or finished sessions. */
export function rebuildRisk(st, wk) {
  const p = st.plans[wk];
  if (!p) return null;
  const done = p.sessions.filter((s) => st.workouts.some((w) => w.sessionId === s.id)).length;
  if (!p.edited && !done) return null;
  return [p.edited ? 'your edits to this week (swaps, sets, moves and skips)' : null, done ? `${done} finished session${done > 1 ? 's' : ''} will be kept as logged` : null].filter(Boolean);
}

function doSkip(wk, id) {
  updatePlan(wk, (p) => ({ ...p, sessions: p.sessions.map((x) => (x.id === id ? { ...x, skipped: true } : x)) }));
  if (wk === weekStart(todayFn()) && hasCatchUp()) catchUpSheet();
  else toast('Skipped');
}

function exportSheet(wk) {
  const st = store.get();
  const ahead = [0, 1, 2, 3].map((i) => addDays(wk, 7 * i)).filter((w) => st.plans[w]);
  sheet('Export to Calendar', (close) => h('div.stack',
    h('p.small.muted', `Adds sessions to Apple Calendar with an alert ${st.settings.alarmMinutes} min before. Exporting again updates the same events.`),
    h('button.btn.block', { type: 'button', onclick: () => { close(); exportIcs([wk]); } }, 'This week'),
    ahead.length > 1 ? h('button.btn.primary.block', { type: 'button', onclick: () => { close(); exportIcs(ahead); } }, `Next ${ahead.length} planned weeks`) : null,
    ahead.length <= 1 ? h('p.tiny.muted', 'Look ahead to later weeks in Plan and you can export them together.') : null));
}

async function exportIcs(weeks) {
  const st = store.get();
  store.commit((s) => { for (const w of weeks) s.plans[w].icsSequence = (s.plans[w].icsSequence || 0) + 1; }, { silent: true });
  const names = { exercise: (id) => exName(st, id), activity: (id) => actName(st, id) };
  const events = weeks.flatMap((w) => planEvents(store.get().plans[w], names));
  if (!events.length) { toast('Nothing to export'); return; }
  const text = buildCalendar(events, { alarmMinutes: st.settings.alarmMinutes, now: new Date() });
  const r = await saveFile(text, weeks.length > 1 ? `gym-${weeks[0]}-${weeks.length}-weeks.ics` : `gym-week-${weeks[0]}.ics`, 'text/calendar');
  if (r !== 'cancelled') toast('Calendar file ready. Open it to add to Calendar.');
}

function blockCard(st, wk, today, ctx) {
  const b = st.block;
  if (!b) return null;
  const i = Math.round(daysBetween(b.startWeek, wk) / 7);
  if (i < 0 || i >= b.weeks) return null;
  return h('div.card.flat',
    h('div.card-head', h('h2', `Block: week ${i + 1} of ${b.weeks}`), b.deloadLast ? h('span.small.muted', 'deload in the last week') : null),
    Array.from({ length: b.weeks }, (_, k) => {
      const w = addDays(b.startWeek, 7 * k);
      const p = st.plans[w];
      const sess = (p?.sessions || []).filter((s) => !s.skipped);
      const done = sess.filter((s) => st.workouts.some((x) => x.sessionId === s.id)).length;
      return h('button.list-btn', { type: 'button', 'aria-current': w === wk ? 'true' : undefined, style: w === wk ? { color: 'var(--accent)' } : undefined,
        onclick: () => { viewWeek = w; ctx.rerender(); } },
        h('span', `Week ${k + 1} · ${fmtDate(w)}`, p?.deload ? h('span.badge.warn', { style: { marginLeft: '6px' } }, 'Deload') : null),
        h('span.small.muted', p ? (w > today ? `${sess.length} sessions` : `${done}/${sess.length} done`) : 'not planned'));
    }));
}

// ---------- Session editor ----------

/** Rebuild every already planned week from `from` onwards. */
export function replanFrom(from) {
  for (const w of Object.keys(store.get().plans).filter((x) => x >= from).sort()) rebuildWeek(w);
}

/**
 * Change a planned workout: tap muscles on or off, then adjust the exercises if you like. The same sheet everywhere a workout is shown.
 * Saved as you go, for that week. startWith(exId) offers to start with an exercise; onMove/onClose let the week list keep up.
 */
export function editSession(wk, id, { startWith = null, onMove = null, onClose = null } = {}) {
  const find = () => store.get().plans[wk]?.sessions.find((x) => x.id === id);
  const s0 = clone(find());
  const start = JSON.stringify(s0.exercises);
  const profile = profileOf(store.get(), s0.profileId);
  const goal = store.get().plans[wk].goal;
  const others = store.get().plans[wk].sessions.filter((x) => x.id !== id && x.kind === 'lift' && !x.skipped);
  const when = {};
  for (const x of others) if (x.date >= todayFn() || workoutForSession(store.get(), x.id)) for (const m of R.musclesIn(x.exercises)) (when[m] ||= []).push(WEEKDAY_SHORT[weekday(x.date) - 1]);
  const stash = {};
  let order = [];
  let xs = s0.exercises;
  let body = null;
  let close = () => {};

  const time = h('p.small');
  const said = h('p.small.muted', { role: 'status' }, 'Tap a muscle to add it or take it out.');
  const muscles = h('div');
  const done = h('button.btn.primary.grow', { type: 'button', onclick: () => close() }, 'Done');
  const refresh = () => {
    const m = xs.length ? sessionMinutes({ ...s0, exercises: xs }) : 0;
    const over = m > s0.minutes;
    time.textContent = xs.length ? `${profile.name} · about ${m} min${over ? `, over your ${s0.minutes} min` : ` of ${s0.minutes}`}` : 'Pick at least one muscle.';
    time.className = `small ${over || !xs.length ? 'warn' : 'muted'}`;
    done.disabled = !xs.length;
    const title = body?.closest('.sheet')?.querySelector('.sheet-head h2');
    if (title) title.textContent = xs.length ? find().name : 'Edit workout';
    const at = muscles.contains(document.activeElement) ? document.activeElement.dataset.m : null;
    muscles.replaceChildren(musclePick(R.musclesIn(xs), change, { pictures: true, when }));
    if (at) muscles.querySelector(`[data-m="${at}"]`)?.focus();
  };
  // A workout with nothing in it is never saved: what was there last stays until a muscle is picked.
  const save = (next) => {
    xs = next;
    if (xs.length) updatePlan(wk, (p) => ({ ...p, sessions: p.sessions.map((x) => (x.id === id ? R.setExercises(x, xs) : x)) }));
  };
  const change = (want) => {
    const st = store.get();
    const r = R.pickMuscles(xs, want, others, { ...planCtx(st, goal), profile, deload: !!st.plans[wk].deload }, stash, order);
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
    action: startWith ? (exId) => ({ label: 'Start with this exercise', run: () => { close(); startWith(exId); } }) : null });
  const movable = addDays(wk, 6) >= todayFn();
  body = h('div.stack', time, muscles, said, list,
    h('div.sheet-foot', h('div.row.nowrap',
      movable ? h('button.btn', { type: 'button', onclick: () => { close(); openMove(wk, id, onMove); } }, icon('move'), 'Move') : null, done)));
  refresh();
  close = sheet(s0.name, body, { onClose: () => {
    onClose?.();
    const s = find();
    if (!s || JSON.stringify(s.exercises) === start) return;
    const oneOff = s.adapted || s.usual || store.get().plans[wk].deload;
    toast('Saved for this week', oneOff ? {} : { action: 'Every week', ms: 7000, onAction: () => {
      const undo = keepEveryWeek(wk, id);
      toast('Your plan now uses this every week', { action: 'Undo', ms: 7000, onAction: undo });
    } });
  } });
}

const placeCtx = (st, plan) => ({ ...planCtx(st, plan.goal), resting: st.resting, today: todayFn(), deload: !!plan.deload });

/** Do a planned workout somewhere else today, or back where it was planned. */
export function changePlace(wk, id, to) {
  const st = store.get();
  const plan = st.plans[wk];
  const place = profileOf(st, to);
  const r = moveToPlace(plan.sessions.find((x) => x.id === id), to, plan.sessions.filter((x) => x.id !== id && x.kind === 'lift' && !x.skipped), placeCtx(st, plan));
  if (!r) { toast(`Nothing here works with your ${place.name} equipment. Check it in Settings.`, { ms: 5000 }); return; }
  updatePlan(wk, (p) => ({ ...p, sessions: p.sessions.map((x) => (x.id === id ? r.session : x)) }));
  toast(!r.session.usual ? 'Back to your usual exercises' : [r.swapped ? `${r.swapped} exercise${r.swapped > 1 ? 's' : ''} swapped for ${place.name.toLowerCase()}.` : 'Every exercise works there.',
    r.missing.length ? `Nothing there for ${muscleText(r.missing).toLowerCase()}.` : null].filter(Boolean).join(' '));
}

/** Use this week's version of a workout every week. Returns an undo. */
function keepEveryWeek(wk, id) {
  const was = clone({ routine: store.get().routine, plans: store.get().plans });
  store.commit((st) => {
    st.routine = R.saveSession(st.routine, st.plans[wk], id);
    const day = st.routine.sessions.find((d) => d.id === R.dayIdOf(st.plans[wk].sessions.find((x) => x.id === id)));
    for (const w of Object.keys(st.plans)) {
      if (w <= wk) continue;
      const s = st.plans[w].sessions.find((x) => x.kind === 'lift' && R.dayIdOf(x) === day.id);
      if (s && !st.workouts.some((x) => x.sessionId === s.id)) st.plans[w] = R.applyDay(st.plans[w], day);
    }
  });
  return () => store.commit((st) => { Object.assign(st, was); });
}

// ---------- Rebuild helpers ----------

/**
 * Rebuild a week from the user's plan, keeping finished sessions and what's been skipped or settled.
 * fresh: the plan itself just changed, so days already gone don't count as missed.
 */
export function rebuildWeek(wk, { fresh = false, silent = false } = {}) {
  const st = store.get();
  const today = todayFn();
  const existing = st.plans[wk];
  const light = isLightWeek(st.liftGoals, wk);
  const plan = E.buildWeek({
    ...planCtx(st), weekStart: wk, routine: st.routine, previousPlan: existing || null,
    deload: light || (!!existing?.deload && !existing.forGoal) || (st.lastDeloadWeek === wk && !existing?.forGoal),
  });
  if (fresh) plan.sessions = plan.sessions.filter((s) => s.date >= today || existing?.sessions.some((x) => x.id === s.id));
  for (const s of plan.sessions) {
    const was = existing?.sessions.find((x) => x.id === s.id);
    if (!was || was.away || (existing.adapted && was.settled)) continue;
    if (was.skipped) s.skipped = true;
    if (was.settled) s.settled = true;
  }
  if (existing?.counted) plan.counted = existing.adapted ? [] : existing.counted;
  if (existing?.opened) plan.opened = true;
  if (light) plan.forGoal = true;
  const isDone = (id) => st.workouts.some((w) => w.sessionId === id);
  const rested = applyResting(plan, st.resting, { ...planCtx(st), today });
  const ready = applyAway(applyGoals(rested, st.liftGoals, { library: library(st), isDone }), st.away, isDone);
  // One that was moved somewhere else stays there.
  ready.sessions = ready.sessions.map((s) => {
    const was = existing?.sessions.find((x) => x.id === s.id);
    return was?.usual && s.date >= today && !s.test ? moveToPlace(s, was.profileId, ready.sessions.filter((x) => x.id !== s.id && x.kind === 'lift'), placeCtx(st, ready))?.session || s : s;
  });
  const kept = keepFinished(existing, ready, st);
  store.commit((s) => { s.plans[wk] = kept; }, { silent });
  return kept;
}

/** Weeks plan themselves from the user's plan. At the start of a week, what last week missed goes first. */
export function ensureWeek(wk) {
  const st = store.get();
  const thisWk = weekStart(todayFn());
  if (!st.routine?.active || !st.routine.sessions.length || wk < thisWk) return;
  if (!st.plans[wk]) rebuildWeek(wk, { silent: true });
  if (wk !== thisWk || st.plans[wk].opened) return;
  store.commit((s) => {
    const started = s.workouts.some((w) => w.date >= wk) || s.activeWorkout;
    const left = started || s.plans[wk].deload || awayDays(s.away, addDays(wk, -7)) ? [] : A.untrained(s.plans[addDays(wk, -7)], s.workouts, (id) => exById(s, id)?.primary);
    if (s.plans[wk].forGoal) s.lastDeloadWeek = wk;
    s.plans[wk] = { ...(left.length ? A.bringForward(s.plans[wk], left) : s.plans[wk]), opened: true };
  }, { silent: true });
}

// ---------- Builder ----------

function draftFrom(st, wk) {
  const plan = planFor(st, wk);
  const b = clone(st.builder);
  if (plan) {
    b.goal = plan.goal;
    b.supersets = !!plan.supersets;
    b.weeks = 1;
  }
  return b;
}

export function openBuilder(wk) {
  const d = draftFrom(store.get(), wk);
  const body = h('div.stack');

  const drawAll = () => {
    body.replaceChildren(h('div.stack',
      h('div.field', h('label', 'Goal'), segmented({ label: 'Goal', value: d.goal,
        options: [{ value: 'muscle', label: 'Muscle' }, { value: 'strength', label: 'Strength' }, { value: 'general', label: 'General' }],
        onChange: (v) => { d.goal = v; } })),
      h('div.field', h('label', 'Prioritise (optional)'),
        h('div.row', { role: 'group', 'aria-label': 'Prioritise' }, MUSCLES.map((m) => h('button.chip', { type: 'button', 'aria-pressed': String(d.focus[m] === 'priority'),
          onclick: (e) => { d.focus[m] = d.focus[m] === 'priority' ? 'maintain' : 'priority'; e.currentTarget.setAttribute('aria-pressed', String(d.focus[m] === 'priority')); } }, MUSCLE_LABEL[m]))),
        h('small.hint', 'These go first when time is short or you miss a day.')),
      h('label.check', h('input', { type: 'checkbox', checked: !!d.supersets, onchange: (e) => { d.supersets = e.target.checked; } }),
        h('span', 'Pair exercises ', h('span.small.muted', '(two back to back, to save time)'))),
      h('div.section-title', 'Training block'),
      segmented({ label: 'Weeks to plan', value: d.weeks || 1, options: [1, 4, 5, 6].map((n) => ({ value: n, label: n === 1 ? 'None' : `${n} weeks` })),
        onChange: (v) => { d.weeks = v; if (v > 1 && d.deloadLast === undefined) d.deloadLast = true; drawAll(); } }),
      (d.weeks || 1) > 1 ? h('label.check', h('input', { type: 'checkbox', checked: d.deloadLast !== false, onchange: (e) => { d.deloadLast = e.target.checked; } }),
        h('span', 'Make the last week a deload ', h('span.small.muted', '(lighter week to recover)'))) : h('p.small.muted', 'Optional: train for 4 to 6 weeks, then finish with a lighter one to recover.'),
      h('button.btn.primary.block', { type: 'button', onclick: generate }, 'Save'),
    ));
  };

  async function generate() {
    const risk = rebuildRisk(store.get(), wk);
    if (risk) {
      const ok = await confirmSheet('Rebuild this week?', `Rebuilding replaces ${risk.join('; ')}.`, { ok: 'Rebuild' });
      if (!ok) return;
    }
    const st = store.get();
    // The plan follows the new goal. Days edited by hand keep their exercises.
    const same = (a, b) => MUSCLES.every((m) => (a[m] === 'priority') === (b[m] === 'priority'));
    const ctx = { ...planCtx(st, d.goal), focus: d.focus, supersets: !!d.supersets };
    let routine = R.retarget(st.routine, st.builder.goal, d.goal, st.settings);
    if (!same(d.focus, st.builder.focus)) routine = R.refresh(routine, ctx);
    if (!!d.supersets !== !!st.builder.supersets) routine = R.setSupersets(routine, !!d.supersets, d.goal);
    const weeks = d.weeks || 1;
    const block = Array.from({ length: weeks }, (_, i) => addDays(wk, 7 * i));
    if (block.slice(1).some((w) => st.plans[w]?.edited)) {
      const ok = await confirmSheet('Replace planned weeks?', 'Some of the following weeks have your edits. They will be rebuilt.', { ok: 'Replace' });
      if (!ok) return;
    }
    store.commit((s) => {
      s.routine = routine;
      s.builder = { ...s.builder, goal: d.goal, focus: { ...d.focus }, supersets: !!d.supersets, weeks, deloadLast: !!d.deloadLast };
      s.block = weeks > 1 ? { startWeek: wk, weeks, deloadLast: !!d.deloadLast } : (s.block && wk >= s.block.startWeek && wk < addDays(s.block.startWeek, 7 * s.block.weeks) ? null : s.block);
      if (weeks > 1 && d.deloadLast) s.lastDeloadWeek = block[weeks - 1];
      for (const w of block.slice(1)) if (s.plans[w]) s.plans[w].deload = false;
    }, { silent: true });
    for (const w of new Set([...block, ...Object.keys(store.get().plans).filter((x) => x > wk)])) rebuildWeek(w, { silent: true, fresh: true });
    store.commit(() => {});
    closeSheet();
    toast(weeks > 1 ? `${weeks} weeks planned` : 'Saved');
  }

  drawAll();
  const closeSheet = sheet('Goals', body);
}

export function dayChips(selected, onToggle, disabled = []) {
  return h('div.day-chips', { role: 'group', 'aria-label': 'Days' }, WEEKDAY_SHORT.map((label, i) => {
    const wd = i + 1;
    return h('button.chip', { type: 'button', 'aria-pressed': String(selected.includes(wd)), disabled: disabled.includes(wd),
      onclick: () => onToggle(wd) }, label);
  }));
}
