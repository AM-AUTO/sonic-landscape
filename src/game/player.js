/**
 * Rolling-stone physics. Pure JS, no DOM, deterministic: call with a fixed dt (1/60); it substeps.
 *
 * The stone is a solid sphere on the heightfield. Units are cells and seconds; a height of `h` metres is
 * h·VEX/CELL_METERS cells. State that matters:
 *   v = (vx, vy)   horizontal velocity of the centre
 *   s = (_sx,_sy)  "rolling velocity" R·ω of the spin: v == s is pure rolling, v − s is the sliding contact
 *   _za, vzAir     height of the underside above datum, vertical velocity
 *
 * Ground contact, for a horizontal velocity on a surface H (so that energy is conserved):
 *   dv/dt = −∇H·(5/7·G + vᵀ∇²H v)/(1+|∇H|²) + drive            (rolling)
 *   |friction needed| = |drive − 2/7·gravity| ≤ μ·N, else the contact slips and friction spins it up/down.
 * Rolling resistance (crr + visc·v + drag·v²) acts on v and s alike.
 *
 * The mountain is the engine: gravity is strong, loss at speed is small and the flat push is modest, so the
 * fast runs are the ones the land gives. At speed, leaning across the line carves (turns the velocity without
 * losing it). Grip is a low gear whose pace falls with the gradient; momentum carries into a climb, and a lean
 * surge or hop on the beat shoves the stone up it.
 *
 * World axes: x east, y south (screen down), z toward the viewer. `rot` is row-major body -> world.
 */
import { COVER, CELL_METERS } from '../world/codes.js';

export const BALL_RADIUS = 0.55;      // visual / rolling radius, cells
export const WALL_RADIUS = 0.42;      // collision radius against rock (so one-cell gaps stay open)
export const PLAYER_RADIUS = WALL_RADIUS;
export const GRAVITY = 44;            // cells/s² (level physics.gravity multiplies it)
export const VEX = 1;                 // vertical exaggeration of the heightfield
export const MAX_SPEED = 30;
export const MAX_SUBSTEP = 0.18;      // cells moved per substep, at most
export const MOVING_SPEED = 0.3;      // speed > this => moving
export const VZ_TAU = 0.3;            // s, smoothing of the ground's vertical velocity (m/s)

export const DRIVE = 8.5;             // cells/s² of lean at rest
export const DRIVE_VREF = 8.5;        // forward authority reaches zero at this speed: the flat is not where speed is
export const TUCK_VREF = 28;          // downhill the lean keeps pushing to this speed: lean into a descent and it flies
export const CARVE = 16;              // cells/s² of lean across the line at speed (turns, never brakes or pumps)
export const AIR_CONTROL = 1.6;       // cells/s² of lean in the air
export const RAIL_CATCH = 6;          // the railway takes hold of a stone running along it
export const RAIL_ACCEL = 9;
export const RAIL_SPEED = 22;
export const FAST = 20;                // above this the air takes hold hard
export const FAST_DRAG = 0.09;
export const DRAG = 0.0035;           // quadratic drag
export const RUN_EASE = 0.75;         // share of rolling resistance a stone at a run has shed

export const GRIP_SPEED = 4;          // low gear on gentle ground, cells/s
export const GRIP_STEEP = 1.5;        // low gear up the steepest passable ground
export const GRIP_ACCEL = 24;         // grip braking / crawling acceleration
export const SURGE_KICK = 2.6;        // cells/s from a lean surge or hop on the beat while climbing
export const SURGE_PUSH = 2.4;        // extra low-gear pace it leaves behind, fading

export const HOP_SPEED = 8.5;         // take-off speed of a hop, cells/s
export const HOP_HOLD = 0.35;         // s the button keeps lifting
export const HOP_LIFT = 0.45;         // share of gravity cancelled while held
export const BEAT_WINDOW = 0.12;      // phase either side of the beat that counts
export const BEAT_KICK = 2;         // cells/s

export const SKIM_SPEED = 5.5;        // over deep water
export const SKIM_SPEED_SHALLOW = 6.5;
export const SKIM_LOSS = 0.18;
export const SKIM_HOP = 7;          // vertical speed of the first skip
export const SKIM_HOP_MIN = 4.2;        // a skip is always seen and heard apart from the last
export const SKIM_HOP_DECAY = 0.75;
export const SINK_SECONDS = 1.6;      // sink -> spat out ashore
export const SPIT_SPEED = 5;          // cells/s it comes out with, the way it was going

// the slingshot: drawn back, let go, thrown over the land
export const SLING_SPEED = 32;        // cells/s over the ground at full draw
export const SLING_LOFT = 24;         // cells/s upward at full draw
export const SLING_PUTT = 0.15;       // a shorter draw than this only rolls the stone along the ground
export const SLING_GRAVITY = 0.6;    // share of gravity a thrown stone feels until it first comes down

const LAUNCH_LOOKAHEAD = 0.12;        // s
const LAUNCH_MARGIN = 0.09;           // cells the ground must fall below the ballistic path
const LAUNCH_GRACE = 0.1;             // s a launched stone may still ride the lip before it counts as landed
const DEG = 180 / Math.PI;

/** Per-cover surface: mu friction limit, crr + visc rolling resistance, e restitution on landing. */
const surf = (mu, crr, visc, e, name) => Object.freeze({ mu, crr, visc, e, name });
export const COVER_PHYS = Object.freeze({
  [COVER.PATH]:    surf(0.9, 0.8, 0.006, 0.34, 'path'),
  [COVER.ROCK]:    surf(0.9, 0.85, 0.006, 0.44, 'rock'),
  [COVER.MOOR]:    surf(0.8, 1.15, 0.012, 0.24, 'heather'),
  [COVER.WOOD]:    surf(0.75, 1.6, 0.04, 0.2, 'wood'),
  [COVER.BOG]:     surf(0.5, 3.4, 0.6, 0.04, 'bog'),
  [COVER.SCREE]:   surf(0.26, 1.05, 0.015, 0.3, 'scree'),
  [COVER.SNOW]:    surf(0.45, 1.35, 0.02, 0.1, 'snow'),
  [COVER.SHALLOW]: surf(0.5, 2.6, 0.35, 0.08, 'water'),
  [COVER.DEEP]:    surf(0.3, 2.6, 0.35, 0.05, 'water'),
  [COVER.CRAG]:    surf(0.8, 1.15, 0.02, 0.4, 'crag'),
});
export const ICE_PHYS = surf(0.055, 0.1, 0.004, 0.2, 'ice');
const FROZEN_BOG = surf(0.45, 0.7, 0.02, 0.15, 'frozen bog');

