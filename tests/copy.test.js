import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));

test('calories burned are only ever a guide in Progress, and food is never counted', () => {
  // Not on Home, during or after a workout, in the plan or in goals.
  const may = ['js/burn.js', 'js/schema.js', 'js/views/progress.js', 'js/views/history.js', 'js/views/settings.js', 'js/views/setup.js', 'js/views/about.js'];
  const files = [join(root, 'index.html'), join(root, 'manifest.webmanifest'), ...walk(join(root, 'js'))];
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    if (!may.some((m) => f.endsWith(m))) assert.doesNotMatch(text, /calor|kcal|\bcal\b/i, `${f} mentions calories`);
    assert.doesNotMatch(text, /calorie (goal|target|budget|deficit|surplus)|calories (left|eaten|in\b)|macros|food diary/i, `${f} counts food`);
  }
});

test('no network calls or third-party URLs in app code', () => {
  for (const f of walk(join(root, 'js'))) {
    const text = readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /\bfetch\(|XMLHttpRequest|https?:\/\//, `${f} looks like it reaches the network`);
  }
});
