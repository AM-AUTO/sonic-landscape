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

const BAY4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * Rannoch's only guide: an amber beam from the stone toward the nearest sleeper. One warm hue in three dithered
 * steps, longest along the lean and short behind, with every contour inside it struck bright.
 * o: { baked, camX, camY, x, y (stone, screen px), dx, dy (lean, 0..1 long), t }
 */
export function paintEarLamp(fb, o) {
  const { baked, camX, camY, x: sx, y: sy, t } = o;
  const len = Math.hypot(o.dx, o.dy), ux = len > 0.05 ? o.dx / len : 0, uy = len > 0.05 ? o.dy / len : 0, k = Math.min(1, len);
  const reach = 22 + 68 * k, W = baked.W, R = Math.ceil(Math.max(reach, 26)), pulse = Math.floor(t * 3) % 3;
  for (let y = Math.max(0, sy - R); y <= Math.min(SH - 1, sy + R); y++) for (let x = Math.max(0, sx - R); x <= Math.min(SW - 1, sx + R); x++) {
    const px = x - sx, py = y - sy, a = px * ux + py * uy, c = py * ux - px * uy;
    const near = Math.hypot(px, py) / 24;                               // a small pool round the stone
    const beam = a > 0 ? Math.hypot(a / reach, c / (7 + a * 0.42)) : 9;  // the cone, widening with distance
    const e = Math.min(near, beam);
    if (e >= 1) continue;
    const step = e < 0.45 ? 0 : e < 0.75 ? 1 : 2;
    const i = y * SW + x, wx = x + camX, wy = y + camY;
    if (wx >= 0 && wy >= 0 && wx < W && wy < W && baked.lvl[wy * W + wx]) { fb[i] = step === 0 ? U.snow : step === 1 ? U.lamp : U.flame; continue; }
    const band = beam < 1 && ((Math.floor(a / 9) - pulse) % 3 + 3) % 3 === 0 ? 2 : 0;     // the light runs outward: this way
    if (BAY4[((y & 3) << 2) | (x & 3)] < (step === 0 ? 9 : step === 1 ? 6 : 3) + band) fb[i] = step === 0 ? U.flame : U.ember;
  }
}
