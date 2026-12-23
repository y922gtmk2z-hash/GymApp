// Home, one screen: today's workout, one suggestion at most, then a line each for what's next, the week and your goal.
// Everything else is a tap away in a sheet. Trends are in Progress.
import { h, sheet, segmented, toast } from '../ui.js';
import { today as todayFn, weekStart, addDays, fmtDate, clone, weekday, WEEKDAY_SHORT, fmtDuration } from '../util.js';
import { MUSCLES, muscleGroups } from '../data.js';
import { setGoal } from '../streak.js';
import { volumeLevels } from '../bodymap.js';
import { quickSheet } from './quick.js';
import { weekSheet, DAY } from './week.js';
import { changePlace, editSession, ensureWeek } from './plan.js';
import { setupWizard } from './setup.js';
import { awayCard, wasAwayBanner } from './away.js';
import { catchUpCard, catchUpSheet } from './catchup.js';
import { muscleStatus, otherWorkouts, doToday } from '../adapt.js';
import { goalLine } from './goals.js';
import * as store from '../store.js';
import * as S from '../stats.js';
import { fmtVolume } from '../units.js';
import { withSampleData } from '../sample.js';
import { defaults } from '../schema.js';
import { planFor, weekStrip, sessionLines, profileOf, sessionMinutes, workoutForSession, dayLabel, streakOf, icon, actIcon, bodyFig, sessionLevels, muscleText, exById, actName } from './common.js';

/** Suggestions other modules can make, most important first. Each: (ctx, {today, wk}) => a banner or null. Home shows one. */
export const suggestions = [];

const greeting = (hour) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');

export function render(root, ctx) {
  const st = ctx.state;
  const today = todayFn();
  const wk = weekStart(today);
  ensureWeek(wk);
  const plan = planFor(st, wk);
  const hi = greeting(new Date().getHours());
  ctx.setTitle(st.user.name ? `${hi}, ${st.user.name}` : hi, { eyebrow: fmtDate(today, { weekday: true }) });
  const stack = h('div.stack.home');
  root.append(stack);

  if (!st.onboarded && !Object.keys(st.plans).length && !st.workouts.length) {
    stack.append(welcomeCard(ctx), quickButtons(ctx));
    return;
  }
  const g = streakOf(st, today);

  stack.append(weekStrip(st, wk, today, { onDay: () => (plan ? weekSheet(ctx) : ctx.navigate('plan')) }));

  const away = awayCard(today);
  // Today's session.
  const todays = (plan?.sessions || []).filter((s) => s.date === today && !s.skipped);
  if (!plan) {
    stack.append(h('div.card.hero', h('h2', 'Set up your plan'), h('p.muted', 'Choose your days and what to train on each. It takes about a minute.'),
      h('button.btn.primary.block.big', { type: 'button', onclick: () => setupWizard() }, 'Set up my plan')));
  } else if (away) stack.append(away);
  else if (!todays.length) stack.append(restCard(ctx, plan, today));
  for (const s of todays) stack.append(sessionCard(ctx, s));

  const note = noticeRow(ctx, { today, wk, away });
  if (note) stack.append(note);

  const goal = goalLine(st, today);
  const rest = plan && !away && !todays.length; // its card already says what's next and offers something else
  stack.append(h('div.home-lines',
    rest ? null : line('swap', 'Something else', { onclick: () => elseSheet(ctx, plan, today) }),
    away || !plan || rest ? null : nextLine(ctx, plan, today),
    line('progress', weekText(g), { onclick: () => weekGoalSheet(ctx, plan, g, today), end: g.streak ? h('span.streak.num', icon('flame'), String(g.streak)) : null, label: `${weekText(g)}.${g.streak ? ` ${g.streak} week streak.` : ''} Weekly goal and muscles trained` }),
    goal ? line('target', goal.text, { onclick: goal.open, end: goal.value, label: goal.label }) : null));
}

// ---------- Home cards ----------

