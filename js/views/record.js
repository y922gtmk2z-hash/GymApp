// Your record: lifetime totals, a month on one page, the year, and this time last year. The sums are in ../record.js.
import { h, sheet } from '../ui.js';
import * as store from '../store.js';
import * as R from '../record.js';
import { barChart } from '../charts.js';
import { weeklyTargets } from '../engine.js';
import { DAY } from '../coach.js';
import { MUSCLE_LABEL } from '../data.js';
import { gameState } from '../game.js';
import { fmtVolume, fmtWeight } from '../units.js';
import { today as todayFn, fmtDate } from '../util.js';
import { exById, exIcon, exName, gameInput, icon } from './common.js';

const args = (st, today) => ({ workouts: st.workouts, goals: st.game.goals, away: st.away, today, targets: weeklyTargets(st.builder.goal, st.builder.focus), exMuscle: (id) => exById(st, id)?.primary || null, name: (id) => exName(st, id) });
const tile = (v, l) => h('div.tile', h('div.v', v), h('div.l', l));
const hours = (min) => (min >= 90 ? `${Math.round(min / 60).toLocaleString('en-GB')} h` : `${min} min`);
const plural = (n, w) => `${n.toLocaleString('en-GB')} ${w}${n === 1 ? '' : 's'}`;

/** A lift's change over a period. Reps for bodyweight work, estimated max for the rest. */
function liftRow(st, l) {
  const kg = st.workouts.some((w) => w.exercises.some((e) => e.exId === l.exId && e.sets.some((s) => s.kg > 0)));
  const f = (v) => (kg ? fmtWeight(v, st.settings.units) : `${Math.round(v)} reps`);
  const p = Math.round(l.pct);
  return h('div.week-line', exIcon(exById(st, l.exId), '.sm'), h('span.grow', h('span.block', exName(st, l.exId)), h('span.small.muted.num.block', `${f(l.from)} to ${f(l.to)}${kg ? ' est. max' : ''}`)),
    h('strong.num', { class: p > 0 ? 'good' : 'muted' }, p > 0 ? `+${p}%` : p < 0 ? `−${-p}%` : 'Same'));
}

/** Progress > Training: totals, and the ways to look back. */
export function recordCard(st, today) {
  const t = R.totals(st.workouts);
  const first = st.workouts.reduce((a, w) => (w.date < a ? w.date : a), today);
  const best = gameState(gameInput(st, today)).best;
  const like = R.likeWhat(t.volume);
  const month = R.monthOf(today);
  const review = [month, R.shiftMonth(month, -1)].find((m) => R.monthReview(m, args(st, today)));
  const ago = R.lastYear({ workouts: st.workouts, today });
  return h('section.card', { 'aria-label': 'Your record' },
    h('div', h('h2', 'Your record'), h('p.small.muted.sub', `Since ${fmtDate(first, { year: true })}`)),
    h('div.tiles', tile(t.workouts.toLocaleString('en-GB'), 'Workouts'), tile(hours(t.minutes), 'Trained'), tile(fmtVolume(t.volume, st.settings.units), 'Lifted'), tile(plural(best, 'week'), 'Longest streak')),
    like ? h('p.small.muted', like) : null,
    ago ? lastYearBox(st, ago) : null,
    h('div', review ? h('button.list-btn.menu', { type: 'button', onclick: () => monthSheet(review) }, icon('plan'), h('span.grow', 'Month by month'), icon('chev_r', '.go')) : null,
      h('button.list-btn.menu', { type: 'button', onclick: () => yearSheet(Number((review || month).slice(0, 4))) }, icon('trophy'), h('span.grow', 'Year in review'), icon('chev_r', '.go'))));
}

function lastYearBox(st, a) {
  const diff = a.now.workouts - a.then.workouts;
  return h('div.stack.tight', h('h3', 'This time last year'),
    h('p.small.muted', `${plural(a.then.workouts, 'workout')} in four weeks then, ${a.now.workouts} now${diff > 0 ? '. More than last year.' : '.'}`), a.lifts.map((l) => liftRow(st, l)));
}

/** A sheet with a previous and next button. draw(key) returns what's inside. */
function pager(title, key, step, has, draw) {
  const body = h('div.stack');
  let at = key;
  const show = () => {
    const btn = (dir, ic, label) => h('button.btn.icon.round', { type: 'button', 'aria-label': label, disabled: !has(step(at, dir)), onclick: () => { at = step(at, dir); show(); } }, icon(ic));
    body.replaceChildren(h('div.row.between.nowrap', btn(-1, 'chev_l', 'Earlier'), h('h3', { 'aria-live': 'polite' }, title(at)), btn(1, 'chev_r', 'Later')), ...draw(at).filter(Boolean));
  };
  show();
  return body;
}

