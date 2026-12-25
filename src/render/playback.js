/**
 * THE RECORD: the run played back. The whole sheet lies dark like a pressed disc's sleeve; the stone races the
 * groove it cut, and the land prints itself outward from that line, contour by contour, in the sheet's own colours.
 * Marks flare as they are passed; at the end it is a finished record. After VIII, all eight in turn.
 *
 * ui.record = { u (0..1), seconds, sample {x,y,rot,speed,...}, rec {samples, marks} , album? [ {levelId, route} ] }
 * A route may be a Recorder (samples of {t,x,y,speed,...}) or the compact saved form (progress.routes[id]).
 */
import { PAL_U32 as U, PAL_INDEX as I } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, COVER } from '../world/codes.js';
import { put, ring, line } from './pix.js';
import { rasterBoulder, lightVector, TILE } from './boulder.js';
import { ROLE } from './sheet.js';

export const SIDE = 212;                     // the whole sheet on screen
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Any route shape -> { x: [], y: [] (cells), f: [] (0..1 along it), marks: [{x,y,type,kind,f}] } */
export function normaliseRoute(src) {
  if (!src) return null;
  let pts = Array.isArray(src) ? src : src.samples || src.points || src.pts || src.route || src.path || src.data;
  if (!pts || !pts.length) return null;
  const xs = [], ys = [], ts = [];
  if (typeof pts[0] === 'number') { const step = src.stride || 2; for (let i = 0; i + 1 < pts.length; i += step) { xs.push(pts[i]); ys.push(pts[i + 1]); } }
  else for (const p of pts) {
    const x = Array.isArray(p) ? p[0] : p.x, y = Array.isArray(p) ? p[1] : p.y;
    if (Number.isFinite(x) && Number.isFinite(y)) { xs.push(x); ys.push(y); ts.push(p && Number.isFinite(p.t) ? p.t : NaN); }
  }
  const n = xs.length;
  if (n < 2) return null;
  const timed = ts.length === n && ts.every(Number.isFinite) && ts[n - 1] > ts[0];
  const f = new Float32Array(n);
  let len = 0;
  for (let i = 1; i < n; i++) { len += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]); f[i] = len; }
  for (let i = 0; i < n; i++) f[i] = timed ? (ts[i] - ts[0]) / (ts[n - 1] - ts[0]) : len ? f[i] / len : i / (n - 1);
  const marks = [];
  for (const m of (src.marks || [])) {
    const x = Array.isArray(m) ? m[0] : m.x, y = Array.isArray(m) ? m[1] : m.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = (xs[i] - x) ** 2 + (ys[i] - y) ** 2; if (d < bd) { bd = d; bi = i; } }
    marks.push({ x, y, type: (m && m.type) || '', kind: (m && m.kind) || '', f: f[bi] });
  }
  return { x: xs, y: ys, f, marks, cells: len };
}

/**
 * The sheet at n x n: fills from the full sheet when there is one (else flat paper), contours re-drawn one pixel
 * wide from the heights so they stay crisp however small the sheet is.
 */