const nextDay = (d, today) => (d === addDays(today, 1) ? 'tomorrow' : DAY[weekday(d) - 1]);

/** One line of Home: what it says, and a tap for the rest. */
const line = (ic, text, { onclick, end = null, label = null }) => h('button.home-line', { type: 'button', 'aria-label': label, onclick }, icon(ic), h('span.grow', text), end, icon('chev_r', '.go'));

/** What's coming after today. Opens the week. */
function nextLine(ctx, plan, today) {
  const next = plan.sessions.find((s) => s.date > today && !s.skipped && !workoutForSession(ctx.state, s.id));
  return next ? line('plan', [h('span.muted', 'Next: '), `${next.name}, ${nextDay(next.date, today)}`], { onclick: () => weekSheet(ctx) }) : null;
}

const weekText = (g) => (g.week.away ? 'Week paused' : g.week.hit ? `Weekly goal met: ${g.week.days} of ${g.week.goal} days` : `${g.week.days} of ${g.week.goal} days this week`);

/** The one thing worth asking about today, as a single line. The question itself opens in a sheet. */
function noticeRow(ctx, { today, wk, away }) {
  const row = (title, tone, open) => h('button.home-line.notice', { type: 'button', class: tone, onclick: open }, icon('bolt'), h('span.grow', title), icon('chev_r', '.go'));
  const banner = away ? null : wasAwayBanner(ctx, { today });
  if (!banner && !away) { const c = catchUpCard(); if (c) return row(c.querySelector('h2').textContent, '', catchUpSheet); }
  let b = banner;
  for (const f of suggestions) { if (b) break; b = f(ctx, { today, wk }); }
  if (!b) return null;
  const title = b.querySelector('strong').textContent;
  const buttons = [...b.querySelectorAll('button')];
  const tone = ['warn', 'good'].find((t) => b.classList.contains(t)) || '';
  // A banner with one button only leads somewhere: go straight there.
  if (buttons.length === 1) return row(title, tone, () => buttons[0].click());
  return row(title, tone, () => {
    b.querySelector('strong').remove();
    b.className = 'stack';
    for (const x of buttons) { x.classList.remove('small'); x.addEventListener('click', () => close()); }
    const close = sheet(title, b);
  });
}

/** Ring of training days this week. */
function dayRing(days, goal) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, days / goal);
  return h('div.ring', { class: pct >= 1 ? 'full' : '', html: `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}"/>${days ? `<circle class="v" cx="32" cy="32" r="${r}" stroke-dasharray="${pct * c} ${c}" transform="rotate(-90 32 32)"/>` : ''}</svg><div><b>${days}/${goal}</b><span>days</span></div>` });
}

/** Training days against the weekly goal, what's been trained, and changing the goal. */
function weekGoalSheet(ctx, plan, g, today) {
  let n = g.week.goal;
  const left = Math.max(0, g.week.goal - g.week.days);
  const [title, msg] = g.week.hit ? ['Weekly goal met', `${g.streak} week${g.streak > 1 ? 's' : ''} in a row${g.best > g.streak ? `. Your best is ${g.best}` : ''}.`] : g.week.away ? ['Week paused', 'Your streak is safe while you\'re away.']
    : [`${left} more day${left > 1 ? 's' : ''} to go`, g.streak ? `Makes it ${g.streak + 1} weeks in a row.` : 'Hit your goal to start a streak.'];
  sheet('Weekly goal', (close) => h('div.stack',
    h('div.goal-row', dayRing(g.week.days, g.week.goal), h('span.grow', h('b', title), h('span.small.muted', msg))),
    muscleWeek(ctx.state, plan, g, today),
    h('div.field', h('label', 'Days a week'), segmented({ label: 'Days per week', value: n, options: [1, 2, 3, 4, 5, 6, 7].map((v) => ({ value: v, label: String(v) })), onChange: (v) => { n = v; } }),
      h('small.hint', 'Pick something you can hit most weeks: hitting it keeps your streak, and rest days never break it. Past weeks keep the goal they had.')),
    h('button.btn.primary.block', { type: 'button', onclick: () => { close(); if (n !== g.week.goal) ctx.commit((s) => { s.game = { goals: setGoal(s.game.goals, weekStart(todayFn()), n), custom: true }; }); } }, 'Done')));
}

