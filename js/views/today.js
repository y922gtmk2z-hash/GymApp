// Home, one screen: one insight at most, the next workout, then a line each for what follows, the week and your goal.
// Everything else is a tap away in a sheet. Trends are in Progress.
import { h, sheet, segmented, toast } from '../ui.js';
import { today as todayFn, addDays, fmtDate, weekStart, clone } from '../util.js';
import { MUSCLES, muscleGroups } from '../data.js';
import { setGoal } from '../streak.js';
import { volumeLevels } from '../bodymap.js';
import { quickSheet } from './quick.js';
import { changePlace, editSession, ensurePlan } from './plan.js';
import { setupWizard } from './setup.js';
import { awayCard, takeRest, trainAfterAll, weekNote } from './away.js';
import { isAway } from '../away.js';
import { insightCard, insights, quietToday } from './insight.js';
import { backupLine } from './banners.js';
import { doImport } from './settings.js';
import { workoutFacts, workoutSheet } from './history.js';
import { lastDone, runningSession, lastTrained, openSessions, pickedSince, cardsAfter, daysAhead, restDays, restOn, whereIn } from '../rotation.js';
import { runOf } from '../schedule.js';
import { goalLine as homeGoal } from './goals.js';
import { strengthLine } from './strength.js';
import * as store from '../store.js';
import { liftsUp } from '../steps.js';
import { winOf, winState } from '../win.js';
import { loadText, rangeText } from '../units.js';
import { withSampleData } from '../sample.js';
import { defaults } from '../schema.js';
import { agoText, dayStrip, profileOf, sessionMinutes, streakOf, icon, bodyFig, sessionLevels, muscleText, exById, exName, goalLine, goalTag, howBtn, library, supersetLabels } from './common.js';

const greeting = (hour) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');

