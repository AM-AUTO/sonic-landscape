/**
 * Lamplight, console style: three stepped palette rings that warm the ground while the night's ink stays put.
 * The reach is measured along the land as much as across it, so the edge breaks along contour lines: light spills
 * a little way downhill and is stopped short by rising ground.
 */
import { PAL_U32 as U, paletteIndexOf } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX } from '../world/codes.js';
import { ROLE } from './sheet.js';
import { PAL_INDEX as I } from './palette.js';

const GROUND = [ROLE.BASE, ROLE.SHADE, ROLE.DEEP, ROLE.ROCK, I.woodDark, I.wood, I.bog, ROLE.LINE, ROLE.IDX];   // lines last: they win a shared colour
// per ring (core, middle, rim): the colour for each of GROUND, null = leave it
const NIGHT_RINGS = [
  ['contourIdx', 'blood', 'blood', 'slate', 'woodDark', 'woodDark', 'woodDark', 'paper2', 'flame'],
  ['blood', 'char', 'char', 'char', 'char', 'woodDark', 'char', 'contour', 'lamp'],
  [null, null, null, null, null, null, null, 'contourIdx', 'contour'],
];
const DAY_RINGS = [
  ['flame', 'lamp', 'lamp', 'lamp', null, 'flame', null, 'rust', 'blood'],
  [null, 'lamp', 'lamp', null, null, null, null, 'lamp', 'rust'],
  [null, null, null, null, null, null, null, null, 'lamp'],
];

/** tables: per ring a Uint32 per palette index (0 = leave), built against the palette the sheet is printed with now */
export function lampTables(lut, night) {
  return (night ? NIGHT_RINGS : DAY_RINGS).map((ring) => {
    const t = new Uint32Array(64);
    GROUND.forEach((role, k) => {
      const pi = paletteIndexOf(lut[role]);
      if (pi !== 255) t[pi] = ring[k] ? U[ring[k]] : 0;
    });
    return t;
  });
}

const hash = (a, b) => { let v = Math.imul(a + 5, 374761393) ^ Math.imul(b + 17, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return (v ^ (v >>> 16)) >>> 0; };

/**
 * o: { world, camX, camY, x, y (screen px of the flame), r (outer reach px), tables, t }
 */
export function paintLamp(fb, o) {
  const { world, camX, camY, x: lx, y: ly, r, tables, t } = o;
  const N = world.size, h = world.height, iv = world.contourInterval || 10, W = N * CELL_PX;
  const heightAt = (wx, wy) => {
    const fx = Math.max(0, Math.min(N - 1.001, wx / CELL_PX)), fy = Math.max(0, Math.min(N - 1.001, wy / CELL_PX));
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, k = y0 * N + x0;
    return (h[k] * (1 - ax) + h[k + 1] * ax) * (1 - ay) + (h[k + N] * (1 - ax) + h[k + N + 1] * ax) * ay;
  };
  const L0 = Math.floor(heightAt(lx + camX, ly + camY) / iv);
  const R = r + 8, breathe = Math.floor(t * 5);
  for (let y = Math.max(0, Math.floor(ly - R)); y <= Math.min(SH - 1, Math.ceil(ly + R)); y++) {
    const wy = y + camY;
    if (wy < 0 || wy >= W) continue;
    const dy = (y - ly) * 1.15;
    for (let x = Math.max(0, Math.floor(lx - R)); x <= Math.min(SW - 1, Math.ceil(lx + R)); x++) {
      const wx = x + camX;
      if (wx < 0 || wx >= W) continue;
      const dx = x - lx, d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      const step = Math.max(-2, Math.min(4, Math.floor(heightAt(wx, wy) / iv) - L0));
      const d = Math.sqrt(d2) + step * 3.5 + ((hash(wx >> 2, wy >> 2) % 5) - 2) + ((hash(wx >> 3, breathe) % 3) - 1) * 0.6;
      const ring = d < r * 0.42 ? 0 : d < r * 0.7 ? 1 : d < r ? 2 : -1;
      if (ring < 0) continue;
      const i = y * SW + x, pi = paletteIndexOf(fb[i]);
      if (pi !== 255 && tables[ring][pi]) fb[i] = tables[ring][pi];
    }
  }
}
