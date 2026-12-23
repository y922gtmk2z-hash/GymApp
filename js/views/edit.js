// Shared exercise editing: the visual exercise picker and the sets/reps/rest list editor.
import { h, sheet, toast, dragToReorder } from '../ui.js';
import * as E from '../engine.js';
import * as store from '../store.js';
import { list as L } from '../routine.js';
import { MUSCLES, MUSCLE_LABEL } from '../data.js';
import { library, exById, exName, exIcon, icon, supersetLabels, howBtn, equipText, prefsOf, dragGrip } from './common.js';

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
export function exercisePicker({ title = 'Add exercise', profile, onPick, multi = false }) {
  const st = store.get();
  const excl = new Set(prefsOf(st).exclude);
  const fav = new Set(st.exercisePrefs.favourite);
  const avail = E.availableExercises(library(st), profile).filter((e) => !excl.has(e.id)).sort((a, b) => fav.has(b.id) - fav.has(a.id));
  sheet(title, (close) => {
    let q = '';
    let muscle = '';
    let added = 0;
    const items = h('div');
    const done = h('button.btn.primary.block', { type: 'button', onclick: () => close() }, 'Done');
    const draw = () => {
      const found = avail.filter((e) => (!q || e.name.toLowerCase().includes(q)) && (!muscle || e.primary === muscle));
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
          h('div.small.muted', [ex.primary, ...ex.secondary].map((m) => MUSCLE_LABEL[m]).join(', '))), mark));
      }) : [h('p.muted.pad', 'Nothing matches with this equipment.')]));
    };
    draw();
    return h('div.stack',
      muscleFilter('', (m) => { muscle = m; draw(); }),
      h('input', { type: 'search', placeholder: 'Search exercises', 'aria-label': 'Search exercises', oninput: (ev) => { q = ev.target.value.toLowerCase(); draw(); } }),
      items, multi ? h('div.sheet-foot', done) : null);
  });
}

/** Pick a same-muscle replacement. */
export function swapPicker({ exId, profile, onPick, used = [] }) {
  const st = store.get();
  const fav = new Set(st.exercisePrefs.favourite);
  const alts = E.suggestAlternatives(exId, profile, library(st), prefsOf(st)).filter((e) => !used.includes(e.id));
  sheet(`Instead of ${exName(st, exId)}`, (close) => alts.length
    ? h('div', alts.map((ex, i) => h('div.pick-row', howBtn(st, ex.id), h('button.list-btn.ex', { type: 'button', onclick: () => { close(); onPick(ex); } },
      h('span.grow', h('div.ex-name', fav.has(ex.id) ? icon('star_on', '.fav') : null, ex.name), h('div.small.muted', i === 0 ? h('b.good', 'Closest match · ') : null, equipText(ex.equip))), icon('chev_r', '.go')))))
    : h('p.muted', 'No other exercises for this muscle with this equipment.'));
}

function stepRow(label, value, onStep, step = 1) {
  return h('div.step-row', h('span', label),
    h('button.btn.icon.small', { type: 'button', 'aria-label': `${label}: less`, onclick: () => onStep(-step) }, icon('minus')),
    h('strong.num', { 'aria-live': 'polite' }, value),
    h('button.btn.icon.small', { type: 'button', 'aria-label': `${label}: more`, onclick: () => onStep(step) }, icon('plus')));
}

/** Pick one more muscle for a session. when: {muscle: 'Fri'} says where else this week it's trained. */
export function musclePicker({ muscles, when = {}, onPick }) {
  const elsewhere = muscles.some((m) => when[m]);
  sheet('Add a muscle', (close) => h('div.stack',
    h('p.small.muted', `Adds two exercises to the end.${elsewhere ? ' Days show when else you train it this week.' : ''}`),
    h('div.muscle-grid', muscles.map((m) => h('button.mf', { type: 'button', onclick: () => { close(); onPick(m); } },
      exIcon({ primary: m }), h('span', MUSCLE_LABEL[m], when[m] ? h('small.block.muted', when[m]) : null))))));
}

/**
 * Editable exercise list. get() returns the list, set(list) stores it. The caller owns the data.
 * onDraw runs after each change (e.g. to refresh a time estimate).
 * extra(muscle) returns exercises for one more muscle; when(muscles) says where else they're trained. Without extra, there's no Add a muscle.
 */
export function exerciseListEditor({ get, set, profile, goal, onDraw, extra = null, when = () => ({}) }) {
  const el = h('div.stack.tight');
  let open = -1;
  const settings = () => store.get().settings;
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
  const addMuscle = (m) => {
    const before = get();
    const more = extra(m);
    if (!more.length) { toast(`No other ${MUSCLE_LABEL[m].toLowerCase()} exercises for this equipment`); return; }
    apply([...before, ...more], -1);
    toast(`${MUSCLE_LABEL[m]} added: ${more.map((e) => exName(store.get(), e.exId)).join(', ')}`, { action: 'Undo', onAction: () => apply(before, -1) });
  };
  const draw = () => {
    const st = store.get();
    const xs = get();
    const rest = extra ? MUSCLES.filter((m) => !xs.some((e) => e.muscle === m)) : [];
    const labels = supersetLabels(xs);
    el.replaceChildren(...xs.map((e, i) => {
      const isOpen = i === open;
      const ex = exById(st, e.exId);
      return h('div.edit-ex.sortable', { class: isOpen ? 'open' : '' },
        h('div.edit-head',
          howBtn(st, e.exId),
          h('button.edit-main', { type: 'button', 'aria-expanded': String(isOpen), onclick: () => { open = isOpen ? -1 : i; draw(); } },
            h('span.grow', h('div.ex-name', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' } }, labels[i]) : null, ex?.name || e.exId),
              h('div.small.muted.num', `${e.sets} × ${e.repMin === e.repMax ? e.repMin : `${e.repMin}–${e.repMax}`} · rest ${e.restSec}s`)),
            icon(isOpen ? 'chev_u' : 'chev_d', '.go')),
          xs.length > 1 ? dragGrip(ex?.name || e.exId, i, xs.length, (d) => { reorder(i, i + d); el.querySelectorAll('.grip')[i + d]?.focus(); }) : null),
        isOpen ? h('div.edit-body',
          stepRow('Sets', String(e.sets), (d) => apply(L.patch(xs, i, { sets: e.sets + d }))),
          stepRow('Reps from', String(e.repMin), (d) => apply(L.patch(xs, i, { repMin: e.repMin + d }))),
          stepRow('Reps to', String(e.repMax), (d) => apply(L.patch(xs, i, { repMax: e.repMax + d }))),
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
    rest.length ? h('button.btn.block', { type: 'button', onclick: () => musclePicker({ muscles: rest, when: when(rest), onPick: addMuscle }) }, icon('plus'), 'Add a muscle') : null,
    h('button.btn.block', { type: 'button', onclick: () => exercisePicker({ title: 'Add exercises', profile, multi: true, onPick: (ex) => apply(L.add(get(), ex, goal, settings()), -1) }) }, icon('plus'), 'Add exercises'));
    onDraw?.();
  };
  dragToReorder(el, reorder);
  draw();
  return el;
}
