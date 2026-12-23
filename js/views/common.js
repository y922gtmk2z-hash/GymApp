// Helpers shared by views.
import { h, sheet, icon, bar } from '../ui.js';
import { iconSvg } from '../icons.js';
import { exerciseSvg, bodySvg, combinedLevels, exerciseLevels } from '../bodymap.js';
import { poseSvg, cropFor } from '../figure.js';
import { howTo, cardioHowTo } from '../howto.js';
import * as store from '../store.js';
import { gameState } from '../game.js';
import { MUSCLE_LABEL, muscleGroups, EQUIPMENT_LABEL, allExercises, allActivities, findExercise, findActivity } from '../data.js';
import { estimateSessionSec } from '../engine.js';
import { zone2 } from '../weight.js';
import { restingIds } from '../away.js';
import { metricSeries } from '../stats.js';
import { addDays, fmtDate, weekday, WEEKDAY_SHORT, weekStart } from '../util.js';

export const library = (st) => allExercises(st.customExercises);
export const activities = (st) => allActivities(st.customActivities);
export const exName = (st, id) => findExercise(id, st.customExercises)?.name || id;
export const actName = (st, id) => findActivity(id, st.customActivities)?.name || id;
export const exById = (st, id) => findExercise(id, st.customExercises);
export const profileOf = (st, id) => st.profiles.find((p) => p.id === id) || st.profiles[0];

/** Exercises never to suggest: ones the person ruled out, and ones being rested. */
export const prefsOf = (st) => ({ ...st.exercisePrefs, exclude: [...st.exercisePrefs.exclude, ...restingIds(st.resting)] });

/** What filling a day needs to know about this person. */
export const planCtx = (st, goal = st.builder.goal) => ({ goal, focus: st.builder.focus, supersets: !!st.builder.supersets, finisher: !!(st.weightGoal?.active && st.weightGoal.finishers),
  library: library(st), profiles: st.profiles, settings: st.settings, prefs: prefsOf(st) });

// ---------- Pictures ----------

export { icon };
/** Muscle-map icon for an exercise. */
export const exIcon = (ex, cls = '') => h('span.ex-ic' + cls, { html: exerciseSvg(ex), 'aria-hidden': 'true' });
export const actIcon = (id, cls = '') => h('span.ex-ic.act' + cls, { html: iconSvg(id), 'aria-hidden': 'true' });
export const bodyFig = (levels, cls = '', label = null) => h('div.body-fig' + cls, { html: bodySvg(levels), ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) });
export const sessionExercises = (st, s) => (s.exercises || []).map((e) => exById(st, e.exId)).filter(Boolean);
export const sessionLevels = (st, s) => combinedLevels(sessionExercises(st, s));

/** 'Chest, back and quads' for a session. */
export function muscleText(muscles, max = 4) {
  const names = muscleGroups(muscles).map((x) => x.toLowerCase());
  if (!names.length) return '';
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  const t = rest ? `${shown.join(', ')} +${rest}` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0];
  return t[0].toUpperCase() + t.slice(1);
}

export const equipText = (equip) => (equip?.length ? equip.map((alt) => alt.map((t) => EQUIPMENT_LABEL[t]).join(' + ')).join(' or ') : 'No equipment');

/** Extra buttons for the exercise sheet, added by other modules. Each: (st, exId, close) => Node|null */
export const infoExtras = [];

