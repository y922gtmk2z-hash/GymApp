// Static reference data. Pure, no DOM. Library is added in Phase 2.

export const MUSCLES = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'quads', 'hamstrings', 'glutes', 'calves', 'core'];
/** Only for those who want them: other lifts work these enough. No target, and never called missing, until they're picked for extra work. */
const OPTIONAL = ['forearms'];
/** What every plan should cover. */
export const MAIN_MUSCLES = MUSCLES.filter((m) => !OPTIONAL.includes(m));
/** Does a muscle need work every week? focus: {muscle: 'priority' | ...}, which is how an optional one is picked. */
export const needsWork = (m, focus) => !OPTIONAL.includes(m) || focus?.[m] === 'priority';

export const MUSCLE_LABEL = {
  chest: 'Chest', back: 'Back', shoulders: 'Shoulders', biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms',
  quads: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves', core: 'Core',
};

export const LEGS = ['quads', 'hamstrings', 'glutes', 'calves'];

/** Muscles as people say them: 'Legs' for most of the leg, 'Arms' for the arm muscles. In reading order. */
export function muscleGroups(muscles) {
  const has = new Set(muscles);
  const legs = LEGS.filter((m) => has.has(m));
  const out = ['chest', 'back', 'shoulders'].filter((m) => has.has(m)).map((m) => MUSCLE_LABEL[m]);
  if (has.has('biceps') && has.has('triceps')) out.push('Arms');
  else for (const m of ['biceps', 'triceps', 'forearms']) if (has.has(m)) out.push(MUSCLE_LABEL[m]);
  if (legs.length >= 3 || (has.has('quads') && has.has('hamstrings'))) out.push('Legs');
  else out.push(...legs.map((m) => MUSCLE_LABEL[m]));
  if (has.has('core')) out.push('Core');
  return out;
}

/** Plain name for a training day: 'Chest', 'Chest & legs', 'Upper body', 'Full body'. */
export function dayName(muscles) {
  const g = muscleGroups(muscles);
  if (!g.length) return 'Workout';
  const has = (...xs) => xs.every((x) => g.includes(x));
  if (has('Chest', 'Back', 'Shoulders', 'Legs')) return 'Full body';
  if (has('Chest', 'Back', 'Shoulders') && !g.some((x) => ['Legs', ...LEGS.map((m) => MUSCLE_LABEL[m])].includes(x))) return 'Upper body';
  if (g.length > 3) return `${g[0]}, ${g[1].toLowerCase()} & more`;
  const low = g.map((x, i) => (i ? x.toLowerCase() : x));
  return low.length > 1 ? `${low.slice(0, -1).join(', ')} & ${low[low.length - 1]}` : low[0];
}

export const STRENGTH_EQUIPMENT = ['barbell', 'rack', 'bench', 'dumbbell', 'cable', 'machine', 'pullup_bar', 'bodyweight', 'kettlebell', 'bands'];
export const CARDIO_EQUIPMENT = ['treadmill', 'bike', 'rower', 'elliptical', 'stair_machine', 'jump_rope', 'outdoors', 'pool'];
export const EQUIPMENT = [...STRENGTH_EQUIPMENT, ...CARDIO_EQUIPMENT];

export const EQUIPMENT_LABEL = {
  barbell: 'Barbell', rack: 'Rack', bench: 'Bench', dumbbell: 'Dumbbells', cable: 'Cable',
  machine: 'Machines', pullup_bar: 'Pull-up bar', bodyweight: 'Bodyweight', kettlebell: 'Kettlebell',
  bands: 'Bands', treadmill: 'Treadmill', bike: 'Bike', rower: 'Rower', elliptical: 'Elliptical',
  stair_machine: 'Stair machine', jump_rope: 'Jump rope', outdoors: 'Outdoors', pool: 'Pool',
};

export function defaultProfiles() {
  return [
    { id: 'gym', name: 'Gym', builtin: true, equipment: EQUIPMENT.filter((e) => e !== 'outdoors' && e !== 'pool'), weights: { dumbbellMaxKg: null, kettlebellMaxKg: null } },
    { id: 'home', name: 'Home', builtin: true, equipment: ['bodyweight', 'outdoors'], weights: { dumbbellMaxKg: null, kettlebellMaxKg: null } },
  ];
}

