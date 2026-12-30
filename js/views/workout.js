// Full-screen workout logger with the rest timer pinned at the bottom.
import { h, sheet, toast, confirmSheet, field, numInput, segmented, dragToReorder } from '../ui.js';
import * as store from '../store.js';
import * as E from '../engine.js';
import * as T from '../timer.js';
import * as L from '../loading.js';
import * as R from '../routine.js';
import { cardsAfter, openSessions, pastId, restOn, upNext } from '../rotation.js';
import { DEFAULT_REST } from '../schema.js';
import { hurtsSheet } from './away.js';
import { keepAwake, allowSleep } from '../wakelock.js';
import { attempts, activeGoals, fromNone } from '../goals.js';
import { moreReps, nearLifts } from '../ready.js';
import { lighterSoon, maxKgAt, nextFor, soon, wentLight } from '../steps.js';
import { earnedCard, shortCard, winResult } from './steps.js';
import { firstTry, winOf, winSet, winState } from '../win.js';
import * as D from '../day.js';
import { goalTitle, goalVerdict, liftsList, readyText } from './goals.js';
import { detectPRs, e1rmSeries, isWorking, putWorkout, recomputeAllPRs, workoutVolume } from '../stats.js';
import { LEGS, MUSCLES, MUSCLE_LABEL, STRENGTH_EQUIPMENT, dayName, eitherBar, inSeconds, isAssisted, isMain, isTimed } from '../data.js';
import { quickName } from '../quick.js';
import { barText, countHelp, countLine, repsUnit, sideOf, weightUnit } from '../counting.js';
import { displayWeight, toKg, fmtWeight, fmtVolume, loadKind, loadText, gridOf, increment, nextRung, countText, rangeText, setText, setsText, usesWeight } from '../units.js';
import { today as todayFn, addDays, weekStart, uid, fmtDuration, fmtDate, parseNum, clone } from '../util.js';
import { activities, exName, actName, exById, profileOf, supersetLabels, exIcon, actIcon, icon, exerciseInfo, howBtn, streakOf, dragGrip, planCtx, muscleText, library, goalLine } from './common.js';
import { exercisePicker, musclePick, swapPicker } from './edit.js';
import { recordsCard } from './history.js';

const root = () => document.getElementById('overlay');
let open = false;
let ticker = null;
let scrollToNext = false;
let focusEx = null; // exercise the user chose to work on; null = in order
let lastLogged = null; // [i, j] of the set just ticked, for Undo
let picked = null; // {i, j, exId} of a set tapped in the list: it's in the panel, to log or to correct
let holdPhase = null; // to hear when a hold starts
let heldFor = null; // what the last hold was meant to be, so undoing one stopped early puts it back
let lastDoneAt = 0;
const intervalPhase = {};

const aw = () => store.get().activeWorkout;
const units = () => store.get().settings.units;

function commitAW(fn, { rerender = false } = {}) {
  // Save immediately: iOS can close a backgrounded web app at any moment.
  store.commit((st) => { fn(st.activeWorkout, st); }, { silent: true, flush: true });
  if (rerender) render();
}

export const isOpen = () => open;

// ---------- Starting ----------

function findSession(st, sessionId) {
  for (const p of Object.values(st.plans)) {
    const s = p.sessions.find((x) => x.id === sessionId);
    if (s) return { plan: p, session: s };
  }
  return { plan: null, session: null };
}

/** Estimated one-rep best over the last six weeks. */
const bestNow = (st, exId) => Math.max(0, ...e1rmSeries(exId, st.workouts).filter((p) => p.x > addDays(todayFn(), -42)).map((p) => p.y));

function makeEntry(st, ex, planned, { deload = false, profile = null, warmups = false, today = todayFn(), past = false } = {}) {
  const goal = planned.goal || st.builder.goal;
  // A range in reps is no use for a hold.
  const fits = planned.repMin && (planned.test || !isTimed(ex.id) || planned.repMax >= 20);
  const rr = fits ? planned : E.repRest(goal, ex.type, ex.id, st.settings);
  const nSets = planned.sets || 3;
  const tries = planned.test ? attempts(planned.test, bestNow(st, ex.id), ex, st.settings.units) : null;
  const sug = tries ? { kg: tries[tries.length - 1].kg, reps: tries.map((t) => t.reps), reason: planned.test.kind === 'reps' ? 'test_reps' : 'test' } : nextFor(st, ex, { sets: nSets, repMin: rr.repMin, repMax: rr.repMax }, { deload, profile, today });
  // The first time with a barbell starts at the bar and builds up. What was lifted on a past day isn't known.
  const fromBar = !sug && !past && loadKind(ex) === 'barbell' && L.barOnly(st.settings, ex.id) > 0;
  const sets = Array.from({ length: nSets }, (_, i) => ({ kg: tries ? tries[i].kg : sug ? sug.kg : fromBar ? L.barOnly(st.settings) : null, reps: sug ? sug.reps[i] : fromBar ? rr.repMax : null, done: false, warmup: false }));
  if (warmups && sug) {
    sets.unshift(...L.warmupSets(sug.kg, loadKind(ex), st.settings.units, st.settings.barKg).map((w) => ({ ...w, done: false, warmup: true })));
  }
  return {
    exId: ex.id, muscle: ex.primary, repMin: rr.repMin, repMax: rr.repMax, group: planned.group || null,
    restSec: rr.restSec ?? st.settings.restOverrides?.[ex.id] ?? st.settings.restDefaults?.[ex.type] ?? DEFAULT_REST[ex.type],
    note: '', suggestion: sug, sets, ...(isTimed(ex.id) ? { timed: true } : {}), ...(planned.test ? { test: planned.test } : {}), ...(deload ? { eased: true } : {}),
    ...(planned.was ? { was: planned.was.exId } : {}),
  };
}

/** Bodyweight exercises someone has asked to add weight to in this workout. */
const addedWeight = new Set();
/** Does this exercise show a weight? Bodyweight ones only do once some's been added, today or last time. */
const weighted = (st, w, e, ex) => usesWeight(ex, profileForSwap(st, w).equipment) || addedWeight.has(e.exId) || e.sets.some((s) => s.kg > 0);

/** Under a bodyweight exercise: add a weight, or take it off again. */
function addedLine(st, w, e, i, ex) {
  if (!ex || e.test?.kind === 'reps' || usesWeight(ex, profileForSwap(st, w).equipment)) return null;
  const on = weighted(st, w, e, ex);
  return h('button.link-btn.added', { type: 'button', onclick: () => {
    if (on) addedWeight.delete(e.exId); else addedWeight.add(e.exId);
    commitAW((a) => { if (on) for (const s of a.exercises[i].sets) if (!s.done) s.kg = null; }, { rerender: true });
    if (!on) root().querySelector('.dock input')?.focus();
  } }, icon(on ? 'minus' : 'plus'), on ? 'Remove weight' : 'Add weight');
}

/** Work on this exercise first. */
function focusOn(exId) {
  const i = exId ? aw().exercises.findIndex((e) => e.exId === exId) : -1;
  if (i >= 0) { focusEx = i; scrollToNext = true; }
}

/** Put one set in the panel, done or not. */
function pick(i, j) {
  const e = aw().exercises[i];
  picked = { i, j, exId: e.exId };
  if (!e.sets[j].done) focusEx = i; // correcting one doesn't change what's next
  scrollToNext = true;
  render();
}

/** Start a planned session (optionally shortened to `minutes`, or with the `first` exercise up front) or an empty workout. `quick` is a stand-alone session. */
export async function startWorkout(sessionId, { minutes = null, quick = null, equipment = null, first = null } = {}) {
  const st = store.get();
  const cur = st.activeWorkout;
  if (cur) {
    if (!quick && (sessionId ? cur.sessionId === sessionId : !cur.sessionId)) { focusOn(first); openOverlay(); return; }
    const ok = cur.editingId ? await confirmSheet('Unsaved changes', `You were changing “${cur.name}” from ${fmtDate(cur.date)} and didn't save. Discard the changes and start?`, { ok: 'Discard and start', danger: true })
      : await confirmSheet('Workout in progress', `You have “${cur.name}” in progress. Discard it and start a new one?`, { ok: 'Discard and start', danger: true });
    if (!ok) { openOverlay(); return; }
  }
  const found = sessionId ? findSession(st, sessionId) : { plan: null, session: null };
  const plan = found.plan;
  const session = quick || (found.session && minutes ? E.shortenSession(found.session, minutes, plan.focus, E.paceOf(st.workouts)) : found.session);
  const deload = !!(plan?.deload || quick?.deload);
  // A quick workout with a place's kit is done at that place.
  const kit = (xs) => STRENGTH_EQUIPMENT.filter((t) => t !== 'bodyweight' && xs.includes(t)).join();
  const profile = session?.profileId ? profileOf(st, session.profileId) : equipment ? st.profiles.find((p) => kit(p.equipment) === kit(equipment)) || null : null;
  const w = {
    id: uid(), date: todayFn(), startedAt: Date.now(), sessionId: session?.id || null, named: !!quick, ...(quick?.extra ? { extra: true } : {}), ...(quick?.mine ? { mine: quick.mine } : {}), ...(equipment ? { equipment } : {}),
    name: session?.name || 'Workout', goal: quick?.goal || session?.heft || plan?.goal || st.builder.goal, profileId: profile?.id || null, deload,
    note: '', exercises: [], cardio: [],
  };
  if (session) {
    let warmed = false;
    for (const pe of session.exercises) {
      const ex = exById(st, pe.exId);
      if (!ex) continue;
      const warm = st.settings.autoWarmups && !warmed && !(quick && quick.minutes <= 20 && !quick.warm) && ex.type === 'compound' && ['barbell', 'dumbbell', 'machine'].includes(loadKind(ex));
      const entry = makeEntry(st, ex, { ...pe, goal: w.goal }, { deload, profile, warmups: warm });
      if (warm) warmed = true; // the first big lift, or none: never a later one because this one is new
      w.exercises.push(entry);
    }
  }
  store.commit((s) => { s.activeWorkout = w; s.timer = null; }, { silent: true, flush: true });
  focusEx = null; lastLogged = null; picked = null; openCards = new Set(); addedWeight.clear();
  focusOn(first);
  scrollToNext = true;
  openOverlay();
}

const newCardio = () => ({ activityId: 'walk', minutes: 20, intensity: 'steady', finisher: false, done: false, timerStart: null, interval: null });

/** Only one at a time: false, and says so, while another's running. */
function canEdit() {
  const cur = store.get().activeWorkout;
  if (cur && !cur.editingId) toast('Finish or discard the current workout first');
  return !cur || !!cur.editingId;
}

export function editWorkout(id) {
  const w = store.get().workouts.find((x) => x.id === id);
  if (!w || !canEdit()) return;
  const copy = clone(w);
  copy.editingId = w.id;
  copy.exercises = copy.exercises.map((e) => ({ ...e, suggestion: null }));
  copy.cardio = (copy.cardio || []).map((c) => ({ ...c, done: true }));
  openEdit(copy);
}

/** A workout that was done but not logged. dayId: which one in the plan, or of their own, with what it would have asked for that day filled in, or null for an empty one. */
export function logPast(date, dayId = null) {
  if (!canEdit()) return;
  const now = store.get();
  const st = { ...now, workouts: now.workouts.filter((w) => w.date <= date) };
  const own = dayId && st.mine.find((x) => x.id === dayId);
  const d = own || (dayId && st.routine.sessions.find((x) => x.id === dayId));
  const id = uid();
  const o = { profile: d ? profileOf(st, d.profileId) : null, deload: !!st.plans[weekStart(date)]?.deload, today: date, past: true };
  const exercises = (d?.exercises || []).filter((e) => exById(st, e.exId)).map((e) => makeEntry(st, exById(st, e.exId), { ...e, goal: d.heft || st.builder.goal }, o));
  openEdit({ id, editingId: id, adding: true, date, sessionId: d && !own ? pastId(now, d.id, date) : null, ...(own ? { mine: own.id } : {}), profileId: d?.profileId || null, place: d?.profileId || null, name: d?.name || 'Workout', note: '', cardio: [],
    exercises: exercises.map((e) => ({ ...e, suggestion: null, sets: e.sets.map((s) => ({ ...s, done: true })) })) });
}

function openEdit(w) {
  focusEx = null; lastLogged = null; picked = null; openCards = new Set();
  asOpened = contents(w);
  store.commit((s) => { s.activeWorkout = w; s.timer = null; }, { silent: true });
  openOverlay();
}
/** What was there when a past workout was opened, so leaving only asks when something's changed. */
let asOpened = null;
const contents = (w) => JSON.stringify([w.date, w.name, w.note || '', w.exercises, w.cardio]);

/** A past workout is saved or left as it was: it's never left half changed behind the app. */
async function leaveEdit() {
  const w = aw();
  if (contents(w) !== asOpened && !(await confirmSheet(w.adding ? 'Leave without adding it?' : 'Discard your changes?', w.adding ? 'This workout won\'t be saved.' : `${w.name} stays as it was.`, { ok: w.adding ? 'Leave' : 'Discard', danger: true }))) return;
  store.commit((s) => { s.activeWorkout = null; s.timer = null; }, { silent: true, flush: true });
  closeOverlay();
}

// ---------- Overlay lifecycle ----------

export function openOverlay() {
  if (!aw()) return;
  open = true;
  const el = root();
  el.hidden = false;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Workout');
  document.body.style.overflow = 'hidden';
  // A finger lifting counts as a tap for sound; a finger landing doesn't.
  for (const ev of ['pointerup', 'click']) el.addEventListener(ev, T.unlockAudio);
  keepAwake();
  render();
  clearInterval(ticker);
  ticker = setInterval(tick, 250);
  store.commit(() => {}); // hide the resume bar behind
}

export function closeOverlay() {
  open = false;
  clearInterval(ticker);
  root().hidden = true;
  root().replaceChildren();
  document.body.style.overflow = '';
  allowSleep();
  store.commit(() => {}); // refresh the tab view behind
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && open) tick();
});

// ---------- Set order (supersets alternate) ----------

/** All sets in the order they should be done: [exerciseIndex, setIndex]. Superset partners alternate. */
export function setOrder(exercises) {
  const out = [];
  for (let i = 0; i < exercises.length; i++) {
    const e = exercises[i];
    const p = exercises[i + 1];
    if (e.group && p && p.group === e.group) {
      // Warm-ups first, then working sets back to back.
      const only = (x, is) => x.sets.flatMap((s, j) => (is(s) ? [j] : []));
      for (const n of [i, i + 1]) for (const j of only(exercises[n], (s) => s.warmup)) out.push([n, j]);
      const [a, b] = [only(e, isMain), only(p, isMain)];
      for (let k = 0; k < Math.max(a.length, b.length); k++) { if (k < a.length) out.push([i, a[k]]); if (k < b.length) out.push([i + 1, b[k]]); }
      i++;
    } else for (let j = 0; j < e.sets.length; j++) out.push([i, j]);
  }
  return out;
}

