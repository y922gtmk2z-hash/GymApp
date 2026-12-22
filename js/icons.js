// Line icons on a 24 px grid. Pure: returns SVG markup strings.
const P = {
  home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  plan: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M8.500 3v4M15.500 3v4M8 14h3M8 17h6"/>',
  progress: '<path d="M4 19V5M4 19h16M8 15l4-4 3 2 5-6"/>',
  more: '<circle cx="6" cy="12" r="1.300"/><circle cx="12" cy="12" r="1.300"/><circle cx="18" cy="12" r="1.300"/>',
  play: '<path d="M8 5.500v13l10.500-6.500z" fill="currentColor"/>',
  bolt: '<path d="M13 3L5.500 13.500H11L10 21l8-11h-5.500z"/>',
  flame: '<path d="M12 3c.5 3.500 5.500 5.500 5.500 11a5.500 5.500 0 0 1-11 0c0-2.500 1.500-4 2.500-5 .3 1.500 1 2.300 2 2.500C11.500 8.500 10.500 6 12 3z"/>',
  medal: '<circle cx="12" cy="15" r="5.500"/><path d="M9 10L6.500 3.500h4L12 7l1.500-3.500h4L15 10M12 12.800l.8 1.500 1.700.2-1.200 1.200.3 1.700-1.600-.8-1.600.8.3-1.700-1.200-1.200 1.700-.2z"/>',
  trophy: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4.500c0 3 1.500 4.500 3.700 4.800M16 6h3.500c0 3-1.500 4.500-3.700 4.800M12 14v3M8.500 20h7M10 17h4v3h-4z"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  swap: '<path d="M4 8h14l-3.500-3.500M20 16H6l3.500 3.500"/>',
  timer: '<circle cx="12" cy="13.500" r="7"/><path d="M12 13.500V9.500M10 3h4M12 3v3.500M18 7l1.500-1.500"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7.500"/>',
  shield: '<path d="M12 3.500l7 2.500v5.500c0 4.500-3 7.500-7 9-4-1.500-7-4.500-7-9V6z"/>',
  shuffle: '<path d="M4 7h3.500c4 0 5 10 9 10H20M4 17h3.500c1.500 0 2.500-1.300 3.300-3M13 9.500c.8-1.500 1.800-2.500 3.500-2.500H20M17.500 4.500L20 7l-2.500 2.500M17.500 14.500L20 17l-2.500 2.500"/>',
  edit: '<path d="M5 19l1-4L16 5l3 3L9 18z"/>',
  heart: '<path d="M12 20C5 15.500 3.500 12 3.500 9a4.300 4.300 0 0 1 8.500-1.500A4.300 4.300 0 0 1 20.500 9c0 3-1.500 6.500-8.500 11zM6.500 12h3l1.500-2.500 2 4.500 1.500-2h3"/>',
  // Cardio activities
  walk: '<circle cx="13" cy="4.500" r="1.800"/><path d="M12.500 8l-1 6 3 2.500 1 4.500M11.500 14L8.500 21M12.500 8L9 10l-1 3.500M12.500 8l2.500 3.500 3 1"/>',
  incline_walk: '<circle cx="12" cy="3.800" r="1.700"/><path d="M11.500 7l-1 5 3 2 .5 3M10.500 12L7.500 18M11.500 7l2.500 3 2.500.5M11.500 7L8 9v3M3 21l18-5"/>',
  run: '<circle cx="15" cy="4.500" r="1.800"/><path d="M6.500 9.500L10 7.500l3.500 1-2.500 5 3.500 2.500-1.500 5M11 13.500L9 17H4.500M13.500 8.500l2.500 3h3"/>',
  bike: '<circle cx="6" cy="16" r="3.700"/><circle cx="18" cy="16" r="3.700"/><path d="M6 16l3.500-7h6L18 16M9.500 9L13 16h-2M8 7h3M15.500 9L15 6h2.500"/>',
  rower: '<circle cx="9" cy="6" r="1.800"/><path d="M8.500 9l1.500 5.500h5l3 2.500M9 10.500l5 .5 6-3M4 19h16M8 14.500h3"/>',
  elliptical: '<circle cx="12" cy="4" r="1.700"/><path d="M12 7v6l3 3v3M12 13l-3 3v3M12 8.500l4 2M12 8.500l-4 2M6 6v14M18 6v14M5 20h14"/>',
  hike: '<circle cx="10" cy="4.500" r="1.800"/><path d="M9.500 8l-.5 6 3 2.500.5 4.500M9 14l-2.500 7M9.500 8l3 3.500h3.500M17 9v12M8.500 7.500L6 9l.5 4"/>',
  swim: '<circle cx="17" cy="8" r="1.800"/><path d="M5 12l6-4.500 4.500 5M3 16c1.500 0 1.500 1 3 1s1.500-1 3-1 1.500 1 3 1 1.500-1 3-1 1.500 1 3 1 1.500-1 3-1M3 20c1.500 0 1.500 1 3 1s1.500-1 3-1 1.500 1 3 1 1.500-1 3-1 1.500 1 3 1 1.500-1 3-1"/>',
  stairs: '<path d="M3 20h4.500v-4H12v-4h4.500V8H21M4 11l6-6M10 5H6.500M10 5v3.500"/>',
  kb_circuit: '<path d="M8.500 10C7 7 8 4 12 4s5 3 3.500 6M12 8.500a6 6 0 0 1 4 10.500H8a6 6 0 0 1 4-10.500z"/>',
  bw_circuit: '<circle cx="12" cy="4" r="1.700"/><path d="M12 7v7M12 8.500L6 4.500M12 8.500l6-4M12 14l-4.500 6.500M12 14l4.500 6.500"/>',
  jump_rope: '<circle cx="12" cy="5" r="1.700"/><path d="M12 8v6l-1.500 4M12 14l1.500 4M12 9.500l-4 2.500M12 9.500l4 2.500M8 12C2.500 14 4 21.500 12 21.500S21.500 14 16 12"/>',
};

export const ICON_NAMES = Object.keys(P);

export function iconSvg(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.900" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[name] || P.heart}</svg>`;
}
