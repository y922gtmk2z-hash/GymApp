// The plan as a schedule: workout and rest cards in the order they come round, then again from the top. Pure, DOM-free.
// routine.cards = [{id, day}|{id, rest: true}]. A workout can be on several cards; what's in it is in routine.sessions, once.
// Where someone is in it is never stored: it's worked out from what's been done since routine.from = {date, at, had?, rested?},
// the last time the cards were changed by hand. The first card was next then. had: rest cards already taken early, so skipped once.
// rested: rest days earlier that week, which only the old order could tell.
import { addDays, uid } from './util.js';

/** The cards, with nothing left over. A plan without any has a rest day after all its workouts. */
export function cardsOf(routine) {
  const { sessions = [], cards } = routine || {};
  const known = new Set(sessions.map((d) => d.id));
  const mine = (cards || []).filter((c) => c.rest || known.has(c.day));
  const on = new Set(mine.map((c) => c.day));
  const rest = sessions.filter((d) => !on.has(d.id)).map((d) => ({ id: `c-${d.id}`, day: d.id }));
  return cards ? [...mine, ...rest] : startCards(sessions);
}
/** How many days apart two workouts ever get, going round, rest days counted. */
export function daysApart(cs, a, b) {
  const at = (id) => cs.map((c, i) => (c.day === id ? i : -1)).filter((i) => i >= 0);
  return Math.min(...at(a).flatMap((i) => at(b).map((j) => { const k = Math.abs(i - j); return Math.min(k, cs.length - k); })));
}
export const startCards = (sessions) => [...sessions.map((d) => ({ id: `c-${d.id}`, day: d.id })), ...(sessions.length > 1 ? [{ id: 'c-rest', rest: true }] : [])];
export const newCard = (day = null) => (day ? { id: `c-${uid()}`, day } : { id: `c-${uid()}`, rest: true });

/** The plan's workouts, once for every time they come round. */
export const dayCards = (routine) => cardsOf(routine).filter((c) => !c.rest).map((c) => routine.sessions.find((d) => d.id === c.day));

/** The most days a week a schedule allows. */
export const mostDays = (work, rests) => Math.max(1, Math.floor((7 * work) / (work + rests)));
export const mostOf = (routine) => { const cs = cardsOf(routine); const n = cs.filter((c) => !c.rest).length; return mostDays(n, cs.length - n); };

// ---------- Moving through it ----------
// state = {cards, i: the next card, had: Set of rest cards to skip when they come round}

const head = (s) => s.cards[s.i];
function settle(s) {
  for (let n = 0; n < s.cards.length && s.had.has(head(s).id); n++) { s.had.delete(head(s).id); s.i = (s.i + 1) % s.cards.length; }
  return s;
}
const step = (s) => { s.i = (s.i + 1) % s.cards.length; return settle(s); };
/** The cards from the next one on, once round. */
export const inOrder = (s) => [...s.cards.slice(s.i), ...s.cards.slice(0, s.i)];

/** Put a workout in the next workout's place. The ones it goes ahead of each move back one, and the rest days stay where they are. */
export function bring(s, day) {
  const n = s.cards.length;
  const slots = Array.from({ length: n }, (_, k) => (s.i + k) % n).filter((k) => !s.cards[k].rest);
  const at = slots.findIndex((k) => s.cards[k].day === day);
  if (at < 1) return s;
  const cards = [...s.cards];
  for (let k = at; k > 0; k--) cards[slots[k]] = s.cards[slots[k - 1]];
  cards[slots[0]] = s.cards[slots[at]];
  s.cards = cards;
  return s;
}
/** A workout done, in its turn or ahead of it. */
export function train(s, day) {
  while (head(s).rest) step(s); // trained through
  return step(bring(s, day));
}

/** Workouts since the last rest card. */
export function sinceRest(s) {
  let n = 0;
  for (let k = 1; k < s.cards.length; k++) { if (s.cards[(s.i - k + s.cards.length) % s.cards.length].rest) return n; n++; }
  return n;
}

/**
 * A day without training. On a rest card, that was the rest. Otherwise, part-way through a run of workouts, a day off that was chosen
 * takes the place of the next rest. One that just happened only does when that rest was a single workout away.
 */
export function dayOff(s, chosen) {
  if (head(s).rest) return step(s);
  if (!sinceRest(s)) return s;
  const ahead = inOrder(s).slice(1);
  const at = ahead.findIndex((c) => c.rest);
  if (at < 0 || (!chosen && at > 0)) return s;
  for (let k = at; ahead[k]?.rest; k++) if (!s.had.has(ahead[k].id)) { s.had.add(ahead[k].id); break; }
  return s;
}

/**
 * Where someone is, before today is over. Null with no workouts.
 * turns: every planned workout done, oldest first [{id, date, at}]. lifted(date): any lifting that day. off(date): a day off by choice.
 * early(date, at): was there lifting that day, up to then?
 */
export function whereNow(routine, today, { turns, lifted, off, early }) {
  const cards = cardsOf(routine);
  if (!cards.some((c) => c.day)) return null;
  const { from } = routine;
  const after = (t) => !from || t.date > from.date || (t.date === from.date && t.at > from.at);
  const todo = turns.filter((t) => after(t) && t.date <= today);
  const s = settle({ cards, i: 0, had: new Set((from?.had || []).filter((id) => cards.some((c) => c.id === id))) });
  let k = 0;
  for (let d = from?.date || todo[0]?.date || today; d <= today; d = addDays(d, 1)) {
    const start = k;
    for (; k < todo.length && todo[k].date === d; k++) train(s, todo[k].id);
    const changed = d === from?.date;
    if (k > start || (changed && early(d, from.at))) continue;
    if (lifted(d)) { if (head(s).rest) step(s); continue; } // something else on a rest day: no rest, but the day's gone
    if (d === today) break;
    // The day the cards were changed isn't one that was missed.
    if (head(s).rest || off(d) || !changed) dayOff(s, off(d));
  }
  return s;
}

export const copyOf = (s) => ({ ...s, had: new Set(s.had) });

/** The next n cards, in order, leaving out those already taken. */
export function coming(state, n) {
  const s = copyOf(state);
  return Array.from({ length: n }, () => { const c = head(s); step(s); return c; });
}

/** Where the next workout falls between two rests: {nth, of}. Null when there's no rest to count to, or only one workout. */
export function runOf(state) {
  if (!state?.cards.some((c) => c.rest)) return null;
  const s = copyOf(state);
  while (head(s).rest) step(s);
  const behind = sinceRest(s);
  const of = behind + inOrder(s).findIndex((c) => c.rest);
  return of > 1 ? { nth: behind + 1, of } : null;
}
