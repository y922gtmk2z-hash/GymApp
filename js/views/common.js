// Helpers shared by views.
import { h, sheet } from '../ui.js';
import { iconSvg } from '../icons.js';
import { exerciseSvg, bodySvg, combinedLevels } from '../bodymap.js';
import { gameState } from '../game.js';
import { MUSCLE_LABEL, muscleGroups, EQUIPMENT_LABEL, allExercises, allActivities, findExercise, findActivity } from '../data.js';
import { estimateSessionSec } from '../engine.js';
import { zone2 } from '../weight.js';
import { metricSeries } from '../stats.js';
import { addDays, fmtDate, weekday, WEEKDAY_SHORT, weekStart } from '../util.js';

export const library = (st) => allExercises(st.customExercises);
export const activities = (st) => allActivities(st.customActivities);
export const exName = (st, id) => findExercise(id, st.customExercises)?.name || id;
export const actName = (st, id) => findActivity(id, st.customActivities)?.name || id;
export const exById = (st, id) => findExercise(id, st.customExercises);
export const profileOf = (st, id) => st.profiles.find((p) => p.id === id) || st.profiles[0];

/** What filling a day needs to know about this person. */
export const planCtx = (st, goal = st.builder.goal) => ({ goal, focus: st.builder.focus, supersets: !!st.builder.supersets, finisher: !!(st.weightGoal?.active && st.weightGoal.finishers),
  library: library(st), profiles: st.profiles, settings: st.settings, prefs: st.exercisePrefs });

// ---------- Pictures ----------

export const icon = (name, cls = '') => h('span.ic' + cls, { html: iconSvg(name), 'aria-hidden': 'true' });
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

const equipText = (equip) => (equip?.length ? equip.map((alt) => alt.map((t) => EQUIPMENT_LABEL[t]).join(' + ')).join(' or ') : 'No equipment');

/** What an exercise works, front and back. */
export function exerciseInfo(st, exId) {
  const ex = exById(st, exId);
  if (!ex) return;
  sheet(ex.name, h('div.stack',
    bodyFig(combinedLevels([ex]), '.large', `Works ${muscleText([ex.primary])}`),
    h('div.row.between', h('span', h('i.swatch.l3'), 'Main muscle'), h('strong', MUSCLE_LABEL[ex.primary])),
    ex.secondary?.length ? h('div.row.between', h('span', h('i.swatch.l1'), 'Also works'), h('strong', ex.secondary.map((m) => MUSCLE_LABEL[m]).join(', '))) : null,
    h('div.row.between', h('span', 'Equipment'), h('strong', { style: { textAlign: 'right' } }, equipText(ex.equip))),
    st.exerciseNotes?.[exId] ? h('div.row.between', h('span', 'Setup'), h('strong', st.exerciseNotes[exId])) : null));
}

/** Inputs for the points, streak and quest rules. */
export const gameInput = (st, today) => ({ workouts: st.workouts, metrics: st.metrics, weightGoal: st.weightGoal, goals: st.game.goals, exMuscle: (id) => exById(st, id)?.primary || null, today });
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

export function weekStrip(st, wk, today, { onDay } = {}) {
  const plan = planFor(st, wk);
  return h('div.weekstrip', { role: 'list', 'aria-label': 'This week' },
    Array.from({ length: 7 }, (_, i) => {
      const date = addDays(wk, i);
      const sessions = (plan?.sessions || []).filter((s) => s.date === date);
      const dots = sessions.map((s) => {
        const done = workoutForSession(st, s.id);
        return h('span.dot', { class: [s.kind === 'cardio' ? 'cardio' : 'planned', done ? 'done' : '', s.skipped ? 'skipped' : !done && date < today && plan ? 'missed' : ''].join(' ') });
      });
      const adhoc = st.workouts.some((w) => w.date === date && !w.sessionId);
      if (adhoc) dots.push(h('span.dot.done'));
      const label = `${WEEKDAY_SHORT[i]} ${fmtDate(date)}: ${sessions.length ? sessions.map((s) => s.name + (workoutForSession(st, s.id) ? ' (done)' : s.skipped ? ' (skipped)' : date < today ? ' (missed)' : '')).join(', ') : 'rest'}`;
      return h(onDay ? 'button.d' : 'div.d', { role: 'listitem', class: date === today ? 'today' : '', 'aria-label': label, onclick: onDay ? () => onDay(date) : undefined, style: onDay ? { border: 0 } : undefined },
        h('span', WEEKDAY_SHORT[i][0]),
        h('strong', String(Number(date.slice(8)))),
        h('span.row', { style: { gap: '2px', minHeight: '10px', justifyContent: 'center' } }, dots));
    }));
}

export function sessionLines(st, s) {
  if (s.kind === 'cardio') {
    const c = s.cardio[0];
    return [h('div.ex-line', actIcon(c.activityId, '.sm'), h('span.grow', actName(st, c.activityId)), h('span.muted.num', `${c.minutes} min · ${c.intensity === 'intervals' ? 'intervals' : 'steady'}`))];
  }
  const labels = supersetLabels(s.exercises);
  const rows = s.exercises.map((e, i) => h('div.ex-line', exIcon(exById(st, e.exId), '.sm'),
    h('span.grow', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' }, title: 'Superset' }, labels[i]) : null, exName(st, e.exId)),
    h('span.muted.num', `${e.sets} × ${e.repMin}–${e.repMax}`)));
  for (const c of (s.cardio || []).filter((x) => x.finisher)) {
    rows.push(h('div.ex-line', actIcon(c.activityId, '.sm'), h('span.grow', { style: { color: 'var(--cardio)' } }, `Finisher: ${actName(st, c.activityId)}`), h('span.muted.num', `${c.minutes} min`)));
  }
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