/** How to do an exercise: start and finish pictures, steps, and what it works. `action`: optional {label, run}. */
export function exerciseInfo(st, exId, { action = null } = {}) {
  const ex = exById(st, exId);
  if (!ex) return;
  const how = howTo(exId);
  const note = st.exerciseNotes?.[exId];
  sheet(ex.name, (close) => h('div.stack',
    how ? h('div.pose', { class: how.frames.length > 1 ? '' : 'one', role: 'img', 'aria-label': `${ex.name}: ${how.frames.map(([l]) => l.toLowerCase()).join(', then ')}` }, poseFrames(ex, how)) : null,
    how?.note ? h('p.tiny.muted.center', how.note) : null,
    how ? h('ol.steps-list', how.steps.map((t) => h('li', h('span', t)))) : h('p.muted', 'This is your own exercise, so there are no instructions. You can keep setup notes for it during a workout.'),
    how ? h('div.avoid', h('strong', 'Avoid'), h('span', how.avoid)) : null,
    note ? h('div.avoid.mine', h('strong', 'Your setup'), h('span', note)) : null,
    h('div.works', bodyFig(combinedLevels([ex]), how ? '.small-fig' : '.mid', `Works ${muscleText([ex.primary])}`),
      h('div.stack.tight.grow',
        h('div.small', h('i.swatch.l3'), h('b', 'Main muscle'), ' ', h('span.muted', MUSCLE_LABEL[ex.primary])),
        ex.secondary?.length ? h('div.small', h('i.swatch.l1'), h('b', 'Also works'), ' ', h('span.muted', ex.secondary.map((m) => MUSCLE_LABEL[m]).join(', '))) : null,
        h('div.small', h('b', 'Equipment'), ' ', h('span.muted', equipText(ex.equip))))),
    infoExtras.map((f) => f(st, exId, close)),
    action ? h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); action.run(); } }, action.label)) : null));
}

function poseFrames(ex, how) {
  const box = cropFor(how.frames.map(([, p]) => p), how.gear);
  return how.frames.map(([label, p], i) => h('figure', { 'aria-hidden': 'true' }, h('div', { html: poseSvg(p, how.gear, exerciseLevels(ex), box) }),
    h('figcaption', how.frames.length > 1 ? h('b', String(i + 1)) : null, label)));
}

/** How to do a cardio activity. */
export function activityInfo(st, id) {
  const steps = cardioHowTo(id);
  if (!steps) return;
  sheet(actName(st, id), h('div.stack', h('div.pose.one.act', actIcon(id, '.xl')), h('ol.steps-list', steps.map((t) => h('li', h('span', t))))));
}

/** An exercise's picture as a button that opens its how-to. */
export const howBtn = (st, exId, cls = '', opts) => h('button.icon-btn.how', { type: 'button', 'aria-label': `How to do ${exName(st, exId)}`, onclick: () => exerciseInfo(store.get(), exId, opts) }, exIcon(exById(st, exId), cls));

/** Handle for dragToReorder(). onStep(-1|1) moves it with the arrow keys. */
export const dragGrip = (name, i, n, onStep) => h('button.grip', { type: 'button', 'aria-label': `Reorder ${name}, ${i + 1} of ${n}. Drag, or use the up and down arrow keys`, onkeydown: (ev) => {
  const d = { ArrowUp: -1, ArrowDown: 1 }[ev.key];
  if (!d || i + d < 0 || i + d >= n) return;
  ev.preventDefault();
  onStep(d);
} }, icon('grip'));

/** Handle for dragToSlot(). onStep(-1|1) moves it a day with the arrow keys. */
export const dayGrip = (name, day, onStep) => h('button.grip', { type: 'button', 'aria-label': `Move ${name}, ${day}. Drag, or use the up and down arrow keys`, onkeydown: (ev) => {
  const d = { ArrowUp: -1, ArrowDown: 1 }[ev.key];
  if (d) { ev.preventDefault(); onStep(d); }
} }, icon('grip'));

/** Inputs for the points, streak and quest rules. */
export const gameInput = (st, today) => ({ workouts: st.workouts, metrics: st.metrics, weightGoal: st.weightGoal, goals: st.game.goals, away: st.away, exMuscle: (id) => exById(st, id)?.primary || null, today });
export const game = (st, today) => gameState(gameInput(st, today));

export function latestMetric(st, key) {
  const s = metricSeries(st.metrics, key);
  return s.length ? s[s.length - 1].y : null;
}

export function zone2For(st, today) {
  return zone2(st.user.birthYear, latestMetric(st, 'restingHr'), today);
}

export function planFor(st, wk) {
  return st.plans[wk] || null;
}

export function sessionMinutes(s) {
  return Math.round(estimateSessionSec(s) / 60);
}

/** Workouts that came from a planned session. */
export function workoutForSession(st, sessionId) {
  return st.workouts.find((w) => w.sessionId === sessionId) || null;
}

