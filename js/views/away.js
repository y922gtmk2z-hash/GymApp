// Rest days, time away and resting an exercise that hurts: sheets, the "you're away" card and the questions afterwards.
import { h, sheet, toast, field, segmented } from '../ui.js';
import * as store from '../store.js';
import * as Aw from '../away.js';
import { painAlternatives } from '../engine.js';
import { openSessions } from '../rotation.js';
import { weekLeft } from '../streak.js';
import { today as todayFn, addDays, daysBetween, fmtDate, weekStart, clone } from '../util.js';
import { exById, exName, exIcon, icon, infoExtras, library, prefsOf, profileOf, streakOf } from './common.js';

const span = (a) => (a.from === a.to ? fmtDate(a.from) : `${fmtDate(a.from)} to ${fmtDate(a.to)}`);

const setAway = (away) => store.commit((s) => { s.away = away; });

/** What a rest day leaves of the week, or null when the goal's met or it's too soon to matter. */
export function weekNote(date, away = store.get().away) {
  const st = store.get();
  const today = todayFn();
  const { goal, need, left } = weekLeft({ workouts: st.workouts, goals: st.game.goals, away }, date, today);
  if (need > left) return `That leaves too few days to reach ${goal} this week${weekStart(date) === weekStart(today) && streakOf(st, today).streak ? ', so your streak would end' : ''}.`;
  if (!need || weekStart(date) !== weekStart(today)) return null;
  return `Train ${need === 1 ? 'once more' : need === 2 ? 'twice more' : `on ${need} more days`} by Sunday to reach your ${goal} days.`;
}

/** Rest today or tomorrow. The next workout waits. */
export function takeRest(date) {
  const cur = clone(store.get().away);
  const away = Aw.addAway(cur, date, date);
  const { pick } = store.get().routine || {};
  setAway(away);
  // Resting instead of the one picked for today.
  if (pick && date === todayFn()) store.commit((s) => { delete s.routine.pick; });
  // Today's card says what the week still needs, so the message doesn't.
  toast(date === todayFn() ? 'Rest day today' : ['Rest day tomorrow.', weekNote(date, away)].filter(Boolean).join(' '), { action: 'Undo', ms: 7000, onAction: () => { setAway(cur); if (pick) store.commit((s) => { s.routine.pick = pick; }); } });
}

/** Train on a day that was going to be off. */
export const trainAfterAll = (date) => setAway(Aw.dayOn(store.get().away, date));

/** The first day that could still be a day off: today, unless there's been a workout. */
function firstFree(st, today) {
  let d = st.workouts.some((w) => w.date === today && w.exercises?.length) ? addDays(today, 1) : today;
  while (Aw.isOff(st.away, d)) d = addDays(d, 1);
  return d;
}

