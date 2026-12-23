// Setting up the plan in three steps, and changing one of its workouts.
import { h, sheet, segmented, field, toast, chipScroll } from '../ui.js';
import { MUSCLES } from '../data.js';
import * as store from '../store.js';
import * as R from '../routine.js';
import { estimateSessionSec } from '../engine.js';
import { lastDone, reorder, upNext } from '../rotation.js';
import { goalFor, setGoal } from '../streak.js';
import { today as todayFn, weekStart, clone } from '../util.js';
import { bodyFig, icon, planCtx, profileOf } from './common.js';
import { exerciseListEditor, musclePick } from './edit.js';

const MINUTES = [30, 45, 60, 90];
const GOALS = [['muscle', 'Build muscle', 'Moderate weights, 6–15 reps', 'dumbbell'], ['strength', 'Get stronger', 'Heavier weights, 3–10 reps', 'trophy'], ['general', 'General fitness', 'A bit of both, shorter rests', 'heart']];

const levels = (muscles) => Object.fromEntries(muscles.map((m) => [m, 3]));

// ---------- First setup ----------

/** Three quick steps, then the plan is ready, and Plan shows it. `first`: also asks for a name. */
export function setupWizard({ first = false, from = null } = {}) {
  const st = store.get();
  const like = st.routine?.sessions[0];
  const d = from || { step: 0, name: st.user.name || '', goal: st.builder.goal && st.onboarded ? st.builder.goal : 'general', n: st.game.goals.length ? goalFor(st.game.goals, weekStart(todayFn())) : 3, minutes: like?.minutes || 60,
    where: like?.profileId || st.profiles[0].id, tpl: null, muscles: [] };
  let finished = false;
  const body = h('div');
  const chips = (opts, isOn, onTap, cls = 'div.row') => h(cls, opts.map(([v, label]) => h('button.chip', { type: 'button', 'aria-pressed': String(isOn(v)), onclick: () => { onTap(v); draw(); } }, label)));
  const applyTpl = (t) => { d.tpl = t.id; d.muscles = clone(t.days); };
  const days = () => Array.from({ length: d.n }, (_, i) => ({ muscles: d.muscles[i] || [] }));

  const steps = [
    { title: 'What\'s your main goal?', valid: () => true, draw: () => [
      h('div.stack.tight', { role: 'radiogroup', 'aria-label': 'Goal' }, GOALS.map(([v, t, sub, ic]) => h('button.option', { type: 'button', role: 'radio', 'aria-checked': String(d.goal === v), onclick: () => { d.goal = v; draw(); } },
        h('span.option-ic', icon(ic)), h('span.grow', h('b', t), h('small', sub)), h('span.radio', d.goal === v ? icon('check') : null)))),
      first ? field('Your name (optional)', h('input', { type: 'text', value: d.name, autocomplete: 'given-name', oninput: (e) => { d.name = e.target.value; } })) : null] },
    { title: 'How often can you train?', valid: () => true, draw: () => [
      h('div.stack.tight', h('h3', 'Days a week'), chips([1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]), (n) => d.n === n, (n) => { d.n = n; }, 'div.day-chips'),
        h('p.small.muted', 'Any days you like. Your workouts take turns, so a day off never means missing one.')),
      h('div.stack.tight', h('h3', 'Time per workout'), chips(MINUTES.map((m) => [m, `${m} min`]), (m) => d.minutes === m, (m) => { d.minutes = m; }, 'div.chip-grid.four')),
      h('div.stack.tight', h('h3', 'Where'), chips(st.profiles.map((p) => [p.id, p.name]), (v) => d.where === v, (v) => { d.where = v; }))] },
    { title: 'What do you want to train?', valid: () => days().every((x) => x.muscles.length), draw: () => {
      const ts = R.templates(d.n);
      const gap = R.balance(days());
      if (d.muscles.length !== d.n) applyTpl(ts[0]);
      return [
        h('p.small.muted', 'Start from a ready-made plan, then tap to change any workout.'),
        chipScroll({ role: 'group', 'aria-label': 'Ready-made plans' }, ts.map((t) => h('button.chip', { type: 'button', 'aria-pressed': String(d.tpl === t.id), onclick: () => { applyTpl(t); draw(); } }, t.label))),
        ...days().map((x, i) => h('section.day-pick', { 'aria-label': `Workout ${i + 1}` },
          h('div.day-top', bodyFig(levels(x.muscles), '.small-fig'), h('div', h('div.small.muted', `Workout ${i + 1}`), h('h3', x.muscles.length ? R.newDay({ muscles: x.muscles }).name : 'Pick muscles'))),
          musclePick(x.muscles, (ms) => { d.muscles[i] = ms; d.tpl = null; draw(); }))),
        gap ? h('p.small.muted', gap) : null];
    } },
  ];

  const draw = () => {
    const s = steps[d.step];
    const kids = s.draw();
    const ok = s.valid();
    const y = body.closest('.sheet-body')?.scrollTop || 0;
    body.replaceChildren(h('div.stack.roomy',
      h('div', h('div.steps', { role: 'img', 'aria-label': `Step ${d.step + 1} of 3` }, steps.map((_, i) => h('i', { class: i <= d.step ? 'on' : '' }))), h('h2.step-title', s.title)),
      ...kids.filter(Boolean),
      h('div.sheet-foot', h('div.row.nowrap',
        d.step ? h('button.btn.big', { type: 'button', onclick: () => go(-1) }, 'Back') : null,
        h('button.btn.primary.big.grow', { type: 'button', disabled: !ok, onclick: () => go(1) }, d.step < 2 ? 'Next' : 'Create my plan')))));
    body.closest('.sheet-body')?.scrollTo(0, y);
  };
  const go = (n) => {
    if (d.step + n > 2) { create(); return; }
    d.step += n;
    draw();
    body.closest('.sheet-body')?.scrollTo(0, 0);
  };
  const create = () => {
    const now = store.get();
    const before = clone({ routine: now.routine, game: now.game, goal: now.builder.goal, onboarded: now.onboarded });
    const sessions = R.fillAll(days().map((x) => R.newDay({ muscles: x.muscles, minutes: d.minutes, profileId: d.where })), planCtx(now, d.goal));
    finished = true;
    close();
    store.commit((s) => {
      s.routine = { active: true, sessions };
      s.builder.goal = d.goal;
      s.game.goals = setGoal(s.game.goals, weekStart(todayFn()), d.n);
      if (d.name.trim()) s.user.name = d.name.trim();
      s.onboarded = true;
    });
    location.hash = '#/plan';
    toast('Your plan is ready', before.routine ? { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.routine = before.routine; s.game = before.game; s.builder.goal = before.goal; }) } : {});
  };
  draw();
  const close = sheet('Set up my plan', body, { onClose: () => {
    if (!finished && d.step) toast('Setup isn\'t finished', { action: 'Continue', ms: 8000, onAction: () => setupWizard({ first, from: d }) });
  } });
}

