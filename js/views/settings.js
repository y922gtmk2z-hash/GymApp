// Settings, behind the gear: preferences, and pages for exercises, equipment and backup.
import { h, segmented, toast, confirmSheet, field, numInput, sheet } from '../ui.js';
import { makeBackup, parseBackup, summarize } from '../schema.js';
import { saveFile, pickFile } from '../share.js';
import * as store from '../store.js';
import { isPersisted, dropCopy } from '../db.js';
import { backupState } from '../stats.js';
import { agoText, exName, actName, actIcon, icon, howBtn, equipText, exerciseInfo, activityInfo } from './common.js';
import { muscleFilter } from './edit.js';
import { setRest } from '../routine.js';
import { beep, unlockAudio } from '../timer.js';
import { openSessions } from '../rotation.js';
import { report } from '../report.js';
import { setsCsv, cardioCsv, checkinsCsv } from '../csv.js';
import { defaults } from '../schema.js';
import { daysBetween, today, isoDate, fmtDate, parseNum, uid, slug } from '../util.js';
import { allExercises, allActivities, MUSCLES, MUSCLE_LABEL, EQUIPMENT_LABEL, STRENGTH_EQUIPMENT, CARDIO_EQUIPMENT, guessPattern, LIBRARY, ACTIVITIES, matchesSearch } from '../data.js';

const PLAIN = { background: 'none', border: 0, textAlign: 'left', padding: 0, color: 'inherit', cursor: 'pointer' };
const lib = { tab: 'exercises', q: '', muscle: '', equip: '' };