/** The set the Done button logs: the chosen exercise first, then the first unfinished set in order. */
function nextSet(w) {
  const todo = setOrder(w.exercises).filter(([i, j]) => !w.exercises[i].sets[j].done);
  if (focusEx !== null && w.exercises[focusEx]) {
    const p = partnerIndex(w, focusEx);
    const own = todo.find(([i]) => i === focusEx || i === p);
    if (own) return own;
    focusEx = null;
  }
  return todo[0] || null;
}

/** The set that was tapped, while it's still there. */
const pickedSet = (w) => (picked && w.exercises[picked.i]?.exId === picked.exId ? w.exercises[picked.i].sets[picked.j] || null : null);
/** The set in the panel: the one that was tapped, or else the next one to do. */
const inPanel = (w) => (pickedSet(w) ? [picked.i, picked.j] : nextSet(w));

function partnerIndex(w, i) {
  const g = w.exercises[i].group;
  if (!g) return -1;
  if (w.exercises[i + 1]?.group === g) return i + 1;
  if (w.exercises[i - 1]?.group === g) return i - 1;
  return -1;
}

// ---------- Rendering ----------

let dockEl = null;
let restEl = null;
let elapsedEl = null;
let openCards = new Set(); // extra cards opened while editing a past workout

function render() {
  const w = aw();
  const el = root();
  if (!w) { closeOverlay(); return; }
  const scroll = el.scrollTop;
  const st = store.get();
  elapsedEl = h('span.small.muted.num', '');
  const work = w.exercises.flatMap((e) => e.sets.filter(isMain));
  const total = work.length + w.cardio.length;
  const done = work.filter((s) => s.done).length + w.cardio.filter((c) => c.done).length;
  const head = h('div.ov-head',
    h('div.row.nowrap',
      w.editingId ? h('button.btn.icon.round', { type: 'button', onclick: leaveEdit, 'aria-label': 'Close without saving' }, icon('close'))
        : h('button.btn.icon.round', { type: 'button', onclick: closeOverlay, 'aria-label': 'Minimise workout' }, icon('chev_d')),
      h('button.ov-title', { type: 'button', onclick: renameSheet, 'aria-label': `Rename workout ${w.name}` },
        h('div.ex-name', w.name),
        w.editingId ? h('span.small.muted', `${w.adding ? 'Adding' : 'Editing'} ${fmtDate(w.date, { weekday: true })}`) : h('span.small.muted', w.deload ? h('span.warn', 'Lighter week · ') : null, elapsedEl, total ? ` · ${done} of ${total}` : '', total && !w.deload ? h('span.word', ' done') : null)),
      w.editingId ? null : h('button.btn.icon.round', { type: 'button', 'aria-label': 'Change muscles', onclick: editMuscles }, icon('edit')),
      h('button.btn.small' + (w.editingId || (done && done === total) ? '.primary' : ''), { type: 'button', onclick: finish }, w.editingId ? 'Save' : 'Finish')),
    w.editingId ? null : h('div.ov-progress', { role: 'progressbar', 'aria-label': 'Sets done', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(done) }, h('i', { style: { width: `${total ? (done / total) * 100 : 0}%` } })));
  const body = h('div.ov-body', { class: w.editingId ? 'editing' : '' });
  const next = w.editingId ? null : inPanel(w);
  const labels = supersetLabels(w.exercises);
  const partner = next ? partnerIndex(w, next[0]) : -1;
  const list = h('div.ex-list');
  w.exercises.forEach((e, i) => {
    const open = w.editingId ? openCards.has(i) || w.exercises.length <= 2 : next ? i === next[0] || i === partner : openCards.has(i);
    list.append(open ? exerciseCard(st, w, e, i, next, labels[i]) : collapsedCard(st, w, e, i, labels[i]));
  });
  dragToReorder(list, reorder);
  if (w.editingId) body.append(field('Date', h('input', { type: 'date', value: w.date, max: todayFn(), onchange: (ev) => { const d = ev.target.value; if (d && d <= todayFn()) commitAW((a) => { a.date = d; }); render(); } }), w.adding && w.exercises.length ? 'Filled in with what it asked for. Change anything that was different.' : null));
  const feel = feelCard(st, w);
  if (feel) body.append(feel);
  if (w.exercises.length) body.append(list);
  w.cardio.forEach((c, i) => body.append(cardioCard(st, c, i)));
  if (!w.exercises.length && !w.cardio.length) body.append(h('div.empty', h('div.empty-icon', icon('dumbbell')), h('h2', w.editingId ? 'What did you do?' : 'What are you doing first?'), h('p.muted', w.editingId ? 'Add each exercise, or cardio, below.' : 'Pick muscles and the exercises are filled in, or add your own.'),
    w.editingId ? null : h('button.btn.primary', { type: 'button', onclick: editMuscles }, 'Pick muscles')));
  body.append(
    h('div.row',
      h('button.btn.grow', { type: 'button', onclick: addExerciseSheet }, icon('plus'), 'Exercise'),
      h('button.btn.grow', { type: 'button', onclick: () => commitAW((a) => { a.cardio.push(newCardio()); }, { rerender: true }) }, icon('plus'), 'Cardio')),
    field('Workout note', h('textarea', { rows: 2, oninput: (ev) => commitAW((a) => { a.note = ev.target.value; }) }, w.note || '')),
    ...(w.editingId ? [] : [h('button.link-btn.bad', { type: 'button', onclick: discard }, 'Discard workout')]),
  );
  restEl = h('div.rest', { role: 'timer', 'aria-live': 'off' });
  dockEl = w.editingId ? null : h('div.dock', { role: 'region', 'aria-label': 'Log your set' }, restEl, dockBody(st, w, next));
  el.replaceChildren(head, body, ...(dockEl ? [dockEl] : []));
  el.scrollTop = scroll;
  // The question at the top comes before the first set.
  if (scrollToNext && feel) { scrollToNext = false; el.scrollTop = 0; }
  if (scrollToNext) {
    scrollToNext = false;
    requestAnimationFrame(() => {
      const cur = el.querySelector('.card.current');
      if (!cur) return;
      // Card at the top, unless that would leave the current set hidden behind the dock.
      const box = el.getBoundingClientRect();
      const row = cur.querySelector('.set-line.next')?.getBoundingClientRect();
      const top = cur.getBoundingClientRect().top - box.top + el.scrollTop - head.offsetHeight - 12;
      const need = row && dockEl ? row.bottom - box.top + el.scrollTop - (box.height - dockEl.offsetHeight) + 14 : 0;
      // Something to answer comes first: the panel says which set it is anyway.
      const ask = cur.querySelector('.banner');
      const seen = ask ? ask.getBoundingClientRect().top - box.top + el.scrollTop - head.offsetHeight - 12 : Infinity;
      el.scrollTo({ top: Math.max(0, top, Math.min(need, seen)), behavior: 'smooth' });
    });
  }
  tick();
}

// ---------- How hard today ----------

/** Change how hard the workout is before it starts: 'light', 'push' or null for the plan as it is. `before` keeps the normal version to go back to. */
function setFeel(a, s, feel) {
  // What's been added, taken out, moved or swapped since stays that way.
  const normal = a.before ? a.exercises.map((e) => { const b = a.before.find((x) => x.exId === e.exId); return b ? { ...clone(b), group: e.group, restSec: e.restSec, note: e.note } : e; }) : a.exercises;
  delete a.before;
  delete a.feel;
  a.exercises = normal;
  if (!feel) return;
  a.before = clone(normal);
  a.feel = feel;
  if (D.isLight(feel)) { a.exercises = D.ease(normal, (id) => exById(s, id), s.settings.units); return; }
  const lib = library(s);
  a.exercises = D.push(normal, { main: mainLifts(s, normal), soon: soon(s, normal, lib, { today: todayFn(), profile: a.profileId ? profileOf(s, a.profileId) : null }) });
}

/** Exercises added after choosing a light workout are lighter too. */
function fitFeel(a, s, entries) {
  if (!a.before) return entries;
  a.before.push(...clone(entries));
  return D.isLight(a.feel) ? D.ease(entries, (id) => exById(s, id), s.settings.units) : entries;
}

/** The two that matter most: goals first, then the big lifts, in order. */
function mainLifts(st, entries) {
  const goals = activeGoals(st.liftGoals).map((g) => g.exId);
  const rank = (e) => (goals.includes(e.exId) ? 0 : exById(st, e.exId)?.type === 'compound' ? 1 : 2);
  return entries.filter((e) => !e.test && e.suggestion).map((e, i) => [rank(e), i, e.exId]).sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, 2).map((x) => x[2]);
}

/** What pushing changes, in words. */
function pushText(st, w) {
  const of = (e) => w.before.find((x) => x.exId === e.exId);
  const name = (e) => exName(st, e.exId).toLowerCase();
  const more = w.exercises.filter((e) => of(e) && e.sets.length > of(e).sets.length).map(name);
  const up = w.exercises.filter((e) => e.suggestion?.reason === 'push').map((e) => `${name(e)} (${loadText(e.suggestion.kg, exById(st, e.exId), units())})`);
  const list = (xs) => (xs.length > 2 ? `${xs.slice(0, 2).join(', ')} and ${xs.length - 2} more` : xs.join(' and '));
  return [more.length ? `One more set of ${list(more)}.` : null, up.length ? `The next weight up on ${list(up)}.` : null].filter(Boolean).join(' ') || 'You\'re already at your next step on these, so go for the reps.';
}

/** Before the first set: how hard to go. The plan as it is unless it's changed, so there's nothing to answer. */
function feelCard(st, w) {
  if (w.editingId || w.deload || w.exercises.some((e) => e.sets.some((s) => s.done)) || !w.exercises.some((e) => e.suggestion)) return null;
  // Pushing on a test day, or straight after a break, does more harm than good.
  const canPush = !D.takingItEasy(st, w.date) && !(w.before || w.exercises).some((e) => e.test || e.suggestion?.reason === 'layoff');
  const value = D.isLight(w.feel) ? 'light' : w.feel || 'normal';
  const row = canPush && value !== 'light' ? D.pushedInRow(st.workouts, todayFn()) : 0;
  const text = value === 'light' ? 'Lighter weights and a set less. It won\'t count towards your strength or your next weights.' : value === 'push' ? pushText(st, w) : null;
  const pick = segmented({ small: true, label: 'How hard today', value, options: [{ value: 'light', label: 'Light' }, { value: 'normal', label: 'Normal' }, ...(canPush ? [{ value: 'push', label: 'Push' }] : [])],
    onChange: (v) => { commitAW((a, s) => setFeel(a, s, v === 'normal' ? null : v), { rerender: true }); root().querySelector('.feel [aria-checked="true"]')?.focus({ preventScroll: true }); } });
  return h('div.feel', h('div.feel-top', h('span.small.muted', 'How hard today?'), pick),
    text || row >= PUSHES ? h('p.small.muted', { role: 'status' }, [text, row >= PUSHES ? `You've pushed your last ${row} workouts. A normal one helps you recover.` : null].filter(Boolean).join(' ')) : null);
}
const PUSHES = 3;

const easyNow = (st, w) => D.takingItEasy(st, w.date, w);

/** The first time with a barbell: after each set that went fine, how much heavier to go. */
function buildCard(st, w, e, i, ex) {
  const next = nextSet(w);
  if (e.suggestion || e.asked || e.test || !ex || loadKind(ex) !== 'barbell' || lastLogged?.[0] !== i || next?.[0] !== i) return null;
  const s = e.sets[lastLogged[1]];
  if (!isMain(s) || !(s.kg > 0) || s.reps < e.repMin || e.sets[next[1]].kg !== s.kg) return null;
  return h('div.banner.info', { role: 'status' }, h('strong', 'Had plenty left?'), h('span.small', 'Go up for the next set. Stay when the last reps get hard.'),
    h('div.row', L.buildSteps(s.kg, LEGS.includes(ex.primary) || ex.pattern === 'hinge', units()).map((kg) => h('button.btn.small', { type: 'button', onclick: () => { setKg(i, next[1], kg); render(); } }, fmtWeight(kg, units()))),
      h('button.btn.small', { type: 'button', onclick: () => commitAW((a) => { a.exercises[i].asked = true; }, { rerender: true }) }, 'Stay')));
}

/** A set went far better or worse than planned: offer a new weight for the ones left. */
function surpriseCard(st, w, e, i, ex) {
  if (!lastLogged || lastLogged[0] !== i) return null;
  const j = lastLogged[1];
  const profile = w.profileId ? profileOf(st, w.profileId) : null;
  const r = D.surprise(e, j, ex, units(), maxKgAt(profile, ex), { easy: easyNow(st, w) });
  if (!r) return null;
  const now = loadText(e.sets[j].kg, ex, units());
  const to = loadText(r.kg, ex, units());
  const help = isAssisted(e.exId);
  return h('div.banner.info', { role: 'status' }, h('strong', r.dir === 'up' ? 'That looked easy' : 'Tougher than planned'),
    h('span.small', `${countText(e.sets[j].reps, e.timed)} at ${now}, and you were aiming for ${e.repMin === e.repMax ? e.repMin : `${e.repMin} to ${e.repMax}`}. ${help ? (r.dir === 'up' ? 'Use less help' : 'Use more help') : r.dir === 'up' ? 'Go heavier' : 'Go lighter'} for the sets left?`),
    h('div.row', h('button.btn.small.primary', { type: 'button', onclick: () => commitAW((a) => { a.exercises[i] = D.retune(a.exercises[i], j, r); }, { rerender: true }) }, `Use ${to}`),
      h('button.btn.small', { type: 'button', onclick: () => commitAW((a) => { a.exercises[i].asked = true; }, { rerender: true }) }, `Stay at ${now}`)));
}