export function render(root, ctx) {
  const st = ctx.state;
  const today = todayFn();
  const wk = weekStart(today);
  const plan = ensurePlan();
  const hi = greeting(new Date().getHours());
  ctx.setTitle(st.user.name ? `${hi}, ${st.user.name}` : hi);
  const stack = h('div.stack.home');
  root.append(stack);

  if (!st.onboarded && !Object.keys(st.plans).length && !st.workouts.length) {
    stack.append(welcomeCard(ctx), quickButtons(ctx));
    return;
  }
  const g = streakOf(st, today);

  const away = awayCard(today);
  const todo = plan ? openSessions(plan, st.workouts) : [];
  // The one that's running, what was finished today, or the next in turn. Picking another after finishing one shows that.
  const running = plan && !st.activeWorkout?.editingId ? runningSession(st) : null;
  const last = plan ? lastDone(st) : {};
  const picked = plan && pickedSince(st, today);
  const did = st.workouts.filter((w) => w.date === today).sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
  // Anything lifted today counts, from the plan or not. Cardio alone leaves the next workout up, with a line to say it's done.
  const done = !!plan && !running && !picked && !away && did.some((w) => w.exercises?.length);
  // A rest day is one in the plan, or chosen by hand.
  const tomorrow = addDays(today, 1);
  const restNow = plan ? restOn(st, today, today) : null;
  const restNext = plan ? restOn(st, tomorrow, today) : null;
  const rest = !!restNow && !running && !away && !picked;
  const main = running || (away || rest || done ? null : todo[0]);
  const insight = findInsight(ctx, { today, wk, away });
  if (insight) stack.append(insightCard(insight, today));
  if (!plan) {
    stack.append(h('div.card.hero', h('h2', 'Set up your plan'), h('p.muted', 'Choose how often you train and what to work on. It takes about a minute.'),
      h('button.btn.primary.block.big', { type: 'button', onclick: () => setupWizard() }, 'Set up my plan')));
  } else stack.append(main ? sessionCard(ctx, main, { last, today }) : away || (rest ? restCard(ctx, todo.filter((s) => last[s.dayId]?.date !== today), last, today, restNow === 'chosen') : doneCard(ctx, did)));

  const backup = away || st.activeWorkout ? null : backupLine(ctx, today);
  if (backup) stack.append(backupRow(backup));

  const goal = homeGoal(st, today);
  // What's been done today isn't offered again until tomorrow.
  const then = todo.filter((s) => s !== main && s.id !== st.activeWorkout?.sessionId && last[s.dayId]?.date !== today);
  let ahead = null;
  if (done && !st.activeWorkout) {
    const next = todo[0]; // the same one again only when that's what the plan says
    const off = isAway(st.away, tomorrow) ? 'away' : restNext;
    // The next workout is named once: on its button, or in the line about tomorrow when it has none.
    const shown = next === then[0];
    stack.append(againRow(ctx, then[0], shown && !off ? 'Tomorrow' : 'Next in your plan'));
    ahead = next ? tomorrowRow(next, off, tomorrow, shown) : null;
  }
  // What follows, with the rest day in its place, so it's never a surprise.
  // Without an insight the strip of days has it.
  const names = plan && !done && insight ? followOn(cardsAfter(st, today, main?.dayId || null), todo) : [];
  const strength = strengthLine(st, today, { small: !!insight });
  const three = !!(insight && goal && strength);
  const lines = [
    ahead,
    did.length && !done ? line('check', [h('span.muted', 'Done today: '), did.map((w) => w.name).join(' · ')], { onclick: () => didSheet(ctx, did), tone: 'did' }) : null,
    // A backup to do takes this line's room, or the last one's, so Home stays one screen. Both are in the other tabs.
    names.length && !done && !backup ? line('plan', [h('span.muted', away || rest ? 'Next: ' : 'Then: '), names.slice(0, 2).join(' · ')], { onclick: () => ctx.navigate('plan') }) : null,
    // On a rest day, Train anyway has all of these.
    done || rest ? null : h('div.home-split', line('swap', 'Something else', { onclick: () => elseSheet(ctx, then, last, today, { canRest: !!plan && !away && !running && !st.activeWorkout }) }), st.activeWorkout ? null : line('bolt', 'Quick workout', { onclick: () => quickSheet() })),
    insight ? h('div.home-split', { class: three ? 'three' : '' }, weekLine(ctx, g, today, three, () => dayCells(ctx, today, plan, main?.dayId || null)), goal ? line('target', [h('span.clip', h('span.muted', 'Goal: '), goal.target), h('span.small.muted.clip', goal.name)], { onclick: goal.open, label: goal.label, tone: 'two' }) : null, strength)
      : goal ? line('target', [h('span.clip', h('span.muted', 'Goal: '), goal.name), h('span.small.num', h('span.muted', `${goal.path} · `), h('span', { class: goal.tone || 'muted' }, goal.state))], { onclick: goal.open, label: goal.label, tone: 'two' }) : null,
    insight || backup ? null : strength].filter(Boolean);
  if (lines.length) stack.append(h('div.home-lines', lines));
  // The strip of days makes way for an insight, so Home stays one screen.
  if (!insight) stack.append(weekCard(ctx, g, today, plan, main?.dayId || null));
}

// ---------- Home cards ----------

/** One line of Home: what it says, and a tap for the rest. */
const line = (ic, text, { onclick, end = null, label = null, tone = '' }) => h('button.home-line', { type: 'button', class: tone, 'aria-label': label, onclick }, icon(ic), h('span.grow', text), end, icon('chev_r', '.go'));

const weekText = (g) => (g.week.away ? 'Week paused' : g.week.hit ? `Weekly goal met: ${g.week.days} of ${g.week.goal} days` : `${g.week.days} of ${g.week.goal} days this week`);

/** The names of what follows. Rest days in a row are said once. */
function followOn(cards, todo) {
  const out = [];
  for (let i = 0; i < cards.length; i++) {
    let n = 0;
    while (cards[i + n]?.rest) n++;
    if (n) { out.push(n > 1 ? `${n} rest days` : 'Rest day'); i += n - 1; } else out.push(todo.find((s) => s.dayId === cards[i].day)?.name || store.get().routine.sessions.find((d) => d.id === cards[i].day)?.name);
  }
  return out;
}