/** What a draw of `power` (0..1) towards the unit map direction (hx,hy) gives the stone where it lies. */
export function slingShot(p, world, hx, hy, power) {
  const k = clamp(power, 0, 1), v = 4 + (SLING_SPEED - 4) * k ** 1.15, up = Math.max(0, (k - SLING_PUTT) / (1 - SLING_PUTT)) ** 0.8 * SLING_LOFT;
  const g = normalGradient(world, p.x, p.y), rise = clamp((g.gx * hx + g.gy * hy) * v, 0, 12);
  return { vx: hx * v, vy: hy * v, vz: up > 0 ? up + (p.airborne ? 0 : rise) : 0 };
}

/** The way it would fly: [{ x, y, z (cells above the ground) }], the last one where it comes down. A putt gives a short line. */
export function slingPath(p, world, hx, hy, power, gravity = 1) {
  const s = slingShot(p, world, hx, hy, power), h = 1 / 60, G = GRAVITY * gravity * SLING_GRAVITY, out = []; let x = p.x, y = p.y, z = p._za ?? groundAt(world, x, y), vz = s.vz;
  if (!s.vz && !p.airborne) { let v = Math.hypot(s.vx, s.vy); for (let i = 0; i < 8 && v > 0.8; i++) { x += hx * v * 0.09; y += hy * v * 0.09; const g = normalGradient(world, x, y); v -= (g.gx * hx + g.gy * hy) * GRAVITY * gravity * 0.064 + 0.1; out.push({ x, y, z: 0 }); } if (!out.length) out.push({ x, y, z: 0 }); return out; }   // 0.064: 5/7 of 0.09 s, a ball that rolls
  for (let t = 0; t < 5; t += h) { x = clamp(x + s.vx * h, 0.5, world.size - 0.5); y = clamp(y + s.vy * h, 0.5, world.size - 0.5); vz -= G * h; z += vz * h; const up = z - groundAt(world, x, y); if (up <= 0 && t > 0.08) { out.push({ x, y, z: 0 }); break; } out.push({ x, y, z: Math.max(0, up) }); }
  return out;
}

/** Let go. In the air it can be thrown once more before it lands. */
export function fireSling(p, world, hx, hy, power, events) {
  const m = Math.hypot(hx, hy); if (!(m > 0.5) || !(power > 0.03) || p.sunk || (p.airborne && p._airShot)) return false;
  hx /= m; hy /= m; if (p._za == null) settlePlayer(p, world);
  const air = p.airborne, s = slingShot(p, world, hx, hy, power);
  p.vx = s.vx; p.vy = s.vy; p._sx = s.vx; p._sy = s.vy; p._asleep = false; p.grip = false; p.speed = Math.hypot(p.vx, p.vy); p._skims = 0;
  if (s.vz) { p.airborne = true; p.airTime = 0; p.vzAir = s.vz; p._grace = 0; p._hopped = false; p._hopT = -1; p._airSaid = true; p._slung = true; events.push({ type: 'air' }); } else p.vzAir = 0;
  p._airShot = air; events.push({ type: 'sling', power, air });
  return true;
}

const FALLBACK = COVER_PHYS[COVER.MOOR];

const isWater = (c) => c === COVER.DEEP || c === COVER.SHALLOW;

/** The surface actually underfoot, given the level's physics twist. */
export function physFor(cover, physics) {
  if (physics && physics.ice) {
    if (isWater(cover)) return ICE_PHYS;
    if (cover === COVER.BOG) return FROZEN_BOG;
  }
  return COVER_PHYS[cover] || FALLBACK;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createPlayer(x, y) {
  return {
    x, y, vx: 0, vy: 0, speed: 0, heading: Math.PI / 2,
    elevation: 0, vz: 0, slope: 0, cover: COVER.MOOR,
    moving: false, still: 0, running: false, resting: false, sliding: false,
    contourIndex: 0, climb: 0,
    z: 0, vzAir: 0, airborne: false, airTime: 0,
    spin: { x: 0, y: 0, rate: 0 }, slip: 0,
    rot: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    grip: false, radius: BALL_RADIUS, sunk: false,
    // internals
    _sx: 0, _sy: 0, _wz: 0, _za: null, _asleep: true, _prevElev: null,
    _roll: 0, _deg: 0, _hopPrev: false, _hopBuf: 0, _hopT: -1, _hopped: false, _airSaid: false,
    _skims: 0, _slung: false, _airShot: false, _grace: 0, _sink: null, _push: 0, _surgeT: 0, _magPrev: 0, _gripPrev: false, _coyote: 0, _stuckT: 0, _stuckX: x, _stuckY: y, _contact: new Map(), _wallCool: 0,
  };
}

// --------------------------------------------------------------------------- terrain sampling
const G2 = { gx: 0, gy: 0 };

/** Ground height in cells, smoothed over about the ball radius. */
export function groundAt(world, x, y) {
  const r = 0.4;
  return (world.heightAt(x, y) * 0.5
    + (world.heightAt(x - r, y) + world.heightAt(x + r, y) + world.heightAt(x, y - r) + world.heightAt(x, y + r)) * 0.125) * (VEX / CELL_METERS);
}

/** Smoothed gradient (rise per cell). Rock samples are ignored: cliffs are walls, they do not pull. */
export function normalGradient(world, x, y, out = G2) {
  const a = 0.6, b = 0.3;
  const h0 = world.heightAt(x, y);
  const at = (px, py) => (world.coverAt(px, py) === COVER.CRAG ? h0 : world.heightAt(px, py));
  const k = VEX / CELL_METERS / (4 * a);
  out.gx = (at(x + a, y - b) + at(x + a, y + b) - at(x - a, y - b) - at(x - a, y + b)) * k;
  out.gy = (at(x - b, y + a) + at(x + b, y + a) - at(x - b, y - a) - at(x + b, y - a)) * k;
  return out;
}

// --------------------------------------------------------------------------- walls and solids
/** Outward normal of the rock mass near (x,y), estimated from the neighbouring cells. */
export function wallNormal(solid, x, y) {
  let nx = 0, ny = 0;
  const cx = Math.floor(x), cy = Math.floor(y);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    if (!solid(cx + dx, cy + dy)) continue;
    const ex = x - (cx + dx + 0.5), ey = y - (cy + dy + 0.5);
    const d2 = ex * ex + ey * ey;
    if (d2 > 6.5 || d2 < 1e-6) continue;
    const w = 1 / (d2 * d2);
    nx += ex * w; ny += ey * w;
  }
  const m = Math.hypot(nx, ny);
  return m > 1e-6 ? [nx / m, ny / m] : null;
}

function emitHit(p, events, key, kind, vn, speed, poiId) {
  const last = p._contact.get(key) || 0;
  p._contact.set(key, 0.2);
  if (last > 0) return null;
  const ev = { type: 'hit', kind, impact: clamp(vn / 18, 0, 1), vn, speed };
  if (poiId) ev.poiId = poiId;
  events.push(ev);
  return ev;
}

