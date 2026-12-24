import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as I from '../js/ideas.js';
import { LIBRARY, PATTERNS, defaultProfiles } from '../js/data.js';
import { defaultFocus, defaults } from '../js/schema.js';
import { fillAll, list, newDay, templates } from '../js/routine.js';
import { addDays } from '../js/util.js';
import { routineOf } from './helpers.js';

const ctx = (o = {}) => ({ goal: 'muscle', focus: defaultFocus(), supersets: false, library: LIBRARY, profiles: defaultProfiles(), settings: {}, prefs: {}, ...o });
const ex = (id) => LIBRARY.find((e) => e.id === id);
const ids = (d) => d.exercises.map((e) => e.exId);
const dayOf = (xs, o = {}) => { const d = { ...newDay({ minutes: 60, ...o }), exercises: xs.reduce((l, id) => list.add(l, ex(id), 'muscle'), []) }; return { ...d, muscles: [...new Set(d.exercises.map((e) => e.muscle))] }; };
const logged = (exId, n, every = 7) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, date: addDays('2026-08-03', i * every), endedAt: i, exercises: [{ exId, sets: [{ kg: 20, reps: 10, done: true }] }] }));

test('shuffle: new exercises for the same muscles, and the same sets, in the same places', () => {
  for (const profileId of ['gym', 'home']) for (const n of [2, 3, 4]) {
    const days = routineOf(n, { profileId }).sessions;
    days.forEach((d, i) => {
      const others = days.filter((_, k) => k !== i);
      const { exercises, changed, stuck } = I.shuffleDay(d, others, ctx());
      if (profileId === 'gym') assert.equal(changed, d.exercises.length);
      assert.equal(changed + stuck, d.exercises.length);
      assert.equal(exercises.filter((e, k) => e.exId !== d.exercises[k].exId).length, changed);
      assert.deepEqual(exercises.map((e) => [e.muscle, e.sets, e.group]), d.exercises.map((e) => [e.muscle, e.sets, e.group]));
      assert.equal(new Set(ids({ exercises })).size, exercises.length, 'nothing twice');
      assert.equal(ids({ exercises }).filter((x, k) => x !== d.exercises[k].exId && ids(d).includes(x)).length, 0, 'not just moved around');
    });
  }
});

test('shuffle keeps goal lifts, and never picks what\'s ruled out', () => {
  const d = dayOf(['bench_bb', 'cable_fly', 'pushdown']);
  const { exercises } = I.shuffleDay(d, [], ctx({ prefs: { exclude: ['db_fly', 'oh_ext_db'] } }), { keep: ['bench_bb'] });
  assert.equal(exercises[0].exId, 'bench_bb');
  assert.ok(!ids({ exercises }).some((x) => ['db_fly', 'oh_ext_db', 'cable_fly', 'pushdown'].includes(x)));
});

test('shuffle swaps like for like: a big lift with a weight stays one', () => {
  const [a] = I.shuffleDay(dayOf(['bench_bb']), [], ctx()).exercises;
  assert.equal(ex(a.exId).type, 'compound');
  assert.ok(!['pushup', 'deficit_pushup'].includes(a.exId));
  const home = I.shuffleDay(dayOf(['bench_db', 'incline_db', 'db_fly'], { profileId: 'home' }), [], ctx());
  assert.deepEqual([ids(home), home.stuck], [['bench_db', 'incline_db', 'db_fly'], 3], 'with only push-ups left, it stays');
});

test('shuffling again brings up others before it repeats', () => {
  let d = dayOf(['curl_db']);
  const seen = [];
  for (let i = 0; i < 6; i++) { seen.push(...ids(d)); d = { ...d, exercises: I.shuffleDay(d, [], ctx(), { seen }).exercises }; }
  assert.equal(new Set(seen).size, 6);
});

