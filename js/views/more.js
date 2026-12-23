import { h, segmented, toast, confirmSheet, field, numInput, sheet, empty } from '../ui.js';
import { makeBackup, parseBackup, summarize } from '../schema.js';
import { saveFile, pickFile } from '../share.js';
import * as store from '../store.js';
import { isPersisted, backend, dropCopy } from '../db.js';
import { backupState, workoutVolume, recomputeAllPRs, bestPRsByLift } from '../stats.js';
import { fmtVolume, displayWeight } from '../units.js';
import { fmtDuration } from '../util.js';
import { exName, actName, exById, exIcon, actIcon, icon, howBtn, exerciseInfo, activityInfo, bodyFig, sessionLevels } from './common.js';
import { muscleFilter } from './edit.js';
import { withSampleData } from '../sample.js';
import { setRest } from '../routine.js';
import { setsCsv, cardioCsv, checkinsCsv } from '../csv.js';
import { defaults } from '../schema.js';
import { daysBetween, today, isoDate, fmtDate, parseNum, uid, slug, weekday, parseDate, WEEKDAY_SHORT } from '../util.js';
import { allExercises, allActivities, MUSCLES, MUSCLE_LABEL, EQUIPMENT_LABEL, STRENGTH_EQUIPMENT, CARDIO_EQUIPMENT, guessPattern, LIBRARY, ACTIVITIES } from '../data.js';

const PLAIN = { background: 'none', border: 0, textAlign: 'left', padding: 0, color: 'inherit', cursor: 'pointer' };
const lib = { tab: 'exercises', q: '', muscle: '', equip: '' };

export function equipText(equip) {
  return equip.map((alt) => alt.map((t) => EQUIPMENT_LABEL[t] || t).join(' + ')).join(' or ');
}

function renderLibrary(root, ctx) {
  const list = h('div.card');
  const draw = () => {
    list.replaceChildren();
    const q = lib.q.trim().toLowerCase();
    if (lib.tab === 'exercises') {
      const items = allExercises(ctx.state.customExercises).filter((e) =>
        (!q || e.name.toLowerCase().includes(q)) && (!lib.muscle || e.primary === lib.muscle) &&
        (!lib.equip || e.equip.some((alt) => alt.includes(lib.equip))));
      if (!items.length) list.append(h('p.muted', 'No exercises match.'));
      const prefs = ctx.state.exercisePrefs;
      for (const e of items) {
        const fav = prefs.favourite.includes(e.id);
        const never = prefs.exclude.includes(e.id);
        const info = h('div.grow', h('div.ex-name', fav ? icon('star_on', '.fav') : null, e.name, e.id.startsWith('c_') ? h('span.badge.accent', { style: { marginLeft: '6px' } }, 'Custom') : null,
            never ? h('span.badge.warn', { style: { marginLeft: '6px' } }, 'Never use') : null),
          h('div.small.muted', [e.primary, ...e.secondary].map((m, i) => (i ? MUSCLE_LABEL[m].toLowerCase() : MUSCLE_LABEL[m])).join(', ')),
          h('div.tiny.muted', equipText(e.equip)));
        const toggle = (key, other) => ctx.commit((st) => {
          const p = st.exercisePrefs;
          p[key] = p[key].includes(e.id) ? p[key].filter((x) => x !== e.id) : [...p[key], e.id];
          p[other] = p[other].filter((x) => x !== e.id);
        }, { silent: true });
        list.append(h('div.exercise-item', { style: never ? { opacity: 0.6 } : undefined },
          howBtn(store.get(), e.id),
          e.id.startsWith('c_') ? h('button.grow', { type: 'button', style: PLAIN, onclick: () => editCustomExercise(ctx, e) }, info)
            : h('button.grow', { type: 'button', 'aria-label': `How to do ${e.name}`, style: PLAIN, onclick: () => exerciseInfo(store.get(), e.id) }, info),
          h('button.btn.icon.small.ghost', { type: 'button', 'aria-pressed': String(fav), 'aria-label': `${fav ? 'Remove' : 'Add'} ${e.name} ${fav ? 'from' : 'to'} favourites`, class: fav ? 'is-fav' : 'muted', onclick: () => { toggle('favourite', 'exclude'); draw(); } }, icon(fav ? 'star_on' : 'star')),
          h('button.btn.icon.small.ghost', { type: 'button', 'aria-pressed': String(never), 'aria-label': `${never ? 'Allow' : 'Never use'} ${e.name}`, class: never ? 'bad' : 'muted', onclick: () => { toggle('exclude', 'favourite'); draw(); } }, icon('ban'))));
      }
    } else {
      const items = allActivities(ctx.state.customActivities).filter((a) => (!q || a.name.toLowerCase().includes(q)) && (!lib.equip || a.equip.some((alt) => alt.includes(lib.equip))));
      if (!items.length) list.append(h('p.muted', 'No activities match.'));
      for (const a of items) list.append(h('button.exercise-item.list-btn', { type: 'button', style: { justifyContent: 'flex-start' }, onclick: () => (a.id.startsWith('c_') ? editCustomActivity(ctx, a) : activityInfo(store.get(), a.id)) },
        actIcon(a.id), h('div.grow', h('div.ex-name', a.name), h('div.small.muted', `${a.impact === 'low' ? 'Low impact' : 'High impact'} · ${a.intensities.join(', ')}`),
          h('div.tiny.muted', equipText(a.equip)))));
    }
  };
  const muscleRow = muscleFilter(lib.muscle, (m) => { lib.muscle = m; draw(); });
  const equipSel = h('select', { 'aria-label': 'Filter by equipment', onchange: (e) => { lib.equip = e.target.value; draw(); } },
    h('option', { value: '' }, 'All equipment'),
    [...STRENGTH_EQUIPMENT, ...CARDIO_EQUIPMENT].map((t) => h('option', { value: t, selected: lib.equip === t }, EQUIPMENT_LABEL[t])));
  const key = h('p.small.muted.lib-key', h('span', icon('star'), 'Favourite: picked first'), h('span', icon('ban'), 'Never use: skipped'));
  root.append(h('div.stack',
    segmented({ label: 'Library', value: lib.tab, options: [{ value: 'exercises', label: 'Exercises' }, { value: 'activities', label: 'Cardio' }],
      onChange: (v) => { lib.tab = v; sync(); draw(); } }),
    h('input', { type: 'search', placeholder: 'Search', value: lib.q, 'aria-label': 'Search exercises', oninput: (e) => { lib.q = e.target.value; draw(); } }),
    muscleRow,
    h('div.row.nowrap', equipSel, h('button.btn.small', { type: 'button', style: { minHeight: '48px' }, onclick: () => (lib.tab === 'exercises' ? editCustomExercise(ctx, null) : editCustomActivity(ctx, null)) }, icon('plus'), 'Add own')),
    key,
    list));
  const sync = () => { muscleRow.hidden = key.hidden = lib.tab !== 'exercises'; };
  sync();
  draw();
}

