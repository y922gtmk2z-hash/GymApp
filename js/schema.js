// State schema: defaults, migrations and validation. Pure, Node-testable.
import { MUSCLES, defaultProfiles, dayName, findExercise, isTimed } from './data.js';
import { HOLD } from './engine.js';
import { routineFromPlan, musclesIn } from './routine.js';
import { lastDone } from './rotation.js';
import { startCards } from './schedule.js';
import { E1RM_MAX_REPS, e1rmSeries, isWorking, recomputeAllPRs, worth } from './stats.js';
import { usesWeight } from './units.js';
import { addDays, uid } from './util.js';

export const VERSION = 22;

/** Rest between sets, in seconds, until someone changes it: longer after the big lifts, where it's worth the most reps. */
export const DEFAULT_REST = { compound: 90, isolation: 60 };
/** For more sets in less time. Everyone started on it once, so setup offers it, and nobody who has it is moved off it. */
export const SHORT_REST = 30;
/** For sets of 6 or fewer: the weight only goes up if there's time to get your breath back. */
export const HEAVY_REST = { compound: 180, isolation: 90 };

export const DEFAULT_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];

export function defaultFocus() {
  return Object.fromEntries(MUSCLES.map((m) => [m, 'maintain']));
}

export function defaults() {
  return {
    version: VERSION,
    user: { id: uid(), name: '' },
    settings: {
      units: 'kg',
      theme: 'dark',
      restDefaults: { ...DEFAULT_REST },
      restOverrides: {},
      autoWarmups: true,
      barKg: 20,
      standards: null, // 'male' or 'female': who strength is compared with, see level.js
      heightCm: null, // with the year of birth, only for calories (burn.js)
      born: null,
      plates: [...DEFAULT_PLATES],
    },
    profiles: defaultProfiles(),
    customExercises: [],
    customActivities: [],
    exercisePrefs: { exclude: [], favourite: [] },
    exerciseNotes: {},
    routine: null, // the user's own plan, see routine.js and rotation.js
    mine: [], // workouts they made for themselves, see mine.js
    quick: { minutes: 30, muscles: ['chest', 'back', 'quads'], equipment: null, goal: 'general', supersets: false },
    game: { goals: [] }, // weekly training-day goals, see streak.js
    block: null,
    onboarded: false,
    builder: {
      supersets: false,
      goal: 'muscle',
      focus: defaultFocus(),
    },
    plans: {},
    workouts: [],
    activeWorkout: null,
    timer: null,
    metrics: [],
    targets: {},
    dismissed: {},
    away: [],
    resting: [],
    liftGoals: [], // see goals.js
    coach: { log: [], trials: [] },
    lastExportAt: null,
    lastDeloadWeek: null,
  };
}

/**
 * Migrations: MIGRATIONS[n] upgrades a version-n document to version n+1.
 * Version 0 = unversioned early drafts (no `version` field).
 */
export const MIGRATIONS = {
  0: (s) => {
    const d = defaults();
    const out = { ...d, ...s, version: 1 };
    out.settings = { ...d.settings, ...(s.settings || {}) };
    out.user = { ...d.user, ...(s.user || {}) };
    if (s.plan && !s.plans) {
      out.plans = { [s.plan.weekStart]: s.plan };
      delete out.plan;
    }
    return out;
  },
};

MIGRATIONS[1] = (s) => {
  const d = defaults();
  const out = { ...s, version: 2 };
  out.settings = { ...d.settings, ...s.settings };
  out.builder = { supersets: false, weeks: 1, ...s.builder };
  out.exercisePrefs = s.exercisePrefs || { exclude: [], favourite: [] };
  out.exerciseNotes = s.exerciseNotes || {};
  out.block = s.block ?? null;
  out.onboarded = s.onboarded ?? (Object.keys(s.plans || {}).length > 0 || (s.workouts || []).length > 0);
  out.profiles = (s.profiles || []).map((p) => ({ weights: { dumbbellMaxKg: null, kettlebellMaxKg: null }, ...p }));
  return out;
};

// Version 3: own plan, quick-workout settings and the weekly goal.
MIGRATIONS[2] = (s) => {
  const d = defaults();
  const n = s.builder?.days?.length;
  return { ...s, version: 3, routine: s.routine ?? null, quick: { ...d.quick, ...(s.quick || {}) },
    game: s.game || { goals: n && n !== 3 ? [{ from: '2000-01-03', n }] : [], custom: false } };
};

