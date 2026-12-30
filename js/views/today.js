// Home, one screen: one insight at most, the next workout, then a line each for what follows, the week and your goal.
// Everything else is a tap away in a sheet. Trends are in Progress.
import { h, sheet, segmented, toast } from '../ui.js';
import { today as todayFn, addDays, fmtDate, weekStart, clone, listed, lower } from '../util.js';
import { isMain, muscleGroups } from '../data.js';
import { autoName } from './workout.js';
import { pastGoal, setGoal } from '../streak.js';
import { quickSheet } from './quick.js';
import { everyRows, lookMine, madeBy, toCreate } from './mine.js';
import { everyWorkout } from '../mine.js';
import { changePlace, editSession, ensurePlan } from './plan.js';
import { setupWizard } from './setup.js';
import { awayCard, takeRest, trainAfterAll, weekNote } from './away.js';
import { isAway } from '../away.js';
import { insightCard, insights, quietToday } from './insight.js';
import { backupLine } from './banners.js';
import { doImport } from './settings.js';
import { workoutFacts, workoutSheet } from './history.js';
import { lastDone, runningSession, lastTrained, openSessions, pickedSince, daysAhead, restDays, restOn, whoseTurn } from '../rotation.js';
import { goalLine as homeGoal } from './goals.js';
import { strengthBar } from './strength.js';
import * as store from '../store.js';
import { liftsUp } from '../steps.js';
import { shortenSession } from '../engine.js';
import { winOf, winState } from '../win.js';
import { loadText, rangeText } from '../units.js';
import { withSampleData } from '../sample.js';
import { defaults } from '../schema.js';
import { aboutTime, agoText, dayStrip, profileOf, sessionMinutes, streakOf, icon, bodyFig, sessionLevels, muscleText, exById, exName, goalLine, howBtn, library, supersetLabels } from './common.js';