export function monthSheet(month) {
  const today = todayFn();
  const st = store.get();
  const a = args(st, today);
  const cmp = (now, was, f = (x) => String(x)) => (was === undefined ? '' : now === was ? ', same as before' : `, ${f(Math.abs(now - was))} ${now > was ? 'more' : 'fewer'} than the month before`);
  sheet('Monthly review', pager((m) => `${R.monthName(m)} ${m.slice(0, 4)}`, month, R.shiftMonth, (m) => !!R.monthReview(m, a), (m) => {
    const r = R.monthReview(m, a);
    const t = r.totals;
    return [
      h('p.muted', `${r.partial ? 'So far: ' : ''}${plural(t.workouts, 'workout')}${r.partial ? '' : cmp(t.workouts, r.before?.workouts)}.`),
      h('div.tiles', tile(hours(t.minutes), 'Trained'), tile(fmtVolume(t.volume, st.settings.units), 'Lifted'), tile(String(t.records), 'Records'), tile(`${t.cardio} min`, 'Cardio')),
      h('div', h('h3', 'What improved'), r.improved.length ? r.improved.map((l) => liftRow(st, l)) : h('p.small.muted', 'No clear gains to show yet. It takes a few sessions of the same lift to tell.')),
      r.stuck.length ? h('div', h('h3', 'What stalled'), r.stuck.map((l) => liftRow(st, l))) : null,
      h('div.avoid.mine', h('strong', 'One thing to change'), h('span', r.change.text)),
    ];
  }));
}

export function yearSheet(year) {
  const today = todayFn();
  const st = store.get();
  const a = args(st, today);
  const start = R.yearReview(year, a) ? year : year - 1;
  sheet('Year in review', pager((y) => String(y), start, (y, n) => y + n, (y) => !!R.yearReview(y, a), (y) => {
    const r = R.yearReview(y, a);
    if (!r) return [h('p.muted', 'Nothing logged this year yet.')];
    const t = r.totals;
    const like = R.likeWhat(t.volume);
    const chart = barChart({ bars: r.months.map((m) => ({ label: R.MONTHS[m.month][0], full: R.MONTHS[m.month], y: m.n })), title: `Workouts each month in ${y}`, height: 140 });
    const fact = (ic, label, v) => h('div.line', icon(ic, '.gold'), h('span.grow', label), h('b', v));
    return [
      h('div.tiles', tile(t.workouts.toLocaleString('en-GB'), 'Workouts'), tile(hours(t.minutes), 'Trained'), tile(fmtVolume(t.volume, st.settings.units), 'Lifted'), tile(String(t.records), 'Records')),
      like ? h('p.small.muted', like) : null,
      h('div', h('h3', 'Workouts each month'), h('div', { html: chart.svg })),
      h('div', fact('flame', 'Weeks in a row', String(r.longest)), fact('plan', 'Favourite day', DAY[r.weekday - 1]),
        r.muscle ? fact('target', 'Most trained', MUSCLE_LABEL[r.muscle[0]]) : null, r.exercise ? fact('dumbbell', 'Most done', exName(st, r.exercise[0])) : null, t.cardio ? fact('heart', 'Cardio', hours(t.cardio)) : null),
      r.gains.length ? h('div', h('h3', 'Biggest gains'), r.gains.map((l) => liftRow(st, l))) : null,
    ];
  }));
}

/** On Home for the first week of a month, and around New Year. Once each. */
export function recordBanner(ctx, { today }) {
  const st = ctx.state;
  const md = today.slice(5);
  const year = md >= '12-28' ? Number(today.slice(0, 4)) : md <= '01-10' ? Number(today.slice(0, 4)) - 1 : null;
  const box = (key, title, text, open) => {
    const done = () => store.commit((s) => { s.dismissed[key] = true; });
    return h('div.banner.info', { role: 'region', 'aria-label': title }, h('strong', title), h('span.small', text),
      h('div.row', h('button.btn.small.primary', { type: 'button', onclick: () => { done(); open(); } }, 'Have a look'), h('button.btn.small', { type: 'button', onclick: done }, 'Not now')));
  };
  if (year && !st.dismissed[`year:${year}`]) {
    const n = st.workouts.filter((w) => w.date.startsWith(`${year}-`)).length;
    if (n >= 20) return box(`year:${year}`, `Your ${year}`, `${n} workouts. See what you did with them.`, () => yearSheet(year));
  }
  const last = R.shiftMonth(R.monthOf(today), -1);
  if (md.slice(3) > '07' || st.dismissed[`month:${last}`]) return null;
  const n = st.workouts.filter((w) => R.monthOf(w.date) === last).length;
  return n >= 4 ? box(`month:${last}`, `Your ${R.monthName(last)}`, `${n} workouts. See what improved, what stalled and one thing to change.`, () => monthSheet(last)) : null;
}
