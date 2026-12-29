// My workouts: made and changed in the Workouts tab, picked on Home. The rules are in js/mine.js.
import { h, field, sheet, segmented, toast, chipScroll } from '../ui.js';
import * as store from '../store.js';
import * as M from '../mine.js';
import * as R from '../routine.js';
import { EQUIPMENT_LABEL } from '../data.js';
import { MUSCLE_PRESETS } from '../quick.js';
import { countsAs } from '../rotation.js';
import { rangeText } from '../units.js';
import { clone, today as todayFn, weekStart } from '../util.js';
import { aboutTime, agoText, bodyFig, exName, goalLine, howBtn, icon, planCtx, sessionLevels, sessionMinutes, supersetLabels } from './common.js';
import { exerciseListEditor, musclePick } from './edit.js';
import { startWorkout } from './workout.js';

const MINUTES = [20, 30, 45, 60, 75, 90];
const find = (id) => store.get().mine.find((w) => w.id === id);
const lastTime = (st, id) => { const d = M.mineDone(st.workouts)[id]; return d ? `done ${agoText(d, todayFn())}` : 'not done yet'; };
const ready = (st, w) => M.readyMine(w, planCtx(st), { resting: st.resting, deload: !!st.plans[weekStart(todayFn())]?.deload });

const row = (st, w, onclick) => h('button.swap-row', { type: 'button', onclick }, bodyFig(sessionLevels(st, w), '.small-fig'),
  h('span.grow', h('b', w.name), h('span.small.muted', `${sessionMinutes(w)} min · ${lastTime(st, w.id)}`)));

// ---------- Workouts tab ----------

let making = false; // come from Home to make one

/** From Home: to My workouts in the Workouts tab, with a new one open. */
export function toCreate(ctx) {
  making = true;
  ctx.navigate('plan/mine');
}

export function mineSection(st) {
  const el = h('div.stack',
    h('p.small.muted', st.mine.length ? 'Do one any day, from Home. Tap to edit or rename.' : 'Make your own for days you fancy something else, then start it from Home.'),
    st.mine.length ? h('div.days', st.mine.map((w) => h('section.card.day', { 'aria-label': w.name }, h('button.day-head', { type: 'button', onclick: () => editMine(w.id) }, bodyFig(sessionLevels(st, w), '.small-fig'),
      h('span.grow', h('b.day-title', w.name), h('span.small.muted.dot-list', h('span', `${sessionMinutes(w)} min`), h('span', lastTime(st, w.id).replace(/^./, (c) => c.toUpperCase())))), icon('chev_r', '.go'))))) : null,
    h('button.btn.block', { type: 'button', onclick: () => editMine() }, icon('plus'), 'Create workout'));
  if (making) { making = false; setTimeout(() => editMine()); }
  return el;
}