/** Fewer exercises than this in a list on the main card, and their names go in a sentence. */
const FEWEST = 3;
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

  // Whatever's being done now, from the plan or not, is what Home is about.
  const live = st.activeWorkout && !st.activeWorkout.editingId ? st.activeWorkout : null;
  const away = awayCard(today);
  const todo = plan ? openSessions(plan, st.workouts) : [];
  // The one that's running, what was finished today, or the next in turn. Picking another after finishing one shows that.
  const running = plan && live ? runningSession(st) : null;
  const last = plan ? lastDone(st) : {};
  const picked = plan && pickedSince(st, today);
  const did = st.workouts.filter((w) => w.date === today).sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
  // Anything lifted today counts, from the plan or not. Cardio alone leaves the next workout up, with a line to say it's done.
  const done = !!plan && !live && !picked && !away && did.some((w) => w.exercises?.length);
  // A rest day is one in the plan, or chosen by hand.
  const tomorrow = addDays(today, 1);
  const restNow = plan ? restOn(st, today, today) : null;
  const restNext = plan ? restOn(st, tomorrow, today) : null;
  const rest = !!restNow && !live && !away && !picked;
  const main = running || (away || rest || done ? null : todo[0]);
  const strength = strengthBar(st, today);
  if (strength) stack.append(strength);
  const insight = findInsight(ctx, { today, wk, away });
  if (insight) stack.append(insightCard(insight, today));
  if (live) stack.append(liveCard(ctx, live));
  else if (!plan) {
    stack.append(h('div.card.hero', h('h2', 'Set up your plan'), h('p.muted', 'Choose how often you train and what to work on. It takes about a minute.'),
      h('button.btn.primary.block.big', { type: 'button', onclick: () => setupWizard() }, 'Set up my plan')));
  } else stack.append(main ? sessionCard(ctx, main, { last, today }) : away || (rest ? restCard(ctx, today, restNow === 'chosen') : doneCard(ctx, did)));

  const backup = away || st.activeWorkout ? null : backupLine(ctx, today);

  // Everything is said once: a goal the insight is about has no line of its own.
  const mainGoal = homeGoal(st, today);
  const goal = mainGoal && insight?.key.split(':')[1] === mainGoal.id ? null : mainGoal;
  // Nothing to rest from once something's been lifted, and an insight can offer it instead.
  const canRest = main && insight?.key !== 'tired:rest' && !did.some((w) => w.exercises?.length);
  const goalHalf = goal ? line('target', [h('span.clip', h('span.muted', 'Goal: '), goal.target), h('span.small.muted.clip', goal.others ? `${goal.name} +${goal.others}` : goal.name)], { onclick: goal.open, label: goal.label, tone: 'two' }) : null;
  const lines = [
    did.length && !done ? line('check', [h('span.muted', 'Done today: '), did.map((w) => w.name).join(' · ')], { onclick: () => didSheet(ctx, did), tone: 'did' }) : null,
    // A backup to do sits beside something else when it can, so Home stays one screen.
    backup && !insight && !goal ? backupRow(backup) : null,
    // On a rest day, Train anyway has all of these. Mid-workout there's only carrying on.
    rest || st.activeWorkout ? null : done ? ways([todo[0] ? tomorrowBtn(isAway(st.away, tomorrow) ? 'away' : restNext, tomorrow) : null, line('plus', 'Do more', { onclick: () => moreSheet(ctx) })])
      : ways([mineBtn(ctx), line('swap', 'Something else', { onclick: () => elseSheet(ctx) }), canRest ? line('moon', 'Rest today', { onclick: () => takeRest(today) }) : null]),
    insight ? h('div.home-split', weekLine(ctx, g, today, () => dayCells(ctx, today, plan, main?.dayId || null)), backup ? backupRow(backup, true) : goalHalf)
      : goal && backup ? h('div.home-split', goalHalf, backupRow(backup, true))
      : goal ? line('target', [h('span.clip', h('span.muted', 'Goal: '), goal.name, goal.others ? h('span.muted', ` +${goal.others} more`) : null), h('span.small.num', h('span.muted', `${goal.path} · `), h('span', { class: goal.tone || 'muted' }, goal.state))], { onclick: goal.open, label: goal.label, tone: 'two' }) : null].filter(Boolean);
  if (lines.length) stack.append(h('div.home-lines', lines));
  // One exercise of seven says very little: with no room for a few lines of them, it's their names, one after another.
  requestAnimationFrame(() => {
    const list = stack.querySelector('.hero-list');
    const rows = list ? [...list.children] : [];
    if (rows.length && rows.filter((r) => r.offsetLeft < list.offsetLeft + list.clientWidth).length < Math.min(FEWEST, rows.length)) {
      const lines = Math.floor((list.clientHeight - 8) / (parseFloat(getComputedStyle(rows[0]).lineHeight) || 20));
      list.replaceChildren(...(lines < 1 ? [] : [h('p.hero-names', { style: { webkitLineClamp: String(lines) } }, listed(rows.map((r, i) => (i ? lower(r.firstChild.textContent) : r.firstChild.textContent))))]));
    }
  });
  // The strip of days makes way for an insight, so Home stays one screen.
  if (!insight) stack.append(weekCard(ctx, g, today, plan, main?.dayId || null, rest || (done && !backup)));
}

// ---------- Home cards ----------

/** One line of Home: what it says, and a tap for the rest. */
const line = (ic, text, { onclick, end = null, label = null, tone = '' }) => h('button.home-line', { type: 'button', class: tone, 'aria-label': label, onclick }, icon(ic), h('span.grow', text), end, icon('chev_r', '.go'));

const weekText = (g) => (g.week.away ? 'Week paused' : g.week.hit ? `Weekly goal met: ${g.week.days} of ${g.week.goal} days` : `${g.week.days} of ${g.week.goal} days this week`);

