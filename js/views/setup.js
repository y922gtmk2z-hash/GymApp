// Setting up the plan in three steps, and changing one of its workouts.
import { h, sheet, segmented, field, toast, chipScroll } from '../ui.js';
import * as store from '../store.js';
import * as R from '../routine.js';
import * as I from '../ideas.js';
import { arrange, cardsNow, newPlan } from '../rotation.js';
import { madeWell } from '../balance.js';
import { cardsOf, mostDays, newCard } from '../schedule.js';
import { goalFor, setGoal } from '../streak.js';
import { today as todayFn, daysBetween, weekStart, clone, lower } from '../util.js';
import { bodyFig, exById, exName, goalLine, howBtn, icon, library, planCtx, profileOf, sessionMinutes } from './common.js';
import { exerciseListEditor, musclePick } from './edit.js';
import { aboutNow, saveAbout, sizeFields, whoField } from './about.js';
import { addToPlan, editMine, everyRows, keepOrGo, madeBy, suggestOne } from './mine.js';
import { DEFAULT_REST, HEAVY_REST, SHORT_REST } from '../schema.js';

const MINUTES = [30, 45, 60, 90];
/** How workouts are built: sets, reps and rests. Not a goal: those are numbers with a date, in goals.js. */
export const STYLES = [['muscle', 'Build muscle', 'Moderate weights, 6–15 reps', 'dumbbell'], ['strength', 'Get stronger', 'Heavier weights, 3–10 reps', 'trophy'], ['general', 'General fitness', 'Lighter weights, 8–15 reps', 'heart']];

const levels = (muscles) => Object.fromEntries(muscles.map((m) => [m, 3]));

// ---------- First setup ----------

