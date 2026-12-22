// Plan tab: builder, week calendar, session editing, volume bars, calendar export.
import { h, segmented, sheet, toast, confirmSheet, field, numInput, empty, bar } from '../ui.js';
import * as E from '../engine.js';
import * as W from '../weight.js';
import { MUSCLES, MUSCLE_LABEL } from '../data.js';
import { buildCalendar, planEvents } from '../ics.js';
import { saveFile } from '../share.js';
import { metricSeries, recentAverage } from '../stats.js';
import { addDays, daysBetween, fmtDate, today as todayFn, weekStart, weekday, WEEKDAY_SHORT, parseNum, uid, dateForWeekday, clone } from '../util.js';
import { fmtWeight, toKg, fromKg, fmtBodyWeight } from '../units.js';
import * as store from '../store.js';
import * as R from '../routine.js';
import { setGoal } from '../game.js';
import { exerciseListEditor } from './edit.js';
import {
  library, activities, exName, actName, exById, profileOf, planFor, sessionMinutes, sessionLines,
  dayLabel, zone2For, workoutForSession, icon, actIcon, bodyFig, sessionLevels, muscleText,
} from './common.js';

let viewWeek = null;

export function render(root, ctx) {
  const st = ctx.state;
  const today = todayFn();
  const p0 = ctx.params[0];
  if (p0 && /^\d{4}-\d{2}-\d{2}$/.test(p0)) viewWeek = weekStart(p0);
  if (!viewWeek) viewWeek = weekStart(today);
  const wk = viewWeek;
  const plan = planFor(st, wk);
  ctx.setTitle('Plan');
  ctx.setActions(plan ? h('button.btn.small', { type: 'button', onclick: () => exportSheet(wk) }, 'Export') : null);

  root.append(h('div.row.between.nowrap', { style: { marginBottom: '12px' } },
    h('button.btn.icon', { type: 'button', 'aria-label': 'Previous week', onclick: () => { viewWeek = addDays(wk, -7); ctx.rerender(); } }, '‹'),
    h('div.center', h('div', { style: { fontWeight: 700 } }, wk === weekStart(today) ? 'This week' : wk === addDays(weekStart(today), 7) ? 'Next week' : `Week of ${fmtDate(wk)}`),
      h('div.small.muted', `${fmtDate(wk)} – ${fmtDate(addDays(wk, 6))}`)),
    h('button.btn.icon', { type: 'button', 'aria-label': 'Next week', onclick: () => { viewWeek = addDays(wk, 7); ctx.rerender(); } }, '›')));

  const own = !!st.routine?.active;
  if (!plan) {
    const prev = st.plans[addDays(wk, -7)];
    root.append(h('div.card', empty('No plan for this week', own ? 'Your own plan is ready to use.' : 'Get a plan built for you, or make your own.',
      h('div.stack', { style: { width: '100%' } },
        own || prev ? h('button.btn.primary.block', { type: 'button', onclick: () => { rebuildWeek(wk); toast(own ? 'Week planned from your plan' : 'Plan built from last week\'s settings'); } }, own ? 'Use my plan' : 'Same as last week')
          : h('button.btn.primary.block', { type: 'button', onclick: () => openBuilder(wk) }, 'Build it for me'),
        h('button.btn.block', { type: 'button', onclick: () => openRoutine(wk) }, own ? 'Edit my plan' : 'Make my own plan'),
        !own && prev ? h('button.btn.block', { type: 'button', onclick: () => openBuilder(wk) }, 'Change settings first') : null))));
    return;
  }
  const stack = h('div.stack');
  root.append(stack);
  stack.append(h('div.card',
    h('div.row.between.nowrap', h('div', h('h3', own ? 'My plan' : 'Auto plan'), h('div.small.muted', own ? 'Repeats every week. Weights still progress.' : 'Built for you from your goals.')),
      h('div.row.nowrap', h('span.badge.accent', goalLabel(plan.goal)), plan.deload ? h('span.badge.warn', 'Deload') : null)),
    plan.stepTarget ? h('div.small.muted', `Daily steps target: ${plan.stepTarget.toLocaleString('en-GB')}`) : null,
    h('div.row.nowrap',
      h('button.btn.small.grow' + (own ? '.primary' : ''), { type: 'button', onclick: () => openRoutine(wk) }, icon('edit'), own ? 'Edit my plan' : 'Customise plan'),
      h('button.btn.small.grow', { type: 'button', onclick: () => openBuilder(wk) }, own ? 'Goals and weeks' : 'Goals and days'))));

  const bc = blockCard(st, wk, today, ctx);
  if (bc) stack.append(bc);
  for (const w of plan.warnings || []) stack.append(h('div.banner.warn', h('span.small', w)));

  for (const s of plan.sessions) stack.append(sessionCard(st, plan, s, today, ctx));
  stack.append(volumeCard(st, plan));
}