export const PATTERNS = ['h_push', 'v_push', 'h_pull', 'v_pull', 'squat', 'hinge', 'lunge', 'hip_ext', 'knee_flex', 'knee_ext',
  'elbow_flex', 'elbow_ext', 'lateral', 'rear_delt', 'fly', 'calf', 'core_flex', 'core_anti', 'hip_abd', 'wrist', 'grip', 'shrug'];

const BY_MUSCLE = {
  chest: ['h_push', 'fly'], back: ['h_pull', 'v_pull'], shoulders: ['v_push', 'lateral'], triceps: ['h_push', 'elbow_ext'], biceps: ['elbow_flex', 'elbow_flex'],
  quads: ['squat', 'knee_ext'], hamstrings: ['hinge', 'knee_flex'], glutes: ['hip_ext', 'hip_ext'], calves: ['calf', 'calf'], core: ['core_flex', 'core_flex'], forearms: ['wrist', 'wrist'],
};
const BY_NAME = [
  ['back', /shrug/i, 'shrug'], ['forearms', /hold|hang|carry|walk/i, 'grip'], ['back', /pull-?\s?up|chin-?\s?up|pull-?\s?down/i, 'v_pull'], ['shoulders', /rear|reverse|face pull|pull-?\s?apart/i, 'rear_delt'], ['quads', /lunge|split|step-?\s?up/i, 'lunge'],
  ['glutes', /swing|deadlift/i, 'hinge'], ['glutes', /abduct|lateral|side|clam/i, 'hip_abd'], ['core', /plank|press|bug|side|carry|hold/i, 'core_anti'], ['triceps', /dip/i, 'elbow_ext'],
];

/** The movement of a person's own exercise, worked out so nobody has to know the term. It only steers variety and swaps. */
export function guessPattern({ name = '', primary, type }) {
  return BY_NAME.find(([m, re]) => m === primary && re.test(name))?.[2] || BY_MUSCLE[primary]?.[type === 'compound' ? 0 : 1] || 'core_flex';
}

/** A set in its own right. A warm-up isn't one, and a drop set (`drop`) is part of the set before it: more reps at a lighter weight, without a rest. */
export const isMain = (s) => !s.warmup && !s.drop;

const X = (id, name, primary, secondary, equip, type, pattern, alternatives = []) =>
  ({ id, name, primary, secondary, equip, type, pattern, alternatives });
/** Held for time. Their `reps`, everywhere they're stored, are seconds. */
const TIMED = ['plank', 'side_plank', 'wall_sit', 'hollow_hold', 'farmer_hold', 'dead_hang'];
/** What a set of an exercise counts towards: a whole one for the muscle it's for, half for each that helps. {muscle: 1 | 0.5} */
export const setShares = (ex) => (ex ? { ...Object.fromEntries((ex.secondary || []).map((m) => [m, 0.5])), [ex.primary]: 1 } : {});
export const isTimed = (exId) => TIMED.includes(exId);
/** Was this finished exercise logged in seconds? Holds used to be logged as reps, but nobody does 20 planks: that was seconds. */
export const inSeconds = (e) => isTimed(e.exId) && (!!e.timed || (e.sets || []).some((s) => s.reps >= 20));

const C = 'compound', I = 'isolation';
const BW = [['bodyweight']];
/** Done with your own weight, whatever holds you up. */
const own = (x) => ({ ...x, load: 'bodyweight' });
/** Kit plenty of gyms don't have, or a move that's hard to start with. It can always be found, but is never suggested until it's been done. */
const seldom = (x) => ({ ...x, seldom: true });
/** For when there's no equipment: never suggested where the same muscle could be trained with a weight. */
const noKit = (x) => ({ ...x, noKit: true });
/** A machine that takes some of your weight: the number is the help, so it goes down as you get stronger. */
const ASSISTED = ['assisted_pullup'];
export const isAssisted = (exId) => ASSISTED.includes(exId);

/** Done with a straight bar or an EZ bar (the zigzag one), which weighs far less. The weight is the total either way. */
const EITHER_BAR = ['curl_bb', 'skull_bb', 'preacher_curl', 'reverse_curl', 'wrist_curl'];
export const eitherBar = (exId) => EITHER_BAR.includes(exId);

const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Done with a dumbbell or a kettlebell, whichever's there. */
export const eitherBell = (ex) => ['dumbbell', 'kettlebell'].every((t) => ex?.equip?.some((alt) => alt.includes(t)));