/** Other things to do today, side by side. */
const ways = (list) => h('div.home-split.ways', list.filter(Boolean));
/** Every workout there is, or a way to make the first. */
const mineBtn = (ctx) => (everyWorkout(ctx.state, todayFn()).length ? line('dumbbell', 'My workouts', { onclick: () => sheet('My workouts', (close) => ownWorkouts(ctx, close)) }) : line('plus', 'Create workout', { onclick: () => toCreate(ctx) }));

/** The plan has a rest day today, or someone chose one. Never a block, and it stays a rest day until something's started. */
function restCard(ctx, today, chosen) {
  return h('section.card.hero.rest-day', { 'aria-label': 'Rest day' },
    h('div.hero-top', h('div.grow', h('div.eyebrow', 'Rest day'), h('h2.hero-title', chosen ? 'Enjoy the day off' : 'Time to recover'), h('p.muted', chosen ? weekNote(today) || 'Your plan carries on where you left off.' : 'It\'s in your plan. Your next workout waits.')), h('span.hero-ic', icon('moon'))),
    ctx.state.activeWorkout ? null : h('button.btn.on-hero.block', { type: 'button', onclick: () => trainSheet(ctx) }, 'Train anyway'));
}

/** Training on a rest day: any workout, the next one first, a quick one, or cardio. Only looking changes nothing. */
const trainSheet = (ctx) => sheet('Train anyway', (close) => h('div.stack',
  h('p.small.muted', 'Take a look at any of them. It stays a rest day until you start one.'), ownWorkouts(ctx, close), otherWays(ctx, close)));

/** Every workout, to look at before starting one, and a way to make another. One in the plan is as it stands for this time. */
function ownWorkouts(ctx, close) {
  const st = ctx.state;
  const look = (w) => {
    const s = openSessions(ensurePlan(), st.workouts).find((x) => x.dayId === w.id);
    if (s) lookSheet(ctx, s.id, whoseTurn(st, todayFn())[0]?.id === w.id ? {} : { where: 'In your plan' });
    else lookMine(w.id);
  };
  const rows = everyRows(st, close, look);
  return h('div.stack.tight', rows, h(rows.length ? 'button.link-btn' : 'button.btn.block', { type: 'button', onclick: () => { close(); toCreate(ctx); } }, 'Create workout'));
}

/** More after a workout. */
const moreSheet = (ctx) => sheet('Do more', (close) => h('div.stack', ownWorkouts(ctx, close), otherWays(ctx, close)));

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

/** After finishing: a way to rest tomorrow, or not to. Nothing when it's a day off already: the strip says so. rest: 'chosen' | 'due' | 'away' | null. */
const tomorrowBtn = (rest, date) => (!rest ? line('moon', 'Rest tomorrow', { onclick: () => takeRest(date) }) : rest === 'chosen' ? line('dumbbell', 'Train tomorrow', { onclick: () => trainAfterAll(date) }) : null);

/** What's in a workout, before deciding to do it, and the same ways to change it as on Home. Only its button starts it.
 * ahead: it's for another day, so nothing that only holds today. edit: whether changing it changes this one. */
