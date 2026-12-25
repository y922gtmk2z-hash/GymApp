import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveFile } from '../js/share.js';

const withShare = async (share, fn) => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const File0 = globalThis.File;
  globalThis.File = class { constructor(parts, name, o) { this.name = name; this.type = o.type; } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { canShare: () => true, share } });
  try { return await fn(); } finally {
    globalThis.File = File0;
    if (old) Object.defineProperty(globalThis, 'navigator', old); else delete globalThis.navigator;
  }
};

test('a backup is shared as one file and nothing else: iPhones save a title as a second file', async () => {
  const sent = [];
  const r = await withShare(async (d) => { sent.push(d); }, () => saveFile('{}', 'gym-backup.json', 'application/json'));
  assert.equal(r, 'shared');
  assert.equal(sent.length, 1);
  assert.deepEqual(Object.keys(sent[0]), ['files']);
  assert.deepEqual(sent[0].files.map((f) => f.name), ['gym-backup.json']);
});

test('closing the share sheet, or tapping twice, never saves a second copy', async () => {
  for (const name of ['AbortError', 'InvalidStateError']) {
    const r = await withShare(async () => { throw Object.assign(new Error('x'), { name }); }, () => saveFile('{}', 'gym-backup.json', 'application/json'));
    assert.equal(r, 'cancelled');
  }
});