export function thumbSheet(world, n, sheet = null) {
  const N = world.size, h = world.height, role = new Uint8Array(n * n), line_ = new Uint8Array(n * n);
  const step = N / n, small = n < 120, interval = (world.contourInterval || 10) * (small ? 16 : 10);      // index contours only, so the groove stays clear
  const lv = new Int16Array(n * n), hs = new Float32Array(n * n), water = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const fx = Math.min(N - 1.001, (x + 0.5) * step), fy = Math.min(N - 1.001, (y + 0.5) * step);
    const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, k = y0 * N + x0;
    const v = (h[k] * (1 - ax) + h[k + 1] * ax) * (1 - ay) + (h[k + N] * (1 - ax) + h[k + N + 1] * ax) * ay;
    const o = y * n + x;
    hs[o] = v; lv[o] = Math.floor(v / interval);
    let cover = world.cover[Math.round(fy) * N + Math.round(fx)];
    if ((cover === COVER.WOOD || cover === COVER.SNOW || cover === COVER.CRAG)) {     // no confetti: only solid patches
      let same = 0;
      for (let j = -3; j <= 3; j += 3) for (let i = -3; i <= 3; i += 3) if (world.cover[Math.max(0, Math.min(N - 1, Math.round(fy) + j)) * N + Math.max(0, Math.min(N - 1, Math.round(fx) + i))] === cover) same++;
      if (same < (small ? 7 : 5)) cover = COVER.MOOR;
    }
    let r = ROLE.BASE;
    if (cover === COVER.SHALLOW || cover === COVER.DEEP) { r = I.water; water[o] = 1; }
    else if (sheet) {
      const q = sheet.bare[((fy * sheet.W / N) | 0) * sheet.W + ((fx * sheet.W / N) | 0)];
      r = q === ROLE.LINE || q === ROLE.IDX || q === I.ink || q === I.magenta || q === ROLE.CLIFF ? ROLE.BASE : q;
      if (cover === COVER.CRAG && ((x + y) & 1)) r = ROLE.ROCK;
    } else if (cover === COVER.WOOD) r = I.wood; else if (cover === COVER.SNOW) r = I.snow; else if (cover === COVER.CRAG) r = ROLE.ROCK;
    role[o] = r;
  }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) {
    const o = y * n + x;
    const shore = water[o] !== water[o + 1] || water[o] !== water[o + n];
    if (!shore && (water[o] || (lv[o] === lv[o + 1] && lv[o] === lv[o + n]))) continue;
    if (!shore && Math.max(Math.abs(hs[o + 1] - hs[o]), Math.abs(hs[o + n] - hs[o])) > interval * (small ? 0.3 : 0.34)) continue;   // too steep to rule apart
    role[o] = ROLE.IDX; line_[o] = 1;
  }
  return { n, role, line: line_ };
}

