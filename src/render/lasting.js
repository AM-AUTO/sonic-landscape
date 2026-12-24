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
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX } from '../world/codes.js';
import { ROLE } from './sheet.js';
import { put } from './pix.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const hash = (a, b) => { let v = Math.imul(a + 11, 374761393) ^ Math.imul(b + 29, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return (v ^ (v >>> 16)) >>> 0; };

export function createLasting() {
  const burns = new Map(), born = new Map();
  const scratch = new Uint32Array(SW);

  /** steepest-descent path from a fall, in sheet px */
  function burnOf(world, poi) {
    let path = burns.get(poi.id);
    if (path) return path;
    const N = world.size, h = world.height;
    path = [];
    let x = Math.round(poi.x), y = Math.round(poi.y);
    const seen = new Set();
    for (let step = 0; step < 110; step++) {
      path.push(x * CELL_PX + 2, y * CELL_PX + 2);
      seen.add(y * N + x);
      let best = null, bh = Infinity;
      for (let r = 1; r <= 3 && !best; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 1 || ny < 1 || nx >= N - 1 || ny >= N - 1 || seen.has(ny * N + nx)) continue;
        const v = h[ny * N + nx] - (world.stream && world.stream[ny * N + nx] ? 3 : 0);
        if (v < bh && h[ny * N + nx] <= h[y * N + x] + 1.5) { bh = v; best = [nx, ny]; }
      }
      if (!best) break;
      [x, y] = best;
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
      const { fb, sheet, cx, cy, camX, camY, night, grow } = c;
      const R = 40 * grow, R2 = R * R, W = sheet.W;
      if (!onScreen(cx, cy, R)) return;
      const base = night > 0.6 ? U.rust : U.flame, shade = night > 0.6 ? U.blood : U.lamp, rim = night > 0.6 ? U.lamp : U.ember;
      const x0 = Math.max(0, -camX, Math.floor(cx - R)), x1 = Math.min(SW - 1, W - 1 - camX, Math.ceil(cx + R));
      for (let y = Math.max(0, -camY, Math.floor(cy - R)); y <= Math.min(SH - 1, W - 1 - camY, Math.ceil(cy + R)); y++) {
        const dy = y - cy, mo = (camY + y) * W + camX;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx, d2 = dx * dx + dy * dy * 1.6;
          if (d2 > R2) continue;
          const r = sheet.role[mo + x];
          if (r === ROLE.BASE) fb[y * SW + x] = d2 > R2 * 0.86 ? rim : base;
          else if (r === ROLE.SHADE || r === ROLE.DEEP) fb[y * SW + x] = shade;
        }
      }
    },
    crag(c) {
      const { fb, cx, cy, camX, seed, grow } = c;
      const h = 17, y0 = Math.round(cy - 20), dx = Math.round(9 * grow);
      if (!onScreen(cx, cy, 90) || dx === 0) return;
      for (let j = 0; j < h; j++) {
        const y = y0 + j;
        if (y < 1 || y >= SH - 1) continue;
        const jag = (hash(j >> 1, seed) % 7) - 3;
        const a = Math.max(0, Math.round(cx - 66 + jag * 3)), b = Math.min(SW, Math.round(cx + 58 + jag * 4));
        if (b - a < 4) continue;
        scratch.set(fb.subarray(y * SW + a, y * SW + b), 0);
        for (let x = a; x < b; x++) {
          const k = x - a - dx;
          let col = k >= 0 ? scratch[k] : U.paper;
          // the second colour plate printed out of register
          if (((x + camX) & 1) === 0 && k + 3 < b - a && k >= 0 && scratch[k + 3] !== scratch[k]) col = U.magenta;
          if (j === 0 || j === h - 1) col = (hash(x + camX, j) & 3) ? U.ink : U.snow;
          fb[y * SW + x] = col;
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
        const n = Math.floor(len * grow);
        for (let s = 10; s < n; s++) {
          const x = Math.round(cx + dx * s / len), y = Math.round(cy - 6 + (dy + 6) * s / len);
          if (x < 0 || y < 0 || x >= SW || y >= SH) continue;
          const ph = (s - Math.floor(t * 14)) % 12;
          const k = ph < 0 ? ph + 12 : ph;
          if (k < 6) put(fb, x, y, col);
          else if (k === 8) put(fb, x, y, col2);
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
          ctx.fb = fb; ctx.sheet = o.sheet; ctx.baked = o.baked; ctx.lut = o.lut; ctx.night = o.night; ctx.world = world; ctx.poi = poi;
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
