// Shared exercise editing: the visual exercise picker and the sets/reps/rest list editor.
import { h, sheet, toast, dragToReorder } from '../ui.js';
import * as E from '../engine.js';
import * as store from '../store.js';
import { list as L } from '../routine.js';
import { MUSCLES, MUSCLE_LABEL, LEGS, isTimed, matchesSearch, nameFirst } from '../data.js';
import { rangeText } from '../units.js';
import { goalLine, library, exById, exName, exIcon, icon, supersetLabels, howBtn, equipText, prefsOf, ruledOut, dragGrip } from './common.js';

/** Muscle filter chips with pictures. Single choice; '' = all. */
export function muscleFilter(value, onChange) {
  const row = h('div.muscle-filter', { role: 'group', 'aria-label': 'Filter by muscle' });
  const draw = () => row.replaceChildren(
    h('button.mf', { type: 'button', 'aria-pressed': String(!value), onclick: () => { value = ''; draw(); onChange(''); } }, h('span.ex-ic.act', 'All'), h('span', 'All')),
    ...MUSCLES.map((m) => h('button.mf', { type: 'button', 'aria-pressed': String(value === m), onclick: () => { value = m; draw(); onChange(m); } },
      exIcon({ primary: m }), h('span', MUSCLE_LABEL[m]))));
  draw();
  return row;
}

/** Pick exercises. With `multi`, the sheet stays open so several can be added. */
export function exercisePicker({ title = 'Add exercise', profile, onPick, multi = false, from = null }) {
  const st = store.get();
  const excl = new Set(ruledOut(st));
  const fav = new Set(st.exercisePrefs.favourite);
  const avail = from || E.availableExercises(library(st), profile).filter((e) => !excl.has(e.id)).sort((a, b) => fav.has(b.id) - fav.has(a.id));
  sheet(title, (close) => {
    let q = '';
    let muscle = '';
    let added = 0;
    const items = h('div');
    const done = h('button.btn.primary.block', { type: 'button', onclick: () => close() }, 'Done');
    const draw = () => {
      const found = avail.filter((e) => (!q || matchesSearch(e, q)) && (!muscle || e.primary === muscle));
      if (q) found.sort(nameFirst(q));
      items.replaceChildren(...(found.length ? found.map((ex) => {
        const mark = h('span.add-mark', icon('plus'));
        return h('div.pick-row', howBtn(st, ex.id), h('button.list-btn.ex', { type: 'button', onclick: () => {
          onPick(ex);
          if (!multi) { close(); return; }
          added++;
          mark.replaceChildren(icon('check'));
          mark.classList.add('on');
          done.textContent = `Done (${added} added)`;
        } }, h('span.grow', h('div.ex-name', fav.has(ex.id) ? icon('star_on', '.fav') : null, ex.name),
          h('div.small.muted', [ex.primary, ...ex.secondary].map((m) => MUSCLE_LABEL[m]).join(', ')), goalLine(st, ex.id)), mark));
      }) : [h('p.muted.pad', q ? `Nothing called “${q}”${muscle ? ` for ${MUSCLE_LABEL[muscle].toLowerCase()}` : ''}${from ? '' : ' that you can do here'}.` : 'Nothing for this with your equipment.')]));
    };
    draw();
    return h('div.stack',
      muscleFilter('', (m) => { muscle = m; draw(); }),
      h('input', { type: 'search', placeholder: 'Search exercises', 'aria-label': 'Search exercises', oninput: (ev) => { q = ev.target.value.trim(); draw(); } }),
      items, multi ? h('div.sheet-foot', done) : null);
  });
}

