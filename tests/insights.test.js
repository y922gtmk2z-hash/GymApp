// The easy wins the coach looks for: rests, order, harder versions, gaps and aiming too low.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../js/coach.js';
import { withSampleData } from '../js/sample.js';
import { defaults } from '../js/schema.js';
import { LIBRARY } from '../js/data.js';
import { addDays, weekStart } from '../js/util.js';

const today = '2026-03-11';
const wk = weekStart(today);
const name = (id) => LIBRARY.find((e) => e.id === id)?.name || id;
const args = (st) => ({ st, today, library: LIBRARY, profiles: st.profiles, settings: st.settings, goal: 'general', focus: st.builder.focus, prefs: st.exercisePrefs, supersets: false, name });
const item = (exId, o = {}) => { const e = LIBRARY.find((x) => x.id === exId); return { exId, muscle: e.primary, type: e.type, sets: 4, repMin: 8, repMax: 12, restSec: 30, ...o }; };

/** A plan of these workouts, done three times a week for eight weeks. reps(exId, set) and kg(exId, weeksAgo) say how it went. */
function trained(days, { reps = () => 9, kg = (id, ago) => 60 - ago, perWeek = 3 } = {}) {
  const s = withSampleData(defaults(), today);
  s.workouts = []; s.plans = {}; s.liftGoals = [];
  s.routine = { ...s.routine, active: true, sessions: days.map((xs, i) => ({ id: `d${i}`, name: `Day ${i}`, profileId: 'gym', minutes: 60, muscles: [...new Set(xs.map((e) => e.muscle))], exercises: xs })) };
  let n = 0;
  for (let ago = 8; ago >= 1; ago--) {
    const w0 = addDays(wk, -7 * ago);
    s.plans[w0] = { weekStart: w0, sessions: [], deload: false };
    for (let k = 0; k < perWeek; k++, n++) {
      const d = s.routine.sessions[n % days.length];
      s.workouts.push({ id: `w${n}`, date: addDays(w0, k * (perWeek > 4 ? 1 : 2)), sessionId: `w${n}`, place: 'gym', durationSec: 3000, cardio: [], prs: [], exercises: d.exercises.map((e) => ({ exId: e.exId, repMin: e.repMin, repMax: e.repMax, restSec: e.restSec,
        sets: Array.from({ length: e.sets }, (_, j) => ({ kg: LIBRARY.find((x) => x.id === e.exId).load === 'bodyweight' || e.exId === 'pushup' ? 0 : kg(e.exId, ago), reps: reps(e.exId, j), done: true })) })) });
    }
  }
  return s;
}
const only = (s, rules = C.PROGRESS) => C.suggest(args(s), rules);
const PPL = () => [[item('bench_bb', { sets: 5 }), item('ohp_bb'), item('pushdown')], [item('row_bb'), item('lat_pulldown'), item('curl_db')], [item('squat_bb', { sets: 5 }), item('rdl_bb'), item('lying_leg_curl')]];

test('nothing to say when everything is moving', () => assert.equal(only(trained(PPL().map((d) => d.map((e) => ({ ...e, restSec: 90 }))))), null));

test('reps that fall away on short rests: rest longer', () => {
  const falling = (id, j) => (id === 'bench_bb' ? [11, 9, 8, 7, 6][j] : 9);
  const s = trained(PPL(), { reps: falling });
  const r = only(s);
  assert.equal(r.key, 'rest');
  assert.deepEqual(r.options[0].rest, { exIds: ['bench_bb'], sec: 90 });
  assert.match(r.evidence, /from about 11 to 6 by the last set, on 30 sec rests/);
  assert.match(r.options[0].lines[0], /rests go from 30 to 90 sec/);
  s.dismissed.restTip = addDays(today, -10);
  assert.notEqual(only(s)?.key, 'rest', 'said no to it in a workout');
  assert.notEqual(only(trained(PPL().map((d) => d.map((e) => ({ ...e, restSec: 120 }))), { reps: falling }))?.key, 'rest', 'already resting');
});

