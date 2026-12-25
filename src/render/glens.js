/**
 * The three glens that break the errand (round 4).
 *  blank  the sheet prints itself where the stone has been: cyan plate, then magenta, then the key, into register.
 *  lies   the print near you drifts off the truth and settles as places wake.
 */
import { PAL_U32 as U } from './palette.js';
import { lieAt } from '../game/rules.js';
import { ROLE } from './sheet.js';
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX } from '../world/codes.js';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const hash = (a, b) => { let v = Math.imul(a + 11, 374761393) ^ Math.imul(b + 5, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return (v ^ (v >>> 16)) >>> 0; };
const SETTLE = 1.6;                                            // seconds for a printed cell to come to full colour

export const ruleOf = (state) => state.rule || (state.world && state.world.level && state.world.level.rule) || 'normal';

/** The press: what state.reveal says is printed, brought up in plates, running outward from the stone. */
export function createPrint() {
  let N = 0, T = null, world = null, version = -1, lx = -1, ly = -1;
  const reset = (w) => { world = w; N = w.size; T = new Float32Array(N * N).fill(Infinity); version = -1; lx = ly = -1; };
  /** the contour the stone is on draws itself ahead of the print */
  function runners(cx, cy, t) {
    const h = world.height, h0 = h[cy * N + cx], r = 52;
    for (let y = Math.max(1, cy - r); y <= Math.min(N - 2, cy + r); y++) for (let x = Math.max(1, cx - r); x <= Math.min(N - 2, cx + r); x++) {
      const i = y * N + x;
      if (T[i] !== Infinity || Math.abs(h[i] - h0) > 3) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r) T[i] = -(t + 0.15 + d / 34 + 1);                        // negative: line only, from that time
    }
  }
  function update(state, clock) {
    const first = state.world !== world, R = state.reveal, p = state.player;
    if (first) reset(state.world);
    if (!R) return;
    if (R.version !== version) {
      version = R.version;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const i = y * N + x;
        if (T[i] >= 0 && T[i] !== Infinity) continue;
        // a ragged edge: each cell asks a neighbour's tile
        const h = hash(x >> 1, y >> 1), qx = x + (h % 7) - 3, qy = y + ((h >>> 5) % 7) - 3;
        const tx = qx < 0 ? 0 : (qx / R.cell) | 0, ty = qy < 0 ? 0 : (qy / R.cell) | 0;
        if (!R.data[Math.min(R.h - 1, ty) * R.w + Math.min(R.w - 1, tx)]) continue;
        const d = Math.hypot(x - p.x, y - p.y);
        // the first sheet shows only what was already surveyed, bar a little pressed out round the start
        T[i] = first ? (d < 40 ? clock + d / 28 : -0 + Math.max(0, clock - 100)) : clock + Math.min(1.6, d / 60) + (h % 5) * 0.05;
      }
    }
    const x = Math.round(p.x), y = Math.round(p.y);
    if (x >= 0 && y >= 0 && x < N && y < N && !(Math.abs(x - lx) < 3 && Math.abs(y - ly) < 3)) { lx = x; ly = y; runners(x, y, clock); }
  }
  /** unprint everything not yet reached. Call over the finished sheet, under structures, groove and stone. */
  function paint(fb, baked, camX, camY, clock) {
    const lvl = baked.lvl, W = baked.W;
    const paper = U.snow, fleck = U.frost, faint = U.fog;
    const drift = Math.floor(clock * 7);
    const c0x = Math.floor(camX / CELL_PX), c0y = Math.floor(camY / CELL_PX);
    for (let cy = c0y; cy <= c0y + Math.ceil(SH / CELL_PX) + 1; cy++) for (let cx = c0x; cx <= c0x + Math.ceil(SW / CELL_PX) + 1; cx++) {
      const inside = cx >= 0 && cy >= 0 && cx < N && cy < N;
      const t = inside ? T[cy * N + cx] : Infinity;
      if (t >= 0 && clock - t > SETTLE) continue;              // fully printed
      for (let j = 0; j < CELL_PX; j++) {
        const Y = cy * CELL_PX + j - camY;
        if (Y < 0 || Y >= SH) continue;
        for (let k = 0; k < CELL_PX; k++) {
          const X = cx * CELL_PX + k - camX;
          if (X < 0 || X >= SW) continue;
          const wx = cx * CELL_PX + k, wy = cy * CELL_PX + j, o = Y * SW + X, mo = wy * W + wx;
          const on = inside && lvl[mo] > 0;
          const b = BAYER[((wy & 3) << 2) | (wx & 3)];
          if (t >= 0 && t !== Infinity) {
            const age = clock - t;
            if (age >= 0) {                                    // the press: plates arrive out of register, then close up
              if (age > 0.5 && b < ((age - 0.5) / (SETTLE - 0.5)) * 16) continue;   // full colour dithers in
              const off = age < 0.35 ? 3 : age < 0.7 ? 2 : 1;
              const cyan = wx >= off && lvl[mo - off] > 0, mag = age > 0.15 && wy >= off && lvl[mo - off * W] > 0;
              fb[o] = on && age > 0.45 ? U.ink : cyan ? U.paleblue : mag ? U.magenta : age < 0.12 && b < 9 ? U.ice : paper;
              continue;
            }
          } else if (t < 0 && clock >= -t - 1) {               // line only: the contour running ahead
            const age = clock - (-t - 1);
            fb[o] = on ? (age < 0.25 ? U.magenta : age < 0.9 ? U.blue : U.steel) : paper;
            continue;
          }
          // whiteout: blank paper with blown snow crossing it
          const n = hash((wx + drift * 3) >> 1, (wy - drift) >> 1);
          fb[o] = n % 97 === 0 ? fleck : n % 401 === 0 ? faint : (wx % 64 === 0 && (wy & 3) === 0) || (wy % 64 === 0 && (wx & 3) === 0) ? fleck : paper;
        }
      }
    }
  }
  const printed = (cx, cy) => cx >= 0 && cy >= 0 && cx < N && cy < N && T[cy * N + cx] >= 0 && T[cy * N + cx] !== Infinity;
  return { update, paint, printed, reset: () => { world = null; } };
}

