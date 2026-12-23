// In-memory state with subscribers and debounced persistence.
import * as db from './db.js';
import { defaults, migrate, validate } from './schema.js';
import { clone, debounce } from './util.js';

let state = null;
const subs = new Set();

let dirty = false; // changed since the last save started
let rev = '0'; // the save this copy of the app is up to date with
let problem = false; // the last save failed everywhere
const problemSubs = new Set();

async function saveNow() {
  dirty = false;
  const confirming = [...pending];
  try {
    await db.save(state);
    rev = db.bumpRevision();
    for (const [id, n] of confirming) if (pending.get(id) === n) pending.delete(id);
    if (confirming.length) writeJournal();
    setProblem(false);
  } catch (e) {
    console.error('Save failed', e);
    dirty = true;
    setProblem(true);
  }
}

function setProblem(on) {
  if (problem === on) return;
  problem = on;
  for (const f of problemSubs) f(on);
}

/** True while the latest changes are only in memory. */
export const saveFailed = () => problem;
export function onSaveProblem(f) { problemSubs.add(f); }
/** Try the save again now. Resolves to whether it worked. */
export async function retrySave() { await saveNow(); return !problem; }

const persist = debounce(saveNow, 300);

export async function init() {
  pending.clear();
  let loaded = await db.load();
  if (loaded) {
    const was = loaded;
    const from = loaded.version;
    try {
      loaded = migrate(clone(loaded));
      if (loaded.version !== from) await db.keepCopy(was);
      const errs = validate(loaded);
      if (errs.length) console.warn('Stored state has issues', errs);
    } catch (e) {
      // Leave what's stored exactly as it is: starting fresh would save over it.
      throw new db.DataUnavailable('Saved data could not be read', { cause: e });
    }
  }
  state = loaded || defaults();
  rev = db.revision();
  const recovered = readJournal();
  if (!loaded || recovered) await saveNow();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && dirty) persist.flush();
  });
  addEventListener('pagehide', () => { if (dirty) persist.flush(); });
  return state;
}

/** Another open copy of the app has saved since this one last did. */
export const outOfDate = () => !dirty && db.revision() !== rev;

// The in-progress workout is also journalled synchronously to localStorage, because an
// IndexedDB write can still be in flight when iOS closes the app. A finished workout stays
// in the journal until the database confirms it has it.
const JOURNAL = 'gym-pwa-active';
const pending = new Map(); // finished workouts not yet confirmed as saved: id -> which save it needs
let change = 0;

function writeJournal() {
  try {
    const finished = pending.size ? state.workouts.filter((w) => pending.has(w.id)) : [];
    localStorage.setItem(JOURNAL, JSON.stringify({ uid: state.user.id, activeWorkout: state.activeWorkout, timer: state.timer, ...(finished.length ? { finished } : {}) }));
  } catch { /* ignore */ }
}

/** Put back whatever hadn't reached the database. Returns whether a finished workout was recovered. */
function readJournal() {
  try {
    const j = JSON.parse(localStorage.getItem(JOURNAL) || 'null');
    if (!j || j.uid !== state.user.id) return false;
    state.activeWorkout = j.activeWorkout ?? null;
    state.timer = j.timer ?? null;
    for (const w of j.finished || []) {
      const i = state.workouts.findIndex((x) => x.id === w.id);
      if (i >= 0) state.workouts[i] = w; else state.workouts.push(w);
      pending.set(w.id, ++change);
    }
    return pending.size > 0;
  } catch { return false; }
}

export function get() {
  return state;
}

/** Mutate state via a function, then persist and notify. `finished` is the id of a workout to keep safe until it's saved. */
export function commit(mutator, { silent = false, flush = false, finished = null } = {}) {
  const r = mutator(state);
  dirty = true;
  if (finished) pending.set(finished, ++change);
  if (r && r !== state && typeof r === 'object' && 'version' in r) state = r;
  if (flush || pending.size) writeJournal();
  if (flush) persist.flush(); else persist();
  if (!silent) for (const f of subs) f(state);
  return state;
}

/** Replace the current person's entire state (import, sample data, erase). Keeps their identity. */
export function replace(next) {
  next.user = { ...next.user, id: state.user.id };
  state = next;
  pending.clear();
  dirty = true;
  writeJournal();
  persist.flush();
  for (const f of subs) f(state);
}

// ---------- People ----------

export const people = () => db.people();

/** Switch to another person's data. */
export async function switchUser(id) {
  persist.flush();
  await db.save(state);
  let next = await db.loadUser(id);
  if (!next) throw new Error('That person has no data');
  next = migrate(next);
  state = next;
  pending.clear();
  writeJournal();
  await db.save(state); // marks them current
  for (const f of subs) f(state);
}

/** Add a person with fresh data and switch to them. */
export async function addPerson(name) {
  persist.flush();
  await db.save(state);
  const fresh = defaults();
  fresh.user.name = name;
  state = fresh;
  pending.clear();
  writeJournal();
  await db.save(state);
  for (const f of subs) f(state);
}

export async function deletePerson(id) {
  if (id === state.user.id) throw new Error('Switch to someone else first');
  await db.removeUser(id);
  await db.save(state);
}

export function subscribe(f) {
  subs.add(f);
  return () => subs.delete(f);
}

export function flush() {
  persist.flush();
}
