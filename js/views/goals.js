// Strength goals: setting one, how it's going, and the week-by-week path. The rules are in ../goals.js.
import { h, sheet, toast, field, numInput, bar } from '../ui.js';
import * as store from '../store.js';
import * as G from '../goals.js';
import { applyEdits, describe } from '../coach.js';
import { epley } from '../stats.js';
import { isTimed } from '../data.js';
import { countText, fmtWeight, fromKg, toKg, usesWeight } from '../units.js';
import { today as todayFn, addDays, daysBetween, fmtDate, weekStart, parseNum, round, uid } from '../util.js';
import { exById, exIcon, exName, icon, library } from './common.js';
import { changePlan, coachArgs } from './coach.js';
import { lastDone, upNext } from '../rotation.js';
import { goalFor } from '../streak.js';

const fmtGoal = (g, v, u) => (g.kind === 'reps' ? countText(Math.round(v), isTimed(g.exId)) : fmtWeight(v, u));
export const goalTitle = (st, g) => `${exName(st, g.exId)}: ${fmtGoal(g, g.target, st.settings.units)}`;
const args = (st, today) => ({ workouts: st.workouts, today, goals: G.activeGoals(st.liftGoals), away: st.away });
/** `first`: for one that starts from none, how close the first is. */
export function goalStatus(st, g, today) {
  const s = G.status(g, args(st, today));
  const first = G.fromNone(g, st.workouts) ? howClose(st, g, today) : null;
  return first ? { ...s, first, state: first.ready && s.state !== 'late' ? 'ready' : s.state } : s;
}
const howClose = (st, g, today) => G.firstOne(g, { ...st, library: library(st), today });

/** Why it's worth a try, in a sentence. */
export function readyText(st, r) {
  const u = st.settings.units;
  if (r.why === 'strength') return `Your ${exName(st, r.lift).toLowerCase()} points to about ${near(r.have, u)}, and a first one can come from about ${near(r.need, u)} at your weight.`;
  if (r.why === 'gain') return `Lifts for the same muscles are up about ${Math.round(r.gain.pct)}% since you started.`;
  return 'You\'ve been building up to it for a while, so it\'s worth a go.';
}
/** Whole numbers: these are estimates. */
const near = (kg, u) => `${Math.round(fromKg(kg, u))} ${u}`;

/** How far off, while it's too soon. */
function buildingText(st, r) {
  const u = st.settings.units;
  if (r.have && r.need) return `Your ${exName(st, r.lift).toLowerCase()} is at about ${near(r.have, u)} for one rep. From about ${near(r.need, u)}, you try a full one.`;
  if (r.have && !r.weight) return 'Building strength. Add your weight with Check in to see how close you are.';
  return 'Building strength. You\'ll be asked to try a full one when your lifts have moved up.';
}

/** Then and now for the lifts that work the same muscles. */
export function liftsList(st, gain, title) {
  if (!gain?.lifts.length) return null;
  const u = st.settings.units;
  const v = (x, n) => (x.body ? countText(Math.round((n - 1) * 30)) : near(n, u));
  return h('div', h('h3', title), gain.lifts.slice(0, 5).map((x) => h('div.week-line', h('span.grow', exName(st, x.exId)),
    h('span.small.num', { class: x.pct >= 1.5 ? 'good' : 'muted' }, `${v(x, x.was)} → ${v(x, x.now)}`))), h('p.tiny.muted', 'Weights are what you could lift once, worked out from your sets.'));
}
/** Test weeks and lighter weeks come from goals, so what's next follows a change. */
const saveGoals = (fn, edits = []) => changePlan(edits, (s) => { s.liftGoals = fn(s.liftGoals); });

const STATE = {
  reached: ['good', 'Done'], ready: ['good', 'Ready to test'], on_track: ['good', 'On track'], behind: ['warn', 'Behind'], late: ['warn', 'Date passed'], new: ['', 'Just started'],
};
const PAUSED = { resting: 'Paused: resting this lift', away: 'Paused: away' };