function lookSheet(ctx, id, { where = 'Next in your plan', ahead = false, edit = true } = {}) {
  const find = () => openSessions(ensurePlan(), store.get().workouts).find((x) => x.id === id);
  const body = h('div.stack');
  const close = sheet(find().name, body);
  const draw = () => {
    const s = find();
    const st = store.get();
    const labels = supersetLabels(s.exercises);
    const day = st.routine.sessions.find((d) => d.id === s.dayId);
    const acts = sessionActs(ctx, s, { before: close, moved: () => { draw(); body.querySelector('.act:last-child')?.focus(); }, edited: () => lookSheet(ctx, id, { where, ahead, edit }), ahead });
    body.replaceChildren(h('div.quick-top', bodyFig(sessionLevels(st, s), '.mid', 'Muscles worked'),
      h('div', h('b', where), h('div.muted', aboutTime(s)), h('div.muted', `${s.exercises.length} exercise${s.exercises.length === 1 ? '' : 's'} · ${s.exercises.reduce((a, e) => a + e.sets, 0)} sets`), day ? h('div.small.muted', madeBy(day)) : null)),
    edit ? h('div.acts.plain-acts', acts) : null,
    h('div', s.exercises.map((e, i) => h('div.ex-line.tall', howBtn(st, e.exId),
      h('span.grow', h('div.ex-name', labels[i] ? h('span.badge.accent', { style: { marginRight: '6px' } }, labels[i]) : null, exName(st, e.exId)), h('div.small.muted.num', `${e.sets} × ${rangeText(e)} · rest ${e.restSec}s`), goalLine(st, e.exId))))),
    h('div.sheet-foot', h('button.btn.primary.big.block', { type: 'button', disabled: !s.exercises.length, onclick: () => { close(); ctx.startWorkout(id); } }, icon('play'), ahead ? 'Do it today' : 'Start workout')));
  };
  draw();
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
  const seen = new Set(); // a workout that comes round twice can only be changed for the first time
  const next = plan ? daysAhead(st, today, AHEAD, main) : Array.from({ length: AHEAD }, (_, i) => ({ date: addDays(today, i), done: !i && on(today).length > 0 }));
  // Today's is what Home offers, so it's never faint.
  const spare = pastGoal(next.filter((x) => x.day).map((x) => x.date), { workouts: st.workouts, goals: st.game.goals }).filter((d) => d !== today);
  return [...past.map((date) => (on(date).length ? did(date) : blank(ctx, date, isAway(st.away, date) ? 'away' : rests.includes(date) ? 'rest' : ''))),
    ...next.map(({ date, done, day, rest, away }) => {
      if (done) return did(date);
      if (!day) return { date, kind: rest ? 'rest' : away ? 'away' : '' };
      const s = todo.find((x) => x.dayId === day);
      const x = s || st.routine.sessions.find((d) => d.id === day);
      const again = seen.has(day);
      seen.add(day);
      const extra = spare.includes(date);
      return { date, kind: 'plan', extra, name: x.name, detail: (brief) => dayDetail(st, x, x.name, [when(date), `${sessionMinutes(x)} min`, ...(extra ? ['extra, past your weekly goal'] : [])], brief),
        open: s && !st.activeWorkout ? () => (date === today ? lookSheet(ctx, s.id) : lookSheet(ctx, s.id, { where: `${when(date)}, if you keep to your plan`, ahead: true, edit: !again })) : null };
    })];
}

/** A past day with nothing logged: tap it to add what was done. */
const blank = (ctx, date, kind) => ({ date, kind, open: ctx.state.activeWorkout ? null : () => pastSheet(ctx, date),
  detail: () => h('span.grow', h('b', { away: 'Time off', rest: 'Rest day' }[kind] || 'Nothing logged'), h('span.small.muted', fmtDate(date, { weekday: true })), ctx.state.activeWorkout ? null : h('span.small.day-exs', 'Trained? Add the workout')) });

/** What was done on a day that has nothing: from the plan, whoever's turn it was first, one of their own, or anything else. */
function pastSheet(ctx, date) {
  const st = ctx.state;
  sheet(`${fmtDate(date, { weekday: true })}: what did you do?`, (close) => {
    const go = (fn) => () => { close(); fn(); };
    return h('div.stack',
      [...(st.routine?.active ? whoseTurn(st, date) : []), ...st.mine].map((d) => h('button.swap-row', { type: 'button', onclick: go(() => ctx.logPast(date, d.id)) }, bodyFig(sessionLevels(st, d), '.small-fig'),
        h('span.grow', h('b', d.name), h('span.small.muted', `${d.exercises.map((e) => exName(st, e.exId)).join(', ')}`)), icon('chev_r'))),
      h('div.quick-row',
        h('button.quick-btn.main', { type: 'button', onclick: go(() => ctx.logPast(date)) }, icon('dumbbell'), h('span', h('b', 'Other workout'), h('small', 'Add the exercises'))),
        h('button.quick-btn', { type: 'button', onclick: go(() => ctx.quickCardio({ date })) }, icon('run'), h('span', h('b', 'Cardio'), h('small', 'Any activity')))));
  });
}