/** Where things live. Grouped the way people look for them, with the current state where it helps. */
const SECTIONS = [
  { id: 'workouts', group: 'Training', label: 'Workout history', icon: 'history', tone: 'good', hint: (st) => (st.workouts.length ? `${st.workouts.length} workout${st.workouts.length > 1 ? 's' : ''}` : 'Nothing logged yet') },
  { id: 'library', group: 'Training', label: 'Exercise library', icon: 'dumbbell', tone: 'accent', hint: () => 'How-tos, favourites and your own exercises' },
  { id: 'profiles', group: 'Training', label: 'Equipment', title: 'Equipment profiles', icon: 'bolt', tone: 'xp', hint: (st) => st.profiles.map((p) => p.name).join(', ') },
  { id: 'settings', group: 'App', label: 'Settings', icon: 'gear', tone: 'muted', hint: (st) => `${st.settings.units}, ${st.settings.theme} theme, rest times, plates` },
  { id: 'backup', group: 'App', label: 'Backup', icon: 'cloud', tone: 'cardio', hint: (st) => backupHint(st), warn: (st) => backupDue(st) },
  { id: 'people', group: 'App', label: 'People', icon: 'people', tone: 'streak', hint: () => 'Share this device, with separate data' },
];

const backupAge = (st) => (st.lastExportAt ? daysBetween(isoDate(new Date(st.lastExportAt)), today()) : null);
const backupNow = (st) => backupState(st, st.lastExportAt ? isoDate(new Date(st.lastExportAt)) : null, today());
const backupDue = (st) => backupNow(st).due;
function backupHint(st) {
  const d = backupAge(st);
  const n = backupNow(st).workouts;
  if (n && (d === null || d > 0)) return `${n} workout${n > 1 ? 's' : ''} not backed up`;
  return d === null ? 'Not backed up yet' : d === 0 ? 'Backed up today' : `Backed up ${d} day${d > 1 ? 's' : ''} ago`;
}

