// Plan tab: the week, session editing, goals, volume bars, calendar export. Setting up the plan itself is in setup.js.
import { h, segmented, sheet, toast, confirmSheet, field, numInput, empty, bar } from '../ui.js';
import * as E from '../engine.js';
import * as W from '../weight.js';
import { MUSCLES, MUSCLE_LABEL } from '../data.js';
import { buildCalendar, planEvents } from '../ics.js';
import { saveFile } from '../share.js';
import { metricSeries, recentAverage } from '../stats.js';
import { addDays, daysBetween, fmtDate, today as todayFn, weekStart, WEEKDAY_SHORT, parseNum, uid, clone, weekday } from '../util.js';
import { fmtWeight, toKg, fromKg, fmtBodyWeight } from '../units.js';
import * as store from '../store.js';
import * as R from '../routine.js';
import * as A from '../adapt.js';
import { exerciseListEditor } from './edit.js';
import { editPlan, setupWizard } from './setup.js';
import { coachCard, trialNote } from './coach.js';
import { awayRow } from './away.js';
import { applyAway, applyResting, awayDays } from '../away.js';
import { applyGoals, isLightWeek } from '../goals.js';
import { goalsCard } from './goals.js';
import { catchUpCard, catchUpSheet, hasCatchUp } from './catchup.js';
import {
  library, activities, exName, actName, exById, profileOf, planFor, sessionMinutes, sessionLines,
  zone2For, workoutForSession, icon, actIcon, bodyFig, sessionLevels, muscleText, planCtx, volRow,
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
  for (const w of plan.warnings || []) stack.append(h('div.note', icon('help'), h('span', w)));
  stack.append(h('section.card', { 'aria-label': 'My plan' },
    h('div', h('h2', 'My plan'), h('p.small.muted.sub', ['Repeats every week', `${goalLabel(plan.goal)} goal`, plan.stepTarget ? `${plan.stepTarget.toLocaleString('en-GB')} steps a day` : null].filter(Boolean).join(' · '))),
    h('div.row.nowrap.even',
      h('button.btn.grow', { type: 'button', onclick: () => (st.routine?.active ? editPlan() : setupWizard()) }, icon('edit'), 'Edit plan'),
      h('button.btn.grow', { type: 'button', onclick: () => (st.routine?.active ? openBuilder(wk) : setupWizard()) }, icon('target'), 'Goals')),
    st.routine?.active ? awayRow(today) : null));
  if (st.routine?.active) stack.append(goalsCard(st, today));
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
  const finisher = (s.cardio || []).find((c) => c.finisher);
  const missed = !done && !s.skipped && s.date < today;
  const covered = s.skipped && s.settled && (plan.adapted || s.away);
  const over = !cardio && est > s.minutes;
  const status = done ? h('span.good', 'Done') : s.test && !s.skipped ? h('span.accent-text', 'Test day') : missed ? h('span.warn', 'Missed') : s.away ? 'Away' : covered ? 'Covered on other days' : s.skipped ? 'Skipped' : s.startTime || null;
  const facts = [status, `${est} min`, cardio ? actName(st, s.cardio[0].activityId) : `${s.exercises.length} exercise${s.exercises.length === 1 ? '' : 's'}`];
  const act = (ic, label, run) => h('button.act', { type: 'button', onclick: run }, icon(ic), label);
  const acts = done || (covered && !open) ? [] : s.skipped
    ? (covered ? [] : [act('undo', 'Unskip', () => updatePlan(plan.weekStart, (p) => ({ ...p, sessions: p.sessions.map((x) => (x.id === s.id ? { ...x, skipped: false, settled: false } : x)) })))])
    : [act('edit', 'Edit', () => openEditor(plan.weekStart, s.id)), act('move', 'Move', () => openMove(plan.weekStart, s.id)),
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
      h('p.small', { class: over ? 'warn' : 'muted' }, [`${profileOf(st, s.profileId).name}`, over ? `over your ${s.minutes} min` : `fits your ${s.minutes} min`, s.exercises?.some((e) => e.group) ? 'supersets' : null, finisher ? `${finisher.minutes} min finisher` : null].filter(Boolean).join(' · ')),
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
  if (plan.cardioTargetMin) {
    const c = E.plannedCardioMinutes(plan);
    card.append(h('div.hr'), h('div.vol-row.wide', h('span', 'Cardio'), bar(c, Math.max(c, plan.cardioTargetMin), { cls: '.cardio', label: 'Cardio minutes' }), h('span.num.small', h('b', String(c)), h('span.muted', ` / ${plan.cardioTargetMin}`))));
  }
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
  const st = store.get();
  if (st.plans[wk].sessions.find((x) => x.id === id).kind === 'cardio') {
    const { plan, moved, lost } = E.skipSession(st.plans[wk], id, todayFn());
    store.commit((s) => { s.plans[wk] = { ...plan, edited: true }; });
    toast(['Skipped.', moved.cardio ? 'Its minutes moved to later cardio.' : '', lost.cardio ? `${lost.cardio} min didn't fit this week.` : ''].filter(Boolean).join(' '));
    return;
  }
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
  const names = { exercise: (id) => exName(st, id), activity: (id) => actName(st, id), zone2: zone2For(st, todayFn()) };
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

// ---------- Move ----------

function openMove(wk, id) {
  const close = sheet('Move session', (close) => {
    const st = store.get();
    const plan = st.plans[wk];
    const s = plan.sessions.find((x) => x.id === id);
    return h('div.stack',
      h('p.small.muted', `Move ${s.name} to another day this week.`),
      Array.from({ length: 7 }, (_, i) => {
        const date = addDays(wk, i);
        const other = plan.sessions.find((x) => x.date === date && x.id !== id && x.kind === s.kind && !x.skipped);
        return h('button.list-btn', { type: 'button', disabled: date === s.date, onclick: async () => {
          const r = E.moveSession(plan, id, date);
          if (r.ok) { store.commit((x) => { x.plans[wk] = { ...r.plan, edited: true }; }); close(); offerWeekdays(wk, s); return; }
          const ok = await confirmSheet('Swap days?', `${other.name} is already on ${fmtDate(date, { weekday: true })}. Swap the two sessions?`, { ok: 'Swap' });
          if (ok) { store.commit((x) => { x.plans[wk] = { ...E.swapSessionDates(plan, id, r.conflictId), edited: true }; }); close(); offerWeekdays(wk, s); }
        } }, h('span', fmtDate(date, { weekday: true })), h('span.small.muted', date === s.date ? 'current' : other ? other.name : ''));
      }));
  });
  void close;
}

// ---------- Session editor ----------

/** After a move, offer to make the new day permanent. */
function offerWeekdays(wk, s) {
  if (s.kind === 'cardio' || store.get().plans[wk].adapted) { toast('Session moved'); return; }
  toast('Moved for this week', { action: 'Every week', ms: 7000, onAction: () => {
    store.commit((st) => {
      st.routine = R.saveWeekdays(st.routine, st.plans[wk]);
    }, { silent: true });
    replanFrom(addDays(wk, 7));
    toast('Your plan now uses these days every week');
  } });
}

/** Rebuild every already planned week from `from` onwards. */
export function replanFrom(from) {
  for (const w of Object.keys(store.get().plans).filter((x) => x >= from).sort()) rebuildWeek(w);
}

function openEditor(wk, id) {
  const find = () => store.get().plans[wk]?.sessions.find((x) => x.id === id);
  const s0 = find();
  const before = JSON.stringify(s0);
  const body = h('div.stack');
  if (s0.kind === 'cardio') {
    const draw = () => body.replaceChildren(cardioEditor(store.get(), wk, find(), draw));
    draw();
  } else {
    const st = store.get();
    const time = h('div.small.muted');
    const fin = h('div.stack.tight');
    const drawTime = () => { const s = find(); const m = sessionMinutes(s); time.textContent = `${profileOf(store.get(), s.profileId).name} · about ${m} min${m > s.minutes ? `, over your ${s.minutes} min` : ` of ${s.minutes}`}`; time.className = `small ${m > s.minutes ? 'warn' : 'muted'}`; };
    const drawFin = () => fin.replaceChildren(...(find().cardio || []).map((c, ci) => h('div.step-row',
      h('span', `Finisher: ${actName(store.get(), c.activityId)}`),
      h('button.btn.icon.small', { type: 'button', 'aria-label': 'Shorter', onclick: () => { updatePlan(wk, (p) => E.setCardio(p, id, ci, { minutes: Math.max(5, c.minutes - 5) })); drawFin(); drawTime(); } }, icon('minus')),
      h('strong.num', `${c.minutes} min`),
      h('button.btn.icon.small', { type: 'button', 'aria-label': 'Longer', onclick: () => { updatePlan(wk, (p) => E.setCardio(p, id, ci, { minutes: c.minutes + 5 })); drawFin(); drawTime(); } }, icon('plus')))));
    body.append(time, exerciseListEditor({
      get: () => find().exercises,
      set: (xs) => updatePlan(wk, (p) => ({ ...p, sessions: p.sessions.map((x) => (x.id === id ? R.setExercises(x, xs) : x)) })),
      profile: profileOf(st, s0.profileId), goal: st.plans[wk].goal, onDraw: drawTime,
    }), fin, h('div.sheet-foot', h('button.btn.primary.block', { type: 'button', onclick: () => close() }, 'Done')));
    drawFin();
  }
  const close = sheet(s0.name, body, { onClose: () => {
    const s = find();
    if (!s || s.kind === 'cardio' || JSON.stringify(s.exercises) === JSON.stringify(JSON.parse(before).exercises)) return;
    if (s.adapted) { toast('Saved for this week'); return; }
    if (store.get().plans[wk].deload) { toast('Saved for this week. Edit a normal week to change every week.'); return; }
    keepSheet(wk, id);
  } });
}

/** "Just this week or every week?" */
function keepSheet(wk, id) {
  const name = store.get().plans[wk].sessions.find((x) => x.id === id).name;
  sheet('Keep these changes?', (close) => h('div.stack',
    h('p.muted', `Your changes to ${name} are saved for this week.`),
    h('button.btn.primary.block.big', { type: 'button', onclick: () => {
      store.commit((st) => {
        st.routine = R.saveSession(st.routine, st.plans[wk], id);
        const day = st.routine.sessions.find((d) => d.id === R.dayIdOf(st.plans[wk].sessions.find((x) => x.id === id)));
        for (const w of Object.keys(st.plans)) {
          if (w <= wk) continue;
          const s = st.plans[w].sessions.find((x) => x.kind === 'lift' && R.dayIdOf(x) === day.id);
          if (s && !st.workouts.some((x) => x.sessionId === s.id)) st.plans[w] = R.applyDay(st.plans[w], day);
        }
      });
      close();
      toast('Saved. This is now your plan every week.');
    } }, 'Use every week'),
    h('button.btn.block', { type: 'button', onclick: () => close() }, 'Just this week')));
}

function cardioEditor(st, wk, s, draw) {
  const c = s.cardio[0];
  const prof = profileOf(st, s.profileId);
  const acts = activities(st).filter((a) => E.isAvailable(a, prof));
  return h('div.stack',
    field('Activity', h('select', { onchange: (e) => { updatePlan(wk, (p) => E.setCardio(p, s.id, 0, { activityId: e.target.value })); draw(); } },
      acts.map((a) => h('option', { value: a.id, selected: a.id === c.activityId }, a.name)))),
    h('div.field', h('label', 'Intensity'), segmented({ label: 'Intensity', value: c.intensity,
      options: [{ value: 'steady', label: 'Steady' }, { value: 'intervals', label: 'Intervals' }],
      onChange: (v) => { updatePlan(wk, (p) => E.setCardio(p, s.id, 0, { intensity: v })); draw(); } })),
    h('div.row.between', h('span', 'Minutes'),
      h('div.row',
        h('button.btn.icon.small', { type: 'button', 'aria-label': 'Shorter', onclick: () => { updatePlan(wk, (p) => { const q = E.setCardio(p, s.id, 0, { minutes: Math.max(10, c.minutes - 5) }); q.sessions.find((x) => x.id === s.id).minutes = Math.max(10, c.minutes - 5); return q; }); draw(); } }, icon('minus')),
        h('strong.num', `${c.minutes} min`),
        h('button.btn.icon.small', { type: 'button', 'aria-label': 'Longer', onclick: () => { updatePlan(wk, (p) => { const q = E.setCardio(p, s.id, 0, { minutes: c.minutes + 5 }); q.sessions.find((x) => x.id === s.id).minutes = c.minutes + 5; return q; }); draw(); } }, icon('plus')))));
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
    ...planCtx(st), weekStart: wk, activities: activities(st), routine: st.routine, previousPlan: existing || null,
    deload: light || (!!existing?.deload && !existing.forGoal) || (st.lastDeloadWeek === wk && !existing?.forGoal), weightGoal: st.weightGoal?.active ? st.weightGoal : null,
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
  const g = st.weightGoal;
  const avg = recentAverage(metricSeries(st.metrics, 'weightKg'), todayFn(), 7);
  b.wl = {
    on: !!g?.active,
    existing: !!g?.active,
    currentKg: avg !== null ? Math.round(avg * 10) / 10 : null,
    targetKg: g?.targetKg ?? null,
    mode: g?.active ? 'date' : 'pace',
    targetDate: g?.targetDate ?? null,
    pacePct: g?.pacePct && W.PACES.includes(g.pacePct) ? g.pacePct : 0.5,
    baselineSteps: g?.baselineSteps ?? null,
    baselineCardioMin: g?.baselineCardioMin ?? null,
    cardioDays: g?.cardioDays ? clone(g.cardioDays) : [],
    finishers: g ? g.finishers : true,
  };
  return b;
}

export function openBuilder(wk) {
  const st0 = store.get();
  const d = draftFrom(st0, wk);
  const units = st0.settings.units;
  const body = h('div.stack');
  const errorBox = h('div');
  const feas = h('div.small');

  const updateFeas = () => {
    feas.replaceChildren();
    if (!d.wl.on) return;
    const start = d.wl.existing ? store.get().weightGoal.startKg : d.wl.currentKg;
    const r = W.checkTarget({ startKg: start, targetKg: d.wl.targetKg, targetDate: d.wl.mode === 'date' ? d.wl.targetDate : null,
      pacePct: d.wl.mode === 'pace' ? d.wl.pacePct : null, heightCm: store.get().user.heightCm }, d.wl.existing ? store.get().weightGoal.startDate : todayFn());
    if (r.status === 'invalid') { feas.append(h('span.warn', r.reason)); return; }
    const kgw = `${fromKg(r.kgPerWeek, units).toFixed(2)} ${units}`;
    const cls = r.status === 'ok' ? '.good' : '.warn';
    feas.append(h('div' + cls, `${r.pacePct.toFixed(2)}% a week (about ${kgw}/week). Target date ${fmtDate(r.targetDate, { year: true })}.`));
    if (r.status === 'ambitious') feas.append(h('div.muted', 'That\'s ambitious for exercise alone. It can work, but a slower pace is easier to keep.'));
    if (r.status === 'too_fast') {
      feas.append(h('div.warn', 'Faster than 1% of body weight a week risks losing muscle.'),
        h('button.btn.small', { type: 'button', onclick: () => { d.wl.mode = 'date'; d.wl.targetDate = r.suggestedDate; drawAll(); } },
          `Use ${fmtDate(r.suggestedDate, { year: true })} instead (0.5%/week)`));
    }
    if (r.bmiWarning) feas.append(h('div.warn', r.bmiWarning));
  };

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
      h('div.section-title', 'Weight loss'),
      h('label.check', h('input', { type: 'checkbox', checked: d.wl.on, onchange: (e) => { d.wl.on = e.target.checked; drawAll(); } }), 'Weight-loss phase (exercise only)'),
      d.wl.on ? wlSection() : h('p.small.muted', 'Adds cardio, daily steps and a weight target with weekly check-ins. Exercise only: no food tracking.'),
      errorBox,
      h('button.btn.primary.block', { type: 'button', onclick: generate }, 'Save'),
    ));
    updateFeas();
  };

  function cardioDayCard(day) {
    const st = store.get();
    return h('div.card.flat',
      h('div.row.between', h('strong', `${WEEKDAY_SHORT[day.weekday - 1]} · cardio`),
        h('input', { type: 'time', value: day.startTime || '07:00', 'aria-label': `${WEEKDAY_SHORT[day.weekday - 1]} start time`, style: { width: '8em' },
          onchange: (e) => { day.startTime = e.target.value; } })),
      segmented({ small: true, label: 'Minutes', value: day.minutes, options: [20, 30, 45, 60].map((m) => ({ value: m, label: `${m} min` })), onChange: (v) => { day.minutes = v; } }),
      h('select', { 'aria-label': 'Equipment profile', onchange: (e) => { day.profileId = e.target.value; } },
        st.profiles.map((p) => h('option', { value: p.id, selected: p.id === day.profileId }, p.name))));
  }

  function wlSection() {
    const wl = d.wl;
    const lifting = (store.get().routine?.sessions || []).map((x) => x.weekday);
    const inUnit = (kg) => (kg === null || kg === undefined ? '' : String(Math.round(fromKg(kg, units) * 10) / 10));
    return h('div.stack',
      wl.existing ? h('p.small.muted', `Phase started ${fmtDate(store.get().weightGoal.startDate, { year: true })} at ${fmtBodyWeight(store.get().weightGoal.startKg, units)}.`)
        : field(`Current weight (${units})`, numInput({ value: inUnit(wl.currentKg), label: 'Current weight', onInput: (v) => { wl.currentKg = toKg(parseNum(v), units); updateFeas(); } }),
          'From your recent weigh-ins, or enter it now.'),
      field(`Target weight (${units})`, numInput({ value: inUnit(wl.targetKg), label: 'Target weight', onInput: (v) => { wl.targetKg = toKg(parseNum(v), units); updateFeas(); } })),
      segmented({ label: 'Set by', value: wl.mode, options: [{ value: 'pace', label: 'By pace' }, { value: 'date', label: 'By date' }], onChange: (v) => { wl.mode = v; drawAll(); } }),
      wl.mode === 'date'
        ? field('Target date', h('input', { type: 'date', value: wl.targetDate || '', onchange: (e) => { wl.targetDate = e.target.value; updateFeas(); } }))
        : segmented({ label: 'Pace', value: wl.pacePct, options: W.PACES.map((p) => ({ value: p, label: `${p}%/wk` })), onChange: (v) => { wl.pacePct = v; updateFeas(); } }),
      feas,
      !wl.existing ? h('div.grid2',
        field('Daily steps now', numInput({ value: wl.baselineSteps ?? '', decimal: false, label: 'Daily steps now', placeholder: 'e.g. 6000', onInput: (v) => { wl.baselineSteps = parseNum(v); } })),
        field('Cardio min/week now', numInput({ value: wl.baselineCardioMin ?? '', decimal: false, label: 'Cardio minutes per week now', placeholder: 'e.g. 30', onInput: (v) => { wl.baselineCardioMin = parseNum(v); } }))) : null,
      h('div.field', h('label', 'Cardio days'),
        dayChips(wl.cardioDays.map((c) => c.weekday), (wd) => {
          const i = wl.cardioDays.findIndex((c) => c.weekday === wd);
          if (i >= 0) wl.cardioDays.splice(i, 1);
          else wl.cardioDays.push({ weekday: wd, minutes: 30, profileId: 'home', startTime: '07:00' });
          wl.cardioDays.sort((a, b) => a.weekday - b.weekday);
          drawAll();
        }, lifting)),
      wl.cardioDays.map((c) => cardioDayCard(c)),
      h('label.check', h('input', { type: 'checkbox', checked: wl.finishers, onchange: (e) => { wl.finishers = e.target.checked; } }), 'Add 10–15 min cardio finishers to lifting days'),
      wl.existing ? h('button.btn.small.danger', { type: 'button', onclick: async () => {
        if (await confirmSheet('End weight-loss phase?', 'Cardio and step targets stop being planned. Your history is kept.', { ok: 'End phase', danger: true })) {
          store.commit((st) => { st.weightGoal = W.endGoal(st.weightGoal, todayFn()); });
          d.wl.on = false; d.wl.existing = false; drawAll();
        }
      } }, 'End phase') : null);
  }

  async function generate() {
    errorBox.replaceChildren();
    const risk = rebuildRisk(store.get(), wk);
    if (risk) {
      const ok = await confirmSheet('Rebuild this week?', `Rebuilding replaces ${risk.join('; ')}.`, { ok: 'Rebuild' });
      if (!ok) return;
    }
    const err = (m) => { errorBox.append(h('div.banner.warn', h('span.small', m))); errorBox.scrollIntoView?.({ block: 'center' }); };
    const st = store.get();
    const today = todayFn();
    let goal = st.weightGoal;
    let newMetric = null;
    if (d.wl.on) {
      const start = d.wl.existing ? goal.startKg : d.wl.currentKg;
      const r = W.checkTarget({ startKg: start, targetKg: d.wl.targetKg, targetDate: d.wl.mode === 'date' ? d.wl.targetDate : null,
        pacePct: d.wl.mode === 'pace' ? d.wl.pacePct : null, heightCm: st.user.heightCm }, d.wl.existing ? goal.startDate : today);
      if (r.status === 'invalid') return err(r.reason);
      if (d.wl.existing) {
        goal = { ...clone(goal), targetKg: d.wl.targetKg, targetDate: r.targetDate, pacePct: Math.round(r.pacePct * 100) / 100, cardioDays: clone(d.wl.cardioDays), finishers: d.wl.finishers };
      } else {
        goal = W.createGoal({ startKg: start, targetKg: d.wl.targetKg, targetDate: r.targetDate, pacePct: Math.round(r.pacePct * 100) / 100,
          baselineSteps: d.wl.baselineSteps || 0, baselineCardioMin: d.wl.baselineCardioMin || 0, cardioDays: clone(d.wl.cardioDays),
          finishers: d.wl.finishers, stepCap: st.settings.stepCap }, today);
        const avg = recentAverage(metricSeries(st.metrics, 'weightKg'), today, 7);
        if (avg === null || Math.abs(avg - start) > 0.05) newMetric = { id: uid(), date: today, weightKg: start };
      }
    } else if (goal?.active) {
      goal = W.endGoal(goal, today);
    }
    // The plan follows the new goal. Days edited by hand keep their exercises.
    const same = (a, b) => MUSCLES.every((m) => (a[m] === 'priority') === (b[m] === 'priority'));
    const ctx = { ...planCtx(st, d.goal), focus: d.focus, supersets: !!d.supersets, finisher: !!(goal?.active && goal.finishers) };
    let routine = R.retarget(st.routine, st.builder.goal, d.goal, st.settings);
    if (!same(d.focus, st.builder.focus) || ctx.finisher !== planCtx(st).finisher) routine = R.refresh(routine, ctx);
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
      s.weightGoal = goal || null;
      if (newMetric) s.metrics.push(newMetric);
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