/** The plan has a rest day today, or someone chose one. Never a block, and it stays a rest day until something's started. */
function restCard(ctx, todo, last, today, chosen) {
  const { sessions } = ctx.state.routine;
  return h('section.card.hero.rest-day', { 'aria-label': 'Rest day' },
    h('div.hero-top', h('div.grow', h('div.eyebrow', 'Rest day'), h('h2.hero-title', chosen ? 'Enjoy the day off' : 'Time to recover'), h('p.muted', chosen ? weekNote(today) || 'Your plan carries on where you left off.' : 'It\'s in your plan. Your next workout waits.')), h('span.hero-ic', icon('moon'))),
    h('div.hero-list', sessions.map((d) => h('div', h('span.clip', d.name), h('span.muted', last[d.id] ? agoText(last[d.id].date, today) : '')))),
    ctx.state.activeWorkout ? null : h('button.btn.on-hero.block', { type: 'button', onclick: () => trainSheet(ctx, todo, last, today) }, 'Train anyway'));
}

/** Training on a rest day: any workout in the plan, next one first, a quick one, or cardio. Only looking changes nothing. */
function trainSheet(ctx, todo, last, today) {
  sheet('Train anyway', (close) => h('div.stack',
    h('p.small.muted', 'Take a look at any of them. It stays a rest day until you start one.'),
    todo.length ? h('div.stack.tight', h('h3.group', 'From your plan'), todo.map((s, i) => sessionRow(ctx.state, s, last, today, { next: !i, onclick: () => { close(); lookSheet(ctx, s.id, i ? 'From your plan' : undefined); } }))) : null,
    otherWays(ctx, close)));
}

/** Everything done today, whether or not it was in the plan. */
function doneCard(ctx, did) {
  const st = ctx.state;
  const lifts = did.filter((w) => w.exercises?.length);
  const all = { exercises: lifts.flatMap((w) => w.exercises) };
  const one = did.length === 1 ? did[0] : null;
  const title = one ? one.name : `${did.length} workouts`;
  const up = lifts.reduce((a, w) => a + liftsUp(st, w, library(st)).up, 0);
  return h('section.card.hero.is-done', { 'aria-label': `Done today: ${did.map((w) => w.name).join(', ')}` },
    h('div.hero-top',
      h('div.grow', h('div.eyebrow', h('span.done-tag', icon('check'), 'Done today')), h('h2.hero-title', title),
        one ? h('div.facts.num', workoutFacts(st, one).slice(0, 2).join(' · ')) : null,
        up ? h('div.small.up-line', icon('arrow_u'), `${up} lift${up > 1 ? 's' : ''} up on last time`) : null),
      bodyFig(sessionLevels(st, all), '.hero-fig', 'Muscles worked')),
    one ? null : h('div.did-rows', did.map((w) => didRow(ctx, w))),
    one ? h('div.acts.plain-acts', h('button.act', { type: 'button', 'aria-label': `See ${one.name}`, onclick: () => workoutSheet(ctx, one.id) }, icon('list'), 'Details')) : null);
}

const didRow = (ctx, w) => h('button.did-row', { type: 'button', onclick: () => workoutSheet(ctx, w.id) }, h('b.grow.clip', w.name), h('span.num.muted', workoutFacts(ctx.state, w).slice(0, 2).join(' · ')), icon('chev_r', '.go'));

/** What's been done today, when the main card is about something else. */
function didSheet(ctx, did) {
  if (did.length === 1) { workoutSheet(ctx, did[0].id); return; }
  sheet('Done today', h('div.did-rows', did.map((w) => didRow(ctx, w))));
}

/** After finishing: what tomorrow holds, and a way to rest instead. rest: 'chosen' | 'due' | 'away' | null. shown: the button above already names the next workout. */
function tomorrowRow(next, rest, date, shown) {
  const [text, then] = rest === 'away' ? ['Time off'] : rest ? ['Rest day', shown ? null : `Then ${next.name}`] : [shown ? null : next.name];
  return h('div.home-line.tomorrow', icon(rest || shown ? 'moon' : 'plan'), h('span.grow', text ? [h('span.muted', 'Tomorrow: '), text] : 'Need a break?', then ? h('span.small.muted.block', then) : null),
    rest === 'chosen' ? h('button.btn.small', { type: 'button', onclick: () => trainAfterAll(date) }, 'Train instead') : rest ? null : h('button.btn.small', { type: 'button', onclick: () => takeRest(date) }, 'Rest tomorrow'));
}

