// Synthetic worlds and drivers shared by the sim tests.
import { COVER, MAP_SIZE, CELL_METERS, GRID_CELLS } from '../../src/world/codes.js';
import { Game } from '../../src/game/sim.js';
import { Autopilot } from '../../src/game/autopilot.js';
import { groundAt } from '../../src/game/player.js';
import { centre } from '../../src/game/pois.js';

export const DT = 1 / 60;
export const IDLE = Object.freeze({ x: 0, y: 0, hop: false, grip: false });
export const GRIP = Object.freeze({ x: 0, y: 0, hop: false, grip: true });
export const roll = (x, y = 0, extra = {}) => ({ x, y, hop: false, grip: false, ...extra });

/** Synthetic World conforming to the World contract (heights sampled at integer cell coordinates). */
export function makeTestWorld({
  heightFn = () => 100, coverFn = () => COVER.PATH, streamFn = null, pois = [], gate = { x: 240, y: 128, chain: [], name: 'Test gate', side: 'E' },
  spawn = { x: 20, y: 128 }, contourInterval = 10, size = MAP_SIZE, level = null,
} = {}) {
  const height = new Float32Array(size * size);
  const cover = new Uint8Array(size * size);
  const stream = new Uint8Array(size * size);
  let minH = Infinity, maxH = -Infinity;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const h = heightFn(x, y);
    height[y * size + x] = h; cover[y * size + x] = coverFn(x, y);
    if (streamFn) stream[y * size + x] = streamFn(x, y) ? 1 : 0;
    if (h < minH) minH = h; if (h > maxH) maxH = h;
  }
  const clampI = (v) => Math.max(0, Math.min(size - 1, v));
  const w = {
    level, size, cellMeters: CELL_METERS, height, cover, stream, contourInterval, minH, maxH,
    pois: pois.map((p) => ({ ...p, elevation: height[Math.floor(p.y) * size + Math.floor(p.x)] })),
    gate, spawn,
    features: { waterfalls: [], spotHeights: [], labels: [], paths: [] },
    heightAt(x, y) {
      const fx = Math.max(0, Math.min(size - 1, x)), fy = Math.max(0, Math.min(size - 1, y));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = clampI(x0 + 1), y1 = clampI(y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      const a = height[y0 * size + x0], b = height[y0 * size + x1], c = height[y1 * size + x0], d = height[y1 * size + x1];
      return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    },
    gradientAt(x, y) {
      const e = 0.5;
      return {
        gx: (w.heightAt(x + e, y) - w.heightAt(x - e, y)) / (2 * e * CELL_METERS),
        gy: (w.heightAt(x, y + e) - w.heightAt(x, y - e)) / (2 * e * CELL_METERS),
      };
    },
    slopeAt(x, y) { const g = w.gradientAt(x, y); return Math.hypot(g.gx, g.gy); },
    coverAt(x, y) {
      const cx = Math.floor(x), cy = Math.floor(y);
      if (cx < 0 || cy < 0 || cx >= size || cy >= size) return COVER.CRAG;
      return cover[cy * size + cx];
    },
    passable(x, y) { const c = w.coverAt(x, y); return c !== COVER.CRAG && c !== COVER.DEEP; },
  };
  return w;
}

export function mkLevel(id, index, world, extra = {}) {
  return { id, index, name: id, contourInterval: world.contourInterval ?? 10, fieldNotes: ['note A', 'note B', 'note C'], world, ...extra };
}

export function mkGame(worldOpts, levelExtra = {}, n = 2) {
  const levels = [];
  for (let i = 0; i < n; i++) levels.push(mkLevel('L' + i, i, i === 0 ? worldOpts : {}, i === 0 ? levelExtra : {}));
  const game = new Game({ levels, buildWorld: (lv) => makeTestWorld(lv.world) });
  game.loadLevel(0);
  return game;
}

export function run(game, input, seconds, collect) {
  const n = Math.max(1, Math.round(seconds / DT));
  for (let i = 0; i < n; i++) {
    game.step(typeof input === 'function' ? input(game.state, i * DT) : input, DT);
    if (collect) for (const e of game.state.events) collect.push(e);
  }
}

/** Put the stone at (x, y), optionally already rolling at (vx, vy). */
export function teleport(game, x, y, vx = 0, vy = 0) {
  const p = game.player, w = game.world;
  p.x = x; p.y = y; p.vx = vx; p.vy = vy; p._sx = vx; p._sy = vy; p.speed = Math.hypot(vx, vy);
  p._asleep = p.speed === 0;
  p.z = 0; p.vzAir = 0; p.airborne = false; p.airTime = 0; p.sunk = false; p._sink = null; p._skims = 0; p._grace = 0;
  p.elevation = w.heightAt(x, y); p._prevElev = p.elevation; p._za = groundAt(w, x, y); p.vz = 0;
  p.contourIndex = Math.floor(p.elevation / w.contourInterval);
  p.cover = w.coverAt(x, y); p.climb = 0; p.still = 0;
  game._gx = Math.floor(x / GRID_CELLS); game._gy = Math.floor(y / GRID_CELLS);
  for (const st of game.pois.ps) st.reset();          // no half-done gesture survives a jump
  p._contact.clear();
}

export function follow(game, wps, maxSeconds = 60, collect) {
  const ap = new Autopilot(game.world, wps);
  let t = 0;
  while (!ap.done && t < maxSeconds) {
    game.step(ap.input(game.state), DT); t += DT;
    if (collect) for (const e of game.state.events) collect.push(e);
  }
  return ap;
}

export const poiOf = (game, id) => game.world.pois.find((p) => p.id === id);

/** Perform the artefact's gesture on flat ground, cleanly. Needs ~8 clear cells to its west. */
export function wake(game, id, collect) {
  const poi = poiOf(game, id), c = centre(poi);
  if (poi.type === 'cairn') { teleport(game, c.x - 4, c.y, 12, 0); run(game, IDLE, 0.6, collect); }
  else if (poi.type === 'bothy') { teleport(game, c.x - 2, c.y); run(game, GRIP, 2.3, collect); }
  else if (poi.type === 'stone') for (let i = 0; i < 3; i++) { teleport2(game, c.x - 3, c.y, 7, 0); run(game, IDLE, 0.6, collect); }
  else {
    teleport(game, c.x - 4, c.y);
    const ap = new Autopilot(game.world, [{ x: c.x, y: c.y, poiId: id, gesture: poi.gesture || 'orbit' }]);
    for (let t = 0; t < 30 && !ap.done; t += DT) { game.step(ap.input(game.state), DT); if (collect) for (const e of game.state.events) collect.push(e); }
  }
}

/** Like teleport but the gestures under way are kept (for repeated bumps). */
export function teleport2(game, x, y, vx, vy) {
  const keep = game.pois.ps.map((st) => ({ d: st.d, n: st.n, progress: st.progress, primed: st.primed, said: st.said }));
  teleport(game, x, y, vx, vy);
  game.pois.ps.forEach((st, i) => Object.assign(st, keep[i]));
}

/** Bump it too gently: a partial. */
export function fumble(game, id, collect) {
  const c = centre(poiOf(game, id));
  teleport(game, c.x - 2.5, c.y, 5, 0);
  run(game, IDLE, 0.8, collect);
}

export const poiEvents = (evs) => evs.filter((e) => e.type === 'poi');
export const near = (assert, a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} ± ${tol}, got ${a}`);