/** What a day holds, in a few lines. */
const dayDetail = (st, s, name, facts, brief = false) => [s.exercises.length ? bodyFig(sessionLevels(st, s), '.small-fig') : null,
  h('span.grow', h('b', name), h('span.small.muted.num', facts.join(' · ')), s.exercises.length && !brief ? h('span.small.day-exs', [...new Set(s.exercises.map((e) => exName(st, e.exId)))].join(', ')) : null)];

/** The days, under how many this week against the goal. Tap the top to change the goal, or a day for what's in it. Today isn't named: the card above, or the line for what's done, says it. next: show the next workout from the start, when the card above isn't about one. */
function weekCard(ctx, g, today, plan, main, next) {
  const days = dayCells(ctx, today, plan, main).map((d) => (d.date === today ? { ...d, said: true } : d));
  return h('div.card.week-card',
    h('button.week-top', { type: 'button', 'aria-label': `${weekText(g)}.${g.streak ? ` ${g.streak} week streak.` : ''} Change your weekly goal`, onclick: () => weekGoalSheet(ctx, g, today) }, h('b.grow', weekText(g)), g.streak ? h('span.streak.num', icon('flame'), String(g.streak)) : null, icon('chev_r', '.go')),
    dayStrip(days, today, next ? days.find((d) => d.kind === 'plan') : null));
}

/** The week as half a line, while there's an insight. Its sheet has the days. */
function weekLine(ctx, g, today, days) {
  const text = g.week.away ? 'Week paused' : `${g.week.days} of ${g.week.goal} days`;
  return line('flame', text,
    { onclick: () => weekGoalSheet(ctx, g, today, days()), label: `${weekText(g)}. Your days and weekly goal`, tone: `half-week${g.streak ? ' streaky' : ''}` });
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

/** half: beside the goal. */
function backupRow(b, half = false) {
  return line('cloud', half ? [h('span', 'Back up'), h('span.small.muted.clip', b.count)] : b.title, { tone: half ? 'look two' : 'look', label: b.title, onclick: () => {
    const close = sheet(b.title, h('div.stack', h('p.small', b.text), h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); b.save(); } }, 'Export backup'),
      h('button.btn.block', { type: 'button', onclick: () => { close(); b.later(); } }, 'Later')));
  } });
}

/** Ring of training days this week. */
function dayRing(days, goal) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, days / goal);
  return h('div.ring', { class: pct >= 1 ? 'full' : '', html: `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}"/>${days ? `<circle class="v" cx="32" cy="32" r="${r}" stroke-dasharray="${pct * c} ${c}" transform="rotate(-90 32 32)"/>` : ''}</svg><div><b>${days}/${goal}</b><span>days</span></div>` });
}

/** Training days against the weekly goal, and changing it. days: the strip, when Home has no room for it. */
function weekGoalSheet(ctx, g, today, days = null) {
  let n = g.week.goal;
  const left = Math.max(0, g.week.goal - g.week.days);
  const [title, msg] = g.week.hit ? ['Weekly goal met', `${g.streak} week${g.streak > 1 ? 's' : ''} in a row${g.best > g.streak ? `. Your best is ${g.best}` : ''}.`] : g.week.away ? ['Week paused', 'Your streak is safe while you\'re away.']
    : [`${left} more day${left > 1 ? 's' : ''} to go`, g.streak ? `Makes it ${g.streak + 1} weeks in a row.` : 'Hit your goal to start a streak.'];
  sheet('Weekly goal', (close) => h('div.stack',
    days ? dayStrip(days.map((d) => ({ ...d, open: d.open && (() => { close(); d.open(); }) })), today) : null,
    h('div.goal-row', dayRing(g.week.days, g.week.goal), h('span.grow', h('b', title), h('span.small.muted', msg))),
    h('div.field', h('label', 'Days a week'), segmented({ label: 'Days per week', value: n, options: [1, 2, 3, 4, 5, 6, 7].map((v) => ({ value: v, label: String(v) })), onChange: (v) => { n = v; } }),
      h('small.hint', 'Pick something you can hit most weeks: hitting it keeps your streak, and rest days never break it. Past weeks keep the goal they had.')),
    h('button.btn.primary.block', { type: 'button', onclick: () => { close(); if (n !== g.week.goal) ctx.commit((s) => { s.game = { goals: setGoal(s.game.goals, weekStart(todayFn()), n) }; }); } }, 'Done')));
}

