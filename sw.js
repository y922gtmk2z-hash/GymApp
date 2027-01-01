// Service worker: versioned precache, cache-first, update on next load.
// Bump VERSION whenever any file in SHELL changes (see CLAUDE.md).
const VERSION = 109;
const CACHE = `gym-v${VERSION}`;

const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/icon.svg',
  './js/app.js',
  './js/bodymap.js', './js/figure.js', './js/howto.js',
  './js/icons.js',
  './js/quick.js', './js/fill.js', './js/away.js', './js/balance.js', './js/place.js', './js/coach.js', './js/trends.js', './js/goals.js', './js/day.js',
  './js/routine.js', './js/rotation.js', './js/ready.js', './js/steps.js', './js/win.js',
  './js/charts.js',
  './js/db.js',
  './js/schedule.js', './js/schema.js',
  './js/sample.js',
  './js/share.js',
  './js/store.js', './js/streak.js', './js/suggest.js',
  './js/ui.js',
  './js/util.js',
  './js/csv.js', './js/report.js',
  './js/data.js',
  './js/loading.js',
  './js/counting.js',
  './js/ideas.js', './js/mine.js',
  './js/burn.js',
  './js/level.js',
  './js/engine.js',
  './js/stats.js',
  './js/timer.js',
  './js/units.js',
  './js/wakelock.js',
  './js/views/strength.js',
  './js/views/about.js',
  './js/views/banners.js',
  './js/views/edit.js',
  './js/views/quick.js', './js/views/mine.js', './js/views/setup.js', './js/views/away.js', './js/views/balance.js', './js/views/coach.js', './js/views/goals.js',
  './js/views/common.js',
  './js/views/today.js',
  './js/views/workout.js',
  './js/views/plan.js',
  './js/views/progress.js',
  './js/views/settings.js', './js/views/history.js', './js/views/insight.js', './js/views/steps.js',
];

self.addEventListener('install', (e) => {
  // Skip the browser's own cache, so a new version never mixes in old files.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('gym-v') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const shell = await cache.match('./index.html');
      if (shell) return shell;
    }
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    }
  })());
});
