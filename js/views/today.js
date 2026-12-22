// Home: progress and streak, today's session, quick workout, quests, week, badges.
import { h, bar, sheet, toast, segmented } from '../ui.js';
import { today as todayFn, weekStart, addDays, fmtDate, daysBetween, WEEKDAY_SHORT } from '../util.js';
import { MUSCLES } from '../data.js';
import { XP, setGoal, liftGains } from '../game.js';
import { milestones, nextMilestones } from '../milestones.js';
import { weeklyTargets } from '../engine.js';
import { volumeLevels } from '../bodymap.js';
import { quickSheet } from './quick.js';
import { rebuildWeek } from './plan.js';
import * as S from '../stats.js';
import * as W from '../weight.js';
import { fromKg, fmtBodyWeight } from '../units.js';
import { checkInSheet } from './progress.js';
import { planFor, weekStrip, sessionLines, profileOf, sessionMinutes, workoutForSession, dayLabel, game, icon, exIcon, actIcon, bodyFig, sessionLevels, muscleText, exName, exById, actName } from './common.js';

/** Extra cards other modules add (summary, banners). Each: (ctx, {today, wk}) => Node|null */
export const extras = { top: [], bottom: [] };

let showAllBanners = false;

const greeting = (hour) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');

export function render(root, ctx) {
  const st = ctx.state;
  const today = todayFn();
  const wk = weekStart(today);
  const plan = planFor(st, wk);
  const hi = greeting(new Date().getHours());
  ctx.setTitle(st.user.name ? `${hi}, ${st.user.name}` : hi);
  const stack = h('div.stack.home');
  root.append(stack);

  if (!st.onboarded && !Object.keys(st.plans).length && !st.workouts.length) {
    stack.append(welcomeCard(ctx), quickButtons(ctx));
    return;
  }
  const g = game(st, today);

  stack.append(playerCard(ctx, g));

  // Today's session.
  const todays = (plan?.sessions || []).filter((s) => s.date === today && !s.skipped);
  if (!plan) {
    stack.append(h('div.card.hero', h('h2', 'No plan this week'), h('p.muted', 'Build this week\'s plan, or jump straight into a quick workout.'),
      h('a.btn.primary.block.big', { href: '#/plan' }, 'Plan my week')));
  } else if (!todays.length) stack.append(restCard(ctx, plan, today));
  for (const s of todays) stack.append(sessionCard(ctx, s));
  stack.append(quickButtons(ctx), questCard(g));

  // One suggestion at a time; the rest are a tap away.
  const nextWeek = planFor(st, addDays(wk, 7));
  const banners = [
    ...extras.top.map((f) => f(ctx, { today, wk })),
    weighInNudge(st, today),
    plan && !nextWeek && today >= addDays(wk, 4) ? h('div.banner.info', h('strong', 'Plan next week'), h('span.small', st.routine?.active ? 'Your own plan is ready to go.' : 'Your settings are pre-filled from this week.'),
      h('a.btn.small', { href: '#/plan/' + addDays(wk, 7) }, 'Plan next week')) : null,
    ...extras.bottom.map((f) => f(ctx, { today, wk })),
  ].filter(Boolean);
  if (banners.length) {
    stack.append(banners[0]);
    if (banners.length > 1) {
      if (showAllBanners) stack.append(...banners.slice(1));
      stack.append(h('button.link-btn', { type: 'button', 'aria-expanded': String(showAllBanners), onclick: () => { showAllBanners = !showAllBanners; ctx.rerender(); } },
        showAllBanners ? 'Show fewer suggestions' : `${banners.length - 1} more suggestion${banners.length > 2 ? 's' : ''}`));
    }
  }

  stack.append(weekCard(ctx, plan, g, today, wk));
  const pc = progressCard(st, today);
  if (pc) stack.append(pc);
  stack.append(badgeCard(st));
}

// ---------- Home cards ----------

/** Ring of training days this week. */
function dayRing(days, goal) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, days / goal);
  return h('div.ring', { class: pct >= 1 ? 'full' : '', html: `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}"/>${days ? `<circle class="v" cx="32" cy="32" r="${r}" stroke-dasharray="${pct * c} ${c}" transform="rotate(-90 32 32)"/>` : ''}</svg><div><b>${days}/${goal}</b><span>days</span></div>` });
}