/** Pick a same-muscle replacement. */
export function swapPicker({ exId, profile, onPick, used = [] }) {
  const st = store.get();
  const fav = new Set(st.exercisePrefs.favourite);
  // Everything that could stand in, with what isn't normally suggested at the end.
  const { quiet } = prefsOf(st);
  const alts = E.suggestAlternatives(exId, profile, library(st), { ...st.exercisePrefs, exclude: ruledOut(st) }).filter((e) => !used.includes(e.id))
    .sort((a, b) => quiet.includes(a.id) - quiet.includes(b.id));
  sheet(`Instead of ${exName(st, exId)}`, (close) => alts.length
    ? h('div', alts.map((ex, i) => h('div.pick-row', howBtn(st, ex.id), h('button.list-btn.ex', { type: 'button', onclick: () => { close(); onPick(ex); } },
      h('span.grow', h('div.ex-name', fav.has(ex.id) ? icon('star_on', '.fav') : null, ex.name), h('div.small.muted', i === 0 ? h('b.good', 'Closest match · ') : null, equipText(ex.equip)), goalLine(st, ex.id)), icon('chev_r', '.go')))))
    : h('p.muted', 'No other exercises for this muscle with this equipment.'));
}

function stepRow(label, value, onStep, step = 1) {
  return h('div.step-row', h('span', label),
    h('button.btn.icon.small', { type: 'button', 'aria-label': `${label}: less`, onclick: () => onStep(-step) }, icon('minus')),
    h('strong.num', { 'aria-live': 'polite' }, value),
    h('button.btn.icon.small', { type: 'button', 'aria-label': `${label}: more`, onclick: () => onStep(step) }, icon('plus')));
}

const PICKS = [['Chest', ['chest']], ['Back', ['back']], ['Shoulders', ['shoulders']], ['Biceps', ['biceps']], ['Triceps', ['triceps']], ['Forearms', ['forearms']], ['Legs', LEGS], ['Core', ['core']]];
const has = (sel, ms) => ms.some((m) => sel.includes(m));
/** Legs is one tap: it adds all of them, or clears whatever is on. */
const toggle = (sel, ms) => MUSCLES.filter((m) => (ms.includes(m) ? !has(sel, ms) : sel.includes(m)));

/**
 * The one way to choose what a workout trains: what's on is highlighted, tap to add or take out.
 * `pictures` shows them on tiles; otherwise compact chips.
 */
export function musclePick(sel, onChange, { pictures = false } = {}) {
  if (!pictures) {
    return h('div.row.tight-row', { role: 'group', 'aria-label': 'Muscles' }, PICKS.map(([label, ms]) =>
      h('button.chip', { type: 'button', 'aria-pressed': String(has(sel, ms)), onclick: () => onChange(toggle(sel, ms)) }, label)));
  }
  const legs = LEGS.filter((m) => sel.includes(m));
  return h('div.stack.tight',
    h('div.muscle-grid.four', { role: 'group', 'aria-label': 'Muscles' }, PICKS.map(([label, ms]) =>
      h('button.mf', { type: 'button', 'data-m': ms[0], 'aria-pressed': String(has(sel, ms)), onclick: () => onChange(toggle(sel, ms)) },
        exIcon(ms === LEGS ? { primary: 'quads', secondary: LEGS } : { primary: ms[0] }), h('span', label)))),
    legs.length ? h('div.row.tight-row', { role: 'group', 'aria-label': 'Leg muscles' }, LEGS.map((m) =>
      h('button.chip.sub', { type: 'button', 'data-m': `leg-${m}`, 'aria-pressed': String(sel.includes(m)), onclick: () => onChange(toggle(sel, [m])) }, MUSCLE_LABEL[m]))) : null);
}

/**
 * Editable exercise list. get() returns the list, set(list) stores it. The caller owns the data.
 * onDraw runs after each change (e.g. to refresh a time estimate).
 * action(exId): an extra button for its how-to, e.g. to start with it.
 * weight(e): the weight it would open with, said beside its reps. settings: what a new exercise's reps and rests go by, if not the usual.
 */