// Version 4: one weekly plan, built from muscles. Whatever was last planned becomes that plan,
// and 'Full A' or 'Upper B' become names that say what's trained.
MIGRATIONS[3] = (s) => {
  const JARGON = /^(Full|Upper|Lower|Push|Pull|Legs)( [A-C])?$|^Day \d$|^New day$/;
  const primary = (id) => findExercise(id, s.customExercises || [])?.primary;
  const out = JSON.parse(JSON.stringify({ ...s, version: 4 }));
  const rename = (d) => {
    d.muscles = d.muscles || musclesIn(d.exercises);
    if (JARGON.test(d.name)) d.name = dayName(d.muscles); else d.named = true;
  };
  for (const p of Object.values(out.plans || {})) for (const x of p.sessions || []) if (x.kind !== 'cardio' && x.exercises?.length) rename(x);
  for (const w of out.workouts || []) {
    if (!JARGON.test(w.name) || !w.exercises?.length) continue;
    w.name = dayName(MUSCLES.filter((m) => w.exercises.some((e) => primary(e.exId) === m)));
  }
  if (!out.routine?.active) {
    const last = Object.keys(out.plans || {}).sort().reverse().map((k) => out.plans[k]).find((p) => !p.deload && p.sessions?.some((x) => x.kind !== 'cardio'));
    out.routine = last ? routineFromPlan(last) : null;
  } else out.routine.sessions.forEach(rename);
  for (const d of out.routine?.sessions || []) d.tuned = true;
  return out;
};

// Version 5: rests start at 30 seconds instead of depending on the goal. Rests set by hand stay.
MIGRATIONS[4] = (s) => {
  const BY_GOAL = { muscle: { compound: 120, isolation: 75 }, strength: { compound: 180, isolation: 90 }, general: { compound: 90, isolation: 60 } };
  const out = JSON.parse(JSON.stringify({ ...s, version: 5 }));
  const chosen = s.settings?.restDefaults || {};
  const now = { compound: chosen.compound ?? SHORT_REST, isolation: chosen.isolation ?? SHORT_REST };
  out.settings = { ...out.settings, restDefaults: now };
  const fix = (xs, goal) => {
    for (const e of xs || []) {
      const type = e.type || findExercise(e.exId, s.customExercises || [])?.type || 'isolation';
      const saved = s.settings?.restOverrides?.[e.exId];
      if (saved) e.restSec = saved;
      else if ([BY_GOAL[goal]?.[type], chosen[type]].includes(e.restSec)) e.restSec = now[type];
    }
  };
  for (const d of out.routine?.sessions || []) fix(d.exercises, s.builder?.goal);
  for (const p of Object.values(out.plans || {})) for (const x of p.sessions || []) fix(x.exercises, p.goal);
  return out;
};

// Version 6: workouts say where they were done, so gym and home weights don't get mixed up.
// Old ones take it from the planned day they belong to, when that's still known.
MIGRATIONS[5] = (s) => {
  const where = new Map(Object.values(s.plans || {}).flatMap((p) => (p.sessions || []).map((x) => [x.id, x.profileId || null])));
  return { ...s, version: 6, workouts: (s.workouts || []).map((w) => ('place' in w ? w : { ...w, place: where.get(w.sessionId) ?? null })) };
};

// Version 7: the weight-loss programme is gone. Cardio it had planned and nobody did goes with it, so nothing is
// left to miss. The target becomes a line on the weight chart. What was logged, and the old settings, stay as they are.
MIGRATIONS[6] = (s) => {
  const done = new Set([...(s.workouts || []).map((w) => w.sessionId), s.activeWorkout?.sessionId].filter(Boolean));
  const tidy = ({ cardioTargetMin, stepTarget, warnings, deficits, ...p }) => ({ ...p,
    sessions: (p.sessions || []).filter((x) => x.kind !== 'cardio' || done.has(x.id)).map((x) => (x.kind === 'cardio' || done.has(x.id) || !x.cardio?.length ? x : { ...x, cardio: [] })) });
  const target = s.weightGoal?.active ? s.weightGoal.targetKg : null;
  return { ...s, version: 7, plans: Object.fromEntries(Object.entries(s.plans || {}).map(([k, p]) => [k, tidy(p)])),
    targets: { ...(target ? { 'metric:weightKg': target } : {}), ...(s.targets || {}) } };
};