const BREAK_SPEED = 2.5;   // a skittle struck this hard goes down, and stays down

/** Reflect the velocity off normal (nx,ny) (pointing out of the obstacle). Returns the incoming normal speed. */
function bounce(p, nx, ny, e, kick = 0) {
  const vn = p.vx * nx + p.vy * ny;
  if (vn >= 0) return 0;
  const tx = -ny, ty = nx;
  let vt = p.vx * tx + p.vy * ty;
  let out = -vn * e;
  if (kick > 0 && -vn > 0.8 && out < kick) out = kick;
  // glancing blows keep their tangential speed
  vt *= 1 - 0.06 * Math.min(1, -vn / 10);
  p.vx = nx * out + tx * vt;
  p.vy = ny * out + ty * vt;
  p._wz += vt * -vn * 0.03;
  p._sx += (p.vx - p._sx) * 0.6;
  p._sy += (p.vy - p._sy) * 0.6;
  return -vn;
}

function collide(p, world, solid, solids, events) {
  const R = WALL_RADIUS, over = p._slung && p.airborne;    // a thrown stone clears the rock it is above
  // rock (and the shut gate): circle against cells
  for (let it = 0; it < 2 && !over; it++) {
    const x0 = Math.floor(p.x - R), x1 = Math.floor(p.x + R), y0 = Math.floor(p.y - R), y1 = Math.floor(p.y + R);
    let best = null, depth = 0;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      if (!solid(cx, cy)) continue;
      const qx = clamp(p.x, cx, cx + 1), qy = clamp(p.y, cy, cy + 1);
      let dx = p.x - qx, dy = p.y - qy, d = Math.hypot(dx, dy);
      let pen;
      if (d < 1e-9) { dx = p.x - (cx + 0.5); dy = p.y - (cy + 0.5); d = Math.hypot(dx, dy) || 1; pen = R + 0.5; }
      else pen = R - d;
      if (pen > depth) { depth = pen; best = [dx / d, dy / d, cx, cy]; }
    }
    if (!best) break;
    const [nx, ny, cx, cy] = best;
    p.x += nx * (depth + 1e-4); p.y += ny * (depth + 1e-4);
    let rx = nx, ry = ny;
    const wn = wallNormal(solid, p.x, p.y);
    if (wn && wn[0] * nx + wn[1] * ny > 0.6) { rx = wn[0]; ry = wn[1]; }
    const speed = Math.hypot(p.vx, p.vy);
    let vn = bounce(p, rx, ry, 0.45);
    bounce(p, nx, ny, 0);                                // never keep velocity into the cell itself
    if (vn > 1.2) emitHit(p, events, 'crag', world.coverAt(cx + 0.5, cy + 0.5) === COVER.CRAG ? 'crag' : 'edge', vn, speed);
  }
  // standing things: round (x,y,r) or walls (x,y)-(x2,y2) of half thickness r
  if (solids) {
    for (let i = 0; i < solids.length; i++) {
      const o = solids[i];
      if (o.down || p.z >= (o.h ?? 1.2)) continue;
      const min = o.r + R;
      let ox = o.x, oy = o.y;
      if (o.x2 !== undefined) {
        const sx = o.x2 - o.x, sy = o.y2 - o.y;
        const t = clamp(((p.x - o.x) * sx + (p.y - o.y) * sy) / (sx * sx + sy * sy), 0, 1);
        ox += sx * t; oy += sy * t;
      }
      const dx = p.x - ox, dy = p.y - oy;
      if (dx > min || dx < -min || dy > min || dy < -min) continue;
      const d = Math.hypot(dx, dy);
      if (d >= min) continue;
      const nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
      const speed = Math.hypot(p.vx, p.vy);
      if (o.breakable && speed >= BREAK_SPEED && p.vx * nx + p.vy * ny < 0) {
        // it goes over; the stone ploughs on, knocked a little off its line
        o.down = true;
        const k = 0.86;
        p.vx = p.vx * k + nx * speed * 0.12; p.vy = p.vy * k + ny * speed * 0.12; p._sx = p.vx; p._sy = p.vy;
        const ev = emitHit(p, events, o.poiId + ':' + o.part, o.kind, Math.max(1, -(p.vx * nx + p.vy * ny)), speed, o.poiId);
        if (ev) { ev.part = o.part; ev.broke = true; }
        continue;
      }
      p.x = ox + nx * (min + 1e-4); p.y = oy + ny * (min + 1e-4);
      const vn = bounce(p, nx, ny, o.e, o.kick);
      // a part of a place is an instrument: it answers a lighter touch
      if (vn > (o.part === undefined ? 0.8 : speed > 2 ? 0.3 : 0.8)) {
        const ev = emitHit(p, events, o.part === undefined ? o.poiId : o.poiId + ':' + o.part, o.kind, vn, speed, o.poiId);
        if (ev && o.part !== undefined) ev.part = o.part;
      }
    }
  }
  // map edge: soft bounce
  const S = world.size;
  let nx = 0, ny = 0;
  if (p.x < R) { p.x = R; nx = 1; } else if (p.x > S - R) { p.x = S - R; nx = -1; }
  if (p.y < R) { p.y = R; ny = 1; } else if (p.y > S - R) { p.y = S - R; ny = -1; }
  if (nx) { const sp = Math.hypot(p.vx, p.vy), vn = bounce(p, nx, 0, 0.5); if (vn > 1.2) emitHit(p, events, 'edge', 'edge', vn, sp); }
  if (ny) { const sp = Math.hypot(p.vx, p.vy), vn = bounce(p, 0, ny, 0.5); if (vn > 1.2) emitHit(p, events, 'edge', 'edge', vn, sp); }
}

// --------------------------------------------------------------------------- water
function findShore(world, x, y) {
  const cx = Math.floor(x), cy = Math.floor(y);
  let shallow = null, sd = Infinity;
  for (let r = 1; r < 200; r++) {
    let best = null, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      const edge = dy === -r || dy === r;
      for (let dx = -r; dx <= r; dx += edge ? 1 : 2 * r) {
        const px = cx + dx + 0.5, py = cy + dy + 0.5;
        if (px < 0 || py < 0 || px >= world.size || py >= world.size) continue;
        const c = world.coverAt(px, py);
        if (c === COVER.DEEP || c === COVER.CRAG) continue;
        const d = Math.hypot(px - x, py - y);
        if (c === COVER.SHALLOW) { if (d < sd) { sd = d; shallow = [px, py]; } continue; }
        if (d < bd) { bd = d; best = [px, py]; }
      }
    }
    if (best && bd < sd + 6) return best;
    if (shallow && r > sd + 6) return shallow;
  }
  return shallow || [x, y];
}

