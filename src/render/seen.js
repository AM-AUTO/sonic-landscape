/**
 * Sound made visible, with the hardware showing: contour lines carry a travelling light when the stone
 * crosses them, index contours tick on the beat, the peak cycles every line's palette outward from the
 * stone, the raster tears briefly on a drill edit. Plus a fixed pool of chips, dust and rings.
 */
import { PAL_U32 as U, BAYER8 } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH } from '../world/codes.js';
import { put, ring } from './pix.js';

const SLOTS = 8, CAP = 640, SPEED = 190, TAIL = 34, MAXD = 110;
const NBX = [-1, 1, 0, 0, -1, 1, -1, 1], NBY = [0, 0, -1, 1, -1, -1, 1, 1];

export function createTravel() {
  const idx = Array.from({ length: SLOTS }, () => new Int32Array(CAP));
  const dist = Array.from({ length: SLOTS }, () => new Uint8Array(CAP));
  const len = new Int32Array(SLOTS), born = new Float64Array(SLOTS).fill(-1e9);
  let next = 0, stamp = null, gen = 0, W = 0, lvl = null;
  return {
    reset(baked) {
      lvl = baked ? baked.lvl : null; W = baked ? baked.W : 0; born.fill(-1e9); gen = 0;
      if (W && (!stamp || stamp.length !== W * W)) stamp = new Uint16Array(W * W); else if (stamp) stamp.fill(0);
    },
    clear() { born.fill(-1e9); },
    /** flood along the line of value `level` nearest to sheet px (x,y) */
    start(level, x, y, clock) {
      if (!lvl) return 0;
      x = Math.round(x); y = Math.round(y);
      let seed = -1;
      for (let r = 0; r <= 16 && seed < 0; r++) {
        for (let j = -r; j <= r && seed < 0; j++) for (let i = -r; i <= r; i++) {
          if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
          const X = x + i, Y = y + j;
          if (X < 1 || Y < 1 || X >= W - 1 || Y >= W - 1) continue;
          if (lvl[Y * W + X] === level) { seed = Y * W + X; break; }
        }
      }
      if (seed < 0) return 0;
      const s = next; next = (next + 1) % SLOTS;
      gen = (gen + 1) & 0xffff; if (!gen) { stamp.fill(0); gen = 1; }
      const q = idx[s], d = dist[s];
      q[0] = seed; d[0] = 0; stamp[seed] = gen;
      let n = 1;
      for (let h = 0; h < n && n < CAP; h++) {
        const c = q[h];
        if (d[h] >= MAXD) continue;
        for (let e = 0; e < 8; e++) { const o = NBX[e] + NBY[e] * W;
          const k = c + o;
          if (k < W || k >= W * (W - 1) || stamp[k] === gen || lvl[k] !== level) continue;
          stamp[k] = gen; q[n] = k; d[n] = d[h] + 1; n++;
          if (n >= CAP) break;
        }
      }
      len[s] = n; born[s] = clock;
      return n;
    },
    paint(fb, camX, camY, clock, night) {
      if (!lvl) return;
      const tail = night > 0.45 ? [U.snow, U.ice, U.paleblue, U.magenta] : [U.snow, U.flame, U.magenta, U.ember];
      for (let s = 0; s < SLOTS; s++) {
        const age = clock - born[s];
        if (age < 0 || age > (MAXD + TAIL) / SPEED) continue;
        const head = age * SPEED, q = idx[s], d = dist[s];
        for (let i = 0; i < len[s]; i++) {
          const back = head - d[i];
          if (back < 0 || back > TAIL) continue;
          const k = q[i], X = (k % W) - camX, Y = ((k / W) | 0) - camY;
          if (X < 0 || Y < 0 || X >= SW || Y >= SH) continue;
          if (d[i] > MAXD * 0.6 && ((X + Y) & 1)) continue;
          const c = tail[back < 5 ? 0 : back < 13 ? 1 : back < 23 ? 2 : 3];
          fb[Y * SW + X] = c;
          if (back < 9 && Y + 1 < SH) fb[(Y + 1) * SW + X] = c;          // the head is two pixels fat
        }
      }
    },
  };
}