/** Ones with what was typed in their own name go above ones known by another. */
export const nameFirst = (q) => (a, b) => { const [w] = plain(q).split(' ').map(one); const has = (e) => ` ${plain(e.name)}`.includes(` ${w}`); return has(b) - has(a); };
/** What people call things: [what the name here has, other words for it]. */
const ALSO = [['push up', 'press up pressup'], ['pull up', 'chin up'], ['romanian deadlift', 'rdl stiff leg'], ['shoulder press', 'overhead military ohp'], ['overhead barbell press', 'military ohp shoulder'],
  ['raise', 'raises'], ['skull crusher', 'triceps extension'], ['pushdown', 'push down pressdown'], ['pulldown', 'pull down'], ['fly', 'flye flies'], ['split squat', 'lunge'], ['dips', 'dip'], ['bench press', 'chest press'],
  ['back extension', 'hyperextension'], ['kickback', 'glute'], ['hanging leg raise', 'knee raise abs'], ['farmer', 'carry walk'], ['crunch', 'sit up'], ['kettlebell', 'kettle bell kb'], ['dumbbell', 'dumb bell db'], ['barbell', 'bb']];
const PLACES = { back: 'lats', core: 'abs stomach', glutes: 'bum legs', quads: 'legs thighs', hamstrings: 'hams legs', calves: 'legs', shoulders: 'delts', chest: 'pecs' };
const one = (w) => (w === 'ups' ? 'up' : w.length > 3 && !w.endsWith('ss') ? w.replace(/(ches|shes)$/, (x) => x.slice(0, -2)).replace(/s$/, '') : w);
/**
 * Is this what someone's searching for? Every word has to be there, in any order, by whatever name they know it: 'squats', 'press ups', 'rdl', or the
 * muscle it's for. An exercise for either bar, or a dumbbell or a kettlebell, is found by the name of both.
 */
export function matchesSearch(ex, q) {
  const name = plain(ex.name);
  const muscle = MUSCLE_LABEL[ex.primary] || '';
  const words = `${name} ${ALSO.filter(([has]) => name.includes(has)).map(([, x]) => x).join(' ')} ${plain(muscle)} ${PLACES[ex.primary] || ''}${eitherBar(ex.id) ? ' barbell ez bar zigzag zig zag curved' : ''}${eitherBell(ex) ? ' dumbbell kettlebell' : ''}`.split(' ');
  // 'pushup' as well as 'push up'.
  const all = [...words, ...words.map(one), ...words.slice(1).map((w, i) => words[i] + w)];
  const has = (w) => all.some((x) => x.startsWith(w) || x.startsWith(one(w)));
  return plain(q).split(' ').every(has);
}