/** The first dry cell along (ux,uy): where a sinking stone is spat out. */
function shoreAhead(world, x, y, ux, uy) {
  let wet = true;
  for (let d = 0.5; d < 30; d += 0.5) {
    const px = x + ux * d, py = y + uy * d;
    if (px < 1 || py < 1 || px > world.size - 1 || py > world.size - 1) return null;
    const c = world.coverAt(px, py);
    if (c === COVER.CRAG) return null;
    const dry = c !== COVER.DEEP && c !== COVER.SHALLOW;
    if (dry && !wet) return [px, py];                       // a full half cell past the edge
    wet = !dry;
  }
  return null;
}

function startSink(p, world, events) {
  const sp = Math.hypot(p.vx, p.vy);
  const hx = sp > 0.3 ? p.vx / sp : Math.cos(p.heading), hy = sp > 0.3 ? p.vy / sp : Math.sin(p.heading);
  const [tx, ty] = shoreAhead(world, p.x, p.y, hx, hy) || findShore(world, p.x, p.y);
  p.sunk = true; p.airborne = false; p.z = 0; p.vzAir = 0; p.airTime = 0; p._airSaid = false; p._hopped = false;
  // spat out the way it washes, so up the bank and never straight back in
  const d = Math.hypot(tx - p.x, ty - p.y);
  p._sink = { t: 0, tx, ty, x0: p.x, y0: p.y, hx: d > 0.3 ? (tx - p.x) / d : hx, hy: d > 0.3 ? (ty - p.y) / d : hy };
  p._skims = 0;
  events.push({ type: 'sink' });
}

function stepSink(p, world, h, events) {
  const k = p._sink;
  k.t += h;
  const damp = Math.exp(-4 * h);
  p.vx *= damp; p.vy *= damp; p._sx *= damp; p._sy *= damp;
  if (k.t < 0.35) {
    p.x = clamp(p.x + p.vx * h, WALL_RADIUS, world.size - WALL_RADIUS);
    p.y = clamp(p.y + p.vy * h, WALL_RADIUS, world.size - WALL_RADIUS);
    k.x0 = p.x; k.y0 = p.y;
  } else {
    const u = clamp((k.t - 0.35) / (SINK_SECONDS - 0.35), 0, 1), e = u * u * (3 - 2 * u);
    const nx = k.x0 + (k.tx - k.x0) * e, ny = k.y0 + (k.ty - k.y0) * e;
    let vx = (nx - p.x) / h, vy = (ny - p.y) / h;          // the wash, as a velocity (capped: it is a drift)
    const sp = Math.hypot(vx, vy);
    if (sp > 6) { vx *= 6 / sp; vy *= 6 / sp; }
    p.vx = vx; p.vy = vy; p._sx = vx * 0.3; p._sy = vy * 0.3;
    p.x = nx; p.y = ny;
    if (u >= 1) {
      p.sunk = false; p._sink = null;
      p.vx = k.hx * SPIT_SPEED; p.vy = k.hy * SPIT_SPEED; p._sx = p.vx; p._sy = p.vy; p._asleep = false;
      p._za = groundAt(world, p.x, p.y);
      events.push({ type: 'float' });
    }
  }
  p._za = groundAt(world, p.x, p.y);
}

// --------------------------------------------------------------------------- integration
function leaveGround(p, vz, events, hop) {
  p.airborne = true; p.airTime = 0; p.vzAir = vz;
  p._airSaid = false; p._hopped = hop;
  p._grace = hop ? 0 : LAUNCH_GRACE;
  if (hop) { events.push({ type: 'hop' }); p._hopT = 0; }
}

function sayAir(p, events) {
  if (!p._airSaid) { p._airSaid = true; events.push({ type: 'air' }); }
}

/** The stone meets the ground. */
function touchDown(p, world, env, surface, input, events) {
  const g = normalGradient(world, p.x, p.y);
  const gx = g.gx, gy = g.gy, nl = Math.sqrt(1 + gx * gx + gy * gy);
  const nx = -gx / nl, ny = -gy / nl, nz = 1 / nl;
  let vx = p.vx, vy = p.vy, vz = p.vzAir;
  const vn = vx * nx + vy * ny + vz * nz;
  const impact = clamp(-vn / 19, 0, 1);
  if (vn < 0) {
    const e = -vn * surface.e > 2.8 ? surface.e : 0;
    vx -= (1 + e) * vn * nx; vy -= (1 + e) * vn * ny; vz -= (1 + e) * vn * nz;
    const keep = 1 - 0.07 * impact - (surface.name === 'bog' ? 0.3 * impact : 0);
    vx *= keep; vy *= keep;
    p.vx = vx; p.vy = vy; p.vzAir = vz;
    const said = p._airSaid || p._hopped;
    if (said && p.airTime > 0.08) {
      const ev = { type: 'land', impact, airTime: p.airTime, cover: p.cover, onBeat: false };
      const b = input.beat;
      if (p._hopped && typeof b === 'number' && Math.min(b, 1 - b) <= BEAT_WINDOW) {
        ev.onBeat = true;
        const sp = Math.hypot(p.vx, p.vy);
        if (sp > 0.5) {
          p.vx += (p.vx / sp) * BEAT_KICK; p.vy += (p.vy / sp) * BEAT_KICK;
          p._sx += (p.vx / sp) * BEAT_KICK; p._sy += (p.vy / sp) * BEAT_KICK;
        }
      }
      events.push(ev);
    }
    if (e > 0) { p._hopped = false; p._airSaid = said; p.airTime = 0; return; }   // bounced
  }
  p.airborne = false; p.airTime = 0; p._hopped = false; p._airSaid = false; p._hopT = -1;
  p.vzAir = gx * p.vx + gy * p.vy;
}

const G1 = { gx: 0, gy: 0 }, GP = { gx: 0, gy: 0 };

/**
 * A survey pillar holds a fast stone lightly: within reach, and unless it is braking or leaning away, the
 * velocity is banked round the pillar (turned, not braked) and wound up, so it can be swung and flung.
 */
function tether(p, input, o, h) {
  const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy);
  if (d >= o.r || d < 1.1) return;
  const ux = dx / d, uy = dy / d;
  const sp = Math.hypot(p.vx, p.vy);
  const vt = -uy * p.vx + ux * p.vy;
  if (sp < 4 || Math.abs(vt) < sp * 0.4 || input.ix * ux + input.iy * uy > 0.6) return;
  const dir = vt > 0 ? 1 : -1;
  const lean = clamp(((o.c || 3.4) - d) * 0.3, -0.55, 0.55);        // drift toward a comfortable radius
  const tx = -uy * dir + ux * lean, ty = ux * dir + uy * lean, tm = Math.hypot(tx, ty);
  const cur = Math.atan2(p.vy, p.vx);
  let turn = Math.atan2(ty / tm, tx / tm) - cur;
  if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
  const max = (sp / d + 2.5) * h * clamp((sp - 4) / 3, 0.35, 1);
  turnBy(p, clamp(turn, -max, max));
  if (sp < 10) { const k = 1 + (3.5 * h) / sp; p.vx *= k; p.vy *= k; p._sx *= k; p._sy *= k; }
  else if (sp > 13) { const k = 1 - (6 * h) / sp; p.vx *= k; p.vy *= k; p._sx *= k; p._sy *= k; }
}