/** index contours tick on the beat within a radius of the stone */
export function paintBeat(fb, camX, camY, baked, beat, sx, sy, night) {
  const ph = ((beat % 1) + 1) % 1;
  if (ph > 0.22) return;
  const down = ((Math.floor(beat) % 4) + 4) % 4 === 0;
  const R = down ? 96 : 68, c = night > 0.45 ? (down ? U.paleblue : U.steel) : (down ? U.magenta : U.ember);
  const keep = ph < 0.11 ? 40 : 18;
  const { lvlKind, W } = baked;
  const x0 = Math.max(0, sx - R), x1 = Math.min(SW - 1, sx + R), y0 = Math.max(0, sy - R), y1 = Math.min(SH - 1, sy + R);
  for (let y = y0; y <= y1; y++) {
    const o = (camY + y) * W + camX, dy = y - sy;
    for (let x = x0; x <= x1; x++) {
      if (lvlKind[o + x] !== 2) continue;
      const dx = x - sx;
      if (dx * dx + dy * dy > R * R) continue;
      if (BAYER8[(((y + camY) & 7) << 3) | ((x + camX) & 7)] < keep) fb[y * SW + x] = c;
    }
  }
}

const CYCLE = [U.magenta, U.ember, U.lamp, U.flame, U.ice, U.waterInk];
const CYCLE_NIGHT = [U.magenta, U.ember, U.lamp, U.flame, U.ice, U.blue];
// distance from the stone by (|dx|, |dy|), so the peak costs no square roots per frame
let DLUT = null;
function distLut() {
  if (DLUT) return DLUT;
  DLUT = new Uint16Array(SW * SH);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) DLUT[y * SW + x] = Math.sqrt(x * x + y * y);
  return DLUT;
}
const BAND = new Uint8Array(512);
/** the peak: contour colours step through the ramp outward from the stone. `open` = seconds since the gate. */
export function paintCycle(fb, camX, camY, baked, clock, open, sx, sy, night, reduced) {
  const ramp = night > 0.45 ? CYCLE_NIGHT : CYCLE;
  const front = reduced ? 511 : Math.min(511, open * 150);
  const shift = reduced ? 0 : Math.floor(clock * 7);                  // each line steps at most ~2.4 ramp turns/s
  const { lvl, lvlKind, W } = baked;
  const lut = distLut();
  for (let d = 0; d < 512; d++) BAND[d] = ((((d / 13) | 0) - shift) % 18 + 18) % 18;
  for (let y = 0; y < SH; y++) {
    const o = (camY + y) * W + camX, dy = Math.min(SH - 1, Math.abs(y - sy)) * SW;
    for (let x = 0; x < SW; x++) {
      if (lvl[o + x] === 0) continue;
      const d = lut[dy + (x > sx ? x - sx : sx - x)];
      if (d > front) continue;
      const band = BAND[d];
      if (band >= 6 && lvlKind[o + x] !== 2) continue;                 // two bands in three leave the minor lines be
      fb[y * SW + x] = ramp[band % 6];
    }
  }
}