export function exerciseListEditor({ get, set, profile, goal, onDraw, action = null, weight = null, settings = () => store.get().settings }) {
  const el = h('div.stack.tight');
  let open = -1;
  const apply = (xs, keepOpen = open) => { set(xs); open = keepOpen; draw(); };
  /** Move one exercise, keeping whichever row was open open. */
  const reorder = (from, to) => {
    const before = get();
    if (to < 0 || to >= before.length) return;
    const wasOpen = open;
    const order = L.moveTo(before.map((_, k) => k), from, to);
    const after = L.moveTo(before, from, to);
    apply(after, order.indexOf(wasOpen));
    const pairs = (xs) => xs.filter((e) => e.group).length;
    if (pairs(after) < pairs(before)) toast('Superset split', { action: 'Undo', onAction: () => apply(before, wasOpen) });
  };
  const draw = () => {
    const st = store.get();
    const xs = get();
    const labels = supersetLabels(xs);
    el.replaceChildren(...xs.map((e, i) => {
      const isOpen = i === open;
      const ex = exById(st, e.exId);
      return h('div.edit-ex.sortable', { class: isOpen ? 'open' : '' },
        h('div.edit-head',
          howBtn(st, e.exId, '', { action: action?.(e.exId) }),
          h('button.edit-main', { type: 'button', 'aria-expanded': String(isOpen), onclick: () => { open = isOpen ? -1 : i; draw(); } },
            h('span.grow', h('div.ex-name', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' } }, labels[i]) : null, ex?.name || e.exId),
              h('div.small.muted.num', [`${e.sets} × ${rangeText(e)}`, weight?.(e), `rest ${e.restSec}s`].filter(Boolean).join(' · ')), goalLine(st, e.exId)),
            icon(isOpen ? 'chev_u' : 'chev_d', '.go')),
          xs.length > 1 ? dragGrip(ex?.name || e.exId, i, xs.length, (d) => { reorder(i, i + d); el.querySelectorAll('.grip')[i + d]?.focus(); }) : null),
        isOpen ? h('div.edit-body',
          stepRow('Sets', String(e.sets), (d) => apply(L.patch(xs, i, { sets: e.sets + d }))),
          stepRow(isTimed(e.exId) ? 'Seconds from' : 'Reps from', String(e.repMin), (d) => apply(L.patch(xs, i, { repMin: e.repMin + d })), E.repStep(e.exId)),
          stepRow(isTimed(e.exId) ? 'Seconds to' : 'Reps to', String(e.repMax), (d) => apply(L.patch(xs, i, { repMax: e.repMax + d })), E.repStep(e.exId)),
          stepRow('Rest', `${e.restSec}s`, (d) => apply(L.patch(xs, i, { restSec: e.restSec + d })), 15),
          h('div.row',
            h('button.btn.small', { type: 'button', disabled: i === 0, onclick: () => reorder(i, i - 1) }, icon('arrow_u'), 'Up'),
            h('button.btn.small', { type: 'button', disabled: i === xs.length - 1, onclick: () => reorder(i, i + 1) }, icon('arrow_d'), 'Down'),
            h('button.btn.small', { type: 'button', onclick: () => swapPicker({ exId: e.exId, profile, used: xs.map((x) => x.exId), onPick: (n) => apply(L.swap(get(), i, n, goal, settings())) }) }, icon('swap'), 'Swap'),
            e.group ? h('button.btn.small', { type: 'button', onclick: () => apply(L.unpair(xs, i)) }, 'Split superset')
              : xs[i + 1] && !xs[i + 1].group ? h('button.btn.small', { type: 'button', onclick: () => apply(L.pair(xs, i)) }, 'Superset with next') : null,
            h('button.btn.small.danger', { type: 'button', onclick: () => {
              apply(L.remove(xs, i), -1);
              toast(`${ex?.name || 'Exercise'} removed`, { action: 'Undo', onAction: () => apply(xs, -1) });
            } }, 'Remove'))) : null);
    }),
    h('button.btn.block', { type: 'button', onclick: () => exercisePicker({ title: 'Add exercises', profile, multi: true, onPick: (ex) => apply(L.add(get(), ex, goal, settings()), -1) }) }, icon('plus'), 'Add exercises'));
    onDraw?.();
  };
  dragToReorder(el, reorder);
  draw();
  el.redraw = () => { open = -1; draw(); };
  return el;
}
