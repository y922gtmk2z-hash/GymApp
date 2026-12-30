// My workouts: every workout, made by the app or by hand, in the plan or not. Made and changed in the Workouts tab, picked on Home. The rules are in js/mine.js.
import { h, confirmSheet, field, sheet, segmented, toast } from '../ui.js';
import * as store from '../store.js';
import * as M from '../mine.js';
import * as R from '../routine.js';
import { MUSCLE_LABEL, muscleGroups } from '../data.js';
import { MUSCLE_PRESETS } from '../quick.js';
import { arrange, cardsNow, countsAs } from '../rotation.js';
import { cardsOf } from '../schedule.js';
import { suggestWorkout } from '../suggest.js';
import { nextFor } from '../steps.js';
import { loadText, rangeText, usesWeight } from '../units.js';
import { clone, listed, lower, today as todayFn, weekStart } from '../util.js';
import { aboutTime, agoText, bodyFig, exById, exName, goalLine, howBtn, icon, library, planCtx, sessionLevels, sessionMinutes, supersetLabels } from './common.js';
import { exerciseListEditor, exercisePicker, musclePick } from './edit.js';
import { dropNext, editDay } from './setup.js';
import { coachArgs } from './coach.js';
import { startWorkout } from './workout.js';

/** Ready-made answers to what to train. */
const READY = MUSCLE_PRESETS.filter(([key]) => ['full', 'upper', 'legs'].includes(key)).map(([, label, ms]) => [label, ms]);
/** Why these muscles, when the app chose them. */
const WHY = {
  goal: (lift) => `Chosen for your goal: it helps your ${lift}, and those muscles are rested.`,
  rested: () => 'Chosen because these muscles are the most rested.',
  all: () => 'Chosen for a bit of everything.',
};
const find = (id) => { const st = store.get(); return [...(st.routine?.sessions || []), ...st.mine].find((w) => w.id === id); };
const now = () => ({ date: todayFn(), at: Date.now() });
const snap = () => clone((({ routine, mine, plans }) => ({ routine, mine, plans }))(store.get()));
const undo = (before) => ({ action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, before); }) });
const lastTime = (st, id) => { const d = M.mineDone(st.workouts)[id]; return d ? `done ${agoText(d, todayFn())}` : 'not done yet'; };
const ready = (st, w) => M.readyMine(w, planCtx(st), { resting: st.resting, deload: !!st.plans[weekStart(todayFn())]?.deload });

/** A workout's name, with a mark when the app picked its exercises. The mark never wraps away from the last word. */
export function named(w) {
  if (w.own) return w.name;
  const at = w.name.lastIndexOf(' ') + 1;
  return [w.name.slice(0, at), h('span.keep', w.name.slice(at), h('span.spark', { role: 'img', 'aria-label': 'Made by the app' }, icon('spark')))];
}
/** The same in words, where one's open. */
export const madeBy = (w) => (w.own ? 'Made by you' : h('span.made', icon('spark'), 'Made by the app'));

/** Every workout, as rows to choose from. pick(w) runs once the sheet has closed. */
export function everyRows(st, close, pick, { end = null } = {}) {
  const all = M.everyWorkout(st, todayFn());
  return all.map((w, i) => {
    const mine = st.mine.includes(w);
    return h('button.swap-row', { type: 'button', onclick: () => { close(); pick(w); } }, bodyFig(sessionLevels(st, w), '.small-fig'),
      h('span.grow', h('b', named(w)), h('span.small.muted', `${mine ? '' : i ? 'In your plan · ' : 'Next · '}${sessionMinutes(w)} min · ${lastTime(st, w.id)}`)), end && icon(end));
  });
}

// ---------- Workouts tab ----------

let making = false; // come from Home to make one

/** From Home: to My workouts in the Workouts tab, with a new one open. */
export function toCreate(ctx) {
  making = true;
  ctx.navigate('plan/mine');
}

/** One in the plan that the app made has its own editor, with muscles to tap. Everything else opens on its answers. */
export const editAny = (id, card = null) => { const st = store.get(); (M.inPlan(st, id) && !R.isTheirs(find(id)) ? editDay : editMine)(id, card ? { card } : {}); };