/**
 * A line of rail catches a stone that is running along it: it is held to the line and carried faster, the one
 * long run on the flat. Lean across the line to jump off.
 */
function rail(p, input, segs, h) {
  const sp = Math.hypot(p.vx, p.vy);
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (sp < (s.catch || RAIL_CATCH)) continue;
    const dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy;
    const t = ((p.x - s.ax) * dx + (p.y - s.ay) * dy) / L2;
    if (t < 0 || t > 1) continue;
    const ox = s.ax + dx * t - p.x, oy = s.ay + dy * t - p.y, off = Math.hypot(ox, oy);
    if (off > (s.reach || 1.3)) continue;
    const L = Math.sqrt(L2);
    let tx = dx / L, ty = dy / L;
    const along = (p.vx * tx + p.vy * ty) / sp;
    if (Math.abs(along) < (s.cos || 0.8)) continue;
    if (along < 0) { if (s.down) continue; tx = -tx; ty = -ty; }      // a chute only runs the one way
    if (Math.abs(input.iy * tx - input.ix * ty) > 0.7) return;          // leaning off it
    let turn = Math.atan2(ty + oy * 0.35, tx + ox * 0.35) - Math.atan2(p.vy, p.vx);
    if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
    turnBy(p, clamp(turn, -5 * h, 5 * h));
    if (sp < (s.speed || RAIL_SPEED)) { const k = 1 + (RAIL_ACCEL * h) / sp; p.vx *= k; p.vy *= k; p._sx *= k; p._sy *= k; }
    return;
  }
}

function turnBy(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  const vx = p.vx * c - p.vy * s, vy = p.vx * s + p.vy * c;
  p.vx = vx; p.vy = vy;
  const sx = p._sx * c - p._sy * s, sy = p._sx * s + p._sy * c;
  p._sx = sx; p._sy = sy;
}

