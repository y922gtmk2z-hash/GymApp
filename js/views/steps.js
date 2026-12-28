// When the weight goes up: a line on each lift in Progress, and what a workout has earned on the finish screen. Rules are in js/steps.js.
import { h, sheet } from '../ui.js';
import { earned, fellShort, lighterSoon, stepFor, NEAR } from '../steps.js';
import { BASELINE } from '../stats.js';
import { winState } from '../win.js';
import { whyWeight } from '../day.js';
import { countText, fmtWeight, loadText, rangeText, setsText } from '../units.js';
import { isAssisted, isTimed } from '../data.js';
import { fmtDate } from '../util.js';
import { exById, exIcon, exName, icon, library } from './common.js';

const LIGHTER = { now: 'This is a lighter week, so this comes after it.', next: 'Next week is a lighter one, so this may come after it.' };
const FEW = 4;

const wt = (s, kg, u) => fmtWeight(kg, u) + (isAssisted(s.exId) ? ' help' : '');
const path = (s, u) => (s.kg === s.to ? wt(s, s.kg, u) : `${fmtWeight(s.kg, u, { unit: false })} → ${wt(s, s.to, u)}`);
/** Where it stands, in a few words. */
function standing(s, u) {
  if (s.state === 'up') return path(s, u);
  if (s.finding) return `${wt(s, s.kg, u)} · finding your level`;
  if (s.state === 'max') return `${fmtWeight(s.kg, u)}, your heaviest`;
  return `${path(s, u)} · ${{ hold: !s.toGo ? 'once more first' : s.toGo <= NEAR ? `${countText(s.toGo, isTimed(s.exId))} to go` : `get ${isTimed(s.exId) ? countText(s.repMax, true) : s.repMax} on every set`, range: 'new reps', down: 'easing back' }[s.state]}`;
}

/** On a lift's page: its next weight and how close it is. Tap for why. Null when there's none to say. */
export function stepLine(st, today, exId) {
  const s = stepFor(st, library(st), today, exId);
  if (!s) return null;
  const text = standing(s, st.settings.units);
  const ready = s.state === 'up';
  return h('button.next-line', { type: 'button', 'aria-label': `Next: ${text}${ready ? '. Ready' : ''}. Why`, onclick: () => stepSheet(st, today, s) },
    h('span.grow.num', h('span.muted', 'Next: '), text), ready ? h('span.badge.good', 'Ready') : null, icon('chev_r', '.go'));
}

/** Every set in the range is what the plan asked for, so it's never put as falling short. */
function asAsked(s) {
  const [last] = s.last;
  const reps = last.sets.filter((x) => (x.kg || 0) === s.kg).map((x) => x.reps);
  if (!last.repMin || !reps.length) return '';
  return reps.every((r) => r >= last.repMin) ? `You did what was asked last time: ${rangeText({ ...last, exId: s.exId })}${isTimed(s.exId) ? '' : ' reps'} on ${['your set', 'both sets'][reps.length - 1] || `all ${reps.length} sets`}. ` : '';
}

function stepSheet(st, today, s) {
  const u = st.settings.units;
  const text = s.state === 'hold' && s.toGo && s.next.reason !== 'all_sets' ? `${asAsked(s)}Get ${countText(s.repMax, isTimed(s.exId))} on every set at ${wt(s, s.kg, u)} and it goes to ${wt(s, s.to, u)}.` : whyWeight(s.next, null, true, u);
  const lighter = lighterSoon(st, today);
  sheet(`${exName(st, s.exId)}: ${path(s, u)}`, h('div.stack',
    h('p', text),
    s.finding ? h('p.small.muted', `Still finding your level: ${s.sessions} of ${BASELINE} sessions. If the weight feels wrong, change it as you go and the next one follows.`) : null,
    lighter ? h('p.small.muted', LIGHTER[lighter]) : null,
    h('div', h('h3', 'Last times'), s.last.map((x) => h('div.week-line', h('span.grow', fmtDate(x.date)), h('span.small.muted.num.wrap', setsText(x.sets, u, isTimed(s.exId))))))));
}

