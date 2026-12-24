// Quick workout: pick time, muscles and equipment, get one session, start it.
import { h, sheet, segmented, toast, chipScroll } from '../ui.js';
import * as store from '../store.js';
import * as Q from '../quick.js';
import { estimateSessionSec } from '../engine.js';
import { list as L } from '../routine.js';
import { MUSCLES, MUSCLE_LABEL, STRENGTH_EQUIPMENT, EQUIPMENT_LABEL } from '../data.js';
import { rangeText } from '../units.js';
import { today as todayFn, clone } from '../util.js';
import { goalLine, library, exById, exIcon, exName, bodyFig, sessionLevels, icon, supersetLabels, howBtn, prefsOf } from './common.js';
import { swapPicker } from './edit.js';
import { quickCardio, startWorkout } from './workout.js';

const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export function quickSheet() {
  const st = store.get();
  const saved = st.quick;
  const presets = st.profiles.map((p) => [p.name, p.equipment.filter((e) => STRENGTH_EQUIPMENT.includes(e) && e !== 'bodyweight')]).concat([['No kit', []]]);
  const fresh = Q.freshMuscles(st.workouts, (id) => exById(st, id)?.primary, todayFn()).slice(0, 4);
  const d = { ...clone(saved), equipment: clone(saved.equipment || presets[0][1]), shuffle: 0, showKit: false };
  const body = h('div');
  const chip = (label, on, onclick) => h('button.chip', { type: 'button', 'aria-pressed': String(on), onclick }, label);
  const section = (title, ...kids) => h('div.stack.tight', h('h3', title), ...kids);

  const ask = () => {
    const pick = (ms) => { d.muscles = [...ms]; ask(); };
    body.replaceChildren(h('div.stack.roomy',
      section('How long have you got?', h('div.chip-grid', Q.QUICK_MINUTES.map((m) => chip(`${m} min`, d.minutes === m, () => { d.minutes = m; ask(); })))),
      section('What do you want to train?',
        chipScroll({}, fresh.length ? chip('Freshest', same(d.muscles, fresh), () => pick(fresh)) : null, Q.MUSCLE_PRESETS.filter(([id]) => id !== 'core').map(([, label, ms]) => chip(label, same(d.muscles, ms), () => pick(ms)))),
        h('div.muscle-grid', MUSCLES.map((m) => h('button.mf', { type: 'button', 'aria-pressed': String(d.muscles.includes(m)),
          onclick: () => { d.muscles = d.muscles.includes(m) ? d.muscles.filter((x) => x !== m) : [...d.muscles, m]; ask(); } }, exIcon({ primary: m }), h('span', MUSCLE_LABEL[m]))))),
      section('What equipment is there?',
        chipScroll({}, presets.map(([label, eq]) => chip(label, same(d.equipment, eq), () => { d.equipment = [...eq]; ask(); })), chip('Choose…', d.showKit, () => { d.showKit = !d.showKit; ask(); })),
        d.showKit ? h('div.chip-grid.two', STRENGTH_EQUIPMENT.filter((e) => e !== 'bodyweight').map((e) => chip(EQUIPMENT_LABEL[e], d.equipment.includes(e), () => {
          d.equipment = d.equipment.includes(e) ? d.equipment.filter((x) => x !== e) : [...d.equipment, e]; ask();
        }))) : null),
      section('Style', segmented({ label: 'Style', value: d.goal, options: [{ value: 'general', label: 'Fitness' }, { value: 'muscle', label: 'Muscle' }, { value: 'strength', label: 'Strength' }], onChange: (v) => { d.goal = v; } }),
        h('label.check', h('input', { type: 'checkbox', checked: d.supersets, onchange: (e) => { d.supersets = e.target.checked; } }), h('span', 'Pair exercises ', h('span.small.muted', '(fits more in)')))),
      h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', disabled: !d.muscles.length, onclick: () => { d.shuffle = 0; build(); } }, icon('bolt'), d.muscles.length ? 'Create workout' : 'Pick a muscle'),
        h('button.link-btn', { type: 'button', onclick: () => { close(); quickCardio(); } }, 'Log cardio instead'))));
  };

  const build = () => {
    const s = store.get();
    const { session, warnings } = Q.buildQuick({ ...d, library: library(s), settings: s.settings, prefs: prefsOf(s) });
    if (!session) { toast(warnings[0]); return; }
    store.commit((x) => { x.quick = { minutes: d.minutes, muscles: [...d.muscles], equipment: [...d.equipment], goal: d.goal, supersets: d.supersets }; }, { silent: true });
    session.goal = d.goal;
    preview(session, warnings);
  };

  const preview = (session, warnings) => {
    const s = store.get();
    const labels = supersetLabels(session.exercises);
    body.replaceChildren(h('div.stack',
      h('div.quick-top', bodyFig(sessionLevels(s, session), '.mid', 'Muscles worked'),
        h('div', h('h2', session.name), h('div.muted', `About ${Math.max(1, Math.round(estimateSessionSec(session) / 60))} min`), h('div.muted', `${session.exercises.length} exercise${session.exercises.length > 1 ? 's' : ''} · ${session.exercises.reduce((a, e) => a + e.sets, 0)} sets`))),
      warnings.map((w) => h('div.small.warn', w)),
      h('div', session.exercises.map((e, i) => h('div.ex-line.tall',
        howBtn(s, e.exId),
        h('span.grow', h('div.ex-name', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' } }, labels[i]) : null, exName(s, e.exId)), h('div.small.muted.num', `${e.sets} × ${rangeText(e)} · rest ${e.restSec}s`), goalLine(s, e.exId)),
        h('button.btn.icon.small', { type: 'button', 'aria-label': `Swap ${exName(s, e.exId)}`, onclick: () => swapPicker({ exId: e.exId, profile: { equipment: d.equipment }, used: session.exercises.map((x) => x.exId),
          onPick: (ex) => preview({ ...session, exercises: L.swap(session.exercises, i, ex, d.goal, s.settings).map((x, k) => (k === i ? { ...x, restSec: Math.min(x.restSec, e.restSec) } : x)) }, warnings) }) }, icon('swap'))))),
      h('div.sheet-foot',
        h('div.row.nowrap', h('button.btn', { type: 'button', onclick: ask }, 'Back'), h('button.btn.grow', { type: 'button', onclick: () => { d.shuffle++; build(); } }, icon('shuffle'), 'Shuffle')),
        h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); startWorkout(null, { quick: session, equipment: d.equipment }); } }, icon('play'), 'Start workout'))));
    body.closest('.sheet-body')?.scrollTo(0, 0);
  };

  ask();
  const close = sheet('Quick workout', body);
}