export function mineSection(st) {
  const all = M.everyWorkout(st, todayFn());
  const el = h('div.stack',
    h('p.small.muted', !all.length ? 'Make a workout and it\'s kept here. Do it any day, or add it to your plan.'
      : all.every((w) => w.own) ? 'Do any of them, any day. Tap one to change it.' : ['Do any of them, any day. ', h('span.spark', icon('spark')), ' means the app made it.']),
    all.length ? h('div.days', all.map((w) => h('section.card.day', { 'aria-label': w.name }, h('button.day-head', { type: 'button', onclick: () => editAny(w.id) }, bodyFig(sessionLevels(st, w), '.small-fig'),
      h('span.grow', h('b.day-title', named(w)), h('span.small.muted.dot-list', st.mine.includes(w) ? null : h('span', 'In your plan'), h('span', `${sessionMinutes(w)} min`), h('span', lastTime(st, w.id).replace(/^./, (c) => c.toUpperCase())))), icon('chev_r', '.go'))))) : null,
    h('button.btn.primary.block', { type: 'button', onclick: () => editMine() }, icon('plus'), 'Create workout'));
  if (making) { making = false; setTimeout(() => editMine()); }
  return el;
}

// ---------- In and out of the plan ----------

/** One of theirs takes turns in the plan. */
export function addToPlan(id, before = snap()) {
  store.commit((s) => { Object.assign(s, M.joinPlan(s, id, now(), { library: library(s) })); s.onboarded = true; });
  toast(`${find(id).name} is in your plan`, undo(before));
}

/** At the end of a workout: into the plan or out of it, and deleting it. card: the one tapped, when it's there more than once. close() shuts it without saying it's saved. */
export function keepOrGo(id, card, close) {
  const st = store.get();
  const w = find(id);
  const planned = M.inPlan(st, id);
  const one = planned && card && cardsOf(st.routine).filter((c) => c.day === id).length > 1;
  const run = (fn, said) => { const before = snap(); close(); store.commit((s) => { if (planned) dropNext(s, id); fn(s); }); toast(said, undo(before)); };
  const out = () => (one ? run((s) => { s.routine = arrange(s, cardsNow(s, todayFn()).filter((c) => c.id !== card), now()); }, `${w.name} comes round once less`)
    : run((s) => { Object.assign(s, M.leavePlan(s, id, now())); }, `${w.name} is out of your plan. It's still in My workouts.`));
  const drop = async () => {
    if (planned && !await confirmSheet(`Delete ${w.name}?`, 'It\'s in your plan, so it comes out of that too.', { ok: 'Delete', danger: true })) return;
    run((s) => { Object.assign(s, M.dropWorkout(s, id, now())); }, `${w.name} deleted`);
  };
  return h('div.stack.tight',
    planned ? h('button.btn.block', { type: 'button', onclick: out }, icon('minus'), one ? 'Take this one out of my plan' : 'Take out of my plan')
      : h('button.btn.block', { type: 'button', onclick: () => { const before = snap(); close(); addToPlan(id, before); } }, icon('plus'), 'Add to my plan'),
    h('button.link-btn.bad', { type: 'button', onclick: drop }, 'Delete this workout'));
}

/** Why the app suggests it. */
function whyText(st, why) {
  const parts = lower(listed(muscleGroups(why.muscles).map(lower)));
  if (why.type === 'goal') return `Your ${lower(exName(st, why.goal.exId))} goal isn't in your plan yet${why.muscles.length ? `, and you're short of ${parts}` : ''}.`;
  if (why.type === 'short') return `Your plan is short of ${parts}.`;
  return why.type === 'start' ? 'A good one to start your plan with.' : `Your plan covers the main muscles already. This is extra work for ${parts}.`;
}

/** One more workout for the plan, with why. Nothing's kept until it's added. */
export function suggestOne() {
  const st = store.get();
  let turn = 0;
  const body = h('div');
  const close = sheet('A workout for your plan', body);
  const draw = () => {
    const { day, why } = suggestWorkout({ ...coachArgs(st, todayFn()), known: M.knownIds(st.workouts), profileId: st.profiles[0].id, minutes: 45 }, turn);
    body.replaceChildren(h('div.stack',
      h('div.quick-top', bodyFig(sessionLevels(st, day), '.mid', 'Muscles worked'), h('div', h('b', day.name), h('div.muted', aboutTime(day)), h('div.small.muted', madeBy(day)))),
      h('p', { role: 'status' }, whyText(st, why)), exList(st, day, day.exercises),
      h('div.sheet-foot', h('div.row.nowrap', h('button.btn.big', { type: 'button', onclick: () => { turn++; draw(); body.closest('.sheet-body')?.scrollTo(0, 0); } }, 'Another idea'),
        h('button.btn.primary.big.grow', { type: 'button', disabled: !day.exercises.length, onclick: () => {
          const before = snap();
          close();
          store.commit((s) => { s.mine = [...s.mine, clone(day)]; }, { silent: true });
          addToPlan(day.id, before);
        } }, 'Add to my plan')))));
  };
  draw();
}