test('what a goal or a trial is built on is kept', () => {
  const st = defaults();
  st.liftGoals = [{ id: 'a', exId: 'bench_bb', kind: 'kg', start: 50, target: 60, from: '2026-11-01', by: '2027-02-01', plan: true }, { id: 'b', exId: 'pullup', kind: 'reps', start: 0, target: 1, from: '2026-11-01', by: '2027-02-01', plan: true }, { id: 'c', exId: 'squat_bb', done: '2026-11-01' }];
  st.coach.trials = [{ id: 't', since: '2026-11-01', weeks: 4, watch: ['cable_fly'], undo: [{ type: 'put', exId: 'hammer_curl', item: { exId: 'curl_db' } }] }];
  const keep = I.keepIds(st, LIBRARY);
  for (const id of ['bench_bb', 'pullup', 'lat_pulldown', 'cable_fly', 'hammer_curl']) assert.ok(keep.includes(id), id);
  assert.ok(!keep.includes('squat_bb'), 'a finished goal holds nothing');
});

test('a movement the plan lacks comes first, instead of one that\'s doubled up', () => {
  const d = dayOf(['pullup', 'lat_pulldown', 'curl_db']);
  const [x] = I.exerciseIdeas(d, [], ctx());
  assert.equal(ex(x.exId).pattern, 'h_pull');
  assert.equal(x.instead, 'lat_pulldown');
  assert.match(x.why, /Works your back by rowing/);
  const [y] = I.exerciseIdeas(d, [], ctx(), { keep: ['lat_pulldown'] });
  assert.equal(y.instead, 'pullup', 'never the one being kept');
  assert.ok(!I.exerciseIdeas(d, [dayOf(['row_bb'])], ctx()).some((i) => /rowing/.test(i.why)), 'another workout already does it');
});

test('something done for months is offered a change, but not a big lift', () => {
  const d = dayOf(['bench_bb', 'pushdown']);
  const known = [...logged('pushdown', 10), ...logged('bench_bb', 10)];
  const got = I.exerciseIdeas(d, [dayOf(['cable_fly'])], ctx(), { workouts: known });
  assert.equal(got[0].instead, 'pushdown');
  assert.match(got[0].why, /You've done that 10 times/);
  assert.ok(!got.some((x) => x.instead === 'bench_bb'));
  assert.ok(!I.exerciseIdeas(d, [], ctx(), { workouts: logged('pushdown', 10, 2) }).some((x) => /times/.test(x.why)), 'ten times in three weeks isn\'t long');
});

test('a favourite that isn\'t planned is offered', () => {
  const got = I.exerciseIdeas(dayOf(['curl_bb']), [], ctx({ prefs: { favourite: ['hammer_curl'] } }));
  assert.deepEqual(got.map((x) => [x.exId, x.instead]), [['hammer_curl', 'curl_bb']]);
  assert.match(got[0].why, /favourites/);
});

test('every ready-made workout gets ideas that hold up', () => {
  for (const profileId of ['gym', 'home']) for (const n of [2, 3, 4, 6]) for (const t of templates(n)) {
    const c = ctx();
    const days = fillAll(t.days.map((muscles) => newDay({ muscles, profileId, minutes: 60 })), c);
    days.forEach((d, i) => {
      const others = days.filter((_, k) => k !== i);
      const got = I.exerciseIdeas(d, others, c, { turn: i });
      assert.ok(got.length <= 2);
      const planned = new Set(days.flatMap(ids));
      for (const x of got) {
        assert.ok(!planned.has(x.exId));
        assert.ok(!x.instead || ids(d).includes(x.instead));
        assert.ok(!x.instead || ex(x.instead).primary === ex(x.exId).primary);
      }
      assert.equal(new Set(got.map((x) => ex(x.exId).primary)).size, got.length, 'one for each muscle');
    });
  }
});

test('every movement has plain words', () => { for (const p of PATTERNS) assert.ok(I.MOVES[p], p); });

test('an added exercise goes after its muscle, never inside a superset', () => {
  let xs = dayOf(['bench_bb', 'cable_fly', 'pushdown', 'curl_db']).exercises;
  assert.deepEqual(I.addTo(xs, ex('pec_deck'), ctx()).map((e) => e.exId), ['bench_bb', 'cable_fly', 'pec_deck', 'pushdown', 'curl_db']);
  xs = list.pair(xs, 1);
  assert.deepEqual(I.addTo(xs, ex('pec_deck'), ctx()).map((e) => e.exId), ['bench_bb', 'cable_fly', 'pushdown', 'pec_deck', 'curl_db']);
});
