// Helpers shared by views.
import { countHelp } from '../counting.js';
import { h, sheet, icon, bar } from '../ui.js';
import { iconSvg } from '../icons.js';
import { exerciseSvg, bodySvg, combinedLevels, exerciseLevels } from '../bodymap.js';
import { cropFor, poseAt, poseSvg } from '../figure.js';
import { howTo, cardioHowTo, movesOf, repAt } from '../howto.js';
import { goalRole } from '../goals.js';
import * as store from '../store.js';
import { streakState } from '../streak.js';
import { MUSCLE_LABEL, muscleGroups, EQUIPMENT_LABEL, allExercises, allActivities, findExercise, findActivity, isTimed } from '../data.js';
import { countText, fmtWeight } from '../units.js';
import { estimateSessionSec, paceOf } from '../engine.js';
import { restingIds } from '../away.js';
import { quietIds } from '../ideas.js';
import { today as todayFn, addDays, daysBetween, fmtDate, listed, weekday, WEEKDAY_SHORT, weekStart } from '../util.js';

export const library = (st) => allExercises(st.customExercises);
export const activities = (st) => allActivities(st.customActivities);
export const exName = (st, id) => findExercise(id, st.customExercises)?.name || id;
/** 'Pull-ups' and 'Bench presses', but still 'Dips'. */
export const exNames = (st, id) => { const n = exName(st, id); return n.endsWith('ss') ? `${n}es` : n.endsWith('s') ? n : `${n}s`; };
export const actName = (st, id) => findActivity(id, st.customActivities)?.name || id;
export const exById = (st, id) => findExercise(id, st.customExercises);
export const profileOf = (st, id) => st.profiles.find((p) => p.id === id) || st.profiles[0];

/** Exercises the person ruled out, and ones being rested. */
export const ruledOut = (st) => [...st.exercisePrefs.exclude, ...restingIds(st.resting)];

/** Everything never to suggest. `quiet` ones only until they're done, picked or a goal: they can always be searched for, or be the next step up. */
export function prefsOf(st) {
  const never = ruledOut(st);
  const quiet = quietIds(st).filter((id) => !never.includes(id));
  return { ...st.exercisePrefs, exclude: [...never, ...quiet], quiet };
}

/** What filling a day needs to know about this person. */
export const planCtx = (st, goal = st.builder.goal) => ({ goal, focus: st.builder.focus, supersets: !!st.builder.supersets, pace: paceOf(st.workouts),
  library: library(st), profiles: st.profiles, settings: st.settings, prefs: prefsOf(st) });

// ---------- Goals ----------

const roleOf = (st, exId) => goalRole(exId, { goals: st.liftGoals, library: library(st), workouts: st.workouts, no: ruledOut(st) });
const forLifts = (st, r) => listed(r.goals.map((g) => exName(st, g.exId).toLowerCase()));

const goalText = (st, g) => `${g.kind === 'reps' ? countText(g.target, isTimed(g.exId)) : fmtWeight(g.target, st.settings.units)} by ${fmtDate(g.by, { year: g.by > addDays(todayFn(), 300) })}`;

