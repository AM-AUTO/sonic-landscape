/**
 * Round 4: landmarks are places. Every chain POI, and as many optional ones as fit, becomes a structure 16-30
 * cells across, carved into world.height / world.cover at build time, with parts the stone rolls into.
 *
 *   world.structures = [{ poiId, type, form, x, y, r, heading, need, line:{from,to}, parts:[part] }]
 *   part = { id, kind:'stone'|'wall'|'step'|'islet'|'lip'|'bank'|'door', x, y, z, note, solid, breakable,
 *            r                     a disc of radius r at (x,y)
 *            x2, y2, r             a segment from (x,y) to (x2,y2), r its half thickness (0 for a line) }
 *
 * `note` counts up from 0 along the line of play. Solid parts are colliders; the others are sensors. Everything
 * here is plain data (it crosses a worker boundary) and deterministic. The runtime is game/structures.js.
 */
import { COVER, MAP_SIZE as S, CELL_METERS } from './codes.js';

export const STANDARD_FORM = Object.freeze({
  trig: 'bowl', cairn: 'skittles', lochan: 'skerries', waterfall: 'flume', bothy: 'room', stone: 'circle', crag: 'gully', summit: 'ramp',
});
/** Different parts in one visit that count the structure as played. */
export const NEED_PARTS = Object.freeze({
  bowl: 3, skittles: 2, skerries: 3, flume: 3, room: 3, circle: 3, gully: 3, ramp: 4,
  whirlpool: 3, dam: 3, yew: 3, pinnacle: 3, viaduct: 3, scoop: 3, staircase: 4, wire: 3,
});
/** Bounding radius at full size, cells. */
const RADIUS = Object.freeze({
  bowl: 12, skittles: 13, skerries: 15, flume: 14, room: 9, circle: 10, gully: 13, ramp: 16,
  whirlpool: 14, dam: 15, yew: 11, pinnacle: 14, viaduct: 14, scoop: 13, staircase: 17, wire: 13,
});
const SCALES = [1, 0.84, 0.68];
/** The forms found in one glen only (a POI asks for one with `form`); each replaces that landmark's standard form. */
export const ONE_OFFS = Object.freeze(['whirlpool', 'dam', 'yew', 'pinnacle', 'viaduct', 'scoop', 'staircase', 'wire']);

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const angleGap = (a, b) => Math.abs(((a - b) % TAU + TAU * 1.5) % TAU - Math.PI);

/** Local frame of a structure: u along the line of play, v across it. */
function frame(cx, cy, heading) {
  const c = Math.cos(heading), s = Math.sin(heading);
  return {
    cx, cy, c, s, heading,
    at: (u, v) => [cx + u * c - v * s, cy + u * s + v * c],
    uv: (x, y) => [(x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c],
  };
}

const heightAt = (h, x, y) => {
  x = clamp(x, 0, S - 1.001); y = clamp(y, 0, S - 1.001);
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * S + x0;
  return (h[i] + (h[i + 1] - h[i]) * fx) * (1 - fy) + (h[i + S] + (h[i + S + 1] - h[i + S]) * fx) * fy;
};

/** Least-squares plane of the dry, open ground within r of (cx,cy), its tilt held to `gmax` metres a cell. */
function plane(h, cover, cx, cy, r, gmax) {
  let n = 0, sx = 0, sy = 0, sh = 0, sxx = 0, syy = 0, sxh = 0, syh = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(S - 1, Math.ceil(cy + r)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(S - 1, Math.ceil(cx + r)); x++) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const i = y * S + x, c = cover[i];
      if (c === COVER.CRAG || c === COVER.DEEP) continue;
      const v = h[i];
      n++; sx += dx; sy += dy; sh += v; sxx += dx * dx; syy += dy * dy; sxh += dx * v; syh += dy * v;
    }
  }
  if (n < 6) return { a: heightAt(h, cx, cy), bx: 0, by: 0 };
  const mx = sx / n, my = sy / n, mh = sh / n;
  let bx = (sxh - n * mx * mh) / Math.max(1e-6, sxx - n * mx * mx);
  let by = (syh - n * my * mh) / Math.max(1e-6, syy - n * my * my);
  const g = Math.hypot(bx, by);
  if (g > gmax) { bx *= gmax / g; by *= gmax / g; }
  // tilted like the ground, but standing at the height of its own middle: a summit stays a summit
  return { a: heightAt(h, cx, cy), bx, by };
}

/** Downhill direction of the ground over about `r` cells. */
function fallLine(h, cx, cy, r) {
  let gx = 0, gy = 0;
  for (let k = 0; k < 16; k++) {
    const a = (k * TAU) / 16, c = Math.cos(a), s = Math.sin(a);
    const v = heightAt(h, cx + c * r, cy + s * r);
    gx += v * c; gy += v * s;
  }
  return Math.hypot(gx, gy) < 1e-6 ? 0 : Math.atan2(-gy, -gx);
}

/** The direction with the most to fall in `len` cells and the least to climb on the way. */
function longestFall(h, cover, cx, cy, len) {
  let best = 0, bs = -Infinity;
  const h0 = heightAt(h, cx, cy);
  for (let k = 0; k < 32; k++) {
    const a = (k * TAU) / 32, c = Math.cos(a), s = Math.sin(a);
    let prev = h0, up = 0, rock = 0, off = 0;
    for (let d = 2; d <= len + 10; d += 2) {
      const x = cx + c * d, y = cy + s * d;
      if (x < 4 || y < 4 || x > S - 5 || y > S - 5) { off += 1; continue; }
      const v = heightAt(h, x, y);
      if (d <= len) up += Math.max(0, v - prev);
      const cov = cover[(y | 0) * S + (x | 0)];
      if (cov === COVER.CRAG || cov === COVER.DEEP) rock++;
      prev = v;
    }
    const score = (h0 - heightAt(h, cx + c * len, cy + s * len)) - 1.5 * up - 6 * rock - 60 * off;
    if (score > bs) { bs = score; best = a; }
  }
  return best;
}

