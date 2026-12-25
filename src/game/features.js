/**
 * The ground as an instrument: the map's own features, felt as the stone crosses them. Pure JS.
 *
 *   {type:'cross', what, dir, speed, power}   what: burn | path | railway | wall | woodedge | shore | gully | crest
 *   {type:'zone', id, name}                   on entering one of the level's zones
 *
 * dir is +1 entering / rising / left to right, -1 leaving / falling. power = speed scaled to 0..1.
 * Burns, paths, woods and water come from the world; the railway from level.look.railway; crests and gullies
 * from the profile the stone has just rolled; Glen Lyon's field dykes are laid out here with the same rule the
 * sheet is drawn by (render/mapsig.js fieldWalls), so what is crossed is what is drawn.
 */
import { COVER } from '../world/codes.js';
import { hash2 } from '../core/rng.js';

export const PROMINENCE = 7;       // m of rise or fall that makes a crest or a gully
export const CROSS_GAP = 0.3;      // s between any two crossings
export const SAME_GAP = Object.freeze({ burn: 1, path: 2, railway: 0.6, wall: 0.45, woodedge: 2, shore: 2, gully: 1.2, crest: 1.2 });
export const WALL_POP_SPEED = 5;   // a dyke throws a stone that meets it at a run
export const CREST_POP_SPEED = 11;

const cache = new WeakMap();

/** Static geometry of a world: line segments bucketed on an 8-cell grid, and the water's edge. */
export function featuresOf(world) {
  let f = cache.get(world);
  if (f) return f;
  const N = world.size;
  const segs = [];
  const line = (what, pts) => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      segs.push({ what, ax: a[0], ay: a[1], bx: b[0], by: b[1] });
    }
  };
  const xy = (p) => (Array.isArray(p) ? [p[0] + 0.5, p[1] + 0.5] : [p.x + 0.5, p.y + 0.5]);
  for (const path of (world.features && world.features.paths) || []) line('path', (path.points || path).map(xy));
  const look = (world.level && world.level.look) || {};
  const rail = look.railway && (look.railway.points || look.railway);
  if (Array.isArray(rail)) line('railway', rail.map(xy));
  const walls = (look.signature || []).includes('fieldWalls') ? fieldWalls(world, look.fieldWalls) : [];
  for (const w of walls) line('wall', [[w[0], w[1]], [w[2], w[3]]]);

  const grid = new Map();
  for (const s of segs) {
    const x0 = Math.floor(Math.min(s.ax, s.bx) / 8), x1 = Math.floor(Math.max(s.ax, s.bx) / 8);
    const y0 = Math.floor(Math.min(s.ay, s.by) / 8), y1 = Math.floor(Math.max(s.ay, s.by) / 8);
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
      const k = gy * 64 + gx;
      let l = grid.get(k);
      if (!l) grid.set(k, l = []);
      l.push(s);
    }
  }
  // land within a cell of water
  const shore = new Uint8Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const c = world.cover[y * N + x];
    if (c !== COVER.DEEP && c !== COVER.SHALLOW) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < N && yy < N) shore[yy * N + xx] = 1;
    }
  }
  f = { grid, shore, walls, rails: segs.filter((s) => s.what === 'railway' && (s.ax !== s.bx || s.ay !== s.by)) };
  cache.set(world, f);
  return f;
}