/** Finish screen: the other weights this workout has earned. Nothing to say means nothing shown. win: today's, which has its own line. */
export function earnedCard(st, w, today, win = null) {
  if (w.date !== today) return null;
  const won = win?.kind === 'near' && resultOf(st, w, win, today).state === 'got';
  const up = earned(st, w, library(st), today).filter((s) => !(won && s.exId === win.exId));
  return up.length ? upCard(st, up, today, won) : null;
}

const resultOf = (st, w, win, today) => winState(st, w, win, library(st), { today, profile: st.profiles.find((p) => p.id === w.place) || null });

/** Finish screen, first: how today's win went, in words. win: what it was, from before the workout was saved. A test's result is the goal's own line. */
export function winResult(st, w, win, today) {
  if (!win || w.date !== today || win.kind === 'test' || w.exercises.find((e) => e.exId === win.exId)?.eased) return null;
  const r = resultOf(st, w, win, today);
  if (r.state === 'open') return null;
  const name = exName(st, win.exId);
  const to = r.to && loadText(r.to, exById(st, win.exId), st.settings.units);
  if (r.state === 'got') return h('p.win-line.good', h('b', win.kind === 'near' ? `You got it. ${name} goes ${isAssisted(win.exId) ? 'down' : 'up'} to ${to}.` : `You got it. ${to} on ${name.toLowerCase()}.`), win.kind === 'near' && lighterSoon(st, today) === 'next' ? h('span.small.muted', ` ${LIGHTER.next}`) : null);
  if (win.kind === 'new' || !r.toGo) return null;
  return h('p.win-line', h('b', r.toGo <= NEAR ? `${countText(r.toGo, isTimed(win.exId))} to go on ${name.toLowerCase()}.` : `Not today on ${name.toLowerCase()}.`), ' Same weight next time.');
}

/** Finish screen: what was too heavy, said plainly, with what happens about it. */
export function shortCard(st, w, today, { win = null } = {}) {
  if (w.date !== today) return null;
  const u = st.settings.units;
  const list = fellShort(st, w, library(st), today).filter((s) => win?.kind !== 'near' || s.exId !== win.exId); // that one has its own line
  if (!list.length) return null;
  const says = (s) => {
    const ex = exById(st, s.exId);
    const to = loadText(s.next.kg, ex, u);
    return `${setsText(s.low, u, isTimed(s.exId))}, under the ${isTimed(s.exId) ? countText(s.min, true) : s.min} asked for. ${s.next.kg === s.low[0].kg ? `Next time ${to} again, for ${countText(s.next.reps[0], isTimed(s.exId))}` : `Next time ${to}`}.`;
  };
  return h('div.card.flat', h('div.row', icon('dumbbell'), h('h3', 'Harder than planned')),
    list.slice(0, 2).map((s) => h('div.ex-line', exIcon(exById(st, s.exId), '.sm'), h('span.grow', h('span.ex-name.block', exName(st, s.exId)), h('span.small.muted.num.block', says(s))))),
    list.length > 2 ? h('p.small.muted', `And ${list.length - 2} more.`) : null);
}

function upCard(st, up, today, also) {
  const u = st.settings.units;
  const lighter = lighterSoon(st, today) === 'next';
  return h('div.card.flat', h('div.row', icon('arrow_u', '.good'), h('h3', up.every((s) => isAssisted(s.exId)) ? 'Less help next time' : also ? 'Also going up next time' : 'Going up next time')),
    up.slice(0, FEW).map((s) => h('div.ex-line', exIcon(exById(st, s.exId), '.sm'), h('span.grow', h('span.ex-name.block', exName(st, s.exId)), h('span.small.muted.num.block', path(s, u))))),
    up.length > FEW ? h('p.small.muted', `And ${up.length - FEW} more.`) : null,
    lighter ? h('p.small.muted', LIGHTER.next) : null);
}