// Version 8: a planned session can be done somewhere else for the day (`usual`, see place.js). Nothing older has one.
MIGRATIONS[7] = (s) => ({ ...s, version: 8 });

// Version 9: workouts take turns instead of having a weekday. The plan keeps its order, Monday first, and history says
// whose turn it is. Every planned week and workout stays as it was; the current week is picked up by planNow() (rotation.js).
MIGRATIONS[8] = (s) => {
  const { days: _, ...builder } = s.builder || {};
  const { alarmMinutes: __, ...settings } = s.settings || {};
  if (!s.routine) return { ...s, version: 9, builder, settings };
  const { spare, ...routine } = s.routine;
  return { ...s, version: 9, builder, settings, routine: { ...routine,
    sessions: [...(routine.sessions || [])].sort((a, b) => a.weekday - b.weekday).map(({ weekday, startTime, ...d }) => d) } };
};

// Version 10: planks are held for seconds, not reps. The plan and anything still to come get a range in seconds, unless it
// already looks like one. What's been logged stays as it was (see inSeconds() in data.js).
MIGRATIONS[9] = (s) => {
  const hold = (e) => (isTimed(e.exId) && !e.test && e.repMax < 20 ? { ...e, ...HOLD } : e);
  const fix = (x) => ({ ...x, exercises: (x.exercises || []).map((e) => (e.was ? { ...hold(e), was: hold(e.was) } : hold(e))),
    ...(x.usual?.exercises ? { usual: { ...x.usual, exercises: x.usual.exercises.map(hold) } } : {}) });
  const done = new Set((s.workouts || []).map((w) => w.sessionId));
  const last = Object.keys(s.plans || {}).sort().pop();
  return { ...s, version: 10,
    ...(s.routine?.sessions ? { routine: { ...s.routine, sessions: s.routine.sessions.map(fix) } } : {}),
    ...(last ? { plans: { ...s.plans, [last]: { ...s.plans[last], sessions: s.plans[last].sessions.map((x) => (x.date || x.kind === 'cardio' || done.has(x.id) ? x : fix(x))) } } } : {}) };
};

// Version 11: strength levels need to know who to compare with. Nobody's asked until they want to see theirs.
MIGRATIONS[10] = (s) => ({ ...s, version: 11, settings: { ...s.settings, standards: s.settings?.standards ?? null } });

// Version 12: workouts can be `extra`, on top of the plan. Those already done stay as they were.
MIGRATIONS[11] = (s) => ({ ...s, version: 12 });

// Version 13: the plan is a schedule of cards (schedule.js). It starts as it was: every workout, next one first, with a rest day where
// the last of the round falls. Rounds used to be counted from `round`, and order from `since`.
MIGRATIONS[12] = (s) => {
  const { sessions } = s.routine || {};
  if (!sessions?.length) return { ...s, version: 13 };
  const { since, round = '' } = s.routine;
  const last = lastDone(s);
  const late = (a, b) => (a.date !== b.date ? a.date > b.date : a.at > b.at);
  const done = (d) => (last[d.id] && !(since && since.date > last[d.id].date) ? last[d.id] : null);
  const order = [...sessions.filter((d) => !done(d)), ...sessions.filter(done).sort((a, b) => (late(done(a), done(b)) ? 1 : -1))];
  const cards = startCards(order);
  // Those done since the last full round: the latest run of different workouts, once every workout has been counted.
  let now = new Set();
  let first = null;
  const all = Object.values((s.workouts || []).reduce((a, w) => { const t = Object.entries(lastDone({ ...s, workouts: [w] }))[0]; return t && w.date >= round ? { ...a, [w.id]: { id: t[0], ...t[1] } } : a; }, {})).sort((a, b) => (late(a, b) ? 1 : -1));
  let full = null;
  for (const t of all) {
    if (!now.size) first = t;
    now.add(t.id);
    if (now.size === sessions.length) { full = { first, last: t }; now = new Set(); }
  }
  const end = all[all.length - 1] || null;
  const off = (a, b) => { for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) if ((s.away || []).some((x) => d >= x.from && d <= x.to) && !s.workouts.some((w) => w.date === d && w.exercises?.length)) return true; return false; };
  let had = [];
  if (sessions.length > 1) {
    const rest = cards.pop();
    const left = new Set(sessions.map((d) => d.id).filter((id) => !now.has(id)));
    let at = 0;
    if (now.size) { while (left.size) { left.delete(cards[at].day); at++; } } else if (!full || off(full.first.date, full.last.date)) at = cards.length;
    cards.splice(at, 0, rest);
    if (now.size && off(first.date, end.date)) had = [rest.id];
  }
  const from = end ? { date: end.date, at: end.at } : since ? { date: since.date, at: since.at } : null;
  return { ...s, version: 13, routine: { ...s.routine, cards, ...(from ? { from: { ...from, had, rested: [] } } : {}) } };
};