const goalLabel = (g) => ({ muscle: 'Muscle', strength: 'Strength', general: 'General' })[g] || g;

const expanded = new Set();

function sessionCard(st, plan, s, today, ctx) {
  const done = workoutForSession(st, s.id);
  const est = sessionMinutes(s);
  const open = s.kind === 'cardio' || expanded.has(s.id) || false;
  const finisher = (s.cardio || []).find((c) => c.finisher);
  const summary = h('button.btn.ghost.small', { type: 'button', 'aria-expanded': 'false', style: { justifyContent: 'space-between', padding: 0 },
    onclick: () => { expanded.add(s.id); ctx.rerender(); } },
    h('span', `${s.exercises.length} exercise${s.exercises.length === 1 ? '' : 's'}${s.exercises.some((e) => e.group) ? ' · supersets' : ''}${finisher ? ` · ${finisher.minutes} min finisher` : ''}`), h('span.muted', 'Show ▾'));
  const head = h('div.card-head',
    s.kind === 'cardio' ? actIcon(s.cardio[0].activityId, '.lg') : bodyFig(sessionLevels(st, s), '.small-fig', `Works ${muscleText(s.exercises.map((e) => e.muscle), 10)}`),
    h('div.grow', h('div.small.muted', dayLabel(s.date, today) + (s.startTime ? ` · ${s.startTime}` : '')),
      h('h3', s.name, ' ', h('span.badge', profileOf(st, s.profileId).name))),
    h('div.small.muted.num', { title: 'Estimated / available minutes' }, s.kind === 'cardio' ? `${s.minutes} min` : `${est}/${s.minutes} min`));
  const actions = h('div.row',
    done ? h('span.badge.good', 'Done') : null,
    !done ? h('button.btn.small', { type: 'button', onclick: () => openEditor(plan.weekStart, s.id) }, icon('edit'), 'Edit') : null,
    !done ? h('button.btn.small', { type: 'button', onclick: () => openMove(plan.weekStart, s.id) }, 'Move') : null,
    !done ? (s.skipped
      ? h('button.btn.small', { type: 'button', onclick: () => updatePlan(plan.weekStart, (p) => E.unskipSession(p, s.id)) }, 'Unskip')
      : h('button.btn.small', { type: 'button', onclick: () => doSkip(plan.weekStart, s.id) }, 'Skip')) : null,
    !done && !s.skipped && s.date <= today && ctx.startWorkout ? h('button.btn.small.primary', { type: 'button', onclick: () => ctx.startWorkout(s.id) }, 'Start') : null);
  const lines = open ? h('div.stack.tight.small', sessionLines(st, s),
    s.kind !== 'cardio' && expanded.has(s.id) ? h('button.btn.ghost.small', { type: 'button', 'aria-expanded': 'true', style: { padding: 0, alignSelf: 'flex-start' }, onclick: () => { expanded.delete(s.id); ctx.rerender(); } }, 'Hide ▴') : null) : summary;
  return h('div.card', { class: [s.kind === 'cardio' ? 'cardio' : '', s.skipped ? 'skipped' : ''].join(' ') },
    head, lines, actions);
}