function playerCard(ctx, g) {
  const left = Math.max(0, g.week.goal - g.week.days);
  const msg = g.week.hit ? 'Weekly goal met. Anything more is a bonus.' : g.week.days ? `${left} more day${left > 1 ? 's' : ''} ${g.streak ? `to make it ${g.streak + 1} weeks in a row` : 'to start a streak'}.` : g.streak ? `Train ${g.week.goal} days to reach a ${g.streak + 1}-week streak.` : `Train ${g.week.goal} days this week to start a streak.`;
  return h('section.card.player', { 'aria-label': 'Your progress' },
    h('button.icon-btn', { type: 'button', 'aria-label': `${g.week.days} of ${g.week.goal} training days this week. Change weekly goal`, onclick: () => goalSheet(ctx, g) }, dayRing(g.week.days, g.week.goal)),
    h('div.grow.stack.tight',
      h('div.row.between.nowrap', h('strong', `Level ${g.level}`),
        h('button.streak', { type: 'button', class: g.streak ? 'on' : '', 'aria-label': `${g.streak} week streak. How it works`, onclick: () => rulesSheet(g) }, icon('flame'), h('b.num', String(g.streak)), g.shields ? h('span.shields', Array.from({ length: g.shields }, () => icon('shield'))) : null)),
      h('div.xp-bar', { role: 'progressbar', 'aria-label': 'XP to next level', 'aria-valuemin': '0', 'aria-valuemax': String(g.need), 'aria-valuenow': String(g.into) }, h('i', { style: { width: `${(g.into / g.need) * 100}%` } })),
      h('div.small.muted.num', `${g.title} · ${g.into} / ${g.need} XP`),
      h('div.small', msg)));
}

function goalSheet(ctx, g) {
  let n = g.week.goal;
  sheet('Weekly goal', (close) => h('div.stack',
    h('p.muted', 'How many days a week do you want to train? Pick something you can hit most weeks. Past weeks keep the goal they had.'),
    segmented({ label: 'Days per week', value: n, options: [1, 2, 3, 4, 5, 6, 7].map((v) => ({ value: v, label: String(v) })), onChange: (v) => { n = v; } }),
    h('button.btn.primary.block', { type: 'button', onclick: () => { close(); ctx.commit((s) => { s.game = { goals: setGoal(s.game.goals, weekStart(todayFn()), n), custom: true }; }); } }, 'Save')));
}

function rulesSheet(g) {
  const row = (label, v) => h('div.row.between', h('span', label), h('strong.num', v));
  sheet('Streak and XP', h('div.stack',
    h('p', h('strong', `${g.streak}-week streak. `), g.best > g.streak ? `Your best is ${g.best}. ` : '', 'A week counts when you hit your weekly goal, so rest days never break it.'),
    h('p', 'Every 4 good weeks earns a shield, up to 2. A shield covers one missed week, for holidays or illness.'),
    h('div.card.flat', row('Training day', `${XP.trainingDay} XP`), row('Each working set', `${XP.set} XP`), row('Each cardio minute', `${XP.cardioMin} XP`), row('Personal record', `${XP.pr} XP`), row('Planned session done', `${XP.planned} XP`), row('Weekly goal met', `${XP.weekGoal} XP`), row('Other quests', `${XP.quest} XP each`)),
    h('p.small.muted', `Sets count up to ${XP.setCap} per workout and cardio up to ${XP.cardioCap} minutes a day, so doing far too much earns nothing extra.`)));
}

function quickButtons(ctx) {
  return h('div.quick-row',
    h('button.quick-btn.main', { type: 'button', onclick: () => quickSheet() }, icon('bolt'), h('span', h('b', 'Quick workout'), h('small', 'Made for you now'))),
    h('button.quick-btn', { type: 'button', onclick: () => ctx.quickCardio() }, icon('run'), h('span', h('b', 'Log cardio'), h('small', 'Any activity'))));
}

function restCard(ctx, plan, today) {
  const st = ctx.state;
  const next = plan.sessions.find((s) => s.date > today && !s.skipped);
  return h('div.card.hero',
    h('div.row.between.nowrap', h('div', h('div.eyebrow', 'Today'), h('h2', 'Rest day'), h('p.muted', next ? `Next: ${next.name}, ${dayLabel(next.date, today).toLowerCase() === 'tomorrow' ? 'tomorrow' : fmtDate(next.date, { weekday: true })}.` : 'No more sessions this week. Nice work.')),
      next?.kind === 'lift' ? bodyFig(sessionLevels(st, next), '.small-fig') : null));
}