/** First time with this kit somewhere new: how heavy does it go? Asked once per place, so weights you don't have are never suggested. */
function heaviestCard(st, w, e, i, ex) {
  const profile = w.profileId ? profileOf(st, w.profileId) : null;
  const key = { dumbbell: 'dumbbellMaxKg', kettlebell: 'kettlebellMaxKg' }[loadKind(ex)];
  if (w.editingId || !key || !profile || profile.weights?.[key] || profile.weights?.[`${key}Asked`] || e.sets.some((s) => s.done)) return null;
  const from = E.exerciseHistory(e.exId, st.workouts)[0]?.place;
  if (!from || from === profile.id) return null;
  let kg = null;
  const save = (max) => commitAW((a, s) => {
    const p = s.profiles.find((x) => x.id === profile.id);
    p.weights = { ...(p.weights || {}), [key]: max, [`${key}Asked`]: true };
    if (!max) return;
    const { feel } = a;
    if (feel) setFeel(a, s, null);
    a.exercises = a.exercises.map((x) => {
      const it = exById(s, x.exId);
      if (loadKind(it) !== loadKind(ex) || x.test || !x.suggestion || !(x.suggestion.kg > max) || x.sets.some((q) => q.done)) return x;
      const { sets, suggestion } = makeEntry(s, it, { sets: x.sets.filter(isMain).length, goal: a.goal, repMin: x.repMin, repMax: x.repMax, restSec: x.restSec }, { deload: a.deload, profile: p, warmups: x.sets.some((q) => q.warmup) });
      return { ...x, sets, suggestion };
    });
    if (feel) setFeel(a, s, feel);
  }, { rerender: true });
  const word = loadKind(ex);
  return h('div.banner.info', h('strong', `How heavy do the ${word}s go here?`), h('span.small', `The weight of one, so you're never asked for more than ${profile.name} has.`),
    h('div.row.nowrap', numInput({ value: '', placeholder: units(), label: `Heaviest ${word} at ${profile.name} in ${units()}`, onInput: (v) => { kg = toKg(parseNum(v), units()); } }),
      h('button.btn.small.primary', { type: 'button', onclick: () => { if (kg > 0) save(kg); else toast('Enter the heaviest weight'); } }, 'Save'),
      h('button.btn.small', { type: 'button', onclick: () => save(null) }, 'Heavy enough')));
}

/** Why this weight, and why this exercise. */
function whySheet(i) {
  const st = store.get();
  const w = aw();
  const e = w.exercises[i];
  const ex = exById(st, e.exId);
  const u = units();
  const hist = E.historyAt(E.exerciseHistory(e.exId, st.workouts), w.profileId, loadKind(ex), e, todayFn()).slice(0, 3);
  const goal = activeGoals(st.liftGoals).find((g) => g.exId === e.exId || (fromNone(g, st.workouts) && nearLifts(g.exId).includes(e.exId)));
  const planned = st.routine?.sessions.some((d) => d.exercises.some((x) => x.exId === e.exId));
  const priority = st.builder.focus[ex.primary] === 'priority';
  const reasons = [
    e.was ? `It's standing in for ${exName(st, e.was).toLowerCase()} while you rest that one.` : planned ? 'It\'s in your weekly plan.' : null,
    `It works your ${MUSCLE_LABEL[ex.primary].toLowerCase()}${priority ? ', one of your priorities' : ''}${ex.secondary?.length ? `, with help from ${ex.secondary.map((m) => MUSCLE_LABEL[m].toLowerCase()).join(' and ')}` : ''}.`,
    goal && goal.exId !== e.exId ? `It builds the strength for your first full one. Your goal: ${goalTitle(st, goal)} by ${fmtDate(goal.by)}.` : goal ? `It's your goal lift: ${goalTitle(st, goal)} by ${fmtDate(goal.by)}.` : null,
  ].filter(Boolean);
  const m = moreReps(ex, { ...st, library: library(st), today: todayFn() });
  sheet(e.suggestion ? `Why ${e.test?.kind === 'reps' ? countText(e.test.target, e.timed) : e.suggestion.kg ? loadText(e.suggestion.kg, ex, u) : e.timed ? 'this long' : 'these reps'}?` : 'Why this?', (close) => h('div.stack',
    h('p', D.whyWeight(e.suggestion, null, weighted(st, w, e, ex), u)),
    hist.length ? h('div', h('h3', 'Last times'), hist.map((x) => h('div.week-line', h('span.grow', fmtDate(x.date)), h('span.small.muted.num.wrap', setsText(x.sets, u, isTimed(e.exId)))))) : null,
    m ? liftsList(st, m.gain, 'Lifts for the same muscles') : null,
    h('div.stack.tight', h('h3', `Why ${ex.name.toLowerCase()}?`), h('p.small.muted', reasons.join(' '))),
    h('button.btn.block', { type: 'button', onclick: () => { close(); swapSheet(i); } }, icon('swap'), 'Do something else')));
}

// ---------- Today's win ----------

const placeOf = (st, w) => (w.profileId ? profileOf(st, w.profileId) : null);

/** The one thing most worth getting in this workout, or null. */
const todaysWin = (st, w) => (w.editingId ? null : winOf(st, w.exercises, library(st), { today: todayFn(), profile: placeOf(st, w), w, kit: profileForSwap(st, w) }));

/** Over the set that decides it, and only that one. */
function winBanner(st, w, at) {
  const win = todaysWin(st, w);
  const r = win && winSet(st, w, win, at, library(st), { today: todayFn(), profile: placeOf(st, w) });
  if (!r) return null;
  const to = loadText(r.to, exById(st, win.exId), units());
  const text = win.kind === 'near' ? `${r.need} clean reps, then ${to}.` : win.kind === 'new' ? `Your first time at ${to}. Clean reps.` : win.test.kind === 'reps' ? `${countText(r.to, w.exercises[at[0]].timed)} is your goal.` : `${to} is your goal.`;
  return h('p.win-line', h('b.accent', 'This is the one. '), text);
}

/** What the set just logged got, or null: said in place of 'logged', the moment it happens. */
function winText(st, w) {
  const e = lastLogged && w?.exercises[lastLogged[0]];
  const win = e && todaysWin(st, w);
  if (!win || win.exId !== e.exId || !isMain(e.sets[lastLogged[1]])) return null;
  const r = winState(st, w, win, library(st), { today: todayFn(), profile: placeOf(st, w) });
  if (r.state !== 'got') return null;
  // It's this set that did it, not one before.
  const before = clone(w);
  before.exercises[lastLogged[0]].sets[lastLogged[1]].done = false;
  if (winState(st, before, win, library(st), { today: todayFn(), profile: placeOf(st, w) }).state === 'got') return null;
  const to = r.to && loadText(r.to, exById(st, e.exId), units());
  return win.kind === 'near' ? `Got it! ${lighterSoon(st, todayFn()) === 'next' ? `Up to ${to}` : `${to} next time`}` : win.kind === 'new' ? `Got it! Your first ${to}` : 'Got it! That\'s your goal';
}

// ---------- The Done button ----------

const setLabel = (e, j) => (e.sets[j].drop ? 'Drop set' : e.sets[j].warmup ? `Warm-up ${e.sets.slice(0, j + 1).filter((s) => s.warmup).length} of ${e.sets.filter((s) => s.warmup).length}`
  : `Set ${e.sets.slice(0, j + 1).filter(isMain).length} of ${e.sets.filter(isMain).length}`);

/** Always on screen: shows one set, lets you adjust it, and logs just that set. */
function dockBody(st, w, next) {
  if (!next) {
    const c = w.cardio.findIndex((x) => !x.done);
    if (c >= 0) {
      const x = w.cardio[c];
      return h('div.dock-main',
        h('div.dock-head', actIcon(x.activityId), h('div.grow', h('div.ex-name', actName(st, x.activityId)), h('div.small.muted', x.minutes ? `${x.minutes} min · ${x.intensity}` : 'Enter your minutes above'))),
        h('button.done-btn', { type: 'button', onclick: () => {
          if (!(aw().cardio[c].minutes > 0)) { toast('Enter the minutes first'); return; }
          T.unlockAudio();
          commitAW((a) => { Object.assign(a.cardio[c], { done: true, at: Date.now() }); }, { rerender: true });
        } }, icon('check'), 'Cardio done'));
    }
    if (!w.exercises.length && !w.cardio.length) return h('div.dock-main', h('button.done-btn', { type: 'button', onclick: addExerciseSheet }, icon('plus'), 'Add an exercise'));
    return h('div.dock-main', h('div.dock-head', icon('trophy', '.xl'), h('div.grow', h('div.ex-name', 'All sets done'), h('div.small.muted', 'Great work.'))),
      h('button.done-btn', { type: 'button', onclick: finish }, 'Finish workout'));
  }
  const [i, j] = next;
  const e = w.exercises[i];
  const s = e.sets[j];
  const ex = exById(st, e.exId);
  const label = setLabel(e, j);
  const u = units();
  const holding = holdNow(w);
  if (holding) return holdBody(st, w, holding);
  const fix = s.done; // a set that's already logged, tapped to put right
  const kind = ex ? loadKind(ex) : 'bodyweight';
  // The buttons go to the next weight there is. Added weight on a bodyweight exercise goes up in ones.
  const grid = !increment(kind, u) ? { step: u === 'lb' ? 5 : 1, low: 0 } : e.suggestion?.grid || gridOf(kind, u, e.sets.map((x) => x.kg || 0), st.settings.barKg, e.exId);
  const reps = s.reps ?? targetReps(e, j);
  const doneText = h('span', { 'data-done-reps': '1' }, doneLabel(e, j, reps));
  const then = fix ? null : thenOf(e, j);
  const withWeight = weighted(st, w, e, ex);
  // on: the drop set's own weight and reps.
  const steps = (on, { kg, reps: n }, setK, setR) => h('div.dock-steps', { class: withWeight ? '' : 'one', role: on ? 'group' : null, 'aria-label': on ? 'Drop set' : null },
    !withWeight ? null : stepField({ label: `${on ? 'Drop set weight' : 'Weight'} in ${weightUnit(ex, u)}`, unit: weightUnit(ex, u), value: displayWeight(kg, u), key: `${i}:${j}:${on}kg`, decimal: true, onInput: (v) => setK(toKg(parseNum(v), u)), onStep: (d) => setK(nextRung(numbers(aw(), i, j, on).kg ?? 0, d, u, grid, 0)) }),
    stepField({ label: `${on ? 'Drop set ' : ''}${e.timed ? 'seconds' : 'reps'}`.replace(/^./, (c) => c.toUpperCase()), unit: repsUnit(ex, e.timed), value: n, key: `${i}:${j}:${on}reps`, onInput: (v) => setR(parseNum(v)), onStep: (d) => setR(Math.max(0, (numbers(aw(), i, j, on).reps ?? 0) + d * (e.timed ? 5 : 1))) }));
  return h('div.dock-main',
    fix ? null : winBanner(st, w, next),
    h('div.dock-head',
      h('button.grow.plain', { type: 'button', 'aria-label': `${ex?.name || e.exId}. How to do it`, onclick: () => exerciseInfo(st, e.exId) }, h('div.ex-name.clip', ex?.name || e.exId),
        h('div.row.nowrap', { style: { gap: '8px' } }, h('span.small.muted', { style: { whiteSpace: 'nowrap' } }, fix ? `Change ${label.split(' of ')[0].toLowerCase()}` : label), h('span.pips', { 'aria-hidden': 'true' }, e.sets.map((x, k) => h('i', { class: [x.done ? 'on' : '', k === j ? 'cur' : '', isMain(x) ? '' : 'wu'].join(' ') }))))),
      s.drop ? h('button.btn.small', { type: 'button', onclick: () => removeDrop(i, j) }, 'Remove') : fix ? h('button.btn.small', { type: 'button', onclick: notDone }, 'Not done') : null,
      ex && !fix ? h('button.btn.small.howto', { type: 'button', 'aria-label': `How to do ${ex.name}`, onclick: () => exerciseInfo(st, e.exId) }, 'How to') : null,
      fix ? null : h('button.btn.icon.small', { type: 'button', 'aria-label': 'Machine taken? Swap exercise', onclick: () => swapSheet(i) }, icon('swap'))),
    steps('', { kg: s.kg, reps }, (v) => setKg(i, j, v), (v) => setReps(i, j, v)),
    then ? [h('div.small.muted.then-line', 'Then straight on, without a rest'), steps('then-', then, (v) => setThen(i, j, 'kg', v), (v) => setThen(i, j, 'reps', v))] : null,
    fix ? [h('button.done-btn.save', { type: 'button', onclick: () => saveSet(i, j) }, 'Save'),
      canDrop(st, w, e, j) && !s.drop && !e.sets[j + 1]?.drop ? h('button.link-btn.no-timer', { type: 'button', onclick: () => addDrop(i, j) }, 'Add a drop set') : null]
      : e.timed ? [h('button.done-btn.start', { type: 'button', 'aria-label': `Start the timer for ${label.toLowerCase()}`, onclick: () => startHold(i, j) }, icon('play'), doneText),
        h('button.link-btn.no-timer', { type: 'button', onclick: () => pressDone(i, j) }, 'Log it without the timer')]
      : h('div.done-row', h('button.done-btn', { type: 'button', 'aria-label': `${label} done`, onclick: () => pressDone(i, j) }, icon('check'), doneText),
        canDrop(st, w, e, j) ? h('button.drop-btn', { type: 'button', 'aria-pressed': String(!!then), onclick: () => { commitAW((a) => { const x = a.exercises[i].sets[j]; if (x.then) delete x.then; else x.then = {}; }); render(); } }, 'Drop set') : null));
}

/** What the panel shows for set j, or for its drop set. */
const numbers = (w, i, j, on) => { const e = w.exercises[i]; return on ? thenOf(e, j) || {} : { kg: e.sets[j].kg, reps: e.sets[j].reps ?? targetReps(e, j) }; };

/** A set put right in the panel. */
function saveSet(i, j) {
  if (slip(i, j, () => saveSet(i, j))) return;
  commitAW((a) => D.follow(a.exercises[i]));
  picked = null;
  scrollToNext = true;
  render();
}

/** The set in the panel was logged by mistake: it's there to do again. */
function notDone() {
  if (!pickedSet(aw())) return;
  const { i, j } = picked;
  commitAW((a, st) => { unlog(a.exercises[i], j); if (lastLogged?.[0] === i && lastLogged[1] === j) st.timer = null; });
  if (lastLogged?.[0] === i && lastLogged[1] === j) lastLogged = null;
  render();
}