function volumeCard(st, plan) {
  const own = !!plan.own;
  const targets = E.weeklyTargets(plan.goal, plan.focus);
  const planned = E.plannedSetsByMuscle(plan);
  const rows = MUSCLES.map((m) => {
    const t = targets[m];
    const v = planned[m] || 0;
    const cls = v < t.min ? '.warn' : v > t.max ? '' : '.good';
    const tgt = t.min === t.max ? `${t.max}` : `${t.min}–${t.max}`;
    return h('div.vol-row', h('span', MUSCLE_LABEL[m]), bar(v, Math.max(t.max, v), { cls, label: `${MUSCLE_LABEL[m]} sets` }), h('span.num.small', `${v}/${tgt}`));
  });
  const card = h('div.card', h('div.card-head', h('h3', 'Weekly sets vs target'), h('span.tiny.muted', plan.focus ? 'direct sets' : '')), rows);
  if (plan.cardioTargetMin) {
    const c = E.plannedCardioMinutes(plan);
    card.append(h('div.hr'), h('div.vol-row', h('span', 'Cardio'), bar(c, Math.max(c, plan.cardioTargetMin), { cls: '.cardio', label: 'Cardio minutes' }), h('span.num.small', `${c}/${plan.cardioTargetMin}`)));
  }
  if (own) { card.append(h('p.tiny.muted', 'Targets are a guide for your goal. Your plan is yours.')); return card; }
  const short = MUSCLES.filter((m) => planned[m] < targets[m].min);
  if (short.length >= 2) {
    const args = {
      weekStart: plan.weekStart, goal: plan.goal, focus: plan.focus, profiles: st.profiles, library: library(st), activities: activities(st),
      settings: st.settings, supersets: !!plan.supersets, prefs: st.exercisePrefs, weightGoal: st.weightGoal?.active ? st.weightGoal : null,
      days: plan.days.map((d) => ({ weekday: weekday(d.date), profileId: d.profileId, minutes: d.minutes, startTime: d.startTime })),
    };
    const opts = plan.days.length >= 2 ? E.whatWouldHelp(args, plan) : [];
    card.append(h('div.stack.tight',
      h('p.small.muted', `${short.length} muscles are below target because the sessions are full.${opts.length ? ' What would help:' : ' Set some muscles to Minimal to make room.'}`),
      opts.map((o) => h('div.row.between.small', h('span', o.label), h('span.badge.good', `+${o.gain} sets`))),
      opts.length ? h('button.btn.small', { type: 'button', onclick: () => openBuilder(plan.weekStart) }, 'Change plan') : null));
  }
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

/** Keep sessions that already have a logged workout when a week is rebuilt. */
export function keepFinished(oldPlan, newPlan, st) {
  if (!oldPlan) return newPlan;
  const done = oldPlan.sessions.filter((s) => st.workouts.some((w) => w.sessionId === s.id));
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
  const { plan, moved, lost } = E.skipSession(st.plans[wk], id, todayFn());
  store.commit((s) => { s.plans[wk] = { ...plan, edited: true }; });
  const m = Object.values(moved).reduce((a, b) => a + b, 0);
  const l = Object.entries(lost).filter(([, n]) => n > 0);
  const lostN = l.reduce((a, [, n]) => a + n, 0);
  const sets = (n) => `${n} set${n === 1 ? '' : 's'}`;
  toast(['Skipped.', m ? `${sets(m)} moved to later sessions.` : '', lostN ? `${sets(lostN)} didn't fit this week.` : ''].filter(Boolean).join(' '));
}

function exportSheet(wk) {
  const st = store.get();
  const ahead = [0, 1, 2, 3].map((i) => addDays(wk, 7 * i)).filter((w) => st.plans[w]);
  sheet('Export to Calendar', (close) => h('div.stack',
    h('p.small.muted', `Adds sessions to Apple Calendar with an alert ${st.settings.alarmMinutes} min before. Exporting again updates the same events.`),
    h('button.btn.block', { type: 'button', onclick: () => { close(); exportIcs([wk]); } }, 'This week'),
    ahead.length > 1 ? h('button.btn.primary.block', { type: 'button', onclick: () => { close(); exportIcs(ahead); } }, `Next ${ahead.length} planned weeks`) : null,
    ahead.length <= 1 ? h('p.tiny.muted', 'Plan more weeks ahead (Goals > Plan ahead) to export several at once.') : null));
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
    h('div.card-head', h('h3', `Block: week ${i + 1} of ${b.weeks}`), b.deloadLast ? h('span.small.muted', 'deload in the last week') : null),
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
  if (s.kind === 'cardio') { toast('Session moved'); return; }
  toast('Moved for this week', { action: 'Every week', ms: 7000, onAction: () => {
    store.commit((st) => {
      st.routine = R.saveWeekdays(st.routine, st.plans[wk]);
      st.plans[wk].own = true;
    }, { silent: true });
    replanFrom(addDays(wk, 7));
    toast('Your plan now uses these days every week');
  } });
}

/** Rebuild every already planned week from `from` onwards. */
function replanFrom(from) {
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
      h('button.btn.icon.small', { type: 'button', 'aria-label': 'Shorter', onclick: () => { updatePlan(wk, (p) => E.setCardio(p, id, ci, { minutes: Math.max(5, c.minutes - 5) })); drawFin(); drawTime(); } }, '−'),
      h('strong.num', `${c.minutes} min`),
      h('button.btn.icon.small', { type: 'button', 'aria-label': 'Longer', onclick: () => { updatePlan(wk, (p) => E.setCardio(p, id, ci, { minutes: c.minutes + 5 })); drawFin(); drawTime(); } }, '+'))));
    body.append(time, exerciseListEditor({
      get: () => find().exercises,
      set: (xs) => updatePlan(wk, (p) => ({ ...p, sessions: p.sessions.map((x) => (x.id === id ? { ...x, exercises: xs } : x)) })),
      profile: profileOf(st, s0.profileId), goal: st.plans[wk].goal, onDraw: drawTime,
    }), fin, h('div.sheet-foot', h('button.btn.primary.block', { type: 'button', onclick: () => close() }, 'Done')));
    drawFin();
  }
  const close = sheet(s0.name, body, { onClose: () => {
    const s = find();
    if (!s || s.kind === 'cardio' || JSON.stringify(s.exercises) === JSON.stringify(JSON.parse(before).exercises)) return;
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
        st.plans[wk].own = true;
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

// ---------- My plan ----------

const planGoal = (st, wk) => st.plans[wk]?.goal || st.builder.goal;

/** Edit the weekly routine: days, order, exercises. Works on a draft; nothing changes until Save. */
export function openRoutine(wk) {
  const st0 = store.get();
  if (st0.routine?.active) { routineEditor(wk, clone(st0.routine)); return; }
  const plan = st0.plans[wk] || st0.plans[addDays(wk, -7)];
  sheet('Make your own plan', (close) => {
    const go = (r) => { close(); routineEditor(wk, r); };
    const opt = (title, hint, r) => h('button.list-btn', { type: 'button', onclick: () => go(r()) }, h('span', h('div.ex-name', title), h('div.small.muted', hint)), h('span.muted', '›'));
    return h('div',
      st0.routine?.sessions.length ? opt('Use my saved plan', `${st0.routine.sessions.length} days, last used before the auto plan`, () => ({ ...clone(st0.routine), active: true })) : null,
      plan && !plan.deload ? opt('Start from this plan', 'Keep what you have and change what you like', () => R.routineFromPlan(plan)) : null,
      opt('Start from blank', 'Name your days and pick every exercise', () => ({ active: true, sessions: [R.newDay(1, { name: 'Day 1', profileId: st0.builder.days[0]?.profileId || st0.profiles[0].id })] })));
  });
}

function routineEditor(wk, r) {
  const start = JSON.stringify(r);
  let openId = r.sessions.length === 1 ? r.sessions[0].id : null;
  let saved = false;
  const body = h('div.stack');
  const errors = h('div.stack.tight', { role: 'alert' });
  const goal = planGoal(store.get(), wk);
  const est = (d) => Math.round(E.estimateSessionSec({ kind: 'lift', exercises: d.exercises }) / 60);

  const draw = () => {
    const st = store.get();
    r.sessions.sort((a, b) => a.weekday - b.weekday);
    const free = R.freeWeekdays(r);
    const add = (src) => { const d = R.newDay(free[0], src ? { ...src, name: `${src.name} copy` } : { name: `Day ${r.sessions.length + 1}`, profileId: r.sessions[0]?.profileId || st.profiles[0].id, minutes: r.sessions[0]?.minutes || 60 }); r.sessions.push(d); openId = d.id; draw(); };
    body.replaceChildren(
      h('p.small.muted', 'This repeats every week. The app still suggests your weights and reps.'),
      ...r.sessions.map((d) => dayEditor(d, st, free, add)),
      free.length ? h('button.btn.block', { type: 'button', onclick: () => add(null) }, '+ Add a day') : null,
      errors,
      h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: save }, 'Save my plan')),
      st.routine?.active ? h('button.link-btn', { type: 'button', onclick: toAuto }, 'Go back to the auto plan') : '');
  };

  function dayEditor(d, st, free, add) {
    const open = d.id === openId;
    const sub = h('div.small.muted');
    const setSub = () => { sub.textContent = d.exercises.length ? `${WEEKDAY_SHORT[d.weekday - 1]} · ${d.exercises.length} exercise${d.exercises.length > 1 ? 's' : ''} · about ${est(d)} min` : `${WEEKDAY_SHORT[d.weekday - 1]} · no exercises yet`; };
    const fig = h('span');
    const setFig = () => fig.replaceChildren(bodyFig(sessionLevels(st, d), '.small-fig'));
    const title = h('div.ex-name', d.name);
    setSub(); setFig();
    return h('section.card.flat', { 'aria-label': d.name },
      h('button.edit-main', { type: 'button', 'aria-expanded': String(open), onclick: () => { openId = open ? null : d.id; draw(); } }, fig, h('span.grow', title, sub), h('span.muted', open ? '▴' : '▾')),
      open ? h('div.stack',
        field('Name', h('input', { type: 'text', value: d.name, maxlength: '40', oninput: (e) => { d.name = e.target.value.trim() || 'Workout'; title.textContent = d.name; } })),
        h('div.field', h('label', 'Day'), dayChips([d.weekday], (w) => { d.weekday = w; draw(); }, [1, 2, 3, 4, 5, 6, 7].filter((w) => w !== d.weekday && !free.includes(w)))),
        h('div.grid2',
          field('Where', h('select', { onchange: (e) => { d.profileId = e.target.value; draw(); } }, st.profiles.map((p) => h('option', { value: p.id, selected: p.id === d.profileId }, p.name)))),
          field('Start time', h('input', { type: 'time', value: d.startTime, onchange: (e) => { d.startTime = e.target.value || d.startTime; } }))),
        h('div.field', h('label', 'Time available'), segmented({ small: true, label: 'Time available', value: d.minutes, options: MINUTES.map((m) => ({ value: m, label: `${m} min` })), onChange: (v) => { d.minutes = v; } })),
        h('div.field', h('label', 'Exercises'), exerciseListEditor({ get: () => d.exercises, set: (xs) => { d.exercises = xs; }, profile: profileOf(st, d.profileId), goal, onDraw: () => { setSub(); setFig(); } })),
        h('div.row',
          free.length && d.exercises.length ? h('button.btn.small', { type: 'button', onclick: () => add(d) }, 'Copy day') : null,
          r.sessions.length > 1 ? h('button.btn.small.danger', { type: 'button', onclick: () => { r.sessions = r.sessions.filter((x) => x !== d); openId = null; draw(); toast(`${d.name} removed`, { action: 'Undo', onAction: () => { if (R.freeWeekdays(r).includes(d.weekday)) { r.sessions.push(d); draw(); } } }); } }, 'Remove day') : null)) : null);
  }

  function save() {
    const errs = R.routineErrors(r);
    errors.replaceChildren(...errs.map((m) => h('div.banner.warn', h('span.small', m))));
    if (errs.length) { errors.scrollIntoView({ block: 'center' }); return; }
    saved = true;
    const thisWk = weekStart(todayFn());
    store.commit((s) => {
      s.routine = { active: true, sessions: r.sessions };
      if (!s.game.custom) s.game.goals = setGoal(s.game.goals, thisWk, r.sessions.length);
    }, { silent: true });
    if (wk >= thisWk) rebuildWeek(wk);
    replanFrom(thisWk);
    close();
    toast('Your plan is saved');
  }

  async function toAuto() {
    if (!(await confirmSheet('Go back to the auto plan?', 'The app will build your weeks again. Your own plan is kept, so you can switch back any time.', { ok: 'Use auto plan' }))) return;
    saved = true;
    store.commit((s) => { s.routine.active = false; }, { silent: true });
    replanFrom(weekStart(todayFn()));
    close();
    toast('Auto plan is on');
  }

  draw();
  const close = sheet('My plan', body, { onClose: () => {
    if (saved || JSON.stringify(r) === start) return;
    toast('Plan changes not saved', { action: 'Keep editing', ms: 8000, onAction: () => routineEditor(wk, r) });
  } });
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
        h('button.btn.icon.small', { type: 'button', 'aria-label': 'Shorter', onclick: () => { updatePlan(wk, (p) => { const q = E.setCardio(p, s.id, 0, { minutes: Math.max(10, c.minutes - 5) }); q.sessions.find((x) => x.id === s.id).minutes = Math.max(10, c.minutes - 5); return q; }); draw(); } }, '−'),
        h('strong.num', `${c.minutes} min`),
        h('button.btn.icon.small', { type: 'button', 'aria-label': 'Longer', onclick: () => { updatePlan(wk, (p) => { const q = E.setCardio(p, s.id, 0, { minutes: c.minutes + 5 }); q.sessions.find((x) => x.id === s.id).minutes = c.minutes + 5; return q; }); draw(); } }, '+'))));
}

