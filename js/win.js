// Today's win: the one thing in a workout most worth getting. Pure, and worked out every time, never stored.
// It only points at what the plan already asks for. When a weight goes up is always stepOf()'s answer, never a second rule.
import { isMain } from './data.js';
import { exerciseHistory, historyAt, isAvailable } from './engine.js';
import { activeGoals, firstOne, fromNone } from './goals.js';
import { takingItEasy } from './day.js';
import { NEAR, planOf, stepOf } from './steps.js';
import { isHarder, loadKind } from './units.js';

const same = (a, b) => Math.abs((a || 0) - (b || 0)) < 1e-6;
/** Sets that count. A planned exercise has a number, a workout's has a list. */
const work = (e) => (Array.isArray(e.sets) ? e.sets.filter(isMain) : []);
const setCount = (e) => (Array.isArray(e.sets) ? work(e).length : e.sets);
const usable = (s) => s.done && Number.isFinite(s.reps) && s.reps > 0;

/** A goal from none that everything else says is worth a first try, among the muscles being trained: {g, ready} or null. profile: what's there to use. */
export function firstTry(st, entries, library, { today, profile }) {
  const ex = (id) => library.find((x) => x.id === id);
  if (!profile) return null;
  for (const g of activeGoals(st.liftGoals)) {
    const lift = ex(g.exId);
    if (!lift || !fromNone(g, st.workouts) || !isAvailable(lift, profile) || entries.some((e) => e.exId === g.exId) || !entries.some((e) => ex(e.exId)?.primary === lift.primary)) continue;
    const ready = firstOne(g, { ...st, library, today });
    if (ready?.ready) return { g, ready };
  }
  return null;
}

/**
 * entries: what's planned, or what's in the workout that's running (then pass it as w). Null when nothing is close, or it's a time to take it easy.
 * kind: test (a goal's test) · first (a first full one) · near (toGo reps from `to`; need on every set) · new (never lifted `to` before).
 */
export function winOf(st, entries, library, { today, profile = null, w = null, kit = profile }) {
  if (takingItEasy(st, today, w)) return null;
  const test = entries.find((e) => e.test);
  if (test) return { kind: 'test', exId: test.exId, test: test.test };
  const first = firstTry(st, entries, library, { today, profile: kit });
  if (first) return { kind: 'first', exId: first.g.exId };
  const goals = activeGoals(st.liftGoals).map((g) => g.exId);
  const all = entries.flatMap((e, i) => {
    const ex = library.find((x) => x.id === e.exId);
    if (!ex || e.eased || !e.repMax) return [];
    const s = stepOf(st, ex, { sets: setCount(e), repMin: e.repMin, repMax: e.repMax }, { today, profile });
    if (!s || s.finding || ['layoff', 'rusty', 'deload'].includes(s.next.reason)) return [];
    const kind = loadKind(ex);
    const kg = e.suggestion?.kg ?? s.next.kg; // a pushed one opens heavier
    const rank = [goals.includes(e.exId) ? 0 : ex.type === 'compound' ? 1 : 2, s.toGo, i];
    if (s.state === 'hold' && s.toGo > 0 && s.toGo <= NEAR && !same(s.to, s.kg) && same(kg, s.kg)) {
      const last = s.last[0].sets.filter((x) => same(x.kg, s.kg)).length;
      return [{ kind: 'near', exId: e.exId, kg: s.kg, to: s.to, toGo: s.toGo, need: s.repMax, sets: setCount(e), more: setCount(e) > last, rank }];
    }
    const past = historyAt(exerciseHistory(e.exId, st.workouts), profile?.id || null, kind).flatMap((h) => h.sets);
    return isHarder(kg, s.kg, kind) && past.every((x) => isHarder(kg, x.kg || 0, kind)) ? [{ kind: 'new', exId: e.exId, kg: s.kg, to: kg, need: e.repMin, rank }] : [];
  });
  const by = (a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.rank[2] - b.rank[2];
  const best = all.filter((x) => x.kind === 'near').sort(by)[0] || all.sort(by)[0];
  if (!best) return null;
  const { rank, ...win } = best;
  return win;
}

/** Where the win's exercise stands once these sets are in: exactly what the finish screen and the next workout will say. */
function after(st, w, e, sets, library, { today, profile }) {
  const ex = library.find((x) => x.id === e.exId);
  const saved = { id: w.id, date: w.date, endedAt: Infinity, place: profile?.id || null, exercises: [{ ...e, sets: sets.map((s) => ({ ...s, kg: s.kg || 0, done: true })) }] };
  const now = { ...st, workouts: [...st.workouts.filter((x) => x.id !== w.id), saved] };
  return stepOf(now, ex, planOf(st, { ...e, sets }), { today, profile });
}

const hit = (win, e, s, kind) => (win.kind === 'test' ? (win.test.kind === 'reps' ? s.reps >= win.test.target : s.kg >= win.test.target - 1e-6)
  : !isHarder(win.to, s.kg || 0, kind) && s.reps >= win.need);

/** How it's going: {state: 'open' | 'got' | 'missed', to, toGo}. to: the weight it goes up to; toGo: the reps it was short by. */
export function winState(st, w, win, library, { today, profile = null }) {
  const e = w.exercises.find((x) => x.exId === win.exId);
  const done = e ? work(e).filter(usable) : [];
  if (!done.length || e.eased || win.kind === 'first') return { state: 'open' };
  const left = work(e).some((s) => !s.done);
  const kind = loadKind(library.find((x) => x.id === e.exId));
  if (win.kind !== 'near') return { state: done.some((s) => hit(win, e, s, kind)) ? 'got' : left ? 'open' : 'missed', to: win.to };
  if (left) return { state: done.some((s) => !isHarder(s.kg || 0, win.kg, kind) && s.reps < win.need) ? 'missed' : 'open' };
  const s = after(st, w, e, done, library, { today, profile });
  return s?.state === 'up' ? { state: 'got', to: s.to } : { state: 'missed', toGo: s?.state === 'hold' ? s.toGo : null };
}

/** Is set j of exercise i the one that decides it? {to, need} or null. For a weight that would go up, all that's left is this set. */
export function winSet(st, w, win, [i, j], library, { today, profile = null }) {
  const e = w.exercises[i];
  const s = e?.sets[j];
  if (!s || s.done || !isMain(s) || e.exId !== win.exId || win.kind === 'first') return null;
  if (winState(st, w, win, library, { today, profile }).state !== 'open') return null;
  const kind = loadKind(library.find((x) => x.id === e.exId));
  const others = work(e).filter((x) => x !== s);
  if (win.kind === 'test') return win.test.kind === 'reps' || s.kg >= win.test.target - 1e-6 ? { need: win.test.kind === 'reps' ? win.test.target : 1, to: win.test.target } : null;
  if (win.kind === 'new') return !others.some((x) => x.done) && !isHarder(win.to, s.kg || 0, kind) ? { need: win.need, to: s.kg } : null;
  if (others.some((x) => !x.done) || !same(s.kg, win.kg)) return null;
  const then = after(st, w, e, [...others.filter(usable), { ...s, reps: win.need }], library, { today, profile });
  return then?.state === 'up' ? { need: win.need, to: then.to } : null;
}