/** With nothing to go on yet, it's what was just done: the first set says more than the plan does. */
const targetReps = (e, j) => e.suggestion?.reps?.[e.sets.slice(0, j).filter(isMain).length] ?? e.sets.slice(0, j).findLast((s) => s.done && isMain(s) && s.reps > 0)?.reps ?? e.repMin;
/** The first time, nobody knows how long: it counts up from nothing until it's stopped. */
const openHold = (e, j) => e.timed && !e.suggestion && !e.test && e.sets[j].reps == null && !e.sets.some((s) => s.done && isMain(s));
/** 'Set 2 done · 10 reps': one tap is one set, never the whole exercise. A hold is started, and logs itself. */
const doneLabel = (e, j, reps) => e.timed && openHold(e, j) ? 'Start · as long as you can' : e.timed ? `Start · ${countText(reps ?? '–', true)}${sideOf({ id: e.exId }) ? ' per side' : ''}` : `${setLabel(e, j).split(' of ')[0]} done · ${thenOf(e, j) ? `${reps ?? '–'} + ${thenOf(e, j).reps}` : countText(reps ?? '–', e.timed)}`;

// ---------- Holding (planks) ----------

/** The hold being timed, as long as its set is still there to do. */
function holdNow(w) {
  const e = w?.hold && w.exercises[w.hold.i];
  return e?.exId === w?.hold?.exId && e?.sets[w.hold.j] && !e.sets[w.hold.j].done ? w.hold : null;
}

function startHold(i, j) {
  const e = aw().exercises[i];
  const sec = openHold(e, j) ? null : e.sets[j].reps ?? targetReps(e, j);
  if (sec !== null && !(sec > 0)) { toast('Enter the seconds first'); return; }
  T.unlockAudio();
  lastLogged = null;
  commitAW((a, st) => { a.hold = T.startHold(i, j, e.exId, sec); st.timer = null; }, { rerender: true });
}

/** Is there still a second side to do before it's a set? */
const sideLeft = (hold) => !!sideOf({ id: hold.exId }) && hold.side !== 2;

/** Log what was held, then rest as after any set. Stopped before it began, nothing's logged. The second side follows the first, and skipping it keeps the first. */
function endHold(sec) {
  const hold = holdNow(aw());
  if (hold && sec > 0 && sideLeft(hold)) {
    commitAW((a) => { a.hold = T.otherSide(hold, sec); }, { rerender: true });
    return;
  }
  if (hold?.side === 2 && !sec) sec = hold.sec;
  commitAW((a) => { delete a.hold; if (hold && sec > 0) a.exercises[hold.i].sets[hold.j].reps = sec; });
  holdPhase = null;
  if (!hold || !(sec > 0)) { render(); return; }
  toggleDone(hold.i, hold.j);
  heldFor = hold.aim ?? hold.sec;
}

function holdBody(st, w, hold) {
  const e = w.exercises[hold.i];
  const s = T.holdState(hold);
  return h('div.dock-main.holding', { 'data-phase': s.phase },
    h('div.rest-bar', h('i', { 'data-holdbar': '1' })),
    h('div.dock-head', h('div.grow', h('div.ex-name.clip', exName(st, e.exId)), h('div.small.muted', setLabel(e, hold.j)))),
    h('div.hold-count', { role: 'timer', 'aria-live': 'off' }, h('span', { 'data-hold-text': '1' }), h('b.num', { 'data-hold': '1' })),
    h('button.done-btn.stop', { type: 'button', onclick: () => endHold(T.holdState(holdNow(aw()) || hold).held) }, h('span', { 'data-hold-stop': '1' })));
}

function tickHold(w) {
  const hold = holdNow(w);
  if (!hold || !dockEl) return;
  const s = T.holdState(hold);
  if (holdPhase === 'ready' && s.phase === 'hold') { T.beep(true); T.vibrate(); }
  holdPhase = s.phase;
  if (s.phase === 'done') { T.beep(); T.vibrate(); endHold(s.held); return; }
  const set = (sel, text) => { const el = dockEl.querySelector(sel); if (el && el.textContent !== text) el.textContent = text; };
  set('[data-hold]', String(s.left));
  set('[data-hold-text]', s.phase === 'ready' ? (hold.side === 2 ? 'Switch sides' : 'Get into position') : hold.side === 2 ? 'Second side' : sideLeft(hold) ? 'First side' : 'Hold');
  set('[data-hold-stop]', s.held ? `Stop at ${countText(s.held, true)}` : hold.side === 2 ? 'Skip second side' : 'Cancel');
  const main = dockEl.querySelector('.holding');
  if (main) main.dataset.phase = s.phase;
  const b = dockEl.querySelector('[data-holdbar]');
  if (b) b.style.width = `${s.phase === 'ready' || !hold.sec ? 100 : Math.max(0, ((hold.startAt + hold.sec * 1000 - Date.now()) / (hold.sec * 10)))}%`;
}

function stepField({ label, unit, value, key, decimal = false, onInput, onStep }) {
  const inp = numInput({ value, decimal, label, placeholder: '–', onInput: (v) => { onInput(v); syncInputs(); } });
  inp.dataset.k = key;
  inp.addEventListener('focus', () => inp.select());
  return h('div.step-field',
    h('button', { type: 'button', 'aria-label': `${label}: less`, onclick: () => { onStep(-1); syncInputs(true); } }, icon('minus')),
    h('label', inp, h('span', unit)),
    h('button', { type: 'button', 'aria-label': `${label}: more`, onclick: () => { onStep(1); syncInputs(true); } }, icon('plus')));
}

/** Set a weight, carrying it to later sets that were following this one. */
function setKg(i, j, kg) {
  commitAW((a) => {
    const sets = a.exercises[i].sets;
    const old = sets[j].kg ?? null;
    // At another weight it's the plan's reps again.
    const put = (x) => { x.kg = kg; if (x.was) { x.reps = x.was; delete x.was; } };
    put(sets[j]);
    if (!isMain(sets[j])) return;
    for (let k = j + 1; k < sets.length; k++) if (!sets[k].done && isMain(sets[k]) && (sets[k].kg ?? null) === old) put(sets[k]);
  });
}

/** A weight or a number of reps for the drop set. Cleared, it follows the set again. */
function setThen(i, j, key, v) {
  commitAW((a) => { const s = a.exercises[i].sets[j]; s.then = { ...s.then, [key]: v !== null && key === 'reps' ? Math.round(v) : v }; });
}

function setReps(i, j, n) {
  commitAW((a) => {
    const s = a.exercises[i].sets[j];
    s.aim ??= s.was ?? s.reps ?? targetReps(a.exercises[i], j); // what was filled in, to know what's missing
    delete s.was;
    s.reps = n === null ? null : Math.round(n);
  });
}

/** Keep the panel and the list of sets showing the same numbers without re-rendering (the keyboard stays up). */
function syncInputs(force = false) {
  const w = aw();
  for (const el of root().querySelectorAll('input[data-k]')) {
    if (!force && el === document.activeElement) continue;
    const [i, j, k] = el.dataset.k.split(':');
    const s = w.exercises[i]?.sets[j];
    if (s && k.startsWith('then-')) { const x = numbers(w, i, j, k); el.value = k === 'then-kg' ? displayWeight(x.kg, units()) : x.reps ?? ''; } else if (s) el.value = k === 'kg' ? displayWeight(s.kg, units()) : s.reps ?? (el.closest('.dock') && el !== document.activeElement ? targetReps(w.exercises[i], Number(j)) : '');
  }
  for (const el of root().querySelectorAll('[data-load]')) {
    const { low, text } = barText(loadNow(w.exercises[el.dataset.load]), store.get().settings, w.exercises[el.dataset.load].exId);
    el.textContent = text;
    el.classList.toggle('warn', low);
  }
  for (const el of root().querySelectorAll('[data-set]')) {
    const [i, j] = el.dataset.set.split(':').map(Number);
    if (w.exercises[i]?.sets[j]) el.textContent = lineText(w.exercises[i], j);
  }
  const next = inPanel(w);
  const lab = root().querySelector('[data-done-reps]');
  if (lab && next) { const e = w.exercises[next[0]]; lab.textContent = doneLabel(e, next[1], e.sets[next[1]].reps ?? targetReps(e, next[1])); }
}

function pressDone(i, j) {
  // A double tap must not log two sets.
  if (Date.now() - lastDoneAt < 700) return;
  const e = aw().exercises[i];
  const ex = exById(store.get(), e.exId);
  const needsWeight = ex && usesWeight(ex, profileForSwap(store.get(), aw()).equipment);
  if (needsWeight && e.sets[j].kg == null && !e.askedWeight) {
    commitAW((a) => { a.exercises[i].askedWeight = true; });
    root().querySelector('.dock input')?.focus();
    toast('Enter your weight, then tap done');
    return;
  }
  if (ex && slip(i, j, () => pressDone(i, j))) return;
  lastDoneAt = Date.now();
  toggleDone(i, j);
}

// ---------- Typing slips ----------

/** What was said to be right about a set, so it's asked once and a later change is asked about again. */
const claim = (s) => [s.kg, s.reps, s.then?.kg, s.then?.reps].join('|');

/** 525 for 52.5: ask about a set nobody would believe, then carry on. True while it's being asked. */
function slip(i, j, go) {
  const w = aw();
  const e = w.exercises[i];
  const s = e.sets[j];
  if (s.warmup || s.sure === claim(s)) return false;
  const st = store.get();
  const ex = exById(st, e.exId);
  const sure = e.sets.filter((x, k) => k !== j && x.done && isMain(x));
  const then = thenOf(e, j);
  for (const [on, x] of [[false, { kg: s.kg, reps: s.reps ?? targetReps(e, j) }], ...(then ? [[true, then]] : [])]) {
    const d = D.doubt(ex, x, st.workouts, { timed: !!e.timed, sure });
    if (!d) continue;
    askSlip(st, ex, x, d, !!e.timed).then((r) => {
      if (r === null) { [...root().querySelectorAll('.dock input')].find((el) => el.dataset.k === `${i}:${j}:${on ? 'then-' : ''}${d.what}`)?.focus(); return; }
      if (r === 'right') commitAW((a) => { const y = a.exercises[i].sets[j]; y.sure = claim(y); });
      else if (on) setThen(i, j, d.what, d.guess);
      else if (d.what === 'kg') setKg(i, j, d.guess);
      else setReps(i, j, d.guess);
      go();
    });
    return true;
  }
  return false;
}

/** 'right', 'fix' for the number probably meant, or null to change it by hand. */
function askSlip(st, ex, s, d, timed) {
  const u = units();
  const say = (x) => (d.what === 'kg' ? fmtWeight(x, u) : countText(x, timed));
  const typed = say(s[d.what]);
  const name = ex.name.toLowerCase();
  return new Promise((resolve) => {
    let done = null;
    sheet(`${typed}?`, (close) => {
      const end = (r) => () => { done = r; close(); };
      return h('div.stack',
        h('p', d.best ? `Your best on ${name} so far is ${setText(d.best, u, timed)}.` : `That's a lot for a first time on ${name}.`),
        d.guess ? h('button.btn.primary.big', { type: 'button', onclick: end('fix') }, `Use ${say(d.guess)}`) : h('button.btn.primary.big', { type: 'button', onclick: end(null) }, 'Change it'),
        h('button.btn', { type: 'button', onclick: end('right') }, `${typed} is right`),
        d.guess ? h('button.btn.ghost', { type: 'button', onclick: end(null) }, 'Change it') : null);
    }, { onClose: () => resolve(done) });
  });
}

/** The same for a whole workout before it's saved: ones added or changed afterwards, or ticked all at once. ids: [[i, j]]. False when there's something to change first. */
async function settle(sets) {
  const w = aw();
  const st = store.get();
  const others = st.workouts.filter((x) => x.id !== w.editingId);
  const was = st.workouts.find((x) => x.id === w.editingId);
  const left = [...sets];
  while (left.length) {
    const [i, j] = left[0];
    const e = aw().exercises[i];
    const s = e.sets[j];
    const ex = exById(st, e.exId);
    if (!ex || !isMain(s) || s.sure === claim(s)) { left.shift(); continue; }
    // During a workout, sets were asked about one at a time, so a different one speaks for it too.
    const known = (x) => x !== s && (x.sure === claim(x) || (!w.editingId && x.done && x.kg !== s.kg));
    const sure = [...(was?.exercises || []).filter((x) => x.exId === e.exId).flatMap((x) => x.sets), ...e.sets.filter(known)].filter(isMain);
    const d = D.doubt(ex, s, others, { timed: !!e.timed, sure });
    if (!d) { left.shift(); continue; }
    const r = await askSlip(st, ex, s, d, !!e.timed);
    if (r === null) return false;
    // The same number in the sets around it is the same slip.
    const typed = s[d.what];
    commitAW((a) => { for (const x of a.exercises[i].sets) if (isMain(x) && x[d.what] === typed) { if (r === 'fix') x[d.what] = d.guess; else x.sure = claim(x); } }, { rerender: true });
  }
  return true;
}

function undoLast() {
  if (!lastLogged) return;
  const [i, j] = lastLogged;
  lastLogged = null;
  picked = null;
  commitAW((a, st) => { const s = a.exercises[i]?.sets[j]; if (s) unlog(a.exercises[i], j); if (s && heldFor && a.exercises[i].timed) s.reps = heldFor; st.timer = null; });
  focusEx = i;
  lastDoneAt = 0;
  heldFor = null;
  render();
}

// ---------- Drop sets ----------

/** What a drop set after set j starts from: lighter by as much as last time, and the reps that were missing, or else as many as last time. */
function dropFor(e, j) {
  const s = e.sets[j];
  const st = store.get();
  const kind = loadKind(exById(st, e.exId));
  const last = L.lastDrop([e, ...st.workouts.slice().reverse().flatMap((w) => w.exercises || []).filter((x) => x.exId === e.exId)]);
  const kg = L.dropWeight(s.kg, kind, units(), { by: last.by, grid: e.suggestion?.grid || gridOf(kind, units(), [s.kg || 0], st.settings.barKg, e.exId) });
  const left = (s.aim ?? 0) - (s.reps ?? 0);
  return { kg: kg ?? s.kg, reps: s.reps > 0 && left > 0 ? left : last.reps };
}
/** The one that's switched on for set j, or null. `then` holds only what was typed, so the rest follows the set above it. */
function thenOf(e, j) {
  const { then } = e.sets[j];
  if (!then) return null;
  const from = dropFor(e, j);
  return { kg: then.kg ?? from.kg, reps: then.reps ?? from.reps };
}
/** Only what has a weight to make lighter. */
const canDrop = (st, w, e, j) => !e.sets[j].warmup && !e.timed && !!exById(st, e.exId) && weighted(st, w, e, exById(st, e.exId));

