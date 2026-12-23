// App boot: store, router, tab bar, theme, service worker.
import * as store from './store.js';
import { DataUnavailable, load, requestPersist } from './db.js';
import { saveFile } from './share.js';
import { h, clear, toast, icon, syncLayers } from './ui.js';
import { fmtDuration, isoDate, textScale } from './util.js';
import * as today from './views/today.js';
import * as plan from './views/plan.js';
import * as progress from './views/progress.js';
import * as settings from './views/settings.js';
import * as workout from './views/workout.js';
import './views/banners.js';

const VIEWS = { today, plan, progress, settings };
const viewEl = document.getElementById('view');
const titleEl = document.getElementById('title');
const actionsEl = document.getElementById('topbar-actions');
const eyebrowEl = document.getElementById('eyebrow');
const backEl = document.getElementById('topbar-back');
const gearEl = document.getElementById('topbar-gear');

let current = null;
let lastTab = '#/today'; // where Settings goes back to

export function route() {
  const hash = location.hash.replace(/^#\/?/, '') || 'today';
  const [name, ...rest] = hash.split('/');
  return { name: VIEWS[name] ? name : 'today', params: rest };
}

export function navigate(path) {
  if (location.hash !== '#/' + path) location.hash = '#/' + path;
  else render();
}

function render({ keepScroll = false } = {}) {
  const r = route();
  const y = window.scrollY;
  const changed = !current || current.name !== r.name || current.params.join('/') !== r.params.join('/');
  current = r;
  for (const a of document.querySelectorAll('.tabbar a')) {
    if (a.dataset.tab === r.name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (r.name !== 'settings') lastTab = `#/${r.name}`;
  gearEl.hidden = r.name === 'settings';
  clear(viewEl);
  clear(actionsEl);
  clear(backEl);
  const ctx = {
    state: store.get(),
    params: r.params,
    commit: store.commit,
    navigate,
    // eyebrow: small line above the title. back: hash to return to, for pages below a tab.
    setTitle: (t, { eyebrow = '', back = null } = {}) => {
      titleEl.textContent = t; document.title = t === 'Gym' ? 'Gym' : `${t} · Gym`;
      eyebrowEl.textContent = eyebrow;
      if (back) gearEl.hidden = true;
      if (back) backEl.append(h('a.btn.icon.round', { href: back, 'aria-label': 'Back' }, icon('chev_l')));
    },
    setActions: (...nodes) => { clear(actionsEl); actionsEl.append(...nodes.filter(Boolean)); },
    rerender: () => render({ keepScroll: true }),
    startWorkout: workout.startWorkout,
    editMuscles: workout.editMuscles,
    quickCardio: workout.quickCardio,
    editWorkout: workout.editWorkout,
    applyUpdate,
    lastTab,
  };
  VIEWS[r.name].render(viewEl, ctx);
  renderResume();
  syncLayers();
  if (changed && !keepScroll) { window.scrollTo(0, 0); viewEl.focus({ preventScroll: true }); }
  else window.scrollTo(0, y);
}

const resumeEl = document.getElementById('resume');
let resumeTimer = null;
function renderResume() {
  const w = store.get().activeWorkout;
  // Home's own button already says Resume, so don't cover it with a second one.
  const show = !!w && !workout.isOpen() && !document.querySelector('main [data-resume]');
  resumeEl.hidden = !show;
  document.body.classList.toggle('has-resume', show);
  clearInterval(resumeTimer);
  if (!show) return;
  const time = h('span.num', '');
  const upd = () => { time.textContent = w.editingId ? 'editing' : fmtDuration((Date.now() - w.startedAt) / 1000); };
  upd();
  resumeTimer = setInterval(upd, 1000);
  clear(resumeEl).append(
    h('span.live', { 'aria-hidden': 'true' }), h('div.grow', h('div.ex-name.clip', w.name), h('div.small', w.editingId ? '' : 'In progress · ', time)),
    h('button.btn.small', { type: 'button', onclick: () => workout.openOverlay() }, 'Resume'));
}

const prefersLight = matchMedia('(prefers-color-scheme: light)');
export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const light = theme === 'light' || (theme === 'auto' && prefersLight.matches);
  document.querySelector('meta[name="theme-color"]').content = light ? '#f2f4f8' : '#0b0d12';
  try { localStorage.setItem('gym-theme', JSON.stringify(theme)); } catch { /* ignore */ }
}

/** Follow the text size set in iPhone Settings. Elsewhere the browser's own font size applies. */
function applyTextSize() {
  if (!CSS.supports('-webkit-touch-callout', 'none')) return;
  const probe = h('span#text-probe', { style: { font: '-apple-system-body', position: 'absolute', visibility: 'hidden' } });
  document.body.append(probe);
  const scale = textScale(parseFloat(getComputedStyle(probe).fontSize), innerWidth);
  probe.remove();
  document.documentElement.style.fontSize = `${scale * 100}%`;
  document.documentElement.style.setProperty('--ts', scale);
  document.documentElement.classList.toggle('big-text', scale >= 1.2);
}

let applyUpdate = null; // set when a new version is downloaded and waiting

function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = () => {
      if (!reg.waiting || !navigator.serviceWorker.controller) return;
      // Stays in Settings until used, so missing the message never leaves anyone on an old version.
      applyUpdate = () => reg.waiting?.postMessage('skipWaiting');
      gearEl.classList.add('has-news');
      gearEl.setAttribute('aria-label', 'Settings. Update ready');
      if (store.get() && route().name === 'settings') render({ keepScroll: true });
      if (!store.get()?.activeWorkout) toast('Update ready', { action: 'Reload', ms: 15000, onAction: applyUpdate });
    };
    // Downloaded last time but not used: switch now, before anything has been started.
    if (reg.waiting && navigator.serviceWorker.controller && !store.get()?.activeWorkout) reg.waiting.postMessage('skipWaiting');
    else offer();
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(); });
    });
    // iPhone keeps the app open in the background for days, so check on return too, at most hourly.
    let checked = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      offer();
      if (Date.now() - checked < 3600e3) return;
      checked = Date.now();
      reg.update().catch(() => { /* offline */ });
    });
  }).catch((e) => console.warn('SW registration failed', e));
  let reloading = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only reload when an update replaces an existing worker, not on first install.
    if (reloading || !hadController) return;
    reloading = true;
    location.reload();
  });
}