/** The glen floor's strip dykes as [ax, ay, bx, by] in cells. */
function fieldWalls(world, reg) {
  const N = world.size, h = world.height, P = 4, W = N * P;
  const seed = (world.level && world.level.seed) | 0;
  if (!h) return [];
  const R = 8, tmp = new Float32Array(N * N), blur = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    let acc = 0;
    for (let k = -R; k <= R; k++) acc += h[y * N + Math.min(N - 1, Math.max(0, k))];
    for (let x = 0; x < N; x++) {
      tmp[y * N + x] = acc / (2 * R + 1);
      acc += h[y * N + Math.min(N - 1, x + R + 1)] - h[y * N + Math.max(0, x - R)];
    }
  }
  for (let x = 0; x < N; x++) {
    let acc = 0;
    for (let k = -R; k <= R; k++) acc += tmp[Math.min(N - 1, Math.max(0, k)) * N + x];
    for (let y = 0; y < N; y++) {
      blur[y * N + x] = acc / (2 * R + 1);
      acc += tmp[Math.min(N - 1, y + R + 1) * N + x] - tmp[Math.max(0, y - R) * N + x];
    }
  }
  const span = Math.max(1, world.maxH - world.minH);
  const raw = new Uint8Array(N * N);
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const i = y * N + x, c = world.cover[i];
    if (c !== COVER.MOOR && c !== COVER.PATH) continue;
    if (Math.max(Math.abs(h[i + 1] - h[i - 1]), Math.abs(h[i + N] - h[i - N])) * 0.5 > 4) continue;
    const en = (h[i] - world.minH) / span;
    if (en > 0.45 || (blur[i] - h[i] < 4 && en > 0.25)) continue;
    if (reg && Number.isFinite(reg.r) && (x - reg.x) ** 2 + (y - reg.y) ** 2 > reg.r * reg.r) continue;
    raw[i] = 1;
  }
  const morph = (src, keep) => {
    const out = new Uint8Array(N * N);
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += src[(y + dy) * N + x + dx];
      out[y * N + x] = keep ? (n >= 9 ? 1 : 0) : (n > 0 ? 1 : 0);
    }
    return out;
  };
  const ok = morph(morph(morph(raw, true), false), false);
  const good = (X, Y) => X >= 2 && Y >= 2 && X < W - 2 && Y < W - 2
    && ok[((Y / P) | 0) * N + ((X / P) | 0)] === 1 && world.cover[((Y / P) | 0) * N + ((X / P) | 0)] === COVER.MOOR;
  const out = [];
  const draw = (x0, y0, x1, y1) => {
    const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    const at = (i) => [Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n)];
    let hits = 0;
    for (let i = 0; i <= n; i++) if (good(...at(i))) hits++;
    if (hits < (n + 1) * 0.7) return;
    let from = -1;                                       // keep the runs that are really drawn
    for (let i = 0; i <= n + 1; i++) {
      const on = i <= n && good(...at(i));
      if (on && from < 0) from = i;
      if (!on && from >= 0) {
        if (i - 1 - from >= 3) { const a = at(from), b = at(i - 1); out.push([a[0] / P, a[1] / P, b[0] / P, b[1] / P]); }
        from = -1;
      }
    }
  };
  const COLW = 30, cols = [];
  for (let x = 0, k = 0; x < W + COLW; k++) { cols.push(x + (hash2(k, 0, seed + 171) % 9) - 4); x += COLW - 6 + (hash2(k, 1, seed + 171) % 13); }
  for (let k = 0; k < cols.length - 1; k++) {
    const xa = cols[k], xb = cols[k + 1];
    let y = hash2(k, 2, seed + 171) % 20, prevA = y;
    while (y < W) {
      const step = 14 + (hash2(k, y, seed + 172) % 22);
      const ya = y + step + (hash2(k, y, seed + 173) % 5) - 2, yb = y + step + (hash2(k, y, seed + 174) % 5) - 2;
      draw(xa, prevA, xa, ya);
      if ((hash2(k, y, seed + 175) & 7) !== 0) draw(xa, ya, xb, yb);
      prevA = ya; y += step;
    }
  }
  return out;
}

/** +1 / -1 if the step (px,py)->(x,y) crosses the segment (by the side it came from), else 0. */
function crosses(s, px, py, x, y) {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const a = dx * (py - s.ay) - dy * (px - s.ax), b = dx * (y - s.ay) - dy * (x - s.ax);
  if ((a <= 0) === (b <= 0)) return 0;
  const mx = x - px, my = y - py;
  const c = mx * (s.ay - py) - my * (s.ax - px), d = mx * (s.by - py) - my * (s.bx - px);
  if ((c <= 0) === (d <= 0)) return 0;
  return a <= 0 ? 1 : -1;
}

/** Watches one stone over one world. */
export class Ground {
  constructor(world, player) {
    this.world = world;
    this.f = featuresOf(world);
    this.zones = world.zones || [];
    this.reset(player);
  }

