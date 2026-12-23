// Setting up the weekly plan: a three-step start, then one editor for days, muscles and exercises.
import { h, sheet, segmented, field, toast, chipScroll, dragToSlot } from '../ui.js';
import * as store from '../store.js';
import * as R from '../routine.js';
import { estimateSessionSec } from '../engine.js';
import { MUSCLES, MUSCLE_LABEL, LEGS } from '../data.js';
import { setGoal } from '../game.js';
import { today as todayFn, weekStart, addDays, clone, WEEKDAY_SHORT } from '../util.js';
import { bodyFig, dayGrip, exIcon, icon, planCtx, profileOf } from './common.js';
import { exerciseListEditor } from './edit.js';
import { rebuildWeek, replanFrom, dayChips } from './plan.js';

const MINUTES = [30, 45, 60, 90];
const GOALS = [['muscle', 'Build muscle', 'Moderate weights, 6–15 reps', 'dumbbell'], ['strength', 'Get stronger', 'Heavier weights, 3–10 reps', 'trophy'], ['general', 'General fitness', 'A bit of both, shorter rests', 'heart']];
const PICKS = [['Chest', ['chest']], ['Back', ['back']], ['Shoulders', ['shoulders']], ['Biceps', ['biceps']], ['Triceps', ['triceps']], ['Legs', LEGS], ['Core', ['core']]];
const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const levels = (muscles) => Object.fromEntries(muscles.map((m) => [m, 3]));
const has = (sel, ms) => ms.some((m) => sel.includes(m));
/** Legs is one tap: it adds all of them, or clears whatever is on. */
const toggle = (sel, ms) => MUSCLES.filter((m) => (ms.includes(m) ? !has(sel, ms) : sel.includes(m)));

/** Tap muscles. `pictures` shows them on tiles; otherwise compact chips. */
function musclePick(sel, onChange, { pictures = false } = {}) {
  if (!pictures) {
    return h('div.row.tight-row', { role: 'group', 'aria-label': 'Muscles' }, PICKS.map(([label, ms]) =>
      h('button.chip', { type: 'button', 'aria-pressed': String(has(sel, ms)), onclick: () => onChange(toggle(sel, ms)) }, label)));
  }
  const legs = LEGS.filter((m) => sel.includes(m));
  return h('div.stack.tight',
    h('div.muscle-grid.four', { role: 'group', 'aria-label': 'Muscles' }, PICKS.map(([label, ms]) =>
      h('button.mf', { type: 'button', 'aria-pressed': String(has(sel, ms)), onclick: () => onChange(toggle(sel, ms)) },
        exIcon(ms === LEGS ? { primary: 'quads', secondary: LEGS } : { primary: ms[0] }), h('span', label)))),
    legs.length ? h('div.row.tight-row', { role: 'group', 'aria-label': 'Leg muscles' }, LEGS.map((m) =>
      h('button.chip.sub', { type: 'button', 'aria-pressed': String(sel.includes(m)), onclick: () => onChange(toggle(sel, [m])) }, MUSCLE_LABEL[m]))) : null);
}

const notesFor = (days) => R.balance(days).map((n) => h('p.small.muted', n));

// ---------- First setup ----------