function quickButtons(ctx) {
  return h('div.quick-row',
    h('button.quick-btn.main', { type: 'button', onclick: () => quickSheet() }, icon('bolt'), h('span', h('b', 'Quick workout'), h('small', 'Made for you now'))),
    h('button.quick-btn', { type: 'button', onclick: () => ctx.quickCardio() }, icon('run'), h('span', h('b', 'Log cardio'), h('small', 'Any activity'))));
}

function restCard(ctx, plan, today) {
  const st = ctx.state;
  const next = plan.sessions.find((s) => s.date > today && !s.skipped);
  return h('section.card.hero.rest-day', { 'aria-label': 'Today: rest day' },
    h('div.hero-top',
      h('div.grow', h('div.eyebrow', 'Today'), h('h2.hero-title', 'Rest day'),
        h('p.muted', next ? `Next up: ${next.name}, ${dayLabel(next.date, today).toLowerCase() === 'tomorrow' ? 'tomorrow' : fmtDate(next.date, { weekday: true })}.` : 'No more sessions this week. Nice work.')),
      next?.kind === 'lift' ? bodyFig(sessionLevels(st, next), '.hero-fig') : h('span.hero-ic', icon('moon'))),
    h('button.btn.block.on-hero', { type: 'button', onclick: () => elseSheet(ctx, plan, today) }, icon('swap'), 'Train anyway'));
}

/** The week by muscle: done, to come, or about to be missed. */
function muscleWeek(st, plan, g, today) {
  const worked = MUSCLES.filter((m) => g.week.muscles[m]);
  if (!plan) {
    return h('div.muscle-week', bodyFig(volumeLevels(g.week.muscles), '.mid', worked.length ? `Trained this week: ${muscleText(worked, 10)}` : 'Nothing trained yet this week'),
      h('div.stack.tight', h('strong', worked.length ? 'Muscles trained' : 'Your muscle map'), h('div.small.muted', worked.length ? `${muscleText(worked, 10)}.` : 'Fills in as you train this week.')));
  }
  const s = muscleStatus({ plan, workouts: st.workouts, today, exMuscle: (id) => exById(st, id)?.primary || null, activeId: st.activeWorkout?.sessionId || null });
  const levels = {};
  for (const [k, l] of [['done', 'd'], ['started', 's'], ['coming', 2], ['risk', 'r']]) for (const m of s[k]) levels[m] = l;
  const line = (cls, label, ms) => (ms.length ? h('div.small', h('i.swatch.' + cls), h('b', label), ' ', h('span.muted', muscleText(ms, 10))) : null);
  const all = !plan.sessions.some((x) => x.away) && !s.coming.length && !s.risk.length && !s.started.length;
  return h('div.muscle-week', bodyFig(levels, '.mid', ['done', 'started', 'coming', 'risk'].filter((k) => s[k].length).map((k) => `${{ done: 'Done', started: 'Started', coming: 'To come', risk: 'Missing' }[k]}: ${muscleText(s[k], 10)}`).join('. ')),
    h('div.stack.tight', all && s.done.length ? h('strong.good', 'Every muscle done') : null, line('ld', 'Done', s.done), line('ls', 'Started', s.started), line('l2', 'To come', s.coming), line('lr', 'Missing', s.risk)));
}

/** Not enough time today: cut the session down, keep the most important work. */
function shortSheet(ctx, s) {
  const full = sessionMinutes(s);
  sheet('Short on time?', (close) => h('div.stack',
    h('p.muted', `${s.name} takes about ${full} minutes. Pick what you have and it keeps the most important lifts, with shorter rests. Your plan stays the same.`),
    h('div.chip-grid.two', [15, 20, 30, 45].filter((m) => m < full).map((m) => h('button.btn.big', { type: 'button', onclick: () => { close(); ctx.startWorkout(s.id, { minutes: m }); } }, `${m} min`)))));
}