function substep(p, world, input, h, env, events) {
  const physics = env.physics;
  const G = GRAVITY * ((physics && physics.gravity) || 1);
  if (p.sunk) { stepSink(p, world, h, events); return; }

  const cover = world.coverAt(p.x, p.y);
  p.cover = cover;
  let surface = physFor(cover, physics);
  const ix = input.ix, iy = input.iy, mag = input.mag;
  const speed = Math.hypot(p.vx, p.vy);
  const x0 = p.x, y0 = p.y;

  // forces on the centre that are not the slope: wind, maelstrom, running water
  let ax = 0, ay = 0, crrScale = 1;
  if (physics) {
    if (physics.wind) {
      const w = physics.wind, t = env.t || 0;
      const gust = 1 + (w.gust || 0) * Math.sin(t * 0.71) * Math.sin(t * 0.23 + 1.3);
      const k = p.airborne ? 2 : 1;
      ax += w.x * gust * k; ay += w.y * gust * k;
    }
    if (physics.whirl) {
      const w = physics.whirl, dx = p.x - w.x, dy = p.y - w.y, d = Math.hypot(dx, dy);
      if (d < w.r && d > 0.5) {
        const f = (1 - d / w.r) * w.strength * (isWater(cover) ? 1 : 0.45);
        const ux = dx / d, uy = dy / d;
        ax += f * (-uy - 0.55 * ux); ay += f * (ux - 0.55 * uy);
      }
    }
    if (physics.current && !p.airborne && world.stream && world.stream[(p.y | 0) * world.size + (p.x | 0)]) {
      const g = normalGradient(world, p.x, p.y, GP), m = Math.hypot(g.gx, g.gy);
      if (m > 0.02) { ax -= (g.gx / m) * physics.current; ay -= (g.gy / m) * physics.current; }
      crrScale = 0.25;
    }
  }

  if (!p.airborne) {
    const g = normalGradient(world, p.x, p.y, G1);
    const gx = g.gx, gy = g.gy, s2 = gx * gx + gy * gy;
    // curvature along the path: vᵀ∇²H v, probed half a cell ahead
    let kv2 = 0;
    if (speed > 1) {
      const tp = 0.5 / speed;
      const q = normalGradient(world, p.x + p.vx * tp, p.y + p.vy * tp, GP);
      kv2 = clamp(((q.gx - gx) * p.vx + (q.gy - gy) * p.vy) / tp, -G, 1.5 * G);
    }
    // gravity along the slope, as it acts on a sliding contact (rolling takes 5/7 of it)
    const gk = Math.max(0, G + 1.4 * kv2) / (1 + s2);
    const gtx = -gx * gk + ax, gty = -gy * gk + ay;
    const N = Math.max(0.3 * G, G + kv2) / Math.sqrt(1 + s2);

    if (p.grip) {
      // low gear: heel in. Its pace falls with the gradient it is pointed up; momentum carries into a climb
      const dirx = mag > 0.05 ? ix / mag : 0, diry = mag > 0.05 ? iy / mag : 0;
      const grade = gx * dirx + gy * diry;                 // + uphill
      const pace = gripPace(grade) * mag + (mag > 0.05 ? p._push : 0);
      const along = p.vx * dirx + p.vy * diry;
      if (mag > 0.05 && grade > 0.05 && along > pace + 0.2 && surface !== ICE_PHYS) {
        const across = p.vy * dirx - p.vx * diry, keep = Math.exp(-5 * h);
        let va = along + (5 / 7) * (gtx * dirx + gty * diry) * h;
        va = Math.max(pace, va - (surface.crr + surface.visc * along + DRAG * along * along) * h);
        p.vx = dirx * va - diry * across * keep; p.vy = diry * va + dirx * across * keep;
      } else {
        const tx = dirx * pace, ty = diry * pace;
        const dx = tx - p.vx, dy = ty - p.vy, d = Math.hypot(dx, dy);
        const amax = surface === ICE_PHYS ? (mag > 0.05 ? 8 : 6) : GRIP_ACCEL;
        const step = Math.min(d, amax * h);
        if (d > 1e-9) { p.vx += (dx / d) * step; p.vy += (dy / d) * step; }
      }
      p._sx = p.vx; p._sy = p.vy;
      p._asleep = mag < 0.05 && Math.hypot(p.vx, p.vy) < 0.05;
      if (p._asleep) { p.vx = 0; p.vy = 0; p._sx = 0; p._sy = 0; }
    } else if (!p._asleep) {
      // lean: push along the line (authority falls with speed); across it, carve
      let dx = 0, dy = 0;
      if (mag > 0.01) {
        if (speed > 2.5) {
          const ux = p.vx / speed, uy = p.vy / speed;
          let along = ix * ux + iy * uy;
          const across = iy * ux - ix * uy;
          if (along > 0) {
            const tuck = clamp((-(gx * ux + gy * uy) - 0.04) / 0.14, 0, 1);
            along *= Math.max(0, 1 - speed / (DRIVE_VREF + (TUCK_VREF - DRIVE_VREF) * tuck));
          }
          dx = DRIVE * along * ux; dy = DRIVE * along * uy;
          const bite = Math.min(1, surface.mu / 0.75);
          turnBy(p, ((CARVE * bite * across) / Math.max(5, speed)) * h);
        } else { dx = DRIVE * ix; dy = DRIVE * iy; }
      }
      const Tx = 1.4 * dx, Ty = 1.4 * dy;                 // torque / R
      let ux = p.vx - p._sx, uy = p.vy - p._sy;
      const u = Math.hypot(ux, uy);
      const lim = surface.mu * N / Math.sqrt(1 + s2);    // horizontal part of μN
      let done = false;
      if (u < 0.08) {
        const fx = dx - (2 / 7) * gtx, fy = dy - (2 / 7) * gty, f = Math.hypot(fx, fy);
        if (f <= lim) {
          p.vx += (gtx + fx) * h; p.vy += (gty + fy) * h;
          p._sx = p.vx; p._sy = p.vy;
          done = true;
        } else { ux = -fx; uy = -fy; }                     // about to break away
      }
      if (!done) {
        const um = Math.hypot(ux, uy) || 1;
        const fx = -lim * ux / um, fy = -lim * uy / um;
        p.vx += (gtx + fx) * h; p.vy += (gty + fy) * h;
        p._sx += 2.5 * (Tx - fx) * h; p._sy += 2.5 * (Ty - fy) * h;
        const nx = p.vx - p._sx, ny = p.vy - p._sy;
        if (u >= 0.08 && nx * ux + ny * uy <= 0) {          // contact has caught: roll again
          p.vx -= (2 / 7) * nx; p.vy -= (2 / 7) * ny;
          p._sx = p.vx; p._sy = p.vy;
        }
      }
      // rolling resistance and drag, on translation and spin alike
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 1e-9) {
        const fall = sp > 0.5 ? clamp((-(gx * p.vx + gy * p.vy) / sp - 0.02) / 0.12, 0, 1) : 0;
        // a stone running downhill barely feels the ground; on the level it soon does
        const ease = 1 - RUN_EASE * fall * clamp((sp - 4.5) / 5, 0, 1);
        const dec = (surface.crr * crrScale * ease + surface.visc * crrScale * sp + DRAG * sp * sp
          + FAST_DRAG * Math.max(0, sp - FAST) ** 2) * h;
        const k = Math.max(0, sp - dec) / sp;
        p.vx *= k; p.vy *= k; p._sx *= k; p._sy *= k;
      }
      // a slow stone on a gentle slope beds into the ground
      if (mag < 0.05 && Math.hypot(p.vx, p.vy) < 0.35 && (5 / 7) * Math.hypot(gtx, gty) < surface.crr * 1.6) {
        p.vx = 0; p.vy = 0; p._sx = 0; p._sy = 0;
      }
    }
  } else {
    p.vx += (ix * AIR_CONTROL + ax) * h; p.vy += (iy * AIR_CONTROL + ay) * h;
    p._sx += ix * 2 * AIR_CONTROL * h; p._sy += iy * 2 * AIR_CONTROL * h;
  }

  if (env.rails && !p.airborne && !p.grip) rail(p, input, env.rails, h);

  if (env.tethers && !p.airborne && !p.grip) for (let i = 0; i < env.tethers.length; i++) tether(p, input, env.tethers[i], h);

  // magnetic rock turns the velocity (and the spin with it): heading bends, speed does not
  if (physics && physics.magnet) {
    for (const m of physics.magnet) {
      const d = Math.hypot(p.x - m.x, p.y - m.y);
      if (d >= m.r) continue;
      turnBy(p, m.strength * (1 - d / m.r) * h);
    }
  }

  const sp2 = Math.hypot(p.vx, p.vy);
  const cap = p._slung ? SLING_SPEED : MAX_SPEED;
  if (sp2 > cap) { const k = cap / sp2; p.vx *= k; p.vy *= k; p._sx *= k; p._sy *= k; }

  p.x += p.vx * h; p.y += p.vy * h;
  collide(p, world, env.solid, env.solids, events);
  p.cover = world.coverAt(p.x, p.y);
  surface = physFor(p.cover, physics);
  const H = groundAt(world, p.x, p.y);
  const iced = !!(physics && physics.ice);

  if (!p.airborne) {
    const g = normalGradient(world, p.x, p.y, G1);
    const vg = g.gx * p.vx + g.gy * p.vy;
    p._za = H; p.vzAir = vg;
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > 4 && !p.grip) {
      const T = LAUNCH_LOOKAHEAD;
      const lx = p.x + p.vx * T, ly = p.y + p.vy * T;
      if (world.coverAt(lx, ly) !== COVER.CRAG && H + vg * T - 0.5 * G * T * T - groundAt(world, lx, ly) > LAUNCH_MARGIN) {
        leaveGround(p, clamp(vg, -22, 22), events, false);
      }
    }
  } else {
    p.airTime += h;
    let lift = p._slung ? G * SLING_GRAVITY : G;
    if (p._hopT >= 0) {
      p._hopT += h;
      if (input.hop && p._hopT <= HOP_HOLD) lift = G * (1 - HOP_LIFT); else if (!input.hop) p._hopT = -1;
    }
    p.vzAir -= lift * h;
    p._za += p.vzAir * h;
    if (p._grace > 0) {
      p._grace -= h;
      if (p._za <= H) {                                   // still on the lip: ride it
        const g = normalGradient(world, p.x, p.y, G1);
        p._za = H; p.vzAir = clamp(g.gx * p.vx + g.gy * p.vy, -22, 22); p.airTime = 0;
        if (p._grace <= 0) { p.airborne = false; p._grace = 0; }
      }
    }
    if (p.airTime > 0.1) sayAir(p, events);
  }

  // water: skip across it, or go under
  const wet = !iced && isWater(p.cover);
  const contact = !p.airborne || (p._za <= H && p.vzAir <= 0);
  if (wet && contact) {
    let sp = Math.hypot(p.vx, p.vy);
    const whirling = physics && physics.whirl && Math.hypot(p.x - physics.whirl.x, p.y - physics.whirl.y) < physics.whirl.r;
    let help = null;
    if (env.skimHelp) for (const q of env.skimHelp) if (Math.hypot(p.x - q.x, p.y - q.y) < q.r) { help = q; break; }
    let need = p.cover === COVER.DEEP ? (whirling ? 4 : SKIM_SPEED) : SKIM_SPEED_SHALLOW;
    if (help) need = Math.min(need, help.speed);
    // the helping hand: after two misses the water throws a slow stone across
    if (help && help.lift && !p.grip && sp >= 1.5 && sp < help.lift && p._skims === 0) {
      const k = help.lift / sp;
      p.vx *= k; p.vy *= k; p._sx *= k; p._sy *= k; sp = help.lift;
    }
    const flat = p._skims > 0 || !p.airborne || -p.vzAir < 0.75 * sp;   // its own skips are always shallow enough
    // a skimming stone stays skimming through the shallows while it has the legs
    const can = sp >= need || (p._skims > 0 && sp >= need * 0.85 && p.cover === COVER.DEEP);
    if (can && flat && !p.grip && (p._skims > 0 || sp >= need)) {
      const n = ++p._skims;
      const loss = whirling ? SKIM_LOSS * 0.25 : help ? help.loss : SKIM_LOSS;
      p.vx *= 1 - loss; p.vy *= 1 - loss; p._sx *= 1 - loss; p._sy *= 1 - loss;
      if (p.airborne && p._airSaid) { p._airSaid = false; }
      p.airborne = true; p.airTime = 0; p._hopped = false; p._hopT = -1; p._grace = 0;
      // on forgiving water the skips are short and quick, so a small lochan still holds two
      p.vzAir = help ? (help.hop || SKIM_HOP_MIN) : Math.max(SKIM_HOP_MIN, SKIM_HOP * Math.pow(SKIM_HOP_DECAY, n - 1));
      p._za = H + 0.001;
      events.push({ type: 'skim', n, speed: Math.hypot(p.vx, p.vy) });
    } else if (p.cover === COVER.DEEP) {
      startSink(p, world, events);
      return;
    } else {
      p._skims = 0;
      if (p.airborne) { touchDown(p, world, env, surface, input, events); }
      if (!p.airborne) p._za = H;
    }
  } else if (p.airborne && p._grace <= 0 && p._za <= H) {
    p._za = H;
    if (p._slung && p.cover === COVER.CRAG) {             // down on rock: it springs off again until it is clear
      const sp = Math.max(6, Math.hypot(p.vx, p.vy) * 0.84), a = Math.atan2(p.vy, p.vx), hard = -p.vzAir;
      p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p._sx = p.vx; p._sy = p.vy; p.vzAir = clamp(hard * 0.5, 7, 15); p.airTime = 0;
      emitHit(p, events, 'crag', 'crag', Math.max(4, hard), sp);
    } else { p._slung = false; touchDown(p, world, env, surface, input, events); }
  } else if (!p.airborne && !wet) {
    p._skims = 0;
  }
  if (!p.airborne || p._skims > 0) { p._slung = false; p._airShot = false; }
  p.z = p.airborne ? Math.max(0, p._za - H) : 0;
  if (!p.airborne) p._za = H;

  // spin, rotation matrix, facets touching down
  const moved = Math.hypot(p.x - x0, p.y - y0);
  const wx = -p._sy / BALL_RADIUS, wy = p._sx / BALL_RADIUS, wz = p._wz;
  p._wz *= Math.exp(-2.5 * h);
  const w = Math.hypot(wx, wy, wz);
  if (w > 1e-4) rotate(p.rot, wx / w, wy / w, wz / w, w * h);
  if (!p.airborne && moved > 0) {
    const d = Math.hypot(wx, wy) * h * DEG;
    p._roll += d;
    while (p._roll >= 45) {
      p._roll -= 45;
      p._deg = (p._deg + 45) % 360;
      events.push({ type: 'roll', deg: p._deg, speed: Math.hypot(p.vx, p.vy), cover: p.cover, slip: p.slip });
    }
  }
}