/** Three quick steps, then the finished week to look over. `first`: also asks for a name. */
export function setupWizard({ first = false, from = null } = {}) {
  const st = store.get();
  const b = st.builder.days;
  const d = from || { step: 0, name: st.user.name || '', goal: st.builder.goal && st.onboarded ? st.builder.goal : 'general', weekdays: b.map((x) => x.weekday), minutes: b[0]?.minutes || 60,
    where: b[0]?.profileId || st.profiles[0].id, tpl: null, muscles: [] };
  let finished = false;
  const body = h('div');
  const chips = (opts, isOn, onTap, cls = 'div.row') => h(cls, opts.map(([v, label]) => h('button.chip', { type: 'button', 'aria-pressed': String(isOn(v)), onclick: () => { onTap(v); draw(); } }, label)));
  const applyTpl = (t) => { d.tpl = t.id; d.muscles = clone(t.days); };
  const days = () => d.weekdays.map((weekday, i) => ({ weekday, muscles: d.muscles[i] || [] }));

  const steps = [
    { title: 'What\'s your main goal?', valid: () => true, draw: () => [
      h('div.stack.tight', { role: 'radiogroup', 'aria-label': 'Goal' }, GOALS.map(([v, t, sub, ic]) => h('button.option', { type: 'button', role: 'radio', 'aria-checked': String(d.goal === v), onclick: () => { d.goal = v; draw(); } },
        h('span.option-ic', icon(ic)), h('span.grow', h('b', t), h('small', sub)), h('span.radio', d.goal === v ? icon('check') : null)))),
      first ? field('Your name (optional)', h('input', { type: 'text', value: d.name, autocomplete: 'given-name', oninput: (e) => { d.name = e.target.value; } })) : null] },
    { title: 'When can you train?', valid: () => d.weekdays.length > 0, draw: () => [
      h('div.stack.tight', h('h3', 'Days'), chips(WEEKDAY_SHORT.map((l, i) => [i + 1, l]), (w) => d.weekdays.includes(w), (w) => { d.weekdays = d.weekdays.includes(w) ? d.weekdays.filter((x) => x !== w) : [...d.weekdays, w].sort(); }, 'div.day-chips'),
        h('p.small.muted', 'Miss one and the rest of your week adjusts.')),
      h('div.stack.tight', h('h3', 'Time each day'), chips(MINUTES.map((m) => [m, `${m} min`]), (m) => d.minutes === m, (m) => { d.minutes = m; }, 'div.chip-grid.four')),
      h('div.stack.tight', h('h3', 'Where'), chips(st.profiles.map((p) => [p.id, p.name]), (v) => d.where === v, (v) => { d.where = v; }))] },
    { title: 'What do you want to train?', valid: () => days().every((x) => x.muscles.length), draw: () => {
      const ts = R.templates(d.weekdays.length);
      if (d.muscles.length !== d.weekdays.length) applyTpl(ts[0]);
      return [
        h('p.small.muted', 'Start from a ready-made week, then tap to change any day.'),
        chipScroll({ role: 'group', 'aria-label': 'Ready-made weeks' }, ts.map((t) => h('button.chip', { type: 'button', 'aria-pressed': String(d.tpl === t.id), onclick: () => { applyTpl(t); draw(); } }, t.label))),
        ...days().map((x, i) => h('section.day-pick', { 'aria-label': DAY[x.weekday - 1] },
          h('div.day-top', bodyFig(levels(x.muscles), '.small-fig'), h('div', h('div.small.muted', DAY[x.weekday - 1]), h('h3', x.muscles.length ? R.newDay(1, { muscles: x.muscles }).name : 'Pick muscles'))),
          musclePick(x.muscles, (ms) => { d.muscles[i] = ms; d.tpl = null; draw(); }))),
        ...notesFor(days())];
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
    const ctx = planCtx(store.get(), d.goal);
    const sessions = R.fillAll(days().map((x) => R.newDay(x.weekday, { muscles: x.muscles, minutes: d.minutes, profileId: d.where })), ctx);
    finished = true;
    close();
    planEditor({ active: true, sessions }, { goal: d.goal, name: d.name.trim(), onBack: () => setupWizard({ first, from: d }) });
  };
  draw();
  const close = sheet('Set up my plan', body, { onClose: () => {
    if (!finished && d.step) toast('Setup isn\'t finished', { action: 'Continue', ms: 8000, onAction: () => setupWizard({ first, from: d }) });
  } });
}

// ---------- Editor ----------

export function editPlan() {
  planEditor(clone(store.get().routine));
}

/** Works on a draft: nothing changes until Save. `onBack` means this is a brand-new plan. */
function planEditor(r, { goal = store.get().builder.goal, name = null, onBack = null } = {}) {
  const start = JSON.stringify(r);
  let openId = null;
  let more = false;
  let finished = false;
  const body = h('div.stack');
  const errors = h('div.stack.tight', { role: 'alert' });
  const said = h('div.sr-only', { role: 'status' });
  const ctx = () => planCtx(store.get(), goal);
  const others = (d) => r.sessions.filter((x) => x.id !== d.id);
  const put = (d, next) => { r.sessions = r.sessions.map((x) => (x.id === d.id ? next : x)); };

  const draw = () => {
    r.sessions.sort((a, b) => a.weekday - b.weekday);
    const wg = store.get().weightGoal;
    const cardio = (w) => wg?.active && wg.cardioDays?.find((c) => c.weekday === w);
    const slots = h('div.slots', { role: 'list' }, DAY.map((name, i) => {
      const d = r.sessions.find((x) => x.weekday === i + 1);
      return h('div.slot', { role: 'listitem', class: d?.id === openId ? 'open' : '' }, h('div.slot-day', h('span', WEEKDAY_SHORT[i])),
        h('div.slot-body', d ? dayCard(d) : h('button.slot-rest', { type: 'button', 'aria-label': `${name}: ${cardio(i + 1) ? 'cardio' : 'rest day'}. Add a workout`, onclick: () => addDay(i + 1) },
          h('span.grow', cardio(i + 1) ? `Cardio, ${cardio(i + 1).minutes} min` : 'Rest'), icon('plus'))));
    }));
    dragToSlot(slots, (item, i) => move(item.dataset.id, i + 1));
    body.replaceChildren(
      h('p.small.muted', onBack ? 'Here\'s your week, with exercises filled in. Tap a day to change it, or drag it to another day.' : 'This repeats every week. Tap a day to change it, or drag it to another day.'),
      slots,
      ...notesFor(r.sessions),
      errors, said,
      h('div.sheet-foot', h('div.row.nowrap',
        onBack ? h('button.btn.big', { type: 'button', onclick: () => { finished = true; close(); onBack(); } }, 'Back') : null,
        h('button.btn.primary.big.grow', { type: 'button', onclick: save }, onBack ? 'Start this plan' : 'Save'))),
      onBack ? '' : h('button.link-btn', { type: 'button', onclick: () => { finished = true; close(); setupWizard(); } }, 'Start again from scratch'));
  };

  /** To a free day, or swap with what's there. */
  const move = (id, wd) => {
    const d = r.sessions.find((x) => x.id === id);
    const other = others(d).find((x) => x.weekday === wd);
    r.sessions = R.moveDay(r, id, wd).sessions;
    draw();
    said.textContent = other ? `${d.name} and ${other.name} swapped` : `${d.name} moved to ${DAY[wd - 1]}`;
  };

  const addDay = (wd) => {
    const like = r.sessions[0];
    const trained = new Set(r.sessions.flatMap((d) => d.muscles));
    const gap = MUSCLES.filter((m) => !trained.has(m));
    const day = R.newDay(wd, { muscles: gap.length ? gap : ['chest'], profileId: like?.profileId || store.get().profiles[0].id, minutes: like?.minutes || 60, startTime: like?.startTime });
    r.sessions.push(R.fillDay(day, r.sessions, ctx()).day);
    openId = day.id; more = false;
    draw();
    body.querySelector('.day-edit.open')?.scrollIntoView({ block: 'nearest' });
  };

  function dayCard(d) {
    const st = store.get();
    const open = d.id === openId;
    const sub = h('div.small.muted');
    const title = h('div.day-name', d.name);
    const fig = h('span');
    const refreshHead = () => {
      const n = d.exercises.length;
      const m = Math.round(estimateSessionSec({ exercises: d.exercises }) / 60);
      title.textContent = d.name;
      sub.textContent = n ? `${n} exercise${n > 1 ? 's' : ''} · ${m} min` : 'No exercises yet';
      sub.className = m > d.minutes ? 'small warn' : 'small muted';
      fig.replaceChildren(bodyFig(levels(d.muscles), open ? '.small-fig' : '.tiny-fig'));
    };
    refreshHead();
    const change = (next) => { put(d, next); draw(); };
    const refill = (p) => { const n = { ...d, ...p }; change(n.tuned ? n : R.fillDay(n, others(d), ctx()).day); };
    const step = (n) => { const w = d.weekday + n; if (w < 1 || w > 7) return; move(d.id, w); body.querySelector(`[data-id="${d.id}"] .grip`)?.focus(); };
    return h('section.day-edit.slot-item', { class: open ? 'open' : '', 'data-id': d.id, 'aria-label': `${DAY[d.weekday - 1]}: ${d.name}` },
      h('div.row.nowrap.day-row', open ? null : dayGrip(d.name, DAY[d.weekday - 1], step), h('button.edit-main', { type: 'button', 'aria-expanded': String(open), onclick: () => { openId = open ? null : d.id; more = false; draw(); } },
        fig, h('span.grow', title, sub), icon(open ? 'chev_u' : 'chev_d', '.go'))),
      open ? h('div.stack',
        musclePick(d.muscles, (ms) => change(R.setMuscles(d, ms, others(d), ctx())), { pictures: true }),
        d.exercises.length || d.muscles.length ? h('div.row.between.nowrap', h('h3', 'Exercises'),
          d.muscles.length ? h('button.link-btn', { type: 'button', onclick: () => {
            const before = d;
            change(R.fillDay({ ...d, shuffle: (d.shuffle || 0) + 1 }, others(d), ctx()).day);
            toast('New exercises picked', { action: 'Undo', onAction: () => { put(d, before); draw(); } });
          } }, 'Refresh') : null) : null,
        d.muscles.length ? exerciseListEditor({ get: () => d.exercises, set: (xs) => { const n = R.setExercises(d, xs); const redraw = n.muscles.join() !== d.muscles.join(); put(d, n); Object.assign(d, n); if (redraw) draw(); },
          profile: profileOf(st, d.profileId), goal, onDraw: refreshHead }) : h('p.muted', 'Tap the muscles you want to train.'),
        h('button.edit-main.more', { type: 'button', 'aria-expanded': String(more), onclick: () => { more = !more; draw(); } },
          h('span.grow', h('b', 'Day, time and place'), h('div.small.muted', `${DAY[d.weekday - 1]} ${d.startTime} · ${d.minutes} min · ${profileOf(st, d.profileId).name}`)), icon(more ? 'chev_u' : 'chev_d', '.go')),
        more ? h('div.stack',
          dayChips([d.weekday], (w) => { if (w !== d.weekday) move(d.id, w); }),
          r.sessions.length > 1 ? h('p.small.muted', 'Pick a day that\'s in use to swap the two.') : null,
          segmented({ small: true, label: 'Time available', value: d.minutes, options: [...new Set([...MINUTES, d.minutes])].sort((a, b) => a - b).map((m) => ({ value: m, label: `${m} min` })), onChange: (v) => refill({ minutes: v }) }),
          h('div.grid2',
            field('Where', h('select', { onchange: (e) => refill({ profileId: e.target.value }) }, st.profiles.map((p) => h('option', { value: p.id, selected: p.id === d.profileId }, p.name)))),
            field('Start time', h('input', { type: 'time', value: d.startTime, onchange: (e) => { d.startTime = e.target.value || d.startTime; } }))),
          field('Name', h('input', { type: 'text', value: d.name, maxlength: '40', oninput: (e) => {
            const v = e.target.value.trim();
            if (v) { d.name = v; d.named = true; } else { d.name = R.newDay(1, { muscles: d.muscles }).name; delete d.named; }
            title.textContent = d.name;
          } }))) : null,
        r.sessions.length > 1 ? h('button.link-btn.bad', { type: 'button', onclick: () => {
          r.sessions = others(d); openId = null; draw();
          toast(`${DAY[d.weekday - 1]} removed`, { action: 'Undo', onAction: () => { if (R.freeWeekdays(r).includes(d.weekday)) { r.sessions.push(d); draw(); } } });
        } }, 'Remove this day') : null) : null);
  }

  function save() {
    const errs = R.routineErrors(r);
    errors.replaceChildren(...errs.map((m) => h('div.banner.warn', h('span.small', m))));
    if (errs.length) { errors.scrollIntoView({ block: 'center' }); return; }
    finished = true;
    const wk = weekStart(todayFn());
    store.commit((s) => {
      s.routine = { ...(s.routine?.spare ? { spare: s.routine.spare } : {}), active: true, sessions: r.sessions };
      s.builder.goal = goal;
      s.builder.days = r.sessions.map((d) => ({ weekday: d.weekday, profileId: d.profileId, minutes: d.minutes, startTime: d.startTime }));
      if (!s.game.custom) s.game.goals = setGoal(s.game.goals, wk, r.sessions.length);
      if (name) s.user.name = name;
      s.onboarded = true;
    }, { silent: true });
    const plan = rebuildWeek(wk, { fresh: true, silent: true });
    replanFrom(addDays(wk, 7));
    store.commit(() => {});
    close();
    toast(!onBack ? 'Plan saved' : plan.sessions.some((s) => s.date >= todayFn()) ? 'Your plan is ready' : 'Your plan is ready. It starts next week.');
  }

  draw();
  const close = sheet(onBack ? 'Your week' : 'My plan', body, { onClose: () => {
    if (finished || (!onBack && JSON.stringify(r) === start)) return;
    toast('Changes not saved', { action: 'Keep editing', ms: 8000, onAction: () => planEditor(r, { goal, name, onBack }) });
  } });
}
