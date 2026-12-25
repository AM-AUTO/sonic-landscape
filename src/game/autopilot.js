/**
 * Autopilot + route planning for verification tools, audio rendering and attract mode. Pure JS, deterministic.
 *
 *   findPath(world, from, to)            A* on passable 8-connected cells, slope/cover weighted, smoothed
 *   new Autopilot(world, waypoints, opts) .input(state) -> {x,y,hop,grip}; .done; .failed (waypoint indices)
 *   planChainRoute(world, level)         waypoints that wake the level's gate chain, then the gate
 *
 * Waypoint: { x, y, radius?, poiId?, type?, gesture? }. A waypoint with a `gesture` is performed: the
 * autopilot stages a run-up (or circle, or climb), does it, and moves on when the POI answers in full,
 * trying other lines if it does not. It plays by the same input the player has: lean, hop, grip.
 *
 * It rolls expressively: it carries speed, lets the descents run, and hops now and then.
 */
import { COVER, CELL_METERS } from '../world/codes.js';
import { featuresOf } from './features.js';
import { surveyTour } from './rules.js';
import { normalGradient, gripPace, CARVE } from './player.js';
import { centre, gestureOf, SOLIDS } from './pois.js';

const CLEARANCE = 0.55;

// ---------------------------------------------------------------------------------------------
// grid maps (cached per world)
// ---------------------------------------------------------------------------------------------

const COVER_COST = {
  [COVER.PATH]: 0.8, [COVER.MOOR]: 1.0, [COVER.BOG]: 2.6, [COVER.SCREE]: 1.6, [COVER.SNOW]: 1.3,
  [COVER.WOOD]: 1.2, [COVER.SHALLOW]: 2.2, [COVER.ROCK]: 1.0,
};
const coverCost = (c) => COVER_COST[c] ?? 1.5;

const cache = new WeakMap();
function mapsFor(world) {
  let m = cache.get(world);
  if (m) return m;
  const n = world.size;
  const pass = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) pass[y * n + x] = world.passable(x, y) ? 1 : 0;
  const pen = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!pass[y * n + x]) continue;
      let near = 0;
      for (let dy = -2; dy <= 2 && near < 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= n || yy >= n || !pass[yy * n + xx]) { near = Math.max(near, Math.abs(dx) <= 1 && Math.abs(dy) <= 1 ? 2 : 1); if (near === 2) break; }
      }
      // a steep side is hard to hold a line on, whichever way it is crossed
      const steep = world.slopeAt(x + 0.5, y + 0.5);
      pen[y * n + x] = (near === 2 ? 1.6 : near === 1 ? 0.4 : 0) + Math.min(5, Math.max(0, steep - 0.45) * 5);
    }
  }
  // the places: walls cannot be rolled through, standing stones are to be steered round
  const built = new Set((world.structures || []).map((s) => s.poiId));
  const stones = [], walls = [];
  for (const s of world.structures || []) for (const q of s.parts) {
    if (!q.solid || q.breakable) continue;
    if (q.x2 === undefined) { stones.push({ x: q.x, y: q.y, r: q.r }); continue; }
    walls.push(q);
    const x0 = Math.floor(Math.min(q.x, q.x2) - 2), x1 = Math.ceil(Math.max(q.x, q.x2) + 2), y0 = Math.floor(Math.min(q.y, q.y2) - 2), y1 = Math.ceil(Math.max(q.y, q.y2) + 2);
    for (let y = Math.max(0, y0); y <= Math.min(n - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(n - 1, x1); x++) {
      const sx = q.x2 - q.x, sy = q.y2 - q.y, t = Math.max(0, Math.min(1, ((x + 0.5 - q.x) * sx + (y + 0.5 - q.y) * sy) / (sx * sx + sy * sy)));
      const d = Math.hypot(x + 0.5 - q.x - sx * t, y + 0.5 - q.y - sy * t);
      if (d < 0.75) pass[y * n + x] = 0; else if (d < 1.6) pen[y * n + x] += 1.2;
    }
  }
  for (const o of stones) for (let y = Math.floor(o.y - o.r - 1); y <= o.y + o.r + 1; y++) for (let x = Math.floor(o.x - o.r - 1); x <= o.x + o.r + 1; x++) {
    if (x < 0 || y < 0 || x >= n || y >= n) continue;
    const d = Math.hypot(x + 0.5 - o.x, y + 0.5 - o.y) - o.r;
    if (d < 0.3) pass[y * n + x] = 0; else if (d < 1.2) pen[y * n + x] += 1.5;
  }
  for (const p of world.pois || []) {                    // standing things are in the way
    if (!SOLIDS[p.type] || built.has(p.id)) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + dy;
      if (x >= 0 && y >= 0 && x < n && y < n) pen[y * n + x] += 3;
    }
  }
  const solids = (world.pois || []).filter((p) => SOLIDS[p.type] && !built.has(p.id)).map((p) => ({ ...centre(p), r: SOLIDS[p.type].r }))
    .concat(stones);
  const rail = new Uint8Array(n * n);                     // beside the railway the going is quick
  for (const s of featuresOf(world).rails) {
    const k = Math.ceil(Math.hypot(s.bx - s.ax, s.by - s.ay));
    for (let i = 0; i <= k; i++) {
      const x = Math.floor(s.ax + (s.bx - s.ax) * i / k), y = Math.floor(s.ay + (s.by - s.ay) * i / k);
      if (x >= 0 && y >= 0 && x < n && y < n) rail[y * n + x] = 1;
    }
  }
  m = {
    n, pass, pen, solids, rail, walls,
    g: new Float32Array(n * n), parent: new Int32Array(n * n), seen: new Int32Array(n * n), closed: new Int32Array(n * n), gen: 0,
  };
  cache.set(world, m);
  return m;
}