/** Log set j, with its drop set when that's switched on. */
function logSet(e, j) {
  const s = e.sets[j];
  const drop = thenOf(e, j);
  s.done = true;
  s.at = Date.now();
  delete s.then;
  if (drop?.reps > 0) e.sets.splice(j + 1, 0, { ...drop, done: true, warmup: false, drop: true });
  D.follow(e);
}

/** Take back a logged set. Its drop set goes back to being switched on. */
function unlog(e, j) {
  const { sets } = e;
  const s = sets[j];
  s.done = false;
  if (sets[j + 1]?.drop) s.then = { kg: sets[j + 1].kg, reps: sets[j + 1].reps };
  while (sets[j + 1]?.drop) sets.splice(j + 1, 1);
  D.follow(e);
}

/** For a set that's already logged. It's done, so it goes in like that and opens in the panel to put right. */
function addDrop(i, j) {
  commitAW((a) => { const e = a.exercises[i]; e.sets.splice(j + 1, 0, { ...dropFor(e, j), done: true, warmup: false, drop: true }); });
  if (lastLogged?.[0] === i && lastLogged[1] > j) lastLogged[1]++;
  pick(i, j + 1);
}

function removeDrop(i, j) {
  commitAW((a) => { a.exercises[i].sets.splice(j, 1); });
  if (lastLogged?.[0] === i && lastLogged[1] > j) lastLogged[1]--;
  picked = null;
  scrollToNext = true;
  render();
}

function timerSheet() {
  sheet('Rest timer', (close) => h('div.chip-grid.two', T.QUICK_CHIPS.map((c) => h('button.btn.big', { type: 'button', onclick: () => { startRest(c); close(); } }, `${c}s`))));
}

/** One line for an exercise that isn't being worked on now. */
function collapsedCard(st, w, e, i, label) {
  const ex = exById(st, e.exId);
  const work = e.sets.filter(isMain);
  const n = work.filter((s) => s.done).length;
  const complete = n > 0 && e.sets.every((s) => s.done);
  // What was lifted, not what a first lighter set happened to be.
  const begun = work.filter((s) => s.done && s.kg);
  const kg = begun.length ? E.mainWeight(begun, e.repMin, loadKind(ex)) : work.find((s) => s.kg)?.kg;
  return h('div.ex-row.sortable', { class: complete ? 'complete' : '', 'data-ex': String(i) }, h('button.ex-tap', { type: 'button', 'aria-label': `${ex?.name || e.exId}, ${n} of ${work.length} sets done. Open`,
    onclick: () => {
      if (w.editingId || complete || !nextSet(w)) openCards.add(i);
      if (complete && !w.editingId) { reviewSheet(i); return; }
      picked = null; focusEx = i; scrollToNext = true; render();
    } },
    exIcon(ex),
    h('span.grow', h('div.ex-name', label ? h('span.badge.accent', { style: { marginRight: '6px' } }, label) : null, ex?.name || e.exId),
      h('div.small.muted.num', `${work.length} × ${rangeText(e)}${kg ? ` · ${loadText(kg, ex, units())}` : ''}`), goalLine(st, e.exId, { own: true })),
    complete ? h('span.tick-mark', icon('check')) : n ? h('span.small.muted.num', `${n}/${work.length}`) : null),
    w.exercises.length > 1 ? dragGrip(ex?.name || e.exId, i, w.exercises.length, (d) => { reorder(i, i + d); root().querySelectorAll('.sortable')[i + d]?.querySelector('.grip')?.focus(); }) : null);
}

/** A finished exercise: tap a set to change it, or add another. */
function reviewSheet(i) {
  openCards.delete(i);
  const e = aw().exercises[i];
  sheet(exName(store.get(), e.exId), (close) => h('div.stack',
    h('p.small.muted', 'Tap a set to change it.'),
    h('div.set-list', setLines(e, i, null, close)),
    h('button.btn.primary', { type: 'button', onclick: () => { close(); addSet(i); picked = null; focusEx = i; scrollToNext = true; render(); } }, '+ Another set')));
}

function addSet(i) {
  commitAW((a) => { const x = a.exercises[i]; const l = x.sets.findLast(isMain); x.sets.push({ kg: l?.kg ?? null, reps: l?.reps ?? null, done: false, warmup: false }); });
}

function lastText(st, w, exId, planned = null) {
  const hist = E.historyAt(E.exerciseHistory(exId, st.workouts, { excludeId: w.editingId }), w.profileId, loadKind(exById(st, exId)), planned, todayFn());
  if (!hist.length) return null;
  const last = hist[0];
  return `Last ${fmtDate(last.date)}: ${setsText(last.sets, units(), isTimed(exId))}`;
}

/** The weight to load now: the next set's, or the first one's once all are done. */
const loadNow = (e) => (e.sets.find((s) => !s.done) || e.sets.find(isMain) || e.sets[0])?.kg ?? null;

/** How this one is counted, where that isn't obvious. For a bar, it adds up what's on it. Tap for the full answer. */
function countRow(st, w, e, i, ex) {
  const bar = usesWeight(ex) && loadKind(ex) === 'barbell' ? barText(loadNow(e), st.settings, e.exId) : null;
  const text = bar?.text || countLine(ex, { weight: weighted(st, w, e, ex), timed: e.timed });
  return text && h('button.count-line', { type: 'button', class: bar?.low ? 'warn' : '', 'data-load': bar ? String(i) : null, onclick: () => countSheet(i) }, text);
}

function countSheet(i) {
  const st = store.get();
  const e = aw().exercises[i];
  const ex = exById(st, e.exId);
  const bar = loadKind(ex) === 'barbell' && !eitherBar(e.exId); // which plates depends on the bar
  const weights = bar ? [...new Set(e.sets.filter((s) => s.kg).map((s) => s.kg))].sort((a, b) => a - b) : [];
  sheet('What to enter', h('div.stack',
    countHelp(ex, { settings: st.settings, weight: weighted(st, aw(), e, ex) }).map(([what, text]) => h('p', h('strong', `${what}: `), text)),
    weights.length ? h('h3', 'Plates to load') : null,
    weights.map((kg) => {
      const l = L.loadingFor(kg, st.settings);
      return h('div.row.between', h('strong', fmtWeight(kg, l.units)), h('span', barText(kg, st.settings).low ? 'Less than the bar' : l.perSide.length ? `${l.perSide.join(' + ')} each side` : 'Just the bar'));
    }),
    bar ? h('p.tiny.muted', units() === 'lb' ? 'Using a lighter bar, like a short or curved one? Add its own weight to the plates.' : 'Using a lighter bar, like a short or curved one? Add its own weight to the plates. Your usual bar and plates are in Settings.') : null));
}

function exerciseCard(st, w, e, i, next, label) {
  const ex = exById(st, e.exId);
  const u = units();
  // Without its weight, a suggestion is only its reps.
  const sug = e.suggestion && !weighted(st, w, e, ex) ? { ...e.suggestion, kg: 0 } : e.suggestion;
  const last = lastText(st, w, e.exId, e);
  const setup = st.exerciseNotes?.[e.exId];
  // The weight was changed after a set that was too hard or too easy: that's what's aimed for now.
  const to = e.asked && sug?.kg ? e.sets.find((s) => !s.done && isMain(s) && s.kg) : null;
  const changed = to && Math.abs(to.kg - sug.kg) > 0.05 ? to.kg : null;
  const kg = weighted(st, w, e, ex);
  const fixing = !w.editingId && !!pickedSet(w)?.done; // nothing to suggest while a set's being put right
  const target = `${e.sets.filter(isMain).length} × ${rangeText(e)}`;
  return h('div.card.sortable', { 'data-ex': String(i), class: [e.group ? 'superset' : '', next && next[0] === i ? 'current' : ''].join(' ') },
    h('div.row.nowrap', { style: { gap: '12px' } },
      howBtn(st, e.exId, '.lg'),
      h('div.grow', h('h2', label ? h('span.badge.accent', { style: { marginRight: '6px' } }, label) : null, ex?.name || e.exId),
        h('div.small.muted', `${MUSCLE_LABEL[e.muscle || ex?.primary] || ''} · ${target}${label ? ' · take turns, no rest between' : ''}`), goalLine(st, e.exId)),
      h('button.btn.icon.small', { type: 'button', 'aria-label': 'More actions', onclick: () => exerciseMenu(i) }, icon('dots'))),
    !w.editingId ? h('div.aim', icon('target'), h('div.grow', sug ? h('div', h('strong', `${e.test?.kind === 'kg' ? 'Build up to' : 'Aim for'} ${e.test?.kind === 'reps' ? countText(e.test.target, e.timed) : sug.kg ? loadText(changed ?? sug.kg, ex, u) : aimReps(sug.reps, e.timed)}. `), h('span.muted', changed ? 'Changed to suit your last set' : E.reasonText(sug, u))) : h('div.muted', isAssisted(e.exId) ? 'First time: start with about half your weight as help, then change it to suit.' : kg && loadKind(ex) === 'barbell' ? 'First time: start with just the bar, then go up until the last reps are hard.' : kg ? 'First time: enter a weight you can control for every rep.' : e.timed ? 'First time: hold it as long as your form stays good.' : 'First time: do as many good reps as you can.'),
      last ? h('div.muted', last) : null), h('button.link-btn.why', { type: 'button', 'aria-label': `Why this for ${ex?.name || 'this exercise'}?`, onclick: () => whySheet(i) }, 'Why?')) : last ? h('div.small.muted', last) : null,
    setup ? h('div.small.setup', icon('edit'), setup) : null,
    ex ? countRow(st, w, e, i, ex) : null,
    addedLine(st, w, e, i, ex),
    e.note ? h('div.small', { style: { fontStyle: 'italic' } }, e.note) : null,
    next?.[0] === i && !fixing ? tryCard(st, w, e, i) || moreCard(st, w, e, i, ex) : null,
    !w.editingId && !fixing ? buildCard(st, w, e, i, ex) || surpriseCard(st, w, e, i, ex) || (next?.[0] === i ? heaviestCard(st, w, e, i, ex) : null) || (next?.[0] === i ? restTip(st, e, ex) : null) : null,
    w.editingId ? setTable(e, i, kg) : h('div.set-list', setLines(e, i, next)));
}

/** A set in words: what was done, or what's planned. */
const lineText = (e, j) => { const s = e.sets[j]; return setText({ ...s, reps: s.reps ?? targetReps(e, j) }, units(), inSeconds(e)); };

/** The sets of an exercise, one line each. They're logged in the panel, so tapping one puts it there. */
function setLines(e, i, next, close) {
  let n = 0;
  return e.sets.map((s, j) => {
    const label = s.warmup ? 'Warm-up' : s.drop ? 'Drop' : `Set ${++n}`;
    const on = next?.[0] === i && next[1] === j;
    return h('button.set-line', { type: 'button', class: [s.done ? 'done' : '', on ? 'next' : '', s.drop ? 'drop' : ''].join(' '), 'aria-current': on ? 'true' : null, 'aria-label': `${label}, ${lineText(e, j)}, ${s.done ? 'done. Change it' : 'to do. Do this one now'}`,
      onclick: () => { close?.(); pick(i, j); } },
    h('span.set-no', label), h('span.grow.num', { 'data-set': `${i}:${j}` }, lineText(e, j)), s.done ? icon('check') : null);
  });
}

/** A past workout has no panel, so its sets are typed in here. */
function setTable(e, i, kg) {
  let n = 0;
  return h('div.stack',
    h('div.set-row.head', { class: kg ? '' : 'no-kg' }, h('span.center', 'Set'), kg ? h('span.center', units()) : null, h('span.center', inSeconds(e) ? 'Sec' : 'Reps'), h('span.center', { role: 'img', 'aria-label': 'Done' }, icon('check'))),
    e.sets.map((s, j) => setRow(e, i, s, j, s.warmup ? 'W' : s.drop ? 'D' : String(++n), kg)),
    h('div.acts.plain-acts',
      h('button.act', { type: 'button', 'aria-label': 'Add a set', onclick: () => { addSet(i); render(); } }, icon('plus'), 'Set'),
      h('button.act', { type: 'button', 'aria-label': 'Remove the last set', disabled: e.sets.length <= 1, onclick: () => removeSet(i) }, icon('minus'), 'Set'),
      canDrop(store.get(), aw(), e, e.sets.length - 1) ? h('button.act', { type: 'button', 'aria-label': 'Add a drop set after the last set', onclick: () => pastDrop(i) }, icon('plus'), 'Drop set') : null));
}

const removeSet = (i) => commitAW((a) => { const { sets } = a.exercises[i]; while (sets.length > 1 && sets.pop().drop); }, { rerender: true });
/** In a past workout: one more at the end. */
const pastDrop = (i) => commitAW((a) => { const e = a.exercises[i]; e.sets.push({ ...dropFor(e, e.sets.length - 1), done: true, warmup: false, drop: true }); }, { rerender: true });

/** '8 reps', or '6–8 reps' when sets differ. */
const aimReps = (reps, timed) => { const [a, b] = [Math.min(...reps), Math.max(...reps)]; return a === b ? countText(a, timed) : `${a}–${b} ${timed ? 'sec' : 'reps'}`; };

function setRow(e, i, s, j, label, kg = true) {
  const u = units();
  const kgIn = kg && numInput({ value: displayWeight(s.kg, u), label: `Set ${label} weight in ${u}`, placeholder: '–', onInput: (v) => { setKg(i, j, toKg(parseNum(v), u)); syncInputs(); } });
  if (kgIn) kgIn.dataset.k = `${i}:${j}:kg`;
  const repIn = numInput({ value: s.reps ?? '', decimal: false, label: `Set ${label} ${inSeconds(e) ? 'seconds' : 'reps'}`, placeholder: String(targetReps(e, j)), onInput: (v) => { setReps(i, j, parseNum(v)); syncInputs(); } });
  repIn.dataset.k = `${i}:${j}:reps`;
  return h('div.set-row', { class: [s.done ? 'done' : '', s.warmup ? 'warmup' : '', kg ? '' : 'no-kg'].join(' ') },
    s.drop ? h('span.idx', { 'aria-label': 'Drop set' }, label) : h('button.idx', { type: 'button', 'aria-pressed': String(!!s.warmup), 'aria-label': `Set ${label}${s.warmup ? ', warm-up' : ''}. Toggle warm-up`,
      onclick: () => commitAW((a) => { a.exercises[i].sets[j].warmup = !a.exercises[i].sets[j].warmup; }, { rerender: true }) }, label),
    kgIn || null, repIn,
    h('button.tick', { type: 'button', class: s.done ? 'on' : '', 'aria-pressed': String(!!s.done), 'aria-label': `Set ${label} done`, onclick: () => toggleDone(i, j) }, icon('check')));
}