/** What's in a workout, before deciding to do it, and the same ways to change it as on Home. Only its button starts it. */
function lookSheet(ctx, id, where = 'Next in your plan') {
  const find = () => openSessions(ensurePlan(), store.get().workouts).find((x) => x.id === id);
  const body = h('div.stack');
  const close = sheet(find().name, body);
  const draw = () => {
    const s = find();
    const st = store.get();
    const labels = supersetLabels(s.exercises);
    const acts = sessionActs(ctx, s, { before: close, moved: () => { draw(); body.querySelector('.act:last-child')?.focus(); }, edited: () => lookSheet(ctx, id, where) });
    body.replaceChildren(h('div.quick-top', bodyFig(sessionLevels(st, s), '.mid', 'Muscles worked'),
      h('div', h('b', where), h('div.muted', `About ${sessionMinutes(s)} min`), h('div.muted', `${s.exercises.length} exercise${s.exercises.length > 1 ? 's' : ''} · ${s.exercises.reduce((a, e) => a + e.sets, 0)} sets`))),
    h('div.acts.plain-acts', acts),
    h('div', s.exercises.map((e, i) => h('div.ex-line.tall', howBtn(st, e.exId),
      h('span.grow', h('div.ex-name', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' } }, labels[i]) : null, exName(st, e.exId)), h('div.small.muted.num', `${e.sets} × ${rangeText(e)} · rest ${e.restSec}s`), goalLine(st, e.exId))))),
    h('div.sheet-foot', h('button.btn.primary.big.block', { type: 'button', onclick: () => { close(); ctx.startWorkout(id); } }, icon('play'), 'Start workout')));
  };
  draw();
}

/** After finishing, the two ways to do more: the next workout in the plan, or a quick one. Both open first: neither starts on one tap. */
function againRow(ctx, s, when) {
  return h('div.quick-row.again',
    s ? h('button.quick-btn', { type: 'button', 'aria-label': `${when}: ${s.name}`, onclick: () => lookSheet(ctx, s.id) }, icon('plan'), h('span', h('small', when), h('b', s.name))) : null,
    h('button.quick-btn', { type: 'button', onclick: () => quickSheet() }, icon('bolt'), h('b', 'Quick workout')));
}

const BACK = 14; // days to look back on; older ones are in Progress
const AHEAD = 8; // today and a week: further than that, a day missed makes it a wild guess
/** What's coming and what's been done, day by day. Dates ahead are only where the plan leads if every workout's done on its day. */
function dayCells(ctx, today, plan, main) {
  const st = ctx.state;
  const on = (date) => st.workouts.filter((w) => w.date === date);
  const when = (date) => (date === today ? 'Today' : fmtDate(date, { weekday: true }));
  const did = (date) => { const ws = on(date); const w = ws.find((x) => x.exercises?.length) || ws[0]; return { date, kind: 'did', name: w.name, open: () => didSheet(ctx, ws),
    detail: () => dayDetail(st, { exercises: ws.flatMap((x) => x.exercises || []) }, ws.map((x) => x.name).join(' · '), [when(date), ...(ws.length > 1 ? [`${ws.length} workouts`] : workoutFacts(st, w).slice(0, 2))]) }; };
  const first = st.workouts.reduce((a, w) => (w.date < a ? w.date : a), today);
  const past = Array.from({ length: BACK }, (_, i) => addDays(today, i - BACK)).filter((d) => d >= first);
  const rests = plan ? restDays(st, past, today) : [];
  const todo = plan ? openSessions(plan, st.workouts) : [];
  const next = plan ? daysAhead(st, today, AHEAD, main) : Array.from({ length: AHEAD }, (_, i) => ({ date: addDays(today, i), done: !i && on(today).length > 0 }));
  return [...past.map((date) => (on(date).length ? did(date) : { date, kind: isAway(st.away, date) ? 'away' : rests.includes(date) ? 'rest' : '' })),
    ...next.map(({ date, done, day, rest, away }) => {
      if (done) return did(date);
      if (!day) return { date, kind: rest ? 'rest' : away ? 'away' : '' };
      const s = todo.find((x) => x.dayId === day);
      const x = s || st.routine.sessions.find((d) => d.id === day);
      return { date, kind: 'plan', name: x.name, detail: () => dayDetail(st, x, x.name, [when(date), `${sessionMinutes(x)} min`]),
        open: s && !st.activeWorkout ? () => lookSheet(ctx, s.id, date === today ? 'Next in your plan' : `${when(date)}, if you keep to your plan`) : null };
    })];
}

/** What a day holds, in a few lines. */
const dayDetail = (st, s, name, facts) => [s.exercises.length ? bodyFig(sessionLevels(st, s), '.small-fig') : null,
  h('span.grow', h('b', name), h('span.small.muted.num', facts.join(' · ')), s.exercises.length ? h('span.small.day-exs', [...new Set(s.exercises.map((e) => exName(st, e.exId)))].join(', ')) : null)];

/** The days, under how many this week against the goal. Tap the top for the muscles trained and to change the goal, or a day for what's in it. */
function weekCard(ctx, g, today, plan, main) {
  return h('div.card.week-card',
    h('button.week-top', { type: 'button', 'aria-label': `${weekText(g)}.${g.streak ? ` ${g.streak} week streak.` : ''} Weekly goal and muscles trained`, onclick: () => weekGoalSheet(ctx, g, today) }, h('b.grow', weekText(g)), g.streak ? h('span.streak.num', icon('flame'), String(g.streak)) : null, icon('chev_r', '.go')),
    dayStrip(dayCells(ctx, today, plan, main), today));
}

/** The week as half a line, or a third, while there's an insight. Its sheet has the days. */
function weekLine(ctx, g, today, three, days) {
  const text = g.week.away ? 'Week paused' : `${g.week.days} of ${g.week.goal} days`;
  return line('flame', three ? [h('span', text), h('span.small.muted', g.streak ? `${g.streak} week streak` : 'This week')] : text,
    { onclick: () => weekGoalSheet(ctx, g, today, days()), label: `${weekText(g)}. Your days, weekly goal and muscles trained`, tone: `half-week${g.streak ? ' streaky' : ''}${three ? ' two' : ''}` });
}

/** The first thing worth saying. Nothing while away or mid-workout, and nothing new once one's been answered today. */
function findInsight(ctx, { today, wk, away }) {
  const st = ctx.state;
  if (away || st.activeWorkout) return null;
  const quiet = quietToday(st, today);
  for (const f of insights) {
    const x = f(ctx, { today, wk });
    if (x && (!quiet || x.always)) return x;
  }
  return null;
}

function backupRow(b) {
  return h('button.home-line.notice', { type: 'button', onclick: () => {
    const close = sheet(b.title, h('div.stack', h('p.small', b.text), h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); b.save(); } }, 'Export backup'),
      h('button.btn.block', { type: 'button', onclick: () => { close(); b.later(); } }, 'Later')));
  } }, icon('bolt'), h('span.grow', b.title), icon('chev_r', '.go'));
}

/** Ring of training days this week. */
function dayRing(days, goal) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, days / goal);
  return h('div.ring', { class: pct >= 1 ? 'full' : '', html: `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}"/>${days ? `<circle class="v" cx="32" cy="32" r="${r}" stroke-dasharray="${pct * c} ${c}" transform="rotate(-90 32 32)"/>` : ''}</svg><div><b>${days}/${goal}</b><span>days</span></div>` });
}