/** Long axis of the water around (cx,cy), or null where there is too little of it. */
function waterAxis(water, cx, cy, r) {
  let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
  for (let y = Math.max(0, cy - r | 0); y <= Math.min(S - 1, cy + r); y++) {
    for (let x = Math.max(0, cx - r | 0); x <= Math.min(S - 1, cx + r); x++) {
      if (!water[y * S + x]) continue;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy > r * r) continue;
      n++; sx += dx; sy += dy; sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
  }
  if (n < 20) return null;
  const a = sxx / n - (sx / n) ** 2, b = syy / n - (sy / n) ** 2, c = sxy / n - (sx / n) * (sy / n);
  return 0.5 * Math.atan2(2 * c, a - b);
}

/**
 * Shape the ground: for every height sample near the structure, blend toward `target(u, v, d)` (metres) with a
 * weight that is full inside `inside(u, v)` and fades over `fade` cells outside it.
 */
function sculpt(w, F, reach, dist, target, fade = 6) {
  const { h, lo, hi } = w;
  const x0 = Math.max(1, Math.floor(F.cx - reach)), x1 = Math.min(S - 2, Math.ceil(F.cx + reach));
  const y0 = Math.max(1, Math.floor(F.cy - reach)), y1 = Math.min(S - 2, Math.ceil(F.cy + reach));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [u, v] = F.uv(x, y);
      const d = dist(u, v);
      if (d >= fade) continue;
      const k = 1 - smooth(d / fade);
      const i = y * S + x;
      h[i] = clamp(h[i] + (target(u, v, x, y) - h[i]) * k, lo, hi);
    }
  }
}

/** Lay a floor: cells with dist(u,v) <= 0 become `floor` unless a path; rock within `clear` cells is opened. */
function pave(w, F, reach, dist, floor, clear = 2) {
  const { cover, stream } = w;
  const x0 = Math.max(0, Math.floor(F.cx - reach)), x1 = Math.min(S - 1, Math.ceil(F.cx + reach));
  const y0 = Math.max(0, Math.floor(F.cy - reach)), y1 = Math.min(S - 1, Math.ceil(F.cy + reach));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const [u, v] = F.uv(x + 0.5, y + 0.5);
      const d = dist(u, v);
      if (d > clear) continue;
      const i = y * S + x, c = cover[i];
      stream[i] = 0;
      if (c === COVER.PATH) continue;
      if (d <= 0 ? floor !== c : c === COVER.CRAG || c === COVER.DEEP) cover[i] = floor;
    }
  }
}

const disc = (r) => (u, v) => Math.hypot(u, v) - r;
const capsule = (u0, u1, half) => (u, v) => Math.hypot(u - clamp(u, u0, u1), Math.max(0, Math.abs(v) - half));

// ------------------------------------------------------------------ the standard forms
// Each: (w, c) -> { parts, x, y, line } where c = {cx, cy, heading, s (scale), poi, F}. Coordinates of parts are
// given in the local frame and turned into cells by the helpers d() (disc) and l() (segment).

function partsIn(F) {
  const parts = [];
  return {
    parts,
    d(kind, u, v, r, extra) {
      const [x, y] = F.at(u, v);
      parts.push({ id: parts.length, kind, x: +x.toFixed(2), y: +y.toFixed(2), r: +r.toFixed(2), z: 0, note: 0, solid: false, breakable: false, ...extra });
    },
    l(kind, u1, v1, u2, v2, r, extra) {
      const [x, y] = F.at(u1, v1), [x2, y2] = F.at(u2, v2);
      parts.push({ id: parts.length, kind, x: +x.toFixed(2), y: +y.toFixed(2), x2: +x2.toFixed(2), y2: +y2.toFixed(2), r, z: 0, note: 0, solid: false, breakable: false, ...extra });
    },
  };
}