/** Rest after a warm-up is short: it's light work. */
const WARMUP_REST = 45;

/** Tick or untick ONE set. Ticking starts the rest timer (after the pair, for supersets). */
function toggleDone(i, j) {
  T.unlockAudio();
  heldFor = null;
  let partnerHint = null;
  let ticked = false;
  commitAW((a, st) => {
    const e = a.exercises[i];
    const s = e.sets[j];
    s.done = !s.done;
    st.timer = null;
    if (!s.done || a.editingId) return;
    ticked = true;
    if (s.reps === null || s.reps === undefined) s.reps = targetReps(e, j);
    logSet(e, j);
    if (!a.exercises.some((x) => x.sets.some((y) => !y.done))) return; // nothing left to rest for
    if (s.warmup) { st.timer = T.startTimer(Math.min(WARMUP_REST, e.restSec), e.exId); return; }
    const p = partnerIndex(a, i);
    if (p >= 0) {
      const done = (x) => x.sets.filter((y) => y.done && isMain(y)).length;
      const remaining = a.exercises[p].sets.filter((y) => !y.done && isMain(y)).length;
      if (remaining > 0 && done(a.exercises[p]) < done(e)) { partnerHint = exName(st, a.exercises[p].exId); return; }
      st.timer = T.startTimer(Math.max(e.restSec, a.exercises[p].restSec), e.exId);
      return;
    }
    st.timer = T.startTimer(e.restSec, e.exId);
  });
  lastLogged = ticked ? [i, j] : null;
  picked = null;
  scrollToNext = true;
  render();
  if (partnerHint) toast(`Straight into ${partnerHint}, then rest`);
}

function addWarmups(i) {
  picked = null; lastLogged = null; // the sets move down
  commitAW((a, st) => {
    const e = a.exercises[i];
    const work = e.sets.find((s) => !s.warmup && s.kg);
    const ex = exById(st, e.exId);
    if (!work || !ex) return;
    const ws = L.warmupSets(work.kg, loadKind(ex), st.settings.units, st.settings.barKg);
    e.sets = [...ws.map((w) => ({ ...w, done: false, warmup: true })), ...e.sets.filter((s) => !s.warmup)];
  }, { rerender: true });
  const e = aw().exercises[i];
  if (!e.sets.some((s) => s.warmup)) toast(e.sets.some((s) => s.kg) ? 'No warm-up needed at this weight' : 'Enter a working weight first');
}

function renameSheet() {
  let name = aw().name;
  sheet('Workout name', (close) => h('div.stack',
    h('input', { type: 'text', value: name, 'data-autofocus': 'true', 'aria-label': 'Workout name', oninput: (e) => { name = e.target.value; } }),
    h('button.btn.primary', { type: 'button', onclick: () => { commitAW((a) => { a.name = name.trim() || a.name; a.named = true; }, { rerender: true }); close(); } }, 'Save')));
}

/** Move an exercise. One that's under way stays on screen; otherwise the order decides what's next. */
function reorder(from, to) {
  const w = aw();
  if (to < 0 || to >= w.exercises.length || to === from) return;
  const cur = w.editingId ? null : nextSet(w)?.[0] ?? null;
  const under = cur !== null && w.exercises[cur].sets.some((s) => s.done) ? w.exercises[cur] : null;
  const last = lastLogged && w.exercises[lastLogged[0]];
  const order = R.list.moveTo(w.exercises.map((_, k) => k), from, to);
  const at = (e) => order.indexOf(w.exercises.indexOf(e));
  const [f, l] = [under ? at(under) : null, last ? at(last) : null];
  openCards = new Set([...openCards].map((k) => order.indexOf(k)));
  commitAW((a) => { a.exercises = R.list.moveTo(a.exercises, from, to); });
  focusEx = f;
  picked = null;
  lastLogged = last ? [l, lastLogged[1]] : null;
  render();
}

function exerciseMenu(i) {
  const moveBy = (d) => reorder(i, i + d);
  const w = aw();
  const pair = partnerIndex(w, i);
  const canPair = pair < 0 && w.exercises[i + 1] && !w.exercises[i + 1].group && !w.exercises[i].group;
  sheet(exName(store.get(), w.exercises[i].exId), (close) => {
    const row = (ic, label, run, cls = '') => h('button.list-btn.menu' + cls, { type: 'button', onclick: () => { close(); run(); } }, icon(ic), h('span.grow', label));
    return h('div',
      row('swap', 'Swap exercise', () => swapSheet(i)),
      w.editingId ? null : row('ban', 'This hurts', () => hurtsSheet(w.exercises[i].exId, { profile: profileForSwap(store.get(), w), used: w.exercises.map((e) => e.exId), onSwap: (ex) => (ex ? swapTo(i, ex) : dropRest(i)) })),
      setsStep(i),
      w.exercises[i].sets.some((s) => s.warmup && !s.done) ? row('bolt', 'Skip the warm-up sets', () => { picked = null; lastLogged = null; commitAW((a) => { a.exercises[i].sets = a.exercises[i].sets.filter((s) => !s.warmup || s.done); }, { rerender: true }); })
        : row('bolt', 'Add warm-up sets', () => addWarmups(i)),
      row('timer', 'Change rest time', () => restSheet(i)),
      w.editingId ? null : row('play', 'Start rest timer now', timerSheet),
      row('edit', 'Setup notes, kept for next time', () => setupSheet(i)),
      row('note', 'Note for today', () => noteSheet(i)),
      pair >= 0 ? row('link', 'Stop taking turns', () => commitAW((a) => { const p = partnerIndex(a, i); delete a.exercises[i].group; delete a.exercises[p].group; }, { rerender: true }))
        : canPair ? row('link', 'Take turns with the next exercise', () => commitAW((a) => { a.exercises[i].group = 'Z'; a.exercises[i + 1].group = 'Z'; a.exercises = E.cleanGroups(a.exercises); }, { rerender: true })) : null,
      i > 0 ? row('arrow_u', 'Move up', () => moveBy(-1)) : null,
      i < w.exercises.length - 1 ? row('arrow_d', 'Move down', () => moveBy(1)) : null,
      row('trash', 'Remove exercise', () => commitAW((a) => { a.exercises.splice(i, 1); a.exercises = E.cleanGroups(a.exercises); focusEx = null; lastLogged = null; }, { rerender: true }), '.bad'));
  });
}

/** How many sets, in the menu. It stays open, so two more is two taps. */
function setsStep(i) {
  const n = h('strong.num', { 'aria-live': 'polite' });
  const btn = (ic, label, run) => h('button.btn.icon.small', { type: 'button', 'aria-label': label, onclick: () => { run(); draw(); } }, icon(ic));
  const less = btn('minus', 'Remove the last set', () => removeSet(i));
  const more = btn('plus', 'Add a set', () => { addSet(i); render(); });
  const draw = () => { const { length } = aw().exercises[i].sets.filter(isMain); n.textContent = String(length); less.disabled = length <= 1; };
  draw();
  return h('div.list-btn.menu.step-row', icon('dumbbell'), h('span.grow', 'Sets'), less, n, more);
}

function setupSheet(i) {
  const exId = aw().exercises[i].exId;
  sheet(`Setup notes: ${exName(store.get(), exId)}`, (close) => {
    const ta = h('textarea', { rows: 3, placeholder: 'e.g. seat height 4, narrow grip', 'data-autofocus': 'true', 'aria-label': 'Setup notes' }, store.get().exerciseNotes?.[exId] || '');
    return h('div.stack', h('p.small.muted', 'Shown every time you do this exercise.'), ta,
      h('button.btn.primary', { type: 'button', onclick: () => {
        store.commit((s) => { const v = ta.value.trim(); if (v) s.exerciseNotes[exId] = v; else delete s.exerciseNotes[exId]; }, { silent: true, flush: true });
        render(); close();
      } }, 'Save'));
  });
}

function noteSheet(i) {
  const e = aw().exercises[i];
  sheet('Note for today', (close) => {
    const ta = h('textarea', { rows: 3, 'data-autofocus': 'true', 'aria-label': 'Note' }, e.note || '');
    return h('div.stack', ta, h('button.btn.primary', { type: 'button', onclick: () => { commitAW((a) => { a.exercises[i].note = ta.value.trim(); }, { rerender: true }); close(); } }, 'Save'));
  });
}

/** The exercise the current rest belongs to. */
function timerExercise() {
  const w = aw();
  const id = store.get().timer?.exId;
  const i = lastLogged ? lastLogged[0] : w.exercises.findIndex((e) => e.exId === id);
  return w.exercises[i] ? i : nextSet(w)?.[0] ?? 0;
}

/** Change the rest: for every exercise (the new default) or just this one. A rest that's running follows. */
function restSheet(i) {
  const e = aw().exercises[i];
  if (!e) return;
  const name = exName(store.get(), e.exId);
  let sec = e.restSec;
  let all = true;
  sheet('Rest time', (close) => {
    const out = h('strong.big-num', { 'aria-live': 'polite' });
    const save = h('button.btn.primary.block.big', { type: 'button' });
    const note = h('p.small.muted');
    const chips = h('div.chip-grid', T.QUICK_CHIPS.map((c) => h('button.chip', { type: 'button', 'data-sec': String(c), onclick: () => set(c) }, `${c}s`)));
    const draw = () => {
      out.textContent = `${sec}s`;
      for (const c of chips.children) c.setAttribute('aria-pressed', String(Number(c.dataset.sec) === sec));
      save.textContent = all ? `Use ${sec}s for every exercise` : `Use ${sec}s for this exercise`;
      const own = Object.keys(store.get().settings.restOverrides || {}).length;
      note.textContent = !all ? `Only ${name}, every time you do it.` : `This becomes your usual rest, in your plan too.${own ? ` It replaces the rest you saved for ${own} exercise${own > 1 ? 's' : ''}.` : ''}`;
    };
    const set = (v) => { sec = Math.max(15, Math.min(600, v)); draw(); };
    save.addEventListener('click', () => { close(); changeRest(i, sec, all); });
    draw();
    return h('div.stack',
      h('div.row.between', h('button.btn.icon', { type: 'button', 'aria-label': 'Less rest', onclick: () => set(sec - 15) }, icon('minus')), out, h('button.btn.icon', { type: 'button', 'aria-label': 'More rest', onclick: () => set(sec + 15) }, icon('plus'))),
      chips,
      segmented({ label: 'Use for', value: 'all', options: [{ value: 'all', label: 'Every exercise' }, { value: 'one', label: 'Just this one' }], onChange: (v) => { all = v === 'all'; draw(); } }),
      note, save);
  });
}

function changeRest(i, sec, all, message = null) {
  const st = store.get();
  const editing = !!aw().editingId;
  const exId = aw().exercises[i].exId;
  const before = clone({ settings: st.settings, routine: st.routine, mine: st.mine, plans: st.plans, rests: aw().exercises.map((e) => e.restSec) });
  commitAW((a, s) => {
    Object.assign(s, R.setRest(s, sec, { all, exId: all ? null : exId }));
    if (editing) return; // a past workout keeps the rests it had
    a.exercises.forEach((e) => { if (all || e.exId === exId) e.restSec = sec; });
    if (s.timer) s.timer = T.retime(s.timer, sec);
  }, { rerender: true });
  toast(message || `${sec}s rest ${all ? 'for every exercise' : `for ${exName(st, exId)}`}`, { action: 'Undo', onAction: () => {
    commitAW((a, s) => {
      const { rests, ...rest } = before;
      Object.assign(s, rest);
      if (a && rests.length === a.exercises.length) a.exercises.forEach((e, k) => { e.restSec = rests[k]; });
    });
    if (aw()) render();
  } });
}

/** Close to a first full pull-up, going by everything else: have a go before the first set for those muscles. */
function tryCard(st, w, e, i) {
  if (w.editingId || easyNow(st, w)) return null;
  const muscle = (x) => exById(st, x.exId)?.primary;
  const { g, ready: r } = firstTry(st, w.exercises, library(st), { today: todayFn(), profile: profileForSwap(st, w) }) || {};
  if (!g || muscle(g) !== muscle(e) || w.exercises.some((x) => muscle(x) === muscle(e) && x.sets.some((s) => s.done))) return null;
  const name = exName(st, g.exId).toLowerCase();
  return h('div.banner.good', h('span.small', h('b', `Try a full ${name} first. `), readyText(st, r)),
    h('div.row', h('button.btn.small', { type: 'button', onclick: () => {
      commitAW((a, s) => {
        const one = makeEntry(s, exById(s, g.exId), { sets: 1, repMin: 1, repMax: 5, restSec: e.restSec });
        const at = e.group && a.exercises[i - 1]?.group === e.group ? i - 1 : i;
        a.exercises.splice(at, 0, { ...one, suggestion: null, sets: [{ kg: null, reps: 1, done: true, warmup: false }] });
        s.timer = T.startTimer(e.restSec, g.exId);
      });
      focusEx = null; lastLogged = null; scrollToNext = true;
      render();
      toast(`Your first full ${name}!`, { action: 'Undo', ms: 7000, onAction: () => { if (!aw()) return; commitAW((a, s) => { a.exercises = a.exercises.filter((x) => x.exId !== g.exId); s.timer = null; }); focusEx = null; render(); } });
    } }, icon('check'), 'I did one'),
    h('button.btn.small', { type: 'button', onclick: () => {
      commitAW((a, s) => { s.dismissed[`tried:${g.exId}`] = todayFn(); }, { rerender: true });
      toast('No problem. You\'ll be asked again in a few weeks.');
    } }, 'Not yet')));
}

/** The lifts for the same muscles have moved on since this number of reps was reached: go for more. */
function moreCard(st, w, e, i, ex) {
  if (w.editingId || easyNow(st, w) || !ex || e.test || e.sets.some((s) => s.done || s.kg > 0) || ['layoff', 'rusty', 'deload'].includes(e.suggestion?.reason)) return null;
  const m = moreReps(ex, { ...st, library: library(st), today: todayFn() });
  if (!m || m.target <= (e.sets[0].reps ?? targetReps(e, 0))) return null;
  const kg = m.lighter >= 1 ? `, and you're ${fmtWeight(m.lighter, units())} lighter` : '';
  return h('div.banner.good', h('span.small', h('b', `Try for ${m.target} in your first set. `), `Your best is ${m.now}, but lifts for the same muscles have moved up since then${kg}.`),
    h('div.row', h('button.btn.small', { type: 'button', onclick: () => commitAW((a) => { a.exercises[i].sets[0].reps = m.target; }, { rerender: true }) }, icon('target'), `Try for ${m.target}`)));
}

