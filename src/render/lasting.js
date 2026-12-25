/**
 * What a woken place leaves behind on the sheet. Each POI type changes the map around itself in its own way and it
 * stays changed for the rest of the track: state.awake = [{ poiId, type, t }].
 *
 *   trig      sight-lines ruled to every other trig and summit
 *   cairn     the stones you knocked off lie where they fell
 *   lochan    mirror calm: the water takes the sky's colours
 *   waterfall its burn runs bright all the way down
 *   bothy     a lit window and warm paper round it
 *   stone     the contours within ~30 cells straighten into rings about it
 *   crag      a torn, misregistered strip of sheet
 *   summit    the whole hill's contours glow by height
 */
import { PAL_U32 as U, PAL_INDEX as I } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX, COVER } from '../world/codes.js';
import { ROLE } from './sheet.js';
import { put } from './pix.js';
import { paintLamp } from './lamp.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const hash = (a, b) => { let v = Math.imul(a + 11, 374761393) ^ Math.imul(b + 29, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return (v ^ (v >>> 16)) >>> 0; };

export function createLasting() {
  const burns = new Map(), born = new Map();
  let strip = null;
  const lamp = { world: null, camX: 0, camY: 0, x: 0, y: 0, r: 0, t: 0, tables: null };

  /**
   * The watercourse from a fall to the nearest loch (or off the sheet), as sheet px: a cheapest-path walk that keeps
   * to the burns, goes down where it can and pays dearly to climb. Never shorter than ~18 cells.
   */
  function burnOf(world, poi) {
    let path = burns.get(poi.id);
    if (path) return path;
    const N = world.size, h = world.height, stream = world.stream, cover = world.cover;
    const sx = Math.round(poi.x), sy = Math.round(poi.y), start = sy * N + sx;
    const best = new Float32Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1);
    const heap = [], cost = [];
    const push = (k, c) => {
      let i = heap.length; heap.push(k); cost.push(c);
      while (i > 0) { const p = (i - 1) >> 1; if (cost[p] <= c) break; heap[i] = heap[p]; cost[i] = cost[p]; i = p; }
      heap[i] = k; cost[i] = c;
    };
    const pop = () => {
      const top = heap[0], k = heap.pop(), c = cost.pop();
      if (heap.length) {
        let i = 0;
        for (;;) { let q = i * 2 + 1; if (q >= heap.length) break; if (q + 1 < heap.length && cost[q + 1] < cost[q]) q++; if (cost[q] >= c) break; heap[i] = heap[q]; cost[i] = cost[q]; i = q; }
        heap[i] = k; cost[i] = c;
      }
      return top;
    };
    best[start] = 0; push(start, 0);
    let end = start;
    while (heap.length) {
      const k = pop(), x = k % N, y = (k / N) | 0;
      const far = Math.hypot(x - sx, y - sy) > 18;
      if (far && (cover[k] === COVER.SHALLOW || cover[k] === COVER.DEEP || x < 2 || y < 2 || x > N - 3 || y > N - 3)) { end = k; break; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const j = ny * N + nx;
        const c = best[k] + (dx && dy ? 1.41 : 1) * (stream && stream[j] ? 0.2 : 1) + Math.max(0, h[j] - h[k]) * 0.6;
        if (c < best[j]) { best[j] = c; from[j] = k; push(j, c); }
      }
    }
    const cells = [];
    for (let k = end; k >= 0; k = from[k]) cells.push(k);
    cells.reverse();
    // ease the staircase: each point is the mean of its neighbours
    path = [];
    for (let i = 0; i < cells.length; i++) {
      let x = 0, y = 0, n = 0;
      for (let d = -2; d <= 2; d++) { const k = cells[Math.max(0, Math.min(cells.length - 1, i + d))]; x += k % N; y += (k / N) | 0; n++; }
      path.push(Math.round((x / n) * CELL_PX) + 2, Math.round((y / n) * CELL_PX) + 2);
    }
    burns.set(poi.id, path);
    return path;
  }

  const onScreen = (cx, cy, r) => cx + r >= 0 && cx - r < SW && cy + r >= 0 && cy - r < SH;

  const PAINT = {
    stone(c) {
      const { fb, sheet, cx, cy, camX, camY, lut, grow } = c;
      const R = 118 * grow, R2 = R * R, W = sheet.W;
      if (!onScreen(cx, cy, R)) return;
      const line_ = lut[ROLE.IDX], minor = lut[ROLE.LINE], paper = lut[ROLE.BASE];
      const x0 = Math.max(0, -camX, Math.floor(cx - R)), x1 = Math.min(SW - 1, W - 1 - camX, Math.ceil(cx + R));
      for (let y = Math.max(0, -camY, Math.floor(cy - R)); y <= Math.min(SH - 1, W - 1 - camY, Math.ceil(cy + R)); y++) {
        const dy = y - cy, mo = (camY + y) * W + camX;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx, d2 = dx * dx + dy * dy;
          if (d2 > R2) continue;
          const d = Math.sqrt(d2), r = sheet.role[mo + x];
          if (r === ROLE.LINE || r === ROLE.IDX) fb[y * SW + x] = paper;       // the old lines lift off
          if (r === I.ink || r === I.magenta || r === I.water) continue;
          if (d > 14 && ((d + 0.5) % 10) < 1) fb[y * SW + x] = (((d + 0.5) / 10) | 0) % 4 === 0 ? line_ : minor;
        }
      }
    },
    summit(c) {
      const { fb, sheet, cx, cy, camX, camY, baked, t, grow } = c;
      const R = 140 * grow, R2 = R * R, W = sheet.W;
      if (!onScreen(cx, cy, R)) return;
      const top = c.topLvl, ramp = [U.snow, U.flame, U.flame, U.lamp, U.lamp, U.ember, U.ember, U.rust, U.heather];
      const phase = Math.floor(t * 3);
      const x0 = Math.max(0, -camX, Math.floor(cx - R)), x1 = Math.min(SW - 1, W - 1 - camX, Math.ceil(cx + R));
      for (let y = Math.max(0, -camY, Math.floor(cy - R)); y <= Math.min(SH - 1, W - 1 - camY, Math.ceil(cy + R)); y++) {
        const dy = y - cy, mo = (camY + y) * W + camX;
        for (let x = x0; x <= x1; x++) {
          const m = mo + x, v = baked.lvl[m];
          if (!v) continue;
          const dx = x - cx;
          if (dx * dx + dy * dy > R2) continue;
          const down = top - v;
          if (down < 0 || down >= 36) continue;
          const k = down >> 2;
          fb[y * SW + x] = ((down + phase) % 9 === 0) ? U.snow : ramp[k];
        }
      }
    },
    lochan(c) {
      const { fb, sheet, cx, cy, camX, camY, night, t, grow } = c;
      const R = 70 * grow, R2 = R * R, W = sheet.W;
      if (!onScreen(cx, cy, R)) return;
      const sky = night > 0.6 ? [U.deepblue, U.deepblue, U.steelD, U.dusk, U.steelD, U.deepblue] : night > 0.2 ? [U.dusk, U.heather, U.ember, U.lamp, U.bolt, U.paleblue] : [U.paleblue, U.frost, U.snow, U.frost, U.paleblue, U.ice];
      const x0 = Math.max(0, -camX, Math.floor(cx - R)), x1 = Math.min(SW - 1, W - 1 - camX, Math.ceil(cx + R));
      for (let y = Math.max(0, -camY, Math.floor(cy - R)); y <= Math.min(SH - 1, W - 1 - camY, Math.ceil(cy + R)); y++) {
        const dy = y - cy, wy = camY + y, mo = wy * W + camX, band = sky[((wy >> 2) % sky.length + sky.length) % sky.length];
        for (let x = x0; x <= x1; x++) {
          const r = sheet.role[mo + x];
          if (r !== I.water && r !== I.waterDeep) continue;
          const dx = x - cx;
          if (dx * dx + dy * dy > R2) continue;
          let col = band;
          if (night > 0.6 && (hash(camX + x, wy) % 97) === 0) col = ((hash(x, y) >> 3) + Math.floor(t)) % 5 === 0 ? U.snow : U.ice;
          fb[y * SW + x] = r === I.waterDeep ? U.snow : col;
        }
      }
    },
    bothy(c) {
      const { fb, cx, cy, camX, camY, world, t, grow, lamps, poi } = c;
      if (!lamps || !onScreen(cx, cy, 70)) return;
      // lamplight out of the door, in the same three steps as the stone's own lamp
      lamp.world = world; lamp.camX = camX; lamp.camY = camY; lamp.x = Math.round(cx); lamp.y = Math.round(cy) + 6; lamp.r = (lamps.dark ? 38 : 28) * grow; lamp.t = t;
      lamp.tables = lamps.dark ? lamps.night : lamps.day;
      paintLamp(fb, lamp);
      // the trodden way to the door, lit: flags of light walking home
      const N = world.size, h = world.height;
      const x = Math.max(3, Math.min(N - 4, Math.round(poi.x))), y = Math.max(3, Math.min(N - 4, Math.round(poi.y)));
      const gx = h[y * N + x + 3] - h[y * N + x - 3], gy = Math.max(Math.abs(h[(y + 3) * N + x] - h[(y - 3) * N + x]), 1);
      const lean = Math.max(-0.9, Math.min(0.9, -gx / (Math.abs(gx) + gy)));
      const walk = Math.floor(t * 5);
      for (let k = 0; k < Math.round(13 * grow); k++) {
        const px = Math.round(cx + lean * k * 4 + Math.sin(k * 0.7) * 3), py = Math.round(cy + 10 + k * 4);
        const hot = (((k + walk) % 6) + 6) % 6 === 0;
        for (let i = -1; i <= 2; i++) put(fb, px + i, py + 1, U.ink);
        put(fb, px - 1, py, U.ink); put(fb, px + 2, py, U.ink);
        put(fb, px, py, hot ? U.snow : U.flame); put(fb, px + 1, py, hot ? U.flame : U.lamp);
      }
      // peat smoke from the lum
      for (let k = 0; k < 4; k++) {
        const a = ((t * 0.35 + k / 4) % 1 + 1) % 1, rad = 1 + Math.round(a * 3);
        const px = Math.round(cx + 8 + a * 14 + Math.sin(a * 7 + k) * 2), py = Math.round(cy - 20 - a * 26);
        for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) {
          const d = i * i + j * j;
          if (d > rad * rad + 1) continue;
          if (a > 0.6 && ((i + j) & 1)) continue;
          put(fb, px + i, py + j, d >= rad * rad - 1 ? U.slate : j < 0 ? U.fog : U.rock);
        }
      }
    },
    crag(c) {
      const { fb, cx, cy, camX, camY, seed, grow, baked } = c;
      if (!onScreen(cx, cy, 100) || grow <= 0) return;
      const y0 = Math.round(cy - 17), H = 15, x0 = Math.round(cx - 70), x1 = Math.round(cx + 62);
      const slip = Math.round(9 * grow), drop = Math.round(3 * grow), ghost = c.lut[ROLE.LINE];
      const a = Math.max(0, x0), b = Math.min(SW, x1);
      if (b - a < 8) return;
      // the two torn edges, fixed to the sheet: long teeth with a fine fray
      const tooth = (x, k) => { const w = x + camX, q = w >> 3, f = (w & 7) / 8; return Math.round(((hash(q, k) % 9) * (1 - f) + (hash(q + 1, k) % 9) * f) - 4) + ((hash(w, k + 1) & 3) === 0 ? 1 : 0); };
      const sy0 = Math.max(0, y0 - 8), sy1 = Math.min(SH, y0 + H + 14);
      if (sy1 <= sy0) return;
      if (!strip || strip.length < SW * 48) strip = new Uint32Array(SW * 48);
      strip.set(fb.subarray(sy0 * SW, sy1 * SW), 0);
      const src = (x, y) => (x < 0 || x >= SW || y < sy0 || y >= sy1 ? 0 : strip[(y - sy0) * SW + x]);
      const lvl = baked.lvl, W = baked.W;
      for (let x = a; x < b; x++) {
        const end = Math.min(1, Math.min(x - x0, x1 - x) / 14);         // the tear closes at each end
        const top = y0 + tooth(x, seed), bot = y0 + Math.round(H * end) + tooth(x, seed + 7);
        if (bot - top < 3) continue;
        const d = Math.round(drop * end), s = Math.round(slip * end);
        for (let y = Math.max(sy0, top); y < Math.min(sy1, bot + d); y++) {
          const v = src(x - s, y - d);
          if (v) fb[y * SW + x] = v;
          // the second plate has slipped: every contour printed again, a few pixels out
          const wx = camX + x - s - 3, wy = camY + y - d - 2;
          if (wx >= 0 && wy >= 0 && wx < W && wy < W && lvl[wy * W + wx]) fb[y * SW + x] = ghost;
        }
        // the lifted lip throws a shadow, then the white fibres of the paper
        const fray = 1 + (hash(x + camX, seed + 3) % 3);
        for (let k = 0; k < fray + 1; k++) if (top + k >= 0 && top + k < SH) fb[(top + k) * SW + x] = U.snow;
        if (top + fray + 1 >= 0 && top + fray + 1 < SH) fb[(top + fray + 1) * SW + x] = U.ash;
        if (top - 1 >= 0 && top - 1 < SH) fb[(top - 1) * SW + x] = U.ink;
        const yb = bot + d;
        if (yb >= 0 && yb + 2 < SH) {
          fb[yb * SW + x] = U.snow; if (hash(x + camX, seed + 5) & 1) fb[(yb - 1) * SW + x] = U.snow;
          fb[(yb + 1) * SW + x] = U.ink; fb[(yb + 2) * SW + x] = U.slate;
        }
      }
    },
    cairn(c) {
      const { fb, cx, cy, seed, grow } = c;
      if (!onScreen(cx, cy, 44)) return;
      for (let k = 0; k < 18; k++) {
        const h = hash(k, seed), a = (h % 628) / 100, d = (11 + ((h >>> 10) % 27)) * grow;
        const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d * 0.7), big = k % 3 === 0 ? 1 : 0;
        for (let i = -1; i <= 2 + big; i++) put(fb, x + i, y + 2 + big, U.ink);
        for (let j = -big; j <= 1; j++) for (let i = -big; i <= 1 + big; i++) put(fb, x + i, y + j, j < 0 || (big && j === 0 && i < 0) ? U.fog : i > 0 ? U.slate : U.rock);
        put(fb, x - big - 1, y, U.ink); put(fb, x + 2 + big, y, U.ink); put(fb, x, y - big - 1, U.ink); put(fb, x + 1, y - big - 1, U.ink);
      }
    },
    trig(c) {
      const { fb, cx, cy, camX, camY, world, poi, t, grow, night } = c;
      const col = night > 0.5 ? U.flame : U.magenta, col2 = night > 0.5 ? U.snow : U.ink;
      for (const q of world.pois || []) {
        if (q === poi || (q.type !== 'trig' && q.type !== 'summit')) continue;
        const qx = q.x * CELL_PX + 2 - camX, qy = q.y * CELL_PX + 2 - camY;
        const dx = qx - cx, dy = qy - cy, len = Math.hypot(dx, dy);
        if (len < 1) continue;
        const n = Math.floor(len * grow), steep = Math.abs(dy) > Math.abs(dx);
        // a ruled line, two plates wide, unlike any path: solid colour with light running out along it
        for (let s = 9; s < n; s++) {
          const x = Math.round(cx + dx * s / len), y = Math.round(cy - 6 + (dy + 6) * s / len);
          if (x < 0 || y < 0 || x >= SW || y >= SH) continue;
          const k = (((s - Math.floor(t * 40)) % 48) + 48) % 48;
          put(fb, x, y, k < 7 ? U.snow : col);
          put(fb, x + (steep ? 1 : 0), y + (steep ? 0 : 1), col2);
          if (s % 24 === 0) for (let j = -3; j <= 3; j++) put(fb, x + (steep ? j : 0), y + (steep ? 0 : j), col);
        }
      }
    },
    waterfall(c) {
      const { fb, camX, camY, world, poi, t, grow } = c;
      const p = burnOf(world, poi);
      const n = Math.max(2, Math.floor((p.length / 2) * grow));
      let s = 0;
      for (let k = 1; k < n; k++) {
        const ax = p[k * 2 - 2] - camX, ay = p[k * 2 - 1] - camY, bx = p[k * 2] - camX, by = p[k * 2 + 1] - camY;
        const m = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) || 1;
        for (let i = 0; i < m; i++, s++) {
          const x = Math.round(ax + (bx - ax) * i / m), y = Math.round(ay + (by - ay) * i / m);
          if (x < -2 || y < -2 || x > SW + 2 || y > SH + 2) continue;
          const q = (((s - Math.floor(t * 34)) % 16) + 16) % 16;
          const col = q < 4 ? U.snow : q < 9 ? U.ice : U.waterDeep;
          put(fb, x - 1, y, U.waterInk); put(fb, x + 2, y, U.waterInk);
          put(fb, x, y, col); put(fb, x + 1, y, col); put(fb, x, y + 1, col);
        }
      }
    },
  };
  // order: ground repaints first, marks on top
  const ORDER = ['stone', 'bothy', 'lochan', 'summit', 'waterfall', 'trig', 'cairn', 'crag'];
  const ctx = {};

  return {
    clear() { burns.clear(); born.clear(); },
    paint(fb, o) {
      const { world, awake, camX, camY, clock } = o;
      if (!awake || !awake.length) return;
      for (const type of ORDER) {
        for (let i = 0; i < awake.length; i++) {
          const a = awake[i];
          const poi = (world.pois || []).find((q) => q.id === a.poiId);
          if (!poi || (a.type || poi.type) !== type) continue;
          let t0 = born.get(poi.id);
          if (t0 === undefined) born.set(poi.id, (t0 = clock));
          const sx = poi.x * CELL_PX + 2, sy = poi.y * CELL_PX + 2;
          ctx.fb = fb; ctx.sheet = o.sheet; ctx.baked = o.baked; ctx.lut = o.lut; ctx.lamps = o.lamps; ctx.night = o.night; ctx.world = world; ctx.poi = poi;
          ctx.camX = camX; ctx.camY = camY; ctx.cx = sx - camX; ctx.cy = sy - camY; ctx.t = clock;
          ctx.grow = o.still ? 1 : clamp01(0.15 + (clock - t0) / 1.6);
          ctx.seed = hash(Math.round(poi.x), Math.round(poi.y));
          if (type === 'summit') {
            const wx = Math.round(poi.x), wy = Math.round(poi.y);
            const h = world.height[wy * world.size + wx] || 0;
            ctx.topLvl = Math.floor(h / (world.contourInterval || 10)) + 201;
          }
          PAINT[type](ctx);
        }
      }
    },
  };
}