function quickButtons(ctx) {
  return h('div.quick-row',
    h('button.quick-btn.main', { type: 'button', onclick: () => quickSheet() }, icon('bolt'), h('span', h('b', 'Quick workout'), h('small', 'Made for you now'))),
    h('button.quick-btn', { type: 'button', onclick: () => ctx.quickCardio() }, icon('run'), h('span', h('b', 'Log cardio'), h('small', 'Any activity'))));
}

/** Not enough time today: cut the session down, keep the most important work. */
function shortSheet(ctx, s) {
  const full = sessionMinutes(s);
  const times = [15, 20, 30, 45].filter((m) => m < full);
  // Rests that are short already stay as they are.
  const quick = times.filter((m) => shortenSession(s, m, ctx.state.builder.focus).exercises.some((e) => e.restSec < s.exercises.find((x) => x.exId === e.exId).restSec)).pop();
  sheet('Short on time?', (close) => h('div.stack',
    h('p.muted', `${s.name} takes about ${full} minutes. Pick what you have and it keeps the most important lifts, with fewer sets. Your plan stays the same.`),
    quick ? h('p.small.muted', `For ${quick} minutes or less, the rests are shorter too.`) : null,
    h('div.chip-grid.two', times.map((m) => h('button.btn.big', { type: 'button', onclick: () => { close(); ctx.startWorkout(s.id, { minutes: m }); } }, `${m} min`)))));
}

const cardioBtn = (ctx, close) => h('button.quick-btn', { type: 'button', onclick: () => { close(); ctx.quickCardio(); } }, icon('run'), h('span', h('b', 'Log cardio'), h('small', 'Any activity')));
/** What isn't in the plan. */
const otherWays = (ctx, close) => h('div.quick-row',
  h('button.quick-btn.main', { type: 'button', onclick: () => { close(); quickSheet(); } }, icon('bolt'), h('span', h('b', 'Quick workout'), h('small', 'Made for you now'))), cardioBtn(ctx, close));

/** Not one of their workouts: a quick one or cardio. */
const elseSheet = (ctx) => sheet('Something else', (close) => otherWays(ctx, close));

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

/** Edit, Shorten, and somewhere else. In a sheet: `before` closes it, `moved` and `edited` show the change. ahead: for another day, so only Edit. */
function sessionActs(ctx, s, { ahead = false, before = () => {}, moved = () => {}, edited = null } = {}) {
  const st = store.get();
  const act = (ic, label, aria, run) => h('button.act', { type: 'button', 'aria-label': aria, onclick: run }, icon(ic), label);
  return [
    act('edit', 'Edit', 'Edit muscles and exercises', () => { before(); editSession(s.id, { startWith: (exId) => ctx.startWorkout(s.id, { first: exId }), after: edited }); }),
    !ahead && sessionMinutes(s) > 20 ? act('timer', 'Shorten', 'Short on time? Shorten this workout', () => { before(); shortSheet(ctx, s); }) : null,
    !ahead && !s.test && st.profiles.length > 1 ? placeAct(st, s, act, moved) : null,
  ].filter(Boolean);
}