/** Make one, or change one. Saved as you go, once there's an exercise in it. done(id) runs when it closes. */
export function editMine(id = null, { done = null } = {}) {
  const before = clone(store.get().mine);
  const st0 = store.get();
  const like = st0.routine?.sessions[0];
  let d = id ? clone(find(id)) : M.newMine({ profileId: like?.profileId || st0.profiles[0].id, minutes: like?.minutes || 45 });
  const start = JSON.stringify(d);
  const isNew = !id;
  let more = false;
  let removed = false;
  const ctx = () => planCtx(store.get());
  const place = () => M.placeFor(d, store.get().profiles);
  const put = (next) => {
    d = next;
    if (d.exercises.length) store.commit((s) => { s.mine = s.mine.some((x) => x.id === d.id) ? s.mine.map((x) => (x.id === d.id ? clone(d) : x)) : [...s.mine, clone(d)]; });
  };
  const change = (next) => { put(next); draw(); };
  // What was picked by hand stays, so say how to get others.
  const refill = (next) => change(next.tuned || !next.muscles.length ? next : M.fillMine(next, ctx()).day);
  const shuffle = () => {
    const was = d;
    const next = M.fillMine({ ...d, shuffle: (d.shuffle || 0) + 1 }, ctx()).day;
    if (!next.exercises.length || JSON.stringify(next.exercises) === JSON.stringify(was.exercises)) { toast('Nothing else fits with this equipment'); return; }
    change(next);
    toast('New exercises', { action: 'Undo', ms: 7000, onAction: () => change(was) });
  };
  const time = h('p.small', { role: 'status' });
  const name = h('input', { type: 'text', maxlength: '40', value: d.named ? d.name : '', oninput: () => {
    const v = name.value.trim();
    const { named, ...x } = d;
    put(v ? { ...x, name: v, named: true } : { ...x, name: R.newDay({ muscles: d.muscles }).name });
    head();
  } });
  const body = h('div');
  const ok = h('button.btn.primary.block.big', { type: 'button', onclick: () => close() }, isNew ? 'Save workout' : 'Done');
  function head() {
    const n = d.exercises.length;
    const m = n ? sessionMinutes(d) : 0;
    time.textContent = n ? `${n} exercise${n > 1 ? 's' : ''} · about ${m} min${m > d.minutes ? `, over your ${d.minutes} min` : ''}` : 'Pick muscles to fill it in, or add the exercises yourself.';
    time.className = `small ${n && m > d.minutes ? 'warn' : 'muted'}`;
    ok.disabled = !n;
    name.placeholder = d.muscles.length ? d.name : 'Such as Kettlebells';
    const title = body.closest('.sheet')?.querySelector('.sheet-head h2');
    if (title) title.textContent = n && (d.named || !isNew) ? d.name : isNew ? 'New workout' : 'Edit workout';
  }
  const chip = (label, on, onclick) => h('button.chip', { type: 'button', 'aria-pressed': String(on), onclick }, label);
  const list = () => exerciseListEditor({ get: () => d.exercises, set: (xs) => { const was = d.muscles.join(); put(R.setExercises(d, xs)); if (d.muscles.join() !== was) setTimeout(draw); }, profile: place(), goal: ctx().goal, onDraw: head });
  const draw = () => {
    const st = store.get();
    const at = body.contains(document.activeElement) ? document.activeElement.dataset.m : null;
    const pick = (ms) => change(M.musclesTo(d, ms, ctx()));
    const same = (ms) => d.muscles.length === ms.length && ms.every((m) => d.muscles.includes(m));
    const here = st.profiles.find((p) => p.id === d.profileId) || st.profiles[0];
    const has = M.KIT.filter((t) => here.equipment.includes(t));
    const kit = d.kit || [];
    body.replaceChildren(h('div.stack',
      field('Name', name),
      h('div.stack.tight', h('h3', 'What does it train?'),
        chipScroll({}, MUSCLE_PRESETS.filter(([key]) => ['full', 'upper', 'legs'].includes(key)).map(([, label, ms]) => chip(label, same(ms), () => pick(ms)))),
        musclePick(d.muscles, pick, { pictures: true })),
      has.length > 1 ? h('div.stack.tight', h('h3', 'What with?'),
        chipScroll({ role: 'group', 'aria-label': 'Weights to use' }, chip('Anything', !kit.length, () => refill(M.kitTo(d, [], st.profiles))),
          has.map((t) => chip(EQUIPMENT_LABEL[t], kit.includes(t), () => refill(M.kitTo(d, kit.includes(t) ? kit.filter((x) => x !== t) : [...kit, t], st.profiles)))))) : null,
      h('div.row.between.nowrap', h('h3', 'Exercises'), d.muscles.length ? h('button.link-btn.shuffle', { type: 'button', 'aria-label': 'Shuffle the exercises', onclick: shuffle }, icon('shuffle'), 'Shuffle') : null),
      time, d.tuned && d.exercises.length ? h('p.small.muted', 'You changed these by hand, so they stay as they are. Shuffle picks new ones.') : null,
      list(),
      h('button.edit-main.more', { type: 'button', 'aria-expanded': String(more), onclick: () => { more = !more; draw(); } },
        h('span.grow', h('b', 'Time and place'), h('div.small.muted', `${d.minutes} min · ${here.name}`)), icon(more ? 'chev_u' : 'chev_d', '.go')),
      more ? h('div.stack',
        segmented({ small: true, label: 'Time available', value: d.minutes, options: [...new Set([...MINUTES, d.minutes])].sort((a, b) => a - b).map((m) => ({ value: m, label: `${m} min` })), onChange: (v) => { const { warmupSec, warm, ...x } = d; refill({ ...x, minutes: v }); } }),
        field('Usually at', h('select', { onchange: (e) => refill(M.kitTo({ ...d, profileId: e.target.value }, kit, st.profiles)) }, st.profiles.map((p) => h('option', { value: p.id, selected: p.id === here.id }, p.name))))) : null,
      isNew ? null : h('button.link-btn.bad', { type: 'button', onclick: () => {
        removed = true;
        close();
        store.commit((s) => { s.mine = s.mine.filter((x) => x.id !== d.id); });
        toast(`${d.name} deleted`, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.mine = before; }) });
      } }, 'Delete this workout'),
      h('div.sheet-foot', ok)));
    head();
    if (at) body.querySelector(`[data-m="${at}"]`)?.focus();
  };
  draw();
  const close = sheet(isNew ? 'New workout' : d.name, body, { onClose: () => {
    const now = find(d.id);
    if (done && now && !removed) setTimeout(() => done(d.id)); // once this sheet has gone
    if (removed || !now || JSON.stringify(now) === start) return;
    toast(isNew ? `${now.name} saved` : 'Workout saved', { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.mine = before; }) });
  } });
}