// Version 14: a record is always the best there's been, and never from a lighter session. Older ones are worked out again, and bodyweight exercises lose their heavy sets.
MIGRATIONS[13] = (s) => {
  // Bodyweight exercises planned in heavy sets of 3 to 6, which there's no making heavier.
  const days = (s.routine?.sessions || []).map((d) => ({ ...d, exercises: d.exercises.map((e) => { const x = findExercise(e.exId); return e.repMin === 3 && e.repMax === 6 && x && !usesWeight(x) ? { ...e, repMin: 6, repMax: 12 } : e; }) }));
  return { ...s, version: 14, ...(s.routine ? { routine: { ...s.routine, sessions: days } } : {}), workouts: newRecords(s) };
};
/** Every workout with its records worked out again. */
const newRecords = (s) => { const now = recomputeAllPRs(s.workouts || []); return (s.workouts || []).map((w, i) => (w.prs ? { ...w, prs: now[i].prs } : w)); };

// Version 15: a set can be a drop set (`drop`), part of the one before it. Nothing to change, but an older app would count them as sets of their own.
MIGRATIONS[14] = (s) => ({ ...s, version: 15 });

// Version 16: no records until an exercise's third session. The ones from first tries go.
MIGRATIONS[15] = (s) => ({ ...s, version: 16, workouts: newRecords(s) });

// Version 17: a list of workouts someone made for themselves.
MIGRATIONS[16] = (s) => ({ ...s, version: 17, mine: s.mine ?? [] });
// Their own workouts can say how heavy they are, and what has to be in them. Ones made before don't, and follow the training style.
MIGRATIONS[17] = (s) => ({ ...s, version: 18 });
// `own` marks one whose exercises they picked themselves. Only one made to answers says so, by never having been filled.
MIGRATIONS[18] = (s) => ({ ...s, version: 19, mine: (s.mine || []).map((d) => (d.heft && d.shuffle === undefined ? { ...d, own: true } : d)) });
// Version 20: a workout can be `part`, stopped early and to be done again. An older app would count it as done. And an extra rep on a small exercise is no longer a record.
MIGRATIONS[19] = (s) => ({ ...s, version: 20, workouts: newRecords(s) });

// Version 21: an estimate counts every set, not only the best one. A goal that started from an estimate gets the same one worked out the new way, so it doesn't look like progress.
MIGRATIONS[20] = (s) => ({ ...s, version: 21, liftGoals: (s.liftGoals || []).map((g) => {
  if (g.done || g.kind !== 'kg' || !(g.start > 0)) return g;
  const since = addDays(g.from, -42);
  const before = (s.workouts || []).filter((w) => w.date > since && w.date <= g.from);
  const old = Math.max(0, ...before.flatMap((w) => (w.exercises || []).filter((e) => e.exId === g.exId && !e.eased).flatMap((e) => (e.sets || []).filter((x) => isWorking(x) && x.reps <= E1RM_MAX_REPS).map((x) => worth(x.kg || 0, x.reps)))));
  if (!old || Math.abs(old - g.start) > 0.1) return g; // typed in, or changed since
  const start = Math.max(old, ...e1rmSeries(g.exId, before).map((p) => p.y));
  return start < g.target ? { ...g, start } : g;
}) });

// Version 22: height and year of birth, both optional.
MIGRATIONS[21] = (s) => ({ ...s, version: 22, settings: { ...s.settings, heightCm: s.settings?.heightCm ?? null, born: s.settings?.born ?? null } });

export function migrate(input) {
  let s = input;
  let v = typeof s.version === 'number' ? s.version : 0;
  if (v > VERSION) throw new Error(`Backup is from a newer app version (${v}). Update the app first.`);
  while (v < VERSION) {
    const m = MIGRATIONS[v];
    if (!m) throw new Error(`No migration from version ${v}`);
    s = m(s);
    v = s.version;
  }
  // Fill any fields added since (forward-compatible defaults).
  const d = defaults();
  for (const k of Object.keys(d)) if (!(k in s)) s[k] = d[k];
  for (const k of Object.keys(d.settings)) if (!(k in s.settings)) s.settings[k] = d.settings[k];
  for (const k of Object.keys(d.user)) if (!(k in s.user)) s.user[k] = d.user[k];
  return s;
}

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isDate = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
const isNumOrNull = (x) => x === null || x === undefined || (typeof x === 'number' && Number.isFinite(x));