function stateBadge(st, g, s, today) {
  const p = G.pausedNow(g, { resting: st.resting, away: st.away, today });
  const [cls, label] = p ? ['', PAUSED[p]] : s.first?.ready && s.state === 'ready' ? ['good', 'Worth a try'] : STATE[s.state];
  return h('span.badge' + (cls ? '.' + cls : ''), label);
}

/** This week's number, and a set that would show it. */
function thisWeek(st, g, s) {
  const u = st.settings.units;
  if (s.next.kind !== 'test' && s.next.kind !== 'away' && G.fromNone(g, st.workouts)) {
    return s.first?.ready ? `${readyText(st, s.first)} Your next workout for those muscles asks you.` : s.first ? buildingText(st, s.first) : '';
  }
  if (s.next.kind === 'test') return 'This is test week. Your first session with it is the day.';
  if (s.next.kind === 'light') return 'A lighter week. Recover, then push on.';
  if (s.next.kind === 'away') return 'You\'re away this week.';
  if (g.kind === 'reps') return `This week: aim for ${countText(Math.max(s.next.value, g.start === 0 ? Math.min(s.now, g.target) : 0), isTimed(g.exId))} in one set.`;
  const set = G.asSet(s.next.value, exById(st, g.exId), u);
  return `This week: aim for about ${fmtWeight(set.kg, u)} × ${set.reps}.`;
}

// ---------- Cards ----------

/** Full card for Progress. */
export function goalProgressCard(st, g, today) {
  const u = st.settings.units;
  const s = goalStatus(st, g, today);
  const live = !['reached', 'late'].includes(s.state);
  return h('section.card', { 'aria-label': `Goal: ${goalTitle(st, g)}` },
    h('div.row.between.nowrap', h('h2', goalTitle(st, g)), stateBadge(st, g, s, today)),
    h('div.stack.tight', bar(s.pct, 100, { cls: '.good.thick', label: `Progress to ${goalTitle(st, g)}` }),
      h('div.row.between.small', h('span', h('b.num', fmtGoal(g, g.start, u)), h('span.muted', ` ${fmtDate(g.from)}`)), h('b.num', `${Math.round(s.pct)}%`), h('span', h('b.num', fmtGoal(g, g.target, u)), h('span.muted', ` ${fmtDate(g.by)}`)))),
    h('p.small', s.now === 0 ? '' : `Now about ${fmtGoal(g, s.now, u)}${g.kind === 'reps' ? '' : ' for one rep'}. `, h('span.muted', live ? thisWeek(st, g, s) : s.state === 'reached' ? 'You did it.' : 'Pick a new date or finish it.')),
    h('div.row.even', h('button.btn', { type: 'button', onclick: () => weeksSheet(g.id) }, 'Week by week'), h('button.btn', { type: 'button', onclick: () => goalSheet({ id: g.id }) }, 'Change')));
}

/** One line for Home: the goal the plan works towards. Amber when it needs a look, green once it's there. */
export function goalLine(st, today) {
  const gs = G.activeGoals(st.liftGoals);
  const g = gs.find((x) => x.plan) || gs[0];
  if (!g) return null;
  const s = goalStatus(st, g, today);
  const u = st.settings.units;
  const path = `${g.kind === 'reps' ? Math.round(s.now) : fmtWeight(s.now, u).replace(` ${u}`, '')} → ${fmtGoal(g, g.target, u)}`;
  const tone = { behind: 'warn', late: 'warn', ready: 'good', reached: 'good' }[s.state];
  return { text: exName(st, g.exId), value: h('b.num' + (tone ? `.${tone}` : ''), path), label: `Goal: ${exName(st, g.exId)}, ${path}. ${STATE[s.state][1]}`, open: () => weeksSheet(g.id) };
}

