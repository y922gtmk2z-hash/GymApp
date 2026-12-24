// When the weight goes up: the list in Progress > Lifts, and what a workout has earned on the finish screen. Rules are in js/steps.js.
import { h, sheet } from '../ui.js';
import { earned, lighterSoon, steps, BASELINE } from '../steps.js';
import { whyWeight } from '../day.js';
import { countText, fmtWeight, setsText } from '../units.js';
import { isAssisted } from '../data.js';
import { fmtDate } from '../util.js';
import { exById, exIcon, exName, icon, library } from './common.js';

const LIGHTER = { now: 'This is a lighter week, so these come after it.', next: 'Next week is a lighter one, so some may come after it.' };
const FEW = 4;

const wt = (s, kg, u) => fmtWeight(kg, u) + (isAssisted(s.exId) ? ' help' : '');
const path = (s, u) => (s.kg === s.to ? wt(s, s.kg, u) : `${fmtWeight(s.kg, u, { unit: false })} → ${wt(s, s.to, u)}`);
/** Where it stands, in a few words. */
function standing(s, u) {
  if (s.state === 'up') return path(s, u);
  if (s.finding) return `${wt(s, s.kg, u)} · finding your level`;
  if (s.state === 'max') return `${fmtWeight(s.kg, u)}, your heaviest`;
  return `${path(s, u)} · ${{ hold: s.toGo ? `${countText(s.toGo)} to go` : 'once more first', range: 'new reps', down: 'easing back' }[s.state]}`;
}

/** Progress > Lifts: every exercise's next weight, the ones that are ready first. show(exId) opens its chart. */
export function stepsCard(st, today, { all, more, show }) {
  const list = steps(st, library(st), today);
  if (!list.length) return null;
  const u = st.settings.units;
  const up = list.filter((s) => s.state === 'up').length;
  const lighter = lighterSoon(st, today);
  return h('section.card', { 'aria-label': 'Next weights' },
    h('div', h('h2', up ? `${up} ready to go up` : 'Next weights'), h('p.small.muted.sub', lighter ? LIGHTER[lighter] : 'Your next workout uses these. Reach the top of the reps on every set and the weight goes up.')),
    h('div.vol.pick', list.slice(0, all ? list.length : FEW).map((s) => {
      const ready = s.state === 'up';
      return h('button.gain-row', { type: 'button', 'aria-label': `${exName(st, s.exId)}, ${standing(s, u)}${ready ? '. Ready' : ''}`, onclick: () => stepSheet(st, s, show) },
        exIcon(exById(st, s.exId)), h('span.grow', h('span.ex-name.block', exName(st, s.exId)), h('span.small.muted.num.block', standing(s, u))), ready ? h('span.badge.good', 'Ready') : icon('chev_r', '.go'));
    })),
    list.length > FEW ? more(`Show all ${list.length}`) : null);
}

function stepSheet(st, s, show) {
  const u = st.settings.units;
  const text = s.state === 'hold' && s.toGo ? `Get ${countText(s.repMax)} on every set at ${wt(s, s.kg, u)} and it goes to ${wt(s, s.to, u)}. You were ${countText(s.toGo)} short in all last time.` : whyWeight(s.next);
  const close = sheet(`${exName(st, s.exId)}: ${path(s, u)}`, h('div.stack',
    h('p', text),
    s.finding ? h('p.small.muted', `Still finding your level: ${s.sessions} of ${BASELINE} sessions. If the weight feels wrong, change it as you go and the next one follows.`) : null,
    h('div', h('h3', 'Last times'), s.last.map((x) => h('div.week-line', h('span.grow', fmtDate(x.date)), h('span.small.muted.num.wrap', setsText(x.sets, u))))),
    h('button.btn.block', { type: 'button', onclick: () => { close(); show(s.exId); } }, icon('progress'), 'Show its chart')));
}

/** Finish screen: the weights this workout has earned. Nothing to say means nothing shown. */
export function earnedCard(st, w, today) {
  if (w.date !== today) return null;
  const { up, near } = earned(st, w, library(st), today);
  const u = st.settings.units;
  if (!up.length) return near ? h('p.muted', `Nearly there: ${exName(st, near.exId).toLowerCase()} is ${countText(near.toGo)} from ${wt(near, near.to, u)}.`) : null;
  const lighter = lighterSoon(st, today) === 'next';
  return h('div.card.flat', h('div.row', icon('arrow_u', '.good'), h('h3', up.every((s) => isAssisted(s.exId)) ? 'Less help next time' : 'Going up next time')),
    up.slice(0, FEW).map((s) => h('div.ex-line', exIcon(exById(st, s.exId), '.sm'), h('span.grow', h('span.ex-name.block', exName(st, s.exId)), h('span.small.muted.num.block', path(s, u))))),
    up.length > FEW ? h('p.small.muted', `And ${up.length - FEW} more. They're all in Progress > Lifts.`) : null,
    lighter ? h('p.small.muted', LIGHTER.next) : null);
}