/** R <- exp(angle·[axis]×)·R, in place (Rodrigues, column by column). */
export function rotate(R, ax, ay, az, angle) {
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  for (let j = 0; j < 3; j++) {
    const x = R[j], y = R[3 + j], z = R[6 + j], d = (ax * x + ay * y + az * z) * t;
    R[j] = x * c + (ay * z - az * y) * s + ax * d;
    R[3 + j] = y * c + (az * x - ax * z) * s + ay * d;
    R[6 + j] = z * c + (ax * y - ay * x) * s + az * d;
  }
}

function orthonormalise(R) {
  let l = Math.hypot(R[0], R[1], R[2]) || 1;
  R[0] /= l; R[1] /= l; R[2] /= l;
  const d = R[0] * R[3] + R[1] * R[4] + R[2] * R[5];
  R[3] -= d * R[0]; R[4] -= d * R[1]; R[5] -= d * R[2];
  l = Math.hypot(R[3], R[4], R[5]) || 1;
  R[3] /= l; R[4] /= l; R[5] /= l;
  R[6] = R[1] * R[5] - R[2] * R[4];
  R[7] = R[2] * R[3] - R[0] * R[5];
  R[8] = R[0] * R[4] - R[1] * R[3];
}

/** Low-gear pace for a gradient (rise per cell, + uphill): brisk on gentle ground, slow up the steepest. */
export function gripPace(grade) {
  if (grade < -0.05) return 3;
  return GRIP_SPEED - (GRIP_SPEED - GRIP_STEEP) * clamp((grade - 0.1) / 0.9, 0, 1);
}

/** Something underfoot (a dyke, a sharp crest) throws the stone up. */
export function popStone(p, vz, events) {
  if (p.airborne || p.sunk || p.grip) return false;
  leaveGround(p, Math.max(p.vzAir, 0) + vz, events, false);
  p._grace = 0;
  return true;
}

/** Wake, place or reset the stone on the ground at its current x,y (used at spawn and by tools). */
export function settlePlayer(p, world) {
  p.elevation = world.heightAt(p.x, p.y);
  p._prevElev = p.elevation;
  p._za = groundAt(world, p.x, p.y);
  p.cover = world.coverAt(p.x, p.y);
  p.slope = world.slopeAt(p.x, p.y);
}

/**
 * Advance the stone by dt.
 * @param input  {x, y (−1..1), hop:bool held, grip:bool, beat?:phase 0..1|null}
 * @param pass   (cx, cy) -> false where there is rock (or a shut gate). Deep water is not a wall.
 * @param events receives roll / hop / air / land / hit / skim / sink / float / splash
 * @param env    {physics?: level.physics, solids?: [{x,y,r,e,kick,kind,poiId}], t?: seconds}
 */