function questCard(g) {
  const ic = { days: 'plan', sets: 'check', pr: 'trophy', muscles: 'target', cardio: 'heart', legs: 'walk', checkin: 'progress' };
  return h('section.card', { 'aria-label': 'Weekly quests' },
    h('div.card-head', h('h3', 'This week\'s quests'), h('span.small.muted', `${g.quests.filter((q) => q.done).length} of ${g.quests.length} done`)),
    g.quests.map((q) => h('div.quest', { class: q.done ? 'done' : '' },
      h('span.quest-ic', icon(q.done ? 'check' : ic[q.id])),
      h('div.grow', h('div.row.between.nowrap', h('span', q.title), h('span.xp-tag.num', `+${q.xp} XP`)),
        h('div.row.nowrap', bar(q.value, q.target, { cls: q.done ? '.good' : '.xp', label: q.title }), h('span.tiny.muted.num', `${q.value}/${q.target}`))))));
}

function weekCard(ctx, plan, g, today, wk) {
  const st = ctx.state;
  const worked = MUSCLES.filter((m) => g.week.muscles[m]);
  const targets = plan && !plan.own ? weeklyTargets(plan.goal, plan.focus) : null;
  const levels = targets ? Object.fromEntries(worked.map((m) => [m, Math.min(3, Math.max(1, Math.ceil((g.week.muscles[m] / targets[m].min) * 3)))])) : volumeLevels(g.week.muscles);
  const kids = [h('div.card-head', h('h3', 'This week'), h('a.small', { href: '#/plan' }, plan ? 'See plan' : 'Build plan')), weekStrip(st, wk, today),
    h('div.muscle-week', bodyFig(levels, '.mid', worked.length ? `Trained this week: ${muscleText(worked, 10)}` : 'Nothing trained yet this week'),
      h('div.stack.tight', h('strong', worked.length ? 'Muscles trained' : 'Your muscle map'), h('div.small.muted', worked.length ? `${muscleText(worked, 10)}.` : 'Fills in as you train this week.'), worked.length ? h('div.legend', h('span', h('i.swatch.l1'), 'Started'), h('span', h('i.swatch.l3'), 'On target')) : null))];
  if (plan?.cardioTargetMin || st.weightGoal?.active) {
    const mins = S.cardioMinutes(st.workouts, wk, addDays(wk, 6));
    const target = plan?.cardioTargetMin || 0;
    kids.push(h('div.vol-row', h('span', 'Cardio'), bar(mins, Math.max(target, mins, 1), { cls: '.cardio', label: 'Cardio minutes this week' }), h('span.num.small', `${mins}/${target} min`)));
    const steps = st.metrics.filter((m) => Number.isFinite(m.stepsAvg)).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    const stepT = plan?.stepTarget || st.weightGoal?.levels?.steps;
    if (stepT) kids.push(h('div.vol-row', h('span', 'Steps/day'), bar(steps?.stepsAvg || 0, stepT, { cls: steps && steps.stepsAvg >= stepT ? '.good' : '', label: 'Average daily steps' }),
      h('span.num.small', `${steps ? Math.round(steps.stepsAvg / 100) / 10 + 'k' : '–'}/${stepT / 1000}k`)));
  }
  return h('section.card', { 'aria-label': 'This week' }, kids);
}

function spark(series) {
  const ys = series.map((p) => p.y);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const pts = ys.map((y, i) => `${(2 + (i / (ys.length - 1)) * 76).toFixed(1)},${(22 - ((y - lo) / (hi - lo || 1)) * 18).toFixed(1)}`);
  return h('span.spark', { html: `<svg viewBox="0 0 80 26" aria-hidden="true"><polyline points="${pts.join(' ')}"/></svg>` });
}

/** What's improving: lifts and the weight goal. */
function progressCard(st, today) {
  const u = st.settings.units;
  const gains = liftGains(st.workouts, today);
  const wg = st.weightGoal?.active ? st.weightGoal : null;
  if (!gains.length && !wg) return null;
  const avg7 = wg ? S.recentAverage(S.metricSeries(st.metrics, 'weightKg'), today, 7) : null;
  const pct = wg ? W.progressPct(wg, avg7) : 0;
  return h('section.card', { 'aria-label': 'Getting stronger' },
    h('div.card-head', h('h3', gains.length ? 'Getting stronger' : 'Weight goal'), h('a.small', { href: '#/progress' }, 'All progress')),
    gains.map((g) => h('div.ex-line.tall', exIcon(exById(st, g.exId)), h('span.grow', h('div.ex-name', exName(st, g.exId)), h('div.small.muted.num', `Est. max ${Math.round(fromKg(g.from, u))} → ${Math.round(fromKg(g.to, u))} ${u}`)), spark(g.series), h('strong.good.num', `+${Math.round(g.pct)}%`))),
    gains.length ? h('div.tiny.muted', 'Last 8 weeks') : null,
    wg ? h('div.stack.tight', h('div.row.between', h('span.small', `Weight: ${avg7 !== null ? fmtBodyWeight(avg7, u) : '–'} → ${fmtBodyWeight(wg.targetKg, u)}`), h('strong.small.num', `${Math.round(pct)}%`)), bar(pct, 100, { cls: '.good', label: 'Progress to weight target' })) : null);
}

