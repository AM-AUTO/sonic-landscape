/**
 * The groove: the stone cuts a line into the land like a needle in a record. One byte per sheet pixel,
 * so it persists for the whole level for the price of a lookup per screen pixel.
 */
import { PAL_U32 as U, BAYER8 } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, COVER, CELL_PX } from '../world/codes.js';
import { put } from './pix.js';

export const G = Object.freeze({ NONE: 0, FAINT: 1, CUT: 2, DEEP: 3, LIP: 4, SNOW: 5, SNOW_EDGE: 6, SCUFF: 7, ICE: 8 });
const RANK = [0, 2, 3, 4, 1, 5, 6, 3, 2];
const HOT = 96;

export function createGroove() {
  let data = null, W = 0, last = null;
  // the hot tail: the freshest cuts still glow from the needle
  const hx = new Float32Array(HOT), hy = new Float32Array(HOT), hx0 = new Float32Array(HOT), hy0 = new Float32Array(HOT), ht = new Float32Array(HOT), hk = new Float32Array(HOT);
  let head = 0;

  function set(x, y, v) {
    if (x < 2 || y < 2 || x >= W - 2 || y >= W - 2) return;
    const i = y * W + x;
    if (RANK[v] > RANK[data[i]]) data[i] = v;
  }

  return {
    get data() { return data; },
    reset(size) {
      W = size; if (!data || data.length !== size * size) data = new Uint8Array(size * size); else data.fill(0);
      last = null; ht.fill(-1e9); head = 0;
    },
    lift() { last = null; },
    /** record the stone at sheet px (x,y). Returns false when nothing was cut (air, water, standing). */
    cut(x, y, p, clock, light) {
      if (!data) return false;
      const air = !!p.airborne || (p.z || 0) > 0.12;
      const water = p.cover === COVER.SHALLOW || p.cover === COVER.DEEP;
      if (air || water) { last = null; return false; }
      if (!last) { last = { x, y, d: 0 }; return false; }
      const dx = x - last.x, dy = y - last.y, d = Math.hypot(dx, dy);
      if (d < 0.9) return false;
      if (d > 24) { last = { x, y, d: 0 }; return false; }              // teleported
      const speed = p.speed || 0, slip = p.slip != null ? p.slip : p.sliding ? 0.7 : 0;
      const nx = -dy / d, ny = dx / d;
      const lx = light && light[0] < 0 ? -1 : 1, ly = light && light[1] < 0 ? -1 : 1;
      const snow = p.cover === COVER.SNOW;
      const n = Math.ceil(d * 1.5);
      for (let i = 0; i <= n; i++) {
        const f = i / n, X = Math.round(last.x + dx * f), Y = Math.round(last.y + dy * f);
        const run = last.d + d * f;
        if (slip > 0.35) {                                              // dashed scuffs either side
          if ((run % 7) < 3.5) for (const s of [-3, 2]) set(Math.round(X + nx * s), Math.round(Y + ny * s), snow ? G.SNOW_EDGE : G.SCUFF);
          if (speed < 2) continue;
        }
        if (snow) {                                                     // a pressed track
          for (let s = -2; s <= 2; s++) set(Math.round(X + nx * s), Math.round(Y + ny * s), Math.abs(s) === 2 ? G.SNOW_EDGE : G.SNOW);
          continue;
        }
        if (speed < 2.5) { if ((run % 4) < 2) set(X, Y, G.FAINT); continue; }
        const v = speed > 9 ? G.DEEP : G.CUT;
        set(X, Y, v);
        if (speed > 9) set(Math.round(X + nx), Math.round(Y + ny), G.DEEP);
        const lpx = X - lx, lpy = Y - ly;                               // the raised lip on the side toward the light
        if (speed > 4.5) set(lpx + (speed > 9 ? -lx : 0), lpy, G.LIP);
      }
      hx0[head] = last.x; hy0[head] = last.y; hx[head] = x; hy[head] = y; ht[head] = clock; hk[head] = Math.min(1, speed / 12);
      head = (head + 1) % HOT;
      last = { x, y, d: last.d + d };
      return true;
    },

    paint(fb, camX, camY, night) {
      if (!data) return;
      const dark = night > 0.45;
      const col = dark
        ? [0, U.steel, U.paleblue, U.frost, U.steelD, U.steelD, U.paleblue, U.steel, U.frost]
        : [0, U.contourIdx, U.char, U.ink, U.snow, U.paleblue, U.blue, U.contourIdx, U.blue];
      for (let y = 0; y < SH; y++) {
        const o = (camY + y) * W + camX;
        for (let x = 0; x < SW; x++) {
          const v = data[o + x];
          if (v === 0) continue;
          if (v === G.SNOW && (BAYER8[(((y + camY) & 7) << 3) | ((x + camX) & 7)] & 3) === 0) { fb[y * SW + x] = col[G.SNOW_EDGE]; continue; }
          fb[y * SW + x] = col[v];
        }
      }
    },

    /** the glowing recent cut, palette-cycled along its length */
    paintHot(fb, camX, camY, clock) {
      const ramp = HOT_RAMP;
      for (let k = 1; k <= HOT; k++) {
        const i = (head - k + HOT) % HOT;
        const age = clock - ht[i], life = 0.25 + hk[i] * 0.7;
        if (age < 0 || age > life || hk[i] < 0.28) continue;
        const a = age / life;
        const x0 = hx0[i] - camX, y0 = hy0[i] - camY, x1 = hx[i] - camX, y1 = hy[i] - camY;
        const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
        const c = ramp[a < 0.15 ? 0 : (1 + Math.floor(a * 3 + clock * 8 + k * 0.4) % 3)];
        for (let s = 0; s <= n; s++) {
          const X = Math.round(x0 + ((x1 - x0) * s) / n), Y = Math.round(y0 + ((y1 - y0) * s) / n);
          if (a > 0.7 && ((X + Y) & 1)) continue;
          put(fb, X, Y, c);
          if (hk[i] > 0.65 && a < 0.45) put(fb, X, Y + 1, ramp[3]);
        }
      }
    },
  };
}
const HOT_RAMP = [U.flame, U.lamp, U.ember, U.magenta];
export { CELL_PX };