export function createDrift() {
  const src = new Uint32Array(SW * SH), B = 16, GW = SW / B + 2, GH = Math.ceil(SH / B) + 2;
  const gx = new Float32Array(GW * GH), gy = new Float32Array(GW * GH), gs = new Float32Array(GW * GH);
  return function drift(fb, camX, camY, clock, lie, baked, lut) {
    if (!(lie.strength > 0.02 || lie.settled < 1)) return;
    src.set(fb);
    const ox = camX - (camX & (B - 1)), oy = camY - (camY & (B - 1)), fx = camX - ox, fy = camY - oy;
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const wx = (ox + i * B) / CELL_PX, wy = (oy + j * B) / CELL_PX, q = lieAt(lie, wx, wy);
      // the sim's shift, a turn of the print with it, and a slow crawl so the eye catches it lying
      gx[j * GW + i] = q.dx * CELL_PX + q.strength * 5 * Math.sin(wy / 17 + clock * 0.35) + q.angle * 9 * Math.sin(wy / 23);
      gy[j * GW + i] = q.dy * CELL_PX + q.strength * 4 * Math.sin(wx / 19 - clock * 0.27) - q.angle * 9 * Math.sin(wx / 23);
      gs[j * GW + i] = q.strength;
    }
    const W = baked.W, lvl = baked.lvl, kind = baked.lvlKind, bright = lut[ROLE.IDX], line = lut[ROLE.LINE], ground = lut[ROLE.BASE];
    for (let y = 0; y < SH; y++) {
      const v = (y + fy) / B, j = v | 0, tv = v - j, wy = camY + y;
      for (let x = 0; x < SW; x += 2) {
        const u = (x + fx) / B, i = u | 0, tu = u - i, a = j * GW + i, c = a + GW;
        const dx = Math.round((gx[a] + (gx[a + 1] - gx[a]) * tu) * (1 - tv) + (gx[c] + (gx[c + 1] - gx[c]) * tu) * tv);
        const dy = Math.round((gy[a] + (gy[a + 1] - gy[a]) * tu) * (1 - tv) + (gy[c] + (gy[c + 1] - gy[c]) * tu) * tv);
        // how much the false print holds the heavy ink: all of it while the lie is strong, none once it settles
        const hold = ((gs[a] + (gs[a + 1] - gs[a]) * tu) * (1 - tv) + (gs[c] + (gs[c + 1] - gs[c]) * tu) * tv - 0.2) / 0.35 * 16;
        const Y = y + dy < 0 ? 0 : y + dy >= SH ? SH - 1 : y + dy;
        const apart = dx * dx + dy * dy > 5;
        for (let k = x; k < x + 2; k++) {
          const X = k + dx < 0 ? 0 : k + dx >= SW ? SW - 1 : k + dx;
          let col = src[Y * SW + X];
          const wx = camX + k, sx = camX + X, sy = camY + Y;
          if (apart && wx >= 0 && wy >= 0 && wx < W && wy < W && sx >= 0 && sy >= 0 && sx < W && sy < W) {
            const o = wy * W + wx, f = sy * W + sx;
            if (!(lvl[o] | lvl[f] | lvl[f + 1])) { fb[y * SW + k] = col; continue; }      // open ground on both prints
            const lying = BAYER[((wy & 3) << 2) | (wx & 3)] < hold;
            // which print is loud here: the false one (two pixels wide) or the true
            const loud = lying ? (lvl[f] ? kind[f] : sx + 1 < W && lvl[f + 1] && kind[f + 1] === 2 ? 2 : 0) : lvl[o] ? kind[o] : 0;
            const faint = lying ? lvl[o] : lvl[f];
            if (loud) col = loud === 2 ? bright : line;
            else if (faint && ((wx + wy) & 1)) col = U.steel;
            else if (lvl[f]) col = ground;                             // wipe the copy's own heavy line where it has gone quiet
          }
          fb[y * SW + k] = col;
        }
      }
    }
  };
}