// ---------- Rebuild helpers ----------

/** Rebuild a week from the saved builder settings, keeping choices from the existing plan. */
export function rebuildWeek(wk, { deload } = {}) {
  const st = store.get();
  const existing = st.plans[wk];
  const plan = E.buildWeek({
    weekStart: wk, goal: st.builder.goal, focus: st.builder.focus, days: st.builder.days, profiles: st.profiles,
    library: library(st), activities: activities(st), settings: st.settings, supersets: !!st.builder.supersets, prefs: st.exercisePrefs,
    previousPlan: existing || st.plans[addDays(wk, -7)] || null, routine: st.routine,
    deload: deload ?? (!!existing?.deload || st.lastDeloadWeek === wk),
    weightGoal: st.weightGoal?.active ? st.weightGoal : null,
  });
  for (const s of plan.sessions) if (st.routine?.active && existing?.sessions.find((x) => x.id === s.id)?.skipped) s.skipped = true;
  const kept = keepFinished(existing, plan, st);
  store.commit((s) => { s.plans[wk] = kept; });
  return kept;
}

// ---------- Builder ----------

const MINUTES = [30, 45, 60, 90];

function draftFrom(st, wk) {
  const plan = planFor(st, wk);
  const b = clone(st.builder);
  const own = !!st.routine?.active;
  b.own = own;
  if (plan) {
    b.goal = plan.goal;
    b.focus = { ...plan.focus };
    b.supersets = !!plan.supersets;
    b.weeks = 1;
    if (!own && !plan.own) b.days = plan.days.map((d) => ({ weekday: weekday(d.date), profileId: d.profileId, minutes: d.minutes, startTime: d.startTime }));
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
      d.own ? h('div.banner.info', h('span.small', 'You\'re using your own plan, so its days and exercises stay as they are.')) : null,
      d.own ? null : [h('div.section-title', 'Focus per muscle'),
      h('button.btn.small', { type: 'button', 'aria-expanded': String(!!d.showFocus), onclick: () => { d.showFocus = !d.showFocus; drawAll(); } },
        d.showFocus ? 'Hide muscles' : `Customise muscles (${focusSummary(d.focus)})`),
      !d.showFocus ? null : h('div.stack.tight', MUSCLES.map((m) => h('div.row.between.nowrap', h('span', { style: { minWidth: '6.5em' } }, MUSCLE_LABEL[m]),
        h('div.grow', segmented({ small: true, label: `${MUSCLE_LABEL[m]} focus`, value: d.focus[m] || 'maintain',
          options: [{ value: 'priority', label: 'Priority' }, { value: 'maintain', label: 'Maintain' }, { value: 'minimal', label: 'Minimal' }],
          onChange: (v) => { d.focus[m] = v; } }))))),
      h('div.section-title', 'Training days'),
      dayChips(d.days.map((x) => x.weekday), (wd) => {
        const i = d.days.findIndex((x) => x.weekday === wd);
        if (i >= 0) d.days.splice(i, 1);
        else {
          const last = d.days[d.days.length - 1] || { profileId: 'gym', minutes: 60, startTime: '18:00' };
          d.days.push({ weekday: wd, profileId: last.profileId, minutes: last.minutes, startTime: last.startTime });
          d.wl.cardioDays = d.wl.cardioDays.filter((c) => c.weekday !== wd);
        }
        d.days.sort((a, b) => a.weekday - b.weekday);
        drawAll();
      }),
      h('div.small.muted', `${d.days.length} days selected (2–6).`),
      d.days.map((day) => dayCard(day, true)),
      h('label.check', h('input', { type: 'checkbox', checked: !!d.supersets, onchange: (e) => { d.supersets = e.target.checked; } }),
        h('span', 'Use supersets ', h('span.small.muted', '(pair opposing muscles back to back to fit more into short sessions)')))],
      h('div.section-title', 'Plan ahead'),
      segmented({ label: 'Weeks to plan', value: d.weeks || 1, options: [1, 4, 5, 6].map((n) => ({ value: n, label: n === 1 ? 'This week' : `${n} weeks` })),
        onChange: (v) => { d.weeks = v; if (v > 1 && d.deloadLast === undefined) d.deloadLast = true; drawAll(); } }),
      (d.weeks || 1) > 1 ? h('label.check', h('input', { type: 'checkbox', checked: d.deloadLast !== false, onchange: (e) => { d.deloadLast = e.target.checked; } }),
        h('span', 'Make the last week a deload ', h('span.small.muted', '(lighter week to recover)'))) : null,
      h('div.section-title', 'Weight loss'),
      h('label.check', h('input', { type: 'checkbox', checked: d.wl.on, onchange: (e) => { d.wl.on = e.target.checked; drawAll(); } }), 'Weight-loss phase (exercise only)'),
      d.wl.on ? wlSection() : h('p.small.muted', 'Adds cardio, daily steps and a weight target with weekly check-ins. Exercise only: no food tracking.'),
      errorBox,
      h('button.btn.primary.block', { type: 'button', onclick: generate }, 'Build plan'),
    ));
    updateFeas();
  };

  function dayCard(day, lifting) {
    const st = store.get();
    return h('div.card.flat',
      h('div.row.between', h('strong', WEEKDAY_SHORT[day.weekday - 1] + (lifting ? '' : ' · cardio')),
        h('input', { type: 'time', value: day.startTime || (lifting ? '18:00' : '07:00'), 'aria-label': `${WEEKDAY_SHORT[day.weekday - 1]} start time`, style: { width: '8em' },
          onchange: (e) => { day.startTime = e.target.value; } })),
      segmented({ small: true, label: 'Minutes', value: day.minutes, options: (lifting ? MINUTES : [20, 30, 45, 60]).map((m) => ({ value: m, label: `${m} min` })), onChange: (v) => { day.minutes = v; } }),
      h('select', { 'aria-label': 'Equipment profile', onchange: (e) => { day.profileId = e.target.value; } },
        st.profiles.map((p) => h('option', { value: p.id, selected: p.id === day.profileId }, p.name))));
  }

  function wlSection() {
    const wl = d.wl;
    const lifting = d.own ? store.get().routine.sessions.map((x) => x.weekday) : d.days.map((x) => x.weekday);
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
      wl.cardioDays.map((c) => dayCard(c, false)),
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
    if (!d.own && (d.days.length < 2 || d.days.length > 6)) return err('Pick between 2 and 6 training days.');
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
    const existing = st.plans[wk];
    const previous = existing || st.plans[addDays(wk, -7)] || null;
    const plan = E.buildWeek({
      weekStart: wk, goal: d.goal, focus: d.focus, days: d.days, profiles: st.profiles, library: library(st),
      activities: activities(st), settings: st.settings, supersets: !!d.supersets, prefs: st.exercisePrefs, previousPlan: previous, deload: !!existing?.deload || st.lastDeloadWeek === wk,
      weightGoal: goal?.active ? goal : null, routine: st.routine,
    });
    // Further weeks of a block, chained so exercise choices carry over; optional deload last.
    const weeks = d.weeks || 1;
    const extra = [];
    let prev = plan;
    for (let i = 1; i < weeks; i++) {
      const w = addDays(wk, 7 * i);
      const p = E.buildWeek({
        weekStart: w, goal: d.goal, focus: d.focus, days: d.days, profiles: st.profiles, library: library(st), activities: activities(st),
        settings: st.settings, supersets: !!d.supersets, prefs: st.exercisePrefs, previousPlan: st.plans[w] || prev,
        deload: !!d.deloadLast && i === weeks - 1, weightGoal: goal?.active ? goal : null, routine: st.routine,
      });
      extra.push([w, keepFinished(st.plans[w], p, st)]);
      prev = p;
    }
    if (extra.some(([w]) => st.plans[w]?.edited)) {
      const ok = await confirmSheet('Replace planned weeks?', 'Some of the following weeks already have plans with your edits. They will be rebuilt.', { ok: 'Replace' });
      if (!ok) return;
    }
    store.commit((s) => {
      s.builder = { ...s.builder, goal: d.goal, focus: { ...d.focus }, days: clone(d.days), supersets: !!d.supersets, weeks, deloadLast: !!d.deloadLast };
      if (!d.own && !s.game.custom) s.game.goals = setGoal(s.game.goals, wk, d.days.length);
      s.weightGoal = goal || null;
      if (newMetric) s.metrics.push(newMetric);
      s.plans[wk] = keepFinished(existing, plan, s);
      for (const [w, p] of extra) s.plans[w] = p;
      s.block = weeks > 1 ? { startWeek: wk, weeks, deloadLast: !!d.deloadLast } : (s.block && wk >= s.block.startWeek && wk < addDays(s.block.startWeek, 7 * s.block.weeks) ? null : s.block);
      if (weeks > 1 && d.deloadLast) s.lastDeloadWeek = addDays(wk, 7 * (weeks - 1));
    });
    closeSheet();
    toast(weeks > 1 ? `${weeks}-week block planned` : 'Plan built');
  }

  drawAll();
  const closeSheet = sheet(d.own ? 'Goals and weeks' : `Build week of ${fmtDate(wk)}`, body);
}

function focusSummary(focus) {
  const pri = MUSCLES.filter((m) => focus[m] === 'priority').map((m) => MUSCLE_LABEL[m]);
  const min = MUSCLES.filter((m) => focus[m] === 'minimal').map((m) => MUSCLE_LABEL[m]);
  if (!pri.length && !min.length) return 'all Maintain';
  return [pri.length ? `Priority: ${pri.join(', ')}` : null, min.length ? `Minimal: ${min.join(', ')}` : null].filter(Boolean).join(' · ');
}

function dayChips(selected, onToggle, disabled = []) {
  return h('div.row', { role: 'group', 'aria-label': 'Days' }, WEEKDAY_SHORT.map((label, i) => {
    const wd = i + 1;
    return h('button.chip', { type: 'button', 'aria-pressed': String(selected.includes(wd)), disabled: disabled.includes(wd),
      style: disabled.includes(wd) ? { opacity: 0.35 } : undefined, onclick: () => onToggle(wd) }, label);
  }));
}

export { dateForWeekday };