function cellPass(m, cx, cy) { return cx >= 0 && cy >= 0 && cx < m.n && cy < m.n && m.pass[cy * m.n + cx] === 1; }
function boxFree(m, x, y, r) {
  return cellPass(m, Math.floor(x - r), Math.floor(y - r)) && cellPass(m, Math.floor(x + r), Math.floor(y - r))
    && cellPass(m, Math.floor(x - r), Math.floor(y + r)) && cellPass(m, Math.floor(x + r), Math.floor(y + r))
    && cellPass(m, Math.floor(x), Math.floor(y));
}
/** Straight segment keeps the (slightly fattened) stone on passable cells. */
function lineClear(m, a, b, r = CLEARANCE) {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  // standing things: not through them, unless the line is aimed at one
  for (const o of m.solids) {
    const keep = o.r + 0.62;
    if (Math.hypot(b.x - o.x, b.y - o.y) <= keep) continue;
    const t = d > 0 ? Math.max(0, Math.min(1, ((o.x - a.x) * (b.x - a.x) + (o.y - a.y) * (b.y - a.y)) / (d * d))) : 0;
    if (t > 0.02 && Math.hypot(a.x + (b.x - a.x) * t - o.x, a.y + (b.y - a.y) * t - o.y) < keep) return false;
  }
  const n = Math.max(1, Math.ceil(d / 0.3));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (!boxFree(m, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, r)) return false;
  }
  return true;
}
function segCost(world, a, b) {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const n = Math.max(1, Math.ceil(d / 0.5));
  const step = d / n;
  let c = 0, prev = world.heightAt(a.x, a.y);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
    const h = world.heightAt(x, y);
    c += step * coverCost(world.coverAt(x, y)) * climbCost((h - prev) / (step * CELL_METERS));
    prev = h;
  }
  return c;
}
/**
 * Uphill is dear and steep uphill dearer still (so the line switches back rather than crawls); a good
 * running descent is cheaper than the flat (so the line goes looking for them).
 */
function climbCost(slope) {
  if (slope > 0) return 1 + 3 * slope + 16 * Math.max(0, slope - 0.28);
  const d = -slope;
  return d < 0.05 ? 1 : d < 0.6 ? 1 - 0.55 * Math.min(1, (d - 0.05) / 0.15) : 0.45 + (d - 0.6) * 4;
}

// ---------------------------------------------------------------------------------------------
// A*
// ---------------------------------------------------------------------------------------------

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const top = v[0], lk = k.pop(), lv = v.pop();
    const n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

/** Is there a wall between two points? */
function walled(m, ax, ay, bx, by) {
  const side = (px, py, qx, qy, x, y) => (qx - px) * (y - py) - (qy - py) * (x - px);
  return m.walls.some((w) => side(ax, ay, bx, by, w.x, w.y) * side(ax, ay, bx, by, w.x2, w.y2) < 0
    && side(w.x, w.y, w.x2, w.y2, ax, ay) * side(w.x, w.y, w.x2, w.y2, bx, by) < 0);
}

/** `from`, when given, is where the stone really is: the cell chosen must be on its side of any wall. */
function nearestPassable(m, cx, cy, from) {
  if (cellPass(m, cx, cy) && !(from && walled(m, from.x, from.y, cx + 0.5, cy + 0.5))) return [cx, cy];
  if (from) {
    let best = null, bd = Infinity;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.hypot(cx + dx + 0.5 - from.x, cy + dy + 0.5 - from.y);
      if (d < bd && cellPass(m, cx + dx, cy + dy) && !walled(m, from.x, from.y, cx + dx + 0.5, cy + dy + 0.5)) { bd = d; best = [cx + dx, cy + dy]; }
    }
    if (best) return best;
  }
  for (let r = 1; r < 8; r++) {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (cellPass(m, cx + dx, cy + dy)) return [cx + dx, cy + dy];
    }
  }
  return null;
}

const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

/**
 * @returns {{x,y}[]|null} smoothed path; first point = from, last = to (as given).
 * opts.smooth=false returns the raw cell-centre path.
 */
export function findPath(world, from, to, opts = {}) {
  const m = mapsFor(world);
  const n = m.n;
  const s = nearestPassable(m, Math.floor(from.x), Math.floor(from.y), from);
  const t = nearestPassable(m, Math.floor(to.x), Math.floor(to.y));
  if (!s || !t) return null;
  const sIdx = s[1] * n + s[0], tIdx = t[1] * n + t[0];
  const gate = world.gate ? { x: Math.floor(world.gate.x), y: Math.floor(world.gate.y) } : null;
  const gateIdx = gate && cellPass(m, gate.x, gate.y) ? gate.y * n + gate.x : -1;
  const blockGate = gateIdx >= 0 && gateIdx !== tIdx && gateIdx !== sIdx;
  const ok = (cx, cy) => cellPass(m, cx, cy) && !(blockGate && cy * n + cx === gateIdx);
  const gen = ++m.gen;
  const { g, parent, seen, closed } = m;   // generation-stamped: no per-search clearing (384² sheets)
  const H = world.height;
  const heap = new Heap();
  const hf = (cx, cy) => {
    const dx = Math.abs(cx - t[0]), dy = Math.abs(cy - t[1]);
    return 0.5 * (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy));
  };
  seen[sIdx] = gen; g[sIdx] = 0; parent[sIdx] = -1;
  heap.push(hf(s[0], s[1]), sIdx);
  let found = false;
  while (heap.size) {
    const cur = heap.pop();
    if (closed[cur] === gen) continue;
    closed[cur] = gen;
    if (cur === tIdx) { found = true; break; }
    const cx = cur % n, cy = (cur / n) | 0;
    const gc = g[cur];
    for (let k = 0; k < 8; k++) {
      const nb = NB[k];
      const nx = cx + nb[0], ny = cy + nb[1];
      if (!ok(nx, ny)) continue;
      if (nb[0] !== 0 && nb[1] !== 0 && (!ok(cx + nb[0], cy) || !ok(cx, cy + nb[1]))) continue; // no corner cutting
      const ni = ny * n + nx;
      if (closed[ni] === gen) continue;
      const d = nb[2];
      const slope = (H[ni] - H[cur]) / (d * CELL_METERS);
      const cost = d * climbCost(slope) * coverCost(world.cover[ni]) * (m.rail[ni] ? 0.42 : 1) + m.pen[ni];
      const ng = gc + cost;
      if (seen[ni] !== gen || ng < g[ni]) {
        seen[ni] = gen; g[ni] = ng; parent[ni] = cur;
        heap.push(ng + hf(nx, ny), ni);
      }
    }
  }
  if (!found) return null;
  const idxs = [];
  for (let i = tIdx; i !== -1; i = parent[i]) idxs.push(i);
  idxs.reverse();
  const pts = idxs.map((i) => ({ x: (i % n) + 0.5, y: ((i / n) | 0) + 0.5 }));
  const cum = idxs.map((i) => g[i]);
  pts[0] = { x: from.x, y: from.y };
  if (pts.length === 1) pts.push({ x: to.x, y: to.y });
  else pts[pts.length - 1] = { x: to.x, y: to.y };
  if (opts.smooth === false || pts.length < 3) return pts;
  // string pulling: jump to the farthest visible node whose straight cost isn't much worse
  const out = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = Math.min(pts.length - 1, i + 40);
    for (; j > i + 1; j--) {
      if (!lineClear(m, pts[i], pts[j])) continue;
      if (segCost(world, pts[i], pts[j]) <= 1.12 * (cum[j] - cum[i]) + 0.5) break;
    }
    out.push(pts[j]);
    i = j;
  }
  return out;
}

