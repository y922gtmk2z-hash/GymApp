// Persistence: IndexedDB (one store) with a localStorage fallback.
// Each person's state is its own document: `state:<userId>`. `meta` lists people and who is current.
// A legacy single `state` document (before multiple people) is adopted as the first person.

const DB_NAME = 'gym-pwa';
const STORE = 'kv';
const LEGACY_KEY = 'state';
const META_KEY = 'meta';
const LS_PREFIX = 'gym-pwa-';

const NEWER = 'gym-pwa-newer:'; // + key: the localStorage copy is newer than the database's
const KEPT = 'gym-pwa-kept'; // set once data has been saved on this device
const OPEN_MS = 3000; // iOS can leave an open request hanging

let dbPromise = null;

/** The database is there but won't open. The data is safe, so never start fresh over it. */
export class DataUnavailable extends Error {}

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

function openDb() {
  if (dbPromise) return dbPromise;
  const p = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) return reject(new Error('no indexedDB'));
    const timer = setTimeout(() => reject(new Error('indexedDB did not open')), OPEN_MS);
    const settle = (f, v) => { clearTimeout(timer); f(v); };
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { if (dbPromise === p) dbPromise = null; };
        settle(resolve, db);
      };
      req.onerror = () => settle(reject, req.error);
      req.onblocked = () => settle(reject, new Error('indexedDB blocked'));
    } catch (e) { settle(reject, e); }
  });
  dbPromise = p;
  return p;
}

function idbOnce(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

/** iOS can drop the connection while the app is in the background, so a failure gets a second go on a new one. */
async function idb(mode, fn) {
  try { return await idbOnce(mode, fn); } catch (e) {
    dbPromise = null;
    if (!('indexedDB' in globalThis)) throw e;
    return idbOnce(mode, fn);
  }
}

const lsKey = (k) => LS_PREFIX + k;

function getLocal(key) {
  try { const v = ls.get(lsKey(key)); return v ? JSON.parse(v) : undefined; } catch { return undefined; }
}

async function get(key) {
  // Written while the database wasn't working, and not replaced since.
  if (ls.get(NEWER + key)) { const v = getLocal(key); if (v !== undefined) return v; }
  try { return await idb('readonly', (s) => s.get(key)); } catch (e) {
    console.warn('IndexedDB unavailable, using localStorage', e);
    const v = getLocal(key);
    if (v === undefined && (ls.get(KEPT) || ls.get('gym-pwa-active'))) throw new DataUnavailable('Saved data could not be opened', { cause: e });
    return v;
  }
}

/** Save to the database, or to localStorage if that fails. Throws if neither worked. */
async function put(key, value) {
  try {
    await idb('readwrite', (s) => s.put(value, key));
    if (ls.get(NEWER + key)) { ls.del(NEWER + key); ls.del(lsKey(key)); }
    lastBackend = 'IndexedDB';
  } catch (e) {
    console.warn('IndexedDB write failed, falling back', e);
    if (!ls.set(lsKey(key), JSON.stringify(value))) throw new Error('Save failed', { cause: e });
    if ('indexedDB' in globalThis) ls.set(NEWER + key, '1');
    lastBackend = 'localStorage';
  }
  ls.set(KEPT, '1');
}

async function del(key) {
  ls.del(NEWER + key);
  ls.del(lsKey(key));
  try { await idb('readwrite', (s) => s.delete(key)); } catch (e) { console.warn('Delete failed', e); }
}

let lastBackend = 'IndexedDB';

let meta = null;
let metaDirty = false;

async function loadMeta() {
  if (meta) return meta;
  meta = (await get(META_KEY)) || null;
  if (!meta) {
    // Adopt a legacy single-person document (IndexedDB or the old localStorage key).
    let legacy = await get(LEGACY_KEY);
    if (!legacy) { try { const v = localStorage.getItem('gym-pwa-state'); legacy = v ? JSON.parse(v) : null; } catch { legacy = null; } }
    if (legacy?.user?.id) {
      await put(`state:${legacy.user.id}`, legacy);
      meta = { current: legacy.user.id, users: [{ id: legacy.user.id, name: legacy.user.name || '' }] };
      await put(META_KEY, meta);
    } else meta = { current: null, users: [] };
  }
  return meta;
}

/** Load the current person's state, or null on first launch. */
export async function load() {
  const m = await loadMeta();
  if (!m.current) return null;
  return (await get(`state:${m.current}`)) || null;
}

export async function loadUser(id) {
  return (await get(`state:${id}`)) || null;
}

/** Save a state document and keep the people list in step with its name. */
export async function save(state) {
  const m = await loadMeta();
  const id = state.user.id;
  const entry = m.users.find((u) => u.id === id);
  if (!entry) { m.users.push({ id, name: state.user.name || '' }); metaDirty = true; }
  else if (entry.name !== (state.user.name || '')) { entry.name = state.user.name || ''; metaDirty = true; }
  if (m.current !== id) { m.current = id; metaDirty = true; }
  await put(`state:${id}`, state);
  if (metaDirty) { await put(META_KEY, m); metaDirty = false; }
}

/** Keep a copy of a document as it was before an upgrade changed it. One per person. */
export async function keepCopy(state) {
  try { await put(`before:${state.user.id}`, state); } catch (e) { console.warn('Could not keep a copy', e); }
}

export const dropCopy = (id) => del(`before:${id}`);

/** Counts saves on this device, so a second open copy can tell its data is out of date. */
export const revision = () => ls.get('gym-pwa-rev') || '0';
export function bumpRevision() {
  const r = String(Number(revision()) + 1);
  ls.set('gym-pwa-rev', r);
  return r;
}

/** Start again as if the app had just been opened. */
export function forget() { dbPromise = null; meta = null; metaDirty = false; }

export async function people() {
  const m = await loadMeta();
  return { current: m.current, users: [...m.users] };
}

export async function removeUser(id) {
  const m = await loadMeta();
  m.users = m.users.filter((u) => u.id !== id);
  if (m.current === id) m.current = m.users[0]?.id || null;
  await del(`state:${id}`);
  await del(`before:${id}`);
  await put(META_KEY, m);
}

export function backend() {
  return lastBackend;
}

export async function requestPersist() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* ignore */ }
  return false;
}

export async function isPersisted() {
  try { return !!(await navigator.storage?.persisted?.()); } catch { return false; }
}