/** Training days against the weekly goal, what's been trained, and changing the goal. days: the strip, when Home has no room for it. */
function weekGoalSheet(ctx, g, today, days = null) {
  let n = g.week.goal;
  const left = Math.max(0, g.week.goal - g.week.days);
  const [title, msg] = g.week.hit ? ['Weekly goal met', `${g.streak} week${g.streak > 1 ? 's' : ''} in a row${g.best > g.streak ? `. Your best is ${g.best}` : ''}.`] : g.week.away ? ['Week paused', 'Your streak is safe while you\'re away.']
    : [`${left} more day${left > 1 ? 's' : ''} to go`, g.streak ? `Makes it ${g.streak + 1} weeks in a row.` : 'Hit your goal to start a streak.'];
  sheet('Weekly goal', (close) => h('div.stack',
    days ? dayStrip(days.map((d) => ({ ...d, open: d.open && (() => { close(); d.open(); }) })), today) : null,
    h('div.goal-row', dayRing(g.week.days, g.week.goal), h('span.grow', h('b', title), h('span.small.muted', msg))),
    muscleWeek(g),
    h('div.field', h('label', 'Days a week'), segmented({ label: 'Days per week', value: n, options: [1, 2, 3, 4, 5, 6, 7].map((v) => ({ value: v, label: String(v) })), onChange: (v) => { n = v; } }),
      h('small.hint', 'Pick something you can hit most weeks: hitting it keeps your streak, and rest days never break it. Past weeks keep the goal they had.')),
    h('button.btn.primary.block', { type: 'button', onclick: () => { close(); if (n !== g.week.goal) ctx.commit((s) => { s.game = { goals: setGoal(s.game.goals, weekStart(todayFn()), n) }; }); } }, 'Done')));
}