function renderLibrary(root, ctx) {
  const list = h('div.card');
  const draw = () => {
    list.replaceChildren();
    const q = lib.q.trim().toLowerCase();
    if (lib.tab === 'exercises') {
      const items = allExercises(ctx.state.customExercises).filter((e) =>
        (!q || matchesSearch(e, q)) && (!lib.muscle || e.primary === lib.muscle) &&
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

/** Pages with too much on them to sit among the settings themselves. */
const PAGES = [
  { id: 'library', label: 'Exercises', icon: 'dumbbell', tone: 'accent', render: renderLibrary, hint: () => 'How-tos, favourites and your own' },
  { id: 'profiles', label: 'Equipment', icon: 'bolt', tone: 'accent', render: renderProfiles, hint: (st) => st.profiles.map((p) => p.name).join(', ') },
  { id: 'backup', label: 'Backup', icon: 'cloud', tone: 'accent', render: renderBackup, hint: (st) => backupHint(st), warn: (st) => backupDue(st) },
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
  const page = PAGES.find((p) => p.id === ctx.params[0]);
  ctx.setTitle(page ? page.label : 'Settings', { back: page ? '#/settings' : ctx.lastTab });
  if (page) { page.render(root, ctx); return; }
  const st = ctx.state;
  const row = (attrs, tone, ic, label, hint, warn) => h(attrs.href ? 'a.nav-row' : 'button.nav-row', attrs, h('span.nav-ic', { class: tone }, icon(ic)),
    h('span.grow', h('b', label), h('span.small', { class: warn ? 'warn' : 'muted' }, hint)), icon('chev_r', '.go'));
  root.append(h('div.stack',
    ctx.applyUpdate ? h('div.card.rows.update', row({ type: 'button', onclick: ctx.applyUpdate }, 'accent', 'arrow_d', 'Update ready', 'Tap to get the new version. Your data stays.')) : null,
    h('div.card.rows', PAGES.map((p) => row({ href: `#/settings/${p.id}` }, p.tone, p.icon, p.label, p.hint(st), p.warn?.(st))))));
  renderSettings(root, ctx);
}

function renderSettings(root, ctx) {
  const s = ctx.state.settings;
  const set = (fn) => ctx.commit((st) => { fn(st); });
  const quiet = (fn) => ctx.commit((st) => { fn(st); }, { silent: true });
  const group = (title, ...kids) => h('section.stack.tight', { 'aria-label': title }, h('h2.group', title), h('div.card', ...kids));
  const toggle = (label, hint, on, fn) => h('label.check.switch', h('span.grow', label, h('span.small.muted.block', hint)), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e) => quiet((st) => fn(st, e.target.checked)) }));
  const restInput = (type, label) => numInput({ value: s.restDefaults[type] ?? '', decimal: false, label: `Rest for ${label} in seconds`,
    onInput: (v) => { const n = Math.round(parseNum(v) ?? 0); if (n >= 10 && n <= 600) quiet((st) => { Object.assign(st, setRest(st, n, { type })); }); } });
  root.append(h('div.stack.roomy.settings',
    group('You',
      field('Your name', h('input', { type: 'text', value: ctx.state.user.name, autocomplete: 'given-name', oninput: (e) => quiet((st) => { st.user.name = e.target.value; }) })),
      h('div.field', h('span.lab', 'Compare your strength with'),
        segmented({ label: 'Compare your strength with', value: s.standards, options: [{ value: 'male', label: 'Men' }, { value: 'female', label: 'Women' }],
          onChange: (v) => quiet((st) => { st.settings.standards = v; }) }), h('small.hint', 'For your strength level on Home. It also uses the last weight you logged.'))),
    group('Display',
      h('div.field', h('span.lab', 'Theme'),
        segmented({ label: 'Theme', value: s.theme, options: [{ value: 'dark', label: 'Dark' }, { value: 'auto', label: 'Auto' }, { value: 'light', label: 'Light' }],
          onChange: (v) => set((st) => { st.settings.theme = v; }) })),
      h('div.field', h('span.lab', 'Units'),
        segmented({ label: 'Units', value: s.units, options: [{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }],
          onChange: (v) => set((st) => { st.settings.units = v; }) }))),
    group('During a workout',
      toggle('Add warm-up sets', 'To the first big lift of a planned session', s.autoWarmups !== false, (st, v) => { st.settings.autoWarmups = v; }),
      h('div.row.between.nowrap', h('span.grow', 'Rest sound', h('span.small.muted.block', 'Three beeps when your rest ends. Not in silent mode')),
        h('button.btn.small', { type: 'button', 'aria-label': 'Play the rest sound', onclick: () => { unlockAudio(); beep(); } }, icon('play'), 'Test')),
      h('div.grid2',
        field('Rest, big lifts (s)', restInput('compound', 'big lifts')),
        field('Rest, small lifts (s)', restInput('isolation', 'small lifts'))),
      h('p.small.muted', 'Used across your plan straight away. During a workout, tap the countdown to change it.')),
    group('Barbell and plates',
      field('Barbell weight (kg)', numInput({ value: s.barKg ?? 20, label: 'Barbell weight in kilograms',
        onInput: (v) => { const n = parseNum(v); if (n !== null && n >= 0) quiet((st) => { st.settings.barKg = n; }); } }), 'Weights for barbell lifts always include the bar. In lb, a 45 lb bar and standard plates are used.'),
      h('div.field', h('span.lab', 'Plates you have (kg)'), h('div.chip-grid.five', { role: 'group', 'aria-label': 'Plates you have' }, [25, 20, 15, 10, 5, 2.5, 2, 1.25, 1, 0.5].map((p) => {
        const b = h('button.chip', { type: 'button', 'aria-pressed': String(s.plates.includes(p)), onclick: () => {
          quiet((st) => { const pl = st.settings.plates; st.settings.plates = pl.includes(p) ? pl.filter((x) => x !== p) : [...pl, p].sort((x, y) => y - x); });
          b.setAttribute('aria-pressed', String(store.get().settings.plates.includes(p)));
        } }, String(p));
        return b;
      })))),
    group('Data on this device',
      h('p.small.muted', 'This deletes everything, so export a backup first.'),
      h('div.row',
        h('button.btn.danger.grow', { type: 'button', onclick: () => eraseSheet(ctx) }, 'Erase all data')))));
}

const ERASE = 'ERASE';

/** Everything goes at once and for good, so it takes typing a word in capitals, which the keyboard doesn't do for you, and says what would go and what isn't backed up. */
function eraseSheet(ctx) {
  const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
  const sum = summarize(store.get());
  sheet('Erase all data?', (close) => {
    const safe = h('div.stack.tight');
    const draw = () => {
      const { workouts } = backupNow(store.get());
      const last = backupAge(store.get()) !== null;
      safe.replaceChildren(...(sum.workouts ? [h('p.small.muted', !workouts ? 'Every workout is in your last backup.' : last ? `${count(workouts, 'workout')} since your last backup.` : 'You\'ve never backed up.')] : []),
        ...(workouts ? [h('button.btn.primary.block', { type: 'button', onclick: async () => { await doExport(ctx); draw(); } }, 'Back up first')] : []));
    };
    draw();
    const erase = h('button.btn.danger', { type: 'button', disabled: true, onclick: () => {
      close();
      store.replace(defaults()); dropCopy(store.get().user.id); location.hash = '#/today'; scrollTo(0, 0); toast('All data erased');
    } }, 'Erase');
    const word = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', oninput: (e) => { erase.disabled = e.target.value.trim() !== ERASE; } });
    return h('div.stack',
      h('p', `This deletes ${sum.workouts ? `${count(sum.workouts, 'workout')}, your plan, goals and settings` : 'your plan, goals and settings'} from this phone. It can't be undone.`),
      safe,
      field(`Type ${ERASE} in capitals to confirm`, word),
      h('div.row.end', h('button.btn', { type: 'button', onclick: close }, 'Cancel'), erase));
  });
}

function renderBackup(root, ctx) {
  const st = ctx.state;
  const last = st.lastExportAt ? isoDate(new Date(st.lastExportAt)) : null;
  const persisted = h('span.muted', '…');
  isPersisted().then((p) => { persisted.textContent = p ? 'Your iPhone won\'t clear them by itself.' : 'Your iPhone could clear them if it runs very low on space, so keep a backup.'; });
  const sum = summarize(st);
  root.append(h('div.stack',
    h('div.card',
      h('h2', 'Back up'),
      h('p.muted.small', 'One file with everything: your plan, workouts, goals, weight and settings. Save it to iCloud Drive and it\'s there on your next phone too.'),
      h('p.small', last ? `Last backup: ${fmtDate(last, { year: true })} (${agoText(last, today())})` : 'Not backed up yet.', backupNow(st).workouts ? ` ${backupNow(st).workouts} workout${backupNow(st).workouts > 1 ? 's' : ''} since then.`.replace(' since then', last ? ' since then' : ' at risk') : ''),
      h('button.btn.primary.block', { type: 'button', onclick: () => doExport(ctx) }, 'Export backup')),
    h('div.card',
      h('h2', 'For Claude'),
      h('p.muted.small', 'Your goals, plan and every workout in one readable file, with questions to start from. Attach it to a chat with Claude to get ideas. It includes your weight and any notes. Not a backup.'),
      h('button.btn.block', { type: 'button', onclick: () => saveFile(report(ctx.state, today()), `gym-for-claude-${isoDate()}.txt`, 'text/plain') }, 'Export for Claude')),
    h('div.card',
      h('h2', 'Spreadsheet export'),
      h('p.muted.small', 'Not a backup. These are for looking at your data in Numbers or Excel.'),
      h('div.stack.tight',
        h('button.btn.block', { type: 'button', onclick: () => saveFile(setsCsv(ctx.state.workouts, { exercise: (id) => exName(ctx.state, id) }), `gym-sets-${isoDate()}.csv`, 'text/csv') }, 'Sets (one row per set)'),
        h('button.btn.block', { type: 'button', onclick: () => saveFile(cardioCsv(ctx.state.workouts, { activity: (id) => actName(ctx.state, id) }), `gym-cardio-${isoDate()}.csv`, 'text/csv') }, 'Cardio'),
        h('button.btn.block', { type: 'button', onclick: () => saveFile(checkinsCsv(ctx.state.metrics), `gym-checkins-${isoDate()}.csv`, 'text/csv') }, 'Check-ins'))),
    h('div.card',
      h('h2', 'Restore'),
      h('p.muted.small', 'Puts everything back from your backup file, and replaces what\'s on this phone. On a new phone, tap Restore backup on the first screen.'),
      h('button.btn.block', { type: 'button', onclick: () => doImport() }, 'Restore backup')),
    h('div.card.flat',
      h('div.small', `On this phone: ${sum.workouts} workout${sum.workouts === 1 ? '' : 's'} and ${sum.metrics} check-in${sum.metrics === 1 ? '' : 's'}`),
      h('div.small', persisted)),
  ));
}

export async function doExport(ctx) {
  const now = new Date();
  const before = store.get().lastExportAt;
  ctx.commit((s) => { s.lastExportAt = now.getTime(); }, { silent: true });
  const text = makeBackup(store.get(), now);
  const res = await saveFile(text, `gym-backup-${isoDate(now)}.json`, 'application/json');
  if (res !== 'cancelled') toast('Backup saved');
  else ctx.commit((s) => { s.lastExportAt = before; }, { silent: true });
  ctx.rerender();
}

/** Also on the first screen: a new phone starts with the old one's data. */
export async function doImport() {
  const text = await pickFile();
  if (!text) return;
  const r = parseBackup(text);
  if (!r.ok) {
    toast('Couldn\'t restore: ' + r.errors.slice(0, 2).join('; '), { ms: 6000 });
    console.warn(r.errors);
    return;
  }
  const s = summarize(r.state);
  const before = store.get();
  const n = (x) => `${x} workout${x === 1 ? '' : 's'}`;
  const now = summarize(before).workouts;
  const newest = r.state.workouts.reduce((a, w) => (w.date > a ? w.date : a), '');
  const ok = !now || await confirmSheet('Replace everything on this phone?',
    `The backup has ${n(s.workouts)}${newest ? `, the last on ${fmtDate(newest, { year: true })}` : ''}. This phone has ${n(now)}${now > s.workouts ? `, so you'd lose ${now - s.workouts} or more` : ''}.`,
    { ok: 'Replace', danger: true });
  if (!ok) return;
  store.replace(r.state);
  toast(`Backup restored: ${n(s.workouts)}`, now ? { action: 'Undo', ms: 12000, onAction: () => { store.replace(before); toast('Back as it was'); } } : {});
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
  if ([...(st.routine?.sessions || []), ...st.mine].some((d) => d.profileId === id)) return true;
  return Object.values(st.plans).some((p) => openSessions(p, st.workouts).some((s) => s.profileId === id || s.usual?.profileId === id));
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
