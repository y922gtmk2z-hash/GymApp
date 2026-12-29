// Quick workout: a few ready made ones, or pick time, muscles and equipment. See what's in it, then start it.
import { h, sheet, segmented, toast, chipScroll } from '../ui.js';
import * as store from '../store.js';
import * as Q from '../quick.js';
import { paceOf } from '../engine.js';
import { list as L } from '../routine.js';
import { MUSCLES, MUSCLE_LABEL, STRENGTH_EQUIPMENT, EQUIPMENT_LABEL } from '../data.js';
import { rangeText } from '../units.js';
import { today as todayFn, clone, weekStart } from '../util.js';
import { aboutTime, goalLine, library, exById, exIcon, exName, bodyFig, sessionLevels, icon, muscleText, profileOf, supersetLabels, howBtn, prefsOf, sessionMinutes } from './common.js';
import { exerciseListEditor, swapPicker } from './edit.js';
import { saveMine } from './mine.js';
import { quickCardio, startWorkout } from './workout.js';

const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export function quickSheet() {
  const st = store.get();
  const saved = st.quick;
  const kitOf = (p) => p.equipment.filter((e) => STRENGTH_EQUIPMENT.includes(e) && e !== 'bodyweight');
  const presets = st.profiles.map((p) => [p.name, kitOf(p)]).concat([['No kit', []]]);
  const fresh = Q.freshMuscles(st.workouts, (id) => exById(st, id)?.primary, todayFn()).slice(0, 4);
  const d = { ...clone(saved), equipment: clone(saved.equipment || presets[0][1]), shuffle: 0, showKit: false };
  const body = h('div');
  // Where the ready-made ones are for: where the plan is, until another place is picked.
  let place = profileOf(st, st.routine?.sessions[0]?.profileId) || st.profiles[0];
  const top = () => body.closest('.sheet-body')?.scrollTo(0, 0);
  const chip = (label, on, onclick) => h('button.chip', { type: 'button', 'aria-pressed': String(on), onclick }, label);
  const section = (title, ...kids) => h('div.stack.tight', h('h3', title), ...kids);

  const ready = (shuffle = 0) => {
    const s = store.get();
    const today = todayFn();
    return Q.readyMade({ goals: s.liftGoals, workouts: s.workouts, library: library(s), equipment: kitOf(place), settings: s.settings, prefs: prefsOf(s), today, shuffle, pace: paceOf(s.workouts),
      known: (s.routine?.sessions || []).flatMap((x) => x.exercises.map((e) => e.exId)), resting: s.resting, away: s.away, lighter: !!s.plans[weekStart(today)]?.deload });
  };
  /** Why it's here, or why it's last. */
  const why = (x) => (x.hold === 'test' ? 'Your test is this week: stay fresh for it' : x.hold === 'light' ? 'Lighter week: better left for next week'
    : x.tired ? `${muscleText(x.tired.muscles)} trained ${x.tired.date === todayFn() ? 'today' : 'yesterday'}` : x.goal ? 'Recommended' : x.fresh ? 'Freshest' : null);

  /** The ready-made ones, and a way to make your own. */
  const offer = () => {
    const s = store.get();
    const good = (x) => !x.tired && !x.hold;
    body.replaceChildren(h('div.stack',
      h('p.small.muted', 'Three exercises each, on top of your plan.'),
      s.profiles.length > 1 ? segmented({ label: 'Place', value: place.id, options: s.profiles.map((p) => ({ value: p.id, label: p.name })), onChange: (v) => { place = s.profiles.find((p) => p.id === v); offer(); } }) : null,
      h('div.stack.tight', ready().map((x) => h('button.swap-row', { type: 'button', onclick: () => preview(x.session, [], { made: x.key }) },
        bodyFig(sessionLevels(s, x.session), '.small-fig'),
        h('span.grow', h('span.small', why(x) ? [h(good(x) ? 'b.tip-now' : 'span', why(x)), ' · '] : null, h('span.muted', `${why(x) ? 'about' : 'About'} ${sessionMinutes(x.session)} min`)),
          h('b', x.goal ? `Goal: ${exName(s, x.goal.exId)}` : x.title),
          h('span.small.muted', x.session.exercises.map((e) => exName(s, e.exId)).join(', '))), icon('chev_r'))),
      h('button.swap-row', { type: 'button', onclick: () => { ask(); top(); } }, h('span.own-ic', icon('edit')), h('span.grow', h('b', 'Choose my own'), h('span.small.muted', 'Time, muscles and equipment')), icon('chev_r'))),
      h('button.link-btn', { type: 'button', onclick: () => { close(); quickCardio(); } }, 'Log cardio instead')));
  };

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
        h('button.link-btn', { type: 'button', onclick: () => { offer(); top(); } }, 'Back to ready made'))));
  };

  const build = () => {
    const s = store.get();
    const { session, warnings } = Q.buildQuick({ ...d, library: library(s), settings: s.settings, prefs: prefsOf(s), pace: paceOf(s.workouts) });
    if (!session) { toast(warnings[0]); return; }
    store.commit((x) => { x.quick = { minutes: d.minutes, muscles: [...d.muscles], equipment: [...d.equipment], goal: d.goal, supersets: d.supersets }; }, { silent: true });
    session.goal = d.goal;
    preview(session, warnings);
  };

  /** What's in it, before starting. made: which ready-made one it is, or null for your own. */
  const preview = (session, warnings, { made = null } = {}) => {
    const s = store.get();
    const labels = supersetLabels(session.exercises);
    const kit = made ? kitOf(place) : d.equipment;
    body.replaceChildren(h('div.stack',
      h('div.quick-top', bodyFig(sessionLevels(s, session), '.mid', 'Muscles worked'),
        h('div', h('h2', session.name), h('div.muted', aboutTime(session)), h('div.muted', `${session.exercises.length} exercise${session.exercises.length > 1 ? 's' : ''} · ${session.exercises.reduce((a, e) => a + e.sets, 0)} sets`))),
      warnings.map((w) => h('div.small.warn', w)),
      h('div', session.exercises.map((e, i) => h('div.ex-line.tall',
        howBtn(s, e.exId),
        h('span.grow', h('div.ex-name', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' } }, labels[i]) : null, exName(s, e.exId)), h('div.small.muted.num', `${e.sets} × ${rangeText(e)} · rest ${e.restSec}s`), goalLine(s, e.exId)),
        h('button.btn.icon.small', { type: 'button', 'aria-label': `Swap ${exName(s, e.exId)}`, onclick: () => swapPicker({ exId: e.exId, profile: { equipment: kit }, used: session.exercises.map((x) => x.exId),
          onPick: (ex) => preview({ ...session, exercises: L.swap(session.exercises, i, ex, session.goal, s.settings).map((x, k) => (k === i ? { ...x, restSec: Math.min(x.restSec, e.restSec) } : x)) }, warnings, { made }) }) }, icon('swap'))))),
      h('div.sheet-foot',
        h('div.row.nowrap', h('button.btn', { type: 'button', onclick: () => { if (made) offer(); else ask(); top(); } }, 'Back'),
          h('button.btn.grow', { type: 'button', onclick: () => { d.shuffle++; if (made) preview(ready(d.shuffle).find((x) => x.key === made)?.session || session, [], { made }); else build(); } }, icon('shuffle'), 'Shuffle'),
          h('button.btn.grow', { type: 'button', onclick: () => edit(session, warnings, { made }) }, icon('edit'), 'Edit')),
        h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); startWorkout(null, { quick: session, equipment: kit }); } }, icon('play'), 'Start workout'),
        h('button.link-btn', { type: 'button', onclick: (e) => { e.target.disabled = true; saveMine(session, made ? place.id : (s.profiles.find((p) => same(kitOf(p), kit)) || place).id, kit); } }, 'Save to My workouts'))));
    top();
  };

  /** Sets, reps, rests and order, for this one only. */
  const edit = (session, warnings, { made }) => {
    let xs = session.exercises;
    const time = h('p.small.muted');
    const done = h('button.btn.primary.block.big', { type: 'button', onclick: () => preview({ ...session, exercises: xs }, warnings, { made }) }, 'Done');
    const list = exerciseListEditor({ get: () => xs, set: (v) => { xs = v; }, profile: made ? place : { equipment: d.equipment }, goal: session.goal,
      onDraw: () => { time.textContent = xs.length ? `About ${sessionMinutes({ ...session, exercises: xs })} min` : 'Add at least one exercise.'; done.disabled = !xs.length; } });
    body.replaceChildren(h('div.stack', h('h2', session.name), time, list, h('div.sheet-foot', done)));
    top();
  };

  offer();
  const close = sheet('Quick workout', body);
}