/** raster tear + tile garble, `a` 0..1 how far through */
export function paintTear(fb, a, seed, clock, scratch) {
  const amp = Math.round(3 * (1 - a));
  if (amp < 1) return;
  const step = Math.floor(clock * 14);
  for (let band = 2; band < SH / 6; band++) {
    const h = Math.imul(band * 31 + step * 17 + seed, 2654435761) >>> 0;
    if (h % 5 > 1) continue;
    const shift = (h % 2 ? amp : -amp);
    for (let y = band * 6; y < Math.min(SH, band * 6 + 1 + (h >>> 8) % 5); y++) {
      const row = y * SW;
      scratch.set(fb.subarray(row, row + SW));
      if (shift > 0) fb.set(scratch.subarray(0, SW - shift), row + shift); else fb.set(scratch.subarray(-shift), row);
    }
  }
  if (a < 0.6) for (let k = 0; k < 5; k++) {
    const h = Math.imul(k * 977 + Math.floor(clock * 8) * 13 + seed, 2246822519) >>> 0;
    const tx = (h % 47) * 8, ty = 16 + ((h >>> 8) % 24) * 8, sx = ((h >>> 16) % 47) * 8, sy = 16 + ((h >>> 22) % 23) * 8;
    for (let y = 0; y < 8; y++) if (ty + y < SH && sy + y < SH) fb.copyWithin((ty + y) * SW + tx, (sy + y) * SW + sx, (sy + y) * SW + sx + 8);
  }
}

// ------------------------------------------------------------------------- particles
const N = 260, NR = 24;
export function createParticles() {
  const x = new Float32Array(N), y = new Float32Array(N), z = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N);
  const t = new Float32Array(N), life = new Float32Array(N), size = new Uint8Array(N), col = new Uint32Array(N);
  const rx = new Float32Array(NR), ry = new Float32Array(NR), r0 = new Float32Array(NR), r1 = new Float32Array(NR), rt = new Float64Array(NR).fill(-1e9), rd = new Float32Array(NR), rc = new Uint32Array(NR), rsq = new Float32Array(NR);
  let n = 0, nr = 0, seed = 12345;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  return {
    clear() { life.fill(0); rt.fill(-1e9); },
    /** `count` chips from sheet px (px,py): spread px/s, lift px/s, colours */
    burst(px, py, count, { spread = 26, lift = 38, colors, dur = 0.55, big = 0.25, dirx = 0, diry = 0 } = {}) {
      for (let k = 0; k < count; k++) {
        const i = n; n = (n + 1) % N;
        const a = rnd() * Math.PI * 2, s = spread * (0.35 + rnd() * 0.65);
        x[i] = px + Math.cos(a) * 3; y[i] = py + Math.sin(a) * 2; z[i] = 1;
        vx[i] = Math.cos(a) * s + dirx; vy[i] = Math.sin(a) * s * 0.7 + diry; vz[i] = lift * (0.3 + rnd() * 0.7);
        t[i] = 0; life[i] = dur * (0.6 + rnd() * 0.8); size[i] = rnd() < big ? 2 : 1;
        col[i] = colors[(rnd() * colors.length) | 0];
      }
    },
    ring(px, py, from, to, dur, color, clock, squash = 0.6) {
      const i = nr; nr = (nr + 1) % NR;
      rx[i] = px; ry[i] = py; r0[i] = from; r1[i] = to; rt[i] = clock; rd[i] = dur; rc[i] = color; rsq[i] = squash;
    },
    paint(fb, camX, camY, clock, dt) {
      for (let i = 0; i < NR; i++) {
        const age = clock - rt[i];
        if (age < 0 || age >= rd[i]) continue;
        const a = age / rd[i], r = r0[i] + (r1[i] - r0[i]) * (1 - (1 - a) * (1 - a));
        ring(fb, rx[i] - camX, ry[i] - camY, r, r * rsq[i], rc[i], a < 0.4 ? 1 : 1.2 - a);
      }
      const step = Math.min(0.05, Math.max(0, dt));
      for (let i = 0; i < N; i++) {
        if (t[i] >= life[i]) continue;
        t[i] += step; vz[i] -= 150 * step; z[i] += vz[i] * step;
        if (z[i] < 0) { z[i] = 0; vz[i] *= -0.35; vx[i] *= 0.6; vy[i] *= 0.6; }
        x[i] += vx[i] * step; y[i] += vy[i] * step;
        const X = Math.round(x[i] - camX), Y = Math.round(y[i] - camY - z[i]);
        put(fb, X, Y, col[i]);
        if (size[i] > 1) { put(fb, X + 1, Y, col[i]); put(fb, X, Y + 1, U.ink); put(fb, X + 1, Y + 1, U.ink); }
      }
    },
  };
}