/** Path length as the clock sees it: the run along the railway goes by twice as fast. */
function rollLength(world, path) {
  const m = mapsFor(world);
  let L = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], d = Math.hypot(b.x - a.x, b.y - a.y), k = Math.ceil(d);
    for (let j = 0; j < k; j++) {
      const x = Math.floor(a.x + (b.x - a.x) * (j + 0.5) / k), y = Math.floor(a.y + (b.y - a.y) * (j + 0.5) / k);
      L += (d / k) * (m.rail[y * m.n + x] ? 0.45 : 1);
    }
  }
  return L;
}

export function pathLength(path) {
  let L = 0;
  for (let i = 1; i < path.length; i++) L += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  return L;
}

// ---------------------------------------------------------------------------------------------
// Autopilot
// ---------------------------------------------------------------------------------------------

const ZERO = () => ({ x: 0, y: 0, hop: false, grip: false });
const WAYPOINT_LIMIT = 150;          // s before a waypoint is given up
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (x, y) => { const m = Math.hypot(x, y); return m > 1e-9 ? [x / m, y / m] : [0, 0]; };

const WEDGED_SECONDS = 6;
const MAX_REVISITS = 12;

export class Autopilot {
  constructor(world, waypoints, opts = {}) {
    this.world = world;
    this.wps = waypoints.slice();
    this.opts = opts;
    this.i = 0;
    this.failed = [];
    this.done = this.wps.length === 0;
    this._m = mapsFor(world);
    this._physics = opts.physics || (world.level && world.level.physics) || {};
    this._t = 0;
    this._hopT = 0; this._hopRest = 4;
    this._revisits = 0; this._anchor = null; this._escape = null; this._escapes = 0;
    this._reset();
  }

  get waypointIndex() { return this.i; }

  _reset() {
    this._wpT = 0; this._fired = false; this._act = null;
    this._path = null; this._goal = null; this._grip = 0; this._slow = 0; this._prog = null; this._out = null;
  }

  _next(ok = true) {
    if (!ok) this.failed.push(this.i);
    this.i++; this._reset();
    if (this.i >= this.wps.length) this.done = true;
  }

  input(state) {
    if (this.done) return ZERO();
    const p = state.player;
    const dt = state.dt || 1 / 60;
    this._t += dt;
    let w = this.wps[this.i];
    // at the pass with her still shut: something has gone back to sleep (or never woke), so go and wake it
    if (w.poiId === 'gate' && this._goBack(state)) w = this.wps[this.i];
    // the blank sheet: once enough of it is printed, the rest of the tour is dropped for the pass
    while ((w.survey || (state.rule === 'blank' && w.gesture)) && state.gate && state.gate.phase !== 'shut') { this._next(); if (this.done) return ZERO(); w = this.wps[this.i]; }
    if (w.poiId && state.events) {
      for (const e of state.events) if (e.type === 'poi' && e.full && e.poi.id === w.poiId) this._fired = true;
    }
    if (w.gesture && this._fired) { this._next(); if (this.done) return ZERO(); w = this.wps[this.i]; }
    this._wpT += dt;
    if (this._wpT > (w.limit || WAYPOINT_LIMIT)) { this._next(false); return ZERO(); }
    let out;
    if (w.gesture) out = this._perform(state, w, dt);
    else {
      // at the pass before she has finished opening: wait about on the doorstep
      const waiting = w.poiId === 'gate' && !state.levelComplete && state.gate && state.gate.phase === 'opening';
      if (!waiting && dist(p, w) <= (w.radius ?? this.opts.arriveRadius ?? 1.5)) { this._next(); return ZERO(); }
      out = this._travel(state, w, { vEnd: 10 });
    }
    // climbing to a beat: ease off just before it, lean in on it, and the hill gives way
    const b = state.beat;
    if (out.grip && typeof b === 'number' && b > 0.8) {
      const g = normalGradient(this.world, p.x, p.y, this._b || (this._b = { gx: 0, gy: 0 }));
      if (g.gx * out.x + g.gy * out.y > 0.1) { out.x *= 0.35; out.y *= 0.35; }
    }
    // a tap of the hop button is one press: hold it for as long as asked, then let go
    if (this._hopT > 0) { this._hopT -= dt; out.hop = true; }
    this._hopRest -= dt;
    return out;
  }

  /** Put the nearest sleeping key back on the route, ahead of the pass. True if one was. */
  _goBack(state) {
    const cp = state.chainProgress;
    if (!cp || state.rule === 'blank' || state.levelComplete || !state.gate || state.gate.phase !== 'shut') return false;
    if (this._revisits >= MAX_REVISITS) return false;
    const p = state.player;
    let best = null, bd = Infinity;
    for (const c of cp) {
      if (c.resonating) continue;
      const w = this.wps.find((q) => q.gesture && q.type === c.type);
      if (w && dist(p, w) < bd) { bd = dist(p, w); best = w; }
    }
    if (!best) return false;
    this._revisits++;
    this.wps.splice(this.i, 0, { ...best });
    this._reset();
    this.done = false;
    return true;
  }