export function render(root, ctx) {
  const sub = ctx.params[0];
  const section = SECTIONS.find((s) => s.id === sub);
  if (!section) return renderMenu(root, ctx);
  ctx.setTitle(section.title || section.label, { back: '#/more' });
  ({ people: renderPeople, workouts: renderWorkouts, library: renderLibrary, profiles: renderProfiles, settings: renderSettings, backup: renderBackup })[section.id](root, ctx);
}

function renderMenu(root, ctx) {
  const st = ctx.state;
  ctx.setTitle('More');
  if (ctx.applyUpdate) root.append(h('div.card.rows.update', h('button.nav-row', { type: 'button', onclick: ctx.applyUpdate },
    h('span.nav-ic.accent', icon('arrow_d')), h('span.grow', h('b', 'Update ready'), h('span.small.muted', 'Tap to get the new version. Your data stays.')), icon('chev_r', '.go'))));
  root.append(h('div.stack', [...new Set(SECTIONS.map((s) => s.group))].map((g) => h('section.stack.tight', { 'aria-label': g },
    h('h2.group', g),
    h('div.card.rows', SECTIONS.filter((s) => s.group === g).map((s) =>
      h('a.nav-row', { href: '#/more/' + s.id },
        h('span.nav-ic', { class: s.tone }, icon(s.icon)),
        h('span.grow', h('b', s.label), h('span.small', { class: s.warn?.(st) ? 'warn' : 'muted' }, s.hint(st))), icon('chev_r', '.go'))))))));
}

