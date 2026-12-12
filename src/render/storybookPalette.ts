/**
 * Shared Storybook Botanical Ligne Claire color & ink tokens.
 * Calibrated directly to the warm sunlit watercolor-ink palette:
 * fine warm-sepia ink, sunlit meadow-lime lawns, cream-white painted wood,
 * dusty barn crimson, weathered cedar shingles, riverstone cobbles, and clear aqua water.
 */

export const STORYBOOK_INK_PRIMARY = '#403226';
export const STORYBOOK_INK_DARK = '#33261c';
export const STORYBOOK_INK_SOFT = 'rgba(64, 50, 38, 0.52)';
export const STORYBOOK_INK_DETAIL = 'rgba(64, 50, 38, 0.28)';

export const STORYBOOK_SHADOW_GRASS = 'rgba(54, 64, 34, 0.22)';
export const STORYBOOK_SHADOW_NEUTRAL = 'rgba(44, 34, 24, 0.20)';

export const STORYBOOK_MATERIALS = {
  /** Warm cream-white painted timber (replaces harsh #ffffff on fences, rails & trim) */
  creamWoodHi: '#f7f2e4',
  creamWoodBase: '#f0ead9',
  creamWoodShadow: '#ddd4be',
  creamWoodDeep: '#c7bca3',

  /** Dusty storybook barn crimson */
  barnRedHi: '#bd4e44',
  barnRedBase: '#a93c33',
  barnRedShadow: '#8c2f27',
  barnRedDeep: '#6e231d',

  /** Weathered cedar roof shingles */
  shingleHi: '#b89a7c',
  shingleBase: '#9e7d5f',
  shingleShadow: '#82644a',
  shingleDeep: '#664d38',

  /** Warm timber oak for rustic fences, bridges, stalls, benches & shelters */
  oakHi: '#b58656',
  oakBase: '#94673d',
  oakShadow: '#754f2d',
  oakDeep: '#593b21',

  /** Sunlit arena footing */
  sandBase: '#edd9b4',
  sandLight: '#f5e7cb',
  fiberSandBase: '#f4e8ce',
  fiberSandLight: '#faf2e1',

  /** Interlocking rounded riverstone cobblestone plaza */
  cobbleMortar: '#9c9282',
  cobbleLight: '#e3dac8',
  cobbleMid: '#d4cab7',
  cobbleWarm: '#cbbba3',
  cobbleCool: '#beb8ab',

  /** Winding warm-ochre bridle trail & packed earth */
  trailLight: '#dec199',
  trailBase: '#cfa97a',
  trailEdge: '#b89062',

  /** Clear aqua-turquoise stream & pond palette */
  waterShallow: '#9ad8de',
  waterBase: '#7ec4cf',
  waterDeep: '#5caab8',
  waterFoam: 'rgba(250, 247, 238, 0.78)',
  shoreSand: '#e3d0a8',
  lilyPadBase: '#6ea858',
  lilyPadHi: '#8cc270',
  lotusPink: '#f5a9be',

  /** Botanical awning & race track emerald */
  forestGreenHi: '#4a7a52',
  forestGreenBase: '#335e3b',
  forestGreenDeep: '#224229',
  goldAccent: '#d9b04c',
  goldHi: '#f0cf73',

  /** Warm sunlit straw & golden hay */
  strawGold: '#e8cb74',
  strawShadow: '#c7a44e',
} as const;
