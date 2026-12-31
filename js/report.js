// One readable file of goals, plan and every workout, to give to an AI such as Claude. The app never sends it anywhere. Pure.
// It has to make sense to someone who's never seen the app: names instead of codes, and what each number means.
import { allActivities, allExercises, isAssisted, isMain, isTimed } from './data.js';
import { isRest } from './away.js';
import { isPair, sideOf } from './counting.js';
import { cardsOf } from './schedule.js';
import { bestSets, sessionsOf } from './stats.js';
import { goalFor } from './streak.js';
import { countText, fmtWeight, fromKg, loadKind, rangeText, setLinesText } from './units.js';
import { fmtDate, lower, weekStart } from './util.js';

const STYLE = { general: 'general fitness', muscle: 'building muscle', strength: 'strength' };
const day = (d) => fmtDate(d, { year: true });
const plural = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.map((c) => String(c).replace(/\|/g, '/')).join(' | ')} |`);
/** What someone typed, kept to one line so it can't pass for a heading or a row. */
const typed = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export function report(st, today) {
  const u = st.settings.units;
  const library = allExercises(st.customExercises);
  const acts = allActivities(st.customActivities);
  const byId = (id) => library.find((e) => e.id === id);
  const name = (id) => typed(byId(id)?.name) || id;
  const body = (id) => loadKind(byId(id)) === 'bodyweight';
  const place = (id) => typed(st.profiles.find((p) => p.id === id)?.name);
  const sets = (list, id, timed) => setLinesText(list, u, timed).map((t) => (isAssisted(id) ? t.replace(` ${u} ×`, ` ${u} of help ×`) : body(id) ? t.replace(` ${u} ×`, ` ${u} added ×`) : t)).join('; ');
  const workouts = [...st.workouts].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.endedAt || 0) - (b.endedAt || 0)));
  const done = [...new Set(workouts.flatMap((w) => (w.exercises || []).map((e) => e.exId)))];
  const used = [...new Set([...done, ...[...(st.routine?.sessions || []), ...(st.mine || [])].flatMap((d) => d.exercises.map((e) => e.exId))])].map(byId).filter(Boolean);
  const names = (list) => list.map((e) => lower(e.name)).join(', ');

  const about = () => {
    const weights = st.metrics.filter((m) => Number.isFinite(m.weightKg)).sort((a, b) => (a.date < b.date ? -1 : 1));
    const [first, last] = [weights[0], weights.at(-1)];
    return [
      last ? `- Body weight: ${fmtWeight(last.weightKg, u)} on ${day(last.date)}${first !== last ? `, from ${fmtWeight(first.weightKg, u)} on ${day(first.date)}` : ''}` : null,
      st.settings.standards ? `- Sex: ${st.settings.standards}` : null,
      st.settings.heightCm ? `- Height: ${st.settings.heightCm} cm` : null,
      st.settings.born ? `- Born in ${st.settings.born}` : null,
      `- Training for: ${STYLE[st.builder.goal] || st.builder.goal}`,
      `- Weekly goal: ${plural(goalFor(st.game.goals, weekStart(today)), 'day')} of training`,
      workouts.length ? `- ${plural(workouts.length, 'workout')} logged since ${day(workouts[0].date)}` : '- No workouts logged yet',
      ...st.resting.filter((r) => !r.back).map((r) => `- Avoiding ${lower(name(r.exId))} because it hurts, since ${day(r.since)}`),
      ...st.away.filter((a) => !isRest(a)).map((a) => `- Time off: ${day(a.from)} to ${day(a.to)}`),
    ];
  };
  const goals = () => st.liftGoals.map((g) => {
    const n = (x) => (g.kind === 'reps' ? countText(x, isTimed(g.exId)) : `${fmtWeight(x, u)} for 1 rep`);
    return `- ${name(g.exId)}: ${n(g.target)} by ${day(g.by)}. Started at ${g.kind === 'reps' ? '' : 'about '}${n(g.start)} on ${day(g.from)}.${g.done ? ` Ended ${day(g.done)}.` : ''}`;
  });
  const whatsIn = (d) => ['', `### ${typed(d.name)}${place(d.profileId) ? ` (${place(d.profileId)})` : ''}`, d.own ? 'I picked these exercises myself.' : null, d.heft ? `Made to be ${d.heft === 'medium' ? 'medium weight' : d.heft}.` : null,
    ...d.exercises.map((e) => `- ${name(e.exId)}: ${plural(e.sets, 'set')} of ${rangeText(e)}${rangeText(e).endsWith('sec') ? '' : ' reps'}${e.restSec ? `, ${e.restSec} sec rest` : ''}`)];
  const plan = () => {
    const r = st.routine;
    if (!r?.sessions?.length) return [];
    const title = (id) => typed(r.sessions.find((d) => d.id === id)?.name);
    return [`Workouts and rest days in order, then round again. If a day is missed, the next one waits: ${cardsOf(r).map((c) => (c.rest ? 'rest' : title(c.day))).join(' → ')}.`,
      ...r.sessions.flatMap(whatsIn)];
  };
  const mine = () => (st.mine?.length ? ['Not in my plan. I can do them on any day.', ...st.mine.flatMap(whatsIn).filter((x) => x !== null)] : []);
  const reading = () => {
    const kinds = (k) => used.filter((e) => loadKind(e) === k);
    const pairs = used.filter(isPair);
    const sides = used.filter(sideOf);
    const help = used.filter((e) => isAssisted(e.id));
    return [
      `- "60 ${u} × 10, 9, 8" is three sets at that weight. Warm-ups are left out.`,
      kinds('barbell').length ? '- Barbell weights are the total, bar included.' : null,
      pairs.length ? `- Two weights at once, logged as the weight of one: ${names(pairs)}.` : null,
      sides.length ? `- One side at a time, with reps for each side: ${names(sides)}.` : null,
      help.length ? '- On assisted pull-ups the weight is help from the machine, so less is harder.' : null,
      '- Exercises without a weight are done with body weight. "Added" is a weight on top of it.',
      '- "Drop" is extra reps at a lighter weight straight after a set.',
      '- "Lighter on purpose" is an easy day, not a loss of strength.',
      '- Machines, cables and dumbbells can differ from place to place, so only compare them at the same one.',
      '- Estimates of a 1 rep max are worked out from sets, not tested. They\'re rough, above all from sets of more than 10. Several sets at one weight count for a bit more than one.',
      '- The app raises a weight once every set reaches the top of its rep range.',
    ];
  };
  const best = new Map(bestSets(workouts).map((b) => [b.exId, b]));
  const est = (s) => (s?.est ? `${Math.round(fromKg(s.est, u))} ${u}` : '–');
  const lifts = () => done.map((id) => ({ id, all: sessionsOf(id, workouts).reverse() })).filter((x) => x.all.length).sort((a, b) => b.all.length - a.all.length).map(({ id, all }) => {
    const [a, z] = [all[0], all.at(-1)];
    const main = (s) => `${sets(s.sets.filter(isMain), id, s.timed)} (${day(s.date)})`;
    const b = best.get(id);
    const known = body(id) ? [] : all.filter((s) => s.est); // an added weight alone says nothing about a max
    return [name(id), all.length, main(a), all.length > 1 ? main(z) : '–', b ? sets([b], id, z.timed) : '–', known.length > 1 ? `${est(known[0])} → ${est(known.at(-1))}` : est(known[0])];
  });
  const log = () => workouts.flatMap((w) => ['', `### ${fmtDate(w.date, { weekday: true, year: true })}: ${typed(w.name)}`,
    [place(w.place), w.durationSec ? `${Math.round(w.durationSec / 60)} min` : null, w.part ? 'stopped early' : null].filter(Boolean).join(', ') || null,
    ...(w.exercises || []).map((e) => {
      const real = e.sets.filter((s) => !s.warmup);
      const extra = [e.eased ? 'lighter on purpose' : null, e.test ? 'test day' : null, typed(e.note) ? `note: ${typed(e.note)}` : null].filter(Boolean).join('; ');
      return real.length ? `- ${name(e.exId)}: ${sets(real, e.exId, e.timed)}${extra ? ` (${extra})` : ''}` : null;
    }),
    ...(w.cardio || []).map((c) => `- ${typed(acts.find((a) => a.id === c.activityId)?.name) || c.activityId}: ${c.minutes} min${c.distanceKm ? `, ${c.distanceKm} km` : ''}${c.avgHr ? `, ${c.avgHr} bpm` : ''}`),
    typed(w.note) ? `- Note: ${typed(w.note)}` : null]);

  const part = (title, lines) => { const all = lines.filter((x) => x !== null); return all.length ? ['', `## ${title}`, '', ...all] : []; };
  const rows = lifts();
  return [`# My gym log, ${day(today)}`, '',
    'Everything below is from my workout app. Please look through it and tell me:', '',
    '1. What\'s going well, and what\'s stalling?',
    ...(st.liftGoals.length ? ['2. Am I on course for my goals?'] : ['2. What would be a realistic goal for me?']),
    '3. What are the two or three changes to my plan that would help most, and why?', '',
    'Go by the numbers, show me the ones you used, and say so when there isn\'t enough to go on.',
    ...part('How to read it', reading()),
    ...part('About me', about()),
    ...part('Goals', goals()),
    ...part('My plan', plan()),
    ...part('My other workouts', mine()),
    ...part('Each exercise so far', rows.length ? table(['Exercise', 'Sessions', 'First time', 'Latest', 'Best set', 'Estimated 1 rep max'], rows) : []),
    ...part('Every workout, oldest first', log().slice(1)),
  ].join('\n') + '\n';
}