/** Three quick steps, then the plan is ready, and Plan shows it. `first`: also asks for a name. */
export function setupWizard({ first = false, from = null } = {}) {
  const st = store.get();
  const like = st.routine?.sessions[0];
  const d = from || { step: 0, name: st.user.name || '', goal: st.builder.goal && st.onboarded ? st.builder.goal : 'general', n: st.game.goals.length ? goalFor(st.game.goals, weekStart(todayFn())) : 3, minutes: like?.minutes || 60,
    where: like?.profileId || st.profiles[0].id,
    // Someone who's already training keeps their rests until they pick others.
    about: aboutNow(st),
    rest: { ...(st.routine || st.workouts.length ? st.settings.restDefaults : DEFAULT_REST) }, k: null, tpl: null, muscles: [] };
  // How often and how many are separate: three workouts can fill six days. Until one's chosen, a few cover everything.
  const count = () => d.k || (d.n > 4 ? 3 : d.n);
  let finished = false;
  const body = h('div');
  const chips = (opts, isOn, onTap, cls = 'div.row') => h(cls, opts.map(([v, label]) => h('button.chip', { type: 'button', 'aria-pressed': String(isOn(v)), onclick: () => { onTap(v); draw(); } }, label)));
  const applyTpl = (t) => { d.tpl = t.id; d.muscles = clone(t.days); };
  const days = () => Array.from({ length: count() }, (_, i) => ({ muscles: d.muscles[i] || [] }));

  const short = { compound: SHORT_REST, isolation: SHORT_REST };
  const sameRest = (a, b) => a.compound === b.compound && a.isolation === b.isolation;
  const own = d.rest;
  const restName = (r) => (r.compound === r.isolation ? `${r.compound} sec` : `${Math.min(r.compound, r.isolation)}–${Math.max(r.compound, r.isolation)} sec`);
  /** What suits the training style: heavy sets need longer. */
  const usual = () => (d.goal === 'strength' ? HEAVY_REST : DEFAULT_REST);
  /** The usual rests, 30 seconds, or what someone already has. */
  const rests = () => [usual(), short, ...([usual(), short].some((r) => sameRest(r, own)) ? [] : [own])];
  const restSays = () => (sameRest(d.rest, HEAVY_REST) ? 'Three minutes after big lifts and 90 seconds after small ones. Heavy sets need it.'
    : sameRest(d.rest, DEFAULT_REST) ? `${d.rest.compound} seconds after big lifts, ${d.rest.isolation} after small ones, so you can lift more on each set.`
    : sameRest(d.rest, short) ? 'More sets in the same time. Later sets get harder, so expect fewer reps on them.' : 'The rests you have now.');

  const steps = [
    { title: 'How do you want to train?', valid: () => true, draw: () => [
      h('div.stack.tight', { role: 'radiogroup', 'aria-label': 'Training style' }, STYLES.map(([v, t, sub, ic]) => h('button.option', { type: 'button', role: 'radio', 'aria-checked': String(d.goal === v), onclick: () => { const was = usual(); d.goal = v; if (sameRest(d.rest, was)) d.rest = { ...usual() }; draw(); } },
        h('span.option-ic', icon(ic)), h('span.grow', h('b', t), h('small', sub)), h('span.radio', d.goal === v ? icon('check') : null)))),
      first ? field('Your name (optional)', h('input', { type: 'text', value: d.name, autocomplete: 'given-name', oninput: (e) => { d.name = e.target.value; } })) : null,
      // Folded away, so Next stays on the screen.
      !first ? null : d.more ? h('div.stack.tight', whoField(d.about), sizeFields(d.about, st.settings.units, { weight: true }), h('p.small.muted', 'For your strength level and calories. It stays on your phone.'))
        : h('button.link-btn', { type: 'button', onclick: () => { d.more = true; draw(); } }, 'Add your weight and height (optional)')] },
    { title: 'How often can you train?', valid: () => true, draw: () => [
      h('div.stack.tight', h('h3', 'Days a week'), chips([1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]), (n) => d.n === n, (n) => { d.n = n; }, 'div.day-chips'),
        h('p.small.muted', 'Any days you like. Your workouts take turns, so a day off never means missing one.')),
      h('div.stack.tight', h('h3', 'Time per workout'), chips(MINUTES.map((m) => [m, `${m} min`]), (m) => d.minutes === m, (m) => { d.minutes = m; }, 'div.chip-grid.four')),
      h('div.stack.tight', h('h3', 'Where'), chips(st.profiles.map((p) => [p.id, p.name]), (v) => d.where === v, (v) => { d.where = v; })),
      h('div.stack.tight', h('h3', 'Rest between sets'), chips(rests().map((r) => [r, restName(r)]), (r) => sameRest(d.rest, r), (r) => { d.rest = r; }, 'div.chip-grid.two'), h('p.small.muted', restSays()))] },
    { title: 'What do you want to train?', valid: () => days().every((x) => x.muscles.length), draw: () => {
      const ts = R.templates(count());
      const gap = R.balance(days());
      if (d.muscles.length !== count()) applyTpl(ts[0]);
      return [
        h('div.stack.tight', h('h3', 'Different workouts'), chips([1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]), (n) => count() === n, (n) => { d.k = n; }, 'div.day-chips'),
          h('p.small.muted', count() > 1 ? 'They take turns, then a rest day. You can move and add rest days after.' : 'The same one every time.')),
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
    const before = clone({ routine: now.routine, mine: now.mine, game: now.game, goal: now.builder.goal, onboarded: now.onboarded, settings: now.settings, plans: now.plans });
    const settings = { ...now.settings, restDefaults: { ...d.rest } };
    const sessions = R.fillAll(days().map((x) => R.newDay({ muscles: x.muscles, minutes: d.minutes, profileId: d.where })), { ...planCtx(now, d.goal), settings });
    const own = clone((now.routine?.sessions || []).filter(R.isTheirs));
    finished = true;
    close();
    store.commit((s) => {
      for (const type of Object.keys(d.rest)) if (s.settings.restDefaults[type] !== d.rest[type]) Object.assign(s, R.setRest(s, d.rest[type], { type }));
      // Ones made to order aren't lost with the old plan.
      s.mine = [...s.mine, ...own];
      s.routine = newPlan(s, sessions, { date: todayFn(), at: Date.now() });
      s.builder.goal = d.goal;
      s.game.goals = setGoal(s.game.goals, weekStart(todayFn()), Math.min(d.n, mostDays(count(), count() > 1 ? 1 : 0)));
      s.routine = clone(madeWell(s.routine, { ...planCtx(s, d.goal), st: s, today: todayFn() }));
      if (first) saveAbout(s, d.about);
      if (d.name.trim()) s.user.name = d.name.trim();
      s.onboarded = true;
    });
    location.hash = '#/plan';
    toast(own.length ? `Your plan is ready. ${own.length > 1 ? 'The ones' : 'The one'} you added ${own.length > 1 ? 'are' : 'is'} in My workouts.` : 'Your plan is ready', before.routine ? { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.routine = before.routine; s.mine = before.mine; s.game = before.game; s.builder.goal = before.goal; s.settings = before.settings; s.plans = before.plans; }) } : {});
  };
  draw();
  const close = sheet('Set up my plan', body, { onClose: () => {
    if (!finished && d.step) toast('Setup isn\'t finished', { action: 'Continue', ms: 8000, onAction: () => setupWizard({ first, from: d }) });
  } });
}

