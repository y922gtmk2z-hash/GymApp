// Flat body figure with worked muscles highlighted. Pure: returns SVG markup strings.
// Every shape is drawn for one half of the body and mirrored.

export const HALF = {
  base: [
    'M50 30C46.5 32 43 34.5 36 37C31.500 39 31 45 32 52C33 61 36.500 69 36.500 78C36.500 86 33.500 92 33 101L50 106Z', // torso
    'M34 38C26.500 38 22.500 44 21.800 52C21.200 62 19.800 69 19 77L25.800 78.500C28.500 70 31 62 32 51Z', // upper arm
    'M18.900 78C16.800 85 15 94 13.600 103L18.300 104C22 96 25 88 25.700 79.500Z', // forearm
    'M13.400 104.500C11.600 108 11.500 112 13 115C15.500 116.500 17.600 112 18.200 105.500Z', // hand
    'M33 102C30.800 114 32 129 35.500 143L45.500 143C47.500 130 49.600 118 49.600 106Z', // thigh
    'M35.300 144.500C33 153 34 164 37.600 181L43.400 181C45 169 46.800 155 45.600 144.500Z', // shin
    'M37.500 182L43.500 182L44.200 188.500L33.500 188.500C33.500 186 36 184 37.500 182Z', // foot
  ],
  front: {
    shoulders: ['M35 38.500C28.500 37.800 23.600 42 22.600 50C23.500 53 26 53.500 27.500 52C29.500 47.500 32 44 35.500 41.500Z'],
    chest: ['M49.300 42C45 39.800 39.500 39.800 36 42.800C33 46 32.600 51 35 54.500C38.500 58.500 45.500 58 49.300 54.800Z'],
    biceps: ['M24.600 55C22.800 60 21.900 66 21.800 71C22.500 75 26 75.500 27.300 72C29.300 66.500 30.900 60 30.800 53.500C29 52 26 52.500 24.600 55Z'],
    core: [
      'M49.300 60.500L44 61.200C43 62 43 66.500 43.600 67.600L49.300 67.600Z',
      'M49.300 69L43.800 69C43.200 70.500 43.300 75.500 43.800 76.600L49.300 76.600Z',
      'M49.300 78L43.800 78C43.200 84 44.500 92 49.300 97.500Z',
      'M41.600 60.800C38.800 59.800 36.800 60.500 36.600 62.500C38 68 38.600 76 38 84C38 88 39.500 91 42.600 93C41.600 84 41.300 72 41.600 60.800Z',
    ],
    quads: [
      'M35.300 107C33 117 33.800 130 37 139.500C39 141.500 40.500 140.500 40.700 138C41.800 127 41.300 114 39.500 104.500C38 103.500 36 104.500 35.300 107Z',
      'M41.300 105C43.200 115 43.500 128 42.300 139C43 141.500 45 141 45.600 138.500C47.300 129 48.600 118 48.300 109.500C46.500 107 43.500 105.500 41.300 105Z',
    ],
  },
  back: {
    shoulders: ['M35 38.500C28.500 37.800 23.600 42 22.600 50C23.500 53 26 53.500 27.500 52C29.500 47.500 32 44 35.500 41.500Z'],
    back: [
      'M49.300 32C47 35 42 37.300 37.500 39.500C41 42.500 46.500 49 49.300 60Z',
      'M36.300 42.500C33.500 47 33.300 54 35 60C36.500 66 38 71 38.300 76C42 76.500 46.500 79.500 49.300 84L49.300 63.500C46.500 53.500 41.500 46 36.300 42.500Z',
    ],
    triceps: ['M24.600 54.500C22.600 59 21.800 65 21.500 71C22.200 75.500 26 76 27.300 72.500C29.600 66.500 31.200 60 31.200 53.500C29.300 51.500 26 52 24.600 54.500Z'],
    glutes: ['M49.300 90C43.500 85.800 35.800 89.500 34.500 98C34.300 106 42.500 110.500 49.300 105.500Z'],
    hamstrings: [
      'M34.300 108.500C33 118 34 130 37 140C38.800 142 40.300 141 40.400 138.500C41.300 129 41.200 119 40.500 110.800C38 110.500 36 109.800 34.300 108.500Z',
      'M42 111C42.700 120 42.600 130 41.900 139C42.600 142 45 141.500 45.600 138.500C47.300 129 48.500 119 48.600 109C46.500 110.500 44.300 111 42 111Z',
    ],
    calves: [
      'M36.200 147.500C34 154 34.800 163 38 170C39.800 170.500 40.300 168 40.400 164C40.700 157 40.500 151 39.800 146C38.500 145.500 37 146 36.200 147.500Z',
      'M41.300 146C41.900 152 42 158 41.600 165C42 168 43.500 168 44.200 164.500C45.500 158 46 152 45 147.500C44 146 42.500 145.500 41.300 146Z',
    ],
  },
};

const HEAD = '<ellipse class="bm-b" cx="50" cy="14.500" rx="8.600" ry="10.500"/><path class="bm-b" d="M45 22h10v12h-10z"/>';
const p = (d, cls) => `<path class="${cls}" d="${d}"/>`;

/** One figure's inner markup. levels: {muscle: 0-3}; 3 = main, 1 = supporting. */
function figure(view, levels) {
  const half = HALF.base.map((d) => p(d, 'bm-b')).join('')
    + Object.entries(HALF[view]).map(([m, ds]) => ds.map((d) => p(d, `bm-m l${levels[m] || 0}`)).join('')).join('');
  return `${HEAD}<g>${half}</g><g transform="translate(100 0) scale(-1 1)">${half}</g>`;
}

export const VIEW_OF = { chest: 'front', shoulders: 'front', biceps: 'front', core: 'front', quads: 'front', back: 'back', triceps: 'back', glutes: 'back', hamstrings: 'back', calves: 'back' };
const CROP = { chest: 24, shoulders: 20, biceps: 26, triceps: 26, back: 24, core: 42, glutes: 66, quads: 88, hamstrings: 90, calves: 116 };

/** Muscle levels for one exercise: main muscle 3, supporting 1. */
export function exerciseLevels(ex) {
  const out = {};
  for (const m of ex?.secondary || []) out[m] = 1;
  if (ex?.primary) out[ex.primary] = 3;
  return out;
}

/** Combined levels for several exercises: trained directly 3, supporting only 1. */
export function combinedLevels(exs) {
  const out = {};
  for (const ex of exs) for (const [m, l] of Object.entries(exerciseLevels(ex))) out[m] = Math.max(out[m] || 0, l);
  return out;
}

/** Levels from sets done: a third of the target = 1, two thirds = 2, target met = 3. */
export function volumeLevels(sets, target = 8) {
  return Object.fromEntries(Object.entries(sets).map(([m, n]) => [m, n <= 0 ? 0 : Math.min(3, Math.max(1, Math.ceil((n / target) * 3)))]));
}

/** Square, zoomed-in icon for one exercise. */
export function exerciseSvg(ex) {
  const m = ex?.primary || 'core';
  const view = ex?.pattern === 'rear_delt' ? 'back' : VIEW_OF[m] || 'front';
  return `<svg viewBox="12 ${CROP[m] ?? 24} 76 76" aria-hidden="true" focusable="false">${figure(view, exerciseLevels(ex))}</svg>`;
}

/** Front and back figures side by side. */
export function bodySvg(levels) {
  return `<svg viewBox="4 0 192 192" aria-hidden="true" focusable="false">${figure('front', levels)}<g transform="translate(100 0)">${figure('back', levels)}</g></svg>`;
}
