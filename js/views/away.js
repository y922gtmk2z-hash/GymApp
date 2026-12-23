// Time away and resting an exercise that hurts: sheets, the "you're away" card and the questions afterwards.
import { h, sheet, toast, field, segmented } from '../ui.js';
import * as store from '../store.js';
import * as Aw from '../away.js';
import { painAlternatives } from '../engine.js';
import { today as todayFn, addDays, daysBetween, fmtDate, weekStart, clone } from '../util.js';
import { exById, exName, exIcon, icon, infoExtras, library, planCtx, prefsOf, profileOf } from './common.js';

const span = (a) => (a.from === a.to ? fmtDate(a.from) : `${fmtDate(a.from)} to ${fmtDate(a.to)}`);

/** Store time away and bring every planned week in line with it. */
function setAway(away) {
  store.commit((s) => {
    s.away = away;
    for (const wk of Object.keys(s.plans)) s.plans[wk] = Aw.applyAway(s.plans[wk], away, (id) => s.workouts.some((w) => w.sessionId === id));
  });
}

/** Mark days away: a holiday, or being ill. `range` edits time away that's already there. */
export function awaySheet(range = null) {
  const today = todayFn();
  const d = range ? { ...range } : { from: today, to: addDays(today, 6) };
  const cur = clone(store.get().away);
  sheet('Going away?', (close) => {
    const from = h('input', { type: 'date', value: d.from, onchange: (e) => { d.from = e.target.value || d.from; if (d.to < d.from) d.to = d.from; draw(); } });
    const to = h('input', { type: 'date', value: d.to, onchange: (e) => { d.to = e.target.value || d.to; if (d.to < d.from) d.from = d.to; draw(); } });
    const note = h('p.small.muted');
    const chips = h('div.row', [['This week', () => addDays(weekStart(d.from), 6)], ['1 week', () => addDays(d.from, 6)], ['2 weeks', () => addDays(d.from, 13)]].map(([label, end]) => h('button.chip', { type: 'button', onclick: () => { d.to = end(); draw(); } }, label)));
    const draw = () => {
      from.value = d.from; to.value = d.to;
      const n = daysBetween(d.from, d.to) + 1;
      note.textContent = `${n} day${n > 1 ? 's' : ''}. Nothing counts as missed and your streak is safe.${n >= 14 ? ' Weights start a little lighter when you\'re back.' : ''}`;
    };
    draw();
    return h('div.stack',
      h('p.muted', 'On holiday, ill, or just need time off? Your plan waits for you.'),
      h('div.grid2.dates', field('First day', from), field('Last day', to)), chips, note,
      h('button.btn.primary.block.big', { type: 'button', onclick: () => {
        close();
        setAway(Aw.addAway(range ? cur.filter((a) => a.from !== range.from) : cur, d.from, d.to));
        toast(`Plan paused, ${span(d)}`, { action: 'Undo', ms: 7000, onAction: () => setAway(cur) });
      } }, 'Pause my plan'),
      range ? h('button.link-btn', { type: 'button', onclick: () => { close(); setAway(cur.filter((a) => a.from !== range.from)); toast('Plan back on'); } }, 'Not going away after all') : null);
  });
}

/** Shown on Home in place of a workout while away. */
export function awayCard(today) {
  const a = Aw.awayOn(store.get().away, today);
  if (!a) return null;
  return h('section.card.hero.rest-day', { 'aria-label': 'Away' },
    h('div.hero-top', h('div.grow', h('div.eyebrow', 'Plan paused'), h('h2.hero-title', a.to === today ? 'Last day away' : `Away until ${fmtDate(a.to, { weekday: true })}`),
      h('p.muted', 'Nothing counts as missed and your streak is safe.')), h('span.hero-ic', icon('moon'))),
    h('div.row.nowrap.even',
      h('button.btn.on-hero', { type: 'button', onclick: () => awaySheet(a) }, 'Change dates'),
      h('button.btn.on-hero', { type: 'button', onclick: () => { const cur = clone(store.get().away); setAway(Aw.endAway(cur, today)); toast('Welcome back', { action: 'Undo', onAction: () => setAway(cur) }); } }, 'I\'m back')));
}

/** On the Plan page: any time away still to come, or a way to add some. */
export function awayRow(today) {
  const next = store.get().away.filter((a) => a.to >= today).sort((a, b) => (a.from < b.from ? -1 : 1))[0];
  return h('button.btn.block', { type: 'button', onclick: () => awaySheet(next || null) }, icon('moon'), next ? `Away ${span(next)}` : 'Going away?');
}