test('a stuck lift that always comes late goes first, and back again', () => {
  const plan = PPL().map((d) => d.map((e) => ({ ...e, restSec: 90 })));
  plan[0] = [plan[0][0], item('incline_bb', { restSec: 90 }), item('ohp_bb', { restSec: 90 })];
  const s = trained(plan, { kg: (id, ago) => (id === 'ohp_bb' ? 40 : 60 - ago) });
  const r = only(s);
  assert.equal(r.key, 'first:ohp_bb');
  assert.equal(r.trial, 4);
  const after = C.applyEdits(s.routine, r.options[0].edits, args(s));
  assert.equal(after.sessions[0].exercises[0].exId, 'ohp_bb');
  const back = C.applyEdits(after, C.undoEdits(s.routine, r.options[0].edits, args(s)), args(s));
  assert.deepEqual(back.sessions[0].exercises.map((e) => e.exId), s.routine.sessions[0].exercises.map((e) => e.exId));
  s.liftGoals = [{ id: 'g', exId: 'bench_bb', kind: 'kg', start: 60, target: 90, from: addDays(today, -40), by: addDays(today, 60), plan: true }];
  assert.notEqual(only(s)?.key, 'first:ohp_bb', 'never ahead of a goal');
});

test('an exercise that got easy moves on to a harder one', () => {
  const plan = PPL().map((d) => d.map((e) => ({ ...e, restSec: 90 })));
  plan[0].push(item('pushup', { restSec: 60 }));
  const at = (n) => only(trained(plan, { reps: (id) => (id === 'pushup' ? n : 9) }));
  const r = at(12);
  assert.equal(r.key, 'harder:pushup');
  assert.equal(r.how, 'deficit_pushup');
  assert.equal(r.act, undefined, 'something new is shown before it changes');
  assert.notEqual(at(11)?.key, 'harder:pushup');
});

test('something kept quiet can still be the next step up, unless it was ruled out', () => {
  const plan = PPL().map((d) => d.map((e) => ({ ...e, restSec: 90 })));
  plan[0].push(item('pike_pushup', { restSec: 60 }));
  const s = trained(plan, { reps: (id) => (id === 'pike_pushup' ? 12 : 9), kg: (id, ago) => (id === 'pike_pushup' ? 0 : 60 - ago) });
  const ask = (prefs) => C.suggest({ ...args(s), prefs }, C.PROGRESS);
  assert.equal(ask({ exclude: ['pike_pushup_up'], favourite: [], quiet: ['pike_pushup_up'] })?.how, 'pike_pushup_up');
  assert.notEqual(ask({ exclude: ['pike_pushup_up'], favourite: [], quiet: [] })?.how, 'pike_pushup_up');
});

test('a big muscle the plan has little for gets more', () => {
  const chesty = [[item('bench_bb', { restSec: 90 }), item('incline_bb', { restSec: 90 })], [item('squat_bb', { restSec: 90 }), item('rdl_bb', { restSec: 90 })], [item('bench_db', { restSec: 90 }), item('row_db', { sets: 2, restSec: 90 })]];
  const s = trained(chesty);
  const r = only(s);
  assert.equal(r.key, 'gap:back');
  assert.match(r.title, /Back is getting less than chest/);
  assert.equal(r.act, 'Add 2 sets of one-arm dumbbell row');
  chesty[2].pop();
  chesty[1].pop();
  const none = only(trained(chesty));
  assert.match(none.key, /^gap:(back|hamstrings)$/);
  assert.ok(none.options[0].edits[0].type === 'add' && none.options[0].lines.length, 'nothing for it yet: adds an exercise');
  s.builder.focus = { back: 'minimal' };
  assert.notEqual(only(s)?.key, 'gap:back', 'chosen on purpose');
});

test('training more than you aim for raises the goal, never past six', () => {
  const at = (perWeek) => only(trained(PPL().map((d) => d.map((e) => ({ ...e, restSec: 90 }))), { perWeek }), C.HABITS);
  const r = at(5);
  assert.deepEqual([r.key, r.options[0].aim], ['up:3', 5]);
  assert.notEqual(at(3)?.key, 'up:3');
});

test('recovery comes before progress, and progress before tidying up', () => {
  const at = (x) => C.RULES.indexOf(x);
  assert.ok(at(C.RECOVERY[0]) < at(C.PROGRESS[0]) && at(C.PROGRESS[C.PROGRESS.length - 1]) < at(C.HABITS[0]));
});