/** Built-in exercise library. Order within each muscle is preference order. */
export const LIBRARY = [
  // Chest
  X('bench_bb', 'Barbell bench press', 'chest', ['triceps', 'shoulders'], [['barbell', 'bench', 'rack']], C, 'h_push', ['bench_db', 'chest_press_m']),
  X('incline_bb', 'Incline barbell bench press', 'chest', ['shoulders', 'triceps'], [['barbell', 'bench', 'rack']], C, 'h_push', ['incline_db']),
  X('bench_db', 'Dumbbell bench press', 'chest', ['triceps', 'shoulders'], [['dumbbell', 'bench']], C, 'h_push', ['bench_bb', 'pushup']),
  X('incline_db', 'Incline dumbbell press', 'chest', ['shoulders', 'triceps'], [['dumbbell', 'bench']], C, 'h_push', ['incline_bb']),
  X('chest_press_m', 'Machine chest press', 'chest', ['triceps', 'shoulders'], [['machine']], C, 'h_push', ['bench_db']),
  X('pushup', 'Push-up', 'chest', ['triceps', 'shoulders', 'core'], BW, C, 'h_push', ['deficit_pushup', 'bench_db']),
  X('deficit_pushup', 'Deficit push-up', 'chest', ['triceps', 'shoulders'], BW, C, 'h_push', ['pushup']),
  X('cable_fly', 'Cable fly', 'chest', [], [['cable']], I, 'fly', ['db_fly', 'pec_deck']),
  X('db_fly', 'Dumbbell fly', 'chest', [], [['dumbbell', 'bench']], I, 'fly', ['cable_fly']),
  X('pec_deck', 'Pec deck', 'chest', [], [['machine']], I, 'fly', ['cable_fly']),
  seldom(X('smith_bench', 'Smith machine bench press', 'chest', ['triceps', 'shoulders'], [['machine', 'bench']], C, 'h_push', ['bench_bb', 'chest_press_m'])),
  noKit(X('incline_pushup', 'Hands-raised push-up', 'chest', ['triceps', 'shoulders'], BW, C, 'h_push', ['pushup'])),
  X('decline_pushup', 'Feet-raised push-up', 'chest', ['shoulders', 'triceps'], BW, C, 'h_push', ['pushup', 'deficit_pushup']),
  X('floor_press', 'Floor press', 'chest', ['triceps', 'shoulders'], [['dumbbell'], ['kettlebell']], C, 'h_push', ['bench_db', 'pushup']),
  // Back
  X('pullup', 'Pull-up', 'back', ['biceps'], [['pullup_bar']], C, 'v_pull', ['lat_pulldown', 'chinup']),
  X('row_bb', 'Barbell row', 'back', ['biceps', 'hamstrings'], [['barbell']], C, 'h_pull', ['row_db', 'cable_row']),
  X('chinup', 'Chin-up', 'back', ['biceps'], [['pullup_bar']], C, 'v_pull', ['pullup', 'lat_pulldown']),
  X('lat_pulldown', 'Lat pulldown', 'back', ['biceps'], [['cable'], ['machine']], C, 'v_pull', ['pullup']),
  X('cs_row_db', 'Chest-supported dumbbell row', 'back', ['biceps', 'shoulders'], [['dumbbell', 'bench']], C, 'h_pull', ['row_db']),
  X('row_db', 'One-arm row', 'back', ['biceps'], [['dumbbell'], ['kettlebell']], C, 'h_pull', ['cs_row_db', 'row_bb']),
  X('cable_row', 'Seated cable row', 'back', ['biceps'], [['cable']], C, 'h_pull', ['machine_row']),
  X('machine_row', 'Machine row', 'back', ['biceps'], [['machine']], C, 'h_pull', ['cable_row']),
  { ...X('inverted_row', 'Inverted row', 'back', ['biceps', 'core'], [['rack', 'barbell']], C, 'h_pull', ['row_db']), load: 'bodyweight' }, // the bar only holds you up
  X('straight_arm_pd', 'Straight-arm pulldown', 'back', [], [['cable']], I, 'v_pull', ['lat_pulldown']),
  X('band_row', 'Band row', 'back', ['biceps'], [['bands']], C, 'h_pull', ['row_db']),
  { ...X('assisted_pullup', 'Assisted pull-up', 'back', ['biceps'], [['machine']], C, 'v_pull', ['lat_pulldown', 'pullup']), load: 'assisted' },
  X('pulldown_close', 'Close-grip pulldown', 'back', ['biceps'], [['cable'], ['machine']], C, 'v_pull', ['lat_pulldown']),
  seldom(X('tbar_row', 'T-bar row', 'back', ['biceps', 'hamstrings'], [['machine']], C, 'h_pull', ['row_bb', 'machine_row'])),
  X('row_ub', 'Underhand row', 'back', ['biceps', 'hamstrings'], [['barbell']], C, 'h_pull', ['row_bb', 'cable_row']),
  seldom(X('shrug_bb', 'Shrug', 'back', [], [['barbell']], I, 'shrug')),
  noKit(X('backpack_row', 'Backpack row', 'back', ['biceps'], BW, C, 'h_pull', ['row_db'])),
  noKit(X('prone_raise', 'Face-down arm raise', 'back', ['shoulders'], BW, I, 'h_pull', ['band_row'])),
  // Shoulders
  X('ohp_bb', 'Overhead barbell press', 'shoulders', ['triceps', 'core'], [['barbell', 'rack']], C, 'v_push', ['ohp_db']),
  X('ohp_db', 'Seated dumbbell shoulder press', 'shoulders', ['triceps'], [['dumbbell', 'bench'], ['dumbbell']], C, 'v_push', ['ohp_bb', 'shoulder_press_m']),
  X('shoulder_press_m', 'Machine shoulder press', 'shoulders', ['triceps'], [['machine']], C, 'v_push', ['ohp_db']),
  X('arnold_press', 'Arnold press', 'shoulders', ['triceps'], [['dumbbell']], C, 'v_push', ['ohp_db']),
  X('pike_pushup', 'Pike push-up', 'shoulders', ['triceps'], BW, C, 'v_push', ['ohp_db']),
  X('lat_raise_db', 'Dumbbell lateral raise', 'shoulders', [], [['dumbbell']], I, 'lateral', ['lat_raise_cable']),
  X('lat_raise_cable', 'Cable lateral raise', 'shoulders', [], [['cable']], I, 'lateral', ['lat_raise_db']),
  X('face_pull', 'Face pull', 'shoulders', ['back'], [['cable'], ['bands']], I, 'rear_delt', ['rear_delt_fly']),
  X('rear_delt_fly', 'Rear-delt dumbbell fly', 'shoulders', ['back'], [['dumbbell']], I, 'rear_delt', ['face_pull']),
  X('band_pull_apart', 'Band pull-apart', 'shoulders', ['back'], [['bands']], I, 'rear_delt', ['face_pull']),
  seldom(X('lat_raise_m', 'Machine lateral raise', 'shoulders', [], [['machine']], I, 'lateral', ['lat_raise_db'])),
  X('rear_delt_m', 'Reverse pec deck', 'shoulders', ['back'], [['machine']], I, 'rear_delt', ['face_pull', 'rear_delt_fly']),
  seldom(X('pike_pushup_up', 'Feet-raised pike push-up', 'shoulders', ['triceps'], BW, C, 'v_push', ['pike_pushup'])),
  X('kb_press', 'Kettlebell press', 'shoulders', ['triceps', 'core'], [['kettlebell']], C, 'v_push', ['ohp_db', 'arnold_press']),
  X('kb_clean_press', 'Kettlebell clean and press', 'shoulders', ['triceps', 'glutes', 'core'], [['kettlebell']], C, 'v_push', ['kb_press', 'ohp_db']),
  // Biceps
  X('curl_bb', 'Bar curl', 'biceps', [], [['barbell']], I, 'elbow_flex', ['curl_db']),
  X('curl_db', 'Dumbbell curl', 'biceps', [], [['dumbbell']], I, 'elbow_flex', ['curl_bb', 'hammer_curl']),
  X('incline_curl', 'Incline dumbbell curl', 'biceps', [], [['dumbbell', 'bench']], I, 'elbow_flex', ['curl_db']),
  X('hammer_curl', 'Hammer curl', 'biceps', [], [['dumbbell'], ['kettlebell']], I, 'elbow_flex', ['curl_db']),
  X('cable_curl', 'Cable curl', 'biceps', [], [['cable']], I, 'elbow_flex', ['curl_db']),
  X('preacher_m', 'Machine preacher curl', 'biceps', [], [['machine']], I, 'elbow_flex', ['curl_db']),
  X('band_curl', 'Band curl', 'biceps', [], [['bands']], I, 'elbow_flex', ['curl_db']),
  X('rope_curl', 'Rope hammer curl', 'biceps', [], [['cable']], I, 'elbow_flex', ['hammer_curl']),
  X('preacher_curl', 'Preacher curl', 'biceps', [], [['barbell', 'bench']], I, 'elbow_flex', ['curl_bb', 'preacher_m']),
  X('reverse_curl', 'Reverse curl', 'biceps', ['forearms'], [['barbell']], I, 'elbow_flex', ['hammer_curl', 'curl_bb']),
  noKit(X('backpack_curl', 'Backpack curl', 'biceps', [], BW, I, 'elbow_flex', ['curl_db'])),
  // Triceps
  X('cgbp', 'Close-grip bench press', 'triceps', ['chest', 'shoulders'], [['barbell', 'bench', 'rack']], C, 'h_push', ['bench_dip']),
  X('bench_dip', 'Bench dip', 'triceps', ['chest', 'shoulders'], [['bench'], ['bodyweight']], C, 'elbow_ext', ['diamond_pushup']),
  X('skull_bb', 'Skull crusher', 'triceps', [], [['barbell', 'bench']], I, 'elbow_ext', ['oh_ext_db']),
  X('oh_ext_db', 'Overhead extension', 'triceps', [], [['dumbbell'], ['kettlebell']], I, 'elbow_ext', ['oh_ext_cable']),
  X('pushdown', 'Cable pushdown', 'triceps', [], [['cable']], I, 'elbow_ext', ['band_pushdown']),
  X('oh_ext_cable', 'Overhead cable extension', 'triceps', [], [['cable']], I, 'elbow_ext', ['oh_ext_db']),
  X('diamond_pushup', 'Diamond push-up', 'triceps', ['chest'], BW, C, 'h_push', ['bench_dip']),
  X('band_pushdown', 'Band pushdown', 'triceps', [], [['bands']], I, 'elbow_ext', ['pushdown']),
  seldom(own(X('dips', 'Dips', 'triceps', ['chest', 'shoulders'], [['machine']], C, 'elbow_ext', ['bench_dip', 'cgbp']))),
  // Forearms
  X('wrist_curl', 'Wrist curl', 'forearms', [], [['barbell', 'bench']], I, 'wrist', ['reverse_wrist_curl']),
  X('reverse_wrist_curl', 'Reverse wrist curl', 'forearms', [], [['dumbbell']], I, 'wrist', ['wrist_curl']),
  X('farmer_hold', 'Farmer\'s hold', 'forearms', ['back'], [['dumbbell'], ['kettlebell']], I, 'grip', ['dead_hang']),
  X('dead_hang', 'Dead hang', 'forearms', ['back'], [['pullup_bar']], I, 'grip', ['farmer_hold']),
  noKit(X('backpack_wrist_curl', 'Backpack wrist curl', 'forearms', [], BW, I, 'wrist', ['wrist_curl'])),
  // Quads
  X('squat_bb', 'Back squat', 'quads', ['glutes', 'hamstrings', 'core'], [['barbell', 'rack']], C, 'squat', ['front_squat', 'leg_press']),
  X('front_squat', 'Front squat', 'quads', ['glutes', 'core'], [['barbell', 'rack']], C, 'squat', ['squat_bb', 'goblet_squat']),
  X('hack_squat', 'Hack squat', 'quads', ['glutes'], [['machine']], C, 'squat', ['leg_press']),
  X('leg_press', 'Leg press', 'quads', ['glutes'], [['machine']], C, 'squat', ['hack_squat', 'squat_bb']),
  X('goblet_squat', 'Goblet squat', 'quads', ['glutes', 'core'], [['dumbbell'], ['kettlebell']], C, 'squat', ['split_squat_db']),
  X('split_squat_db', 'Bulgarian split squat', 'quads', ['glutes'], [['dumbbell', 'bench'], ['kettlebell', 'bench'], ['bodyweight', 'bench']], C, 'lunge', ['lunge_db']),
  X('lunge_db', 'Walking lunge', 'quads', ['glutes'], [['dumbbell'], ['kettlebell']], C, 'lunge', ['split_squat_db']),
  X('lunge_bb', 'Barbell lunge', 'quads', ['glutes'], [['barbell', 'rack']], C, 'lunge', ['lunge_db', 'split_squat_db']),
  X('step_up', 'Step-up', 'quads', ['glutes'], [['bench', 'dumbbell'], ['bench', 'kettlebell'], ['bench', 'bodyweight']], C, 'lunge', ['lunge_db']),
  X('leg_ext', 'Leg extension', 'quads', [], [['machine']], I, 'knee_ext', ['split_squat_bw']),
  noKit(X('squat_bw', 'Bodyweight squat', 'quads', ['glutes'], BW, C, 'squat', ['goblet_squat', 'split_squat_bw'])),
  X('split_squat_bw', 'Bodyweight split squat', 'quads', ['glutes'], BW, C, 'lunge', ['goblet_squat']),
  seldom(X('smith_squat', 'Smith machine squat', 'quads', ['glutes'], [['machine']], C, 'squat', ['squat_bb', 'hack_squat'])),
  noKit(X('lunge_rev_bw', 'Reverse lunge', 'quads', ['glutes'], BW, C, 'lunge', ['split_squat_bw', 'lunge_db'])),
  noKit(X('wall_sit', 'Wall sit', 'quads', ['glutes'], BW, I, 'squat', ['squat_bw'])),
  // Hamstrings
  X('deadlift', 'Deadlift', 'hamstrings', ['glutes', 'back', 'core'], [['barbell']], C, 'hinge', ['rdl_bb']),
  X('rdl_bb', 'Romanian deadlift', 'hamstrings', ['glutes', 'back'], [['barbell']], C, 'hinge', ['rdl_db']),
  X('rdl_db', 'Dumbbell Romanian deadlift', 'hamstrings', ['glutes', 'back'], [['dumbbell']], C, 'hinge', ['rdl_bb']),
  X('sl_rdl_db', 'Single-leg Romanian deadlift', 'hamstrings', ['glutes'], [['dumbbell'], ['kettlebell']], C, 'hinge', ['rdl_db']),
  X('good_morning', 'Good morning', 'hamstrings', ['glutes', 'back'], [['barbell', 'rack']], C, 'hinge', ['rdl_bb']),
  X('lying_leg_curl', 'Lying leg curl', 'hamstrings', [], [['machine']], I, 'knee_flex', ['seated_leg_curl']),
  X('seated_leg_curl', 'Seated leg curl', 'hamstrings', [], [['machine']], I, 'knee_flex', ['lying_leg_curl']),
  noKit(X('hinge_sl_bw', 'Single-leg hip hinge', 'hamstrings', ['glutes'], BW, C, 'hinge', ['sl_rdl_db'])),
  noKit(X('slide_curl', 'Sliding leg curl', 'hamstrings', ['glutes'], BW, I, 'knee_flex', ['nordic_curl', 'lying_leg_curl'])),
  X('nordic_curl', 'Nordic curl', 'hamstrings', [], BW, I, 'knee_flex', ['lying_leg_curl']),
  X('band_leg_curl', 'Band leg curl', 'hamstrings', [], [['bands']], I, 'knee_flex', ['nordic_curl']),
  seldom(X('trap_bar_dl', 'Trap bar deadlift', 'hamstrings', ['quads', 'glutes', 'back'], [['barbell']], C, 'hinge', ['deadlift'])),
  own(X('back_ext', 'Back extension', 'hamstrings', ['glutes', 'back'], [['machine']], I, 'hinge', ['rdl_db'])),
  X('kb_deadlift', 'Kettlebell deadlift', 'hamstrings', ['glutes', 'back'], [['kettlebell']], C, 'hinge', ['rdl_db']),
  X('kb_clean', 'Kettlebell clean', 'hamstrings', ['glutes', 'back', 'shoulders'], [['kettlebell']], C, 'hinge', ['kb_deadlift']),
  // Glutes
  X('hip_thrust_bb', 'Barbell hip thrust', 'glutes', ['hamstrings'], [['barbell', 'bench']], C, 'hip_ext', ['hip_thrust_db']),
  X('hip_thrust_db', 'Dumbbell hip thrust', 'glutes', ['hamstrings'], [['dumbbell', 'bench']], C, 'hip_ext', ['hip_thrust_bb', 'glute_bridge']),
  X('kb_swing', 'Kettlebell swing', 'glutes', ['hamstrings', 'core'], [['kettlebell'], ['dumbbell']], C, 'hinge', ['hip_thrust_db']),
  X('sumo_dl', 'Sumo deadlift', 'glutes', ['quads', 'hamstrings', 'back'], [['barbell']], C, 'hinge', ['hip_thrust_bb']),
  X('glute_bridge', 'Glute bridge', 'glutes', ['hamstrings'], BW, I, 'hip_ext', ['hip_thrust_db']),
  X('sl_glute_bridge', 'Single-leg glute bridge', 'glutes', ['hamstrings'], BW, I, 'hip_ext', ['glute_bridge']),
  X('cable_kickback', 'Cable kickback', 'glutes', [], [['cable']], I, 'hip_ext', ['glute_bridge']),
  X('hip_abd_m', 'Hip abduction machine', 'glutes', [], [['machine']], I, 'hip_abd', ['band_walk']),
  X('band_walk', 'Band lateral walk', 'glutes', [], [['bands']], I, 'hip_abd', ['hip_abd_m']),
  seldom(X('hip_thrust_m', 'Machine hip thrust', 'glutes', ['hamstrings'], [['machine']], C, 'hip_ext', ['hip_thrust_bb'])),
  noKit(X('side_leg_raise', 'Side-lying leg raise', 'glutes', [], BW, I, 'hip_abd', ['band_walk', 'hip_abd_m'])),
  // Calves
  X('calf_standing_m', 'Standing calf raise', 'calves', [], [['machine']], I, 'calf', ['calf_sl_db']),
  X('calf_seated', 'Seated calf raise', 'calves', [], [['machine']], I, 'calf', ['calf_standing_m']),
  X('calf_leg_press', 'Leg press calf raise', 'calves', [], [['machine']], I, 'calf', ['calf_standing_m']),
  X('calf_sl_db', 'Single-leg dumbbell calf raise', 'calves', [], [['dumbbell']], I, 'calf', ['calf_bw']),
  X('calf_bw', 'Bodyweight calf raise', 'calves', [], BW, I, 'calf', ['calf_sl_db']),
  noKit(X('calf_sl_bw', 'Single-leg calf raise', 'calves', [], BW, I, 'calf', ['calf_bw', 'calf_sl_db'])),
  // Core
  X('hanging_leg_raise', 'Hanging leg raise', 'core', [], [['pullup_bar']], I, 'core_flex', ['reverse_crunch']),
  X('cable_crunch', 'Cable crunch', 'core', [], [['cable']], I, 'core_flex', ['crunch']),
  X('pallof', 'Pallof press', 'core', [], [['cable'], ['bands']], I, 'core_anti', ['plank']),
  X('plank', 'Plank', 'core', [], BW, I, 'core_anti', ['dead_bug']),
  X('side_plank', 'Side plank', 'core', [], BW, I, 'core_anti', ['plank']),
  X('dead_bug', 'Dead bug', 'core', [], BW, I, 'core_anti', ['plank']),
  X('reverse_crunch', 'Reverse crunch', 'core', [], BW, I, 'core_flex', ['hanging_leg_raise']),
  X('crunch', 'Crunch', 'core', [], BW, I, 'core_flex', ['cable_crunch']),
  X('side_bend_db', 'Side bend', 'core', [], [['dumbbell'], ['kettlebell']], I, 'core_anti', ['side_plank']),
  X('woodchop', 'Cable woodchop', 'core', ['shoulders'], [['cable']], I, 'core_anti', ['pallof']),
  X('bird_dog', 'Bird dog', 'core', ['glutes', 'back'], BW, I, 'core_anti', ['dead_bug']),
  X('hollow_hold', 'Hollow hold', 'core', [], BW, I, 'core_anti', ['plank', 'dead_bug']),
  seldom(X('turkish_getup', 'Turkish get-up', 'core', ['shoulders', 'glutes'], [['kettlebell'], ['dumbbell']], C, 'core_anti', ['side_plank'])),
];