export function stepPlayer(p, world, input, dt, pass, events, env = {}) {
  let ix = +input.x || 0, iy = +input.y || 0;
  let mag = Math.hypot(ix, iy);
  if (!Number.isFinite(mag)) { ix = 0; iy = 0; mag = 0; }
  if (mag > 1) { ix /= mag; iy /= mag; mag = 1; }
  const hop = !!input.hop;
  const inp = { ix, iy, mag, hop, beat: input.beat };
  p.grip = !!input.grip && !p.sunk;
  if (p._za == null) settlePlayer(p, world);
  if (mag > 0.05 || hop || Math.hypot(p.vx, p.vy) > 0.3) p._asleep = false;

  const solidFn = (cx, cy) => {
    if (cx < 0 || cy < 0 || cx >= world.size || cy >= world.size) return false;   // the map edge is handled separately
    return !pass(cx, cy);
  };
  const stepEnv = {
    physics: env.physics || null, solids: env.solids || null, solid: solidFn, t: env.t || 0,
    tethers: env.tethers || null, skimHelp: env.skimHelp || null, rails: env.rails || null,
  };

  // hop: on the press, with a short buffer before landing and a short grace after leaving the ground
  const press = hop && !p._hopPrev;
  p._hopPrev = hop;
  if (press) p._hopBuf = 0.12; else p._hopBuf = Math.max(0, p._hopBuf - dt);
  p._coyote = p.airborne ? Math.max(0, p._coyote - dt) : 0.09;
  if (p._hopBuf > 0 && !p.sunk && (!p.airborne || (p._coyote > 0 && !p._hopped && p._skims === 0))) {
    p._hopBuf = 0; p._coyote = 0;
    const g = normalGradient(world, p.x, p.y, G1);
    const base = p.airborne ? Math.max(p.vzAir, 0) : clamp(g.gx * p.vx + g.gy * p.vy, -3, 8);
    leaveGround(p, base + HOP_SPEED, events, true);
    p._airSaid = true; events.push({ type: 'air' });
  }

  // rhythm on a climb: a lean surge (or grip, or hop) that lands on the beat shoves the stone up the hill
  const surged = (mag > 0.7 && p._magPrev < 0.45) || press || (p.grip && !p._gripPrev && mag > 0.5);
  p._magPrev = mag; p._gripPrev = p.grip;
  p._surgeT = Math.max(0, p._surgeT - dt);
  p._push = p._push > 0.05 ? p._push * Math.exp(-1.6 * dt) : 0;
  const beat = input.beat;
  if (surged && mag > 0.3 && p._surgeT <= 0 && !p.sunk && typeof beat === 'number' && Math.min(beat, 1 - beat) <= BEAT_WINDOW) {
    const g = normalGradient(world, p.x, p.y, G1);
    const ux = ix / mag, uy = iy / mag;
    if (g.gx * ux + g.gy * uy > 0.08) {
      p._surgeT = 0.3; p._push = SURGE_PUSH; p._asleep = false;
      p.vx += ux * SURGE_KICK; p.vy += uy * SURGE_KICK; p._sx += ux * SURGE_KICK; p._sy += uy * SURGE_KICK;
      events.push({ type: 'surge', speed: Math.hypot(p.vx, p.vy), onBeat: true });
    }
  }

  for (const [k, v] of p._contact) { if (v - dt <= 0) p._contact.delete(k); else p._contact.set(k, v - dt); }

  const prevCover = p.cover;
  const x0 = p.x, y0 = p.y;
  const n = Math.max(2, Math.ceil((Math.hypot(p.vx, p.vy) * dt) / MAX_SUBSTEP));
  for (let i = 0; i < n; i++) substep(p, world, inp, dt / n, stepEnv, events);

  // never stuck: pushing and going nowhere for a while earns a heave toward open ground
  if (!p.sunk) {
    if (Math.hypot(p.x - p._stuckX, p.y - p._stuckY) > 0.45 || mag < 0.4) { p._stuckX = p.x; p._stuckY = p.y; p._stuckT = 0; }
    else if ((p._stuckT += dt) > 1.6) {
      p._stuckT = 0;
      const wn = wallNormal(solidFn, p.x, p.y);
      const kx = (wn ? wn[0] : 0) * 3 + ix * 2, ky = (wn ? wn[1] : 0) * 3 + iy * 2;
      p.vx += kx; p.vy += ky; p._sx = p.vx; p._sy = p.vy;
      if (!p.airborne) leaveGround(p, 4, events, false);
    }
    // inside rock (should not happen): step out to the nearest open cell
    if (!(p._slung && p.airborne) && solidFn(Math.floor(p.x), Math.floor(p.y))) {
      const [sx, sy] = findShore(world, p.x, p.y);
      p.x = sx; p.y = sy; p.vx = 0; p.vy = 0; p._sx = 0; p._sy = 0;
      settlePlayer(p, world);
    }
  }
  if (!Number.isFinite(p.x + p.y + p.vx + p.vy + p._sx + p._sy + p._za + p.vzAir)) {
    p.x = x0; p.y = y0; p.vx = 0; p.vy = 0; p._sx = 0; p._sy = 0; p.vzAir = 0; p.airborne = false; p.z = 0; p._wz = 0;
    p.rot = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    settlePlayer(p, world);
  }
  orthonormalise(p.rot);

  // --- derived
  p.speed = Math.hypot(p.vx, p.vy);
  p.cover = world.coverAt(p.x, p.y);
  const elev = world.heightAt(p.x, p.y);
  const gg = world.gradientAt(p.x, p.y);
  p.slope = Math.hypot(gg.gx, gg.gy);
  if (dt > 0) {
    const raw = (elev - (p._prevElev ?? elev)) / dt;
    p.vz += (raw - p.vz) * (1 - Math.exp(-dt / VZ_TAU));
  }
  p._prevElev = elev;
  p.elevation = elev;
  p.moving = p.speed > MOVING_SPEED;
  if (p.moving) { p.still = 0; p.heading = Math.atan2(p.vy, p.vx); } else p.still += dt;
  const u = Math.hypot(p.vx - p._sx, p.vy - p._sy);
  p.slip = p.airborne || p.sunk || u < 0.08 ? 0 : Math.min(1, u / (2 + 0.25 * p.speed));
  p.sliding = p.slip > 0.35;
  const wx = -p._sy / BALL_RADIUS, wy = p._sx / BALL_RADIUS;
  p.spin.x = wx; p.spin.y = wy; p.spin.rate = Math.hypot(wx, wy, p._wz);

  if (p.cover === COVER.SHALLOW && prevCover !== COVER.SHALLOW && p.speed > 0.8 && !p.airborne
    && !(env.physics && env.physics.ice)) events.push({ type: 'splash' });
}