/** The week at a glance: a ring per planned session, filled once done. */
export function weekStrip(st, wk, today, { onDay } = {}) {
  const plan = planFor(st, wk);
  return h('div.weekstrip', { role: 'group', 'aria-label': 'This week' },
    Array.from({ length: 7 }, (_, i) => {
      const date = addDays(wk, i);
      const sessions = (plan?.sessions || []).filter((s) => s.date === date);
      const dots = sessions.map((s) => {
        const done = workoutForSession(st, s.id);
        return h('span.dot', { class: [s.kind === 'cardio' ? 'cardio' : 'planned', done ? 'done' : '', s.skipped ? 'skipped' : !done && date < today && plan ? 'missed' : ''].join(' ') });
      });
      const adhoc = st.workouts.some((w) => w.date === date && !w.sessionId);
      if (adhoc) dots.push(h('span.dot.done'));
      const label = `${date === today ? 'Today, ' : ''}${WEEKDAY_SHORT[i]} ${fmtDate(date)}: ${sessions.length ? sessions.map((s) => s.name + (workoutForSession(st, s.id) ? ' (done)' : s.away ? ' (away)' : s.skipped ? ' (skipped)' : date < today ? ' (missed)' : '')).join(', ') : adhoc ? 'extra workout' : 'rest'}`;
      return h(onDay ? 'button.d' : 'div.d', { type: onDay ? 'button' : undefined, role: onDay ? undefined : 'img', class: date === today ? 'today' : date < today ? 'past' : '', 'aria-label': label, onclick: onDay ? () => onDay(date) : undefined },
        h('span', WEEKDAY_SHORT[i][0]),
        h('strong', String(Number(date.slice(8)))),
        h('span.dots', dots));
    }));
}

/** One muscle's sets against its target. All rows share `max`, so bars can be compared; the tick is the target. */
export function volRow(label, v, t, max, attrs = null) {
  const tgt = t.min === t.max ? `${t.max}` : `${t.min}–${t.max}`;
  return h(attrs ? 'button.vol-row' : 'div.vol-row', attrs ? { type: 'button', ...attrs } : {}, h('span', label),
    bar(v, max, { cls: v >= t.min ? '.good' : '', label: `${label}: ${v} of ${tgt} sets`, mark: t.min }), h('span.num.small', h('b', String(v)), h('span.muted', ` / ${tgt}`)));
}

/** What's in a session. Every line opens its how-to; `action(exId)` can add a button there. */
export function sessionLines(st, s, { action = null } = {}) {
  const cardioLine = (c, label, detail) => h(cardioHowTo(c.activityId) ? 'button.ex-line.tap' : 'div.ex-line', { type: 'button', onclick: () => activityInfo(st, c.activityId) }, actIcon(c.activityId, '.sm'), label, h('span.muted.num', detail));
  if (s.kind === 'cardio') {
    const c = s.cardio[0];
    return [cardioLine(c, h('span.grow', actName(st, c.activityId)), `${c.minutes} min · ${c.intensity === 'intervals' ? 'intervals' : 'steady'}`)];
  }
  const labels = supersetLabels(s.exercises);
  const rows = s.exercises.map((e, i) => h('button.ex-line.tap', { type: 'button', 'aria-label': `${exName(st, e.exId)}, ${e.sets} sets of ${e.repMin} to ${e.repMax}. How to do it`, onclick: () => exerciseInfo(st, e.exId, { action: action?.(e.exId) }) }, exIcon(exById(st, e.exId), '.sm'),
    h('span.grow', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' }, title: 'Superset' }, labels[i]) : null, exName(st, e.exId)),
    h('span.muted.num', e.test ? 'Test day' : `${e.sets} × ${e.repMin === e.repMax ? e.repMin : `${e.repMin}–${e.repMax}`}`)));
  for (const c of (s.cardio || []).filter((x) => x.finisher)) rows.push(cardioLine(c, h('span.grow', { style: { color: 'var(--cardio)' } }, `Finisher: ${actName(st, c.activityId)}`), `${c.minutes} min`));
  return rows;
}

/** 'A1', 'A2'... for superset members, null otherwise. */
export function supersetLabels(exercises) {
  const seen = {};
  return exercises.map((e) => (e.group ? `${e.group}${(seen[e.group] = (seen[e.group] || 0) + 1)}` : null));
}

export function dayLabel(date, today) {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return fmtDate(date, { weekday: true });
}

export { weekStart, weekday };