/** Days off: one to rest, or longer for a holiday or being ill. `range` edits time off that's already there. */
export function awaySheet(range = null) {
  const today = todayFn();
  const st = store.get();
  const cur = clone(st.away);
  const others = range ? cur.filter((a) => a.from !== range.from) : cur;
  const first = firstFree(st, today);
  const d = range ? { ...range } : { from: first, to: first };
  sheet('Time off', (close) => {
    const from = h('input', { type: 'date', value: d.from, onchange: (e) => { d.from = e.target.value || d.from; if (d.to < d.from) d.to = d.from; draw(); } });
    const to = h('input', { type: 'date', value: d.to, onchange: (e) => { d.to = e.target.value || d.to; if (d.to < d.from) d.from = d.to; draw(); } });
    const note = h('p.small.muted');
    const go = h('button.btn.primary.block.big', { type: 'button', onclick: () => {
      close();
      setAway(Aw.addAway(others, d.from, d.to));
      toast(`${Aw.isRest(d) ? (d.from === d.to ? 'Rest day' : 'Rest days') : 'Plan paused'}, ${span(d)}`, { action: 'Undo', ms: 7000, onAction: () => setAway(cur) });
    } });
    const pick = (a, b) => () => { d.from = a; d.to = b(); draw(); };
    const tomorrow = addDays(today, 1);
    const chips = h('div.row', [['Today', pick(today, () => today)], ['Tomorrow', pick(tomorrow, () => tomorrow)], ['1 week', () => { d.to = addDays(d.from, 6); draw(); }]].map(([label, onclick]) => h('button.chip', { type: 'button', onclick }, label)));
    const draw = () => {
      from.value = d.from; to.value = d.to;
      const n = daysBetween(d.from, d.to) + 1;
      const away = Aw.addAway(others, d.from, d.to);
      const rest = Aw.isRest(d);
      go.textContent = rest ? (n === 1 ? 'Make it a rest day' : 'Make them rest days') : 'Pause my plan';
      // Only weeks mostly away are left out of the streak, so say so.
      let safe = true;
      for (let wk = weekStart(d.from); wk <= d.to; wk = addDays(wk, 7)) if (!Aw.isAwayWeek(away, wk)) safe = false;
      note.textContent = rest ? [`${n} day${n > 1 ? 's' : ''}.`, d.to >= today ? weekNote(d.from, away) : null].filter(Boolean).join(' ')
        : `${n} days. ${safe ? 'Your streak is safe.' : `Weeks with ${Aw.AWAY_WEEK} or more days off don't count towards your streak. The others still do.`}${n >= 14 ? ' Weights start a little lighter when you\'re back.' : ''}`;
    };
    draw();
    return h('div.stack',
      h('p.muted', 'A day to rest, a holiday, or ill? Your next workout waits for you.'),
      chips, h('div.grid2.dates', field('First day', from), field('Last day', to)), note, go,
      range ? h('div.row.even', h('button.btn', { type: 'button', onclick: () => { close(); setAway(others); toast('Plan back on', { action: 'Undo', onAction: () => setAway(cur) }); } }, 'Take it off'),
        h('button.btn', { type: 'button', onclick: () => { close(); awaySheet(); } }, 'Add more')) : null);
  });
}

/** Shown on Home in place of a workout while away. */
export function awayCard(today) {
  const a = Aw.awayOn(store.get().away, today);
  if (!a) return null;
  return h('section.card.hero.rest-day', { 'aria-label': 'Away' },
    h('div.hero-top', h('div.grow', h('div.eyebrow', 'Plan paused'), h('h2.hero-title', a.to === today ? 'Last day away' : `Away until ${fmtDate(a.to, { weekday: true })}`),
      h('p.muted', `Your next workout is waiting${Aw.isAwayWeek(store.get().away, weekStart(today)) ? ', and your streak is safe' : ''}.`)), h('span.hero-ic', icon('moon'))),
    h('div.row.nowrap.even',
      h('button.btn.on-hero', { type: 'button', onclick: () => awaySheet(a) }, 'Change dates'),
      h('button.btn.on-hero', { type: 'button', onclick: () => { const cur = clone(store.get().away); setAway(Aw.endAway(cur, today)); toast('Welcome back', { action: 'Undo', onAction: () => setAway(cur) }); } }, 'I\'m back')));
}

/** The next time off that's booked, today's included. */
export function awayNext(today) {
  // Trained today after all: today's no longer a day off.
  const from = firstFree({ ...store.get(), away: [] }, today);
  return store.get().away.filter((a) => a.to >= from).sort((a, b) => (a.from < b.from ? -1 : 1))[0] || null;
}

export const openAway = (today) => awaySheet(awayNext(today));

/** On the Plan page: time off that's booked. */
export function awayRow(today) {
  const next = awayNext(today);
  return h('button.btn.block', { type: 'button', onclick: () => awaySheet(next) }, icon('moon'), `${Aw.isRest(next) ? 'Rest' : 'Away'} ${span(next)}`);
}

/** After a long gap nobody explained: was that time away? Protects the streak after the fact. */
export function wasAwayInsight(ctx, { today }) {
  const st = ctx.state;
  if (!st.routine?.active || st.activeWorkout) return null;
  const g = Aw.unexplainedGap(st.workouts, st.away, today);
  if (!g || (st.dismissed.wasAway || '') >= g.from) return null;
  const cur = clone(st.away);
  return { key: 'away', tone: 'info', about: 'Time off', title: 'Been away?', text: `Nothing logged since ${fmtDate(addDays(g.from, -1))}. Mark it as time away and it won't count against your streak.`,
    acts: [{ label: 'Yes, I was away', run: () => { setAway(Aw.addAway(cur, g.from, g.to)); toast('Marked as time away', { action: 'Undo', onAction: () => store.commit((s) => { s.away = cur; delete s.dismissed.insight; }) }); } }],
    no: { label: 'No', run: () => store.commit((s) => { s.dismissed.wasAway = today; }), say: 'OK. It won\'t ask again.' } };
}

// ---------- This hurts ----------

/** Swap an exercise out for a few weeks. onSwap(ex) also changes it in the workout that's open (null: takes it out). `used` is what's already in it. */
export function hurtsSheet(exId, { profile = null, onSwap = null, used = null } = {}) {
  const st = store.get();
  const day = st.routine?.sessions.find((d) => d.exercises.some((e) => e.exId === exId));
  const found = painAlternatives(exId, profile || profileOf(st, day?.profileId), library(st), prefsOf(st), used || day?.exercises.map((e) => e.exId) || []);
  const alts = found.list.slice(0, 5);
  let use = found.same ? null : alts[0].id;
  let weeks = 2;
  const name = exName(st, exId);
  // Its near-twin in the same workout could hurt just as much.
  const me = exById(st, exId);
  const twins = (used || day?.exercises.map((e) => e.exId) || []).map((id) => exById(st, id)).filter((e) => e && e.id !== exId && e.primary === me?.primary && e.pattern === me?.pattern);
  sheet(`Rest ${name.toLowerCase()}`, (close) => {
    const list = h('div.stack.tight', { role: 'radiogroup', 'aria-label': 'Do this instead' });
    const option = (id, label, pic) => h('button.option', { type: 'button', role: 'radio', 'aria-checked': String(id === use), onclick: () => { use = id; draw(); list.querySelector('[aria-checked="true"]').focus(); } },
      pic, h('span.grow', h('b', label)), h('span.radio', id === use ? icon('check') : null));
    const draw = () => list.replaceChildren(...alts.map((ex) => option(ex.id, ex.name, exIcon(ex))), option(null, 'Nothing, leave it out', null));
    draw();
    return h('div.stack',
      h('p.muted', `Give it a break and do something else instead. You'll be asked before ${name.toLowerCase()} comes back.`),
      h('div.field', h('span.lab', 'For how long?'), segmented({ label: 'For how long', value: weeks, options: [2, 3, 4].map((n) => ({ value: n, label: `${n} weeks` })), onChange: (v) => { weeks = v; } })),
      h('div.field', h('span.lab', 'Do this instead'), found.same && alts.length && me?.primary !== 'core' ? h('p.small.muted', 'These are close to the same movement, so they may hurt too.') : null, list),
      twins.length ? h('p.small.warn', `${twins.map((e) => e.name).join(' and ')} in this workout is nearly the same movement. Rest that too if it hurts.`) : null,
      h('p.small.muted', 'Pick something that doesn\'t hurt. If pain is sharp, lasting or getting worse, see a doctor or physio.'),
      h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => {
        close();
        const before = clone(st.resting);
        store.commit((s) => { s.resting = Aw.restExercise(s.resting, exId, { today: todayFn(), weeks, use }); });
        if (onSwap) onSwap(use ? exById(store.get(), use) : null);
        toast(use ? `${exName(st, use)} instead for ${weeks} weeks` : `${name} left out for ${weeks} weeks`, onSwap ? {} : { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { s.resting = before; }) });
      } }, 'Rest it for now')));
  });
}