/** A suggested goal: the number, the date and what it's based on. Nothing changes until it's started. */
function ideaRow(st, g, today) {
  const u = st.settings.units;
  const month = g.kind === 'reps' ? round(g.own * 4, 0) : round(fromKg(g.own * 4, u), 1);
  const why = g.now === 0 ? 'Your lifts suggest you\'re close to your first' : `Now ${fmtGoal(g, g.now, u)}${month > 0 ? `, up ${month} a month` : ''}`;
  const name = exName(st, g.exId);
  return h('div.idea', h('button.nav-row', { type: 'button', onclick: () => goalSheet({ exId: g.exId, start: g.now === 0 ? 0 : null }) }, exIcon(exById(st, g.exId)),
    h('span.grow', h('b', name), h('span.small.block', h('b.num.accent-text', fmtGoal(g, g.target, u)), ` by ${fmtDate(g.by)}`), h('span.small.muted.block', why))),
  h('button.icon-btn', { type: 'button', 'aria-label': `Don't suggest ${name}`, onclick: () => {
    store.commit((s) => { s.dismissed[`goal:${g.exId}`] = today; });
    toast(`${name} won't be suggested for a while`, { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { delete s.dismissed[`goal:${g.exId}`]; }) });
  } }, icon('close')));
}

/** A way to add a goal, with some worked out from recent training, or what one is for if there are none yet. */
export function newGoal(st, today) {
  const n = G.activeGoals(st.liftGoals).length;
  if (n >= G.MAX_GOALS) return null;
  const ideas = G.suggestGoals({ workouts: st.workouts, goals: st.liftGoals, library: library(st), routine: st.routine, resting: st.resting, dismissed: st.dismissed, focus: st.builder.focus, metrics: st.metrics, profiles: st.profiles, today, units: st.settings.units });
  if (ideas.length) return h('section.card', { 'aria-label': 'Suggested goals' },
    h('div', h('h2', n ? 'More goals for you' : 'Goals for you'), h('p.small.muted.sub', 'Worked out from your recent sets. Tap one to check or change it before you start.')),
    h('div', ideas.map((g) => ideaRow(st, g, today))),
    h('button.btn.block', { type: 'button', onclick: () => goalSheet() }, icon('plus'), 'Set your own'));
  if (n) return h('button.btn.block', { type: 'button', onclick: () => goalSheet() }, icon('plus'), 'Add another goal');
  return h('section.card', { 'aria-label': 'Strength goals' },
    h('div', h('h2', 'Strength goals'), h('p.small.muted.sub', 'Aim for a number, like a 100 kg bench by June. Your plan works towards it. Once you\'ve done a lift a few times, goals are suggested here.')),
    h('button.btn.block', { type: 'button', onclick: () => goalSheet() }, icon('target'), 'Set a goal'));
}

const KIND = { light: 'Lighter week', away: 'Away', test: 'Test day' };