  /** No ground made for a good while: true while the stone is being walked out of wherever it is wedged. */
  _wedged(p, goal) {
    const a = this._anchor;
    if (this._escape && this._escape.until > this._t) return true;
    if (!a || Math.hypot(p.x - a.x, p.y - a.y) > 3 || dist(p, goal) < 4 || p.airborne || p.sunk) {
      this._anchor = { x: p.x, y: p.y, t: this._t };
      return false;
    }
    if (this._t - a.t < WEDGED_SECONDS) return false;
    // the ways out, easiest first: downhill and clear; a different one each time it comes to this
    const ways = [], h0 = this.world.heightAt(p.x, p.y);
    for (let k = 0; k < 16; k++) {
      const ang = (k * Math.PI) / 8, x = Math.cos(ang), y = Math.sin(ang);
      let d = 1, rise = 0;
      for (; d <= 9; d += 1) {
        if (!cellPass(this._m, Math.floor(p.x + x * d), Math.floor(p.y + y * d))) break;
        rise = Math.max(rise, this.world.heightAt(p.x + x * d, p.y + y * d) - h0);
      }
      ways.push({ x, y, score: d - rise / 20 });
    }
    ways.sort((m, n) => n.score - m.score);
    this._escape = { ...ways[(this._escapes++ * 3) % 8], until: this._t + 2 };
    this._anchor = { x: p.x, y: p.y, t: this._t + 2 };
    this._path = null;
    return true;
  }

  _hop(hold = 0.2) { if (this._hopRest <= 0) { this._hopT = hold; this._hopRest = 0.8; } }

  // ------------------------------------------------------------------ steering
  /** Acceleration the slope (and wind) puts on the rolling stone here. */
  _pull(x, y) {
    const g = normalGradient(this.world, x, y, this._g || (this._g = { gx: 0, gy: 0 }));
    const G = GRAVITY * (this._physics.gravity || 1);
    const k = -(5 / 7) * G / (1 + g.gx * g.gx + g.gy * g.gy);
    const w = this._physics.wind;
    return [g.gx * k + (w ? w.x : 0), g.gy * k + (w ? w.y : 0)];
  }

  /** Lean (or grip) so that the velocity tends to (vx, vy): push along the line, carve across it. */
  _drive(state, vx, vy, dt, { mayGrip = true } = {}) {
    const p = state.player;
    const want = Math.hypot(vx, vy);
    const [dx, dy] = unit(vx, vy);
    const g = normalGradient(this.world, p.x + dx * 0.6, p.y + dy * 0.6, this._g || (this._g = { gx: 0, gy: 0 }));
    const grade = g.gx * dx + g.gy * dy;             // + uphill
    if (mayGrip && !p.airborne) {
      this._slow = want > 2.5 && p.speed < 1.6 ? this._slow + dt : 0;
      // a climb is taken in low gear once the momentum is spent
      const here = normalGradient(this.world, p.x, p.y, this._h || (this._h = { gx: 0, gy: 0 }));
      const climb = Math.max(grade, here.gx * dx + here.gy * dy);
      // on a steep side, only the low gear holds a line
      const side = Math.hypot(here.gx, here.gy) > 0.55 && Math.abs(here.gx * -dy + here.gy * dx) > 0.35;
      if ((climb > 0.09 && p.speed < gripPace(climb) + 0.8) || (side && p.speed < 8) || this._slow > 0.5) { this._grip = Math.max(this._grip, 0.3); this._slow = 0; }
      if (p.speed > want + 6) this._grip = Math.max(this._grip, 0.1);
    }
    this._grip = Math.max(0, this._grip - dt);
    if (this._grip > 0 && mayGrip) {
      const slow = p.speed > want + 6;
      return { x: slow ? 0 : dx, y: slow ? 0 : dy, hop: false, grip: true };
    }
    let ix, iy;
    if (p.speed > 2.5) {
      const ux = p.vx / p.speed, uy = p.vy / p.speed;
      const err = Math.atan2(ux * dy - uy * dx, ux * dx + uy * dy);
      let along, across;
      if (Math.abs(err) > 2.2) { along = -1; across = 0; }           // wrong way: brake
      else {
        across = Math.max(-1, Math.min(1, (err * Math.max(5, p.speed) * 2.5) / CARVE));
        const target = want * Math.max(0.3, Math.cos(err));
        along = target > p.speed - 0.5 ? 1 : Math.max(-1, (target - p.speed) * 0.35);
      }
      const k = Math.sqrt(Math.max(0, 1 - across * across));
      along = along > 0 ? Math.min(along, Math.max(k, 0.3)) : along;
      ix = along * ux - across * uy; iy = along * uy + across * ux;
    } else {
      ix = (vx - p.vx) * 0.45 - g.gx * 2; iy = (vy - p.vy) * 0.45 - g.gy * 2;
    }
    const m = Math.hypot(ix, iy);
    if (m > 1) { ix /= m; iy /= m; }
    return { x: ix, y: iy, hop: false, grip: false };
  }

