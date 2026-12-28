/**
 * Plates: every glen has its own way of being drawn, over the same honest contours.
 *
 *   corryvreckan  the sea is two sets of rings beating against each other
 *   cruachan      machine bars, thicker in shadow, thrusting with the beat; no trees, a works
 *   lyon          the sheet is under broken ice: every facet bends the lines its own way
 *   cuillin       iron filings, swung round by the stone
 *   rannoch       the lochans open as it passes, and look
 *   cairngorm     an etching; and in the unprinted white, someone tall
 *   coe           the contours bleed downhill of the page
 *   nevis         coarse halftone, and a black sun over the summit that turns the print inside out
 *
 * `grip` (0..1) rises as places wake; `power` (0..1) is a wake or a heavy blow, and drives the same grammar to its limit.
 * `swell` is the wake alone: whatever changes a large part of the screen follows it, so a run of knocks can never flash.
 * Contour lines, names and paths are never covered, and everything lets go in a ring round the stone.
 */
import { PAL_U32 as U, PAL_INDEX as I } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX as P, COVER } from '../world/codes.js';
import { ROLE } from './sheet.js';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const hash = (a, b) => { let v = Math.imul(a + 17, 374761393) ^ Math.imul(b + 41, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return (v ^ (v >>> 16)) >>> 0; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const SIN = new Float32Array(1024); for (let i = 0; i < 1024; i++) SIN[i] = Math.sin((i / 1024) * Math.PI * 2);
const wave = (turns) => SIN[((turns * 1024) | 0) & 1023];

/** two-colour cut shown for a moment when a place wakes: [ground, line, index line, water, and what the glen draws with if not the ground] */
export const CUTS = Object.freeze({
  corryvreckan: ['ink', 'rust', 'paper', 'deepblue'], cruachan: ['fog', 'ink', 'ember', 'ink', 'ink'], lyon: ['ink', 'bolt', 'ice', 'dusk'],
  cuillin: ['ink', 'steel', 'flame', 'ink'], rannoch: ['ink', 'blood', 'flame', 'flame'], cairngorm: ['ink', 'ash', 'snow', 'snow'],
  coe: ['blood', 'ink', 'ink', 'ink'], nevis: ['ink', 'ember', 'flame', 'ember'],
});
/** what the built places are printed in: the stock greens and pond blues go, each glen has its own stuff */
const STUFF = {
  corryvreckan: { wood: 'ash', woodDark: 'char', water: 'steel', waterDeep: 'deepblue' },
  cruachan: { wood: 'slate', woodDark: 'ink', water: 'char', waterDeep: 'ink', waterInk: 'ink', paleblue: 'fog', blue: 'slate', contour: 'ember', contourIdx: 'rust', paper: 'fog', ice: 'ember', magenta: 'ember' },
  lyon: { wood: 'dusk', woodDark: 'night', water: 'ice', waterDeep: 'dusk', contour: 'heather', contourIdx: 'blood', rust: 'heather' },
  cuillin: { wood: 'steelD', woodDark: 'ink', water: 'deepblue', waterDeep: 'ink', paper: 'paleblue', contour: 'steel' },
  rannoch: { wood: 'blood', woodDark: 'ink', water: 'ink', waterDeep: 'ink', waterInk: 'ember' },
  cairngorm: { wood: 'fog', woodDark: 'ink', water: 'ink', waterDeep: 'ink', waterInk: 'ink', contour: 'ash', contourIdx: 'char', flame: 'snow', lamp: 'blood', paper: 'snow' },
  coe: { wood: 'char', woodDark: 'ink', water: 'blood', waterDeep: 'blood', waterInk: 'ink', paleblue: 'rust', blue: 'blood', steel: 'char', ice: 'ember', paper: 'fog', contour: 'ash', contourIdx: 'char' },
  nevis: { wood: 'rust', woodDark: 'blood', water: 'ink', waterDeep: 'ink', waterInk: 'ink', paleblue: 'blood', blue: 'blood', paper: 'flame', ice: 'snow' },
};

export function createPlates() {
  let id = '', N = 0, W = 0, H = null, cover = null, sheet = null, world = null, phase = null, facets = null, eyes = null, sun = null, whirl = null;
  const carry = new Int16Array(SW), carryC = new Uint32Array(SW), before = new Uint32Array(SW * SH);
  let figure = null, stuff = null;

  function reset(w, sh) {
    world = w; sheet = sh; id = (w.level && w.level.id) || ''; N = w.size; W = sh.W; H = w.height; cover = w.cover;
    phase = facets = eyes = figure = null;
    stuff = new Map(Object.entries(STUFF[id] || {}).map(([a, b]) => [U[a], U[b]]));
    const q = (w.level && w.level.physics && w.level.physics.whirl) || { x: N * 0.3, y: N * 0.2 };
    whirl = { x: q.x * P, y: q.y * P };
    if (id === 'lyon') facets = makeFacets();
    if (id === 'rannoch') eyes = findEyes();
    if (id === 'nevis') { let b = 0; for (let i = 1; i < N * N; i++) if (H[i] > H[b]) b = i; sun = { x: (b % N) * P, y: ((b / N) | 0) * P }; }
  }

  /** a repeating 512 px sheet of broken ice: which facet, and whether this is a crack */
  function makeFacets() {
    const S = 512, G = 32, n = S / G, own = new Uint8Array(S * S), crack = new Uint8Array(S * S), px = [], py = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const h = hash(i, j); px.push(i * G + (h % 30)); py.push(j * G + ((h >>> 8) % 30)); }
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const ci = (x / G) | 0, cj = (y / G) | 0; let a = 1e9, b = 1e9, who = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const u = (ci + i + n) % n, v = (cj + j + n) % n, k = v * n + u;
        let dx = Math.abs(px[k] - x), dy = Math.abs(py[k] - y); if (dx > S / 2) dx = S - dx; if (dy > S / 2) dy = S - dy;
        const d = dx * 1.3 + dy + Math.max(dx, dy) * 0.4;                         // not round: slabs with long edges
        if (d < a) { b = a; a = d; who = k; } else if (d < b) b = d;
      }
      own[y * S + x] = who & 255; crack[y * S + x] = b - a < 2.2 ? 1 : 0;
    }
    return { own, crack };
  }

  /** every separate lochan small enough to be an eye */
  function findEyes() {
    const seen = new Uint8Array(N * N), out = [], wet = (k) => cover[k] === COVER.SHALLOW || cover[k] === COVER.DEEP;
    for (let s = 0; s < N * N; s++) {
      if (seen[s] || !wet(s)) continue;
      const q = [s]; seen[s] = 1; let sx = 0, sy = 0, x0 = N, x1 = 0, y0 = N, y1 = 0;
      for (let i = 0; i < q.length; i++) {
        const k = q[i], x = k % N, y = (k / N) | 0; sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (const o of [1, -1, N, -N]) { const j = k + o; if (j < 0 || j >= N * N || seen[j] || !wet(j) || (Math.abs(o) === 1 && ((j / N) | 0) !== y)) continue; seen[j] = 1; q.push(j); }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      if (q.length < 14 || q.length / (w * h) < 0.42 || w > 60 || h > 60) continue;      // burns and big lochs do not look back
      const cx = Math.round(sx / q.length), cy = Math.round(sy / q.length);
      if (!wet(cy * N + cx)) continue;
      out.push({ x: cx * P + 2, y: cy * P + 2, r: Math.sqrt(q.length / Math.PI) * P, open: 0 });
    }
    return out;
  }

  const isGround = (r) => r === ROLE.BASE || r === ROLE.SHADE || r === ROLE.DEEP || r === ROLE.ROCK || r === I.wood || r === I.woodDark || r === I.bog || r === I.snow || r === I.frost;

  /**
   * o: { camX, camY, clock, beat, lut, lutB, sweep, sx, sy (stone, screen px), vx, vy, grip, power, still }
   */
  function paint(fb, o) {
    if (!sheet) return;
    const { camX, camY, sx, sy } = o, role = sheet.role, label = sheet.label, t = o.still ? 0 : o.clock, grip = o.grip, pw = o.power;
    const full = clamp(0.45 + grip * 0.4 + pw * 0.5, 0, 1.3);
    if (id === 'coe') carry.fill(0);
    for (let y = 0; y < SH; y++) {
      const wy = camY + y; if (wy < 1 || wy >= W - 1) continue;
      const row = wy * W + camX, cr = ((wy / P) | 0) * N, dy = y - sy, edge = o.sweep < 0 ? 1e9 : o.sweep - ((y * 3) >> 2) - (y & 6);
      const x0 = Math.max(0, 1 - camX), x1 = Math.min(SW, W - 1 - camX);
      for (let x = x0; x < x1; x++) {
        const k = row + x, r = role[k], wx = camX + x, dx = x - sx, d2 = dx * dx + dy * dy, i = y * SW + x;
        if (label && label[k]) { carry[x] = 0; if (d2 < 900) { const c0 = cover[cr + ((wx / P) | 0)]; fb[i] = (x < edge ? o.lutB : o.lut)[c0 === COVER.DEEP || c0 === COVER.SHALLOW ? I.waterDeep : ROLE.BASE]; } continue; }
        const lut = x < edge ? o.lutB : o.lut, cell = cr + ((wx / P) | 0), cv = cover[cell], line = r === ROLE.LINE || r === ROLE.IDX;
        const calm = d2 > 3364 ? 1 : d2 < 484 ? 0 : (Math.sqrt(d2) - 22) / 36;
        const b = BAYER[((wy & 3) << 2) | (wx & 3)] / 16, wet = cv === COVER.DEEP || cv === COVER.SHALLOW;
        const ground = !line && !wet && (isGround(r) || (cv === COVER.BOG && r === I.waterInk && id !== 'corryvreckan') || (cv === COVER.WOOD && r !== I.magenta && r !== I.grid));
        switch (id) {
          case 'corryvreckan': {
            if (wet && !line && r !== I.grid) {
              const ax = wx - whirl.x, ay = wy - whirl.y, d = Math.sqrt(ax * ax + ay * ay), bx = wx - whirl.x - 64, by = wy - whirl.y - 30, e = Math.sqrt(bx * bx + by * by);
              const near = clamp(1 - d / 520, 0, 1), v = wave(d / 11 - t * (0.35 + pw)) + wave(e / (10.2 - pw * 1.5) - t * 0.22);
              fb[i] = v > 1.25 - near * 0.5 * full - pw * 0.5 ? (near > 0.55 || pw > 0.4 ? U.snow : lut[I.water]) : v < -0.5 - (1 - near) * 0.5 ? U.ink : lut[I.waterDeep];
            } else if (ground && cv === COVER.WOOD) fb[i] = ((wx * 2 + wy) % 7) < 2 ? lut[I.ink] : lut[ROLE.SHADE];
            if (wet || calm <= 0) break;
            const pwl = o.swell || 0;
            if (pwl > 0.05 && (ground || line)) {                                         // a wake winds the land round the stone like water round a drain
              const a = pwl * calm * 34 / (Math.sqrt(d2) + 20), kk = clamp(wy + Math.round(dx * a), 0, W - 1) * W + clamp(wx - Math.round(dy * a), 0, W - 1), rr = role[kk];
              fb[i] = (rr === ROLE.LINE || rr === ROLE.IDX) && !(label && label[kk]) ? lut[rr] : lut[ROLE.BASE];
              if (rr === ROLE.LINE || rr === ROLE.IDX) break;
            }
            if (ground) {                                                                  // and the race runs inland, further with each place woken
              const ax = wx - whirl.x, ay = wy - whirl.y, d = Math.sqrt(ax * ax + ay * ay), v = wave(d / 11 - t * (0.3 + pw)) + 0.5 * wave(d / 47 + t * 0.06);
              if (v > 1.42 - calm * (0.36 + 0.4 * grip + 0.75 * pw)) fb[i] = lut[I.waterDeep];
            }
            break;
          }
          case 'cruachan': {
            if (!ground && !(wet && !line)) break;
            const gx = (H[cell + 1] || 0) - (H[cell - 1] || 0), gy = (H[cell + N] || 0) - (H[cell - N] || 0);
            let w = cv === COVER.WOOD ? 3 : 0; w += clamp((gx * 0.7 + gy) * 0.16 - 0.4, 0, 4) * full + clamp((H[cell] - 260) / 220, 0, 2.4);
            if (wet) w = 5;
            const ph2 = wx >> 3, bar = wx & 7;
            w += (o.swell || 0) * 3 + pw * 3 * Math.max(0, wave(ph2 * 0.09 + ((wy >> 4) * 0.05) - o.beat * 0.5)) + (cv === COVER.WOOD ? grip * 1.6 * Math.max(0, wave((wy >> 3) * 0.07 + ph2 * 0.31 - o.beat * 0.25)) : 0);
            const cut = cv === COVER.WOOD && (wy + (hash(ph2, 7) & 15)) % 24 < 3;       // the bars are in lengths, like rail
            fb[i] = !cut && bar < w * (0.35 + 0.65 * calm) ? (wet && bar === 0 ? lut[I.waterInk] : cv === COVER.WOOD ? lut[I.wood] : lut[ROLE.CLIFF]) : cv === COVER.SNOW ? lut[I.snow] : wet ? lut[I.water] : lut[ROLE.BASE];
            break;
          }
          case 'lyon': {
            if (calm <= 0) { if (ground) fb[i] = lut[ROLE.BASE]; break; }
            const f = (wy & 511) * 512 + (wx & 511), h = hash(facets.own[f], 3), amp = (1.5 + 2.5 * grip + 9 * pw) * calm;
            const ox = Math.round((((h & 255) / 127) - 1) * amp), oy = Math.round((((h >>> 8 & 255) / 127) - 1) * amp);
            const kk = clamp(wy + oy, 0, W - 1) * W + clamp(wx + ox, 0, W - 1); let rr = role[kk]; if (label && label[kk]) rr = ROLE.BASE;
            if (rr === ROLE.LINE || rr === ROLE.IDX) { fb[i] = lut[rr]; break; }
            if (rr === I.magenta || rr === I.grid || r === I.magenta) { if (r === I.magenta) break; fb[i] = lut[ROLE.BASE]; break; }
            if (facets.crack[f]) { fb[i] = pw > 0.2 ? lut[I.ice] : ((wx + wy) >> 1) % 3 === 0 && (h >>> 20 & 7) < 3 + 4 * grip ? lut[I.ice] : lut[ROLE.BASE]; break; }
            const dir = (h >>> 16) & 3, u = dir === 0 ? wx : dir === 1 ? wy : dir === 2 ? wx + wy : wx - wy, tone = (h >>> 18) & 3;
            const c2 = cover[((clamp(wy + oy, 0, W - 1) / P) | 0) * N + ((clamp(wx + ox, 0, W - 1) / P) | 0)];
            const base = c2 === COVER.DEEP || c2 === COVER.SHALLOW ? lut[I.waterDeep] : c2 === COVER.WOOD ? lut[I.woodDark] : c2 === COVER.SNOW ? lut[I.snow] : lut[ROLE.BASE];
            fb[i] = tone && ((u % (7 - tone)) + 9) % (7 - tone) === 0 ? lut[c2 === COVER.WOOD ? I.wood : ROLE.SHADE] : base;
            break;
          }
          case 'cuillin': if (ground) fb[i] = cv === COVER.SNOW ? lut[I.snow] : cv === COVER.WOOD && b < 0.3 ? lut[ROLE.LINE] : lut[ROLE.BASE]; break;
          case 'rannoch': {
            if (wet && !line) { fb[i] = b < 0.12 ? lut[I.water] : U.ink; break; }
            if (ground) fb[i] = cv === COVER.WOOD && ((wx + (wy >> 1)) & 3) === 0 ? lut[ROLE.ROCK] : cv === COVER.BOG && b < 0.25 ? U.ink : lut[ROLE.BASE];
            else if (r === ROLE.LINE && d2 > 12000 && b * 0.9 < (d2 - 12000) / 30000) fb[i] = lut[ROLE.BASE];     // the far lines go out
            break;
          }
          case 'cairngorm': {
            if (!ground) break;
            const gx = H[cell + 1] - H[cell - 1], gy = H[cell + N] - H[cell - N], s = clamp((gx + gy) * 0.055 * (0.6 + full), 0, 3), u = (wx - wy) & 3;
            fb[i] = cv === COVER.WOOD ? (((wx + wy) & 3) === 0 || u === 0 ? lut[I.woodDark] : lut[ROLE.BASE]) : u < s * calm ? (s > 2.6 ? lut[I.ink] : lut[ROLE.DEEP]) : lut[ROLE.BASE];
            break;
          }
          case 'coe': {
            const high = clamp((H[cell] - 350) / 450, 0, 0.6);
            if (line) {
              const h = hash(wx, (H[cell] / 25) | 0), big = r === ROLE.IDX;
              if ((h & 15) < (big ? 6 : 3) + pw * 7 + grip * 3) {
                const len = (6 + (h >>> 8) % (big ? 34 : 14)) * (0.35 + full) * (0.65 + 0.35 * wave(t * 0.06 + (h >>> 16) / 65536)) * calm * (1 - high);
                carry[x] = Math.max(carry[x], len); carryC[x] = big || pw > 0.3 ? (pw > 0.15 ? U.ember : U.rust) : lut[ROLE.ROCK];
              }
            } else if (wet && r !== I.grid) fb[i] = ((wy + (wave(wx / 90 + t * 0.03) * 3 | 0)) & 7) === 0 ? U.rust : U.blood;
            else {
              if (ground) fb[i] = cv === COVER.WOOD ? (wx & 1 ? U.ink : lut[ROLE.BASE]) : cv === COVER.SNOW ? (b < 0.1 ? lut[I.snow] : lut[ROLE.SHADE]) : r === ROLE.DEEP || r === ROLE.SHADE ? lut[ROLE.SHADE] : lut[ROLE.BASE];
              if (carry[x] > 0) { carry[x]--; fb[i] = carryC[x]; }
            }
            break;
          }
          case 'nevis': {
            const ax = wx - sun.x, ay = wy - sun.y, R0 = 150 + 190 * grip + 420 * (o.swell || 0), inSun = ax * ax + ay * ay < R0 * R0;
            if (line) { if (inSun || cv === COVER.WOOD) fb[i] = r === ROLE.IDX ? U.flame : U.ember; break; }
            if (!ground && !wet) break;
            const pt = inSun ? 16 : 10, hp = (pt - 1) / 2, u = (wx + wy) % pt - hp, v = ((wx - wy) % pt + pt) % pt - hp, gx = H[cell + 1] - H[cell - 1], gy = H[cell + N] - H[cell - N];
            let s = wet ? 40 : cv === COVER.WOOD ? 31 : clamp((gx + gy) * 1.1, 0, 26); s = s * (0.5 + 0.5 * calm) * (0.7 + 0.4 * full) + pw * 10; if (inSun) s = 7 * calm + s * 2.3;
            const dot = u * u + v * v < s;
            fb[i] = inSun ? (dot ? U.blood : U.ink) : dot ? (wet || cv === COVER.WOOD ? U.ink : lut[ROLE.DEEP]) : cv === COVER.SNOW ? lut[I.snow] : lut[ROLE.BASE];
            break;
          }
        }
      }
    }
    if (id === 'rannoch') look(fb, o);
  }

  /** what goes on after the print has drifted */
  const over = (fb, o) => { if (sheet && id === 'cuillin') filings(fb, o, o.still ? 0 : o.clock); };

  /** filings lie along the field of the stone and of the black peaks, and stand up when something wakes */
  function filings(fb, o, t) {
    const { camX, camY, sx, sy, lut } = o, G = 9, label = sheet.label, open = lut[ROLE.BASE], cold = lut[ROLE.DEEP], hot = o.power > 0.25 ? U.flame : lut[ROLE.IDX];
    const m = Math.hypot(o.vx, o.vy), hx = m > 0.4 ? o.vx / m : Math.cos(t * 0.2), hy = m > 0.4 ? o.vy / m : Math.sin(t * 0.2);
    for (let gy = Math.floor(camY / G); gy <= (camY + SH) / G; gy++) for (let gx = Math.floor(camX / G); gx <= (camX + SW) / G; gx++) {
      const h = hash(gx, gy), X = gx * G + (h % 6) - camX, Y = gy * G + ((h >>> 4) % 6) - camY, dx = X - sx, dy = Y - sy, d = Math.hypot(dx, dy) + 1;
      if (d < 30 || (d > 90 && o.power < 0.2 && (h >>> 9 & 3) > 1 + o.grip * 2)) continue;
      const c = clamp(Math.floor((Y + camY) / P), 1, N - 2) * N + clamp(Math.floor((X + camX) / P), 1, N - 2);
      // the stone's dipole, against the grain of the hill
      const nx = dx / d, ny = dy / d, dot = 3 * (hx * nx + hy * ny), k = Math.min(1.6, (95 + 160 * o.power) / d) ** 2;
      let fx = (dot * nx - hx) * k + (H[c + N] - H[c - N]) * 0.05 + 0.25, fy = (dot * ny - hy) * k - (H[c + 1] - H[c - 1]) * 0.05 + 0.1;
      const f = Math.hypot(fx, fy) + 1e-6; fx /= f; fy /= f;
      const len = clamp(1.5 + f * 1.6 + o.power * 4, 2, 7), col = k > 0.7 || o.power > 0.25 ? hot : cold;
      for (let s = -len; s <= len; s++) {
        const px = Math.round(X + fx * s), py = Math.round(Y + fy * s); if (px < 0 || py < 0 || px >= SW || py >= SH) continue;
        const wx = px + camX, wy = py + camY; if (wx < 0 || wy < 0 || wx >= W || wy >= W) continue;
        const q = wy * W + wx; if (label[q] || fb[py * SW + px] !== open || (o.power < 0.25 && ((px + py) & 1))) continue;
        fb[py * SW + px] = col;
      }
    }
  }

  /** a lochan's depth lines slide until they are centred on the stone: it has a pupil, and it is looking */
  function look(fb, o) {
    const { camX, camY, sx, sy } = o, water = o.lut[I.water];
    for (const e of eyes) {
      const cx = e.x - camX, cy = e.y - camY, reach = e.r * 2.4;
      if (cx < -reach || cy < -reach || cx > SW + reach || cy > SH + reach) { e.open = 0; continue; }
      const dx = sx - cx, dy = sy - cy, d = Math.hypot(dx, dy) + 1, want = Math.max(o.power, clamp((170 + 60 * o.grip - d) / 70, 0, 1));
      e.open += (want - e.open) * (o.still ? 1 : 0.045); if (e.open < 0.04) continue;
      const m = Math.min(e.r * 0.55, d * 0.3), ix = cx + (dx / d) * m, iy = cy + (dy / d) * m, pupil = Math.max(2.5, e.r * (0.2 + 0.2 * e.open)), gap = 3.4 + (1 - e.open) * 4;
      for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(SH - 1, cy + reach); y++) for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(SW - 1, cx + reach); x++) {
        const wx = x + camX, wy = y + camY; if (wx < 0 || wy < 0 || wx >= W || wy >= W) continue;
        const c = ((wy / P) | 0) * N + ((wx / P) | 0); if (cover[c] !== COVER.SHALLOW && cover[c] !== COVER.DEEP) continue;
        // rings crowd on the near side and spread on the far one, like looking down a hole that leans to you
        const ax = x - ix, ay = y - iy, a = Math.sqrt(ax * ax + ay * ay), far = (ax * dx + ay * dy) / (a * d + 0.01), v = a * (1 + 0.45 * far);
        if (a < pupil) { fb[y * SW + x] = U.ink; continue; }
        const n = (v - pupil) / gap, on = n - Math.floor(n) < 0.36;
        fb[y * SW + x] = !on ? U.ink : n < 1 ? (e.open > 0.6 ? U.flame : U.ember) : n < 2.5 + e.open * 3 ? U.ember : n < 6 ? U.rust : water;
      }
    }
  }

  /** Cairngorm: the Grey Man stands in the white beyond the print, and moves only when you do */
  function stranger(fb, o, printed) {
    if (id !== 'cairngorm') return;
    const { camX, camY, sx, sy } = o, m = Math.hypot(o.vx, o.vy);
    const white = (x, y) => { const cx = Math.floor((x + camX) / P), cy = Math.floor((y + camY) / P); return !printed(cx, cy); };
    if (!figure) figure = { x: 0, y: 0, step: 0, seen: 0, gone: o.clock, wait: 6 };
    const F = figure, fx = F.x - camX, fy = F.y - camY;
    if (m > 1 && !o.still) F.step += Math.min(0.03, m * 0.002);
    // it keeps a place until you print the ground it stands on, or leave it behind; then it is somewhere else
    if (F.seen && (!white(fx, fy - 60) || !white(fx, fy - 10) || fx < -30 || fx > SW + 30 || fy < 10 || fy > SH + 150)) { F.seen = 0; F.gone = o.clock; F.wait = 5 + (hash(F.x | 0, F.y | 0) % 9); }
    if (!F.seen && (o.clock - F.gone > F.wait || o.still)) {
      for (const [ax, ay] of m > 1 && o.vx < 0 ? [[-168, 78], [-150, 20], [168, 78], [150, 100]] : [[168, 78], [150, 20], [-168, 78], [-150, 100]]) {
        const X = sx + ax * (1 - 0.12 * o.grip), Y = sy + ay; if (X < 20 || X > SW - 20 || Y > SH + 30 || !white(X, Y - 60) || !white(X, Y - 10) || !white(X, Y - 110)) continue;
        F.x = X + camX; F.y = Y + camY; F.seen = 1; F.at = o.clock; break;
      }
    }
    if (!F.seen) return;
    const rise = o.still ? 1 : clamp((o.clock - F.at) / 1.8, 0, 1);
    // a slab, or someone standing very still: drawn in strokes that never quite meet, with nothing where the feet should be
    const tall = 128 + 22 * o.grip + 14 * o.power, cx = F.x - camX, foot = F.y - camY, side = sx < cx ? -1 : 1, stoop = 5 + 4 * wave(F.step);
    for (let x = Math.max(0, Math.floor(cx - 30)); x < Math.min(SW, cx + 30); x++) {
      const h = hash((x + camX) >> 1, 77), thin = (x + camX) & 1; if (thin && h & 1) continue;
      for (let y = Math.max(0, Math.floor(foot - tall)); y < Math.min(SH, foot); y++) {
        const v = (foot - y) / tall, u = Math.abs(x - cx - side * stoop * v * v * v);
        const w = v > 0.985 ? 0 : v > 0.885 ? 5.2 * Math.sqrt(1 - ((v - 0.935) / 0.052) ** 2) : v > 0.865 ? 4 : v > 0.8 ? 4 + (0.865 - v) * 125 : 12 - (0.8 - v) * 6 - (v > 0.3 && v < 0.55 ? 0.8 : 0);
        if (!(u < w) || v < 0.05 + (h >>> 3 & 31) / 90) continue;
        const wx = x + camX, wy = y + camY; if (wx >= 0 && wy >= 0 && printed((wx / P) | 0, (wy / P) | 0)) continue;
        const dens = rise * clamp(0.15 + 1.1 * v + 0.3 * o.grip + o.power, 0, 1);
        if (((h >>> 9) + wy * 5) % 23 / 23 < dens) fb[y * SW + x] = thin ? U.ash : v > 0.45 ? U.ink : U.slate;
      }
    }
  }

  /** wrap the drawing of built places: hold() before, recast() after; what changed is reprinted in the glen's own stuff */
  const hold = (fb) => { before.set(fb); };
  function recast(fb) {
    if (!stuff || !stuff.size) return;
    let last = -1, to = 0;
    for (let i = 0; i < fb.length; i++) { const c = fb[i]; if (c === before[i]) continue; if (c !== last) { last = c; to = stuff.get(c); } if (to !== undefined) fb[i] = to; }
  }
  return { reset, paint, over, stranger, hold, recast, get id() { return id; } };
}

/** a two-colour table for the instant a place wakes */
export function cutLut(id, lut) {
  const c = CUTS[id] || CUTS.corryvreckan, out = lut.slice();
  for (const k of ['paper', 'paper2', 'wood', 'woodDark', 'bog', 'snow', 'frost', 'rock', 'fog', 'char', 'slate', 'ash', 'grid']) out[I[k]] = U[c[0]];
  for (const k of ['BASE', 'SHADE', 'DEEP', 'ROCK', 'CLIFF']) out[ROLE[k]] = U[c[0]];
  for (const k of ['water', 'waterDeep', 'waterInk']) out[I[k]] = U[c[3]];
  if (c[4]) out[ROLE.CLIFF] = U[c[4]];
  out[ROLE.LINE] = U[c[1]]; out[ROLE.IDX] = U[c[2]]; out[I.ink] = U[c[2]]; out[I.magenta] = U[c[2]];
  return out;
}