/** Not today's workout: another from this week, one made on the spot, or cardio. */
function elseSheet(ctx, plan, today) {
  const st = ctx.state;
  const list = plan && !st.activeWorkout ? otherWorkouts(plan, st.workouts, today) : [];
  const planned = !!plan && plan.sessions.some((s) => s.date === today && s.kind === 'lift' && !s.skipped && !workoutForSession(st, s.id));
  const wk = plan?.weekStart;
  const day = (d) => (d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : WEEKDAY_SHORT[weekday(d) - 1]);
  sheet('Something else', (close) => {
    const row = ({ session: s, done }) => {
      const cardio = s.kind === 'cardio';
      const when = done ? `Done ${day(s.date)}` : s.skipped ? 'Skipped' : s.date < today ? `Missed ${day(s.date)}` : `Planned ${day(s.date)}`;
      return h('button.swap-row', { type: 'button', onclick: () => {
        close();
        if (done) { ctx.startWorkout(null, { quick: { ...clone(s), id: null } }); return; }
        const before = clone(store.get().plans[wk]);
        const r = doToday(before, s.id, today, store.get().workouts);
        store.commit((x) => { x.plans[wk] = r.plan; });
        window.scrollTo({ top: 0 });
        toast(r.displaced ? r.displaced.date === today ? 'Both are on today' : `${r.displaced.name} moved to ${day(r.displaced.date)}` : `${s.name} is on today`,
          { action: 'Undo', ms: 7000, onAction: () => store.commit((x) => { x.plans[wk] = before; }) });
      } }, cardio ? actIcon(s.cardio[0].activityId) : bodyFig(sessionLevels(st, s), '.small-fig'),
      h('span.grow', h('span.small.muted', when), h('b', s.name), h('span.small.muted', cardio ? `${s.minutes} min` : `${sessionMinutes(s)} min · ${s.exercises.length} exercises`)),
      h('span.pill-act', done ? 'Repeat' : 'Do today'));
    };
    const todo = list.filter((x) => !x.done).sort((a, b) => (a.session.kind === 'cardio') - (b.session.kind === 'cardio'));
    const did = list.filter((x) => x.done);
    const go = (run) => () => { close(); run(); };
    return h('div.stack',
      h('div.quick-row',
        h('button.quick-btn.main', { type: 'button', onclick: go(quickSheet) }, icon('bolt'), h('span', h('b', 'Quick workout'), h('small', 'Made for you now'))),
        h('button.quick-btn', { type: 'button', onclick: go(() => ctx.quickCardio()) }, icon('run'), h('span', h('b', 'Log cardio'), h('small', 'Any activity')))),
      todo.length ? h('div.stack.tight', h('h3.group', 'From your week'), h('p.small.muted', planned ? 'It swaps places with today\'s workout, this week only.' : 'It moves to today, this week only.'), todo.map(row)) : null,
      did.length ? h('div.stack.tight', h('h3.group', 'Already done this week'), did.map(row)) : null);
  });
}

/** What's in today's workout. Tap an exercise for its how-to, and start with it if you like. */
function exercisesSheet(ctx, s) {
  sheet(s.name, h('div.stack',
    h('p.small.muted', 'Tap an exercise to see how to do it.'),
    h('div.stack.tight', sessionLines(ctx.state, s))));
}

