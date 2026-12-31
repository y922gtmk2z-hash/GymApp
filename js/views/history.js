// Past workouts: the latest few for Progress, the full list, and one workout's details.
import { h, toast, confirmSheet, sheet, empty } from '../ui.js';
import * as store from '../store.js';
import { workoutVolume, recomputeAllPRs, bestPRsByLift, rankedPRs } from '../stats.js';
import { activeGoals } from '../goals.js';
import { inSeconds, isMain } from '../data.js';
import { fmtVolume, recordText, setsText } from '../units.js';
import { fmtDuration, fmtDate, weekday, parseDate, WEEKDAY_SHORT } from '../util.js';
import { burned } from '../burn.js';
import { exName, actName, activities, exById, howBtn, actIcon, exIcon, icon, bodyFig, library, sessionLevels } from './common.js';

const newestFirst = (workouts) => [...workouts].sort((a, b) => (a.date === b.date ? (b.endedAt || 0) - (a.endedAt || 0) : a.date < b.date ? 1 : -1));

/** What a workout came to: ['45 min', '20 sets', '8,000 kg'], or just the minutes for cardio. */
export function workoutFacts(st, w) {
  const { volume, sets } = workoutVolume(w);
  const mins = (w.cardio || []).reduce((a, c) => a + c.minutes, 0);
  return [w.durationSec ? `${Math.max(1, Math.round(w.durationSec / 60))} min` : null, sets ? `${sets} set${sets > 1 ? 's' : ''}` : null, volume ? fmtVolume(volume, st.settings.units) : null, !sets && mins ? 'cardio' : null].filter(Boolean);
}

function workoutRow(ctx, w) {
  const records = bestPRsByLift(w.prs).length;
  return h('button.nav-row', { type: 'button', onclick: () => workoutSheet(ctx, w.id) },
    h('span.date', h('span', WEEKDAY_SHORT[weekday(w.date) - 1]), h('b.num', String(Number(w.date.slice(8))))),
    h('span.grow', h('b', w.name), h('span.small.muted.dot-list', workoutFacts(ctx.state, w).map((f) => h('span', f)))),
    records ? h('span.pr-tag', { 'aria-label': `${records} record${records > 1 ? 's' : ''}` }, icon('trophy'), String(records)) : null, icon('chev_r', '.go'));
}

/** The last few workouts, and a way to the rest. */
export function recentWorkouts(ctx, n = 3) {
  const list = newestFirst(ctx.state.workouts);
  return h('section.stack.tight', { 'aria-label': 'Workouts' }, h('h2.group', 'Latest workouts'),
    h('div.card.rows', list.slice(0, n).map((w) => workoutRow(ctx, w)),
      list.length > n ? h('a.all-link', { href: '#/progress/history' }, `All ${list.length} workouts`, icon('chev_r')) : null));
}

export function renderHistory(root, ctx) {
  const list = newestFirst(ctx.state.workouts);
  if (!list.length) {
    root.append(h('div.card', empty('No workouts yet', 'Finished workouts appear here.')));
    return;
  }
  const months = new Map();
  for (const w of list) { const k = w.date.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(w); }
  root.append(h('div.stack.roomy', [...months].map(([k, ws]) => h('section.stack.tight', { 'aria-label': monthName(k) },
    h('div.row.between', h('h2.group', monthName(k)), h('span.small.muted', `${ws.length} workout${ws.length > 1 ? 's' : ''}`)), h('div.card.rows', ws.map((w) => workoutRow(ctx, w)))))));
}