/** The answers a workout was made from, if it has any (mine.js). */
const madeWith = (d) => [d.kit, d.must].every((x) => x === undefined || Array.isArray(x)) && (d.heft === undefined || ['heavy', 'medium', 'light'].includes(d.heft)) && (d.own === undefined || d.own === true);

/** Validate a (migrated) state document. Returns a list of human-readable errors. */
export function validate(s) {
  const errors = [];
  const err = (m) => { if (errors.length < 50) errors.push(m); };
  if (!isObj(s)) return ['Not a JSON object'];
  if (s.version !== VERSION) err(`version must be ${VERSION}`);
  if (!isObj(s.user)) err('user must be an object');
  if (!isObj(s.settings)) err('settings must be an object');
  else {
    if (!['kg', 'lb'].includes(s.settings.units)) err('settings.units must be kg or lb');
    if (!['dark', 'light', 'auto'].includes(s.settings.theme)) err('settings.theme must be dark, light or auto');
    if (![null, 'male', 'female'].includes(s.settings.standards)) err('settings.standards must be male, female or null');
    for (const k of ['heightCm', 'born']) if (!isNumOrNull(s.settings[k])) err(`settings.${k} must be a number or null`);
  }
  if (!Array.isArray(s.profiles) || !s.profiles.length) err('profiles must be a non-empty list');
  else s.profiles.forEach((p, i) => {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.equipment)) err(`profiles[${i}] is malformed`);
  });
  for (const k of ['customExercises', 'customActivities', 'workouts', 'metrics']) {
    if (!Array.isArray(s[k])) err(`${k} must be a list`);
  }
  if (!isObj(s.plans)) err('plans must be an object');
  else for (const [wk, p] of Object.entries(s.plans)) {
    if (!isDate(wk)) err(`plans key ${wk} is not a date`);
    if (!p || !Array.isArray(p.sessions)) err(`plans[${wk}].sessions must be a list`);
    else if (p.sessions.some((x) => x?.usual !== undefined && (typeof x.usual?.profileId !== 'string' || !Array.isArray(x.usual.exercises) || !Array.isArray(x.usual.missing)))) err(`plans[${wk}] has a malformed session`);
  }
  if (Array.isArray(s.workouts)) s.workouts.forEach((w, i) => {
    if (!w || typeof w.id !== 'string' || !isDate(w.date)) { err(`workouts[${i}] needs id and date`); return; }
    if (w.place != null && typeof w.place !== 'string') err(`workouts[${i}].place must be a profile id`);
    if (w.mine !== undefined && typeof w.mine !== 'string') err(`workouts[${i}].mine must be a workout id`);
    for (const k of ['extra', 'part']) if (w[k] !== undefined && typeof w[k] !== 'boolean') err(`workouts[${i}].${k} must be true or false`);
    if (!Array.isArray(w.exercises)) { err(`workouts[${i}].exercises must be a list`); return; }
    w.exercises.forEach((e, j) => {
      if (!e || typeof e.exId !== 'string' || !Array.isArray(e.sets)) err(`workouts[${i}].exercises[${j}] is malformed`);
      else e.sets.forEach((st, k) => {
        if (!isNumOrNull(st.kg) || !isNumOrNull(st.reps)) err(`workouts[${i}].exercises[${j}].sets[${k}] has non-numeric values`);
        if (st.drop !== undefined && typeof st.drop !== 'boolean') err(`workouts[${i}].exercises[${j}].sets[${k}].drop must be true or false`);
      });
    });
    if (w.cardio !== undefined && !Array.isArray(w.cardio)) err(`workouts[${i}].cardio must be a list`);
  });
  if (Array.isArray(s.metrics)) s.metrics.forEach((m, i) => {
    if (!m || !isDate(m.date)) err(`metrics[${i}] needs a date`);
    else for (const [k, v] of Object.entries(m)) {
      if (k !== 'date' && k !== 'id' && !isNumOrNull(v)) err(`metrics[${i}].${k} must be a number`);
    }
  });
  if (!isObj(s.targets)) err('targets must be an object');
  if (!isObj(s.exercisePrefs) || !Array.isArray(s.exercisePrefs.exclude) || !Array.isArray(s.exercisePrefs.favourite)) err('exercisePrefs must have exclude and favourite lists');
  if (!isObj(s.exerciseNotes)) err('exerciseNotes must be an object');
  if (s.routine !== null && (!isObj(s.routine) || !Array.isArray(s.routine.sessions)
    || s.routine.sessions.some((d) => !isObj(d) || typeof d.id !== 'string' || !Array.isArray(d.exercises) || !madeWith(d))
    || (s.routine.cards !== undefined && (!Array.isArray(s.routine.cards) || s.routine.cards.some((c) => typeof c?.id !== 'string' || (c.rest !== true && typeof c.day !== 'string'))))
    || [s.routine.from, s.routine.pick].some((x) => x !== undefined && (!isDate(x?.date) || !Number.isFinite(x?.at)))
    || (s.routine.round !== undefined && !isDate(s.routine.round))
    || (s.routine.since !== undefined && (!isDate(s.routine.since?.date) || !Number.isFinite(s.routine.since?.at))))) err('routine must be null or a list of workouts');
  if (!Array.isArray(s.mine) || s.mine.some((d) => !isObj(d) || typeof d.id !== 'string' || typeof d.name !== 'string' || typeof d.profileId !== 'string' || !Number.isFinite(d.minutes)
    || !Array.isArray(d.muscles) || !Array.isArray(d.exercises) || d.exercises.some((e) => typeof e?.exId !== 'string') || !madeWith(d))) err('mine must be a list of workouts');
  for (const a of Array.isArray(s.away) ? s.away : (err('away must be a list'), [])) if (!isDate(a?.from) || !isDate(a?.to)) err('away needs from and to dates');
  for (const r of Array.isArray(s.resting) ? s.resting : (err('resting must be a list'), [])) if (typeof r?.exId !== 'string' || !isDate(r.since) || !isDate(r.until)) err('resting needs an exercise and dates');
  for (const g of Array.isArray(s.liftGoals) ? s.liftGoals : (err('liftGoals must be a list'), [])) if (typeof g?.exId !== 'string' || !isDate(g.from) || !isDate(g.by) || !Number.isFinite(g.start) || !Number.isFinite(g.target)) err('liftGoals needs an exercise, numbers and dates');
  if (!isObj(s.coach) || !Array.isArray(s.coach.log) || !Array.isArray(s.coach.trials)) err('coach must have log and trials lists');
  if (!isObj(s.quick) || !Array.isArray(s.quick.muscles)) err('quick must be an object with muscles');
  if (!isObj(s.game) || !Array.isArray(s.game.goals)) err('game must be an object with goals');
  if (s.block !== null && !isObj(s.block)) err('block must be an object or null');
  if (s.settings && !Array.isArray(s.settings.plates)) err('settings.plates must be a list');
  return errors;
}

