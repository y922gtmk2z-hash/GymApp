// Strength goals: setting one, how it's going, and the week-by-week path. The rules are in ../goals.js.
import { h, sheet, toast, field, numInput, bar } from '../ui.js';
import * as store from '../store.js';
import * as G from '../goals.js';
import { applyEdits, describe } from '../coach.js';
import { e1rmSeries, epley, isBodyweightOnly, repsSeries } from '../stats.js';
import { fmtWeight, fromKg, toKg } from '../units.js';
import { today as todayFn, addDays, fmtDate, weekStart, parseNum, round, uid } from '../util.js';
import { exById, exIcon, exName, icon, library } from './common.js';
import { changePlan, coachArgs } from './coach.js';

const fmtGoal = (g, v, u) => (g.kind === 'reps' ? `${Math.round(v)} reps` : fmtWeight(v, u));
export const goalTitle = (st, g) => `${exName(st, g.exId)}: ${fmtGoal(g, g.target, st.settings.units)}`;
const args = (st, today) => ({ workouts: st.workouts, today, goals: G.activeGoals(st.liftGoals), away: st.away });
export const goalStatus = (st, g, today) => G.status(g, args(st, today));
/** Test weeks and lighter weeks come from goals, so every planned week follows a change. */
const saveGoals = (fn, edits = []) => changePlan(edits, (s) => { s.liftGoals = fn(s.liftGoals); });

const STATE = {
  reached: ['good', 'Done'], ready: ['good', 'Ready to test'], on_track: ['good', 'On track'], behind: ['warn', 'Behind'], late: ['warn', 'Date passed'], new: ['', 'Just started'],
};
const PAUSED = { resting: 'Paused: resting this lift', away: 'Paused: away' };

function stateBadge(st, g, s, today) {
  const p = G.pausedNow(g, { resting: st.resting, away: st.away, today });
  const [cls, label] = p ? ['', PAUSED[p]] : STATE[s.state];
  return h('span.badge' + (cls ? '.' + cls : ''), label);
}