const FORMS = {
  // a banked bowl round the pillar, three gaps in the banking
  bowl(w, { F, s }) {
    const P = plane(w.h, w.cover, F.cx, F.cy, 12 * s, 6);
    const top = 1.2 * s * CELL_METERS, foot = 4.6 * s, crest = 8.8 * s, out = 12 * s;
    const gaps = [0, TAU / 3, (2 * TAU) / 3];
    const bank = (u, v) => {
      const d = Math.hypot(u, v), a = Math.atan2(v, u);
      let g = 1;
      for (const q of gaps) g = Math.min(g, smooth((angleGap(a, q) - 0.34) / 0.34));
      const rise = d < foot ? 0 : d < crest ? smooth((d - foot) / (crest - foot)) : 1 - smooth((d - crest) / (out - crest));
      return top * rise * g;
    };
    sculpt(w, F, out + 8, disc(out - 1), (u, v, x, y) => P.a + P.bx * (x - F.cx) + P.by * (y - F.cy) + bank(u, v));
    pave(w, F, out + 3, disc(out - 1), COVER.ROCK);
    const q = partsIn(F);
    for (const mid of [TAU / 6, TAU / 2, (5 * TAU) / 6]) for (const off of [-0.45, 0, 0.45]) {
      const a = mid + off, r = 7.6 * s;
      q.d('bank', Math.cos(a) * r, Math.sin(a) * r, 1.8 * s, { z: 1 });
    }
    q.d('stone', 0, 0, 0.55, { z: 2, solid: true, e: 0.5, kick: 0, standing: 'trig' });
    return { parts: q.parts, line: [-out - 4, out + 4] };
  },

  // cairns set like skittles: a wide triangle, gaps the stone fits through, so the line chosen decides what falls
  skittles(w, { F, s }) {
    const P = plane(w.h, w.cover, F.cx, F.cy, 13 * s, 7);
    sculpt(w, F, 13 * s + 8, disc(11 * s), (u, v, x, y) => P.a + P.bx * (x - F.cx) + P.by * (y - F.cy));
    pave(w, F, 13 * s + 2, disc(12 * s), COVER.MOOR);
    const q = partsIn(F);
    const pin = (u, v) => q.d('stone', u * s, v * s, 1.25, { z: 1.4, solid: true, breakable: true, e: 0.5, kick: 0, standing: 'cairn' });
    pin(-10, 0);
    pin(-3.4, -4); pin(-3.4, 4);
    pin(3.4, -8); pin(3.4, 0); pin(3.4, 8);
    pin(10, -5); pin(10, 0); pin(10, 5);
    return { parts: q.parts, line: [-17 * s, 17 * s] };
  },

  // tuned rings in a line across the water: each skip rings one
  skerries(w, { F, s, poi }) {
    const onWater = !!w.water[poi.y * S + poi.x];
    if (!onWater) {
      const a = 14 * s, b = 6 * s;
      const P = plane(w.h, w.cover, F.cx, F.cy, a, 1.5);
      let level = Infinity;
      for (let k = 0; k < 24; k++) {
        const t = (k * TAU) / 24, [x, y] = F.at(Math.cos(t) * (a + 1), Math.sin(t) * (b + 1));
        level = Math.min(level, P.a + P.bx * (x - F.cx) + P.by * (y - F.cy));
      }
      level -= 1;
      const e = (u, v) => Math.hypot(u / a, v / b);
      sculpt(w, F, a + 6, (u, v) => (e(u, v) - 1) * b, () => level - 2, 0.01);
      // the shore: down to the water over a few cells all round
      sculpt(w, F, a + 6, (u, v) => (e(u, v) <= 1 ? 99 : (e(u, v) - 1) * b), () => level + 1, 3.5);
      const x0 = Math.floor(F.cx - a - 2), x1 = Math.ceil(F.cx + a + 2), y0 = Math.floor(F.cy - a - 2), y1 = Math.ceil(F.cy + a + 2);
      for (let y = Math.max(0, y0); y <= Math.min(S - 1, y1); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(S - 1, x1); x++) {
          const [u, v] = F.uv(x + 0.5, y + 0.5);
          const q = e(u, v);
          if (q > 1.3) continue;
          const i = y * S + x;
          w.stream[i] = 0;
          if (w.cover[i] === COVER.PATH) continue;           // a path stays: stepping stones over the water
          if (q <= 0.6) w.cover[i] = COVER.DEEP;
          else if (q <= 1) w.cover[i] = COVER.SHALLOW;
          else if (w.cover[i] === COVER.CRAG || w.cover[i] === COVER.DEEP) w.cover[i] = COVER.MOOR;
        }
      }
    }
    const q = partsIn(F);
    // one skip apart at a good roll, with open water between
    for (let k = 0; k < 5; k++) q.d('islet', (k - 2) * 5.2 * s, (k & 1 ? 0.5 : -0.5) * s, 1.9, { z: 0.3 });
    // two rings off to the sides, for a stone that comes across the line
    for (const [u, v] of [[-2.6, 4.4], [2.6, -4.4]]) q.d('islet', u * s, v * s, 1.8, { z: 0.3 });
    // this water throws a skipping stone high and keeps its speed
    return { parts: q.parts, line: [-19 * s, 19 * s], fx: { skim: { x: F.cx, y: F.cy, r: 15 * s, speed: 5, loss: 0.1, hop: 11 } } };
  },

  // a stepped flume with a lip: the POI is at the lip
  flume(w, { F, s, poi }) {
    const L = frame(poi.x + 0.5, poi.y + 0.5, F.heading);
    const P = plane(w.h, w.cover, L.cx, L.cy, 8, 10);
    const h0 = P.a, C = CELL_METERS;
    const steps = [-15, -12.5, -10, -7.5, -5, -2.5].map((u) => u * s);
    // the steps take up what the hill gives from the head of the flume to the lip
    const rise = clamp((heightAt(w.h, ...L.at(-18 * s, 0)) - h0) / C, 0.7, 3.6) / steps.length;
    const floor = (u) => {
      let z = 0;
      for (const k of steps) z += rise * (1 - smooth((u - (k - 0.7)) / 1.4));
      z += 0.35 * s * smooth((u + 1.8 * s) / (1.8 * s)) * (1 - smooth(u / (2.6 * s)));   // the kicker at the lip
      z -= 2.6 * s * smooth(u / (2.6 * s));
      z -= 0.08 * Math.max(0, u - 2.6 * s);
      return h0 + z * C;
    };
    const u0 = -18 * s, u1 = 8 * s;
    sculpt(w, L, 24 * s + 8, capsule(u0, u1, 3 * s), (u, v) => floor(u) + 1.2 * s * C * smooth((Math.abs(v) - 2.4 * s) / (2 * s)) * (1 - smooth((Math.abs(v) - 4.6 * s) / (2 * s))), 4);
    pave(w, L, 24 * s + 6, capsule(u0, u1, 3 * s), COVER.ROCK);
    for (let u = u0; u <= u1; u += 0.4) {                  // the burn that runs down it
      const [x, y] = L.at(u, 0);
      if (x >= 0 && y >= 0 && x < S && y < S) w.stream[(y | 0) * S + (x | 0)] = 1;
    }
    const q = partsIn(L);
    const half = 3.2 * s;
    for (const k of steps) q.l('step', k, -half, k, half, 0, { z: 0.4 });
    q.l('lip', 0, -half, 0, half, 0, { z: 0.6 });
    q.d('islet', 5.2 * s, 0, 2.4 * s, { z: 0.2 });
    const [x, y] = L.at(-5 * s, 0), [ax, ay] = L.at(-16 * s, 0), [bx, by] = L.at(0, 0);
    // the burn has hold of a stone that runs down it, and sends it off the lip at a lick
    return { parts: q.parts, x, y, line: [u0 - 1, 14 * s], origin: L, fx: { rails: [{ ax, ay, bx, by, speed: 24, catch: 5, down: true }] } };
  },

  // a roofless room: two doors, walls that knock
  room(w, { F, s }) {
    const P = plane(w.h, w.cover, F.cx, F.cy, 9 * s, 7);
    sculpt(w, F, 9 * s + 8, disc(7.4 * s), (u, v, x, y) => P.a + P.bx * (x - F.cx) + P.by * (y - F.cy));
    pave(w, F, 9 * s + 2, disc(8.4 * s), COVER.ROCK);
    const q = partsIn(F);
    const hw = 5.6 * s, hh = 4.8 * s, door = Math.max(1.8, 2.3 * s);
    const wall = (u1, v1, u2, v2) => q.l('wall', u1, v1, u2, v2, 0.3, { z: 1.4, solid: true, e: 0.8, kick: 3.5 });
    // the doors are not opposite one another: straight in means a knock before straight out
    const set = 1.1 * s;                                      // how far off the middle each door sits
    wall(-hw, -set - door, -hw, -hh); wall(-hw, -hh, 0, -hh); wall(0, -hh, hw, -hh); wall(hw, -hh, hw, set - door);
    q.l('door', hw, set - door, hw, set + door, 0, { z: 1.4 });
    wall(hw, set + door, hw, hh); wall(hw, hh, 0, hh); wall(0, hh, -hw, hh); wall(-hw, hh, -hw, -set + door);
    q.l('door', -hw, -set + door, -hw, -set - door, 0, { z: 1.4 });
    wall(1.4 * s, -1.3 * s, 2.6 * s, 1.3 * s);                // the chimney breast: something to knock on inside
    return { parts: q.parts, line: [-13 * s, 13 * s], w: +hw.toFixed(2), h: +hh.toFixed(2) };
  },

  // a ring of nine stones round the stone, on a shallow dish
  circle(w, { F, s }) {
    const P = plane(w.h, w.cover, F.cx, F.cy, 11 * s, 7);
    const R = 7.3 * s, dish = 0.75 * s * CELL_METERS;
    sculpt(w, F, R + 9, disc(R + 1), (u, v, x, y) => {
      const t = Math.hypot(u, v) / R;
      return P.a + P.bx * (x - F.cx) + P.by * (y - F.cy) + 0.4 * dish - (t < 1 ? dish * (1 - t * t) : 0);
    });
    pave(w, F, R + 4, disc(R + 2), COVER.MOOR);
    const q = partsIn(F);
    for (let k = 0; k < 9; k++) {
      const a = TAU / 18 + (k * TAU) / 9;
      q.d('stone', Math.cos(a) * R, Math.sin(a) * R, 1.2 * s, { z: 2.2, solid: true, e: 0.88, kick: 8, standing: 'stone' });
    }
    q.d('stone', 0, 0, 0.6, { z: 2.8, solid: true, e: 0.8, kick: 4, standing: 'stone' });
    return { parts: q.parts, line: [-R - 7, R + 7] };
  },

  // a narrow gully, falling, with saw-toothed walls to bounce between
  gully(w, { F, s }) {
    const P = plane(w.h, w.cover, F.cx, F.cy, 8, 8);
    const u0 = -12 * s, u1 = 12 * s;
    const fall = clamp((heightAt(w.h, ...F.at(u0, 0)) - heightAt(w.h, ...F.at(u1, 0))) / (u1 - u0), 0.07 * CELL_METERS, 0.24 * CELL_METERS);
    sculpt(w, F, 14 * s + 7, capsule(u0, u1, 4.4 * s), (u) => P.a - fall * clamp(u, u0 - 3, u1 + 3), 4);
    pave(w, F, 14 * s + 6, capsule(u0 - 2, u1 + 2, 4.6 * s), COVER.ROCK);
    const q = partsIn(F);
    const wall = (side, k) => {
      // teeth from each side in turn, reaching just past the middle: the way down snakes between them. The faces lie
      // shallow to the fall, so every knock sends the stone on down.
      const at = (j) => [u0 + j * 4.8 * s, side * ((j === 0 || j === 5 ? 4.6 : (j + (side > 0 ? 0 : 1)) & 1 ? 3.0 : 0.55) * s)];
      const [a, b] = at(k), [c, d] = at(k + 1);
      q.l('wall', a, b, c, d, 0.35, { z: 1.8, solid: true, e: 0.75, kick: 2, face: 'crag' });
    };
    // a way in through each side, not opposite one another
    for (let k = 0; k < 5; k++) { if (k !== 1) wall(1, k); if (k !== 3) wall(-1, k); }
    return { parts: q.parts, line: [-16 * s, 16 * s] };
  },

  // a broad chute cut down the mountain, banked sides, a lip at the head
  ramp(w, { F, s, poi }) {
    const L = frame(poi.x + 0.5, poi.y + 0.5, F.heading);
    const C = CELL_METERS, len = 30 * s, half = 3.8 * s, top = heightAt(w.h, L.cx, L.cy);
    const [ex, ey] = L.at(len, 0);
    const g = clamp((top - heightAt(w.h, ex, ey)) / C / (len - 3), 0.2, 0.36);
    const floor = (u) => {
      let z = -g * Math.max(0, u - 3.4 * s);
      z += 0.3 * smooth((u - 0.5) / (1.9 * s)) * (1 - smooth((u - 2.4 * s) / 0.6));   // the lip
      z -= 0.6 * s * smooth((u - 2.4 * s) / (1.4 * s));                               // and the drop off it
      z += 0.6 * s * smooth((u - (len - 6 * s)) / (2.4 * s)) * (1 - smooth((u - (len - 3.4 * s)) / (2 * s)));
      return top + z * C;
    };
    const bank = (v) => 1.3 * s * C * smooth((Math.abs(v) - half * 0.8) / (2.2 * s)) * (1 - smooth((Math.abs(v) - half - 2.2 * s) / (2 * s)));
    sculpt(w, L, len + 12, capsule(0, len, half + 2.4 * s), (u, v) => floor(clamp(u, -1, len)) + bank(v) * smooth((u - 3) / 3), 5);
    pave(w, L, len + 8, capsule(0, len, half + 1.5), COVER.ROCK);
    const q = partsIn(L);
    q.l('lip', 2.4 * s, -half, 2.4 * s, half, 0, { z: 0.6 });
    for (const u of [7, 11, 15, 19, 23]) q.l('step', u * s, -half, u * s, half, 0, { z: 0.4 });
    for (const [u, v] of [[9, 1], [17, -1]]) q.d('bank', u * s, v * (half + 0.3), 1.8, { z: 1 });
    q.l('bank', len - 4.6 * s, -half, len - 4.6 * s, half, 0, { z: 0.8 });
    const [x, y] = L.at(len / 2, 0), [ax, ay] = L.at(4 * s, 0), [bx, by] = L.at(len - 6 * s, 0);
    // once it has hold of the stone the chute runs it up to a fair lick, downhill only
    return { parts: q.parts, x, y, line: [0.5, len + 6], origin: L, fx: { rails: [{ ax, ay, bx, by, speed: 19, catch: 4, down: true }] } };
  },

  // ---------------------------------------------------------------- the eight one-offs, one to a glen

  // Corryvreckan: the whirlpool. A spiral ridden inwards, and the eye flings the stone out.
  whirlpool(w, { F, s }) {
    const q = partsIn(F);
    for (let k = 0; k < 9; k++) {
      const a = k * 1.35, r = (12 - k * 1.05) * s;
      q.d('islet', Math.cos(a) * r, Math.sin(a) * r, 2.6, { z: 0.3 });
    }
    q.d('lip', 0, 0, 2.6 * s, { z: 0.2 });
    return {
      parts: q.parts, line: [-18 * s, 18 * s],
      fx: {
        swirl: { x: F.cx, y: F.cy, r: 14 * s, spiral: 0.14, pace: 13, dir: 1 },
        fling: { x: F.cx, y: F.cy, r: 2.8 * s, speed: 19, after: 6, dir: shoreward(w.cover, F.cx, F.cy) },
        skim: { x: F.cx, y: F.cy, r: 26 * s, speed: 3.5, loss: 0.04, hop: 6 },
      },
    };
  },

  // Cruachan: the dam. Down the spillway and into the turbine drum, whose vanes ring as it is spun round.
  dam(w, { F, s, poi }) {
    const L = frame(poi.x + 0.5, poi.y + 0.5, F.heading);
    const C = CELL_METERS, h0 = heightAt(w.h, L.cx, L.cy);
    const floor = (u) => h0 + 1.8 * s * C * (1 - smooth((u + 13 * s) / (10 * s)));
    const bank = (u, v) => (u < -3 * s ? 1.1 * s * C * smooth((Math.abs(v) - 2.6 * s) / (1.6 * s)) * (1 - smooth((Math.abs(v) - 5 * s) / (2 * s))) : 0);
    const R = 7.4 * s, cu = 5 * s;
    const shape = (u, v) => Math.min(capsule(-16 * s, -3 * s, 4 * s)(u, v), Math.hypot(u - cu, v) - R - 1);
    sculpt(w, L, 24 * s + 8, shape, (u, v) => floor(u) + bank(u, v) - (Math.hypot(u - cu, v) < R ? 0.5 * s * C * (1 - ((u - cu) ** 2 + v * v) / (R * R)) : 0), 5);
    pave(w, L, 24 * s + 4, shape, COVER.ROCK);
    // the reservoir held behind the wall, a pool either side of the spillway
    const pool = (u, v) => Math.hypot(u - clamp(u, -18 * s, -15 * s), Math.abs(v) - 7.6 * s) - 2.8 * s;
    sculpt(w, L, 22 * s + 6, pool, () => floor(-16 * s) - 0.35 * s * C, 2);
    for (let y = Math.max(0, Math.floor(L.cy - 24 * s)); y <= Math.min(S - 1, Math.ceil(L.cy + 24 * s)); y++) {
      for (let x = Math.max(0, Math.floor(L.cx - 24 * s)); x <= Math.min(S - 1, Math.ceil(L.cx + 24 * s)); x++) {
        const i = y * S + x;
        if (pool(...L.uv(x + 0.5, y + 0.5)) <= 0 && w.cover[i] !== COVER.PATH) { w.cover[i] = COVER.SHALLOW; w.water[i] = 1; }
      }
    }
    const q = partsIn(L);
    const wall = (u1, v1, u2, v2, extra) => q.l('wall', u1, v1, u2, v2, 0.35, { z: 1.8, solid: true, e: 0.8, kick: 3, ...extra });
    wall(-12 * s, -11 * s, -12 * s, -3 * s); wall(-12 * s, 3 * s, -12 * s, 11 * s);        // the dam, with its slot
    for (const u of [-10, -7, -4]) q.l('step', u * s, -2.8 * s, u * s, 2.8 * s, 0, { z: 0.4 });
    // the drum: open to the spillway and, opposite and aside, to the tailrace
    const gapIn = Math.PI, gapOut = 0.5, arc = (a) => [cu + Math.cos(a) * R, Math.sin(a) * R];
    for (let k = 0; k < 12; k++) {
      const a = (k * TAU) / 12, b = ((k + 1) * TAU) / 12, m = (a + b) / 2;
      if (angleGap(m, gapIn) < 0.62 || angleGap(m, gapOut) < 0.55) continue;
      wall(...arc(a), ...arc(b));
    }
    for (let k = 0; k < 4; k++) {
      const a = TAU / 8 + (k * TAU) / 4;
      q.d('stone', cu + Math.cos(a) * R * 0.52, Math.sin(a) * R * 0.52, 0.75 * s, { z: 1.6, solid: true, e: 0.9, kick: 6, standing: 'vane' });
    }
    q.l('door', cu + Math.cos(gapOut - 0.5) * R, Math.sin(gapOut - 0.5) * R, cu + Math.cos(gapOut + 0.5) * R, Math.sin(gapOut + 0.5) * R, 0, { z: 1.8 });
    const [x, y] = L.at(-2 * s, 0), [dx, dy] = L.at(cu, 0);
    return { parts: q.parts, x, y, line: [-20 * s, 18 * s], origin: L, fx: { swirl: { x: dx, y: dy, r: R - 0.8, tangent: 11, inward: 0, dir: 1, seconds: 4 } } };
  },

  // Lyon: the Fortingall yew. A split hollow trunk, in one side and out the other; time runs slow inside.
  yew(w, { F, s }) {
    const P = plane(w.h, w.cover, F.cx, F.cy, 11 * s, 6);
    sculpt(w, F, 11 * s + 8, disc(9.5 * s), (u, v, x, y) => P.a + P.bx * (x - F.cx) + P.by * (y - F.cy));
    pave(w, F, 11 * s + 2, disc(10.5 * s), COVER.WOOD);
    const q = partsIn(F);
    const wall = (u1, v1, u2, v2) => q.l('wall', u1 * s, v1 * s, u2 * s, v2 * s, 0.6, { z: 2.2, solid: true, e: 0.8, kick: 3, face: 'wood' });
    // two halves of the trunk, bellied, each split again
    wall(-9, 3.4, -4, 4.8); wall(-4, 4.8, 1, 5.1); wall(4, 4.8, 9, 3.4);
    wall(-9, -3.4, -4, -4.8); wall(-1, -5.1, 4, -4.8); wall(4, -4.8, 9, -3.4);
    for (const [u, v] of [[-2.6, 1.6], [3, -1.8]]) q.d('stone', u * s, v * s, 0.7, { z: 1.2, solid: true, e: 0.85, kick: 4, standing: 'knot' });
    q.l('door', -8.6 * s, -3.4 * s, -8.6 * s, 3.4 * s, 0, { z: 2 });
    q.l('door', 8.6 * s, -3.4 * s, 8.6 * s, 3.4 * s, 0, { z: 2 });
    q.l('door', 0, -2.4 * s, 0, 2.4 * s, 0, { z: 2 });
    return { parts: q.parts, line: [-15 * s, 15 * s], w: +(9 * s).toFixed(2), h: +(4.6 * s).toFixed(2) };
  },

  // Cuillin: the Pinnacle. A narrow fin ridden along its edge, rock teeth alternating along it.
  pinnacle(w, { F, s }) {
    const C = CELL_METERS, u0 = -13 * s, u1 = 13 * s, v0 = -23 * s, v1 = 21 * s;
    // one even, gentle grade through the middle's own height, whatever the ridge does: both ends can be ridden
    const h0 = heightAt(w.h, F.cx, F.cy);
    const g = clamp((heightAt(w.h, ...F.at(v0, 0)) - heightAt(w.h, ...F.at(v1, 0))) / (v1 - v0), -0.25 * C, 0.25 * C);
    const crest = (u) => h0 - g * clamp(u, v0, v1);
    const flare = (u) => 2.4 * s + 3 * s * smooth((Math.abs(u) - 7 * s) / (6 * s));          // half width: open mouths
    const groove = (v) => -0.3 * s * C * (1 - smooth(Math.abs(v) / (1.5 * s)));
    sculpt(w, F, v1 + 14 * s, capsule(v0, v1, 6 * s), (u, v) => crest(u) + groove(v)
      - 1.2 * s * C * smooth((Math.abs(v) - flare(u)) / (2.6 * s)) * smooth((u - u0) / (3 * s)) * smooth((u1 - u) / (3 * s)), 5);
    pave(w, F, v1 + 14 * s, capsule(v0, v1, 6 * s), COVER.ROCK);
    const q = partsIn(F);
    for (let k = -2; k <= 2; k++) q.l('step', k * 4.6 * s, -2 * s, k * 4.6 * s, 2 * s, 0, { z: 0.4 });
    for (let k = 0; k < 4; k++) {
      const u = (k - 1.5) * 5.4 * s, side = k & 1 ? -1 : 1;
      q.l('wall', u - 1.1 * s, side * 2.8 * s, u + 1.1 * s, side * 2.3 * s, 0.3, { z: 1, solid: true, e: 0.8, kick: 2.5, face: 'crag' });
    }
    // chockstones in the two mouths: whatever comes up the flare knocks on one
    for (const u of [-11.5, 11.5]) for (const v of [-3.2, 3.2]) q.d('bank', u * s, v * s, 2.2 * s, { z: 1 });
    // and the fallen blocks at its foot, for a stone that comes at it slantwise
    for (const u of [-8.5, 8.5]) for (const v of [-8, 8]) q.d('bank', u * s, v * s, 2.4 * s, { z: 1 });
    const [ax, ay] = F.at(u0 - 2, 0), [bx, by] = F.at(u1 + 2, 0);
    return { parts: q.parts, line: [-18 * s, 18 * s], fx: { rails: [{ ax, ay, bx, by, speed: 21, catch: 3, reach: 2.8, cos: 0.82 }] } };
  },

  // Rannoch: the viaduct. A long run of arches, each ringing as the stone goes under.
  viaduct(w, { F, s }) {
    const P = plane(w.h, w.cover, F.cx, F.cy, 13 * s, 3);
    sculpt(w, F, 14 * s + 8, capsule(-13 * s, 13 * s, 4.5 * s), (u, v, x, y) => P.a + P.bx * (x - F.cx) + P.by * (y - F.cy), 5);
    pave(w, F, 14 * s + 4, capsule(-14 * s, 14 * s, 4.5 * s), COVER.ROCK);
    const q = partsIn(F);
    for (let k = -3; k <= 3; k++) {
      const u = k * 4.2 * s;
      for (const v of [-3.4 * s, 3.4 * s]) q.d('stone', u, v, 0.8 * s, { z: 3, solid: true, e: 0.85, kick: 3, standing: 'pier' });
      q.l('door', u, -2.6 * s, u, 2.6 * s, 0, { z: 3 });
    }
    return { parts: q.parts, line: [-18 * s, 18 * s] };
  },

  // Cairngorm: the wind scoop. A snow bowl with a high back wall, and a wind at the bottom that lifts.
  scoop(w, { F, s }) {
    const C = CELL_METERS, P = plane(w.h, w.cover, F.cx, F.cy, 12 * s, 5), R = 11 * s;
    sculpt(w, F, R + 10, disc(R + 1), (u, v, x, y) => {
      const d = Math.hypot(u, v) / R, back = smooth(u / (R * 0.7));
      const z = d < 1 ? -1.3 * s * (1 - d * d) + 1.3 * s * back * d * d : 1.3 * s * back * (1 - smooth((d - 1) * 3));
      return P.a + P.bx * (x - F.cx) + P.by * (y - F.cy) + z * C;
    });
    pave(w, F, R + 4, disc(R + 1), COVER.SNOW);
    const q = partsIn(F);
    for (let k = 0; k < 8; k++) { const a = (k * TAU) / 8; q.d('bank', Math.cos(a) * R * 0.66, Math.sin(a) * R * 0.66, 4 * s, { z: 1 }); }
    q.d('lip', 0, 0, 3.8 * s, { z: 0.2 });
    return { parts: q.parts, line: [-R - 6, R + 6], fx: { lift: { x: F.cx, y: F.cy, r: 3.8 * s, vz: 13, boost: 3 } } };
  },

  // Coe: the Devil's Staircase. Tight banked switchbacks down off the top.
  staircase(w, { F, s, poi }) {
    const L = frame(poi.x + 0.5, poi.y + 0.5, F.heading);
    const C = CELL_METERS, len = 30 * s, top = heightAt(w.h, L.cx, L.cy);
    const g = clamp((top - heightAt(w.h, ...L.at(len, 0))) / C / len, 0.14, 0.3);
    const turns = [[0, 0], [6, 3.6], [12, -3.6], [18, 3.6], [24, -3.6], [30, 0]].map(([u, v]) => [u * s, v * s]);
    sculpt(w, L, len + 12, capsule(0, len, 6.5 * s), (u, v) => top - g * C * clamp(u, 0, len) + 1 * s * C * smooth((Math.abs(v) - 5 * s) / (2 * s)) * smooth((u - 2) / 3), 5);
    pave(w, L, len + 8, capsule(0, len, 6.5 * s), COVER.ROCK);
    const q = partsIn(L);
    for (let k = 1; k < turns.length - 1; k++) {
      const [u, v] = turns[k], side = Math.sign(v);
      // the banked corner: two faces leaning round the turn
      q.l('wall', u - 3 * s, v + side * 1.1 * s, u, v + side * 2.2 * s, 0.35, { z: 1.4, solid: true, e: 0.75, kick: 3, face: 'wall' });
      q.l('wall', u, v + side * 2.2 * s, u + 2.2 * s, v + side * 0.9 * s, 0.35, { z: 1.4, solid: true, e: 0.75, kick: 3, face: 'wall' });
    }
    for (const u of [3, 9, 15, 21, 27]) q.l('step', u * s, -4.6 * s, u * s, 4.6 * s, 0, { z: 0.4 });
    const [x, y] = L.at(len / 2, 0);
    return { parts: q.parts, x, y, line: [0.5, len + 6], origin: L };
  },

  // Nevis: the wire at Steall. A sagging line across the gorge; hold it and it carries the stone over.
  wire(w, { F, s }) {
    const C = CELL_METERS, h0 = heightAt(w.h, F.cx, F.cy);
    const deck = (u) => h0 - 0.7 * s * C * (1 - (u / (9 * s)) ** 2);
    const gorge = (u, v) => {
      const inU = 1 - smooth((Math.abs(u) - 4.5 * s) / (3.5 * s)), inV = 1 - smooth((Math.abs(v) - 8 * s) / (5 * s));
      const trench = h0 - 2.6 * s * C * inU * inV;
      return Math.abs(u) < 9 * s ? Math.max(trench, deck(u) - (deck(u) - trench) * smooth((Math.abs(v) - 1.1) / 1.3)) : trench;
    };
    sculpt(w, F, 13 * s + 8, capsule(-9 * s, 9 * s, 9 * s), gorge, 5);
    pave(w, F, 13 * s + 2, capsule(-9 * s, 9 * s, 9 * s), COVER.ROCK);
    for (let v = -13 * s; v <= 13 * s; v += 0.5) if (Math.abs(v) > 2) { const [x, y] = F.at(0, v); if (x >= 0 && y >= 0 && x < S && y < S) w.stream[(y | 0) * S + (x | 0)] = 1; }
    const q = partsIn(F);
    for (const u of [-9, 9]) for (const v of [-2.4, 2.4]) q.d('stone', u * s, v * s, 0.55, { z: 2.4, solid: true, e: 0.8, kick: 3, standing: 'post' });
    for (let k = -3; k <= 3; k++) q.l('step', k * 2.4 * s, -1.4, k * 2.4 * s, 1.4, 0, { z: 0.3 });
    const [ax, ay] = F.at(-10 * s, 0), [bx, by] = F.at(10 * s, 0);
    return { parts: q.parts, line: [-15 * s, 15 * s], fx: { rails: [{ ax, ay, bx, by, speed: 14, catch: 3 }] } };
  },

};