// ------------------------------------------------------------------ the gate opening
const FIRE = [U.magenta, U.ember, U.lamp, U.rust], FIRE_NIGHT = [U.snow, U.flame, U.lamp, U.ember];
/**
 * state.gate.phase 'opening': the contours take fire at the last woken place and burn toward the gate, the front
 * standing on the gate exactly at p = 1. The reach is a lobe pointed at the gate (half as wide as it is long, little
 * behind), and behind the front the colour marches gateward, so whatever is on screen says which way to go.
 * (ax, ay) origin and (gx, gy) gate, sheet px.
 */
export function paintOpening(fb, camX, camY, baked, clock, p, ax, ay, gx, gy, night, reduced) {
  const { lvl, lvlKind, W } = baked;
  const D = Math.hypot(gx - ax, gy - ay);
  if (!(D > 1)) return 0;
  const ux = (gx - ax) / D, uy = (gy - ay) / D;
  const front = D * Math.min(1, Math.max(0, p));
  const K = 0.5, inv = 1 / (1 - K);
  const ramp = night > 0.45 ? FIRE_NIGHT : FIRE;
  const march = reduced ? 0 : clock * 46;                            // px/s toward the gate
  const bx = camX - ax, by = camY - ay;
  for (let y = 0; y < SH; y++) {
    const o = (camY + y) * W + camX, dy = by + y;
    for (let x = 0; x < SW; x++) {
      if (lvl[o + x] === 0) continue;
      const dx = bx + x;
      const m = (Math.sqrt(dx * dx + dy * dy) - K * (dx * ux + dy * uy)) * inv;
      const behind = front - m;
      if (behind < 0) continue;
      if (behind < 8) { const c = night > 0.45 ? U.snow : U.magenta; fb[y * SW + x] = c; if (y + 1 < SH) fb[(y + 1) * SW + x] = c; if (x + 1 < SW) fb[y * SW + x + 1] = c; continue; }
      if (behind < 22) { fb[y * SW + x] = U.flame; if (y + 1 < SH) fb[(y + 1) * SW + x] = U.ember; continue; }
      if (lvlKind[o + x] !== 2 && behind > 70) continue;                 // further back only the index lines keep burning
      const band = (((m - march) / 9) | 0) % 8;
      const b = band < 0 ? band + 8 : band;
      if (b < 3) fb[y * SW + x] = ramp[b];
      else if (lvlKind[o + x] === 2) fb[y * SW + x] = ramp[3];
    }
  }
  // the head of the fuse: chevrons on the axis, held at the edge of the screen when the front has run off it
  if (front < D - 1) {
    let hx = ax + ux * front - camX, hy = ay + uy * front - camY;
    const M = 9;
    hx = Math.max(M, Math.min(SW - M, hx)); hy = Math.max(M + 12, Math.min(SH - M - 42, hy));       // clear of the chain panel
    const beat = reduced ? 0 : Math.floor(clock * 6) % 3;
    for (let c = 0; c < 3; c++) chevron(fb, hx + ux * (c * 7 - 7), hy + uy * (c * 7 - 7), ux, uy, c === beat ? U.snow : U.flame);
  }
  return front;
}

function chevron(fb, x, y, ux, uy, col) {
  for (let pass = 0; pass < 2; pass++) {
    for (let s = -5; s <= 5; s++) {
      const back = Math.abs(s) * 0.8;
      const X = Math.round(x - ux * back - uy * s), Y = Math.round(y - uy * back + ux * s);
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const px = X + i + (pass ? 0 : 1), py = Y + j + (pass ? 0 : 1);
        if (px >= 0 && py >= 0 && px < SW && py < SH) fb[py * SW + px] = pass ? col : U.ink;
      }
    }
  }
}