function sessionCard(ctx, s) {
  const st = ctx.state;
  const done = workoutForSession(st, s.id);
  const resume = st.activeWorkout?.sessionId === s.id;
  const cardio = s.kind === 'cardio';
  const mins = cardio ? s.minutes : sessionMinutes(s);
  const muscles = [...new Set((s.exercises || []).slice().sort((a, b) => b.sets - a.sets).map((e) => e.muscle))];
  // Most names already say what's trained; only spell it out when they don't.
  const named = muscleGroups(muscles).every((m) => s.name.toLowerCase().includes(m.toLowerCase()));
  const act = (ic, label, aria, run) => h('button.act', { type: 'button', 'aria-label': aria, onclick: run }, icon(ic), label);
  const lifted = done ? S.workoutVolume(done) : null;
  const facts = (done
    ? [done.durationSec ? fmtDuration(done.durationSec) : null, lifted.sets ? `${lifted.sets} set${lifted.sets > 1 ? 's' : ''}` : null, lifted.volume ? fmtVolume(lifted.volume, st.settings.units) : null]
    : [`${mins} min`, cardio ? actName(st, s.cardio[0].activityId) : `${s.exercises.length} exercises`, s.test ? 'Test day' : null]).filter(Boolean).join(' · ');
  const acts = [
    cardio ? null : done ? act('list', 'Exercises', 'See exercises', () => exercisesSheet(ctx, s))
      : act('edit', 'Edit', 'Edit muscles and exercises', () => (resume ? ctx.editMuscles() : editSession(weekStart(s.date), s.id, { startWith: (exId) => ctx.startWorkout(s.id, { first: exId }) }))),
    !cardio && !done && !resume && mins > 20 ? act('timer', 'Shorten', 'Short on time? Shorten this workout', () => shortSheet(ctx, s)) : null,
    !cardio && !done && !resume && !s.test && st.profiles.length > 1 ? placeAct(st, s, act) : null,
  ].filter(Boolean);
  return h('section.card.hero', { class: [cardio ? 'cardio' : '', done ? 'is-done' : ''].join(' '), 'aria-label': `Today: ${s.name}` },
    h('div.hero-top',
      h('div.grow', h('div.eyebrow', done ? h('span.done-tag', icon('check'), 'Done today') : `Today${s.startTime ? ` · ${s.startTime}` : ''} · ${profileOf(st, s.profileId).name}`), h('h2.hero-title', s.name),
        cardio || named ? null : h('div.small.muted', muscleText(muscles)),
        h('div.facts.num', facts)),
      cardio ? h('span.hero-ic', actIcon(s.cardio[0].activityId, '.xl')) : bodyFig(sessionLevels(st, s), '.hero-fig', `Works ${muscleText(muscles, 10)}`)),
    done ? null : h('button.btn.primary.block.big', { type: 'button', 'data-resume': resume ? '' : null, onclick: () => ctx.startWorkout(s.id) }, icon('play'), resume ? 'Resume workout' : cardio ? 'Start cardio' : 'Start workout'),
    acts.length ? h('div.acts.plain-acts', acts) : null);
}

const atPlace = (name) => (/^home$/i.test(name) ? 'At home' : /^gym$/i.test(name) ? 'At the gym' : `At ${name}`);

/** Not where it was planned today: same workout, with what's there. One tap when there's only one other place. */
function placeAct(st, s, act) {
  const go = (p) => changePlace(weekStart(s.date), s.id, p.id);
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
    h('h2.hero-title', 'Your week, planned for you'),
    h('ul.points',
      point('plan', 'Pick days and muscles', 'Exercises are filled in. Change anything.'),
      point('check', 'Tap once per set', 'Weights and rest times are set for you.'),
      point('progress', 'See yourself improve', 'Everything stays on this phone.')),
    h('button.btn.primary.block.big', { type: 'button', onclick: () => setupWizard({ first: true }) }, 'Set up my plan'),
    h('div.row.nowrap.even',
      h('button.link-btn', { type: 'button', onclick: () => ctx.commit((s) => { s.onboarded = true; }) }, 'Not now'),
      ctx.state.metrics.length ? null : h('button.link-btn', { type: 'button', onclick: () => {
        const { settings, user } = store.get();
        const demo = withSampleData({ ...defaults(), user: clone(user) }, todayFn());
        demo.settings.theme = settings.theme;
        store.replace(demo);
        toast('Showing example data. Erase it in Settings.', { ms: 6000 });
      } }, 'See an example')));
}