const DOWNHILL = new Set(['flume', 'gully', 'ramp', 'staircase', 'dam']);

/** Where a form of this size would sit for a POI (the one-offs are placed first, so nothing crowds them out): its centre, heading and bounding radius. */
function site(w, poi, form, s) {
  const px = poi.x + 0.5, py = poi.y + 0.5;
  let heading, x = px, y = py;
  if (form === 'ramp' || form === 'staircase') {
    heading = longestFall(w.h, w.cover, px, py, 30 * s);
    x += Math.cos(heading) * 15 * s; y += Math.sin(heading) * 15 * s;
  } else if (form === 'dam') {
    heading = fallLine(w.h, px, py, 10);
    x -= Math.cos(heading) * 2 * s; y -= Math.sin(heading) * 2 * s;
  } else if (form === 'pinnacle') heading = poi.bearing ?? fallLine(w.h, px, py, 10);   // a fin runs along its ridge
  else if (form === 'flume') {
    heading = fallLine(w.h, px, py, 9);
    x -= Math.cos(heading) * 5 * s; y -= Math.sin(heading) * 5 * s;
  } else if (form === 'gully') heading = fallLine(w.h, px, py, 10);
  else {
    const axis = form === 'skerries' ? waterAxis(w.water, px, py, 14) : null;
    heading = axis ?? fallLine(w.h, px, py, 10) + Math.PI / 2;      // along the contour: a level way in and out
  }
  return { x, y, heading, r: RADIUS[form] * s };
}

