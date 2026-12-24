/**
 * The stone: a pre-shaded, irregular, faceted gabbro boulder, rasterised per frame from its rotation matrix.
 * Pure (no DOM): rasterBoulder() writes palette u32 values into a Uint32Array tile (0 = transparent), so
 * it can be tested in Node and reviewed as pixels.
 *
 * rot is a row-major 3x3 matrix mapping body -> world: w = rot * b, world axes x east, y south (screen
 * down), z toward the viewer. So a body direction for a screen normal n is b = rot^T n.
 *
 * What makes the spin readable at 13 px: a carved cup-and-ring with its gutter (pale fresh cuts), a
 * second small cup, a rust-and-lamp crotal lichen patch, one quartz vein round a great circle, and facet
 * planes that catch the light in turn. At high spin those marks smear into bands about the spin axis.
 */
import { PAL_U32 as U, BAYER4 } from './palette.js';

export const TILE = 48;            // tile edge in px; the stone's centre is at (24, 24)
export const BASE_R = 6.6;         // radius in px at rest on the ground

const hash = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
function norm(x, y, z) { const m = Math.hypot(x, y, z) || 1; return [x / m, y / m, z / m]; }

/** 18 facet planes on a jittered Fibonacci sphere, each with its own radius (the lumps of the silhouette). */
export const FACETS = (() => {
  const n = 18, out = [];
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - z * z), a = i * 2.39996;
    const d = norm(Math.cos(a) * r + (hash(i) - 0.5) * 0.45, Math.sin(a) * r + (hash(i + 40) - 0.5) * 0.45, z + (hash(i + 80) - 0.5) * 0.45);
    out.push({ d, r: 0.86 + hash(i + 120) * 0.28, tone: (hash(i + 160) - 0.5) * 0.13 });
  }
  return out;
})();
const NF = FACETS.length;

export const CUP = norm(0.42, -0.38, 0.8);              // the carved face (up, at rest)
const GUTTER = norm(0.9, 0.35, 0.45);
const CUP2 = norm(-0.55, -0.75, -0.3);
export const LICHEN = norm(-0.8, 0.55, 0.15);
const VEIN = norm(0.55, -0.62, 0.55);                 // pole of the quartz vein's great circle
const PITS = [norm(0.3, 0.9, -0.3), norm(-0.2, -0.3, -0.95), norm(0.85, -0.45, -0.25), norm(-0.9, -0.3, -0.3)];

// gabbro ramp, dark to light (cold shadow side, warm-grey lit side)
const RAMPS = {
  gabbro: [U.ink, U.deepblue, U.char, U.slate, U.ash, U.rock, U.fog],
  cold: [U.ink, U.deepblue, U.steelD, U.steel, U.blue, U.paleblue, U.frost, U.snow],
};
// mark colours per shade band (0 shadow, 1 mid, 2 lit)
const CUT = [U.blue, U.paleblue, U.frost];
const VEINC = [U.steel, U.ash, U.fog];
const LICH = [U.blood, U.rust, U.ember];
const LICH2 = [U.rust, U.ember, U.lamp];

const fn = new Float32Array(NF * 3);                  // facet normals in world space this frame
const rad = new Float32Array(48);                     // silhouette radius profile
const aB = new Float32Array(3);

const IDENT = Object.freeze([1, 0, 0, 0, 1, 0, 0, 0, 1]);

export function lightVector(azDeg = 315, elDeg = 45) {
  const a = (azDeg * Math.PI) / 180, e = (Math.max(30, Math.min(70, elDeg)) * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)];
}

/**
 * o: { rot, r, sx, sy (squash), light: [x,y,z], spinRate, axis: [x,y] world spin axis, time, rim (u32 or 0),
 *      ramp: 'gabbro'|'cold', halo (u32 or 0) }
 */
