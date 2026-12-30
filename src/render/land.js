/**
 * The land, drawn. Greys and one signal colour, from the buffers of relief.js.
 *
 *   sharp where you attend   lines are whole near the stone; past that the picture streaks away from it, more with speed
 *   red is now               the line of all ground at the stone's own height, the place just struck
 *   marks stay               the stone scores the ground, and hard landings leave craters, for the rest of the level
 *   things stand             landmarks are the parts you strike, drawn where they are, as tall as they look
 *   it breathes              storm 0 to 1: at 0 the sheet is nearly bare and still, at 1 it tilts, tears and is scored all over
 *
 * Each glen is a different instrument pointed at the same land (GLENS).
 */
import { SCREEN_W as SW, SCREEN_H as SH, COVER } from '../world/codes.js';
import { PAL_U32 as U } from './palette.js';
import { LIGHTS, DYES, ramp, u32 } from './lights.js';
import { createRelief } from './relief.js';
import { dykesOf } from '../game/loose.js';
import { FIGURES, FRONT } from './figures.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), mix = (a, b, t) => a + (b - a) * t;
const hash = (a, b) => { let v = Math.imul((a | 0) + 17, 374761393) ^ Math.imul((b | 0) + 41, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
const B8 = (() => { let a = [[0]]; for (let n = 1; n < 8; n *= 2) { const b = []; for (let y = 0; y < n * 2; y++) { b.push([]); for (let x = 0; x < n * 2; x++) b[y].push(4 * a[y % n][x % n] + [0, 2, 3, 1][((y / n) | 0) * 2 + ((x / n) | 0)]); } a = b; } return new Float32Array(a.flat().map((v) => (v + 0.5) / 64)); })();
const NEUTRAL = [U.ink, U.char, U.slate, U.ash, U.rock, U.fog, U.snow];
const LIGHT = [U.snow, U.fog, U.rock, U.ash, U.slate, U.char, U.ink];
const RED = U.ember, M = 4;                                                                // marks to a cell

/** sky: [at the horizon, overhead] in greys 0-6; air: how far haze lifts the distance; from: where it starts; view: see relief.js */
export const GLENS = Object.freeze({
  corryvreckan: { mode: 'sonar', sky: [0, 0], air: 0, view: { up: 1.8 }, body: 0, top: 'round' },
  cruachan: { mode: 'card', sky: [1.5, 0], air: 1, from: 130, view: { up: 2.3, camH: 21 }, body: 1, top: 'flat', tall: 1.5 },
  lyon: { mode: 'strata', sky: [4.6, 3.4], air: 3.4, from: 70, view: { up: 1.9 }, body: 0, top: 'split' },
  cuillin: { mode: 'ridge', sky: [4.2, 1.6], air: 0, view: { up: 2.9, camH: 16 }, body: 0, top: 'spike', tall: 1.4 },
  rannoch: { mode: 'void', sky: [3.7, 1.3], air: 3.4, from: 34, view: { up: 1.6, camH: 17, far: 150 }, body: 0, top: 'round', tall: 1.8 },
  cairngorm: { mode: 'white', sky: [0, 0.6], air: 0, view: { up: 1.8 }, body: 5, top: 'round', white: true },
  coe: { mode: 'layers', sky: [5.2, 3.2], air: 4.4, from: 34, view: { up: 2.1, camH: 20 }, body: 0, top: 'lean', tall: 1.4 },
  nevis: { mode: 'lamp', sky: [0.35, 0], air: 0, view: { up: 1.9, camH: 21 }, body: 0, top: 'spike' },
});

const post = (id, x, y, z, r) => ({ id, kind: 'stone', x, y, z, r });
/** landmarks too small to have been built as places */
const PLAIN = {
  trig: (x, y) => [post(0, x, y, 1.3, 0.45)], cairn: (x, y) => [post(0, x - 0.7, y, 0.6, 0.7), post(1, x + 0.6, y + 0.2, 0.9, 0.6), post(2, x, y - 0.5, 1.3, 0.5)], stone: (x, y) => [post(0, x, y, 2.4, 0.6)],
  bothy: (x, y) => [post(0, x, y, 0.8, 1.6)], summit: (x, y) => [post(0, x, y, 2.6, 0.18)], crag: (x, y) => [post(0, x - 1, y, 1.8, 1), post(1, x + 0.9, y, 1.2, 0.9)],
  lochan: (x, y) => [{ id: 0, kind: 'islet', x, y, z: 0, r: 2.4 }], waterfall: (x, y) => [post(0, x - 0.7, y, 1.7, 0.15), post(1, x, y, 2.1, 0.15), post(2, x + 0.7, y, 1.5, 0.15)],
};

/** angle (0-815) and distance of every offset from a point, y stretched as the streaks are; a table, because it is asked for every pixel */
const PW = SW * 2, PH = SH * 2, ANGLE = new Uint16Array(PW * PH), DIST = new Float32Array(PW * PH);
for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) { const dx = x - SW, dy = (y - SH) * 1.25; ANGLE[y * PW + x] = (Math.atan2(dy, dx) * 130 + 408) | 0; DIST[y * PW + x] = Math.sqrt(dx * dx + dy * dy); }

export function createLand() {
  const R = createRelief(), { mx, my, mz, mh, cam } = R, n = SW * SH, back = new Uint32Array(n), pull = new Float32Array(820), p0 = {}, p1 = {}, bits = [], rings = [];
  let crane = 0, w = null, N = 0, id = '', g = GLENS.corryvreckan, G = NEUTRAL, D = NEUTRAL, scar = null, cover = null, yaw = 0, last = null, order = [], keep = null, whirl = null, hitT = new Map(), shock = -9, wakeT = -9, wakeAt = null, storm = 0, tilt = 0, types = new Map(), held = new Uint32Array(n), heldFor = null;

  function reset(world, spawnYaw) {
    w = world; N = w.size; cover = w.cover; id = w.level && GLENS[w.level.id] ? w.level.id : 'corryvreckan'; g = GLENS[id]; G = g.white ? LIGHT : LIGHTS[id] ? LIGHTS[id].map(u32) : NEUTRAL; D = ramp(DYES[id], !!g.white).map(u32); scar = new Uint8Array((N * M) ** 2); last = null; bits.length = rings.length = 0; hitT = new Map(); shock = wakeT = -9; storm = tilt = 0; heldFor = null; types = new Map((w.pois || []).map((q) => [q.id, q]));
    R.reset(w, g.view); const built = new Set((w.structures || []).map((q) => q.poiId));
    order = (w.structures || []).concat(dykesOf(w), (w.pois || []).filter((q) => !built.has(q.id)).map((q) => ({ poiId: q.id, plain: true, x: q.x + 0.5, y: q.y + 0.5, r: 2, parts: PLAIN[q.type] ? PLAIN[q.type](q.x + 0.5, q.y + 0.5) : [{ id: 0, kind: 'stone', x: q.x + 0.5, y: q.y + 0.5, z: 1.5, r: 0.5 }] }))).map((q) => ({ s: q })); whirl = (w.level && w.level.physics && w.level.physics.whirl) || null;
    if (spawnYaw !== undefined) yaw = spawnYaw;
  }
  /** the camera swings round behind the way the stone is going; rolling back towards it hardly turns it */
  function turn(vx, vy, dt) {
    const v = Math.hypot(vx, vy); if (v < 1.5) return yaw; let d = Math.atan2(vx, -vy) - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    const hold = Math.abs(d) > 2.5 ? 0.35 : 1; yaw += clamp(d, -1.2, 1.2) * hold * Math.min(1, v / 9) * Math.min(dt, 0.05) * 1.5; return yaw;
  }
  function mark(x, y, r, v) {
    const S = N * M, cx = x * M, cy = y * M; for (let j = Math.floor(cy - r); j <= cy + r; j++) for (let i = Math.floor(cx - r); i <= cx + r; i++) if (i >= 0 && j >= 0 && i < S && j < S && (i - cx) ** 2 + (j - cy) ** 2 <= r * r) { const q = j * S + i; if (scar[q] < v) scar[q] = v; }
  }
  function burst(x, y, count, power = 1) { for (let i = 0; i < count && bits.length < 260; i++) { const a = Math.random() * 6.283, s = (1 + Math.random() * 5) * power; bits.push({ x, y, u: 0.6, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vu: (3 + Math.random() * 7) * power, t: 0.5 + Math.random() * 0.8 }); } }
  function ring(x, y, clock, r = 9, dur = 0.9) { rings.push({ x, y, t: clock, r, dur }); if (rings.length > 8) rings.shift(); }
  function impact(x, y, power, clock) { shock = clock; mark(x, y, 2 + power * 7, 255); burst(x, y, 8 + Math.round(power * 26), 0.7 + power); if (!g.white || power > 0.4) ring(x, y, clock, 5 + power * 12, 0.7); }
  function struck(key, clock) { hitT.set(key, clock); }
  function wake(x, y, clock, type) { wakeT = clock; wakeAt = { x, y, f: FRONT[type] || FRONT.lochan, h: R.at(x, y) }; }
  const frontAt = (X, Y, h) => { const x = X - wakeAt.x, y = Y - wakeAt.y; return wakeAt.f(Math.sqrt(x * x + y * y), x, y, h - wakeAt.h); };

  /** s: { x, y, z, vx, vy, clock, beat, dt, still, grip, structures, lamp, wind, open, night } */
  function paint(fb, s) {
    const { clock } = s, speed = Math.hypot(s.vx, s.vy), t = s.still ? 0 : clock;
    if (s.aim && !s.still) { const d = Math.atan2(Math.sin(s.aim.yaw - yaw), Math.cos(s.aim.yaw - yaw)); yaw += d * (1 - Math.exp(-Math.min(s.dt, 0.05) * 5)); } else if (!s.still) turn(s.vx, s.vy, s.dt);
    storm = s.still ? 0.3 : s.storm ?? 0.5; tilt += ((s.still || s.calm ? 0 : Math.sin(s.beat * 0.3927) * 0.13 * clamp((storm - 0.45) / 0.55, 0, 1)) - tilt) * (1 - Math.exp(-Math.min(s.dt || 0, 0.05) * 3));
    crane += ((s.aim ? 0.35 + 0.65 * s.aim.power : s.z > 2 ? 0.45 : 0) - crane) * (1 - Math.exp(-Math.min(s.dt, 0.05) * 3));
    if (!s.still && last && s.z < 0.1) { const d = Math.hypot(s.x - last.x, s.y - last.y); if (d < 4) for (let i = 0; i <= d * 4; i++) mark(mix(last.x, s.x, i / (d * 4 + 1)), mix(last.y, s.y, i / (d * 4 + 1)), 0.8 + Math.min(0.6, speed * 0.03), 160); } last = s.z < 0.1 ? { x: s.x, y: s.y } : null;
    R.cast(s.x, s.y, yaw, s.still ? 1 : 1 - Math.exp(-Math.max(s.dt, 0) * 2.2), (s.still ? 1 : 0.8 + 0.55 * storm) + 0.8 * crane);      // calm lies low under a big sky; a storm lifts off the ground and fills the sheet with it
    ground(fb, s, t);
    gate(fb, s);
    stanes(fb, s); if (s.power === 'thunner' && !s.still) reachRing(fb, s);
    bodies(fb, s, t);
    streak(fb, s, speed);
    motes(fb, s, t);
    if (!s.still && !s.calm) wreck(fb, s);
    const e = R.project(s.x, s.y, 0, p0), age = clock - shock; if (age >= 0 && age < 0.22 && !s.still && !s.calm) shear(fb, clock, 1 - age / 0.22);
    if (e) s.stone(fb, e);                                                               // whatever tears or stands in front, never the stone
  }

  function ground(fb, s, t) {
    const me = R.at(s.x, s.y), px = s.x, py = s.y, S = N * M, mode = g.mode, wa = s.clock - wakeT, front = wa >= 0 && wa < 5 ? (s.calm ? wa * 52 : Math.floor(wa * 7) * 7.4 + 3) : -1, H = cam.horizon, [low, high] = g.sky;
    const speed = Math.hypot(s.vx, s.vy), hx = speed > 1 ? s.vx / speed : cam.fx, hy = speed > 1 ? s.vy / speed : cam.fy, ping = s.still ? 40 : ((s.beat / 4 % 1 + 1) % 1) * 150, known = s.grip || 0;
    const wild = clamp((storm - 0.12) / 0.6, 0, 1), reach = ((mode === 'void' ? 17 : 27) + 16 * known) * (0.62 + 0.75 * wild), busy = 0.05 + 0.95 * wild, seen = 0.12 + 1.1 * wild, tick = Math.floor(s.beat || 0), far = cam.V.far, from = g.from || 60;
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
      const q = y * SW + x, b = B8[(y & 7) * 8 + (x & 7)], z = mz[q];
      if (!z) { fb[q] = G[clamp((mix(low, high, clamp((H - y) / 110 + 0.25, 0, 1)) + b) | 0, 0, 6)]; if (wild > 0.7 && !s.calm && !s.still && hash(y >> 1, tick) < (wild - 0.7) * 0.5 && hash(x >> 4, y + tick) < 0.6) fb[q] = G[g.white ? 2 : 3]; else if (low === 0 && !g.white && hash(x + ((cam.yaw * 180) | 0), y) < 0.0016) fb[q] = G[3]; continue; }
      const X = mx[q], Y = my[q], h = mh[q], dx = X - px, dy = Y - py, d = Math.sqrt(dx * dx + dy * dy), off = X < 1 || Y < 1 || X > N - 2 || Y > N - 2, cv = off ? -1 : cover[(Y | 0) * N + (X | 0)], wet = cv === COVER.DEEP || cv === COVER.SHALLOW;
      const zr = x + 1 < SW ? mz[q + 1] : z, zd = y + 1 < SH ? mz[q + SW] : z, zu = y ? mz[q - SW] : z, solid = zr && zd && Math.abs(zr - z) < 3 + z * 0.05 && Math.abs(zd - z) < 3 + z * 0.05, hr = solid ? mh[q + 1] : h, hd = solid ? mh[q + SW] : h;
      let L = clamp(1.35 - d / reach, 0, 1); const wide = front > 0 ? clamp(1 - Math.abs(frontAt(X, Y, h) - front) / 46, 0, 1) * clamp((5 - wa) / 2, 0, 1) : 0; if (wide > L) L = wide;
      const haze = g.air * Math.pow(clamp((z - from) / (far * 0.62), 0, 1), 0.75), up = h > me;
      let c = haze, lines = 1, dye = false;
      if (off) { lines = 0.25; c = g.white ? 0 : haze; if (hash(X, Y) < 0.04) c += 1; } else switch (mode) {
        case 'sonar': {                                                                    // nothing but returns; a ping runs out over the real shape of the ground
          const r = Math.abs(d - ping), lit = r < 5 ? 1 - r / 5 : 0, tail = d < ping ? clamp(1 - (ping - d) / 70, 0, 1) : 0; lines = 0.8;
          if (wet) {
            const wx = whirl ? X - whirl.x : X, wy = whirl ? Y - whirl.y : Y, e = Math.sqrt(wx * wx + wy * wy) + 1, arc = ((Math.atan2(wy, wx) * 40.74 + 256 + e * 1.4 + t * (6 + 160 / (e + 5))) % 256) | 0, v = hash(arc, (e * 1.6) | 0); const arm = whirl && e < 80 ? Math.abs((((Math.atan2(wy, wx) * 5 / 6.283 + Math.log(e) * 1.9 + t * 0.5) % 1) + 1) % 1 - 0.5) * 2 : 1; c = arm < 0.16 * (1 - e / 90) + 0.05 ? 6 : v < 0.03 + 0.2 * clamp(1 - e / 70, 0, 1) + tail * 0.1 ? (z < 90 ? 4 : 3) : 0; lines = 0; dye = true; break;
          }
          const v = hash(X * 9, Y * 9), slope = Math.min(1, (Math.abs(hr - h) + Math.abs(hd - h)) * 0.12); c = v < 0.006 + (0.05 * tail + lit * 0.45) * (0.35 + slope) ? (lit > 0.3 ? 6 : 3) : 0; break;
        }
        case 'card': {                                                                     // the hill as punched card: rows of height, holes by its own binary
          const size = z < 80 ? 1 : z < 160 ? 2 : 4, row = Math.floor(h / (14 * size)), u = X * 0.55 / size, col = Math.floor(u), byte = Math.imul(row + 7, 2654435) >>> 5, on = (byte >> (((col % 8) + 8) % 8)) & 1, hole = h - row * 14 * size < 9 * size && u - col < 0.72; lines = 0.25;
          const lane = Math.abs(dx * hy - dy * hx) < 2.2 + d * 0.04 && dx * hx + dy * hy > 0;
          // poured: lit by its slope, with the boards of the shuttering left on it and grit in it
          const face = clamp(0.5 + ((hr - h) * 0.05 - (hd - h) * 0.035) * (z / 40), 0, 1), board = !((((h / 7) | 0) + col) % 5) ? 0.35 : 0, grit = z < 70 && z < 45 && hash(X * 7, Y * 7) < 0.05 ? -0.8 : 0;
          if (wet) c = (y & 1) && hash(col, y >> 1) < 0.5 ? 1.6 : 0; else if (hole && on && !lane && z < 230) { dye = hash(row, col >> 3) < 0.2 || (d < 26 && hash(row, col) < 0.3); c = dye ? 2.2 + 2.2 * L : z < 110 ? 0 : 1; } else c = 1.5 + 1.7 * face + board + grit + haze * 0.5; break;
        }
        case 'strata': { const thick = z + b * 40 < 95 ? 30 : z + b * 60 < 190 ? 60 : 120, k = Math.floor(h / thick) * (thick / 30) + (thick > 30 ? 1 : 0) * (Math.floor(h / thick) & 1); lines = 0.5; c = wet ? 0 : (k & 1 ? 1.7 : 0.15) + (hash(k, 3) < 0.3 ? 0.9 : 0) + haze * (1 - 0.1 * (k & 1)); dye = !wet && ((k % 11) + 11) % 11 === 8; if (dye) c = Math.max(c, 2) + 1.2 * L; if (wet) c = haze + ((y & 3) === 0 ? 0.6 : 0); break; }
        case 'ridge': { lines = 1; c = 0; const gx = (X / 2.6) | 0, gy = (Y / 2.6) | 0; if (d < reach * 2.2 && !wet && hash(gx, gy) < 0.18 + 0.68 * wild) { const ux = (X / 2.6 - gx - 0.5), uy = (Y / 2.6 - gy - 0.5), ax = gx * 2.6 - px, ay = gy * 2.6 - py, aa = ax * ax + ay * ay + 1e-6, c2 = (ax * ax - ay * ay) / aa, s2 = 2 * ax * ay / aa, nx = c2 * hx + s2 * hy, ny = s2 * hx - c2 * hy; if (Math.abs(ux * ny - uy * nx) < 0.05 * Math.max(1, z / 40) && Math.abs(ux * nx + uy * ny) < 0.4) { c = 1.6 + 2.6 * L; dye = d < reach * 1.5; } } break; }
        case 'void': { lines = 0.8; dye = wet; c = haze + (wet ? 1.3 + (hash((X * 2) | 0, ((Y * 3) | 0) + ((t * 1.5) | 0)) < 0.16 ? 2.4 : 0) : hash(X * 5, Y * 5) < 0.02 + 0.06 * L ? 4 : 0); if (s.lamp && (s.lamp.x || s.lamp.y)) { const a = (dx * s.lamp.x + dy * s.lamp.y) / (d + 0.5); if (a > 0.93 && d < 60) c += 1.5 * (1 - d / 60); } break; }
        case 'white': { lines = 1; const f = (hr - h) * 0.6 + (h - hd) * 0.2; dye = true; c = wet ? ((y & 3) === 0 ? 3.4 : 1.4) : clamp(-f * 0.5, 0, 1.6) * (z < 90 ? 1.7 : 1.1); break; }
        case 'layers': {                                                                   // every slope runs with it, down to the water
          lines = 0.4 + L; const steep = Math.abs(hd - h) * 40 / z, vein = hash((X * 1.4) | 0, (Y * 0.12) | 0), run = ((h * 0.06 + t * 1.1 + vein * 19) % 3 + 3) % 3; dye = wet || (steep > 0.35 && z < 190 && vein < 0.11 && run < 2);
          c = wet ? 2.6 + (hash(x >> 3, (y + t * 5) | 0) < 0.12 ? 1.6 : 0) : dye ? 3 + 1.4 * L : haze; break;
        }
        default: {                                                                         // a lamp in snow, and beyond it nothing
          const a = (dx * hx + dy * hy) / (d + 0.6), cone = d < 5 ? 1 : clamp((a - 0.72) * 5, 0, 1), sl = clamp(0.62 + ((hr - h) * 0.05 - (hd - h) * 0.05) * (z / 40), 0.15, 1.3); lines = 0.35;
          c = (5.6 * cone * clamp(1.15 - d / 46, 0, 1) + 1.3 * clamp(1 - d / 13, 0, 1)) * sl * (wet ? 0.35 : 1) + wide * 2 * sl; c = Math.min(c, 5.9); L = Math.max(L * 0.5, cone * clamp(1.2 - d / 46, 0, 1)); if (wet) { dye = true; c = Math.max(c, hash((X * 1.5) | 0, ((Y * 2.5) | 0) + ((t * 3) | 0)) < 0.3 ? 3.6 : 1.7) * clamp(1.5 - z / 260, 0.4, 1); } break;
        }
      }
      if (s.lamp && mode !== 'void' && (s.lamp.x || s.lamp.y) && d < 90) { const a = (dx * s.lamp.x + dy * s.lamp.y) / (d + 0.5); if (a > 0.96) c = Math.max(c, 2.6 * (1 - d / 90)); }
      if (!off && c > haze) c = haze + (c - haze) * (mode === 'lamp' ? 0.6 + 0.4 * wild : busy + (1 - busy) * clamp(1.1 - d / 20, 0, 1) * 0.7);      // when it is calm the detail goes, and what is left is the shape of the land
      let v = Math.min(6, (c + b * 0.999) | 0);
      let burns = false; const v0 = v, bare = s.printed && d > 9 && !s.printed(X | 0, Y | 0); if (bare) v = c > 1 && b > 0.9 ? 1 : 0;
      if (solid && !wet && !bare) {
        const near = d < 15 && (Math.floor(h / 10) !== Math.floor(hr / 10) || Math.floor(h / 10) !== Math.floor(hd / 10)), h5 = Math.floor(h / 50), mid = h5 !== Math.floor(hr / 50) || h5 !== Math.floor(hd / 50); burns = mid && !off && h5 % 3 === 0; if (near && b < L * lines * (0.45 + 0.55 * wild)) v = mode === 'strata' || mode === 'card' || (mode === 'lamp' && v > 2) ? 0 : Math.max(v, 3); else if (mid && b < Math.max(L, clamp(1 - d / 90, 0, 0.45)) * (lines + 0.3) * seen) v = (mode === 'strata' || mode === 'lamp' || mode === 'card') && v > 1 ? 0 : Math.max(v, L > 0.5 ? 5 : 3);
        const sc = off ? 0 : scar[((Y * M) | 0) * S + ((X * M) | 0)]; if (sc) v = sc > 200 ? (g.white ? 5 : hash(X * 9, Y * 9) < 0.55 ? 0 : 4) : z < 120 ? 6 : 4;
      }
      if (wild > 0.55 && burns && d > 20 && b < (wild - 0.55) * 2.6) { fb[q] = D[g.white ? 6 : 5]; continue; }      // and in a storm every third line burns in the glen's own colour
      if (y && (!zu || zu - z > 3 + z * 0.09)) { const lone = mode === 'sonar' || mode === 'ridge' || mode === 'lamp' || mode === 'card'; if (lone) v = z < 130 ? 5 : z < 210 ? 3 : 2; else if (g.white) v = z < 120 ? 6 : 3; else if (z < 60) v = Math.max(v, 4); }   // the crest
      if (solid && ((hr > me) !== up || (hd > me) !== up) && !wet && !bare && !off && b < (mode === 'void' ? clamp(1.5 - z / 60, 0, 1) : clamp(1.75 - d / 90, 0.3, 1))) { fb[q] = d < 24 + b * 22 ? RED : G[g.white ? 4 : 5]; continue; }
      if (front > 0 && Math.abs(frontAt(X, Y, h) - front) < 0.25 + z * 0.009 && solid && !off) { fb[q] = RED; continue; }
      fb[q] = (dye && v === v0 && !bare ? D : G)[v];
    }
    for (const r of rings) { const a = (s.clock - r.t) / r.dur; if (a < 0 || a >= 1) continue; const rr = 1 + r.r * Math.sqrt(a); for (let i = 0; i < 120; i++) { const an = i / 120 * 6.283, e = R.project(r.x + Math.cos(an) * rr, r.y + Math.sin(an) * rr, 0, p0); if (e && b2(i) > a) dot(fb, e.x, e.y, e.z, G[6]); } }
  }
  function reachRing(fb, s) { const n = 72; for (let i = 0; i < n; i++) { if ((i + Math.floor(s.clock * 8)) % 3 === 0) continue; const a = i / n * 6.283, e = R.project(s.x + Math.cos(a) * 14, s.y + Math.sin(a) * 14, 0, p0); if (e) { dot(fb, e.x, e.y, e.z, G[6]); dot(fb, e.x + 1, e.y, e.z, G[6]); } } }
  const b2 = (i) => B8[(i * 29) & 63];
  function dot(fb, x, y, z, c) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= SW || y >= SH) return; const q = y * SW + x; if (mz[q] && mz[q] < z - 2) return; fb[q] = c; }

  /** the stones that change ours: each stands on a stalk, a flat sign in its own shape, black and white and never red */
  const SIGN = { airn: (u, v) => Math.max(Math.abs(u), Math.abs(v)) <= 1, gless: (u, v) => Math.abs(u) + Math.abs(v) <= 1.25, howe: (u, v) => u * u + v * v <= 1.2, thunner: (u, v) => Math.abs(u - (v < 0 ? -0.35 - v * 0.7 : 0.45 - v * 0.7)) < 0.36 && Math.abs(v) <= 1.15 };
  function stanes(fb, s) {
    for (const q of s.stanes || []) {
      if ((s.time || 0) < q.back || (s.hidden && s.hidden(q))) continue; const e = R.project(q.x, q.y, 0, p0); if (!e || e.z > cam.V.far * 0.75 || e.x < -20 || e.x > SW + 20) continue;
      const hi = g.white ? U.ink : U.snow, lo = g.white ? U.snow : U.ink, r = clamp(1.5 * e.s, 3, 15), bob = s.still || s.calm ? 0 : Math.sin(s.clock * 2.4 + q.id) * r * 0.16, cy = e.y - r * 2.6 + bob, f = SIGN[q.kind], S = Math.ceil(r * 1.6);
      for (let y = cy + r; y < e.y; y += 2) dot(fb, e.x, y, e.z, hi); if (!s.still) { const a = (s.clock * 0.7 + q.id * 0.3) % 1; for (let i = 0; i < 60; i++) { const an = i / 60 * 6.283, h = R.project(q.x + Math.cos(an) * a * 4, q.y + Math.sin(an) * a * 4, 0, p1); if (h && i / 60 > a * 0.6) dot(fb, h.x, h.y, h.z, hi); } }
      for (let y = -S; y <= S; y++) for (let x = -S; x <= S; x++) { const u = x / r, v = y / r, k = 1 + 2.2 / r; if (!f(u / k, v / k)) continue; const inside = f(u, v), core = q.kind === 'airn' ? inside : q.kind === 'thunner' ? !inside : q.kind === 'howe' ? u * u + v * v < 0.42 : inside && (x + y) % 3 !== 0; dot(fb, e.x + x, cy + y, e.z, core ? lo : hi); }
    }
  }
  /** an upright thing between two rows of one screen column, hidden by nearer ground; it hides what is behind it */
  function column(fb, x, y0, y1, z, fill, edge, side) {
    if (x < 0 || x >= SW) return; const open = keep && z < keep.z && Math.abs(x - keep.x) < 15; const a = Math.max(0, Math.round(y0)), e = Math.min(SH - 1, Math.round(y1));
    for (let y = a; y <= e; y++) { const q = y * SW + x; if (mz[q] && mz[q] < z - 1.6) continue; if (open && Math.abs(y - keep.y) < 17) { if (side && (y & 1)) fb[q] = edge; continue; } fb[q] = side || y - y0 < 1 ? edge : fill; mz[q] = z; }
  }
  const crown = (u, seed) => { switch (g.top) { case 'flat': return 1; case 'split': return Math.abs(u) < 0.16 ? 0.62 : 1 - 0.12 * Math.abs(u); case 'spike': return 1.25 - Math.abs(u - 0.2) * 0.95; case 'lean': return 0.72 + 0.5 * (u * 0.5 + 0.5); default: return Math.sqrt(1 - u * u * 0.72) - hash((u * 5) | 0, seed) * 0.06; } };
  function bodies(fb, s, t) {
    const list = []; for (const { s: S } of order) {
      const e = R.project(S.x, S.y, 0, p0); if (!e || e.z > cam.V.far * 0.9 || e.x < -260 || e.x > SW + 260) continue; const st = (s.structures && s.structures[S.poiId]) || {}, hits = st.hits || [], broken = st.broken || [];
      if (s.hidden && s.hidden(S)) continue;
      const l = s.lie, off = l ? l.strength * clamp((Math.hypot(S.x - s.x, S.y - s.y) - 22) / 30, 0, 1) : 0;
      for (let q of S.parts) { if (off > 0.01) { q = { ...q, x: q.x + l.dx * off * 3, y: q.y + l.dy * off * 3 }; if (q.x2 !== undefined) { q.x2 += l.dx * off * 3; q.y2 += l.dy * off * 3; } }
        const f = R.project(q.x2 === undefined ? q.x : (q.x + q.x2) / 2, q.y2 === undefined ? q.y : (q.y + q.y2) / 2, 0, p1); if (f) list.push({ q, S, z: f.z, away: Math.hypot(S.x - s.x, S.y - s.y), hit: hits.includes(q.id) || (S.plain && s.awake && s.awake(S.poiId)), broken: broken.includes(q.id), done: st.done }); }
      const T = types.get(S.poiId); if (T && FIGURES[T.type] && e.z < cam.V.far * 0.8) list.push({ fig: T.type, S, z: e.z - 0.5, off, l, p: T, done: !!st.done || !!(s.awake && s.awake(S.poiId)), k: s.gesture && s.gesture.poiId === S.poiId ? clamp(s.gesture.progress || 0, 0, 1) : 0 });
    }
    list.sort((a, b) => b.z - a.z); let drawn = !!s.noStone; const haze = (z) => Math.round(g.air * Math.pow(clamp((z - (g.from || 60)) / (cam.V.far * 0.62), 0, 1), 0.75));
    const sp = R.project(s.x, s.y, 0, {}), stoneAt = sp.z; keep = { x: sp.x, y: sp.y - 8 - (s.lift || 0), z: stoneAt };
    for (const o of list) {
      if (!drawn && o.z < stoneAt) { s.stone(fb, sp); drawn = true; }
      if (o.fig) { figure(fb, s, t, o, haze); continue; }
      const { q } = o, prey = o.S.type === 'dyke' && (s.power === 'airn' || s.power === 'thunner') && o.away < 60 && !o.broken, fresh = s.clock - (hitT.get(o.S.poiId + q.id) ?? -9) < 0.5, dim = clamp(haze(o.z), 0, 5), fill = prey ? G[g.white ? 5 : 6] : G[Math.max(g.body, dim)], edge = prey ? G[g.white ? 0 : 1] : fresh || o.done || o.hit ? RED : g.white ? G[6] : o.z < 110 ? G[5] : G[Math.min(5, Math.max(2, dim + 1))], tall = (g.tall || 1) * (o.broken ? 0.25 : 1);
      if (q.x2 !== undefined) {
        const high = q.kind === 'wall' ? q.z * 2.4 * tall : q.kind === 'door' ? 0 : 0.35, len = Math.hypot(q.x2 - q.x, q.y2 - q.y), steps = Math.max(2, Math.ceil(len * 5)); let lx = -999, panel = -1;
        if (q.kind === 'door' && !o.hit) continue;
        for (let i = 0; i <= steps; i++) { const f = i / steps, e = R.project(mix(q.x, q.x2, f), mix(q.y, q.y2, f), 0, p0); if (!e) continue; const x = Math.round(e.x); if (x === lx) continue; const a = lx < -900 || Math.abs(x - lx) > 9 ? x : lx + Math.sign(x - lx), pn = Math.floor(f * len / 1.5); for (let j = a; ; j += Math.sign(x - a) || 1) { column(fb, j, e.y - high * e.s, e.y, e.z, fill, edge, j === x && (pn !== panel || i === steps)); if (j === x) break; } panel = pn; lx = x; }
      } else {
        const e = R.project(q.x, q.y, 0, p0); if (!e) continue; const r = Math.max(1, q.r * e.s);
        if (q.kind === 'stone') { const hgt = q.z * 3 * tall * e.s; for (let x = Math.ceil(e.x - r); x <= e.x + r; x++) { const u = (x - e.x) / r; column(fb, x, e.y - hgt * crown(clamp(u, -1, 1), o.S.poiId.length + q.id), e.y + 1, e.z, fill, edge, x === Math.ceil(e.x - r) || x + 1 > e.x + r); } }
        else for (let i = 0; i < 40; i++) { const a = i / 40 * 6.283, f = R.project(q.x + Math.cos(a) * q.r, q.y + Math.sin(a) * q.r, 0, p1); if (f && (o.hit || fresh || i % 3)) dot(fb, f.x, f.y, f.z, edge); }
      }
    }
    if (!drawn) s.stone(fb, sp);
    for (let i = bits.length - 1; i >= 0; i--) { const p = bits[i], dt = Math.min(s.dt, 0.05); p.t -= dt; p.vu -= 22 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.u += p.vu * dt; if (p.t < 0 || p.u < 0) { bits.splice(i, 1); continue; } const e = R.project(p.x, p.y, p.u, p0); if (e) dot(fb, e.x, e.y, e.z, G[p.t > 0.4 ? 6 : 4]); }
  }

  /** the shape over a place, in this glen's hand: broken, blocked, doubled, shaken, thick, run or lit */
  const FA = {}, FB = {}, FC = [{}, {}, {}, {}];
  function figure(fb, s, t, o, haze) {
    const { S } = o, sh = o.off > 0.01 ? { x: o.l.dx * o.off * 3, y: o.l.dy * o.off * 3 } : { x: 0, y: 0 }, open = Math.hypot(S.x + sh.x - s.x, S.y + sh.y - s.y) < 11, hz = clamp(haze(o.z), 0, 4), mode = g.mode, seed = o.p.id.length * 7 + (o.p.x | 0), fk = Math.floor(t * 9);
    const lamp = mode === 'lamp' && !o.done ? clamp(2 - o.z / 90, 0.35, 1) : 1, tones = { edge: g.white ? G[Math.max(3, 6 - hz)] : G[Math.max(hz + 1, Math.round((o.z < 120 ? 6 : 5) * lamp))], faint: g.white ? G[3] : G[Math.max(hz, 3)], live: RED, body: G[Math.max(g.body, hz)] };
    const line = (a, b, tone) => {
      const A = R.project(a[0], a[1], a[2], FA), B = R.project(b[0], b[1], b[2], FB); if (!A || !B) return; const dx = B.x - A.x, dy = B.y - A.y, n = Math.min(500, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)))) || 1; if ((A.x < 0 && B.x < 0) || (A.x > SW && B.x > SW)) return; const c = tones[tone];
      for (let i = 0; i <= n; i++) { const u = i / n; let x = A.x + dx * u, y = A.y + dy * u; const z = A.z + (B.z - A.z) * u;
        switch (mode) {
          case 'sonar': if (hash((x | 0) >> 1, ((y | 0) >> 1) + fk * 31) < 0.3) continue; break;
          case 'card': x = (x >> 1) * 2; y = (y >> 1) * 2; dot(fb, x + 1, y, z, c); dot(fb, x, y + 1, z, c); break;
          case 'strata': if (i & 1) dot(fb, x + 2, y + 1, z, tones.faint); break;
          case 'ridge': x += (hash(y >> 2, seed) - 0.5) * 3; break;
          case 'void': if (hash(x | 0, y | 0) < clamp((o.z - 60) / 160, 0, 0.6)) continue; break;
          case 'white': dot(fb, x + 1, y, z, c); break;
          case 'layers': if (hash(x | 0, seed) < 0.12) for (let j = 1, m = 3 + 9 * hash(x | 0, 5); j < m; j += 2) dot(fb, x, y + j, z, tones.faint); break;
        }
        dot(fb, x, y, z, c); }
    };
    const plate = (P, tone, rim = 'edge') => {
      if (!open) {
        let lo = 1e9, hi = -1e9, z = 0; for (let i = 0; i < P.length; i++) { if (!R.project(P[i][0], P[i][1], P[i][2], FC[i])) return; lo = Math.min(lo, FC[i].x); hi = Math.max(hi, FC[i].x); z += FC[i].z / P.length; }
        for (let x = Math.max(0, Math.ceil(lo)); x <= hi && x < SW; x++) { let a = 1e9, b = -1e9; for (let i = 0; i < P.length; i++) { const p = FC[i], q = FC[(i + 1) % P.length]; if ((p.x <= x) === (q.x <= x)) continue; const y = p.y + (q.y - p.y) * (x - p.x) / (q.x - p.x); if (y < a) a = y; if (y > b) b = y; } if (b >= a) column(fb, x, a, b, z, tones[tone], tones[tone], false); }
      }
      for (let i = 0; i < P.length; i++) line(P[i], P[(i + 1) % P.length], rim);
    };
    FIGURES[o.fig]({ x: S.x + sh.x, y: S.y + sh.y, t, beat: s.still ? 0 : s.beat || 0, done: o.done, k: o.k, tall: 0.52 + 0.2 * (g.tall || 1), seed, turn: S.heading || seed, open }, { line, plate });
  }

  /** what the music does wrong, done to the picture; and in a storm, bands of it slipping on the beat. The stone is drawn again after. */
  const slip = new Int16Array(SW);
  /** every column moved by its own slip, a row at a time */
  function slide(fb, T) { back.set(fb); for (let y = T, q = T * SW; y < SH; y++) for (let x = 0; x < SW; x++, q++) { const o = slip[x]; if (!o) continue; const v = y - o; fb[q] = back[(v < T ? T : v >= SH ? SH - 1 : v) * SW + x]; } }
  function wreck(fb, s) {
    const f = Math.floor((s.beat || 0) / 2), odd = s.odd, e = R.project(s.x, s.y, 0, p0), cx = e ? e.x : SW / 2, cy = e ? e.y - 8 : 130;
    if (odd && odd !== heldFor) held.set(fb); heldFor = odd || null; const T = 20;
    if (Math.abs(tilt) > 0.002) { for (let x = 0; x < SW; x++) slip[x] = Math.round(tilt * (x - cx)); slide(fb, T); }
    if (storm > 0.62 && !odd) { const k = (storm - 0.62) / 0.38; for (let y = T; y < SH; y++) { const b = y >> 3, r = hash(b, f); if (r > 0.34 * k || Math.abs(y - cy) < 14) continue; const o = Math.round((hash(b, f + 7) - 0.5) * 70 * k), row = back.subarray(0, SW); row.set(fb.subarray(y * SW, y * SW + SW)); for (let x = 0; x < SW; x++) fb[y * SW + x] = row[(x + o + SW) % SW]; if (r < 0.07 * k) for (let x = 0; x < SW; x++) { const q = y * SW + x, i = G.indexOf(fb[q]); if (i >= 0) fb[q] = D[6 - i]; } } }
    if (!odd) return; const out = (x, y, r) => (x - cx) ** 2 + ((y - cy) * 1.2) ** 2 > r * r;
    switch (odd) {
      case 'bits': for (let y = T; y < SH; y += 6) for (let x = 0; x < SW; x += 6) { if (!out(x, y, 34)) continue; const c = fb[Math.min(SH - 1, y + 3) * SW + Math.min(SW - 1, x + 3)]; for (let j = 0; j < 6 && y + j < SH; j++) for (let i = 0; i < 6; i++) fb[(y + j) * SW + x + i] = c; } break;
      case 'void': for (let y = T; y < SH; y++) for (let x = 0; x < SW; x++) { const q = y * SW + x; if (fb[q] !== RED && out(x, y, 30)) fb[q] = G[0]; } break;
      case 'stop': case 'swarm': for (let y = T; y < SH; y++) for (let x = 0; x < SW; x++) { if (!out(x, y, odd === 'stop' ? 52 : 40)) continue; const q = y * SW + x; if (odd === 'stop') fb[q] = held[q]; else if (hash(x >> 1, (y >> 1) + f * 13) < 0.28) fb[q] = fb[clamp(y + ((hash(x, y) - 0.5) * 40 | 0), T, SH - 1) * SW + clamp(x + ((hash(y, x) - 0.5) * 60 | 0), 0, SW - 1)]; } break;
      case 'back': for (let y = T; y < SH; y++) if ((y >> 1) & 1) for (let x = 0; x < SW; x++) if (out(x, y, 40)) fb[y * SW + x] = held[y * SW + SW - 1 - x]; break;
      case 'drag': for (let x = 0; x < SW; x++) { let run = 0, c = 0; const m = 8 + 34 * hash(x, 3); for (let y = T; y < SH; y++) { const q = y * SW + x, v = fb[q]; if (!out(x, y, 34)) { run = 0; continue; } if (v === G[5] || v === G[6]) { c = v; run = m; } else if (run-- > 0 && (y & 1)) fb[q] = c; } } break;
      case 'fall': for (let x = 0; x < SW; x++) slip[x] = Math.abs(x - cx) > 20 && hash(x >> 3, 5) < 0.55 ? Math.round(46 * hash(x >> 3, 17)) : 0; slide(fb, T); break;
      default: for (let x = 0; x < SW; x++) slip[x] = Math.abs(x - cx) > 24 ? (((x >> 4) + f) & 1 ? -9 : 9) : 0; slide(fb, T);
    }
  }
  /** for whatever is written over the land: where a point is once the picture has tilted about the stone */
  function seenAt(x, y, up, e = {}) { const r = R.project(x, y, up, e); if (r && Math.abs(tilt) > 0.002) { const c = R.project(last ? last.x : cam.px, last ? last.y : cam.py, 0, p1); if (c) r.y += tilt * (r.x - c.x); } return r; }

  /** the way out: two posts at the edge of the sheet, and when it opens a line of light over them that no hill hides */
  function gate(fb, s) {
    const G0 = w.gate; if (!G0) return; const along = G0.side === 'E' || G0.side === 'W', open = s.open || 0;
    for (const o of [-2.6, 2.6]) { const e = R.project(G0.x + (along ? 0 : o), G0.y + (along ? o : 0), 0, p0); if (!e || e.z > cam.V.far * 0.9) continue; const r = Math.max(0.6, 0.5 * e.s); for (let x = Math.ceil(e.x - r); x <= e.x + r; x++) column(fb, x, e.y - 9 * e.s, e.y, e.z, open ? RED : G[Math.max(1, g.body)], open ? RED : G[5], x === Math.ceil(e.x - r) || x + 1 > e.x + r); }
    if (!open) return; const e = R.project(G0.x, G0.y, 0, p0); if (!e || e.x < -4 || e.x > SW + 4) return; const x = Math.round(e.x), top = e.y - (e.y - 20) * open;
    for (let y = Math.max(20, Math.round(top)); y < Math.min(SH, e.y); y++) for (let i = -1; i <= 1; i++) if (x + i >= 0 && x + i < SW && (!i || B8[(y & 7) * 8 + ((x + i) & 7)] < 0.4)) fb[y * SW + x + i] = RED;
  }
  /** past the ring of attention the picture is drawn out along lines from the stone */
  function streak(fb, s, speed) {
    if (s.still || s.calm) return; const e = R.project(s.x, s.y, 0, p0), cx = e.x, cy = e.y - 6, R0 = 118 - clamp(speed, 0, 20) * 2.6 + (s.focus ? 60 : 0), amt = clamp(speed / 16, 0, 1) * 0.16 * (0.4 + 1.4 * storm) + 0.012; if (speed < 2 || storm < 0.2) return; back.set(fb);
    const f = ((s.clock * 24) | 0) >> 2, ix = Math.round(cx), iy = clamp(Math.round(cy), 1, SH - 1); for (let a = 0; a < 820; a++) pull[a] = hash(a, f) * amt;
    for (let y = 20; y < SH; y++) { let t = (y - iy + SH) * PW + SW - ix, q = y * SW; for (let x = 0; x < SW; x++, t++, q++) { const d = DIST[t]; if (d < R0) continue; const k = pull[ANGLE[t]] * Math.min(1, (d - R0) / 90); fb[q] = back[((y - (y - iy) * k) | 0) * SW + ((x - (x - ix) * k) | 0)]; } }
  }
  /** weather in the volume of the view: snow, rain or drift, nearer ones longer */
  function motes(fb, s, t) {
    const kind = { nevis: 'snow', cairngorm: 'snow', coe: 'rain', cruachan: 'rain', rannoch: 'drift' }[id]; if (!kind || s.still) return; const n = (kind === 'drift' ? 46 : 130) * (0.18 + 1.5 * storm) | 0, wx = s.wind ? s.wind[0] : 0.6;
    for (let i = 0; i < n; i++) {
      const z = 0.35 + hash(i, 1) * 1.6, fall = kind === 'rain' ? 330 : kind === 'snow' ? 60 : 4, blow = (kind === 'rain' ? 50 : kind === 'snow' ? 150 : 24) * wx, x = ((hash(i, 2) * 500 + t * blow / z - cam.yaw * 180) % 440 + 440) % 440 - 28, y = ((hash(i, 3) * 260 + t * fall / z) % 240 + 240) % 240, len = kind === 'rain' ? 5 / z : 2.4 / z, m = Math.hypot(blow, fall);
      for (let j = 0; j < len; j++) { const X = (x + blow / m * j) | 0, Y = (y + fall / m * j) | 0; if (X >= 0 && Y >= 20 && X < SW && Y < SH) fb[Y * SW + X] = G[z < 0.8 ? (kind === 'rain' ? 4 : g.white ? 3 : 6) : 2]; }
    }
  }
  /** a hard landing tears the picture in rows */
  function shear(fb, clock, k) { const row = new Uint32Array(SW), f = (clock * 30) | 0; for (let y = 20; y < SH; y++) { const r = hash(y >> 2, f); if (r > 0.3) continue; const d = ((hash(y >> 2, f + 9) - 0.5) * 44 * k) | 0; row.set(fb.subarray(y * SW, y * SW + SW)); for (let x = 0; x < SW; x++) fb[y * SW + x] = row[clamp(x + d, 0, SW - 1)]; } }

  /** screen lean (x right, y down) as a lean on the map */
  function lean(x, y) { return { x: cam.rx * x - cam.fx * y, y: cam.ry * x - cam.fy * y }; }
  return { reset, paint, lean, mark, burst, ring, impact, struck, wake, project: seenAt, get storm() { return storm; }, at: R.at, cam, face(a) { yaw = a; }, get yaw() { return yaw; }, get id() { return id; }, get white() { return !!g.white; }, mz };
}