function quickButtons(ctx) {
  return h('div.quick-row',
    h('button.quick-btn.main', { type: 'button', onclick: () => quickSheet() }, icon('bolt'), h('span', h('b', 'Quick workout'), h('small', 'Made for you now'))),
    h('button.quick-btn', { type: 'button', onclick: () => ctx.quickCardio() }, icon('run'), h('span', h('b', 'Log cardio'), h('small', 'Any activity'))));
}

/** What's been trained this week, by muscle. */
function muscleWeek(g) {
  const worked = MUSCLES.filter((m) => g.week.muscles[m]);
  return h('div.muscle-week', bodyFig(volumeLevels(g.week.muscles), '.mid', worked.length ? `Trained this week: ${muscleText(worked, 10)}` : 'Nothing trained yet this week'),
    h('div.stack.tight', h('strong', worked.length ? 'Muscles trained' : 'Your muscle map'), h('div.small.muted', worked.length ? `${muscleText(worked, 10)}.` : 'Fills in as you train this week.')));
}

/** Not enough time today: cut the session down, keep the most important work. */
function shortSheet(ctx, s) {
  const full = sessionMinutes(s);
  sheet('Short on time?', (close) => h('div.stack',
    h('p.muted', `${s.name} takes about ${full} minutes. Pick what you have and it keeps the most important lifts, with shorter rests. Your plan stays the same.`),
    h('div.chip-grid.two', [15, 20, 30, 45].filter((m) => m < full).map((m) => h('button.btn.big', { type: 'button', onclick: () => { close(); ctx.startWorkout(s.id, { minutes: m }); } }, `${m} min`)))));
}

/** A workout to choose: what it trains, how long it takes and when it was last done. */
const sessionRow = (st, s, last, today, { next = false, onclick }) => h('button.swap-row', { type: 'button', onclick }, bodyFig(sessionLevels(st, s), '.small-fig'),
  h('span.grow', h('b', s.name), h('span.small.muted', `${next ? 'Next · ' : ''}${sessionMinutes(s)} min · ${last[s.dayId] ? `done ${agoText(last[s.dayId].date, today)}` : 'not done yet'}`)));

/** What isn't in the plan. */
const otherWays = (ctx, close, ...more) => h('div.quick-row',
  h('button.quick-btn.main', { type: 'button', onclick: () => { close(); quickSheet(); } }, icon('bolt'), h('span', h('b', 'Quick workout'), h('small', 'Made for you now'))),
  h('button.quick-btn', { type: 'button', onclick: () => { close(); ctx.quickCardio(); } }, icon('run'), h('span', h('b', 'Log cardio'), h('small', 'Any activity'))), more);