/** Forms that want a floor: how far (m) the ground round a spot strays from one tilted sheet. */
const PLANAR = new Set(['bowl', 'skittles', 'skerries', 'circle']);
const ROUGH_OK = 45, SEAT_REACH = 12;
function rough(w, cx, cy, r) {
  const P = plane(w.h, w.cover, cx, cy, r, 10);
  let worst = 0;
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(S - 1, Math.ceil(cy + r)); y += 2) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(S - 1, Math.ceil(cx + r)); x += 2) {
      const dx = x - cx, dy = y - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const d = Math.abs(w.h[y * S + x] - (P.a + P.bx * dx + P.by * dy));
      if (d > worst) worst = d;
    }
  }
  return worst;
}

/** The direction of the nearest dry ground. */
function shoreward(cover, cx, cy) {
  for (let r = 4; r < 80; r += 1) {
    for (let k = 0; k < 64; k++) {
      const a = (k * TAU) / 64, x = Math.floor(cx + Math.cos(a) * r), y = Math.floor(cy + Math.sin(a) * r);
      if (x < 2 || y < 2 || x >= S - 2 || y >= S - 2) continue;
      const c = cover[y * S + x];
      if (c !== COVER.DEEP && c !== COVER.SHALLOW && c !== COVER.CRAG) return +a.toFixed(3);
    }
  }
  return 0;
}

