/**
 * Reading the slope (round 4): in the ring round the stone, ornament is wiped and every face that falls away from
 * the stone is shaded, darker the steeper. Plain paper is level or climbing; shade is where you will run.
 */
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX } from '../world/codes.js';
import { ROLE } from './sheet.js';

export const NEAR = 50;                        // px, about twelve cells
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** keep the ring as it is now (save), and later put it back over whatever ornament was painted since (restore) */
export function createKeep(r = NEAR) {
  const D = r * 2 + 1, buf = new Uint32Array(D * D);
  let ox = 0, oy = 0;
  const each = (fb, cx, cy, back) => {
    for (let y = -r; y <= r; y++) {
      const Y = cy + y;
      if (Y < 0 || Y >= SH) continue;
      const w = Math.floor(Math.sqrt(r * r - y * y));
      for (let x = -w; x <= w; x++) {
        const X = cx + x;
        if (X < 0 || X >= SW) continue;
        const k = (y + r) * D + x + r;
        if (!back) buf[k] = fb[Y * SW + X];
        else if (x * x + y * y < (r - 7) * (r - 7) || BAYER[((Y & 3) << 2) | (X & 3)] < 8) fb[Y * SW + X] = buf[k];
      }
    }
  };
  return { save(fb, cx, cy) { ox = cx; oy = cy; each(fb, ox, oy, false); }, restore(fb) { each(fb, ox, oy, true); } };
}

export function paintFaces(fb, world, sheet, lut, camX, camY, sx, sy) {
  const N = world.size, h = world.height, W = sheet.W, role = sheet.role, P = CELL_PX;
  const px = sx + camX, py = sy + camY;                       // stone, sheet px
  const c0x = Math.floor((px - NEAR) / P), c1x = Math.ceil((px + NEAR) / P);
  const c0y = Math.floor((py - NEAR) / P), c1y = Math.ceil((py + NEAR) / P);
  const shade = lut[ROLE.SHADE], deep = lut[ROLE.DEEP];
  for (let cy = Math.max(2, c0y); cy <= Math.min(N - 3, c1y); cy++) for (let cx = Math.max(2, c0x); cx <= Math.min(N - 3, c1x); cx++) {
    const dx = cx * P + 2 - px, dy = cy * P + 2 - py, d = Math.hypot(dx, dy);
    if (d > NEAR || d < 7) continue;
    const i = cy * N + cx;
    const gx = (h[i + 2] - h[i - 2]) / 4, gy = (h[i + 2 * N] - h[i - 2 * N]) / 4;
    const fall = -(gx * dx + gy * dy) / d;                    // metres lost per cell, going on away from the stone
    if (!(fall > 1.1)) continue;
    const dens = Math.min(12, Math.round(2 + (fall - 1.1) * 1.7)), col = fall > 6 ? deep : shade;
    const fade = d > NEAR - 12 ? (NEAR - d) / 12 : 1;
    for (let j = 0; j < P; j++) {
      const Y = cy * P + j - camY;
      if (Y < 0 || Y >= SH) continue;
      for (let k = 0; k < P; k++) {
        const X = cx * P + k - camX;
        if (X < 0 || X >= SW) continue;
        const wx = cx * P + k, wy = cy * P + j;
        if (wx < 0 || wy < 0 || wx >= W || wy >= W) continue;
        const r = role[wy * W + wx];
        // hatch along the diagonal; only ever on ground, never over a line or a name
        if ((r === ROLE.BASE || r === ROLE.SHADE) && BAYER[((wy & 3) << 2) | ((wx + wy) & 3)] < dens * fade) fb[Y * SW + X] = col;
      }
    }
  }
}