  /** Forget where the stone was (after it has been placed somewhere). */
  reset(p) {
    this.x = p.x; this.y = p.y;
    this.last = {}; this.lastAny = -1e9;
    const i = this._cell(p.x, p.y);
    this.stream = !!(this.world.stream && this.world.stream[i]);
    this.wood = this.world.coverAt(p.x, p.y) === COVER.WOOD;
    this.shore = this.f.shore[i] === 1;
    this.zone = null; this.zoneLeft = {};
    this.trend = 0; this.lo = p.elevation; this.hi = p.elevation;
  }

  _cell(x, y) {
    const S = this.world.size;
    return Math.min(S - 1, Math.max(0, y | 0)) * S + Math.min(S - 1, Math.max(0, x | 0));
  }

  _emit(t, what, dir, speed, events) {
    if (t - this.lastAny < CROSS_GAP || t - (this.last[what] ?? -1e9) < SAME_GAP[what]) return null;
    this.last[what] = this.lastAny = t;
    const ev = { type: 'cross', what, dir, speed, power: Math.min(1, speed / 18) };
    events.push(ev);
    return ev;
  }

  /** @returns vertical speed (cells/s) to throw the stone up with, or 0. */
  update(t, p, events) {
    const { x, y } = p, px = this.x, py = this.y;
    this.x = x; this.y = y;
    let pop = 0;
    const jumped = Math.hypot(x - px, y - py) > 2;       // placed, not rolled
    if (jumped) { this.reset(p); return 0; }
    this._zone(t, p, events);
    if (p.sunk) return 0;
    const speed = p.speed, i = this._cell(x, y);
    const moving = speed > 0.8;

    if (moving && (x !== px || y !== py)) {
      const near = this.f.grid.get((y >> 3) * 64 + (x >> 3));
      if (near) for (let k = 0; k < near.length; k++) {
        const s = near[k], side = crosses(s, px, py, x, y);
        if (!side) continue;
        if (s.what === 'wall') {
          if (p.airborne && p.z > 0.6) continue;         // cleared it
          if (this._emit(t, 'wall', side, speed, events) && speed >= WALL_POP_SPEED && !p.airborne) pop = 2.6 + 0.16 * speed;
        } else this._emit(t, s.what, side, speed, events);
      }
    }
    const stream = !!(this.world.stream && this.world.stream[i]);
    if (stream !== this.stream) { this.stream = stream; if (stream && moving && !p.airborne) this._emit(t, 'burn', 1, speed, events); }
    const wood = this.world.coverAt(x, y) === COVER.WOOD;
    if (wood !== this.wood) { this.wood = wood; if (moving) this._emit(t, 'woodedge', wood ? 1 : -1, speed, events); }
    const shore = this.f.shore[i] === 1;
    if (shore !== this.shore) { this.shore = shore; if (moving) this._emit(t, 'shore', shore ? 1 : -1, speed, events); }

    // the profile just rolled: a crest where it stops rising, a gully where it stops falling
    const h = p.elevation;
    if (h > this.hi) this.hi = h;
    if (h < this.lo) this.lo = h;
    if (this.trend >= 0 && h < this.hi - PROMINENCE) {
      if (this.trend > 0 && speed > 2 && this._emit(t, 'crest', -1, speed, events) && speed >= CREST_POP_SPEED && !p.airborne) pop = 3.2;
      this.trend = -1; this.lo = h;
    } else if (this.trend <= 0 && h > this.lo + PROMINENCE) {
      if (this.trend < 0 && speed > 2) this._emit(t, 'gully', 1, speed, events);
      this.trend = 1; this.hi = h;
    }
    return pop;
  }

  _zone(t, p, events) {
    const cur = this.zone;
    if (cur && Math.hypot(p.x - cur.x, p.y - cur.y) > cur.r + 3) { this.zoneLeft[cur.id] = t; this.zone = null; }
    let best = null, bd = 1;
    for (const z of this.zones) {
      const d = Math.hypot(p.x - z.x, p.y - z.y) / z.r;
      if (d < bd) { bd = d; best = z; }
    }
    if (!best || best === this.zone) return;
    // inside two: stay with the one held until the other is clearly the nearer
    if (this.zone && bd > Math.hypot(p.x - this.zone.x, p.y - this.zone.y) / this.zone.r - 0.15) return;
    this.zone = best;
    if (t - (this.zoneLeft[best.id] ?? -1e9) < 5) return;
    events.push({ type: 'zone', id: best.id, name: best.name || best.id });
  }
}