const inPlan = (st, exId) => !!st.routine?.sessions.some((d) => d.exercises.some((e) => e.exId === exId));

/** End a rest: `keep` makes the stand-in permanent. */
function endResting(r, { keep = false } = {}) {
  store.commit((s) => {
    const sub = keep && exById(s, r.use);
    const fix = (xs, goal) => (sub ? Aw.keepSwap(xs, r.exId, sub, goal, s.settings) : Aw.bringBack(xs, r.exId));
    s.resting = keep ? s.resting.filter((x) => x.exId !== r.exId) : s.resting.map((x) => (x.exId === r.exId ? { ...x, back: todayFn() } : x));
    if (s.routine) s.routine.sessions = fix(s.routine.sessions, s.builder.goal);
    s.mine = fix(s.mine, s.builder.goal);
    // The one that's next may have been changed by hand, so it isn't made afresh from the plan.
    const p = s.plans[weekStart(todayFn())];
    const open = openSessions(p, s.workouts);
    if (p) p.sessions = p.sessions.map((x) => (open.includes(x) ? fix([x], p.goal)[0] : x));
  });
}

/** Time's up: is it ready to come back? */
export function restingInsight(ctx, { today }) {
  const st = ctx.state;
  const r = Aw.activeResting(st.resting).find((x) => x.until <= today);
  if (!r) return null;
  const name = exName(st, r.exId);
  const weeks = Math.max(1, Math.round(daysBetween(r.since, today) / 7));
  return { key: 'resting', tone: 'info', about: 'Recovery', title: `Bring back ${name.toLowerCase()}?`,
    text: `Rested for ${weeks} week${weeks > 1 ? 's' : ''}. It comes back a little lighter. If it still hurts, give it longer.`,
    acts: [{ label: 'Bring it back', run: () => { endResting(r); toast(`${name} is back in your plan`); } },
      ...(r.use ? [{ label: `Keep ${exName(st, r.use).toLowerCase()} instead`, run: () => { endResting(r, { keep: true }); toast(`${exName(st, r.use)} stays in your plan`); } }] : [])],
    no: { label: '2 more weeks', run: () => store.commit((s) => { s.resting.find((x) => x.exId === r.exId).until = addDays(today, 14); }), say: 'You\'ll be asked again in 2 weeks' } };
}

infoExtras.push((st, exId, close) => {
  const r = Aw.activeResting(st.resting).find((x) => x.exId === exId);
  if (r) return h('button.btn.block', { type: 'button', onclick: () => { close(); endResting(r); toast(`${exName(st, exId)} is back in your plan`); } }, icon('undo'), 'Resting until ', fmtDate(r.until), '. Bring it back');
  return inPlan(st, exId) && !st.activeWorkout ? h('button.link-btn', { type: 'button', onclick: () => { close(); hurtsSheet(exId); } }, 'Does this hurt? Rest it for a while') : null;
});
