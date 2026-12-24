/** Framebuffer pixel helpers (Uint32 ABGR, palette values only). */
import { SCREEN_W as SW, SCREEN_H as SH } from '../world/codes.js';
import { BAYER8 } from './palette.js';

export function put(fb, x, y, c) {
  if (x >= 0 && y >= 0 && x < SW && y < SH) fb[y * SW + x] = c;
}
/** ordered-dithered put: density 0..1 */
export function dput(fb, x, y, c, d) {
  if (x >= 0 && y >= 0 && x < SW && y < SH && (BAYER8[((y & 7) << 3) | (x & 7)] + 0.5) / 64 < d) fb[y * SW + x] = c;
}
export function line(fb, x0, y0, x1, y1, c) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    put(fb, x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
/** ellipse ring, one pixel wide; `keep` 0..1 dithers it; arc [0, frac) clockwise from north */
export function ring(fb, cx, cy, rx, ry, c, keep = 1, frac = 1) {
  if (rx < 1 || ry < 1) return;
  const n = Math.max(12, Math.ceil((rx + ry) * 3.3));
  for (let i = 0; i < n * frac; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const x = Math.round(cx + Math.cos(a) * rx), y = Math.round(cy + Math.sin(a) * ry);
    if (keep >= 1) put(fb, x, y, c); else dput(fb, x, y, c, keep);
  }
}