/** What's in one: each exercise with its sets, reps and today's weight. */
function exList(st, w, exercises, deload = false) {
  const labels = supersetLabels(exercises);
  return h('div', exercises.map((e, i) => h('div.ex-line.tall', howBtn(st, e.exId),
    h('span.grow', h('div.ex-name', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' } }, labels[i]) : null, exName(st, e.exId)), h('div.small.muted.num', [`${e.sets} × ${rangeText(e)}`, weightNow(st, w, e, deload), `rest ${e.restSec}s`].filter(Boolean).join(' · ')), goalLine(st, e.exId)))));
}

/** What each choice of weight means. */
const HEFTS = {
  heavy: ['Heavy', '4 to 10 reps. Long rests.'],
  medium: ['Medium', '8 to 12 reps. Normal rests.'],
  light: ['Light', '12 to 20 reps. Short rests.'],
};
const WITH = { barbell: 'Barbell', dumbbell: 'Dumbbells', kettlebell: 'Kettlebells', cable: 'Cables', machine: 'Machines', bands: 'Bands' };

/** What filling one goes by: the plan's settings, and everything done before. */
const buildCtx = (st) => ({ ...planCtx(st), known: M.knownIds(st.workouts) });
/** '50 kg': what an exercise would open with today, from what's been done before. Nothing the first time, or without a weight. */
function weightNow(st, w, e, deload = false) {
  const ex = exById(st, e.exId);
  const profile = M.placeFor(w, st.profiles);
  if (!ex || !usesWeight(ex, profile.equipment)) return null;
  const next = nextFor(st, ex, e, { today: todayFn(), profile, deload });
  return next?.kg ? loadText(next.kg, ex, st.settings.units) : null;
}
const firstTimes = (st, w, exercises) => exercises.filter((e) => usesWeight(exById(st, e.exId), M.placeFor(w, st.profiles).equipment) && !weightNow(st, w, e)).length;
const firstText = (n) => (n ? `${n === 1 ? 'One is' : `${n} are`} new to you, so set the weight on the first set.` : null);

/** Make one, or change one: a few questions, already answered, then the workout they make. Saved as you go, once there's an exercise in it. done(id) runs when it closes.
 * plan: a new one starts off going in the plan. card: which of its cards was tapped there. */
export function editMine(id = null, { done = null, plan = false, card = null } = {}) {
  const before = snap();
  const st0 = store.get();
  const like = st0.routine?.sessions[0];
  let d = id ? clone(find(id)) : M.newMine({ profileId: like?.profileId || st0.profiles[0].id, minutes: like?.minutes || 45 });
  const start = JSON.stringify(d);
  const isNew = !id;
  let asking = isNew;
  let ask = null; // the answers, until they're used
  let some = false; // choosing which of the equipment to use
  let note = null; // why these muscles, or what there was no time for
  let removed = false;
  let go = false;
  let keep = false; // saved by its button, not just closed
  let join = plan;
  const put = (next) => {
    d = next;
    if (!d.exercises.length) return;
    store.commit((s) => {
      const swap = (xs) => xs.map((x) => (x.id === d.id ? clone(d) : x));
      if (M.inPlan(s, d.id)) { s.routine.sessions = swap(s.routine.sessions); dropNext(s, d.id); }
      else s.mine = s.mine.some((x) => x.id === d.id) ? swap(s.mine) : [...s.mine, clone(d)];
    });
  };
  const body = h('div');
  const setTitle = (t) => { const el = body.closest('.sheet')?.querySelector('.sheet-head h2'); if (el) el.textContent = t; };
  const chip = (label, on, onclick, cls = '') => h('button.chip' + cls, { type: 'button', 'aria-pressed': String(on), onclick }, label);

  // ---------- The questions ----------
  const same = (ms) => ask.w.muscles.length === ms.length && ms.every((m) => ask.w.muscles.includes(m));
  function startAsking() {
    asking = true;
    // Made before the questions were, or by hand: medium unless they say so.
    ask = { w: { ...clone(d), heft: d.heft || 'medium', must: d.must || [] }, what: d.muscles.length ? 'pick' : 'auto' };
    if (READY.some(([, ms]) => same(ms))) ask.what = 'ready';
    some = !!d.kit?.length && !d.kit.includes(M.BARE);
    draw();
  }
  function questions() {
    const st = store.get();
    const { w } = ask;
    const set = (x) => { ask.w = { ...ask.w, ...x }; draw(); };
    const here = st.profiles.find((p) => p.id === w.profileId) || st.profiles[0];
    const has = M.KIT.filter((t) => here.equipment.includes(t));
    const kit = w.kit || [];
    const limit = (xs) => { ask.w = M.kitTo(ask.w, xs, st.profiles); draw(); };
    const flip = (t) => limit(kit.includes(t) ? kit.filter((x) => x !== t) : [...kit, t]);
    const bare = kit.includes(M.BARE);
    // Somewhere without equipment says so already.
    const places = [...st.profiles.map((p) => ({ value: p.id, label: p.name })), ...(st.profiles.every((p) => M.KIT.some((t) => p.equipment.includes(t))) ? [{ value: M.BARE, label: 'No equipment' }] : [])];
    const goTo = (v) => { some = false; ask.w = M.kitTo(v === M.BARE ? ask.w : { ...ask.w, profileId: v }, v === M.BARE ? [v] : [], st.profiles); draw(); };
    const ready = ask.what === 'auto' || w.muscles.length || w.must.length;
    setTitle(isNew && !d.exercises.length ? 'New workout' : 'Change answers');
    return h('div.stack.asks',
      ask_('What do you want to train?', h('div.row.tight-row', chip('Choose for me', ask.what === 'auto', () => { ask.what = 'auto'; draw(); }),
        READY.map(([label, ms]) => chip(label, ask.what === 'ready' && same(ms), () => { ask.what = 'ready'; set({ muscles: ms }); })),
        chip('Pick muscles', ask.what === 'pick', () => { if (ask.what !== 'pick') { ask.what = 'pick'; set({ muscles: d.muscles }); } })),
      ask.what === 'pick' ? h('div.picks', musclePick(w.muscles, (ms) => set({ muscles: ms }))) : null),
      ask_(has.length > 1 && !bare ? h('div.row.between.nowrap', h('h3', 'What have you got?'), h('button.link-btn', { type: 'button', onclick: () => { some = !some; limit([]); } }, some ? 'All of it' : 'Just some of it')) : 'What have you got?',
        places.length > 1 ? segmented({ small: true, label: 'Where', value: bare ? M.BARE : here.id, options: places, onChange: goTo }) : h('p.small.muted', `Everything at ${here.name}`),
        some ? h('div.row.tight-row', { role: 'group', 'aria-label': 'Equipment to use' }, has.map((t) => chip(WITH[t], kit.includes(t), () => flip(t)))) : null),
      ask_('How long have you got?', segmented({ small: true, label: 'Time', value: w.minutes, options: [...new Set([...M.MINUTES, w.minutes])].sort((a, b) => a - b).map((m) => ({ value: m, label: `${m} min` })), onChange: (v) => { ask.w.minutes = v; } })),
      ask_('How heavy?', segmented({ small: true, label: 'How heavy', value: w.heft, options: M.HEAVY.map((k) => ({ value: k, label: HEFTS[k][0] })), onChange: (v) => { ask.w.heft = v; body.querySelector('.heft').textContent = HEFTS[v][1]; } }), h('p.small.muted.heft', { role: 'status' }, HEFTS[w.heft][1])),
      ask_('Anything it must have?', h('div.row.tight-row', w.must.map((x) => h('button.chip.sub', { type: 'button', 'aria-pressed': 'true', 'aria-label': `Take out ${exName(st, x)}`, onclick: () => set({ must: w.must.filter((y) => y !== x) }) }, exName(st, x), icon('close'))),
        h('button.chip', { type: 'button', onclick: () => exercisePicker({ title: 'It must have', profile: M.placeFor(ask.w, st.profiles), onPick: (ex) => { if (!ask.w.must.includes(ex.id)) set({ must: [...ask.w.must, ex.id] }); } }) }, icon('plus'), 'Add an exercise'))),
      d.exercises.length ? null : h('button.link-btn', { type: 'button', onclick: () => { const { must, ...w } = ask.w; d = { ...w, muscles: [], own: true }; asking = false; draw(); } }, 'Choose the exercises myself'),
      h('div.sheet-foot', h('div.row.nowrap', d.exercises.length ? h('button.btn.big.grow', { type: 'button', onclick: () => { asking = false; draw(); } }, 'Cancel') : null,
        h('button.btn.primary.big.grow', { type: 'button', disabled: !ready, onclick: make }, 'Build it'))));
  }
  const ask_ = (q, ...xs) => h('div.stack.tight', q instanceof Node ? q : h('h3', q), ...xs);
  function make() {
    const st = store.get();
    const was = clone(d);
    const auto = ask.what === 'auto' ? M.choose({ goals: st.liftGoals, workouts: st.workouts, library: library(st), today: todayFn(), bare: M.isBare(ask.w, st.profiles) }) : null;
    const w = { ...ask.w, ...(auto ? { muscles: auto.muscles } : {}), shuffle: 0 };
    if (!w.must.length) delete w.must;
    const { day, missing } = M.build(w, buildCtx(st));
    if (!day.exercises.length) { toast('Nothing fits that. Try more equipment.'); return; }
    note = [auto && WHY[auto.why](auto.exId && exName(st, auto.exId).toLowerCase()), missing.length && `No time for ${listed(missing.map((m) => MUSCLE_LABEL[m].toLowerCase()))}.`].filter(Boolean).join(' ') || null;
    asking = false;
    put(day);
    draw();
    body.closest('.sheet')?.querySelector('.sheet-body')?.scrollTo(0, 0);
    if (was.exercises.length) toast('Built again', { action: 'Undo', ms: 7000, onAction: () => { note = null; put(was); draw(); } });
  }

  // ---------- The workout ----------
  const shuffle = () => {
    const was = d;
    const next = M.build({ ...d, shuffle: (d.shuffle || 0) + 1 }, buildCtx(store.get())).day;
    if (!next.exercises.length || JSON.stringify(next.exercises) === JSON.stringify(was.exercises)) { toast('Nothing else fits with this equipment'); return; }
    put(next);
    draw();
    toast('New exercises', { action: 'Undo', ms: 7000, onAction: () => { put(was); draw(); } });
  };
  const time = h('p.small', { role: 'status' });
  const fresh = h('p.small.muted');
  const name = h('input', { type: 'text', maxlength: '40', oninput: () => {
    const v = name.value.trim();
    const { named: _, ...x } = d;
    put(v ? { ...x, name: v, named: true } : { ...x, name: R.newDay({ muscles: d.muscles }).name });
    head();
  } });
  const ok = h('button.btn.primary.big.grow', { type: 'button', onclick: () => { keep = true; close(); } }, isNew ? 'Save' : 'Done');
  const start_ = h('button.btn.big.grow', { type: 'button', onclick: () => { go = keep = true; close(); } }, icon('play'), 'Start now');
  function head() {
    const n = d.exercises.length;
    const m = n ? sessionMinutes(d) : 0;
    time.textContent = n ? `${n} exercise${n > 1 ? 's' : ''} · about ${m} min${m > d.minutes ? `, over your ${d.minutes} min` : ''}` : 'Add the exercises you want. Your weights are filled in.';
    time.className = `small ${n && m > d.minutes ? 'warn' : 'muted'}`;
    const st = store.get();
    fresh.textContent = firstText(firstTimes(st, d, d.exercises)) || '';
    fresh.hidden = !fresh.textContent;
    ok.disabled = !n;
    start_.disabled = !n;
    name.placeholder = d.muscles.length ? d.name : 'Such as Kettlebells';
    setTitle(n && (d.named || !isNew) ? d.name : isNew ? 'New workout' : 'Edit workout');
  }
  function workout() {
    const st = store.get();
    name.value = d.named ? d.name : '';
    const list = exerciseListEditor({ get: () => d.exercises, set: (xs) => put(R.setExercises(d, xs)), profile: M.placeFor(d, st.profiles), goal: d.heft || st.builder.goal, onDraw: head,
      weight: (e) => weightNow(store.get(), d, e), ...(d.heft ? { settings: () => ({ ...store.get().settings, restDefaults: null }) } : {}) });
    const place = st.profiles.find((p) => p.id === d.profileId);
    const kit = d.kit?.includes(M.BARE) ? 'No equipment' : d.kit?.map((t, i) => (i ? WITH[t].toLowerCase() : WITH[t])).join(' and ');
    return h('div.stack',
      h('p.small.muted', madeBy(d)),
      h('button.edit-main.answers', { type: 'button', onclick: startAsking }, h('span.grow', h('b', d.own ? 'Build it for me instead' : 'Your answers'), h('div.small.muted', d.own ? 'Answer a few questions' : [d.muscles.length ? R.newDay({ muscles: d.muscles }).name : null, `${d.minutes} min`, d.heft && HEFTS[d.heft][0], kit || place?.name].filter(Boolean).join(' · '))), icon(d.own ? 'spark' : 'edit', '.go')),
      note ? h('p.small', note) : null,
      field('Name', name),
      h('div.row.between.nowrap', h('h3', 'Exercises'), d.muscles.length && !d.own ? h('button.link-btn.shuffle', { type: 'button', 'aria-label': 'Shuffle the exercises', onclick: shuffle }, icon('shuffle'), 'Shuffle') : null),
      h('div.stack.tight', time, fresh), list,
      isNew ? h('label.check.switch', h('span.grow', 'Add to my plan', h('span.small.muted.block', 'It takes turns with the others')), h('input', { type: 'checkbox', role: 'switch', checked: join, onchange: (e) => { join = e.target.checked; } }))
        : keepOrGo(d.id, card, () => { removed = true; close(); }),
      h('div.sheet-foot', h('div.row.nowrap', isNew && !st.activeWorkout ? start_ : null, ok)));
  }
  const draw = () => {
    const at = body.contains(document.activeElement) ? document.activeElement.textContent : null;
    body.replaceChildren(asking ? questions() : workout());
    if (!asking) head();
    if (at) [...body.querySelectorAll('button')].find((b) => b.textContent === at)?.focus({ preventScroll: true });
  };
  const close = sheet(isNew ? 'New workout' : d.name, body, { onClose: () => {
    // Closing a new one isn't saving it.
    if (isNew && !keep) {
      const left = find(d.id);
      if (!left) return;
      const it = clone(left);
      store.commit((s) => { Object.assign(s, clone(before)); });
      toast(`${it.name} wasn't saved`, { action: 'Save it', ms: 7000, onAction: () => store.commit((s) => { s.mine = [...s.mine, it]; }) });
      return;
    }
    const made = find(d.id);
    const joins = isNew && join && made;
    if (joins) addToPlan(d.id, before);
    if (go && made) { setTimeout(() => startMine(d.id)); return; }
    if (done && made && !removed) setTimeout(() => done(d.id)); // once this sheet has gone
    if (removed || joins || !made || JSON.stringify(made) === start) return;
    toast(isNew ? `${made.name} saved` : 'Workout saved', undo(before));
  } });
  if (asking) startAsking(); else draw();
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
  const as = st.routine?.active ? countsAs(st, s.exercises.map((e) => e.exId)) : null;
  const close = sheet(w.name, h('div.stack',
    h('div.quick-top', bodyFig(sessionLevels(st, s), '.mid', 'Muscles worked'), h('div', h('b', aboutTime(s)), h('div.muted', lastTime(st, id).replace(/^./, (c) => c.toUpperCase())), h('div.small.muted', madeBy(w)))),
    h('div.acts.plain-acts', h('button.act', { type: 'button', onclick: () => { close(); setTimeout(() => editMine(id, { done: lookMine })); } }, icon('edit'), 'Edit')),
    st.routine?.active ? h('p.small.muted', as ? `Counts as ${as.name} in your plan: it trains the same muscles.` : 'Your plan stays as it is.') : null,
    exList(st, w, s.exercises, s.deload),
    firstText(firstTimes(st, w, s.exercises)) ? h('p.small.muted', firstText(firstTimes(st, w, s.exercises))) : null,
    h('div.sheet-foot', h('button.btn.primary.big.block', { type: 'button', disabled: !s.exercises.length, onclick: () => { close(); startMine(id); } }, icon('play'), 'Start workout'))));
}

function startMine(id) {
  const st = store.get();
  startWorkout(null, { quick: ready(st, find(id)) });
}