export function createPlayback() {
  const tile = new Uint32Array(TILE * TILE);

  /** ignition time of every pixel: when the stone passes near, plus the time the light takes to run out to it */
  function prepare(route, thumb, worldSize, n) {
    const scale = n / worldSize;
    const P = [];
    for (let i = 0; i < route.x.length; i++) P.push(Math.round(route.x[i] * scale), Math.round(route.y[i] * scale));
    const groove = new Float32Array(n * n).fill(-1), ign = new Float32Array(n * n).fill(9);
    const K = 0.0021;                          // fraction of the track per pixel of spread
    for (let i = 1; i < route.x.length; i++) {
      const ax = P[i * 2 - 2], ay = P[i * 2 - 1], bx = P[i * 2], by = P[i * 2 + 1];
      const m = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) || 1;
      for (let s = 0; s <= m; s++) {
        const x = Math.round(ax + (bx - ax) * s / m), y = Math.round(ay + (by - ay) * s / m);
        if (x < 0 || y < 0 || x >= n || y >= n) continue;
        const k = y * n + x, f = route.f[i - 1] + (route.f[i] - route.f[i - 1]) * s / m;
        if (groove[k] < 0) groove[k] = f;
        if (f < ign[k]) ign[k] = f;
      }
    }
    const relax = (k, j, d) => { const v = ign[j] + d; if (v < ign[k]) ign[k] = v; };
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const k = y * n + x;
        if (x) relax(k, k - 1, K);
        if (y) { relax(k, k - n, K); if (x) relax(k, k - n - 1, K * 1.414); if (x < n - 1) relax(k, k - n + 1, K * 1.414); }
      }
      for (let y = n - 1; y >= 0; y--) for (let x = n - 1; x >= 0; x--) {
        const k = y * n + x;
        if (x < n - 1) relax(k, k + 1, K);
        if (y < n - 1) { relax(k, k + n, K); if (x) relax(k, k + n - 1, K * 1.414); if (x < n - 1) relax(k, k + n + 1, K * 1.414); }
      }
    }
    for (let k = 0; k < n * n; k++) if (ign[k] > 0.985) ign[k] = 0.985;      // the whole sheet is out by the last note
    return { groove, ign, P, scale };
  }

  /**
   * The blank sheet's record holds only what was printed: a disc of the survey's reach along the route (cells),
   * ragged at the edge. 1 = printed. Everything else stays white paper, so no two pressings look alike.
   */
  function printMask(pre, route, worldSize, n, reach) {
    const mask = new Uint8Array(n * n), r = reach * n / worldSize;
    for (let i = 0; i < route.x.length; i++) {
      const cx = route.x[i] * n / worldSize, cy = route.y[i] * n / worldSize;
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(n - 1, cy + r); y++) for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(n - 1, cx + r); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d < r - 2 || (d <= r && ((x * 3 + y * 5) & 3) < (r - d) * 2)) mask[y * n + x] = 1;
      }
    }
    pre.mask = mask;
    return pre;
  }

  /**
   * Draw the sheet with `route` played to fraction f (0..1) into fb at (ox,oy). Returns the stone's screen point.
   * done: 0..1 how far into "finished record" (groove inked, marks settled).
   */
  function drawSheet(fb, o) {
    const { thumb, pal, pre, route, f, ox, oy, t, done, quiet } = o;
    const n = thumb.n, day = quiet || pal.day;       // 'quiet': the pressed record, where nothing outshines the groove
    const { groove, ign } = pre;
    for (let y = 0; y < n; y++) {
      const Y = oy + y;
      if (Y < 0 || Y >= SH) continue;
      for (let x = 0; x < n; x++) {
        const k = y * n + x, r = thumb.role[k], age = f - ign[k];
        let c;
        // the unpressed side: black for one sleeve, lifted enough to tell the sheets apart when all eight lie out
        if (age < 0 && quiet === undefined && o.wait) c = o.wait[r];       // waiting its turn: its own colours, held down
        else if (age < 0) c = !o.lift ? (thumb.line[k] ? U.deepblue : r === I.water ? U.night : U.ink)
          : thumb.line[k] ? U.ash : r === I.water ? U.steelD : r === I.wood || r === ROLE.ROCK || r === I.snow ? U.slate : U.char;
        else if (thumb.line[k]) {
          c = age < 0.007 ? U.snow : age < 0.018 ? U.flame : age < 0.032 ? U.ember : age < 0.05 ? U.magenta : day[ROLE.IDX];
          if (done >= 1 && ((((x + y) >> 3) - Math.floor(t * 6)) & 15) === 0) c = U.magenta;      // the finished disc keeps turning
        } else c = age < 0.004 ? day[ROLE.LINE] : day[r];
        if (pre.mask && !pre.mask[k]) c = U.snow;                              // never printed: white paper, pressed or not
        const g = groove[k];
        if (g >= 0 && g <= f) {
          const h = f - g;
          c = quiet ? (h < 0.03 ? U.snow : h < 0.09 ? U.paper : U.flame) : h < 0.015 ? U.snow : h < 0.05 ? U.flame : h < 0.11 ? U.ember : U.magenta;
        }
        fb[Y * SW + ox + x] = c;
      }
    }
    // the groove's lip: one dark pixel below it, so it reads as cut and not drawn
    for (let y = quiet ? n : 1; y < n; y++) for (let x = 0; x < n; x++) {
      const k = y * n + x;
      if (groove[k] >= 0 || groove[k - n] < 0 || groove[k - n] > f) continue;
      const Y = oy + y;
      if (Y >= 0 && Y < SH) fb[Y * SW + ox + x] = U.ink;
    }
    // on the big record the groove is two pixels wide, inked either side
    if (quiet) {
      const lit = (x, y) => x >= 0 && y >= 0 && x < n && y < n && groove[y * n + x] >= 0 && groove[y * n + x] <= f;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        if (lit(x, y)) continue;
        const Y = oy + y;
        if (Y < 0 || Y >= SH) continue;
        if (lit(x - 1, y) || lit(x, y - 1)) fb[Y * SW + ox + x] = f - groove[lit(x - 1, y) ? y * n + x - 1 : (y - 1) * n + x] < 0.09 ? U.paper : U.flame;
        else if (lit(x + 1, y) || lit(x, y + 1) || lit(x - 2, y) || lit(x, y - 2)) fb[Y * SW + ox + x] = U.ink;
      }
    }
    // marks flare as the stone passes, then settle into a small sign
    for (const m of route.marks) {
      if (m.f > f + 1e-6) continue;
      const x = ox + Math.round(m.x * pre.scale), y = oy + Math.round(m.y * pre.scale), a = (f - m.f) / 0.09;
      const big = m.type === 'gate' || m.kind === 'gate' || m.type === 'poi' || m.kind === 'poi';
      const room = Math.min(x - ox, ox + n - 1 - x, y - oy, oy + n - 1 - y);
      if (a < 1) {
        const R = Math.min(room, 3 + a * (big ? 26 : 13) * (n < 120 ? 0.5 : 1));
        ring(fb, x, y, R, R, a < 0.35 ? U.snow : U.flame, 1 - a * 0.6);
        if (big) { ring(fb, x, y, R * 0.62, R * 0.62, U.magenta, 1 - a); for (let s = 3; s < Math.min(room, 3 + (1 - a) * 9); s++) { put(fb, x + s, y, U.snow); put(fb, x - s, y, U.snow); put(fb, x, y + s, U.snow); put(fb, x, y - s, U.snow); } }
      }
      // the settled sign: a little inked diamond, for the places and the gate only (bumps and skips just flare)
      if (!big) continue;
      const s = n >= 120 ? 3 : 2;
      for (let j = -s; j <= s; j++) for (let i = -s; i <= s; i++) {
        const d = Math.abs(i) + Math.abs(j);
        if (d <= s) put(fb, x + i, y + j, d === s ? U.ink : big && d === 0 ? U.magenta : U.flame);
      }
    }
    // the stone
    const xs = route.x, ys = route.y;
    let i = 1;
    while (i < xs.length - 1 && route.f[i] < f) i++;
    const span = route.f[i] - route.f[i - 1] || 1, a = clamp01((f - route.f[i - 1]) / span);
    const px = ox + Math.round((xs[i - 1] + (xs[i] - xs[i - 1]) * a) * pre.scale), py = oy + Math.round((ys[i - 1] + (ys[i] - ys[i - 1]) * a) * pre.scale);
    return [px, py, i];
  }

  function stone(fb, x, y, rot, t, r = 5.2) {
    tile.fill(0);
    rasterBoulder(tile, { rot, r, sx: 1, sy: 1, light: lightVector(315, 40), spinRate: 0, axis: [0, 1], time: t, rim: 0, halo: U.snow, ramp: 'gabbro' });
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) { const c = tile[j * TILE + i]; if (c >>> 24) put(fb, x - TILE / 2 + i, y - TILE / 2 + j, c); }
  }

  /** the little disc and arm in the margin: where we are in the side */
  function disc(fb, cx, cy, f, t, accent) {
    for (let y = -30; y <= 30; y++) for (let x = -30; x <= 30; x++) {
      const d = Math.hypot(x, y);
      if (d > 30) continue;
      let c = U.ink;
      if (d < 9) c = d < 2 ? U.ink : accent;
      else if (((d | 0) % 3) === 0) c = U.char;
      const a = Math.atan2(y, x) - t * 3.5;
      if (d >= 9 && d < 29 && Math.cos(a * 2) > 0.985) c = U.slate;                  // the sheen going round
      if (d >= 9 && d > 29 - f * 19) c = ((d | 0) % 3) === 0 ? U.magenta : c;        // groove already played
      if (d < 9 && d > 3 && Math.cos(Math.atan2(y, x) - t * 3.5) > 0.93) c = U.paper;
      put(fb, cx + x, cy + y, c);
    }
    const rr = 29 - f * 19, nx = cx + Math.round(rr * 0.707), ny = cy - Math.round(rr * 0.707);
    line(fb, cx + 34, cy - 30, nx, ny, U.fog);
    line(fb, cx + 34, cy - 29, nx, ny + 1, U.ash);
    for (const [i, j] of [[0, 0], [1, 0], [0, -1], [1, -1]]) put(fb, nx + i, ny + j, U.snow);
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) put(fb, cx + 34 + i, cy - 30 + j, U.ash);
  }

  return {
    /** the route fraction of the stone now: nearest point ahead of the last one to the sample, else u */
    fraction(route, sample, u) {
      if (!sample || !Number.isFinite(sample.x)) return u;
      let best = null, bd = 6;
      for (let i = 0; i < route.x.length; i++) {
        if (Math.abs(route.f[i] - u) > 0.3) continue;
        const d = Math.hypot(route.x[i] - sample.x, route.y[i] - sample.y) + Math.abs(route.f[i] - u) * 6;
        if (d < bd) { bd = d; best = route.f[i]; }
      }
      return best == null ? u : best;
    },
    prepare, printMask, drawSheet, stone, disc,
  };
}