/** Under an exercise in a list, what it does for a goal: 'Goal: 60 kg by 21 Feb', 'Helps barbell bench press', or nothing. */
export function goalLine(st, exId, { own = false } = {}) {
  const r = roleOf(st, exId);
  return r && !(own && r.kind === 'helps') && h('div.goal-line', { class: r.kind }, icon('target'), h('span', r.kind === 'goal' ? `Goal: ${goalText(st, r.goals[0])}` : r.kind === 'build' ? `Builds up to your first ${forLifts(st, r)}` : `Helps ${forLifts(st, r)}`));
}
/** Two words, where there's only room for a name: 'Goal' or 'Helps goal'. */
export function goalTag(st, exId) {
  const r = roleOf(st, exId);
  return r && h('span.goal-tag', { class: r.kind }, r.kind === 'goal' ? 'Goal' : 'Helps goal');
}
/** The same in full, for its how-to. */
function goalNote(st, exId) {
  const r = roleOf(st, exId);
  if (!r) return null;
  const text = r.kind === 'goal' ? `${goalText(st, r.goals[0])}.`
    : r.kind === 'build' ? `Getting stronger at this builds up to your first ${forLifts(st, r)}.` : `Works the same muscles as ${forLifts(st, r)}, so getting stronger here helps there too.`;
  return h('div.avoid.mine', h('strong', r.kind === 'goal' ? 'Your goal' : 'Helps your goal'), h('span', text));
}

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
  const moves = movesOf(exId);
  const note = st.exerciseNotes?.[exId];
  const counts = countHelp(ex, { settings: st.settings });
  sheet(ex.name, (close) => h('div.stack',
    how ? moves && !matchMedia('(prefers-reduced-motion: reduce)').matches ? movingPose(ex, how, moves) : h('div.pose', { class: how.frames.length > 1 ? '' : 'one', role: 'img', 'aria-label': `${ex.name}: ${how.frames.map(([l]) => l.toLowerCase()).join(', then ')}` }, poseFrames(ex, how)) : null,
    how?.note ? h('p.tiny.muted.center', how.note) : null,
    goalNote(st, exId),
    how ? h('ol.steps-list', how.steps.map((t) => h('li', h('span', t)))) : h('p.muted', 'This is your own exercise, so there are no instructions. You can keep setup notes for it during a workout.'),
    how ? h('div.avoid', h('strong', 'Avoid'), h('span', how.avoid)) : null,
    counts.length ? h('div.avoid.mine', h('strong', 'What to enter'), counts.map(([what, text]) => h('span', h('b', `${what}: `), text))) : null,
    note ? h('div.avoid.mine', h('strong', 'Your setup'), h('span', note)) : null,
    h('div.works', bodyFig(combinedLevels([ex]), how ? '.small-fig' : '.mid', `Works ${muscleText([ex.primary])}`),
      h('div.stack.tight.grow',
        h('div.small', h('i.swatch.l3'), h('b', 'Main muscle'), ' ', h('span.muted', MUSCLE_LABEL[ex.primary])),
        ex.secondary?.length ? h('div.small', h('i.swatch.l1'), h('b', 'Also works'), ' ', h('span.muted', ex.secondary.map((m) => MUSCLE_LABEL[m]).join(', '))) : null,
        h('div.small', h('b', 'Equipment'), ' ', h('span.muted', equipText(ex.equip))))),
    infoExtras.map((f) => f(st, exId, close)),
    action ? h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); action.run(); } }, action.label)) : null));
}