function badgeCard(st) {
  const ic = { consistency: 'medal', strength: 'trophy', cardio: 'heart', body: 'target' };
  const got = milestones({ workouts: st.workouts, metrics: st.metrics, weightGoal: st.weightGoal }).reverse();
  const next = nextMilestones(st);
  const badge = (b, sub, cls = '') => h('div.badge-tile' + cls, h('span.badge-ic', { class: b.kind }, icon(ic[b.kind])), h('b', b.title), sub);
  return h('section.card', { 'aria-label': 'Badges' },
    h('div.card-head', h('h3', 'Badges'), h('span.small.muted', `${got.length} earned`)),
    h('div.badge-shelf', { tabindex: '0', role: 'group', 'aria-label': 'Badges, next ones first' },
      next.map((b) => badge(b, h('div.stack.tight', bar(b.value, b.target, { cls: '.xp', label: b.title }), h('small', b.target - b.value < 1000 && b.id !== 'volume' ? `${b.target - b.value} to go` : `${b.pct}%`)), '.locked')),
      got.slice(0, 8).map((b) => badge(b, h('small', fmtDate(b.date))))));
}

/** Not enough time today: cut the session down, keep the most important work. */
function shortSheet(ctx, s) {
  const full = sessionMinutes(s);
  sheet('Short on time?', (close) => h('div.stack',
    h('p.muted', `${s.name} takes about ${full} minutes. Pick what you have and it keeps the most important lifts, with shorter rests. Your plan stays the same.`),
    h('div.chip-grid', [15, 20, 30, 45].filter((m) => m < full).map((m) => h('button.btn', { type: 'button', onclick: () => { close(); ctx.startWorkout(s.id, { minutes: m }); } }, `${m} min`)))));
}

function sessionCard(ctx, s) {
  const st = ctx.state;
  const done = workoutForSession(st, s.id);
  const resume = st.activeWorkout?.sessionId === s.id;
  const cardio = s.kind === 'cardio';
  const mins = cardio ? s.minutes : sessionMinutes(s);
  const fin = (s.cardio || []).find((c) => c.finisher);
  const muscles = [...new Set((s.exercises || []).slice().sort((a, b) => b.sets - a.sets).map((e) => e.muscle))];
  return h('section.card.hero', { class: [cardio ? 'cardio' : '', done ? 'is-done' : ''].join(' '), 'aria-label': `Today: ${s.name}` },
    h('div.row.between.nowrap',
      h('div.grow', h('div.eyebrow', done ? 'Done today' : `Today${s.startTime ? ` · ${s.startTime}` : ''} · ${profileOf(st, s.profileId).name}`), h('h2.hero-title', s.name),
        h('div.muted', cardio ? `${actName(st, s.cardio[0].activityId)} · ${mins} min` : `${mins} min · ${s.exercises.length} exercises${fin ? ' · cardio finisher' : ''}`),
        cardio ? null : h('div.small', muscleText(muscles))),
      cardio ? actIcon(s.cardio[0].activityId, '.xl') : bodyFig(sessionLevels(st, s), '.hero-fig', `Works ${muscleText(muscles, 10)}`)),
    done ? h('div.row', h('span.tick-mark', icon('check')), h('strong', 'Session complete')) : h('button.btn.primary.block.big', { type: 'button', onclick: () => ctx.startWorkout(s.id) }, icon('play'), resume ? 'Resume workout' : cardio ? 'Start cardio' : 'Start workout'),
    cardio ? null : h('div.hero-links',
      h('button.link-btn', { type: 'button', onclick: () => sheet(s.name, h('div.stack.tight', sessionLines(st, s))) }, 'See exercises'),
      !done && !resume && mins > 20 ? h('button.link-btn', { type: 'button', onclick: () => shortSheet(ctx, s) }, 'Short on time?') : null));
}

// ---------- First-run setup ----------

function welcomeCard(ctx) {
  return h('div.card.accent',
    h('h2', 'Welcome'),
    h('p', 'Answer three quick questions and your first week of training is planned for you. You can change everything later.'),
    h('button.btn.primary.block', { type: 'button', onclick: () => setupWizard(ctx) }, 'Get started'),
    h('button.btn.ghost.block', { type: 'button', onclick: () => ctx.commit((s) => { s.onboarded = true; }) }, 'Skip, I\'ll set it up myself'),
    h('p.tiny.muted', 'Or look around first: More > Settings > Load sample data.'));
}