function sessionCard(ctx, s, { last, today }) {
  const st = ctx.state;
  const muscles = [...new Set(s.exercises.slice().sort((a, b) => b.sets - a.sets).map((e) => e.muscle))];
  // Most names already say what's trained; only spell it out when they don't.
  const named = muscleGroups(muscles).every((m) => s.name.toLowerCase().includes(m.toLowerCase()));
  const facts = [`${sessionMinutes(s)} min`, `${s.exercises.length} exercise${s.exercises.length === 1 ? '' : 's'}`, s.test ? 'Test day' : null].filter(Boolean).join(' · ');
  // Everything in it is being rested, with nothing to stand in.
  if (!s.exercises.length) return h('section.card.hero', { 'aria-label': `Next up: ${s.name}` }, h('div.eyebrow', 'Next up'), h('h2.hero-title', s.name),
    h('p.muted', 'Everything in it is being rested, so there\'s nothing to do yet.'),
    h('button.btn.primary.block.big', { type: 'button', onclick: () => editSession(s.id, {}) }, icon('plus'), 'Pick exercises'));
  return h('section.card.hero', { 'aria-label': `Next up: ${s.name}` },
    h('div.hero-top',
      h('div.grow', h('div.eyebrow', `Next up · ${profileOf(st, s.profileId).name}`), h('h2.hero-title', s.name),
        named ? null : h('div.small.muted', muscleText(muscles)),
        h('div.facts.num', facts),
        winLine(st, s, today) || h('div.small.muted', trainedLine(st, s, today, last))),
      bodyFig(sessionLevels(st, s), '.hero-fig', `Works ${muscleText(muscles, 10)}`)),
    heroList(st, s),
    h('button.btn.primary.block.big', { type: 'button', 'aria-label': `Today's workout: ${s.name}`, onclick: () => ctx.startWorkout(s.id) }, icon('play'), 'Today\'s workout'),
    h('div.acts.plain-acts', sessionActs(ctx, s)));
}

/** The one being done now, as it is by now: changes made part-way, one of their own, or one made on the spot. */
function liveCard(ctx, w) {
  const st = ctx.state;
  const sets = w.exercises.map((e) => e.sets.filter(isMain));
  const [all, did] = [sets.flat().length, sets.flat().filter((s) => s.done).length];
  const name = autoName(w, st);
  return h('section.card.hero', { 'aria-label': `In progress: ${name}` },
    h('div.hero-top', h('div.grow', h('div.eyebrow', `In progress${w.profileId ? ` · ${profileOf(st, w.profileId).name}` : ''}`), h('h2.hero-title', name),
      h('div.facts.num', all ? `${did} of ${all} sets done` : w.exercises.length ? 'No sets yet' : 'Nothing in it yet')),
    w.exercises.length ? bodyFig(sessionLevels(st, { exercises: w.exercises.map((e, i) => ({ ...e, sets: sets[i].length })) }), '.hero-fig', 'Muscles worked') : null),
    h('div.hero-list', w.exercises.map((e, i) => h('div', h('span.clip', exName(st, e.exId)), h('span.num.muted', `${sets[i].filter((s) => s.done).length} of ${sets[i].length}`)))),
    h('button.btn.primary.block.big', { type: 'button', 'data-resume': '', 'aria-label': `Resume workout: ${name}`, onclick: () => ctx.resume() }, icon('play'), 'Resume workout'),
    h('div.acts.plain-acts', h('button.act', { type: 'button', 'aria-label': 'Edit muscles and exercises', onclick: () => ctx.editMuscles() }, icon('edit'), 'Edit')));
}

/** What's in it. Shows as many lines as there's room for, so Home never needs scrolling for it. Goal lifts are marked everywhere but here: the goal has its own line below. */
function heroList(st, s) {
  const rows = s.exercises.map((e) => [e.exId, `${e.sets} × ${rangeText(e)}`]);
  return h('div.hero-list', rows.map(([id, text]) => h('div', h('span.clip', exName(st, id)), h('span.num.muted', text))));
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
      point('check', 'Tap once per set', 'Weights are set after your first workout.'),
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