/** The path: what each week should look like, and how it went. */
export function weeksSheet(id) {
  const st = store.get();
  const today = todayFn();
  const g = st.liftGoals.find((x) => x.id === id);
  if (!g) return;
  const u = st.settings.units;
  const a = args(st, today);
  const s = goalStatus(st, g, today);
  const wk = weekStart(today);
  const series = G.goalSeries(g, st.workouts);
  const ex = exById(st, g.exId);
  const none = G.fromNone(g, st.workouts);
  // Got the first one early: no more weeks that ask for none.
  const row = (w0) => {
    const m = g.start === 0 && !none && w0.wk >= wk ? { ...w0, value: Math.max(1, w0.value) } : w0;
    const best = Math.max(0, ...series.filter((p) => p.x >= m.wk && p.x <= addDays(m.wk, 6)).map((p) => p.y));
    const past = m.wk < wk;
    const set = g.kind === 'kg' ? G.asSet(m.value, ex, u) : null;
    // Before the first full one, what counts is the build-up getting done.
    const zero = g.start === 0 && m.value === 0;
    const n = zero ? st.workouts.filter((w) => w.date >= m.wk && w.date <= addDays(m.wk, 6) && w.exercises.some((e) => exById(st, e.exId)?.primary === ex.primary)).length : 0;
    const what = m.kind === 'test' && !g.plan ? 'Goal date' : KIND[m.kind] || (zero ? 'Building strength' : g.kind === 'reps' ? countText(m.value, isTimed(g.exId)) : `${fmtWeight(set.kg, u)} × ${set.reps}`);
    return h('div.week-line', { 'aria-current': m.wk === wk ? 'true' : undefined },
      h('span.grow', h('span.block', { class: m.wk === wk ? 'accent-text' : '' }, m.wk === wk ? 'This week' : fmtDate(m.wk)), h('span.small.muted.block', what)),
      zero && !best ? h('span.small', { class: n ? 'good' : 'muted' }, n ? `done ${n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`}` : past ? 'not done' : '')
        : best && (past || m.wk === wk) ? h('span.small.num', { class: best >= m.value * 0.985 ? 'good' : 'muted' }, `did ${fmtGoal(g, best, u)}`) : past ? h('span.small.muted', 'not done') : h('span.small.muted.num', fmtGoal(g, m.value, u)));
  };
  const all = G.milestones(g, a.goals, st.away);
  const past = all.filter((m) => m.wk < wk).reverse();
  sheet(goalTitle(st, g), (close) => h('div.stack',
    h('div.row.between', h('span.small.muted', `${fmtGoal(g, g.start, u)} to ${fmtGoal(g, g.target, u)} by ${fmtDate(g.by, { year: true })}`), stateBadge(st, g, s, today)),
    h('p', thisWeek(st, g, s)),
    s.state === 'behind' && s.now === 0 ? h('p.small.muted', 'The first one takes longer for some people than others. Keep building, or give it a later date.')
      : s.state === 'behind' ? h('p.small.muted', `On track would be about ${fmtGoal(g, s.expected, u)} by now. You're at ${fmtGoal(g, s.now, u)}.${s.eta ? ` At your current pace you'd get there around ${fmtDate(s.eta, { year: true })}.` : ''}`) : null,
    s.first ? liftsList(st, s.first.gain, 'Since you started') : null,
    s.first ? h('h3', 'Week by week') : null,
    h('div.weeks', all.filter((m) => m.wk >= wk).map(row)),
    past.length ? h('h3', 'So far') : null,
    past.length ? h('div.weeks', past.map(row)) : null,
    g.kind === 'kg' ? h('p.tiny.muted', 'Numbers on the right are your estimated one-rep best. A guide, not a promise: some weeks jump, some don\'t move.') : null,
    h('button.btn.block', { type: 'button', onclick: () => { close(); goalSheet({ id }); } }, 'Change this goal')));
}

// ---------- Setting one ----------