// ---------- Changing one workout ----------

/** Change a workout in the plan. Saved as you go, for every time it comes round. */
export function editDay(id) {
  const start = clone(store.get().routine);
  const goal = store.get().builder.goal;
  const day = () => store.get().routine.sessions.find((d) => d.id === id);
  let d = clone(day());
  const same = JSON.stringify(d);
  let more = false;
  let removed = false;
  const others = () => store.get().routine.sessions.filter((x) => x.id !== id);
  const ctx = () => planCtx(store.get(), goal);
  // A workout with nothing in it is never saved: what was there last stays until a muscle is picked.
  // The plan is what's wanted from now on, so it replaces changes made for next time only.
  const put = (next) => {
    d = next;
    if (d.exercises.length) store.commit((s) => { s.routine.sessions = s.routine.sessions.map((x) => (x.id === id ? clone(d) : x)); dropNext(s, id); });
  };
  const time = h('p.small');
  const body = h('div');
  const head = () => {
    const n = d.exercises.length;
    const m = Math.round(estimateSessionSec(d) / 60);
    time.textContent = n ? `${n} exercise${n > 1 ? 's' : ''} · about ${m} min${m > d.minutes ? `, over your ${d.minutes} min` : ''}` : 'Pick at least one muscle.';
    time.className = `small ${!n || m > d.minutes ? 'warn' : 'muted'}`;
    const title = body.closest('.sheet')?.querySelector('.sheet-head h2');
    if (title) title.textContent = n ? d.name : 'Edit workout';
  };
  const change = (next) => { put(next); draw(); };
  const refill = (p) => { const n = { ...d, ...p }; change(n.tuned ? n : R.fillDay(n, others(), ctx()).day); };
  const draw = () => {
    const st = store.get();
    const at = body.contains(document.activeElement) ? document.activeElement.dataset.m : null;
    body.replaceChildren(h('div.stack', time,
      musclePick(d.muscles, (ms) => change(R.setMuscles(d, ms, others(), ctx())), { pictures: true }),
      d.muscles.length ? h('div.row.between.nowrap', h('h3', 'Exercises'), h('button.link-btn', { type: 'button', onclick: () => {
        const before = d;
        change(R.fillDay({ ...d, shuffle: (d.shuffle || 0) + 1 }, others(), ctx()).day);
        toast('New exercises picked', { action: 'Undo', onAction: () => change(before) });
      } }, 'Pick others')) : null,
      d.muscles.length ? exerciseListEditor({ get: () => d.exercises, set: (xs) => { const was = d.muscles.join(); put(R.setExercises(d, xs)); if (d.muscles.join() !== was) draw(); }, profile: profileOf(st, d.profileId), goal, onDraw: head }) : null,
      h('button.edit-main.more', { type: 'button', 'aria-expanded': String(more), onclick: () => { more = !more; draw(); } },
        h('span.grow', h('b', 'Time, place and name'), h('div.small.muted', `${d.minutes} min · ${profileOf(st, d.profileId).name}`)), icon(more ? 'chev_u' : 'chev_d', '.go')),
      more ? h('div.stack',
        segmented({ small: true, label: 'Time available', value: d.minutes, options: [...new Set([...MINUTES, d.minutes])].sort((a, b) => a - b).map((m) => ({ value: m, label: `${m} min` })), onChange: (v) => refill({ minutes: v }) }),
        field('Usually at', h('select', { onchange: (e) => refill({ profileId: e.target.value }) }, st.profiles.map((p) => h('option', { value: p.id, selected: p.id === d.profileId }, p.name)))),
        field('Name', h('input', { type: 'text', value: d.name, maxlength: '40', onchange: (e) => {
          const v = e.target.value.trim();
          const { named, ...x } = d;
          put(v ? { ...x, name: v, named: true } : { ...x, name: R.newDay({ muscles: d.muscles }).name });
          e.target.value = d.name;
          head();
        } }))) : null,
      others().length ? h('button.link-btn.bad', { type: 'button', onclick: () => {
        removed = true;
        const before = clone(store.get().routine);
        close();
        store.commit((s) => { s.routine.sessions = s.routine.sessions.filter((x) => x.id !== id); dropNext(s, id); });
        toast(`${d.name} taken out`, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.routine = before; }) });
      } }, 'Take this workout out') : null,
      h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => close() }, 'Done'))));
    head();
    if (at) body.querySelector(`[data-m="${at}"]`)?.focus();
  };
  draw();
  const close = sheet(d.name, body, { onClose: () => {
    if (removed || !day() || JSON.stringify(day()) === same) return;
    toast('Plan saved', { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.routine = start; dropNext(s, id); }) });
  } });
}

/** Forget changes made to a workout for next time only. */
function dropNext(s, dayId) {
  const wk = weekStart(todayFn());
  const p = s.plans[wk];
  if (p) p.sessions = p.sessions.filter((x) => x.dayId !== dayId || !x.edited || x.date || s.activeWorkout?.sessionId === x.id || s.workouts.some((w) => w.sessionId === x.id));
}

/** One more workout, last in line, starting with muscles the plan leaves out. */
export function addDay() {
  const st = store.get();
  const all = st.routine.sessions;
  const gap = MUSCLES.filter((m) => !all.some((d) => d.muscles.includes(m)));
  const empty = R.newDay({ muscles: gap.length ? gap : ['chest'], profileId: all[0].profileId, minutes: all[0].minutes });
  const day = R.fillDay(empty, all, planCtx(st)).day;
  const ids = upNext(st.routine, lastDone(st)).map((d) => d.id);
  store.commit((s) => { s.routine = reorder({ ...s.routine, sessions: [...s.routine.sessions, day] }, [...ids, day.id], { date: todayFn(), at: Date.now() }); });
  editDay(day.id);
}
