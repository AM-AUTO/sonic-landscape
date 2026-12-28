/**
 * The flat sheet in the field's greys, for the screens that still show a map from above.
 */
import { PAL_U32 as U, PAL } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX as P, COVER } from '../world/codes.js';
import { ROLE } from './sheet.js';
import { develop } from './skin.js';
import { PAL_INDEX as I } from './palette.js';

const DARK = [U.ink, U.char, U.slate, U.ash, U.rock, U.fog, U.snow], LIGHT = [U.snow, U.fog, U.rock, U.ash, U.slate, U.char, U.ink];
/** named colours of the old print to the greys that stand for them */
const table = new Map(); for (const [a, b] of Object.entries(develop())) if (U[a] !== undefined) table.set(U[a], U[b]);
export function finish(fb) {
  let was = -1, to = 0; for (let i = 0; i < fb.length; i++) { const c = fb[i]; if (c !== was) { was = c; to = table.get(c); if (to === undefined) to = c; } fb[i] = to; }
}

export function fieldLut(base, white = false) {
  const G = white ? LIGHT : DARK, out = base.slice();
  for (const [k, g] of Object.entries({ BASE: 0, SHADE: 0, DEEP: 1, ROCK: 1, CLIFF: 2, LINE: 2, IDX: 4 })) out[ROLE[k]] = G[g];
  for (const [k, g] of Object.entries({ water: 1, waterDeep: 0, waterInk: 3, wood: 1, woodDark: 1, bog: 1, snow: 0, ink: 5, magenta: 3, grid: 1, paper: 0, paper2: 0 })) out[I[k]] = G[g];
  return out;
}