function nearWet(w, cx, cy, r) {
  for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(S - 1, Math.ceil(cy + r)); y += 2) {
    for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(S - 1, Math.ceil(cx + r)); x += 2) {
      const c = w.cover[y * S + x];
      if ((c === COVER.DEEP || c === COVER.SHALLOW) && Math.hypot(x - cx, y - cy) <= r) return true;
    }
  }
  return false;
}

/** An optional landmark on a knife edge shifts a few cells to where its form can sit without building a tower. */
function seat(w, poi, form, s) {
  if (!PLANAR.has(form) || poi.exact) return null;
  const r = RADIUS[form] * s;
  const here = rough(w, poi.x + 0.5, poi.y + 0.5, r);
  if (here <= ROUGH_OK) return null;
  let best = null, score = here * 0.65;
  for (let dy = -SEAT_REACH; dy <= SEAT_REACH; dy += 3) {
    for (let dx = -SEAT_REACH; dx <= SEAT_REACH; dx += 3) {
      const x = poi.x + dx, y = poi.y + dy;
      if ((!dx && !dy) || x < 4 || y < 4 || x >= S - 4 || y >= S - 4) continue;
      const c = w.cover[y * S + x];
      if (c === COVER.CRAG || c === COVER.DEEP) continue;
      // a lochan keeps to its water
      if (form === 'skerries' && !w.water[y * S + x]) continue;
      // it stays in its own ninth of the sheet
      if (Math.floor((x * 3) / S) !== Math.floor((poi.x * 3) / S) || Math.floor((y * 3) / S) !== Math.floor((poi.y * 3) / S)) continue;
      // dry land stays dry: a floor moved out over a loch is no floor
      if (form !== 'skerries' && nearWet(w, x, y, r)) continue;
      const v = rough(w, x + 0.5, y + 0.5, r) + 1.2 * Math.hypot(dx, dy);
      if (v < score) { score = v; best = { x, y }; }
    }
  }
  return best;
}