const A = (id, name, equip, impact, intensities) => ({ id, name, equip, impact, intensities });
/** Cardio activities, low impact first (preference order). */
export const ACTIVITIES = [
  A('walk', 'Brisk walk', [['outdoors'], ['treadmill']], 'low', ['steady']),
  A('incline_walk', 'Incline treadmill walk', [['treadmill']], 'low', ['steady', 'intervals']),
  A('bike', 'Bike', [['bike']], 'low', ['steady', 'intervals']),
  A('rower', 'Rower', [['rower']], 'low', ['steady', 'intervals']),
  A('elliptical', 'Elliptical', [['elliptical']], 'low', ['steady', 'intervals']),
  A('hike', 'Hike', [['outdoors']], 'low', ['steady']),
  A('swim', 'Swim', [['pool']], 'low', ['steady']),
  A('stairs', 'Stair climber', [['stair_machine']], 'low', ['steady']),
  A('kb_circuit', 'Kettlebell circuit', [['kettlebell']], 'high', ['intervals']),
  A('bw_circuit', 'Bodyweight circuit', [['bodyweight']], 'high', ['intervals']),
  A('jump_rope', 'Jump rope', [['jump_rope']], 'high', ['steady', 'intervals']),
  A('run', 'Run', [['outdoors'], ['treadmill']], 'high', ['steady', 'intervals']),
];

export function allExercises(custom = []) {
  return [...LIBRARY, ...custom.filter((c) => !c.deleted)];
}
export function allActivities(custom = []) {
  return [...ACTIVITIES, ...custom.filter((c) => !c.deleted)];
}
/** Lookup including deleted customs (history must still resolve names). */
export function findExercise(id, custom = []) {
  return LIBRARY.find((e) => e.id === id) || custom.find((e) => e.id === id) || null;
}
export function findActivity(id, custom = []) {
  return ACTIVITIES.find((e) => e.id === id) || custom.find((e) => e.id === id) || null;
}