/** This week's number, and a set that would show it. */
function thisWeek(st, g, s) {
  const u = st.settings.units;
  if (s.next.kind === 'test') return 'This is test week. Your first session with it is the day.';
  if (s.next.kind === 'light') return 'A lighter week. Recover, then push on.';
  if (s.next.kind === 'away') return 'You\'re away this week.';
  if (g.kind === 'reps') return `This week: aim for ${s.next.value} reps in one set.`;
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
    h('p.small', `Now about ${fmtGoal(g, s.now, u)}${g.kind === 'reps' ? '' : ' for one rep'}. `, h('span.muted', live ? thisWeek(st, g, s) : s.state === 'reached' ? 'You did it.' : 'Pick a new date or finish it.')),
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

/** Compact list for the Plan page. */
export function goalsCard(st, today) {
  const gs = G.activeGoals(st.liftGoals);
  return h('section.card', { 'aria-label': 'Strength goals' },
    h('div', h('h2', 'Strength goals'), gs.length ? null : h('p.small.muted.sub', 'Aim for a number, like a 100 kg bench by June. Your plan works towards it.')),
    gs.length ? h('div', gs.map((g) => {
      const s = goalStatus(st, g, today);
      return h('button.list-btn.ex', { type: 'button', onclick: () => weeksSheet(g.id) }, exIcon(exById(st, g.exId)),
        h('span.grow', h('span.ex-name.block', goalTitle(st, g)), h('span.small.muted.block', `By ${fmtDate(g.by)}${s.weeksLeft ? ` · ${s.weeksLeft} week${s.weeksLeft > 1 ? 's' : ''} left` : ''}`)), stateBadge(st, g, s, today));
    })) : null,
    gs.length < G.MAX_GOALS ? h('button.btn.block', { type: 'button', onclick: () => goalSheet() }, icon(gs.length ? 'plus' : 'target'), gs.length ? 'Add another' : 'Set a goal') : null);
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
  const s = G.status(g, a);
  const wk = weekStart(today);
  const series = G.goalSeries(g, st.workouts);
  const ex = exById(st, g.exId);
  const row = (m) => {
    const best = Math.max(0, ...series.filter((p) => p.x >= m.wk && p.x <= addDays(m.wk, 6)).map((p) => p.y));
    const past = m.wk < wk;
    const set = g.kind === 'kg' ? G.asSet(m.value, ex, u) : null;
    const what = m.kind === 'test' && !g.plan ? 'Goal date' : KIND[m.kind] || (g.kind === 'reps' ? `${m.value} reps` : `${fmtWeight(set.kg, u)} × ${set.reps}`);
    return h('div.week-line', { 'aria-current': m.wk === wk ? 'true' : undefined },
      h('span.grow', h('span.block', { class: m.wk === wk ? 'accent-text' : '' }, m.wk === wk ? 'This week' : fmtDate(m.wk)), h('span.small.muted.block', what)),
      best && (past || m.wk === wk) ? h('span.small.num', { class: best >= m.value * 0.985 ? 'good' : 'muted' }, `did ${fmtGoal(g, best, u)}`) : past ? h('span.small.muted', 'not done') : h('span.small.muted.num', fmtGoal(g, m.value, u)));
  };
  const all = G.milestones(g, a.goals, st.away);
  const past = all.filter((m) => m.wk < wk).reverse();
  sheet(goalTitle(st, g), (close) => h('div.stack',
    h('div.row.between', h('span.small.muted', `${fmtGoal(g, g.start, u)} to ${fmtGoal(g, g.target, u)} by ${fmtDate(g.by, { year: true })}`), stateBadge(st, g, s, today)),
    h('p', thisWeek(st, g, s)),
    s.state === 'behind' ? h('p.small.muted', `On track would be about ${fmtGoal(g, s.expected, u)} by now. You're at ${fmtGoal(g, s.now, u)}.${s.eta ? ` At your current pace you'd get there around ${fmtDate(s.eta, { year: true })}.` : ''}`) : null,
    h('div.weeks', all.filter((m) => m.wk >= wk).map(row)),
    past.length ? h('h3', 'So far') : null,
    past.length ? h('div.weeks', past.map(row)) : null,
    g.kind === 'kg' ? h('p.tiny.muted', 'Numbers on the right are your estimated one-rep best. A guide, not a promise: some weeks jump, some don\'t move.') : null,
    h('button.btn.block', { type: 'button', onclick: () => { close(); goalSheet({ id }); } }, 'Change this goal')));
}

// ---------- Setting one ----------

const nowFor = (st, exId, kind, today) => {
  const s = (kind === 'reps' ? repsSeries : e1rmSeries)(exId, st.workouts);
  const recent = s.filter((p) => p.x > addDays(today, -42));
  return recent.length ? Math.max(...recent.map((p) => p.y)) : null;
};

/** Set a new goal, or change one. exId starts with that lift; from an old chart target, `target` carries its number over. */
export function goalSheet({ id = null, exId = null, target = null } = {}) {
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
    g.kind = isBodyweightOnly(g.exId, st.workouts) ? 'reps' : 'kg';
    known = nowFor(st, g.exId, g.kind, today);
    g.start = known;
    // A round number a few weeks' work away.
    if (g.target === null && known) g.target = g.kind === 'reps' ? Math.round(known) + 3 : toKg(Math.ceil((fromKg(known, u) * 1.06) / 5) * 5, u);
  };
  if (!old) pickLift(); else known = old.start;
  let typed = { kg: null, reps: 5 };
  const own = () => G.pace((g.kind === 'reps' ? repsSeries : e1rmSeries)(g.exId, st.workouts).filter((p) => p.x >= addDays(today, -56)));

  const body = h('div.stack');
  const verdict = h('div.stack.tight', { role: 'status' });
  const changes = h('div.stack.tight');
  const save = h('button.btn.primary.block.big', { type: 'button' }, old ? 'Save' : 'Start this goal');
  const others = () => G.activeGoals(st.liftGoals).filter((x) => x.id !== g.id);
  const edits = () => (g.plan && st.routine?.active ? G.goalEdits(st.routine, g, coachArgs(st, today)) : []);
  const checked = () => G.check({ kind: g.kind, start: g.start, target: g.target, from: g.from, by: g.by, own: old ? 0 : own() });

  const refresh = () => {
    const c = checked();
    const per = c.ok ? (g.kind === 'reps' ? `About ${round(c.perWeek * 4, 1)} reps a month.` : `About ${round(fromKg(c.perWeek, u), 1)} ${u} a week.`) : '';
    verdict.replaceChildren(...(!c.ok ? [h('p.small.muted', c.reason)] : [
      h('p.small', { class: c.level === 'fine' ? 'good' : 'warn' }, `${per} ${{ fine: 'A realistic pace.', ambitious: 'Ambitious, but worth trying.', fast: 'Faster than most people manage.' }[c.level]}`),
      c.level === 'fast' && !c.suggest ? h('p.small.muted', 'Try a smaller number first.') : null,
      c.suggest ? h('button.btn.small', { type: 'button', onclick: () => { g.by = c.suggest; draw(); } }, `Use ${fmtDate(c.suggest, { year: true })} instead`) : null].filter(Boolean)));
    save.disabled = !c.ok;
    if (!c.ok || !g.plan || !st.routine?.active) { changes.replaceChildren(); return; }
    const all = [...others(), g].sort((a, b) => (st.liftGoals.findIndex((x) => x.id === a.id) + 1 || 99) - (st.liftGoals.findIndex((x) => x.id === b.id) + 1 || 99));
    const light = G.lightWeeks(all).filter((w) => w > weekStart(today));
    const lines = describe(st.routine, applyEdits(st.routine, edits(), coachArgs(st, today)), (x) => exName(st, x));
    changes.replaceChildren(h('ul.changes', lines.map((l) => h('li', l)),
      light.length ? h('li', `Lighter week${light.length > 1 ? 's' : ''}: ${light.slice(0, 4).map((w) => fmtDate(w)).join(', ')}${light.length > 4 ? ' and on' : ''}`) : null,
      h('li', `Test day in the week of ${fmtDate(weekStart(g.by))}`)));
  };

  const draw = () => {
    const date = h('input', { type: 'date', value: g.by, min: addDays(today, 28), onchange: (e) => { g.by = e.target.value || g.by; draw(); } });
    const unit = g.kind === 'reps' ? 'reps in one set' : `${u}, for one rep`;
    body.replaceChildren(...[
      old ? null : field('Lift', h('select', { onchange: (e) => { g.exId = e.target.value; g.target = null; pickLift(); draw(); } },
        groups.map(([label, xs]) => h('optgroup', { label }, xs.map((x) => h('option', { value: x, selected: x === g.exId }, exName(st, x))))))),
      known ? h('p.small.muted', old ? `You started at ${fmtGoal(g, g.start, u)}.` : `Your best now is about ${fmtGoal(g, known, u)}${g.kind === 'reps' ? '' : ' for one rep, going by your recent sets'}.`)
        : h('div.stack.tight', h('p.small.muted', 'Nothing logged for this lately. What can you do now?'), h('div.grid2',
          field(`Weight (${u})`, numInput({ value: typed.kg === null ? '' : round(fromKg(typed.kg, u), 1), label: 'Weight now', onInput: (v) => { typed.kg = toKg(parseNum(v), u); g.start = epley(typed.kg, typed.reps) || null; refresh(); } })),
          field('Reps', numInput({ value: typed.reps, decimal: false, label: 'Reps now', onInput: (v) => { typed.reps = parseNum(v); g.start = epley(typed.kg, typed.reps) || null; refresh(); } })))),
      field(`Goal (${unit})`, numInput({ value: g.target ? round(g.kind === 'reps' ? g.target : fromKg(g.target, u), 1) : '', decimal: g.kind !== 'reps', label: 'Goal', onInput: (v) => { const n = parseNum(v); g.target = n && (g.kind === 'reps' ? n : toKg(n, u)); refresh(); } })),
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
    if (s.state === 'late') return box('info', `${goalTitle(st, g)}: the date has passed`, `You got to about ${fmtGoal(g, s.now, st.settings.units)}, from ${fmtGoal(g, g.start, st.settings.units)}. Keep going?`,
      btn('Pick a new date', () => goalSheet({ id: g.id }), true), btn('Finish here', () => endGoal(g.id)));
    if (s.state === 'ready' && g.plan && !G.isTestWeek(g, wk) && st.dismissed[`ready:${g.id}`] !== wk) return box('good', `Ready to try ${goalTitle(st, g)}?`, `Your recent sets point to about ${fmtGoal(g, s.now, st.settings.units)}. Your next session with it can be the test.`,
      btn('Test it next', () => { const undo = saveGoals((gs) => gs.map((x) => (x.id === g.id ? { ...x, by: testWeekEnd(st, g, wk) } : x))); toast('Test day added to your plan', { action: 'Undo', ms: 7000, onAction: undo }); }, true),
      btn('Not yet', () => store.commit((x) => { x.dismissed[`ready:${g.id}`] = wk; })));
  }
  return null;
}

/** This week if that lift is still to come, else next week. */
function testWeekEnd(st, g, wk) {
  const today = todayFn();
  const p = st.plans[wk];
  const left = !p?.edited && !p?.adapted && p?.sessions.some((s) => s.date >= today && !s.skipped && s.exercises?.some((e) => e.exId === g.exId) && !st.workouts.some((w) => w.sessionId === s.id));
  return addDays(wk, left ? 6 : 13);
}