export function rasterBoulder(tile, o = {}) {
  tile.fill(0);
  const R = o.rot && o.rot.length >= 9 ? o.rot : IDENT;
  const r = o.r || BASE_R, sx = o.sx || 1, sy = o.sy || 1;
  const L = o.light || lightVector();
  const ramp = RAMPS[o.ramp] || RAMPS.gabbro;
  const rate = o.spinRate || 0;
  const blur = Math.max(0, Math.min(1, (rate - 9) / 10));
  const t = o.time || 0;
  for (let i = 0; i < NF; i++) {
    const d = FACETS[i].d;
    fn[i * 3] = R[0] * d[0] + R[1] * d[1] + R[2] * d[2];
    fn[i * 3 + 1] = R[3] * d[0] + R[4] * d[1] + R[5] * d[2];
    fn[i * 3 + 2] = R[6] * d[0] + R[7] * d[1] + R[8] * d[2];
  }
  let cupAx = 0, lichAx = 0, cup2Ax = 0;
  if (blur > 0) {
    let ax = o.axis ? o.axis[0] : 0, ay = o.axis ? o.axis[1] : 1;
    const m = Math.hypot(ax, ay) || 1; ax /= m; ay /= m;
    aB[0] = R[0] * ax + R[3] * ay; aB[1] = R[1] * ax + R[4] * ay; aB[2] = R[2] * ax + R[5] * ay;
    cupAx = CUP[0] * aB[0] + CUP[1] * aB[1] + CUP[2] * aB[2];
    lichAx = LICHEN[0] * aB[0] + LICHEN[1] * aB[1] + LICHEN[2] * aB[2];
    cup2Ax = CUP2[0] * aB[0] + CUP2[1] * aB[1] + CUP2[2] * aB[2];
  }
  // silhouette: radius per screen angle = soft blend of facet radii at the rim
  for (let k = 0; k < 48; k++) {
    const a = (k / 48) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    let sum = 0, w = 0;
    for (let i = 0; i < NF; i++) {
      const dot = fn[i * 3] * c + fn[i * 3 + 1] * s;
      if (dot < 0.4) continue;
      const q = (dot - 0.4) * (dot - 0.4) * (dot - 0.4);
      sum += FACETS[i].r * q; w += q;
    }
    const v = w > 0 ? sum / w : 1;
    rad[k] = 1 + (v - 1) * 0.9;
  }
  const C = TILE / 2;
  const ext = Math.ceil(r * 1.25 * Math.max(sx, sy)) + 1;
  for (let y = -ext; y <= ext; y++) {
    for (let x = -ext; x <= ext; x++) {
      const px = x / sx, py = y / sy;
      const d = Math.hypot(px, py);
      let k = Math.floor((Math.atan2(py, px) / (Math.PI * 2)) * 48); if (k < 0) k += 48;
      const rr = r * rad[k % 48];
      if (d > rr + 0.15) continue;
      const q = d < rr * 0.985 ? d / rr : 0.985;
      const nx = d > 0 ? (px / d) * q : 0, ny = d > 0 ? (py / d) * q : 0, nz = Math.sqrt(1 - q * q);
      // body direction
      const bx = R[0] * nx + R[3] * ny + R[6] * nz;
      const by = R[1] * nx + R[4] * ny + R[7] * nz;
      const bz = R[2] * nx + R[5] * ny + R[8] * nz;
      let f = 0, best = -2, second = -2;
      for (let i = 0; i < NF; i++) {
        const v = FACETS[i].d;
        const dot = v[0] * bx + v[1] * by + v[2] * bz;
        if (dot > best) { second = best; best = dot; f = i; } else if (dot > second) second = dot;
      }
      // shade: facet plane blended with the sphere (all sphere when blurred)
      const m = 0.62 * (1 - blur);
      let mx = nx * (1 - m) + fn[f * 3] * m, my = ny * (1 - m) + fn[f * 3 + 1] * m, mz = nz * (1 - m) + fn[f * 3 + 2] * m;
      const ml = Math.hypot(mx, my, mz) || 1;
      const lam = (mx * L[0] + my * L[1] + mz * L[2]) / ml;
      let I = 0.16 + 0.74 * Math.max(0, lam) + FACETS[f].tone * (1 - blur);
      if (lam < -0.1) I += 0.07;                                       // a little bounce on the far side
      if (best - second < 0.018 && blur < 0.5) I += lam > 0.25 ? 0.12 : -0.09;   // arrises
      const band = I > 0.66 ? 2 : I > 0.38 ? 1 : 0;
      const th = (BAYER4[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
      // ordered dither only near the step between two ramp tones, so the planes stay crisp
      const lv = Math.max(0, Math.min(0.999, I)) * (ramp.length - 1);
      let step = Math.floor(lv); if ((lv - step - 0.5) * 2.4 + 0.5 > th) step++;
      let col = ramp[step];
      // ---- marks
      const useBlur = blur > 0 && th < blur * 0.95;
      if (!useBlur) {
        const cup = CUP[0] * bx + CUP[1] * by + CUP[2] * bz;
        const vein = VEIN[0] * bx + VEIN[1] * by + VEIN[2] * bz;
        const lich = LICHEN[0] * bx + LICHEN[1] * by + LICHEN[2] * bz;
        const c2 = CUP2[0] * bx + CUP2[1] * by + CUP2[2] * bz;
        if (vein < 0.085 && vein > -0.085) col = VEINC[band];
        if (lich > 0.86 - 0.05 * (((f * 7) % 3))) col = (((x * 3 + y * 5) & 3) === 0 ? LICH2 : LICH)[band];
        const gut = GUTTER[0] * bx + GUTTER[1] * by + GUTTER[2] * bz;
        // cup-and-ring: a shallow cup, two concentric pecked rings, and the gutter cut from the cup out through both
        if (cup > 0.62) {
          if (cup > 0.982) col = CUT[band];                                       // the cup, pale where it was pecked
          else if (cup > 0.952) col = band === 0 ? U.ink : U.char;                // its shadowed wall
          else if (cup > 0.898 && cup < 0.94) col = CUT[band];                    // first ring
          else if (cup > 0.855 && cup <= 0.898) col = band === 0 ? U.ink : U.char;
          else if (cup > 0.68 && cup < 0.775) col = CUT[band];                    // second ring
          else if (cup > 0.62 && cup <= 0.68) col = band === 0 ? U.ink : U.char;
        }
        if (cup > 0.5 && cup <= 0.982 && gut > 0.2) {
          const gx = CUP[1] * GUTTER[2] - CUP[2] * GUTTER[1], gy = CUP[2] * GUTTER[0] - CUP[0] * GUTTER[2], gz = CUP[0] * GUTTER[1] - CUP[1] * GUTTER[0];
          const off = gx * bx + gy * by + gz * bz;
          if (off < 0.075 && off > -0.075) col = band === 0 ? U.ink : U.char;
        }
        if (c2 > 0.975) col = CUT[band];                                        // a lone peck mark
        for (let p = 0; p < PITS.length; p++) {
          const v = PITS[p];
          if (v[0] * bx + v[1] * by + v[2] * bz > 0.986) col = band ? U.ink : ramp[step > 0 ? step - 1 : 0];
        }
      } else {
        const lat = bx * aB[0] + by * aB[1] + bz * aB[2];
        if (Math.abs(lat - cupAx) < 0.13) col = CUT[band];
        else if (Math.abs(lat - lichAx) < 0.1) col = LICH[band];
        else if (Math.abs(lat - cup2Ax) < 0.07) col = VEINC[band];
      }
      // specular
      const spec = (mx * L[0] + my * L[1] + (mz + 1) * L[2]) / (ml * Math.hypot(L[0], L[1], L[2] + 1));
      if (spec > 0.975) col = spec > 0.992 ? U.snow : ramp[ramp.length - 1];
      tile[(C + y) * TILE + C + x] = col;
    }
  }
  // hot spin: two glints orbit the rim, stepping through ice colours
  if (rate > 14) {
    for (let g = 0; g < 2; g++) {
      const a = Math.floor(t * 12 + g * 6) * 0.52 + g * Math.PI;
      const gx = C + Math.round(Math.cos(a) * (r - 1.5) * sx), gy = C + Math.round(Math.sin(a) * (r - 1.5) * sy);
      tile[gy * TILE + gx] = (Math.floor(t * 8) + g) & 1 ? U.ice : U.snow;
    }
  }
  // outline: ink all round; on dark ground the lit side takes a pale rim instead
  const rim = o.rim || 0;
  for (let y = C - ext - 1; y <= C + ext + 1; y++) {
    for (let x = C - ext - 1; x <= C + ext + 1; x++) {
      const i = y * TILE + x;
      if (tile[i]) continue;
      const solid = (j) => tile[j] !== 0 && tile[j] !== OUT_INK && tile[j] !== OUT_RIM;
      if (solid(i - 1) || solid(i + 1) || solid(i - TILE) || solid(i + TILE)) {
        const lit = (x - C) * L[0] + (y - C) * L[1] > 0;
        tile[i] = rim && lit ? OUT_RIM : OUT_INK;
      }
    }
  }
  for (let y = C - ext - 1; y <= C + ext + 1; y++) for (let x = C - ext - 1; x <= C + ext + 1; x++) {
    const i = y * TILE + x;
    if (tile[i] === OUT_INK) tile[i] = U.ink;
    else if (tile[i] === OUT_RIM) tile[i] = rim;
  }
  // a broken halo of the sheet's own ground lifts the stone off busy or stormy ground
  if (o.halo) {
    for (let y = C - ext - 2; y <= C + ext + 2; y++) for (let x = C - ext - 2; x <= C + ext + 2; x++) {
      const i = y * TILE + x;
      if (tile[i] || ((x + y) & 1)) continue;
      const hit = (j) => tile[j] === U.ink;
      if (hit(i - 1) || hit(i + 1) || hit(i - TILE) || hit(i + TILE)) tile[i] = o.halo;
    }
  }
  return tile;
}
const OUT_INK = 1, OUT_RIM = 2;

/** Rodrigues: rotate matrix R (in place) by angle about the world unit axis (ax, ay, az). */
export function rotateMatrix(R, ax, ay, az, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
  const a = c + ax * ax * k, b = ax * ay * k - az * s, d = ax * az * k + ay * s;
  const e = ay * ax * k + az * s, f = c + ay * ay * k, g = ay * az * k - ax * s;
  const h = az * ax * k - ay * s, i = az * ay * k + ax * s, j = c + az * az * k;
  for (let col = 0; col < 3; col++) {
    const x = R[col], y = R[3 + col], z = R[6 + col];
    R[col] = a * x + b * y + d * z;
    R[3 + col] = e * x + f * y + g * z;
    R[6 + col] = h * x + i * y + j * z;
  }
  return R;
}