function renderSettings(root, ctx) {
  const s = ctx.state.settings;
  const set = (fn) => ctx.commit((st) => { fn(st); });
  const quiet = (fn) => ctx.commit((st) => { fn(st); }, { silent: true });
  const group = (title, ...kids) => h('section.stack.tight', { 'aria-label': title }, h('h2.group', title), h('div.card', ...kids));
  const toggle = (label, hint, on, fn) => h('label.check.switch', h('span.grow', label, h('span.small.muted.block', hint)), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e) => quiet((st) => fn(st, e.target.checked)) }));
  const restInput = (type, label) => numInput({ value: s.restDefaults[type] ?? '', decimal: false, label: `Rest for ${label} in seconds`,
    onInput: (v) => { const n = Math.round(parseNum(v) ?? 0); if (n >= 10 && n <= 600) quiet((st) => { Object.assign(st, setRest(st, n, { today: today(), type })); }); } });
  root.append(h('div.stack.roomy',
    group('You',
      field('Your name', h('input', { type: 'text', value: ctx.state.user.name, autocomplete: 'given-name', oninput: (e) => quiet((st) => { st.user.name = e.target.value; }) })),
      h('div.grid2',
        field('Height (cm)', numInput({ value: ctx.state.user.heightCm ?? '', label: 'Height in centimetres', onInput: (v) => quiet((st) => { st.user.heightCm = parseNum(v); }) }), 'Checks weight targets'),
        field('Birth year', numInput({ value: ctx.state.user.birthYear ?? '', decimal: false, label: 'Birth year',
          onInput: (v) => quiet((st) => { const n = parseNum(v); st.user.birthYear = n && n > 1900 ? Math.round(n) : null; }) }), 'For heart-rate zones'))),
    group('Display',
      h('div.field', h('span.lab', 'Theme'),
        segmented({ label: 'Theme', value: s.theme, options: [{ value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Auto' }, { value: 'light', label: 'Light' }],
          onChange: (v) => set((st) => { st.settings.theme = v; }) })),
      h('div.field', h('span.lab', 'Units'),
        segmented({ label: 'Units', value: s.units, options: [{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }],
          onChange: (v) => set((st) => { st.settings.units = v; }) }))),
    group('During a workout',
      toggle('Add warm-up sets', 'To the first big lift of a planned session', s.autoWarmups !== false, (st, v) => { st.settings.autoWarmups = v; }),
      toggle('Log effort', 'Reps you had left per set. Fine-tunes weight jumps', !!s.logEffort, (st, v) => { st.settings.logEffort = v; }),
      h('div.grid2',
        field('Rest, big lifts (s)', restInput('compound', 'big lifts')),
        field('Rest, small lifts (s)', restInput('isolation', 'small lifts'))),
      h('p.small.muted', 'Used across your plan straight away. During a workout, tap the countdown to change it.')),
    group('Barbell and plates',
      field('Barbell weight (kg)', numInput({ value: s.barKg ?? 20, label: 'Barbell weight in kilograms',
        onInput: (v) => { const n = parseNum(v); if (n !== null && n >= 0) quiet((st) => { st.settings.barKg = n; }); } }), 'In lb mode a 45 lb bar and standard lb plates are used.'),
      h('div.field', h('span.lab', 'Plates you have (kg)'), h('div.chip-grid.five', { role: 'group', 'aria-label': 'Plates you have' }, [25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5].map((p) => {
        const b = h('button.chip', { type: 'button', 'aria-pressed': String(s.plates.includes(p)), onclick: () => {
          quiet((st) => { const pl = st.settings.plates; st.settings.plates = pl.includes(p) ? pl.filter((x) => x !== p) : [...pl, p].sort((x, y) => y - x); });
          b.setAttribute('aria-pressed', String(store.get().settings.plates.includes(p)));
        } }, String(p));
        return b;
      })))),
    group('Plan',
      field('Calendar alert (minutes before)', numInput({ value: s.alarmMinutes, decimal: false, label: 'Calendar alert, minutes before',
        onInput: (v) => { const n = parseNum(v); if (n !== null && n >= 0) quiet((st) => { st.settings.alarmMinutes = Math.round(n); }); } })),
      field('Daily step cap', numInput({ value: s.stepCap, decimal: false, label: 'Daily step cap',
        onInput: (v) => { const n = parseNum(v); if (n && n >= 2000) quiet((st) => { st.settings.stepCap = Math.round(n); if (st.weightGoal) st.weightGoal.stepCap = Math.round(n); }); } }), 'Weight-loss step targets never go above this.')),
    group('Data on this device',
      h('p.small.muted', 'Example data is 12 weeks of training and check-ins. Both options replace your data, so export a backup first.'),
      h('div.row.nowrap.even',
        h('button.btn.grow', { type: 'button', onclick: async () => {
          if (!(await confirmSheet('Load sample data?', 'All current data on this device will be replaced.', { ok: 'Load', danger: true }))) return;
          store.replace(withSampleData(defaults(), today())); toast('Sample data loaded');
        } }, 'Load sample data'),
        h('button.btn.danger.grow', { type: 'button', onclick: async () => {
          if (!(await confirmSheet('Erase all data?', 'Everything on this device will be deleted. This can\'t be undone.', { ok: 'Erase', danger: true }))) return;
          store.replace(defaults()); dropCopy(store.get().user.id); toast('All data erased');
        } }, 'Erase all data')))));
}

function renderBackup(root, ctx) {
  const st = ctx.state;
  const last = st.lastExportAt ? isoDate(new Date(st.lastExportAt)) : null;
  const persisted = h('span.muted', '…');
  isPersisted().then((p) => { persisted.textContent = p ? 'Persistent (protected from automatic clean-up)' : 'Not persistent (iOS may clear it if storage runs low)'; });
  const sum = summarize(st);
  root.append(h('div.stack',
    h('div.card',
      h('h2', 'Export'),
      h('p.muted.small', 'Saves everything (plans, workouts, check-ins, settings) as a JSON file. Keep a copy in Files or iCloud Drive.'),
      h('p.small', last ? `Last export: ${fmtDate(last, { year: true })} (${daysBetween(last, today())} days ago)` : 'Never exported.', backupNow(st).workouts ? ` ${backupNow(st).workouts} workout${backupNow(st).workouts > 1 ? 's' : ''} since then.`.replace(' since then', last ? ' since then' : ' at risk') : ''),
      h('button.btn.primary.block', { type: 'button', onclick: () => doExport(ctx) }, 'Export backup')),
    h('div.card',
      h('h2', 'Spreadsheet export'),
      h('p.muted.small', 'CSV files open in Numbers or Excel. They are for looking at your data, not for restoring it.'),
      h('div.stack.tight',
        h('button.btn.block', { type: 'button', onclick: () => saveFile(setsCsv(ctx.state.workouts, { exercise: (id) => exName(ctx.state, id) }), `gym-sets-${isoDate()}.csv`, 'text/csv') }, 'Sets (one row per set)'),
        h('button.btn.block', { type: 'button', onclick: () => saveFile(cardioCsv(ctx.state.workouts, { activity: (id) => actName(ctx.state, id) }), `gym-cardio-${isoDate()}.csv`, 'text/csv') }, 'Cardio'),
        h('button.btn.block', { type: 'button', onclick: () => saveFile(checkinsCsv(ctx.state.metrics), `gym-checkins-${isoDate()}.csv`, 'text/csv') }, 'Check-ins'))),
    h('div.card',
      h('h2', 'Import'),
      h('p.muted.small', 'Replaces all data on this device with the backup. The file is checked first.'),
      h('button.btn.block', { type: 'button', onclick: () => doImport(ctx) }, 'Import backup…')),
    h('div.card.flat',
      h('div.small', `${sum.workouts} workouts · ${sum.metrics} check-ins · ${sum.plans} weekly plans`),
      h('div.small', 'Storage: ', backend(), ' · ', persisted)),
  ));
}

export async function doExport(ctx) {
  const now = new Date();
  const before = store.get().lastExportAt;
  ctx.commit((s) => { s.lastExportAt = now.getTime(); }, { silent: true });
  const text = makeBackup(store.get(), now);
  const res = await saveFile(text, `gym-backup-${isoDate(now)}.json`, 'application/json');
  if (res !== 'cancelled') toast('Backup exported');
  else ctx.commit((s) => { s.lastExportAt = before; }, { silent: true });
  ctx.rerender();
}

async function doImport(ctx) {
  const text = await pickFile();
  if (!text) return;
  const r = parseBackup(text);
  if (!r.ok) {
    toast('Import failed: ' + r.errors.slice(0, 2).join('; '), { ms: 6000 });
    console.warn(r.errors);
    return;
  }
  const s = summarize(r.state);
  const ok = await confirmSheet('Replace all data?',
    `The backup has ${s.workouts} workouts, ${s.metrics} check-ins and ${s.plans} weekly plans. Everything currently on this device will be replaced.`,
    { ok: 'Replace', danger: true });
  if (!ok) return;
  store.replace(r.state);
  toast('Backup imported');
}


// ---------- Profiles ----------

function renderProfiles(root, ctx) {
  const st = ctx.state;
  root.append(h('div.stack',
    h('p.small.muted', 'Each training day uses one profile, and the plan only picks exercises you have the equipment for.'),
    h('div.card', st.profiles.map((p) => h('button.list-btn', { type: 'button', onclick: () => editProfile(ctx, p.id) },
      h('span', h('div.ex-name', p.name), h('div.small.muted', p.equipment.map((t) => EQUIPMENT_LABEL[t]).join(', ') || 'Bodyweight only')), icon('chev_r', '.go')))),
    h('button.btn.block', { type: 'button', onclick: () => {
      const id = 'p_' + uid().slice(0, 8);
      ctx.commit((s) => { s.profiles.push({ id, name: 'New profile', equipment: ['bodyweight'] }); });
      editProfile(ctx, id);
    } }, icon('plus'), 'Add profile')));
}

function profileInUse(st, id) {
  const t = today();
  if (st.builder.days.some((d) => d.profileId === id)) return true;
  if (st.routine?.sessions.some((d) => d.profileId === id)) return true;
  if (st.weightGoal?.cardioDays?.some((d) => d.profileId === id)) return true;
  return Object.values(st.plans).some((p) => p.sessions.some((s) => s.profileId === id && s.date >= t));
}

function editProfile(ctx, id) {
  const store0 = ctx;
  sheet('Equipment profile', (close) => {
    const p = store.get().profiles.find((x) => x.id === id);
    const update = (fn) => store0.commit((s) => { fn(s.profiles.find((x) => x.id === id)); });
    const chips = (tags) => h('div.row', tags.map((t) => {
      const b = h('button.chip', { type: 'button', 'aria-pressed': String(p.equipment.includes(t)), onclick: () => {
        update((x) => { x.equipment = x.equipment.includes(t) ? x.equipment.filter((y) => y !== t) : [...x.equipment, t]; });
        b.setAttribute('aria-pressed', String(store.get().profiles.find((x) => x.id === id).equipment.includes(t)));
      } }, EQUIPMENT_LABEL[t]);
      return b;
    }));
    return h('div.stack',
      field('Name', h('input', { type: 'text', value: p.name, oninput: (e) => update((x) => { x.name = e.target.value || 'Profile'; }) })),
      h('div.section-title', 'Strength'), chips(STRENGTH_EQUIPMENT),
      h('div.section-title', 'Cardio'), chips(CARDIO_EQUIPMENT),
      h('div.section-title', 'Available weights'),
      h('p.tiny.muted', 'Leave blank if you have a full rack. Progression stops at the heaviest weight and adds reps instead.'),
      h('div.grid2',
        field('Heaviest dumbbell (kg)', numInput({ value: p.weights?.dumbbellMaxKg ?? '', label: 'Heaviest dumbbell in kilograms',
          onInput: (v) => update((x) => { x.weights = { ...(x.weights || {}), dumbbellMaxKg: parseNum(v) }; }) })),
        field('Heaviest kettlebell (kg)', numInput({ value: p.weights?.kettlebellMaxKg ?? '', label: 'Heaviest kettlebell in kilograms',
          onInput: (v) => update((x) => { x.weights = { ...(x.weights || {}), kettlebellMaxKg: parseNum(v) }; }) }))),
      p.builtin ? h('p.tiny.muted', 'Built-in profiles can be edited but not deleted.') :
        h('button.btn.danger', { type: 'button', onclick: async () => {
          if (profileInUse(store.get(), id)) { toast('This profile is used by your plan. Change those days first.'); return; }
          if (await confirmSheet('Delete profile?', `Delete ${p.name}?`, { ok: 'Delete', danger: true })) {
            store0.commit((s) => { s.profiles = s.profiles.filter((x) => x.id !== id); });
            close();
          }
        } }, 'Delete profile'));
  });
}

// ---------- Custom exercises and activities ----------

function uniqueId(base, taken) {
  let id = 'c_' + (slug(base) || 'exercise');
  let n = 2;
  while (taken.has(id)) id = 'c_' + slug(base) + '_' + n++;
  return id;
}

function editCustomExercise(ctx, existing) {
  const d = existing ? JSON.parse(JSON.stringify(existing)) : { name: '', primary: 'chest', secondary: [], type: 'compound', equip: [['dumbbell']], alternatives: [] };
  sheet(existing ? 'Edit exercise' : 'Custom exercise', (close) => {
    const tags = new Set(d.equip[0] || []);
    const chips = h('div.row', STRENGTH_EQUIPMENT.map((t) => {
      const b = h('button.chip', { type: 'button', 'aria-pressed': String(tags.has(t)), onclick: () => {
        tags.has(t) ? tags.delete(t) : tags.add(t); b.setAttribute('aria-pressed', String(tags.has(t)));
      } }, EQUIPMENT_LABEL[t]);
      return b;
    }));
    const sec = h('div.row', MUSCLES.map((m) => {
      const b = h('button.chip', { type: 'button', 'aria-pressed': String(d.secondary.includes(m)), onclick: () => {
        d.secondary = d.secondary.includes(m) ? d.secondary.filter((x) => x !== m) : [...d.secondary, m]; b.setAttribute('aria-pressed', String(d.secondary.includes(m)));
      } }, MUSCLE_LABEL[m]);
      return b;
    }));
    return h('div.stack',
      field('Name', h('input', { type: 'text', value: d.name, oninput: (e) => { d.name = e.target.value; } })),
      field('Main muscle', h('select', { onchange: (e) => { d.primary = e.target.value; } }, MUSCLES.map((m) => h('option', { value: m, selected: d.primary === m }, MUSCLE_LABEL[m])))),
      h('div.field', h('label', 'Type'), segmented({ label: 'Type', value: d.type, options: [{ value: 'compound', label: 'Big lift' }, { value: 'isolation', label: 'Small lift' }], onChange: (v) => { d.type = v; } }),
        h('span.hint', 'Big lifts bend more than one joint, like a squat or a row. They get longer rests.')),
      h('div.field', h('label', 'Equipment needed'), chips),
      h('div.field', h('label', 'Also works (optional)'), sec),
      h('div.sheet-foot', h('div.row.nowrap',
        existing ? h('button.btn.danger', { type: 'button', onclick: () => {
          ctx.commit((s) => { const x = s.customExercises.find((e) => e.id === existing.id); x.deleted = true; });
          close(); toast('Exercise removed (kept in history)');
        } }, 'Delete') : null,
        h('button.btn.primary', { type: 'button', onclick: () => {
          if (!d.name.trim()) { toast('Give it a name'); return; }
          d.equip = [[...tags].length ? [...tags] : ['bodyweight']];
          d.name = d.name.trim();
          d.secondary = d.secondary.filter((m) => m !== d.primary);
          if (!existing || d.primary !== existing.primary || d.type !== existing.type) d.pattern = guessPattern(d);
          ctx.commit((s) => {
            if (existing) Object.assign(s.customExercises.find((e) => e.id === existing.id), d);
            else s.customExercises.push({ ...d, id: uniqueId(d.name, new Set([...LIBRARY, ...s.customExercises].map((e) => e.id))) });
          });
          close(); toast('Saved');
        } }, 'Save'))));
  });
}

function editCustomActivity(ctx, existing) {
  const d = existing ? JSON.parse(JSON.stringify(existing)) : { name: '', equip: [['bodyweight']], impact: 'low', intensities: ['steady'] };
  sheet(existing ? 'Edit activity' : 'Custom activity', (close) => {
    let tag = d.equip[0][0];
    return h('div.stack',
      field('Name', h('input', { type: 'text', value: d.name, oninput: (e) => { d.name = e.target.value; } })),
      field('Equipment', h('select', { onchange: (e) => { tag = e.target.value; } }, [...CARDIO_EQUIPMENT, ...STRENGTH_EQUIPMENT].map((t) => h('option', { value: t, selected: t === tag }, EQUIPMENT_LABEL[t])))),
      h('div.field', h('label', 'Impact'), segmented({ label: 'Impact', value: d.impact, options: [{ value: 'low', label: 'Low' }, { value: 'high', label: 'High' }], onChange: (v) => { d.impact = v; } })),
      h('div.field', h('label', 'Suits'), segmented({ label: 'Suits', value: d.intensities.join('+'),
        options: [{ value: 'steady', label: 'Steady' }, { value: 'intervals', label: 'Intervals' }, { value: 'steady+intervals', label: 'Both' }],
        onChange: (v) => { d.intensities = v.split('+'); } })),
      h('div.row.end',
        existing ? h('button.btn.danger', { type: 'button', onclick: () => { ctx.commit((s) => { s.customActivities.find((a) => a.id === existing.id).deleted = true; }); close(); } }, 'Delete') : null,
        h('button.btn.primary', { type: 'button', onclick: () => {
          if (!d.name.trim()) { toast('Give it a name'); return; }
          d.equip = [[tag]]; d.name = d.name.trim();
          ctx.commit((s) => {
            if (existing) Object.assign(s.customActivities.find((a) => a.id === existing.id), d);
            else s.customActivities.push({ ...d, id: uniqueId(d.name, new Set([...ACTIVITIES, ...s.customActivities].map((a) => a.id))) });
          });
          close(); toast('Saved');
        } }, 'Save')));
  });
}


// ---------- Workout history ----------

function renderWorkouts(root, ctx) {
  const st = ctx.state;
  const list = [...st.workouts].sort((a, b) => (a.date === b.date ? (b.endedAt || 0) - (a.endedAt || 0) : a.date < b.date ? 1 : -1));
  if (!list.length) {
    root.append(h('div.card', empty('No workouts yet', 'Finished workouts appear here.')));
    return;
  }
  const u = st.settings.units;
  const months = new Map();
  for (const w of list) { const k = w.date.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(w); }
  const row = (w) => {
    const { volume, sets } = workoutVolume(w);
    const mins = (w.cardio || []).reduce((a, c) => a + c.minutes, 0);
    const records = bestPRsByLift(w.prs).length;
    const facts = [w.durationSec ? `${Math.max(1, Math.round(w.durationSec / 60))} min` : null, sets ? `${sets} sets` : null, volume ? fmtVolume(volume, u) : null, !sets && mins ? 'cardio' : null];
    return h('button.nav-row', { type: 'button', onclick: () => workoutSheet(ctx, w.id) },
      h('span.date', h('span', WEEKDAY_SHORT[weekday(w.date) - 1]), h('b.num', String(Number(w.date.slice(8))))),
      h('span.grow', h('b', w.name), h('span.small.muted.dot-list', facts.filter(Boolean).map((f) => h('span', f)))),
      records ? h('span.pr-tag', { 'aria-label': `${records} record${records > 1 ? 's' : ''}` }, icon('trophy'), String(records)) : null, icon('chev_r', '.go'));
  };
  root.append(h('div.stack.roomy', [...months].map(([k, ws]) => h('section.stack.tight', { 'aria-label': monthName(k) },
    h('div.row.between', h('h2.group', monthName(k)), h('span.small.muted', `${ws.length} workout${ws.length > 1 ? 's' : ''}`)), h('div.card.rows', ws.map(row))))));
}

const monthName = (k) => parseDate(`${k}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

function workoutSheet(ctx, id) {
  const st = store.get();
  const w = st.workouts.find((x) => x.id === id);
  const u = st.settings.units;
  sheet(w.name, (close) => h('div.stack',
    h('div.small.muted', `${fmtDate(w.date, { weekday: true, year: true })}${w.durationSec ? ' · ' + fmtDuration(w.durationSec) : ''}`),
    w.exercises.length ? bodyFig(sessionLevels(st, w), '.mid', 'Muscles worked') : null,
    w.exercises.map((e) => h('div.ex-line.tall', exIcon(exById(st, e.exId)), h('div.grow', h('div.ex-name', exName(st, e.exId)),
      h('div.small.muted.num', e.sets.map((s) => `${s.warmup ? 'W ' : ''}${displayWeight(s.kg, u)}×${s.reps}`).join(', ')),
      e.note ? h('div.small', e.note) : null))),
    (w.cardio || []).map((c) => h('div.ex-line.tall', actIcon(c.activityId), h('div.grow', h('div.ex-name', actName(st, c.activityId)),
      h('div.small.muted', [`${c.minutes} min`, c.distanceKm ? `${c.distanceKm} km` : null, c.avgHr ? `${c.avgHr} bpm` : null, c.intensity].filter(Boolean).join(' · '))))),
    w.note ? h('p.small', w.note) : null,
    h('div.sheet-foot',
      w.exercises.length ? h('button.btn.primary.block.big', { type: 'button', onclick: () => { close(); repeatWorkout(ctx, w); } }, icon('play'), 'Do this again') : null,
      h('div.row.nowrap.even',
      h('button.btn.danger.big', { type: 'button', onclick: async () => {
        if (!(await confirmSheet('Delete workout?', 'This can\'t be undone.', { ok: 'Delete', danger: true }))) return;
        ctx.commit((s) => { s.workouts = recomputeAllPRs(s.workouts.filter((x) => x.id !== id)); });
        close(); toast('Workout deleted');
      } }, 'Delete'),
      h('button.btn.big', { type: 'button', onclick: () => { close(); ctx.editWorkout(id); } }, icon('edit'), 'Edit workout')))));
}

/** Start a past workout again. Weights come from the latest history, not from that day. */
function repeatWorkout(ctx, w) {
  const st = store.get();
  const exercises = w.exercises.map((e) => ({ exId: e.exId, muscle: exById(st, e.exId)?.primary, type: exById(st, e.exId)?.type, sets: e.sets.filter((s) => !s.warmup).length || 1, repMin: e.repMin, repMax: e.repMax, group: e.group }));
  ctx.startWorkout(null, { quick: { kind: 'lift', name: w.name, minutes: 60, profileId: null, cardio: [], exercises } });
}


// ---------- People ----------

function renderPeople(root, ctx) {
  const body = h('div.stack', h('p.muted', 'Loading…'));
  root.append(body);
  store.people().then(({ current, users }) => {
    const st = store.get();
    body.replaceChildren(
      h('p.small.muted', 'Each person has their own plans, workouts, check-ins and settings. Backups are per person.'),
      h('div.card', users.map((u) => h('div.exercise-item',
        h('div.grow', h('div.ex-name', u.name || 'Unnamed', u.id === current ? h('span.badge.good', { style: { marginLeft: '6px' } }, 'You') : null)),
        u.id !== current ? h('button.btn.small', { type: 'button', onclick: async () => {
          if (st.activeWorkout) { toast('Finish or discard the workout in progress first'); return; }
          await store.switchUser(u.id); toast(`Switched to ${u.name || 'Unnamed'}`); ctx.navigate('today');
        } }, 'Switch') : null,
        u.id !== current ? h('button.btn.small.danger', { type: 'button', 'aria-label': `Delete ${u.name}`, onclick: async () => {
          if (!(await confirmSheet(`Delete ${u.name || 'this person'}?`, 'All of their data on this device is deleted. This can\'t be undone.', { ok: 'Delete', danger: true }))) return;
          await store.deletePerson(u.id); ctx.rerender();
        } }, 'Delete') : null))),
      h('button.btn.block', { type: 'button', onclick: () => {
        if (st.activeWorkout) { toast('Finish or discard the workout in progress first'); return; }
        let name = '';
        sheet('Add a person', (close) => h('div.stack',
          field('Name', h('input', { type: 'text', 'data-autofocus': 'true', autocomplete: 'off', oninput: (e) => { name = e.target.value; } })),
          h('button.btn.primary', { type: 'button', onclick: async () => {
            if (!name.trim()) { toast('Enter a name'); return; }
            close(); await store.addPerson(name.trim()); toast(`Welcome, ${name.trim()}`); ctx.navigate('today');
          } }, 'Add and switch')));
      } }, icon('plus'), 'Add a person'));
  });
}