/** Short rests suit most sets, but heavy big lifts often need longer. Said once, when reps at the same weight have dropped by a few. */
function restTip(st, e, ex) {
  const heavy = ex?.type === 'compound' && !['bodyweight', 'bands'].includes(loadKind(ex));
  if (!heavy || e.restSec >= 60 || st.dismissed.restTip) return null;
  const did = e.sets.filter((s) => s.done && isMain(s));
  const [first, last] = [did[0], did.at(-1)];
  if (!(first?.kg > 0 && last.kg === first.kg && last.reps <= first.reps - 2)) return null;
  const done = (fn) => { commitAW((a, s) => { s.dismissed.restTip = todayFn(); fn?.(a, s); }, { rerender: true }); };
  return h('div.banner.info', h('span.small', h('b', `Down from ${first.reps} reps to ${last.reps}. `), `Big lifts like this often go better with more than ${e.restSec}s rest.`),
    h('div.row', h('button.btn.small', { type: 'button', onclick: () => done((a, s) => {
      Object.assign(s, R.setRest(s, 90, { type: 'compound' }));
      for (const x of a.exercises) if (exById(s, x.exId)?.type === 'compound' && x.restSec < 60) x.restSec = 90;
      if (s.timer) s.timer = T.retime(s.timer, 90);
    }) }, 'Use 90s for big lifts'), h('button.btn.small', { type: 'button', onclick: () => done() }, `Keep ${e.restSec}s`)));
}

function profileForSwap(st, w) {
  if (w.profileId) return profileOf(st, w.profileId);
  if (w.equipment) return { id: 'quick', name: 'Quick', equipment: w.equipment };
  return { id: 'all', name: 'All', equipment: [...new Set(st.profiles.flatMap((p) => p.equipment)), ...STRENGTH_EQUIPMENT] };
}

/** Stop an exercise here, keeping any sets already done. */
function dropRest(i) {
  commitAW((a) => {
    const done = a.exercises[i].sets.filter((x) => x.done);
    if (done.length) a.exercises[i].sets = done; else a.exercises.splice(i, 1);
    a.exercises = E.cleanGroups(a.exercises);
    focusEx = null; lastLogged = null;
  }, { rerender: true });
}

function swapSheet(i) {
  const st = store.get();
  const w = aw();
  swapPicker({ exId: w.exercises[i].exId, profile: profileForSwap(st, w), used: w.exercises.map((e) => e.exId), onPick: (ex) => swapTo(i, ex) });
}

/** Change one exercise for another, keeping any sets already lifted. */
function swapTo(i, ex) {
  commitAW((a, s) => {
    const old = a.exercises[i];
    const done = old.sets.filter((x) => x.done);
    const left = old.sets.filter((x) => isMain(x) && !x.done).length || 1;
    const [fresh] = fitFeel(a, s, [makeEntry(s, ex, { sets: left, goal: a.goal, ...E.swapFor(old, exById(s, old.exId), ex, ...E.styleFor({ heft: E.HEFT[a.goal] ? a.goal : null }, a.goal, s.settings)), group: old.group }, { deload: a.deload, profile: a.profileId ? profileOf(s, a.profileId) : null })]);
    a.exercises[i] = done.length ? fresh : { ...fresh, note: old.note };
    if (done.length) {
      // Keep what was already lifted as its own entry, ahead of the replacement (and of its superset partner).
      const { group, ...kept } = old;
      const at = group && a.exercises[i - 1]?.group === group ? i - 1 : i;
      a.exercises.splice(at, 0, { ...kept, sets: done });
      focusEx = i + 1;
    } else focusEx = i;
    s.timer = done.length ? s.timer : null;
    lastLogged = null;
  });
  scrollToNext = true;
  render();
}

/** Change what a running workout trains. Sets already done always stay. */
export function editMuscles() {
  if (!aw()) return;
  if (!open) openOverlay();
  const stash = {};
  const box = h('div');
  const said = h('p.small.muted', { role: 'status' }, 'Tap a muscle to add it or take it out. Sets you\'ve done always stay.');
  const others = () => { const st = store.get(); return openSessions(findSession(st, aw().sessionId).plan, st.workouts).filter((x) => x.id !== aw().sessionId); };
  const begun = (e) => e.sets.some((s) => s.done);
  /** How long what's left takes. */
  const leftMin = () => { const xs = aw().exercises.map((e) => ({ ...e, type: exById(store.get(), e.exId)?.type, sets: e.sets.filter((s) => isMain(s) && !s.done).length })).filter((e) => e.sets); return xs.length ? Math.max(1, Math.round(E.estimateSessionSec({ exercises: xs, warmupSec: 0 }, E.paceOf(store.get().workouts)) / 60)) : 0; };
  const change = (want) => {
    const st = store.get();
    const w = aw();
    const off = (e) => !want.includes(e.muscle);
    const gone = w.exercises.filter((e) => off(e) && !begun(e));
    const part = w.exercises.filter((e) => off(e) && begun(e));
    const missing = MUSCLES.filter((m) => want.includes(m) && !w.exercises.some((e) => e.muscle === m));
    const fresh = R.extraFor(missing.filter((m) => !stash[m]), w.exercises, others(), { ...planCtx(st, w.goal), profile: profileForSwap(st, w) });
    const back = missing.flatMap((m) => stash[m] || []);
    for (const e of gone) stash[e.muscle] = [...(stash[e.muscle] || []), e];
    for (const m of missing) delete stash[m];
    commitAW((a, s) => {
      const was = R.musclesIn(a.exercises);
      const place = a.profileId ? profileOf(s, a.profileId) : null;
      const more = fresh.map((e) => makeEntry(s, exById(s, e.exId), { ...e, goal: a.goal }, { deload: a.deload, profile: place }));
      const keep = (xs) => E.cleanGroups(xs.filter((e) => !gone.some((g) => g.exId === e.exId)).map((e) => (off(e) ? { ...e, sets: e.sets.filter((x) => x.done) } : e)));
      const plain = back.map(({ group, ...e }) => e);
      a.exercises = [...keep(a.exercises), ...plain, ...fitFeel(a, s, more)];
      for (const nameOf of [dayName, quickName]) if (R.plainName(a.name) === nameOf(was) && a.exercises.length) { a.name = nameOf(R.musclesIn(a.exercises)); break; }
    });
    focusEx = null; lastLogged = null; openCards = new Set();
    const none = missing.filter((m) => !aw().exercises.some((e) => e.muscle === m));
    const names = (xs) => xs.map((e) => exName(st, e.exId)).join(', ');
    said.textContent = [
      fresh.length || back.length ? `Added ${names([...back, ...fresh])}.` : null,
      gone.length ? `Took out ${names(gone)}.` : null,
      part.length ? `Kept the sets you've done of ${names(part)}.` : null,
      none.length ? `No ${muscleText(none).toLowerCase()} exercises for this equipment.` : null,
      fresh.length || back.length || gone.length ? `About ${leftMin()} min left to do.` : null,
    ].filter(Boolean).join(' ');
    draw();
    render();
  };
  const draw = () => {
    const at = box.contains(document.activeElement) ? document.activeElement.dataset.m : null;
    box.replaceChildren(musclePick(R.musclesIn(aw().exercises), change, { pictures: true }));
    if (at) box.querySelector(`[data-m="${at}"]`)?.focus();
  };
  draw();
  sheet('Muscles today', (close) => h('div.stack', box, said, h('div.sheet-foot', h('button.btn.primary.block', { type: 'button', onclick: () => close() }, 'Done'))));
}

function addExerciseSheet() {
  const st = store.get();
  const w = aw();
  exercisePicker({ profile: profileForSwap(st, w), multi: true, onPick: (ex) => commitAW((a, s) => {
    a.exercises.push(...fitFeel(a, s, [makeEntry(s, ex, { sets: 3, goal: a.goal }, { deload: a.deload, profile: a.profileId ? profileOf(s, a.profileId) : null })]));
  }, { rerender: true }) });
}

function cardioCard(st, c, i) {
  const running = !!c.timerStart;
  const iv = c.intensity === 'intervals' ? (c.interval || { work: 30, rest: 30, rounds: 10, startedAt: null }) : null;
  const ivField = (key, label) => field(label, numInput({ value: iv[key], decimal: false, label, onInput: (v) => commitAW((a) => {
    const n = parseNum(v); if (!n) return; a.cardio[i].interval = { ...(a.cardio[i].interval || iv), [key]: Math.round(n) };
  }) }));
  return h('div.card.cardio',
    h('div.card-head', h('div.row', actIcon(c.activityId), h('h2', c.finisher ? 'Finisher' : 'Cardio')),
      h('button.btn.icon.small', { type: 'button', 'aria-label': 'Remove cardio', onclick: () => commitAW((a) => { a.cardio.splice(i, 1); }, { rerender: true }) }, icon('close'))),
    h('select', { 'aria-label': 'Activity', onchange: (ev) => commitAW((a) => { a.cardio[i].activityId = ev.target.value; }, { rerender: true }) },
      activities(st).map((a) => h('option', { value: a.id, selected: a.id === c.activityId }, a.name))),
    segmented({ small: true, label: 'Intensity', value: c.intensity, options: [{ value: 'steady', label: 'Steady' }, { value: 'intervals', label: 'Intervals' }], onChange: (v) => commitAW((a) => { a.cardio[i].intensity = v; }, { rerender: true }) }),
    c.intensity === 'steady' ? h('div.tiny.muted', 'Easy enough to hold a conversation') : null,
    iv ? h('div.card.flat',
      iv.startedAt ? h('div.center', h('div.big-num', { 'data-interval': String(i) }, ''), h('div.small.muted', { 'data-interval-sub': String(i) }, ''))
        : h('div.grid3', ivField('work', 'Work (s)'), ivField('rest', 'Rest (s)'), ivField('rounds', 'Rounds')),
      h('button.btn.small' + (iv.startedAt ? '' : '.primary'), { type: 'button', onclick: () => commitAW((a) => {
        const x = a.cardio[i];
        x.interval = { ...(x.interval || iv) };
        if (x.interval.startedAt) {
          const stt = L.intervalState(x.interval, Date.now());
          x.minutes = Math.max(1, Math.round(stt.elapsed / 60));
          x.interval.startedAt = null;
        } else x.interval.startedAt = Date.now();
      }, { rerender: true }) }, iv.startedAt ? 'Stop interval timer' : `Start interval timer (${Math.round((iv.rounds * iv.work + (iv.rounds - 1) * iv.rest) / 60)} min)`)) : null,
    field('Minutes', numInput({ value: c.minutes ?? '', decimal: false, label: 'Minutes', onInput: (v) => commitAW((a) => { a.cardio[i].minutes = parseNum(v); }) })),
    h('div.row.between',
      !iv ? h('button.btn.small', { type: 'button', onclick: () => commitAW((a) => {
        const x = a.cardio[i];
        if (x.timerStart) { x.minutes = Math.max(1, Math.round((Date.now() - x.timerStart) / 60000)); x.timerStart = null; }
        else x.timerStart = Date.now();
      }, { rerender: true }) }, running ? h('span', 'Stop ', h('span.num', { 'data-cardio-timer': String(c.timerStart) }, '')) : 'Start timer') : h('span'),
      h('button.tick', { type: 'button', class: c.done ? 'on' : '', 'aria-pressed': String(!!c.done), 'aria-label': 'Cardio done', onclick: () => commitAW((a) => { const x = a.cardio[i]; x.done = !x.done; x.at = Date.now(); }, { rerender: true }) }, icon('check'))));
}

// ---------- Timer bar ----------

function tick() {
  if (!open) return;
  const st = store.get();
  const w = st.activeWorkout;
  if (elapsedEl && w) elapsedEl.textContent = fmtDuration((Date.now() - w.startedAt) / 1000);
  for (const el of document.querySelectorAll('[data-cardio-timer]')) el.textContent = fmtDuration((Date.now() - Number(el.dataset.cardioTimer)) / 1000);
  // Interval timers: beep on each phase change.
  w?.cardio?.forEach((c, i) => {
    if (!c.interval?.startedAt) return;
    const s = L.intervalState(c.interval, Date.now());
    const big = document.querySelector(`[data-interval="${i}"]`);
    const sub = document.querySelector(`[data-interval-sub="${i}"]`);
    if (big) big.textContent = s.phase === 'done' ? 'Done' : `${s.phase === 'work' ? 'Work' : 'Rest'} ${T.display(s.remaining)}`;
    if (sub) sub.textContent = s.phase === 'done' ? `${fmtDuration(s.total)} total` : `Round ${s.round} of ${c.interval.rounds}`;
    const key = `${s.phase}-${s.round}`;
    if (intervalPhase[i] && intervalPhase[i] !== key) { T.beep(); T.vibrate(); }
    intervalPhase[i] = key;
    if (s.phase === 'done') {
      commitAW((a) => { const x = a.cardio[i]; x.minutes = Math.max(1, Math.round(s.total / 60)); x.interval.startedAt = null; x.done = true; x.at = Date.now(); }, { rerender: true });
      delete intervalPhase[i];
    }
  });
  tickHold(w);
  if (!restEl) return;
  const t = store.get().timer;
  const now = Date.now();
  const state = !t ? 'idle' : T.isOver(t, now) ? 'over' : 'run';
  if (restEl.dataset.state !== state) {
    restEl.dataset.state = state;
    restEl.className = `rest ${state}`;
    const clearTimer = () => { store.commit((s) => { s.timer = null; }, { silent: true, flush: true }); tick(); };
    const logged = lastLogged && w?.exercises[lastLogged[0]]?.sets[lastLogged[1]];
    const got = logged?.done ? winText(store.get(), w) : null;
    const then = logged?.done && w.exercises[lastLogged[0]].sets[lastLogged[1] + 1];
    const undo = logged?.done ? h('button.undo', { type: 'button', onclick: undoLast }, icon('check'), got ? h('strong.got', { role: 'status' }, got) : `${setText(logged, units(), w.exercises[lastLogged[0]]?.timed)}${then?.drop ? ` + ${setText(then, units())}` : ''} logged`, h('b', 'Undo')) : null;
    if (state === 'idle') restEl.replaceChildren(...(undo ? [undo] : []));
    else if (state === 'run') {
      restEl.replaceChildren(
        h('div.rest-bar', h('i', { 'data-restbar': '1' })),
        h('div.row.between.nowrap',
          h('button.grow.plain.rest-edit', { type: 'button', 'aria-label': `Change the rest time, now ${t.durationSec} seconds`, onclick: () => restSheet(timerExercise()) },
            h('span.rest-label', 'Rest ', h('b', 'Change')), h('span.count', { 'data-count': '1' }, T.display(T.remaining(t, now)))),
          h('div.row.nowrap', { style: { gap: '6px' } },
            h('button.btn.small', { type: 'button', 'aria-label': 'Minus 15 seconds', onclick: () => adjustRest(-15) }, '−15'),
            h('button.btn.small', { type: 'button', 'aria-label': 'Plus 15 seconds', onclick: () => adjustRest(15) }, '+15'),
            h('button.btn.small', { type: 'button', 'aria-label': 'Skip rest', onclick: clearTimer }, 'Skip'))),
        ...(undo ? [undo] : []));
    } else {
      restEl.replaceChildren(h('div.row.between.nowrap', h('div.count.small-count', { role: 'alert' }, 'Rest over. Go!'), h('button.btn.small', { type: 'button', onclick: clearTimer }, 'OK')));
      if (!t.alerted) {
        store.commit((s) => { if (s.timer) s.timer.alerted = true; }, { silent: true });
        T.beep();
        T.vibrate();
        restEl.classList.add('flash');
      }
    }
  }
  if (state === 'run') {
    const c = restEl.querySelector('[data-count]');
    if (c) c.textContent = T.display(T.remaining(t, now));
    const b = restEl.querySelector('[data-restbar]');
    if (b) b.style.width = `${Math.max(0, Math.min(100, (T.remaining(t, now) / Math.max(1, t.durationSec)) * 100))}%`;
  }
}