const hooks = [];
/** Modules (e.g. workout overlay) can register boot hooks. */
export function onBoot(f) { hooks.push(f); }

async function boot() {
  const state = await store.init();
  applyTheme(state.settings.theme);
  applyTextSize();
  addEventListener('focus', applyTextSize);
  store.subscribe((s) => {
    applyTheme(s.settings.theme);
    render({ keepScroll: true });
  });
  prefersLight.addEventListener('change', () => applyTheme(store.get().settings.theme));
  addEventListener('scroll', () => document.body.classList.toggle('scrolled', scrollY > 4), { passive: true });
  addEventListener('hashchange', () => render());
  // Reopened on a new day: today's session and what's been missed have changed.
  let day = isoDate();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || day === isoDate()) return;
    day = isoDate();
    render({ keepScroll: true });
  });
  // Another open copy has saved since: use its data rather than saving over it.
  const catchUp = () => { if (!document.hidden && store.outOfDate()) location.reload(); };
  document.addEventListener('visibilitychange', catchUp);
  addEventListener('focus', catchUp);
  store.onSaveProblem((on) => {
    if (on) toast('Not saved. Keep the app open and try again.', { action: 'Try again', ms: 60000, onAction: store.retrySave });
    else toast('Saved');
  });
  render();
  workout.resumeIfActive();
  registerSW();
  requestPersist();
  for (const f of hooks) f({ state, navigate });
  window.__gym = { store, navigate }; // handy for debugging and smoke tests
}

/** The data is there but can't be opened. Say so, and never carry on with an empty app. */
function showUnavailable() {
  document.querySelector('.tabbar').remove();
  registerSW(); // a new version may be the fix
  clear(viewEl).append(h('div.card', h('h2', 'Your data didn\'t open'),
    h('p', 'Nothing has been deleted. This is usually temporary, so try again, or close the app fully and reopen it.'),
    h('div.stack.tight',
      h('button.btn.primary.block', { type: 'button', onclick: () => location.reload() }, 'Try again'),
      h('button.btn.block', { type: 'button', onclick: async () => {
        try { await saveFile(JSON.stringify({ app: 'gym-pwa', data: await load() }), `gym-rescue-${isoDate()}.json`, 'application/json'); } catch { toast('It still won\'t open. Try again first.'); }
      } }, 'Save a copy of my data'))));
}

boot().catch((e) => {
  console.error(e);
  if (e instanceof DataUnavailable) { showUnavailable(); return; }
  viewEl.append(h('div.banner.warn', h('strong', 'Something went wrong starting the app.'), h('span.small', String(e?.message || e))));
});