/** One rep, over and over, at the speed to do it. Tap to pause. It stops for good once the sheet has gone. */
function movingPose(ex, how, moves) {
  const poses = how.frames.map(([, p]) => p);
  const levels = exerciseLevels(ex);
  // An arm that swings out reaches further than it does at either end.
  const box = cropFor(Array.from({ length: 4 * poses.length - 3 }, (_, i) => poseAt(poses, i / 4)), how.gear);
  const pic = h('div');
  const word = h('span');
  const mark = h('span.pose-mark', icon('pause'));
  let sec = 0, last = null, paused = false;
  const draw = () => {
    const { k, move } = repAt(moves, sec);
    const { label, sec: takes } = moves[move];
    pic.innerHTML = poseSvg(poseAt(poses, k), how.gear, levels, box);
    const text = takes >= 2 ? `${label}, ${takes} seconds` : label;
    if (word.textContent !== text) word.textContent = text;
  };
  const tick = (now) => {
    if (paused || !el.isConnected) return;
    // 30 a second is plenty. After a gap, such as the phone being locked, it carries on from where it was.
    if (last === null || now - last >= 30) { sec += last === null ? 0 : Math.min(now - last, 100) / 1000; last = now; draw(); }
    requestAnimationFrame(tick);
  };
  const start = () => { last = null; requestAnimationFrame(tick); };
  const el = h('button.pose.moving', { type: 'button', 'aria-label': `${ex.name}, moving: ${moves.map((m) => m.label.toLowerCase()).join(', then ')}. Pause or play`, onclick: () => {
    paused = !paused;
    mark.replaceChildren(icon(paused ? 'play' : 'pause'));
    if (!paused) start();
  } }, pic, word, mark);
  draw();
  start();
  return el;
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

export const streakOf = (st, today) => streakState({ workouts: st.workouts, goals: st.game.goals, away: st.away, today });

/** How long a workout takes, in minutes, at the pace of the last few. */
export const sessionMinutes = (s) => Math.max(1, Math.round(estimateSessionSec(s, paceOf(store.get().workouts)) / 60));
/** 'About 52 min', and whose pace that is once it's known. */
export const aboutTime = (s) => `About ${sessionMinutes(s)} min${paceOf(store.get().workouts) === null ? '' : ' at your pace'}`;

/**
 * Days in a row that scroll sideways, opening on today. Tapping one shows what's in it underneath, and tapping that opens the lot. Tapping the day again only closes it.
 * days: [{date, name, kind, detail, open, extra}]. extra: past the weekly goal, so it's faint. kind: did · plan · rest · away, or nothing for a day off that wasn't one. first: the one open to start with. detail(brief): what to show; brief for the one already open. open(): null when there's nothing more to see now.
 */
export function dayStrip(days, today, first = null) {
  const box = h('div.day-detail', { role: 'status', hidden: true });
  let shown = null;
  const show = (day, brief = false) => {
    shown = day;
    [...strip.children].forEach((b, i) => { if (!days[i].detail) return; b.classList.toggle('picked', days[i] === day); b.setAttribute('aria-expanded', String(days[i] === day)); });
    box.hidden = !day;
    box.replaceChildren(...(day ? [day.open ? h('button.swap-row', { type: 'button', onclick: () => day.open() }, day.detail(brief), icon('chev_r')) : h('div.swap-row', day.detail(brief))] : []));
    if (day && box.isConnected) requestAnimationFrame(() => box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const strip = h('div.daystrip', { role: 'group', 'aria-label': 'Your days, from two weeks ago to a week ahead' }, days.map((day) => {
    const { date, name, kind = '', detail } = day;
    const label = date === today ? 'Today' : `${WEEKDAY_SHORT[weekday(date) - 1]} ${Number(date.slice(8))}`;
    const says = { did: `done, ${name}`, plan: `${name}${day.extra ? ', extra' : ''}`, rest: 'rest day', away: 'time off' }[kind];
    const ic = { did: 'check', plan: 'dumbbell', rest: 'moon', away: 'moon' }[kind];
    return h(detail ? 'button.d' : 'div.d', { ...(detail ? { type: 'button', 'aria-expanded': 'false', onclick: () => show(shown === day ? null : day) } : { role: 'img' }),
      class: [kind && `day-${kind}`, day.extra && 'spare', date === today ? 'today' : date < today ? 'past' : ''].filter(Boolean).join(' '),
      'aria-current': date === today ? 'date' : null, 'aria-label': `${date === today ? 'Today' : fmtDate(date, { weekday: true })}${says ? `: ${says}` : ''}` },
    h('span', label), h('strong', ic ? icon(ic) : '–'), h('span.what', day.said ? '' : kind === 'rest' ? 'Rest' : kind === 'away' ? 'Away' : name || ''));
  }));
  if (first) show(first, true);
  requestAnimationFrame(() => { const t = strip.querySelector('.today'); if (t) strip.scrollLeft = t.offsetLeft - strip.firstChild.offsetLeft; });
  return h('div.days', strip, box);
}

/** One muscle's sets against its target. All rows share `max`, so bars can be compared; the tick is the target. */
export function volRow(label, v, t, max, attrs = null) {
  const tgt = !t.max ? '' : t.min === t.max ? `${t.max}` : `${t.min}–${t.max}`; // none for an optional muscle
  return h(attrs ? 'button.vol-row' : 'div.vol-row', attrs ? { type: 'button', ...attrs } : {}, h('span', label),
    bar(v, max, { cls: v >= t.min ? '.good' : '', label: `${label}: ${v}${tgt && ` of ${tgt}`} sets`, mark: t.min || null }), h('span.num.small', h('b', String(v)), h('span.muted', tgt && ` / ${tgt}`)));
}

/** 'A1', 'A2'... for superset members, null otherwise. */
export function supersetLabels(exercises) {
  const seen = {};
  return exercises.map((e) => (e.group ? `${e.group}${(seen[e.group] = (seen[e.group] || 0) + 1)}` : null));
}

/** 'today', 'yesterday', '6 days ago', '3 weeks ago'. */
export function agoText(date, today) {
  const n = daysBetween(date, today);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : `${Math.floor(n / 7)} weeks ago`;
}

export { weekStart, weekday };