// ---------- Changing one workout ----------

/** Change a workout in the plan. Saved as you go, for every time it comes round. card: the one tapped, when it's there more than once. */
export function editDay(id, { card = null } = {}) {
  const start = clone(store.get().routine);
  const goal = store.get().builder.goal;
  const day = () => store.get().routine.sessions.find((d) => d.id === id);
  let d = clone(day());
  const same = JSON.stringify(d);
  let more = false;
  let removed = false;
  let offer = 2; // ideas to show. One that's taken isn't replaced by another
  const seen = [];
  const others = () => store.get().routine.sessions.filter((x) => x.id !== id);
  const ctx = () => planCtx(store.get(), goal);
  const times = () => cardsOf(store.get().routine).filter((c) => c.day === id).length;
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
    const m = sessionMinutes(d);
    time.textContent = n ? `${n} exercise${n > 1 ? 's' : ''} · about ${m} min${m > d.minutes ? `, over your ${d.minutes} min` : ''}` : 'Pick at least one muscle.';
    time.className = `small ${!n || m > d.minutes ? 'warn' : 'muted'}`;
    drawIdeas();
    const title = body.closest('.sheet')?.querySelector('.sheet-head h2');
    if (title) title.textContent = n ? d.name : 'Edit workout';
  };
  const change = (next) => { put(next); draw(); };
  const refill = (p) => { const n = { ...d, ...p }; change(n.tuned ? n : R.fillDay(n, others(), ctx()).day); };
  /** New exercises for the same muscles. What a goal is built on stays. */
  const shuffle = () => {
    const st = store.get();
    const before = d;
    const keep = I.keepIds(st, library(st));
    seen.push(...d.exercises.map((e) => e.exId));
    const { exercises, changed, stuck } = I.shuffleDay(d, others(), ctx(), { keep, seen });
    if (!changed) { toast('Nothing else fits with this equipment'); return; }
    change(R.setExercises(d, exercises));
    const stay = exercises.filter((e) => keep.includes(e.exId)).map((e) => exName(st, e.exId));
    toast(`${changed} new exercise${changed > 1 ? 's' : ''}.${stay.length ? ` ${stay.join(' and ')} stay${stay.length > 1 ? '' : 's'}: you're working on ${stay.length > 1 ? 'them' : 'it'}.` : ''}${stuck ? ` Nothing else fits your equipment for the other${stuck > 1 ? 's' : ''}.` : ''}`, { action: 'Undo', ms: 7000, onAction: () => change(before) });
  };
  /** Other exercises worth a try, with why. Two at most, and none for a while after a no. */
  const ideas = h('div');
  const drawIdeas = () => {
    const st = store.get();
    const today = todayFn();
    const no = st.dismissed[`ideas:${id}`];
    const quiet = no && daysBetween(no, today) < I.IDEAS_QUIET;
    const found = quiet || !d.exercises.length ? [] : I.exerciseIdeas(d, others(), ctx(), { workouts: st.workouts, keep: I.keepIds(st, library(st)), max: offer, turn: Math.floor(daysBetween('2026-01-05', today) / 7) });
    ideas.replaceChildren(...(found.length ? [h('section.stack.tight', { 'aria-label': 'Worth a try' },
      h('div.row.between.nowrap', h('h3', 'Worth a try'), h('button.link-btn', { type: 'button', onclick: () => {
        store.commit((s) => { s.dismissed[`ideas:${id}`] = today; });
        drawIdeas();
        toast(`Hidden for ${I.IDEAS_QUIET / 7} weeks`, { action: 'Undo', onAction: () => { store.commit((s) => { delete s.dismissed[`ideas:${id}`]; }); drawIdeas(); } });
      } }, 'Not now')),
      found.map((x) => h('div.try-row', howBtn(st, x.exId), h('span.grow', h('div.ex-name', exName(st, x.exId)), h('div.small.muted', x.instead ? [h('b', `Instead of ${lower(exName(st, x.instead))}.`), ' '] : null, x.why), goalLine(st, x.exId)),
        h('button.btn.small', { type: 'button', 'aria-label': x.instead ? `Swap ${exName(st, x.instead)} for ${exName(st, x.exId)}` : `Add ${exName(st, x.exId)}`, onclick: () => {
          const before = d;
          const ex = exById(st, x.exId);
          const was = offer;
          offer = found.length - 1;
          change(R.setExercises(d, x.instead ? R.list.swap(d.exercises, d.exercises.findIndex((e) => e.exId === x.instead), ex, goal, st.settings) : I.addTo(d.exercises, ex, { goal, settings: st.settings })));
          toast(x.instead ? `${ex.name} instead of ${lower(exName(st, x.instead))}` : `${ex.name} added`, { action: 'Undo', ms: 7000, onAction: () => { offer = was; change(before); } });
        } }, x.instead ? 'Swap' : 'Add'))))] : []));
  };
  const draw = () => {
    const st = store.get();
    const at = body.contains(document.activeElement) ? document.activeElement.dataset.m : null;
    body.replaceChildren(h('div.stack', h('div.stack.tight', h('p.small.muted', madeBy(d)), time), times() > 1 ? h('p.small.muted', `In your plan ${times() === 2 ? 'twice' : `${times()} times`}. Changes here are for ${times() === 2 ? 'both' : 'all of them'}.`) : null,
      musclePick(d.muscles, (ms) => change(R.setMuscles(d, ms, others(), ctx())), { pictures: true }),
      d.muscles.length ? h('div.row.between.nowrap', h('h3', 'Exercises'), h('button.link-btn.shuffle', { type: 'button', 'aria-label': 'Shuffle the exercises', onclick: shuffle }, icon('shuffle'), 'Shuffle')) : null,
      d.muscles.length ? exerciseListEditor({ get: () => d.exercises, set: (xs) => { const was = d.muscles.join(); put(R.setExercises(d, xs)); if (d.muscles.join() !== was) draw(); }, profile: profileOf(st, d.profileId), goal, onDraw: head }) : null,
      ideas,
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
      keepOrGo(id, card, () => { removed = true; close(); }),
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
export function dropNext(s, dayId) {
  const wk = weekStart(todayFn());
  const p = s.plans[wk];
  if (p) p.sessions = p.sessions.filter((x) => x.dayId !== dayId || !x.edited || x.date || s.activeWorkout?.sessionId === x.id || s.workouts.some((w) => w.sessionId === x.id));
}

const now = () => ({ date: todayFn(), at: Date.now() });
/** Put a card at the end of the schedule, with a way back. */
function addCard(card, said) {
  const before = clone(store.get().routine);
  store.commit((s) => { s.routine = arrange(s, [...cardsNow(s, todayFn()), card], now()); });
  toast(said, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.routine = before; }) });
}

/** Something more for the plan: one the app suggests, a new one, a rest day, or one that's been made. */
export function addSheet() {
  const st = store.get();
  const planned = !!st.routine?.active && st.routine.sessions.length > 0;
  sheet('Add to my plan', (close) => {
    const row = (ic, label, sub, run) => h('button.swap-row', { type: 'button', onclick: () => { close(); run(); } }, h('span.own-ic', icon(ic)), h('span.grow', h('b', label), h('span.small.muted', sub)), icon('chev_r'));
    const mine = everyRows(st, close, (w) => (st.mine.includes(w) ? addToPlan(w.id) : addCard(newCard(w.id), `${w.name} added again. Drag it where you want it.`)), { end: 'plus' });
    return h('div.stack',
      h('div.stack.tight', row('spark', 'Suggest one', planned ? 'Made for what your plan is missing' : 'Made for you', suggestOne), row('edit', 'Create workout', 'Answer a few questions, or pick the exercises', () => editMine(null, { plan: true })),
        planned ? row('moon', 'Rest day', 'Drag it where you want it', () => addCard(newCard(), 'Rest day added. Drag it where you want it.')) : null),
      mine.length ? h('div.stack.tight', h('h3.group', 'One of my workouts'), mine) : null);
  });
}