/** Not this workout: another from the plan, one made on the spot, or cardio. */
function elseSheet(ctx, others, last, today, { canRest = false } = {}) {
  const st = ctx.state;
  sheet('Something else', (close) => {
    const row = (s) => sessionRow(st, s, last, today, { onclick: () => {
      close();
      const { routine } = clone(store.get());
      ctx.commit((x) => { x.routine = { ...x.routine, pick: { day: s.dayId, date: today, at: Date.now() } }; });
      window.scrollTo({ top: 0 });
      toast(`${s.name} is next`, { action: 'Undo', ms: 7000, onAction: () => ctx.commit((x) => { x.routine = routine; }) });
    } });
    return h('div.stack',
      others.length && !st.activeWorkout ? h('div.stack.tight', h('h3.group', 'From your plan'), h('p.small.muted', 'It goes first, and the others keep their turn.'), others.map(row)) : null,
      otherWays(ctx, close, canRest ? h('button.quick-btn.rest-pick', { type: 'button', onclick: () => { close(); takeRest(today); } }, icon('moon'), h('span', h('b', 'Rest today'), h('small', 'Your plan waits'))) : null));
  });
}

/** 'Last trained 6 days ago', or which of its muscles were worked since. */
function trainedLine(st, s, today, last) {
  const t = lastTrained(st, s, today, (id) => exById(st, id)?.primary, last);
  if (!t.date) return 'Not done yet';
  return `${t.muscles ? `${muscleText(t.muscles)} trained` : 'Last trained'} ${agoText(t.date, today)}`;
}

/** Today's win, in place of when it was last trained. Null when there isn't one, or it's been decided. */
function winLine(st, s, today) {
  const w = st.activeWorkout?.sessionId === s.id && !st.activeWorkout.editingId ? st.activeWorkout : null;
  const o = { today, profile: profileOf(st, s.profileId), w };
  const win = winOf(st, w ? w.exercises : s.exercises, library(st), o);
  if (!win || (w && winState(st, w, win, library(st), o).state !== 'open')) return null;
  const name = exName(st, win.exId).toLowerCase();
  const text = win.kind === 'test' ? `show what you've got on ${name}` : win.kind === 'first' ? `your first full ${name}`
    : win.kind === 'new' ? `${loadText(win.to, exById(st, win.exId), st.settings.units)} on ${name} for the first time`
      : win.more ? `${win.need} reps on every set of ${name}` : `${win.toGo} more rep${win.toGo > 1 ? 's' : ''} on ${name}`;
  return h('div.small.win-line', h('b.accent', 'Today\'s win: '), text);
}

/** Edit, Shorten, and somewhere else. In a sheet: `before` closes it, `moved` and `edited` show the change. */
function sessionActs(ctx, s, { resume = false, before = () => {}, moved = () => {}, edited = null } = {}) {
  const st = store.get();
  const act = (ic, label, aria, run) => h('button.act', { type: 'button', 'aria-label': aria, onclick: run }, icon(ic), label);
  return [
    act('edit', 'Edit', 'Edit muscles and exercises', () => { before(); if (resume) ctx.editMuscles(); else editSession(s.id, { startWith: (exId) => ctx.startWorkout(s.id, { first: exId }), after: edited }); }),
    !resume && sessionMinutes(s) > 20 ? act('timer', 'Shorten', 'Short on time? Shorten this workout', () => { before(); shortSheet(ctx, s); }) : null,
    !resume && !s.test && st.profiles.length > 1 ? placeAct(st, s, act, moved) : null,
  ].filter(Boolean);
}

function sessionCard(ctx, s, { last, today }) {
  const st = ctx.state;
  const resume = st.activeWorkout?.sessionId === s.id;
  const muscles = [...new Set(s.exercises.slice().sort((a, b) => b.sets - a.sets).map((e) => e.muscle))];
  // Most names already say what's trained; only spell it out when they don't.
  const named = muscleGroups(muscles).every((m) => s.name.toLowerCase().includes(m.toLowerCase()));
  // Where it is between two rest days, so the next one can be seen coming.
  const run = resume ? null : runOf(whereIn(st, today));
  const turn = run ? `Workout ${run.nth} of ${run.of}` : 'Next up';
  const facts = [`${sessionMinutes(s)} min`, `${s.exercises.length} exercise${s.exercises.length > 1 ? 's' : ''}`, s.test ? 'Test day' : null].filter(Boolean).join(' · ');
  return h('section.card.hero', { 'aria-label': `Next up: ${s.name}` },
    h('div.hero-top',
      h('div.grow', h('div.eyebrow', `${resume ? 'In progress' : turn} · ${profileOf(st, s.profileId).name}`), h('h2.hero-title', s.name),
        named ? null : h('div.small.muted', muscleText(muscles)),
        h('div.facts.num', facts),
        winLine(st, s, today) || h('div.small.muted', trainedLine(st, s, today, last))),
      bodyFig(sessionLevels(st, s), '.hero-fig', `Works ${muscleText(muscles, 10)}`)),
    heroList(st, s),
    h('button.btn.primary.block.big', { type: 'button', 'data-resume': resume ? '' : null, onclick: () => ctx.startWorkout(s.id) }, icon('play'), resume ? 'Resume workout' : 'Start workout'),
    h('div.acts.plain-acts', sessionActs(ctx, s, { resume })));
}