  _walled(p) {
    const m = this._m, x = Math.floor(p.x), y = Math.floor(p.y);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!cellPass(m, x + dx, y + dy)) return true;
    return false;
  }

  /** The direction with the longest clear run, leaning toward the goal. */
  _openWay(p, goal) {
    const [gx, gy] = unit(goal.x - p.x, goal.y - p.y);
    let best = null, score = -Infinity;
    for (let k = 0; k < 24; k++) {
      const a = (k * Math.PI) / 12, x = Math.cos(a), y = Math.sin(a);
      let d = 0.8;
      while (d < 8 && cellPass(this._m, Math.floor(p.x + x * d), Math.floor(p.y + y * d))) d += 0.4;
      const s = d + 2.5 * (x * gx + y * gy);
      if (s > score) { score = s; best = { x, y }; }
    }
    return best;
  }

  _plan(p, goal) {
    this._path = findPath(this.world, { x: p.x, y: p.y }, { x: goal.x, y: goal.y })
      || [{ x: p.x, y: p.y }, { x: goal.x, y: goal.y }];
    this._k = 0; this._goal = goal; this._planT = 0; this._prog = null;
  }

  /** Roll along an A* path to `goal`, arriving at about vEnd cells/s. */
  _travel(state, goal, { vEnd = 3, vMax = 26, mayHop = true } = {}) {
    const p = state.player, dt = state.dt || 1 / 60;
    if (this._wedged(p, goal)) {
      this._hop(0.3);
      return this._drive(state, this._escape.x * 9, this._escape.y * 9, dt, { mayGrip: false });
    }
    if (!this._path || this._goal !== goal) this._plan(p, goal);
    this._planT += dt;
    let path = this._path;
    // where are we along the path: project onto the segments from k on
    const project = () => {
      let best = this._k, bt = 0, bd = Infinity;
      for (let i = this._k; i < Math.min(path.length - 1, this._k + 4); i++) {
        const a = path[i], b = path[i + 1], dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2));
        const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
        if (d < bd) { bd = d; best = i; bt = t; }
      }
      return { i: best, t: bt, off: bd };
    };
    let pr = project();
    // replan when well off the line, or when no ground has been made for a while
    // pinned against a wall (the built places have them): back out along the most open way for a moment
    if (this._out && this._out.until > this._planT) return this._drive(state, this._out.x * 8, this._out.y * 8, dt, { mayGrip: false });
    if (!this._prog || Math.hypot(p.x - this._prog.x, p.y - this._prog.y) > 1.5) this._prog = { x: p.x, y: p.y, t: this._planT };
    else if (this._planT - this._prog.t > 1.2 && p.speed < 2.5 && !p.airborne && this._walled(p)) {
      this._out = { ...this._openWay(p, goal), until: this._planT + 0.7 };
      this._prog = { x: p.x, y: p.y, t: this._planT + 0.7 };
    }
    if (pr.off > 4.5 && this._planT > 0.6 || this._planT - this._prog.t > 2.5) { this._plan(p, goal); path = this._path; pr = project(); }
    this._k = pr.i;
    const L = 1.6 + 0.32 * p.speed;
    // the point L ahead along the path, pulled back while the straight line to it is blocked
    const at = (ahead) => {
      let i = pr.i, t = pr.t, left = ahead;
      for (;;) {
        const a = path[i], b = path[i + 1] || a;
        const seg = Math.hypot(b.x - a.x, b.y - a.y);
        const rest = seg * (1 - t);
        if (left <= rest || i >= path.length - 2) {
          const u = seg > 0 ? Math.min(1, t + left / seg) : 1;
          return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
        }
        left -= rest; i++; t = 0;
      }
    };
    let look = L, tgt = at(look);
    while (look > 0.8 && !lineClear(this._m, p, tgt, 0.45)) { look *= 0.65; tgt = at(look); }
    // speed: slow for corners ahead and for the end of the road
    const iced = !!this._physics.ice;
    const brake = iced ? 2.5 : 14;
    let limit = vMax;
    let s = 0, prev = { x: p.x, y: p.y };
    for (let i = pr.i + 1; i < path.length && s < 36; i++) {
      s += Math.hypot(path[i].x - prev.x, path[i].y - prev.y);
      prev = path[i];
      let corner;
      if (i === path.length - 1) corner = vEnd;
      else {
        const a = path[i - 1], b = path[i], c = path[i + 1];
        let turn = Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
        if (turn > Math.PI) turn = 2 * Math.PI - turn;
        const short = Math.min(1, (Math.hypot(c.x - b.x, c.y - b.y) + Math.hypot(b.x - a.x, b.y - a.y)) / 6);
        corner = turn < 0.6 ? vMax : 7 + (vMax - 7) * Math.pow(1 - Math.min(1, (turn - 0.4) / 1.3), 2) + (1 - short) * 3;
      }
      limit = Math.min(limit, Math.sqrt(corner * corner + 2 * brake * s));
    }
    const nearWall = this._m.pen[(p.y | 0) * this._m.n + (p.x | 0)] > 1;
    if (nearWall) limit = Math.min(limit, 9);
    const [dx, dy] = unit(tgt.x - p.x, tgt.y - p.y);
    const out = this._drive(state, dx * limit, dy * limit, dt);
    // a hop now and then on a fast, straight run
    if (mayHop && !p.airborne && p.speed > 8 && limit > 10 && !out.grip && this._hopRest < -3) this._hop(p.speed > 13 ? 0.3 : 0.15);
    return out;
  }

  /** Charge in a straight line along (dx, dy) from `from`, holding the line. */
  _charge(state, from, dx, dy, v = 18) {
    const p = state.player;
    const s = (p.x - from.x) * dx + (p.y - from.y) * dy;
    const tx = from.x + dx * (s + 3.5), ty = from.y + dy * (s + 3.5);
    const [ux, uy] = unit(tx - p.x, ty - p.y);
    return this._drive(state, ux * v, uy * v, state.dt || 1 / 60, { mayGrip: false });
  }

  // ------------------------------------------------------------------ gestures
  _perform(state, w, dt) {
    const poi = this.world.pois.find((q) => q.id === w.poiId);
    if (!poi) { this._next(false); return ZERO(); }
    const c = centre(poi);
    const kind = w.gesture;
    let a = this._act;
    if (!a) a = this._act = { phase: 'go', t: 0, n: 0, c, kind };
    a.t += dt;
    return this['_g_' + kind](state, a, c, poi, dt);
  }

  _phase(a, phase) { a.phase = phase; a.t = 0; this._path = null; this._grip = 0; }

  /** Another line: forget this attempt and take the next candidate. */
  _again(a) { a.n++; a.last = null; this._phase(a, 'go'); }

  /** Candidate run-ups toward `aim`: {x, y, dx, dy, R, score}, best first. */
  _runups(aim, p, { radii = [11, 15, 8], angles = 24, extra = () => 0, ignore = 0.9 } = {}) {
    const m = this._m, out = [];
    const hAim = this.world.heightAt(aim.x, aim.y);
    for (const R of radii) for (let k = 0; k < angles; k++) {
      const ang = (k / angles) * Math.PI * 2;
      const dx = -Math.cos(ang), dy = -Math.sin(ang);
      const S = { x: aim.x - dx * R, y: aim.y - dy * R };
      if (!boxFree(m, S.x, S.y, 0.6)) continue;
      const E = { x: aim.x - dx * ignore, y: aim.y - dy * ignore };
      if (!lineClear(m, S, E, 0.45)) continue;
      let blocked = false;
      for (const q of this.world.pois) {
        if (!SOLIDS[q.type]) continue;
        const c = centre(q);
        if (dist(c, aim) < 1.5) continue;
        const s = Math.max(0, Math.min(R, (c.x - S.x) * dx + (c.y - S.y) * dy));
        if (Math.hypot(S.x + dx * s - c.x, S.y + dy * s - c.y) < 1.6) blocked = true;
      }
      if (blocked) continue;
      // downhill onto the target helps; a wall of a climb does not
      let rise = 0, ground = 0, prev = this.world.heightAt(S.x, S.y);
      for (let s = 1; s <= R; s++) {
        const x = S.x + dx * s, y = S.y + dy * s, h = this.world.heightAt(x, y);
        rise = Math.max(rise, (h - prev) / CELL_METERS); prev = h;
        ground += coverCost(this.world.coverAt(x, y));
      }
      const fall = Math.max(-60, Math.min(60, this.world.heightAt(S.x, S.y) - hAim));
      const score = fall * 0.12 - rise * 14 - (ground / R) * 4 + R * 0.15 - dist(p, S) * 0.04 + extra(S, dx, dy, R);
      out.push({ x: S.x, y: S.y, dx, dy, R, score });
    }
    return out.sort((u, v) => v.score - u.score);
  }

  /** go to the staging point, then charge; shared by strike, skim, fall and ricochet. */
  _attack(state, a, aim, opts, onCharge) {
    const p = state.player;
    if (!a.list) a.list = this._runups(aim, p, opts);
    if (!a.list.length) { a.list = null; return this._travel(state, a.c, { vEnd: 6 }); }
    const r = a.list[a.n % a.list.length];
    if (a.phase === 'go') {
      if (a.goal !== r) { a.goal = r; this._path = null; }
      if (dist(p, r) < 1.6 && p.speed < 6) { this._phase(a, 'charge'); }
      else if (a.t > 60) { this._again(a); return ZERO(); }
      else return this._travel(state, r, { vEnd: 1 });
    }
    const out = this._charge(state, r, r.dx, r.dy);
    const s = (p.x - r.x) * r.dx + (p.y - r.y) * r.dy;
    if (onCharge) onCharge(r, s, out);
    const stalled = a.t > 1.5 && p.speed < 1 && !p.sunk;
    if (s > r.R + (opts.past ?? 6) || a.t > (opts.time ?? 6) || stalled || (p.sunk && a.t > 0.5) || (a.t > 1.2 && s < -2)) {
      if (!p.sunk) this._again(a);
    }
    return out;
  }

  _g_strike(state, a, c) {
    const p = state.player;
    if (state.events) for (const e of state.events) if (e.type === 'hit' && e.kind === 'cairn') a.bumped = this._t;
    if (a.bumped && this._t - a.bumped > 0.4) { a.bumped = 0; this._again(a); }
    if (a.phase === 'go' && dist(p, c) < 4 && p.speed > 7.5) return this._travel(state, a.goal || c, { vEnd: 1 });
    return this._attack(state, a, c, { radii: [12, 16, 9, 22], past: 1 });
  }

  _water(c) {
    const w = this.world, cells = [];
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) {
      const x = Math.floor(c.x) + dx + 0.5, y = Math.floor(c.y) + dy + 0.5, cv = w.coverAt(x, y);
      if (cv === COVER.DEEP || cv === COVER.SHALLOW) cells.push({ x, y });
    }
    return cells;
  }

  _g_skim(state, a, c) {
    const w = this.world, iced = !!this._physics.ice;
    if (!a.list) {
      const cells = this._water(c);
      if (!cells.length) return this._travel(state, c, { vEnd: 8 });
      // aim points: across the middle of the water nearest the POI
      cells.sort((u, v) => dist(u, c) - dist(v, c));
      const near = cells.slice(0, Math.min(40, cells.length));
      const aims = [near[0], near[Math.floor(near.length / 3)], near[Math.floor(near.length / 2)]];
      const all = [];
      const wet = (x, y) => { const cv = w.coverAt(x, y); return cv === COVER.DEEP || cv === COVER.SHALLOW; };
      for (const aim of aims) {
        for (const R of [13, 17, 10]) for (let k = 0; k < 24; k++) {
          const ang = (k / 24) * Math.PI * 2, dx = Math.cos(ang), dy = Math.sin(ang);
          const S = { x: aim.x - dx * R, y: aim.y - dy * R };
          if (!boxFree(this._m, S.x, S.y, 0.6)) continue;
          let entry = -1, len = 0, bad = false, rise = 0, prev = w.heightAt(S.x, S.y);
          for (let s = 0; s <= R + 8; s += 0.5) {
            const x = S.x + dx * s, y = S.y + dy * s;
            if (w.coverAt(x, y) === COVER.CRAG) { if (entry < 0 || s < entry + 5) bad = true; break; }
            if (wet(x, y)) { if (entry < 0) entry = s; len += 0.5; } else if (entry >= 0) break;
            if (entry < 0) { const h = w.heightAt(x, y); rise = Math.max(rise, (h - prev) / (0.5 * CELL_METERS)); prev = h; }
          }
          if (bad || entry < 7 || len < 2.5) continue;
          const fall = Math.max(-60, Math.min(60, w.heightAt(S.x, S.y) - w.heightAt(aim.x, aim.y)));
          const score = Math.min(len, 7) * 3 + fall * 0.12 - rise * 14 + Math.min(entry, 12) * 0.5 - dist(state.player, S) * 0.04 - dist(aim, c) * 0.4;
          all.push({ x: S.x, y: S.y, dx, dy, R, score });
        }
      }
      a.list = all.sort((u, v) => v.score - u.score);
      if (!a.list.length) a.list = this._runups(c, state.player, { radii: [13, 17] });
    }
    return this._attack(state, a, c, { past: iced ? 10 : 8, time: 7 });
  }

  _g_fall(state, a, c) {
    const p = state.player, w = this.world;
    const extra = (S, dx, dy) => {
      const h0 = w.heightAt(c.x - dx * 2, c.y - dy * 2), h1 = w.heightAt(c.x + dx * 4, c.y + dy * 4);
      return Math.max(-30, Math.min(60, h0 - h1)) * 0.5;
    };
    return this._attack(state, a, c, { radii: [12, 16, 9], past: 8, extra, ignore: -4 }, (r, s) => {
      if (s > r.R - 3.5 && s < r.R + 1.5 && p.speed > 3.5 && !p.airborne) { this._hopRest = 0; this._hop(0.36); }
    });
  }

  _g_bide(state, a, c) {
    const p = state.player;
    if (a.phase === 'go') {
      if (dist(p, c) < 2) this._phase(a, 'hold');
      else return this._travel(state, a.c, { vEnd: 2, mayHop: false });
    }
    if (dist(p, c) > 2.8 || a.t > 8) { this._phase(a, 'go'); return ZERO(); }
    return { x: 0, y: 0, hop: false, grip: true };
  }

  _g_ring(state, a, c) {
    const p = state.player, d = dist(p, c);
    if (a.phase === 'go') {
      if (d < 4.5) this._phase(a, 'hit');
      else return this._travel(state, a.c, { vEnd: 4 });
    }
    if (d > 8 || a.t > 16) { a.n++; this._phase(a, 'go'); return ZERO(); }
    const [ux, uy] = unit(c.x - p.x, c.y - p.y);
    // on a brae the low gear does the bumping: it climbs where a lean will not
    const g = normalGradient(this.world, c.x, c.y, this._g || (this._g = { gx: 0, gy: 0 }));
    if (Math.hypot(g.gx, g.gy) > 0.18 || a.n > 0) return { x: ux, y: uy, hop: false, grip: true };
    return this._drive(state, ux * 6, uy * 6, state.dt || 1 / 60, { mayGrip: false });
  }

  _g_orbit(state, a, c) {
    const p = state.player, w = this.world, d = dist(p, c);
    if (!a.r) {
      a.r = 3;
      for (const r of [3.5, 3, 2.6, 4.2, 5, 2, 6]) {
        let ok = true;
        for (let k = 0; k < 32 && ok; k++) {
          const x = c.x + Math.cos(k / 32 * Math.PI * 2) * r, y = c.y + Math.sin(k / 32 * Math.PI * 2) * r;
          if (!boxFree(this._m, x, y, 0.45) || w.coverAt(x, y) === COVER.SHALLOW) ok = false;
        }
        if (ok) { a.r = r; break; }
      }
      a.dir = 1;
    }
    if (a.phase === 'go') {
      const [ux, uy] = unit(p.x - c.x, p.y - c.y);
      if (Math.abs(d - a.r) < 1.5 && p.speed < 8) this._phase(a, 'round');
      else {
        if (!a.entry || a.entry.n !== a.n) {
          let best = null, bs = Infinity;
          for (let k = 0; k < 16; k++) {
            const q = { x: c.x + Math.cos(k / 16 * Math.PI * 2) * a.r, y: c.y + Math.sin(k / 16 * Math.PI * 2) * a.r, n: a.n };
            const s = dist(q, p);
            if (boxFree(this._m, q.x, q.y, 0.5) && s < bs) { bs = s; best = q; }
          }
          a.entry = best || { x: c.x + ux * a.r, y: c.y + uy * a.r, n: a.n };
        }
        return this._travel(state, a.entry, { vEnd: 3, mayHop: false });
      }
    }
    // a full turn takes a few seconds; if it goes wrong, turn the other way, then crawl it
    if (a.t > (a.n >= 2 ? 20 : 9) || d > a.r + 4) { a.dir = -a.dir; this._again(a); return ZERO(); }
    const [ux, uy] = unit(p.x - c.x, p.y - c.y);
    const ang = Math.atan2(uy, ux) + a.dir * 0.55;
    const tx = c.x + Math.cos(ang) * a.r, ty = c.y + Math.sin(ang) * a.r;
    const [vx, vy] = unit(tx - p.x, ty - p.y);
    if (a.n >= 2) return { x: vx, y: vy, hop: false, grip: true };
    const v = Math.min(6, Math.sqrt(8 * a.r));
    return this._drive(state, vx * v, vy * v, state.dt || 1 / 60, { mayGrip: false });
  }

  _g_ricochet(state, a, c) {
    const w = this.world, p = state.player;
    if (!a.list) {
      const faces = [];
      const rock = (x, y) => w.coverAt(x, y) === COVER.CRAG;
      for (let dy = -9; dy <= 9; dy++) for (let dx = -9; dx <= 9; dx++) {
        const x = Math.floor(c.x) + dx + 0.5, y = Math.floor(c.y) + dy + 0.5;
        if (!rock(x, y)) continue;
        // which way the face looks (toward open ground), and how broad it is
        let nx = 0, ny = 0, broad = 0;
        for (let oy = -2; oy <= 2; oy++) for (let ox = -2; ox <= 2; ox++) {
          if (rock(x + ox, y + oy)) broad++;
          else if (cellPass(this._m, Math.floor(x + ox), Math.floor(y + oy))) { nx += ox; ny += oy; }
        }
        const [ux, uy] = unit(nx, ny);
        if (!ux && !uy) continue;
        faces.push({ x, y, nx: ux, ny: uy, broad: Math.min(broad, 12), d: Math.hypot(dx, dy) });
      }
      faces.sort((u, v) => (u.d - u.broad * 0.5) - (v.d - v.broad * 0.5));
      const all = [];
      for (const f of faces.slice(0, 30)) {
        if (dist(f, c) > 11) continue;
        const extra = (S, dx, dy) => -dist(f, c) * 0.4 - (dx * f.nx + dy * f.ny) * 6 + f.broad * 0.25;
        for (const r of this._runups(f, p, { radii: [10, 14, 7], angles: 24, ignore: 1.3, extra })) all.push(r);
      }
      a.list = all.sort((u, v) => v.score - u.score).slice(0, 60);
    }
    if (state.events) for (const e of state.events) if (e.type === 'hit' && e.kind === 'crag' && a.phase === 'charge') a.bumped = this._t;
    if (a.bumped && this._t - a.bumped > 0.5) { a.bumped = 0; this._again(a); }
    return this._attack(state, a, c, { past: 2 });
  }

  _g_drop(state, a, c, poi) {
    const p = state.player, w = this.world, d = dist(p, c);
    if (a.phase === 'go') {
      if (d < 2.2) this._phase(a, 'down');
      else return this._travel(state, a.c, { vEnd: 4 });
    }
    if (!a.lines) {
      // ways off the top: short paths that lose well over 120 m
      const top = Math.max(w.heightAt(c.x, c.y), poi.elevation || 0);
      const c0 = [];
      for (const R of [9, 13, 18, 25, 32]) for (let k = 0; k < 24; k++) {
        const x = c.x + Math.cos(k / 24 * Math.PI * 2) * R, y = c.y + Math.sin(k / 24 * Math.PI * 2) * R;
        if (!boxFree(this._m, x, y, 0.6)) continue;
        const drop = top - w.heightAt(x, y);
        if (drop < 140) continue;
        c0.push({ x, y, score: Math.min(drop, 280) - R * 6 + (lineClear(this._m, c, { x, y }) ? 40 : 0) });
      }
      c0.sort((u, v) => v.score - u.score);
      const all = [];
      for (const q of c0.slice(0, 14)) {
        const path = findPath(w, c, q);
        if (path) all.push({ x: q.x, y: q.y, len: pathLength(path), score: q.score - pathLength(path) * 5 });
      }
      a.lines = all.sort((u, v) => v.score - u.score);
    }
    if (!a.lines.length) return this._travel(state, a.c, { vEnd: 4 });
    const line = a.lines[a.n % a.lines.length];
    if (a.t > 14 || (d > 2.6 && dist(p, line) < 2)) { this._again(a); return ZERO(); }
    if (a.goal !== line) { a.goal = line; this._path = null; }
    return this._travel(state, line, { vEnd: 14, vMax: 26 });
  }
}