/** After a long gap nobody explained: was that time away? Protects the streak after the fact. */
export function wasAwayBanner(ctx, { today }) {
  const st = ctx.state;
  if (!st.routine?.active || st.activeWorkout) return null;
  const g = Aw.unexplainedGap(st.workouts, st.away, today);
  if (!g || (st.dismissed.wasAway || '') >= g.from) return null;
  const cur = clone(st.away);
  return h('div.banner.info', { role: 'region', 'aria-label': 'Time away' },
    h('strong', 'Been away?'),
    h('span.small', `Nothing logged since ${fmtDate(addDays(g.from, -1))}. Mark it as time away and it won't count against your streak.`),
    h('div.row',
      h('button.btn.small.primary', { type: 'button', onclick: () => { setAway(Aw.addAway(cur, g.from, g.to)); toast('Marked as time away', { action: 'Undo', onAction: () => setAway(cur) }); } }, 'Yes, I was away'),
      h('button.btn.small', { type: 'button', onclick: () => store.commit((s) => { s.dismissed.wasAway = today; }) }, 'No')));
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
      h('div.field', h('span.lab', 'Do this instead'), found.same && alts.length ? h('p.small.muted', 'These are close to the same movement, so they may hurt too.') : null, list),
      twins.length ? h('p.small.warn', `${twins.map((e) => e.name).join(' and ')} in this workout is nearly the same movement. Rest that too if it hurts.`) : null,
      h('p.small.muted', 'Pick something that doesn\'t hurt. If pain is sharp, lasting or getting worse, see a doctor or physio.'),
      h('div.sheet-foot', h('button.btn.primary.block.big', { type: 'button', onclick: () => {
        close();
        const before = clone({ resting: st.resting, plans: st.plans });
        store.commit((s) => {
          s.resting = Aw.restExercise(s.resting, exId, { today: todayFn(), weeks, use });
          for (const wk of Object.keys(s.plans)) s.plans[wk] = Aw.applyResting(s.plans[wk], s.resting, { ...planCtx(s), today: todayFn() });
        });
        if (onSwap) onSwap(use ? exById(store.get(), use) : null);
        toast(use ? `${exName(st, use)} instead for ${weeks} weeks` : `${name} left out for ${weeks} weeks`, onSwap ? {} : { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, before); }) });
      } }, `Rest it for now`)));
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
    for (const p of Object.values(s.plans)) p.sessions = fix(p.sessions, p.goal);
  });
}

/** Time's up: is it ready to come back? */
export function restingBanner(ctx, { today }) {
  const st = ctx.state;
  const r = Aw.activeResting(st.resting).find((x) => x.until <= today);
  if (!r) return null;
  const name = exName(st, r.exId);
  const weeks = Math.max(1, Math.round(daysBetween(r.since, today) / 7));
  return h('div.banner.info', { role: 'region', 'aria-label': 'Resting an exercise' },
    h('strong', `Ready to bring back ${name.toLowerCase()}?`),
    h('span.small', `You've rested it for ${weeks} week${weeks > 1 ? 's' : ''}. If it still hurts, give it longer. It comes back a little lighter.`),
    h('div.row',
      h('button.btn.small.primary', { type: 'button', onclick: () => { endResting(r); toast(`${name} is back in your plan`); } }, 'Bring it back'),
      h('button.btn.small', { type: 'button', onclick: () => store.commit((s) => { s.resting.find((x) => x.exId === r.exId).until = addDays(today, 14); }) }, '2 more weeks'),
      r.use ? h('button.btn.small', { type: 'button', onclick: () => { endResting(r, { keep: true }); toast(`${exName(st, r.use)} stays in your plan`); } }, 'Keep the swap') : null));
}

infoExtras.push((st, exId, close) => {
  const r = Aw.activeResting(st.resting).find((x) => x.exId === exId);
  if (r) return h('button.btn.block', { type: 'button', onclick: () => { close(); endResting(r); toast(`${exName(st, exId)} is back in your plan`); } }, icon('undo'), 'Resting until ', fmtDate(r.until), '. Bring it back');
  return inPlan(st, exId) && !st.activeWorkout ? h('button.link-btn', { type: 'button', onclick: () => { close(); hurtsSheet(exId); } }, 'Does this hurt? Rest it for a while') : null;
});