/** What's in it. Shows as many lines as there's room for, so Home never needs scrolling for it. */
function heroList(st, s) {
  const rows = s.exercises.map((e) => [e.exId, `${e.sets} × ${rangeText(e)}`]);
  return h('div.hero-list', rows.map(([id, text]) => h('div', h('span.ex-part', h('span.clip', exName(st, id)), goalTag(st, id)), h('span.num.muted', text))));
}

const atPlace = (name) => (/^home$/i.test(name) ? 'At home' : /^gym$/i.test(name) ? 'At the gym' : `At ${name}`);

/** Not where it was planned today: same workout, with what's there. One tap when there's only one other place. */
function placeAct(st, s, act, moved) {
  const go = (p) => { changePlace(s.id, p.id); moved(); };
  const others = st.profiles.filter((p) => p.id !== s.profileId);
  const usual = s.usual && others.find((p) => p.id === s.usual.profileId);
  const one = others.length === 1 ? others[0] : null;
  if (one) return act(one.id === 'home' ? 'home' : 'dumbbell', atPlace(one.name), `${atPlace(one.name)} today? Swap to exercises you can do there`, () => go(one));
  return act('home', 'Place', 'Somewhere else today? Swap to exercises you can do there', () => sheet('Where are you today?', (close) => h('div.stack.tight',
    h('p.small.muted', 'Same muscles, with exercises you can do there. It still counts as today\'s workout.'),
    (usual ? [usual, ...others.filter((p) => p !== usual)] : others).map((p) => h('button.btn.big.block', { type: 'button', onclick: () => { close(); go(p); } }, atPlace(p.name))))));
}

// ---------- First-run setup ----------

function welcomeCard(ctx) {
  const point = (ic, title, text) => h('li', h('span.point-ic', icon(ic)), h('span', h('b', title), h('span.small.muted', text)));
  return h('section.card.hero.welcome', { 'aria-label': 'Welcome' },
    bodyFig({ chest: 3, shoulders: 1, core: 3, quads: 3, biceps: 1, back: 3, glutes: 1, hamstrings: 3, calves: 1, triceps: 1 }, '.large'),
    h('h2.hero-title', 'Your training, planned for you'),
    h('ul.points',
      point('plan', 'Pick what to train', 'Exercises are filled in. Change anything.'),
      point('check', 'Tap once per set', 'Weights and rest times are set for you.'),
      point('progress', 'See yourself improve', 'Everything stays on this phone.')),
    h('button.btn.primary.block.big', { type: 'button', onclick: () => setupWizard({ first: true }) }, 'Set up my plan'),
    h('div.row.nowrap.even',
      h('button.link-btn', { type: 'button', onclick: () => ctx.commit((s) => { s.onboarded = true; }) }, 'Not now'),
      ctx.state.metrics.length ? null : h('button.link-btn', { type: 'button', 'aria-label': 'See an example', onclick: () => {
        const { settings, user } = store.get();
        const demo = withSampleData({ ...defaults(), user: clone(user) }, todayFn());
        demo.settings.theme = settings.theme;
        store.replace(demo);
        toast('Showing example data. Erase it in Settings.', { ms: 6000 });
      } }, 'Example'),
      h('button.link-btn', { type: 'button', onclick: () => doImport() }, 'Restore backup')));
}
