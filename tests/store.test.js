// Saving: what happens when the app is killed, the database fails, or a second copy is open.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';

const disk = { idb: new Map(), ls: new Map(), idbWrites: true, idbOpens: true, lsWrites: true };

/** Just enough IndexedDB for db.js. */
globalThis.indexedDB = {
  open() {
    const req = {};
    setTimeout(() => {
      if (!disk.idbOpens) { req.error = new Error('will not open'); req.onerror?.(); return; }
      req.result = { transaction(_, mode) {
        if (mode === 'readwrite' && !disk.idbWrites) throw new Error('connection lost');
        const tx = {};
        setTimeout(() => tx.oncomplete?.(), 0);
        return Object.assign(tx, { objectStore: () => ({
          get: (k) => ({ result: structuredClone(disk.idb.get(k)) }),
          put: (v, k) => { disk.idb.set(k, structuredClone(v)); return {}; },
          delete: (k) => { disk.idb.delete(k); return {}; },
        }) });
      } };
      req.onsuccess?.();
    }, 0);
    return req;
  },
};
globalThis.localStorage = {
  getItem: (k) => disk.ls.get(k) ?? null,
  setItem: (k, v) => { if (!disk.lsWrites) throw new Error('full'); disk.ls.set(k, String(v)); },
  removeItem: (k) => disk.ls.delete(k),
};
globalThis.document = { addEventListener() {}, visibilityState: 'visible' };
globalThis.addEventListener = () => {};
for (const k of ['warn', 'error']) console[k] = () => {};

const db = await import('../js/db.js');
const store = await import('../js/store.js');
const settle = () => new Promise((r) => { setTimeout(r, 30); });
const reopen = () => { db.forget(); return store.init(); };
const workout = (id) => ({ id, date: '2026-03-11', exercises: [], cardio: [], prs: [] });
const finish = (id) => store.commit((s) => { s.workouts.push(workout(id)); s.activeWorkout = null; }, { flush: true, finished: id });
const ids = () => store.get().workouts.map((w) => w.id);

beforeEach(async () => {
  await settle();
  Object.assign(disk, { idb: new Map(), ls: new Map(), idbWrites: true, idbOpens: true, lsWrites: true });
  await reopen();
});

test('a finished workout survives being killed before the database has it', async () => {
  store.commit((s) => { s.activeWorkout = { id: 'a' }; }, { flush: true });
  await settle();
  const before = new Map(disk.idb);
  finish('a');
  await Promise.resolve();
  const journal = new Map(disk.ls); // the instant after Finish
  await settle();
  assert.equal(JSON.parse(disk.ls.get('gym-pwa-active')).finished, undefined, 'let go once saved');
  Object.assign(disk, { idb: before, ls: journal });
  await reopen();
  assert.deepEqual(ids(), ['a']);
  assert.equal(store.get().activeWorkout, null);
  await settle();
  await reopen();
  assert.deepEqual(ids(), ['a'], 'saved properly, once');
});

test('an edited workout is recovered as edited, not doubled', async () => {
  finish('a');
  await settle();
  const before = new Map(disk.idb);
  store.commit((s) => { s.workouts[0].note = 'fixed'; }, { flush: true, finished: 'a' });
  const journal = new Map(disk.ls);
  await settle();
  Object.assign(disk, { idb: before, ls: journal });
  await reopen();
  assert.deepEqual(store.get().workouts.map((w) => w.note), ['fixed']);
});

test('saves made while the database is failing are found next time, then moved back', async () => {
  disk.idbWrites = false;
  finish('a');
  await settle();
  assert.equal(store.saveFailed(), false, 'safe in localStorage');
  disk.idbWrites = true;
  await reopen();
  assert.deepEqual(ids(), ['a']);
  finish('b');
  await settle();
  assert.equal([...disk.ls.keys()].some((k) => k.startsWith('gym-pwa-newer:state')), false);
  await reopen();
  assert.deepEqual(ids(), ['a', 'b']);
});

test('an old localStorage copy never replaces newer data', async () => {
  finish('a');
  await settle();
  disk.ls.set(`gym-pwa-state:${store.get().user.id}`, JSON.stringify({ ...store.get(), workouts: [] }));
  await reopen();
  assert.deepEqual(ids(), ['a']);
});

test('a database that won\'t open stops the app instead of starting empty', async () => {
  finish('a');
  await settle();
  disk.idbOpens = false;
  await assert.rejects(reopen(), db.DataUnavailable);
  disk.idbOpens = true;
  await reopen();
  assert.deepEqual(ids(), ['a']);
});

test('data that can\'t be read is left alone', async () => {
  finish('a');
  await settle();
  const key = `state:${store.get().user.id}`;
  disk.idb.set(key, { ...disk.idb.get(key), version: 999 });
  await assert.rejects(reopen(), db.DataUnavailable);
  assert.equal(disk.idb.get(key).version, 999);
  assert.equal(disk.idb.get(key).workouts.length, 1);
});

test('a phone without a database uses localStorage', async () => {
  Object.assign(disk, { idb: new Map(), ls: new Map(), idbOpens: false });
  await reopen();
  finish('a');
  await settle();
  await reopen();
  assert.deepEqual(ids(), ['a']);
});

test('says so when nothing can be saved, and clears once it can', async () => {
  const seen = [];
  store.onSaveProblem((on) => seen.push(on));
  Object.assign(disk, { idbWrites: false, lsWrites: false });
  finish('a');
  await settle();
  assert.equal(store.saveFailed(), true);
  Object.assign(disk, { idbWrites: true, lsWrites: true });
  assert.equal(await store.retrySave(), true);
  assert.deepEqual(seen, [true, false]);
});

test('knows when another open copy has saved', async () => {
  await settle();
  assert.equal(store.outOfDate(), false);
  db.bumpRevision();
  assert.equal(store.outOfDate(), true);
});

test('replacing everything forgets workouts still waiting to be saved', async () => {
  finish('a');
  store.replace({ ...store.get(), workouts: [] });
  await settle();
  await reopen();
  assert.deepEqual(ids(), []);
});