const monthName = (k) => parseDate(`${k}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** One record: the exercise, what was done and what it beat. go: opens the lift. */
function recordRow(st, p, { date = null, go = null } = {}) {
  const { what, was } = recordText(p, st.settings.units);
  return h(go ? 'button.ex-line.tall.tap' : 'div.ex-line.tall', go ? { type: 'button', onclick: go } : {}, exIcon(exById(st, p.exId), '.sm'),
    h('span.grow', h('span.ex-name.block', exName(st, p.exId)), h('span.small.block', what), was || date ? h('span.small.muted.block', [was, date].filter(Boolean).join(' · ')) : null), go ? icon('chev_r', '.go') : null);
}

/** What a workout's trophy is for. Null without one. brief: the one most worth knowing, with the rest a tap away. */
export function recordsCard(st, w, { brief = false } = {}) {
  const best = rankedPRs(w.prs, activeGoals(st.liftGoals).map((g) => g.exId));
  if (!best.length) return null;
  const more = brief && best.length > 2 ? h('button.all-link', { type: 'button', onclick: () => more.replaceWith(...best.slice(1).map((p) => recordRow(st, p))) }, `And ${best.length - 1} more`, icon('chev_d')) : null;
  return h('section.card.flat', { 'aria-label': 'New records' }, h('div.row', icon('trophy', '.gold'), h('h3', `${best.length} new record${best.length > 1 ? 's' : ''}`)),
    (more ? best.slice(0, 1) : best).map((p) => recordRow(st, p)), more);
}

/** Every record in some workouts, newest first. show(exId) opens the lift. */
export function recordsSheet(title, workouts, show) {
  const st = store.get();
  sheet(title, (close) => h('div', newestFirst(workouts).flatMap((w) => bestPRsByLift(w.prs).map((p) => recordRow(st, p, { date: fmtDate(w.date, { weekday: true }), go: () => { close(); show(p.exId); } })))));
}

/** What burn.js goes by. */
export const burnArgs = (st) => ({ metrics: st.metrics, settings: st.settings, library: library(st), activities: activities(st) });

export function workoutSheet(ctx, id) {
  const st = store.get();
  const w = st.workouts.find((x) => x.id === id);
  const u = st.settings.units;
  const burn = burned(w, burnArgs(st));
  const cal = (n) => (n ? h('span.small.muted.num', `${n} cal`) : null);
  sheet(w.name, (close) => h('div.stack',
    h('div.small.muted', `${fmtDate(w.date, { weekday: true, year: true })}${w.durationSec ? ' · ' + fmtDuration(w.durationSec) : ''}`),
    workoutVolume(w).sets ? h('div.small.muted.num', workoutFacts(st, { ...w, durationSec: 0 }).join(' · ').concat(workoutVolume(w).volume ? ' lifted' : '')) : null,
    burn?.total ? h('div.small.muted.num', `About ${burn.total} calories. A rough guide`) : null,
    recordsCard(st, w),
    w.exercises.length ? bodyFig(sessionLevels(st, w), '.mid', 'Muscles worked') : null,
    w.exercises.map((e, i) => h('div.ex-line.tall', howBtn(st, e.exId), h('div.grow', h('div.ex-name', exName(st, e.exId)),
      h('div.small.muted.num', setsText(e.sets, u, inSeconds(e))),
      e.note ? h('div.small', e.note) : null), cal(burn?.exercises[i]))),
    (w.cardio || []).map((c, i) => h('div.ex-line.tall', actIcon(c.activityId), h('div.grow', h('div.ex-name', actName(st, c.activityId)),
      h('div.small.muted', [`${c.minutes} min`, c.distanceKm ? `${c.distanceKm} km` : null, c.avgHr ? `${c.avgHr} bpm` : null, c.intensity].filter(Boolean).join(' · '))), cal(burn?.cardio[i]))),
    w.note ? h('p.small', w.note) : null,
    h('div.sheet-foot',
      w.exercises.length ? h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); repeatWorkout(ctx, w); } }, icon('play'), 'Do this again') : null,
      h('div.row.nowrap.even',
      h('button.btn.danger.big', { type: 'button', onclick: async () => {
        if (!(await confirmSheet('Delete workout?', 'This can\'t be undone.', { ok: 'Delete', danger: true }))) return;
        ctx.commit((s) => { s.workouts = recomputeAllPRs(s.workouts.filter((x) => x.id !== id)); });
        close(); toast('Workout deleted');
      } }, 'Delete'),
      h('button.btn.big', { type: 'button', onclick: () => { close(); ctx.editWorkout(id); } }, icon('edit'), 'Edit workout')))));
}

/** Start a past workout again. Weights come from the latest history, not from that day. */
function repeatWorkout(ctx, w) {
  const st = store.get();
  const exercises = w.exercises.map((e) => ({ exId: e.exId, muscle: exById(st, e.exId)?.primary, type: exById(st, e.exId)?.type, sets: e.sets.filter(isMain).length || 1, repMin: e.repMin, repMax: e.repMax, group: e.group }));
  ctx.startWorkout(null, { quick: { ...(w.extra ? { extra: true } : {}), kind: 'lift', name: w.name, minutes: 60, profileId: null, cardio: [], exercises } });
}