function setupWizard(ctx) {
  const d = { name: ctx.state.user.name || '', goal: 'general', days: [1, 3, 5], minutes: 60, where: 'gym' };
  let step = 0;
  const body = h('div.stack');
  const chips = (opts, isOn, onTap) => h('div.row', opts.map(([v, label]) => h('button.chip', { type: 'button', 'aria-pressed': String(isOn(v)), onclick: () => { onTap(v); draw(); } }, label)));
  const draw = () => {
    const steps = [
      () => [h('h3', 'What\'s your main goal?'),
        h('div.stack.tight', [['muscle', 'Build muscle', 'Moderate weights, 6–15 reps'], ['strength', 'Get stronger', 'Heavier weights, 3–10 reps'], ['general', 'General fitness', 'A bit of both, shorter rests']].map(([v, t, sub]) =>
          h('button.list-btn', { type: 'button', 'aria-pressed': String(d.goal === v), style: d.goal === v ? { color: 'var(--accent)' } : undefined, onclick: () => { d.goal = v; draw(); } },
            h('span', h('div.ex-name', t), h('div.small.muted', sub)), h('span', d.goal === v ? '✓' : '')))),
        h('div.field', h('label', { for: 'wiz-name' }, 'Your name (optional)'), h('input#wiz-name', { type: 'text', value: d.name, oninput: (e) => { d.name = e.target.value; } }))],
      () => [h('h3', 'Which days can you train?'), h('p.small.muted', 'Pick 2 to 6. Days can change week to week.'),
        chips([1, 2, 3, 4, 5, 6, 7].map((w) => [w, WEEKDAY_SHORT[w - 1]]), (w) => d.days.includes(w), (w) => { d.days = d.days.includes(w) ? d.days.filter((x) => x !== w) : [...d.days, w].sort(); }),
        h('h3', 'How long per session?'),
        chips([30, 45, 60, 90].map((m) => [m, `${m} min`]), (m) => d.minutes === m, (m) => { d.minutes = m; })],
      () => [h('h3', 'Where do you train?'),
        chips([['gym', 'Gym'], ['home', 'Home']], (v) => d.where === v, (v) => { d.where = v; }),
        h('p.small.muted', d.where === 'home' ? 'Home assumes dumbbells, a bench, a pull-up bar and bodyweight. Edit it in More > Equipment profiles.' : 'Gym assumes the usual equipment. You can make a Home profile for some days later.')],
    ];
    const valid = step !== 1 || (d.days.length >= 2 && d.days.length <= 6);
    body.replaceChildren(h('div.stack',
      h('div.tiny.muted', `Step ${step + 1} of 3`),
      ...steps[step](),
      !valid ? h('div.small.warn', 'Pick between 2 and 6 days.') : null,
      h('div.row.between',
        step ? h('button.btn', { type: 'button', onclick: () => { step--; draw(); } }, 'Back') : h('span'),
        h('button.btn.primary', { type: 'button', disabled: !valid, onclick: () => { if (step < 2) { step++; draw(); } else finishSetup(ctx, d, close); } }, step < 2 ? 'Next' : 'Build my week'))));
  };
  draw();
  const close = sheet('Set up', body);
}

function finishSetup(ctx, d, close) {
  const wk = weekStart(todayFn());
  ctx.commit((s) => {
    s.user.name = d.name.trim();
    s.builder = { ...s.builder, goal: d.goal, days: d.days.map((w) => ({ weekday: w, profileId: d.where, minutes: d.minutes, startTime: '18:00' })) };
    s.game = { goals: setGoal([], wk, d.days.length), custom: false };
    s.onboarded = true;
  }, { silent: true });
  const plan = rebuildWeek(wk);
  if (!plan.sessions.some((x) => x.date >= todayFn())) {
    rebuildWeek(addDays(wk, 7));
    toast('This week\'s days have passed, so next week is planned too.');
  }
  close();
}

function weighInNudge(st, today) {
  if (!st.weightGoal?.active) return null;
  const s = S.metricSeries(st.metrics, 'weightKg');
  const last = s[s.length - 1];
  if (last && daysBetween(last.x, today) < 3) return null;
  return h('div.banner.info', h('strong', 'Time for a weigh-in'),
    h('span.small', last ? `Last weigh-in ${fmtDate(last.x)}. The trend needs 3 or more a week.` : 'Log your weight to start the trend.'),
    h('button.btn.small', { type: 'button', onclick: () => checkInSheet() }, 'Check in'));
}