function fits(q, poi, sites, w, chain) {
  if (q.x < q.r + 3 || q.y < q.r + 3 || q.x > S - q.r - 3 || q.y > S - q.r - 3) return false;
  for (const o of sites) if (Math.hypot(q.x - o.x, q.y - o.y) < q.r + o.r - 0.5) return false;
  if (Math.hypot(q.x - w.gate.x - 0.5, q.y - w.gate.y - 0.5) < q.r + 7) return false;
  if (Math.hypot(q.x - w.spawn.x - 0.5, q.y - w.spawn.y - 0.5) < q.r + 2) return false;
  for (const p of w.pois) {
    // nothing else gets buried: another landmark stays clear (a chain place may crowd an optional one)
    if (p === poi || (chain && !w.chain.includes(p.type))) continue;
    if (Math.hypot(q.x - p.x - 0.5, q.y - p.y - 0.5) < q.r * 0.8) return false;
  }
  return true;
}

/**
 * Carve the structures into the sheet. `w` = {h, cover, stream, water, pois, gate, spawn, min, max} (arrays are
 * edited in place, POI elevations updated). Returns world.structures. A POI may ask for a one-off with `form`.
 */
export function carveStructures(w) {
  // the carving never passes the heights the sheet already has
  w.lo = Infinity; w.hi = -Infinity;
  for (let i = 0; i < w.h.length; i++) { if (w.h[i] < w.lo) w.lo = w.h[i]; if (w.h[i] > w.hi) w.hi = w.h[i]; }
  w.chain = w.gate.chain || [];
  const order = [
    ...w.pois.filter((p) => p.form),
    ...w.chain.flatMap((t) => w.pois.filter((p) => p.type === t && !p.form)),
    ...w.pois.filter((p) => !w.chain.includes(p.type) && !p.form),
  ];
  const sites = [], planned = [];
  // choose every site on the land as it was sculpted, then carve
  for (const poi of order) {
    const form = poi.form || STANDARD_FORM[poi.type];
    if (!FORMS[form] || poi.structure === false) continue;
    const chain = w.chain.includes(poi.type);
    for (const s of SCALES) {
      let at = chain ? null : seat(w, poi, form, s);      // the errand's places stay where the sheet was walked
      let q = site(w, at ? { ...poi, ...at } : poi, form, s);
      if (at && !fits(q, poi, sites, w, chain)) { at = null; q = site(w, poi, form, s); }
      if (!fits(q, poi, sites, w, chain)) continue;
      if (at) { poi.x = at.x; poi.y = at.y; }
      sites.push(q);
      planned.push({ poi, form, s, q });
      break;
    }
  }
  const out = [];
  for (const { poi, form, s, q } of planned) {
    const F = frame(q.x, q.y, q.heading);
    const made = FORMS[form](w, { F, s, poi });
    const L = made.origin || F;
    const parts = made.parts;
    // the scale runs along the line of play, low to high
    const along = (p) => { const [u, v] = L.uv(p.x2 === undefined ? p.x : (p.x + p.x2) / 2, p.x2 === undefined ? p.y : (p.y + p.y2) / 2); return u + v * 0.01; };
    parts.slice().sort((a, b) => along(a) - along(b)).forEach((p, i) => { p.note = i; });
    const end = (u) => { const [x, y] = L.at(u, 0); return { x: +clamp(x, 2, S - 2).toFixed(2), y: +clamp(y, 2, S - 2).toFixed(2) }; };
    const rec = {
      poiId: poi.id, type: poi.type, form, oneOff: ONE_OFFS.includes(form), fx: made.fx || null,
      x: +(made.x ?? q.x).toFixed(2), y: +(made.y ?? q.y).toFixed(2), r: +q.r.toFixed(2), heading: +q.heading.toFixed(4),
      need: Math.min(NEED_PARTS[form] ?? 3, parts.length), scale: s,
      line: { from: end(made.line[0]), to: end(made.line[1]) },
      // downhill places are played one way
      oneWay: DOWNHILL.has(form),
      parts,
    };
    if (made.w) { rec.w = made.w; rec.h = made.h; }
    out.push(rec);
  }
  for (const p of w.pois) p.elevation = +w.h[p.y * S + p.x].toFixed(1);   // the ground under any of them may have moved
  return out;
}