/** Keep a workout made on the spot. session: from Quick workout, made for these weights at this place. */
export function saveMine(session, profileId, kit) {
  const { profiles } = store.get();
  const w = { ...M.newMine({ profileId, minutes: session.minutes }), muscles: R.musclesIn(session.exercises), exercises: clone(session.exercises), tuned: true, warmupSec: session.warmupSec, warm: !!session.warm };
  w.name = R.newDay({ muscles: w.muscles }).name;
  const next = M.kitTo(w, kit, profiles);
  store.commit((s) => { s.mine = [...s.mine, next]; });
  toast('Saved in My workouts', { action: 'Name it', ms: 7000, onAction: () => editMine(next.id) });
}

// ---------- Home ----------

/** What's in one, before doing it. Only its button starts it. */
export function lookMine(id) {
  const st = store.get();
  const w = find(id);
  const s = ready(st, w);
  const labels = supersetLabels(s.exercises);
  const as = st.routine?.active ? countsAs(st, s.exercises.map((e) => e.exId)) : null;
  const close = sheet(w.name, h('div.stack',
    h('div.quick-top', bodyFig(sessionLevels(st, s), '.mid', 'Muscles worked'), h('div', h('b', 'My workout'), h('div.muted', aboutTime(s)), h('div.muted', lastTime(st, id).replace(/^./, (c) => c.toUpperCase())))),
    h('div.acts.plain-acts', h('button.act', { type: 'button', onclick: () => { close(); setTimeout(() => editMine(id, { done: lookMine })); } }, icon('edit'), 'Edit')),
    st.routine?.active ? h('p.small.muted', as ? `Counts as ${as.name} in your plan: it trains the same muscles.` : 'Your suggested workout stays next.') : null,
    h('div', s.exercises.map((e, i) => h('div.ex-line.tall', howBtn(st, e.exId),
      h('span.grow', h('div.ex-name', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' } }, labels[i]) : null, exName(st, e.exId)), h('div.small.muted.num', `${e.sets} × ${rangeText(e)} · rest ${e.restSec}s`), goalLine(st, e.exId))))),
    h('div.sheet-foot', h('button.btn.primary.big.block', { type: 'button', disabled: !s.exercises.length, onclick: () => { close(); startMine(id); } }, icon('play'), 'Start workout'))));
}

function startMine(id) {
  const st = store.get();
  startWorkout(null, { quick: ready(st, find(id)) });
}

/** The ones to choose from. pick(id) runs once the sheet has closed. */
export const mineRows = (st, close, pick = lookMine) => st.mine.map((w) => row(st, w, () => { close(); pick(w.id); }));

/** Tapped on Home: the only one, or a choice. */
export function pickMine(ctx) {
  const st = store.get();
  if (st.mine.length === 1) { lookMine(st.mine[0].id); return; }
  sheet('My workouts', (close) => h('div.stack.tight', mineRows(st, close),
    h('button.link-btn', { type: 'button', onclick: () => { close(); toCreate(ctx); } }, 'Create another')));
}