function startRest(sec) {
  T.unlockAudio();
  store.commit((s) => { s.timer = T.startTimer(sec, null); }, { silent: true });
  tick();
}

function adjustRest(d) {
  store.commit((s) => { if (s.timer) s.timer = T.adjust(s.timer, d); }, { silent: true });
  if (restEl) restEl.dataset.state = '';
  tick();
}

// ---------- Finish / discard ----------

async function discard() {
  const ok = await confirmSheet('Discard workout?', 'Nothing from this workout will be saved.', { ok: 'Discard', danger: true });
  if (!ok) return;
  store.commit((s) => { s.activeWorkout = null; s.timer = null; }, { silent: true, flush: true });
  closeOverlay();
}

function cleanEntry(e) {
  return { exId: e.exId, note: e.note || '', restSec: e.restSec, repMin: e.repMin, repMax: e.repMax, ...(e.group ? { group: e.group } : {}), ...(e.test ? { test: e.test } : {}), ...(e.eased ? { eased: true } : {}), ...(e.timed ? { timed: true } : {}),
    sets: e.sets.filter((s) => s.done && Number.isFinite(s.reps) && s.reps > 0)
      .map((s, j, all) => ({ kg: s.kg ?? 0, reps: s.reps, done: true, warmup: !!s.warmup, ...(s.drop && all.slice(0, j).some(isMain) ? { drop: true } : {}), ...(Number.isFinite(s.rir) ? { rir: s.rir } : {}) })) };
}

/** Name an unnamed workout after its main muscles (or its cardio). */
export function autoName(w, st) {
  if (w.named || w.sessionId || w.name !== 'Workout') return w.name;
  const sets = {};
  for (const e of w.exercises) sets[e.muscle] = (sets[e.muscle] || 0) + e.sets.filter((s) => s.done && isMain(s)).length;
  const top = Object.entries(sets).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([m]) => MUSCLE_LABEL[m]);
  if (top.length) return top.join(' & ');
  const c = w.cardio.find((x) => x.done);
  return c ? actName(st, c.activityId) : 'Workout';
}

/** The one question Finish asks, when there are sets left. Resolves to one of the choices' keys, or 'cancel'. choices: [[key, label, class]] */
const askLeft = (title, text, choices) => new Promise((resolve) => {
  let picked = 'cancel';
  sheet(title, (close) => h('div.stack', h('p', text),
    choices.map(([key, label, cls = '']) => h(`button.btn.big.block${cls}`, { type: 'button', onclick: () => { picked = key; close(); } }, label))),
  { onClose: () => resolve(picked) });
});

/** After this long with nothing logged, a workout ended when its last set did: Finish was forgotten. */
const LEFT_OPEN = 15 * 60000;
/** When it ended: now, or at the last set. */
function endOf(w, now) {
  const last = Math.max(0, ...w.exercises.flatMap((e) => e.sets.map((s) => (s.done && s.at) || 0)), ...w.cardio.map((c) => (c.done && c.at) || 0));
  return last && now - last > LEFT_OPEN ? last : now;
}

async function finish() {
  let w = aw();
  const end = endOf(w, Date.now()); // before any that weren't ticked are
  const open = (s) => !s.done && Number.isFinite(s.reps) && s.reps > 0 && !s.warmup;
  const where = (f) => w.exercises.flatMap((e, i) => e.sets.flatMap((s, j) => (f(s) ? [[i, j]] : [])));
  let part = false;
  if (!w.editingId) {
    const all = where(isMain).length;
    const [did, ready] = [where((s) => isWorking(s)).length, where((s) => isMain(s) && open(s)).length];
    const left = all - did;
    const every = ready && ready === left ? [['tick', left > 1 ? `I did them all` : 'I did it']] : [];
    const none = !did && !w.cardio.some((c) => c.done && c.minutes > 0);
    // Stopping early in one from the plan: it's fair to want it again, rather than wait a whole turn for what was missed.
    const early = !none && w.sessionId && did * 2 < all;
    const r = none ? await askLeft('Nothing logged yet', left ? 'Press Done after each set and it\'s saved.' : 'There are no sets or cardio in this one.', [['cancel', 'Keep going', '.primary'], ...every, ['discard', 'Discard workout', '.danger']])
      : !left ? 'skip'
        : await askLeft(`${left} set${left > 1 ? 's' : ''} left`, early ? `You've done ${did} of ${all}. They're saved either way.` : 'Only what you\'ve logged is saved.',
          [...(early ? [['part', 'Finish, and do it again next', '.primary'], ['skip', 'Finish, and count it as done']] : [['skip', 'Finish', '.primary']]), ...every, ['cancel', 'Keep going', '.ghost']]);
    if (r === 'cancel') return;
    if (r === 'discard') { store.commit((s) => { s.activeWorkout = null; s.timer = null; }, { silent: true, flush: true }); closeOverlay(); return; }
    part = r === 'part';
    if (r === 'tick' && !await settle(where(open))) return;
    if (r === 'tick') commitAW((a) => { for (const e of a.exercises) for (let j = e.sets.length - 1; j >= 0; j--) { const s = e.sets[j]; if (open(s)) logSet(e, j); } });
  }
  if (!await settle(where((s) => s.done && s.reps > 0))) return;
  const st = store.get();
  w = aw();
  const now = Date.now();
  const exercises = w.exercises.map(cleanEntry).filter((e) => e.sets.some(isWorking)); // warm-ups alone aren't a workout
  const cardio = w.cardio.filter((c) => c.done && c.minutes > 0).map((c) => ({ activityId: c.activityId, minutes: c.minutes, distanceKm: c.distanceKm ?? null, avgHr: c.avgHr ?? null, intensity: c.intensity, finisher: !!c.finisher }));
  if (!exercises.length && !cardio.length) {
    const ok = await confirmSheet('Nothing logged', 'No sets or cardio are marked done. Discard this workout?', { ok: 'Discard', danger: true });
    if (ok) { store.commit((s) => { s.activeWorkout = null; s.timer = null; }, { silent: true, flush: true }); closeOverlay(); }
    return;
  }
  const name = autoName(w, st);
  if (w.editingId) {
    // How long one added afterwards took isn't known.
    const orig = st.workouts.find((x) => x.id === w.editingId) || { id: w.id, startedAt: null, endedAt: now, durationSec: null, sessionId: w.sessionId, ...(w.mine ? { mine: w.mine } : {}), place: w.place, prs: [] };
    const saved = { ...orig, date: w.date, name, note: w.note || '', exercises, cardio };
    store.commit((s) => { s.workouts = putWorkout(s.workouts, saved); s.activeWorkout = null; s.timer = null; }, { silent: true, flush: true, finished: saved.id });
    closeOverlay();
    toast(w.adding ? 'Workout added' : 'Workout updated');
    return;
  }
  const saved = { id: w.id, date: w.date, startedAt: w.startedAt, endedAt: now, durationSec: Math.round((end - w.startedAt) / 1000),
    sessionId: part ? null : w.sessionId, place: w.profileId || null, name, note: w.note || '', exercises, cardio, prs: [], ...(w.feel ? { feel: w.feel } : {}), ...(w.extra ? { extra: true } : {}), ...(part ? { part: true } : {}), ...(w.mine ? { mine: w.mine } : {}) };
  const win = todaysWin(st, w);
  const less = w.deload ? [] : wentLight(st, w.exercises, library(st), saved.place);
  saved.prs = detectPRs(saved, st.workouts.filter((x) => x.date <= saved.date));
  store.commit((s) => { s.workouts.push(saved); s.activeWorkout = null; s.timer = null; }, { silent: true, flush: true, finished: saved.id });
  closeOverlay();
  summarySheet(saved, less, win);
}

/** The week so far and what's next, after a workout. */
function weekLine(st) {
  const { streak, week: w } = streakOf(st, todayFn());
  const today = todayFn();
  const plan = st.routine?.active && st.routine.sessions.length;
  const day = plan ? upNext(st, today)[0] : null;
  const name = day && (openSessions(st.plans[weekStart(today)], st.workouts).find((x) => x.dayId === day.id) || day).name;
  // How many rest days come first.
  const rests = day && restOn(st, addDays(today, 1), today) ? Math.max(1, cardsAfter(st, today).findIndex((c) => c.day)) : 0;
  const next = rests ? ` ${rests > 1 ? `The next ${rests} days are rest days` : 'Tomorrow\'s a rest day'}, then ${name}.` : day && st.routine.sessions.length > 1 ? ` Next: ${name}.` : '';
  return (w.hit ? `Weekly goal met: ${w.days} of ${w.goal} days.${streak > 1 ? ` ${streak} weeks in a row.` : ''}` : `${w.days} of ${w.goal} days this week.`) + next;
}

/** Lifted clearly less than usual without saying so: was it on purpose? Counted unless told otherwise. */
function lessCard(st, w, less, redraw) {
  const names = less.map((id) => exName(st, id).toLowerCase());
  const list = names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ');
  return h('div.banner.info', h('strong', 'Lighter on purpose?'), h('span.small', `You lifted less than usual on ${list}. If you meant to, it won't count towards your strength or your next weights.`),
    h('div.row', h('button.btn.small', { type: 'button', onclick: () => {
      store.commit((s) => {
        for (const e of s.workouts.find((x) => x.id === w.id)?.exercises || []) if (less.includes(e.exId)) e.eased = true;
        s.workouts = recomputeAllPRs(s.workouts);
      }, { flush: true, finished: w.id });
      redraw();
      toast('Left out of your strength');
    } }, 'Yes, on purpose'), h('button.btn.small', { type: 'button', onclick: redraw }, 'No, count it')));
}

/** less: exercise ids that went lighter than usual, to ask about. */
function summarySheet(saved, less = [], win = null) {
  const box = h('div');
  sheet('Workout saved', (close) => {
    const draw = (ask) => box.replaceChildren(summary(saved.id, ask, win, () => draw([]), close));
    draw(less);
    return box;
  });
}

function summary(id, less, win, redraw, close) {
  const st = store.get();
  const w = st.workouts.find((x) => x.id === id);
  const { volume, sets } = workoutVolume(w);
  const mins = w.cardio.reduce((a, c) => a + c.minutes, 0);
  const u = units();
  const verdict = goalVerdict(st, w, todayFn());
  return h('div.stack',
    less.length ? null : winResult(st, w, win, todayFn()),
    h('p.muted', weekLine(st)),
    less.length ? lessCard(st, w, less, redraw) : null,
    less.length ? null : earnedCard(st, w, todayFn(), win), // what goes up depends on the answer
    less.length ? null : shortCard(st, w, todayFn(), { win }),
    h(sets && volume && !mins ? 'div.tiles.three' : 'div.tiles',
      h('div.tile', h('div.v', fmtDuration(w.durationSec)), h('div.l', 'Duration')),
      sets ? h('div.tile', h('div.v', String(sets)), h('div.l', sets === 1 ? 'Set' : 'Sets')) : null,
      volume ? h('div.tile', h('div.v', fmtVolume(volume, u)), h('div.l', 'Lifted')) : null,
      mins ? h('div.tile', h('div.v', `${mins} min`), h('div.l', 'Cardio')) : null),
    recordsCard(st, w, { brief: true }),
    verdict ? h('div.row.nowrap.verdict.small', icon('target'), h('span.grow', verdict)) : null,
    h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => close() }, 'Done')));
}

// ---------- Quick cardio log ----------

export function quickCardio({ date = todayFn() } = {}) {
  const st = store.get();
  const d = { date, activityId: 'walk', minutes: 30, intensity: 'steady' };
  sheet('Log cardio', (close) => h('div.stack',
    h('p.small.muted', 'For cardio you tracked elsewhere, for example on your Apple Watch.'),
    field('Date', h('input', { type: 'date', value: d.date, max: todayFn(), onchange: (e) => { d.date = e.target.value; } })),
    field('Activity', h('select', { onchange: (e) => { d.activityId = e.target.value; } }, activities(st).map((a) => h('option', { value: a.id }, a.name)))),
    segmented({ label: 'Intensity', value: 'steady', options: [{ value: 'steady', label: 'Steady' }, { value: 'intervals', label: 'Intervals' }], onChange: (v) => { d.intensity = v; } }),
    field('Minutes', numInput({ value: d.minutes, decimal: false, label: 'Minutes', onInput: (v) => { d.minutes = parseNum(v); } })),
    h('button.btn.primary.big', { type: 'button', onclick: () => {
      if (!(d.minutes > 0)) { toast('Enter the minutes'); return; }
      const w = { id: uid(), date: d.date, startedAt: null, endedAt: Date.now(), durationSec: d.minutes * 60, sessionId: null,
        name: actName(st, d.activityId), note: '', exercises: [], prs: [],
        cardio: [{ activityId: d.activityId, minutes: d.minutes, intensity: d.intensity, finisher: false }] };
      store.commit((s) => { s.workouts.push(w); }, { flush: true, finished: w.id });
      close();
      toast('Cardio logged');
    } }, 'Save')));
}

/** Resume a workout left open (e.g. after iOS closed the app). */
export function resumeIfActive() {
  if (aw()) openOverlay();
}