/** Set a new goal, or change one. exId starts with that lift; from an old chart target, `target` carries its number over. */
export function goalSheet({ id = null, exId = null, target = null, start = null } = {}) {
  const st = store.get();
  const u = st.settings.units;
  const today = todayFn();
  const old = id ? st.liftGoals.find((g) => g.id === id) : null;
  const taken = new Set(G.activeGoals(st.liftGoals).filter((g) => g.id !== id).map((g) => g.exId));
  const lib = library(st);
  const inPlan = [...new Set((st.routine?.sessions || []).flatMap((d) => d.exercises.map((e) => e.exId)))];
  const logged = [...new Set(st.workouts.flatMap((w) => w.exercises.map((e) => e.exId)))].filter((x) => !inPlan.includes(x));
  const order = (ids) => ids.filter((x) => exById(st, x) && !taken.has(x)).sort((a, b) => (exById(st, a).type === 'compound' ? 0 : 1) - (exById(st, b).type === 'compound' ? 0 : 1) || exName(st, a).localeCompare(exName(st, b)));
  const groups = [['In your plan', order(inPlan)], ['Done before', order(logged)], ['Everything else', order(lib.map((e) => e.id).filter((x) => !inPlan.includes(x) && !logged.includes(x)))]].filter(([, xs]) => xs.length);
  const g = old ? { ...old } : { id: uid(), exId: exId || groups[0][1][0], from: today, by: addDays(weekStart(today), 7 * 12 + 6), plan: !!st.routine?.active, target };
  let known = null;
  const pickLift = () => {
    const at = G.standing(g.exId, st.workouts, today, usesWeight(exById(st, g.exId)));
    g.kind = at.kind;
    known = at.now;
    g.start = known;
    if (start === 0 && known === null && g.exId === exId) { g.kind = 'reps'; g.start = 0; g.target ??= 1; return; }
    if (g.target !== null || !known) return;
    // The same number and date as it's suggested with, or else a round number a bit above.
    const idea = G.recommend(at, { today, units: u });
    if (idea) Object.assign(g, idea);
    else g.target = isTimed(g.exId) ? Math.ceil((known * 1.2) / 5) * 5 : g.kind === 'reps' ? Math.round(known) + 3 : toKg(Math.ceil((fromKg(known, u) * 1.06) / 5) * 5, u);
  };
  if (!old) pickLift(); else known = old.start;
  let typed = { kg: null, reps: 5 };
  const lift = () => exName(st, g.exId).toLowerCase();
  const own = () => G.standing(g.exId, st.workouts, today).own;

  const body = h('div.stack');
  const verdict = h('div.stack.tight', { role: 'status' });
  const changes = h('div.stack.tight');
  const save = h('button.btn.primary.block.big', { type: 'button' }, old ? 'Save' : 'Start this goal');
  const others = () => G.activeGoals(st.liftGoals).filter((x) => x.id !== g.id);
  const edits = () => (g.plan && st.routine?.active ? G.goalEdits(st.routine, g, coachArgs(st, today)) : []);
  const checked = () => G.check({ kind: g.kind, start: g.start, target: g.target, from: g.from, by: g.by, own: old ? 0 : own(), timed: isTimed(g.exId) });

  const refresh = () => {
    const c = checked();
    const per = !c.ok ? '' : c.none ? (g.target > 1 ? `Allow about ${G.FIRST_WEEKS} weeks for the first one, then about one more a month.` : `Allow about ${G.FIRST_WEEKS} weeks. It varies a lot.`) : (g.kind === 'reps' ? `About ${round(c.perWeek * 4, 1)} ${isTimed(g.exId) ? 'seconds' : 'reps'} a month.` : `About ${round(fromKg(c.perWeek, u), 1)} ${u} a week.`);
    verdict.replaceChildren(...(!c.ok ? [h('p.small.muted', c.reason)] : [
      h('p.small', { class: c.level === 'fine' ? 'good' : 'warn' }, `${per} ${{ fine: 'A realistic pace.', ambitious: 'Ambitious, but worth trying.', fast: 'Faster than most people manage.' }[c.level]}`),
      c.level === 'fast' && !c.suggest ? h('p.small.muted', 'Try a smaller number first.') : null,
      c.suggest ? h('button.btn.small', { type: 'button', onclick: () => { g.by = c.suggest; draw(); } }, `Use ${fmtDate(c.suggest, { year: true })} instead`) : null].filter(Boolean)));
    save.disabled = !c.ok;
    if (!c.ok || !g.plan || !st.routine?.active) { changes.replaceChildren(); return; }
    const all = [...others(), g].sort((a, b) => (st.liftGoals.findIndex((x) => x.id === a.id) + 1 || 99) - (st.liftGoals.findIndex((x) => x.id === b.id) + 1 || 99));
    const light = G.lightWeeks(all).filter((w) => w > weekStart(today));
    const lines = describe(st.routine, applyEdits(st.routine, edits(), coachArgs(st, today)), (x) => exName(st, x));
    const r = c.none ? howClose(st, g, today) : null;
    const build = c.none ? edits().find((e) => e.type === 'first' || e.type === 'add' || e.type === 'reps')?.exId || r?.lift : null;
    changes.replaceChildren(...(c.none ? [h('h3', 'How you\'ll get there'), h('ol.steps-list', [
      `Your plan puts ${build ? exName(st, build).toLowerCase() : 'a lift for the same muscles'} first, twice a week. Everything else you do for those muscles counts too.`,
      r?.need && r.have ? `From about ${near(r.need, u)} for one rep, your workout asks you to try a full ${lift()}. You're at about ${near(r.have, u)}.`
        : `When your lifts have moved up enough, your workout asks you to try a full ${lift()}.${r && !r.weight && r.lift ? ' Add your weight with Check in for a better guess.' : ''}`,
      `After your first, Home offers to add small sets of ${lift()}s${g.target > 1 ? `, building up to ${g.target}` : ''}.`].map((t) => h('li', h('span.small', t)))),
      h('h3', 'What changes in your plan')] : []), h('ul.changes', lines.map((l) => h('li', l)),
      light.length ? h('li', `Lighter week${light.length > 1 ? 's' : ''}: ${light.slice(0, 4).map((w) => fmtDate(w)).join(', ')}${light.length > 4 ? ' and on' : ''}`) : null,
      h('li', `Test day in the week of ${fmtDate(weekStart(g.by))}`)));
  };

  const draw = () => {
    const none = !isTimed(g.exId);
    const date = h('input', { type: 'date', value: g.by, min: addDays(today, 28), onchange: (e) => { g.by = e.target.value || g.by; draw(); } });
    const count = isTimed(g.exId) ? 'Seconds' : 'Reps';
    const unit = g.kind === 'reps' ? `${count.toLowerCase()} in one set` : `${u}, for one rep`;
    const goalIn = numInput({ value: g.target ? round(g.kind === 'reps' ? g.target : fromKg(g.target, u), 1) : '', decimal: g.kind !== 'reps', label: 'Goal', onInput: (v) => { const n = parseNum(v); g.target = n && (g.kind === 'reps' ? n : toKg(n, u)); refresh(); } });
    body.replaceChildren(...[
      old ? null : field('Lift', h('select', { onchange: (e) => { g.exId = e.target.value; g.target = null; pickLift(); draw(); } },
        groups.map(([label, xs]) => h('optgroup', { label }, xs.map((x) => h('option', { value: x, selected: x === g.exId }, exName(st, x))))))),
      known !== null ? h('p.small.muted', old ? `You started at ${fmtGoal(g, g.start, u)}.` : `Your best now is about ${fmtGoal(g, known, u)}${g.kind === 'reps' ? '' : ' for one rep, going by your recent sets'}.`)
        : h('div.stack.tight', h('p.small.muted', 'Nothing logged for this lately. What can you do now?'), g.kind === 'reps'
          ? field(`${count} in one set`, numInput({ value: g.start ?? '', decimal: false, label: `${count} now`, onInput: (v) => {
            g.start = parseNum(v);
            // Can't do one yet: the first one is the goal, unless they've picked another.
            if (g.start === 0 && none && !g.target) { g.target = 1; goalIn.value = '1'; }
            refresh();
          } }), none ? 'Can\'t do one yet? Put 0, and your plan builds up to it.' : null) : h('div.grid2',
          field(`Weight (${u})`, numInput({ value: typed.kg === null ? '' : round(fromKg(typed.kg, u), 1), label: 'Weight now', onInput: (v) => { typed.kg = toKg(parseNum(v), u); g.start = epley(typed.kg, typed.reps) || null; refresh(); } })),
          field('Reps', numInput({ value: typed.reps, decimal: false, label: 'Reps now', onInput: (v) => { typed.reps = parseNum(v); g.start = epley(typed.kg, typed.reps) || null; refresh(); } })))),
      field(`Goal (${unit})`, goalIn),
      field('By', date),
      h('div.row', [8, 12, 16, 24].map((n) => { const by = addDays(weekStart(today), 7 * n + 6); return h('button.chip', { type: 'button', 'aria-pressed': String(g.by === by), onclick: () => { g.by = by; draw(); } }, `${n} weeks`); })),
      verdict,
      st.routine?.active ? h('label.check', h('input', { type: 'checkbox', checked: g.plan, onchange: (e) => { g.plan = e.target.checked; refresh(); } }), h('span', 'Make my plan work towards it')) : null,
      changes,
      h('div.sheet-foot', save),
      old ? h('button.link-btn.bad', { type: 'button', onclick: () => { close(); endGoal(g.id, 'Goal ended. Your plan keeps its exercises.'); } }, 'End this goal') : null,
    ].filter(Boolean));
    refresh();
  };
  save.addEventListener('click', () => {
    if (!checked().ok) return;
    close();
    const undo = saveGoals((gs) => (old ? gs.map((x) => (x.id === g.id ? { ...g } : x)) : [...gs, { ...g }]), edits());
    store.commit((s) => { delete s.targets[`lift:${g.exId}:${g.kind === 'reps' ? 'reps' : 'e1rm'}`]; }, { silent: true });
    toast(old ? 'Goal updated' : 'Goal set', { action: 'Undo', ms: 7000, onAction: undo });
  });
  draw();
  const close = sheet(old ? goalTitle(st, old) : 'Set a goal', body);
}