/** Parse, migrate and validate backup text. Returns {ok, state?, errors[]}. */
export function parseBackup(text) {
  let obj;
  try { obj = JSON.parse(text); } catch { return { ok: false, errors: ['this isn\'t a Gym backup file'] }; }
  if (!isObj(obj)) return { ok: false, errors: ['this isn\'t a Gym backup file'] };
  const data = obj.app === 'gym-pwa' ? obj.data : obj.app === undefined ? obj : null;
  // Anything missing is filled in later, so a file that isn't one of ours would pass for an empty backup and wipe everything.
  if (!isObj(data) || typeof data.version !== 'number' || !Array.isArray(data.workouts)) return { ok: false, errors: ['this isn\'t a Gym backup file'] };
  let state;
  try { state = migrate(structuredCloneSafe(data)); } catch (e) { return { ok: false, errors: [e.message] }; }
  const errors = validate(state);
  return errors.length ? { ok: false, errors } : { ok: true, state, errors: [] };
}

/** Serialise state for backup. */
export function makeBackup(state, now = new Date()) {
  return JSON.stringify({ app: 'gym-pwa', exportedAt: now.toISOString(), data: state }, null, 2);
}

function structuredCloneSafe(x) {
  return JSON.parse(JSON.stringify(x));
}

export function summarize(s) {
  return {
    workouts: s.workouts.length,
    metrics: s.metrics.length,
    plans: Object.keys(s.plans).length,
    customExercises: s.customExercises.length,
  };
}