// ---------------------------------------------------------------------------------------------
// Route planning
// ---------------------------------------------------------------------------------------------

export const PLAN_SPEED = 6.0;       // cells/s used to estimate travel time
export const GESTURE_SECONDS = 8;    // staging and performing, on average
/**
 * s: the held thread renews every sounding chain resonance whenever a chain artefact wakes, and resonance
 * drains slowly while rolling, so only each leg (one chain fire to the next) has to fit inside it.
 */
export const LEG_LIMIT = 80;

function permutations(arr) {
  if (arr.length <= 1) return [arr.slice()];
  const out = [];
  arr.forEach((x, i) => {
    for (const rest of permutations([...arr.slice(0, i), ...arr.slice(i + 1)])) out.push([x, ...rest]);
  });
  return out;
}

/**
 * Waypoints that complete the level: perform the gesture at one POI of each gate-chain type (the one
 * nearest the spawn), in the order that rolls quickest, then roll to the gate.
 *
 * Waypoints carry `poiId` / `gesture`. The returned array has `.warnings` (strings), `.order` (poi ids
 * in visiting order), `.estimate` ({leg, window, end} seconds) and `.legs`
 * ([{ from, to, type, dist, time }]: spawn → each visited artefact → gate).
 */
export function planChainRoute(world, level, opts = {}) {
  level = level || world.level || {};
  const warnings = [];
  const blank = level.rule === 'blank';
  const chain = (world.gate && world.gate.chain) || [];
  const pois = world.pois || [];
  const spawn = centre(world.spawn);

  const pickFor = new Map();
  for (const type of chain) {
    let best = null, bd = Infinity;
    for (const p of pois) {
      if (p.type !== type) continue;
      const d = dist(p, spawn);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) pickFor.set(type, best); else warnings.push('no POI of type ' + type);
  }
  const types = [...pickFor.keys()];

  const lenCache = new Map();
  const plen = (a, b) => {
    const k = `${a.x},${a.y}>${b.x},${b.y}`;
    let v = lenCache.get(k);
    if (v === undefined) {
      const path = findPath(world, a, b);
      v = path ? rollLength(world, path) : Math.hypot(b.x - a.x, b.y - a.y) * 3;
      lenCache.set(k, v);
    }
    return v;
  };
  const wpFor = (type) => {
    const poi = pickFor.get(type), c = centre(poi);
    return { x: c.x, y: c.y, poiId: poi.id, type: poi.type, gesture: gestureOf(poi) };
  };
  const build = (order) => {
    let cur = spawn, clock = 0;
    const wps = [], legInfo = [], fired = new Map();
    for (const type of order) {
      const w = wpFor(type);
      const D = plen(cur, w), time = D / PLAN_SPEED + GESTURE_SECONDS;
      clock += time;
      fired.set(type, clock);
      wps.push(w);
      legInfo.push({ from: legInfo.length ? legInfo[legInfo.length - 1].to : 'spawn', to: w.poiId, type, dist: D, time });
      cur = w;
    }
    let leg = 0, prev = null;
    for (const type of order) { if (prev !== null) leg = Math.max(leg, fired.get(type) - prev); prev = fired.get(type); }
    const first = order.length ? fired.get(order[0]) : 0;
    let end = clock;
    if (world.gate) end += plen(cur, centre(world.gate)) / PLAN_SPEED;
    return { wps, legInfo, order, leg, window: clock - first, end, cur };
  };
  let best = build(types);
  if (types.length > 1 && types.length <= 6 && opts.reorder !== false) {
    const cost = (b) => b.end + Math.max(0, b.leg - LEG_LIMIT) * 1000;
    for (const order of permutations(types)) {
      const b = build(order);
      if (cost(b) < cost(best) - 2) best = b;
    }
  }
  if (best.leg > LEG_LIMIT + 5) warnings.push(`estimated chain leg ${best.leg.toFixed(0)} s is long for the resonance`);

  const wps = best.wps.slice();
  if (blank) {                                           // then quarter the sheet until enough of it is printed
    const rest = surveyTour(world);
    let cur = best.cur;
    while (rest.length) {
      let k = 0;
      for (let i = 1; i < rest.length; i++) if (dist(rest[i], cur) < dist(rest[k], cur)) k = i;
      cur = rest.splice(k, 1)[0];
      wps.push(cur);
    }
  }
  const legs = best.legInfo.slice();
  if (world.gate) {
    const g = centre(world.gate);
    const D = plen(best.cur, g);
    legs.push({ from: legs.length ? legs[legs.length - 1].to : 'spawn', to: 'gate', type: 'gate', dist: D, time: D / PLAN_SPEED });
    wps.push({ ...g, radius: 1.2, poiId: 'gate' });
  }
  wps.warnings = warnings;
  wps.order = best.order.map((t) => pickFor.get(t).id);
  wps.estimate = { leg: best.leg, window: best.window, end: best.end };
  wps.legs = legs;
  return wps;
}