function endGoal(id, msg) {
  const undo = saveGoals((gs) => gs.map((x) => (x.id === id ? { ...x, done: todayFn() } : x)));
  if (msg) toast(msg, { action: 'Undo', ms: 7000, onAction: undo });
}

/** On Home, only when there's something to decide: reached, ready to test, or out of time. */
export function goalBanner(ctx, { today, wk }) {
  const st = ctx.state;
  for (const g of G.activeGoals(st.liftGoals)) {
    if (G.pausedNow(g, { resting: st.resting, away: st.away, today })) continue;
    const s = goalStatus(st, g, today);
    const box = (cls, title, text, ...btns) => h('div.banner.' + cls, { role: 'region', 'aria-label': 'Your goal' }, h('strong', title), h('span.small', text), h('div.row', btns));
    const btn = (label, onclick, main) => h('button.btn.small' + (main ? '.primary' : ''), { type: 'button', onclick }, label);
    if (s.state === 'reached') return box('good', `You did it: ${goalTitle(st, g)}`, `Up from ${fmtGoal(g, g.start, st.settings.units)} on ${fmtDate(g.from)}.`,
      btn('Set the next one', () => { endGoal(g.id); goalSheet({ exId: g.exId }); }, true), btn('Done', () => endGoal(g.id)));
    if (G.moveOn(g, st.routine, st.workouts) && st.dismissed[`move:${g.id}`] !== wk) {
      const name = exName(st, g.exId).toLowerCase();
      return box('good', `You've done your first ${name}`, `Add small sets of ${name}s to your plan? 4 sets of 1 to 5, twice a week.`,
        btn('Update my plan', () => { const undo = changePlan(G.goalEdits(st.routine, g, coachArgs(st, today))); toast(`Your plan has ${name}s now`, { action: 'Undo', ms: 7000, onAction: undo }); }, true),
        btn('Not yet', () => store.commit((x) => { x.dismissed[`move:${g.id}`] = wk; })));
    }
    if (s.state === 'late') return box('info', `${goalTitle(st, g)}: the date has passed`, s.now === 0 ? 'No full one yet, and that\'s common: the first takes the longest. Keep going?' : `You got to about ${fmtGoal(g, s.now, st.settings.units)}, from ${fmtGoal(g, g.start, st.settings.units)}. Keep going?`,
      btn('Pick a new date', () => goalSheet({ id: g.id }), true), btn('Finish here', () => endGoal(g.id)));
    if (s.first?.ready) {
      if (st.dismissed[`ready:${g.id}`] === wk) continue;
      return box('good', `Worth trying a ${exName(st, g.exId).toLowerCase()}`, `${readyText(st, s.first)} Your next workout for those muscles asks you to try one.`,
        btn('OK', () => store.commit((x) => { x.dismissed[`ready:${g.id}`] = wk; }), true), btn('See the goal', () => weeksSheet(g.id)));
    }
    if (s.state === 'ready' && g.plan && !G.isTestWeek(g, wk) && st.dismissed[`ready:${g.id}`] !== wk) return box('good', `Ready to try ${goalTitle(st, g)}?`, `Your recent sets point to about ${fmtGoal(g, s.now, st.settings.units)}. Your next session with it can be the test.`,
      btn('Test it next', () => { const undo = saveGoals((gs) => gs.map((x) => (x.id === g.id ? { ...x, by: testWeekEnd(st, g, wk) } : x))); toast('Test day added to your plan', { action: 'Undo', ms: 7000, onAction: undo }); }, true),
      btn('Not yet', () => store.commit((x) => { x.dismissed[`ready:${g.id}`] = wk; })));
  }
  return null;
}

/** This week if there's time to get to that lift, else next week. */
function testWeekEnd(st, g, wk) {
  const today = todayFn();
  const i = upNext(st.routine, lastDone(st)).findIndex((d) => d.exercises.some((e) => e.exId === g.exId));
  const left = i >= 0 && (i + 1) * 7 / goalFor(st.game.goals, wk) <= daysBetween(today, addDays(wk, 6)) + 1;
  return addDays(wk, left ? 6 : 13);
}
