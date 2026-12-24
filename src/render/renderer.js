/**
 * CONTOURS renderer. 384x216 framebuffer, integer-scaled, strict 29-colour palette.
 *
 * createRenderer(canvas) -> Renderer
 *   setWorld(world)            bake the OS-style sheet (+ minimap / sheet overview)
 *   draw(state, ui)            ui.screen: 'title'|'select'|'play'|'pause'|'map'|'notes'|'complete'
 *   flashContour(index, t[, dir])  a light runs along contour line `index` from where the stone crossed it
 *   impact(ev) gesture(ev) hop(ev) skim(ev)   feedback for the sim's land / hit / gesture / hop / skim events
 *   ripple(x, y, t, color)     expanding ring from cell (x,y); brightens contour pixels it crosses
 *   pulse(type)                artefact fired: bloom of its icon + ring around the player
 *   resize()                   integer-scale to the window, letterboxed and centred
 *
 * Lifetimes of flashes/ripples are measured on the renderer clock (driven by
 * ui.time || state.t || wall clock), so `t` arguments are accepted but not needed.
 *
 * Seasons: the day tint and darkness follow state.season (when the sim provides it) or seasonOf(level).
 * Hidden valley (look signature 'hiddenValley'): the sheet is baked with it blank; it is drawn in once the stone
 * steps inside (or state.revealed has its key), with a ripple, and the overviews are re-baked.
 */
import { COVER, CELL_PX, SCREEN_W, SCREEN_H, dayPhase, seasonOf } from '../world/codes.js';
import { PAL, PAL_U32 as U, applyTint, tintAt, BAYER8 } from './palette.js';
import { LVL_OFF, bakeMap, bakeOverview, gatePlacement } from './mapbake.js';
import { iconSprite, gateSprite, blit, symbolArt, tickSprite } from './sprites.js';
import { rasterBoulder, rotateMatrix, lightVector, TILE, BASE_R } from './boulder.js';
import { drawPoiObject } from './poiart.js';
import { createGroove } from './groove.js';
import { createTravel, createParticles, paintBeat, paintCycle, paintTear } from './seen.js';
import { lookOf } from './look.js';
import { put } from './pix.js';
import { createFx } from './fx.js';
import { drawText } from './font.js';
import { rect, frame, px, resolveColor, clamp, ditherRect } from './draw.js';
import { drawHud, STRIP_H } from './hud.js';
import { Screens } from './screens.js';

const RIPPLE_DUR = 1.7;
const RIPPLE_MAX = 170;
const PULSE_DUR = 0.9;
const LOOK_AHEAD = 0.34;          // seconds of travel the view leads by
const LOOK_MAX_X = 68, LOOK_MAX_Y = 34;
const ACCENTS = ['lamp', 'magenta', 'ice', 'bolt', 'ice', 'ember', 'flame', 'magenta'];
const COVER_CHIPS = {
  [COVER.MOOR]: [U.woodDark, U.contourIdx, U.wood, U.heather], [COVER.PATH]: [U.contour, U.contourIdx, U.paper2],
  [COVER.BOG]: [U.woodDark, U.ink, U.bog], [COVER.SCREE]: [U.rock, U.ash, U.slate, U.ink], [COVER.CRAG]: [U.rock, U.ash, U.char],
  [COVER.SNOW]: [U.snow, U.frost, U.paleblue], [COVER.WOOD]: [U.woodDark, U.wood, U.contourIdx], [COVER.ROCK]: [U.rock, U.fog, U.slate],
  [COVER.SHALLOW]: [U.snow, U.water, U.waterDeep], [COVER.DEEP]: [U.snow, U.water, U.waterInk],
};
const chipsOf = (c) => COVER_CHIPS[c] || COVER_CHIPS[COVER.MOOR];

const PULSE_COLOR = {
  trig: 'waterInk', cairn: 'contourIdx', lochan: 'waterDeep', waterfall: 'waterInk',
  bothy: 'magenta', stone: 'ink', crag: 'ink', summit: 'magenta',
};

export function createRenderer(canvas) {
  const SW = SCREEN_W, SH = SCREEN_H;
  canvas.width = SW;
  canvas.height = SH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const fbImg = ctx.createImageData(SW, SH);
  const fb = new Uint32Array(fbImg.data.buffer);

  const R = {
    canvas, ctx, SW, SH,
    world: null, baked: null, mini: null, bigMap: null,
    clock: 0, lastNow: null, wall0: null,
    cam: { ready: false, ox: 0, oy: 0, lx: 0, ly: 0, px: 0, py: 0, x: 0, y: 0 },
    ripples: [], pulses: [],
    groove: createGroove(), travel: createTravel(), parts: createParticles(),
    stone: null, poiFx: new Map(), ui: null,
    reduced: typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null,
    screen: null, screenSince: 0, lastState: null, bakeMs: 0,
    flashLut: new Uint32Array(1024),
    fx: createFx(),
    scale: 1,
  };

  R.stone = null;
  // ----------------------------------------------------------- world setup
  function setWorld(world) {
    R.world = world;
    R.baked = null; R.mini = null; R.bigMap = null;
    resetPlay();
    R.fx.setWorld(world);
    if (!world) return;
    R.baked = bakeMap(world);
    R.bakeMs = R.baked.bakeMs;
    R.revealed = new Set();
    R.fx.setSheet(R.baked);
    R.groove.reset(R.baked.W);
    R.travel.reset(R.baked);
    bakeOverviews();
  }
  function bakeOverviews() {
    const world = R.world, revealed = !!(R.baked && R.baked.reveal && R.revealed.has(R.baked.reveal.key));
    R.mini = bakeOverview(world, 48, { contourEvery: (world.contourInterval || 10) * 5, revealed });
    R.bigMap = bakeOverview(world, 188, { contourEvery: (world.contourInterval || 10) * 5, grid: true, revealed });
  }

  // ------------------------------------------------------- hidden valley
  // A sheet with the hiddenValley signature is baked with that valley left blank (baked.reveal holds the truth).
  // It is drawn in for good once the walker enters it (or the sim says so: state.revealed has the key).
  function checkReveal(state) {
    const rv = R.baked && R.baked.reveal;
    if (!rv || R.revealed.has(rv.key)) return;
    const p = state.player;
    const inside = p && (p.x - rv.x) ** 2 + (p.y - rv.y) ** 2 <= (rv.r * 0.8) ** 2;
    const told = state.revealed && (typeof state.revealed.has === 'function' ? state.revealed.has(rv.key) : Array.isArray(state.revealed) && state.revealed.includes(rv.key));
    if (!inside && !told) return;
    R.revealed.add(rv.key);
    const B = R.baked, MW = B.W;
    for (let y = 0; y < rv.h; y++) {
      const o = (rv.y0 + y) * MW + rv.x0, k = y * rv.w;
      B.pixels.set(rv.pixels.subarray(k, k + rv.w), o);
      B.lvl.set(rv.lvl.subarray(k, k + rv.w), o);
      B.lvlKind.set(rv.lvlKind.subarray(k, k + rv.w), o);
    }
    R.fx.setSheet(B);                                            // the sheet changed: forget what was label ink
    bakeOverviews();
    ripple(rv.x, rv.y, 0, 'magenta');
  }

  // ------------------------------------------------------------ feedback fx
  function freshStone() {
    return { rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], px: null, py: null, squashT: -1, shakeT: -1, shakeA: 0, tearT: -1, tearDur: 0.3, gateT: null, ax: 0, ay: 1, dustT: 0, ringT: 0, wasAir: false };
  }
  function resetPlay() {
    R.cam.ready = false; R.ripples.length = 0; R.pulses.length = 0; R.poiFx.clear();
    R.travel.clear(); R.parts.clear(); R.groove.lift(); R.stone = freshStone();
  }
  const reducedMotion = () => !!(R.reduced && R.reduced.matches);
  const playerNow = () => (R.lastState && R.lastState.player) || null;
  const sheetX = (p) => p.x * CELL_PX;

  function flashContour(index, t, dir) {
    const p = playerNow();
    if (!p || !R.baked) return;
    const level = dir != null && dir < 0 ? index + 1 : index;
    R.travel.start(level + LVL_OFF, sheetX(p), p.y * CELL_PX, R.clock);
  }
  function ripple(x, y, t, color) {
    const c = resolveColor(color, 'magenta');
    R.ripples.push({ x: x * CELL_PX, y: y * CELL_PX, t0: R.clock, u32: c.u32 });
    if (R.ripples.length > 6) R.ripples.shift();
  }
  function pulse(type) {
    R.pulses.push({ type, t0: R.clock });
    if (R.pulses.length > 4) R.pulses.shift();
    const p = playerNow();
    if (p) ripple(p.x, p.y, 0, PULSE_COLOR[type] || 'magenta');
  }

  function findPoi(ref) {
    const list = (R.world && R.world.pois) || [];
    if (ref == null) return null;
    if (typeof ref === 'object') return ref;
    return list.find((q) => q.id === ref) || null;
  }
  function nearestPoi(type, p, max = 10) {
    let best = null, bd = max;
    for (const q of (R.world && R.world.pois) || []) {
      if (type && q.type !== type) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  const poiSheet = (q) => [q.x * CELL_PX + CELL_PX / 2, q.y * CELL_PX + CELL_PX / 2];
  function touchPoi(q, kind) {
    if (!q) return;
    let f = R.poiFx.get(q.id);
    if (!f) R.poiFx.set(q.id, (f = { hit: -1e9, ping: -1e9 }));
    f[kind] = R.clock;
  }
  function tear(dur) {
    if (reducedMotion() || R.clock - R.stone.tearT < 0.6) return;     // never back to back
    R.stone.tearT = R.clock; R.stone.tearDur = dur;
  }

  function impact(ev) {
    const p = playerNow();
    if (!p || !ev || !R.stone) return;
    if (ev.type === 'hop') return hop(ev);                      // main routes several events through here
    if (ev.type === 'skim') return skim(ev);
    if (ev.type === 'sink' || ev.type === 'float') {
      for (let k = 0; k < 3; k++) R.parts.ring(sheetX(p), p.y * CELL_PX + 2, 2 + k * 3, 16 + k * 8, 0.8 + k * 0.35, k ? U.waterInk : U.snow, R.clock);
      R.parts.burst(sheetX(p), p.y * CELL_PX + 2, 18, { colors: [U.snow, U.water, U.ice], spread: 34, lift: 50 });
      return;
    }
    const k = clamp(ev.impact != null ? ev.impact : 0.4, 0, 1);
    const X = sheetX(p), Y = p.y * CELL_PX + 3;
    const cover = ev.cover != null ? ev.cover : p.cover;
    const hit = ev.type === 'hit' || !!ev.kind;
    if (!hit) R.stone.squashT = R.clock;
    if (k > 0.2 && !reducedMotion()) { R.stone.shakeT = R.clock; R.stone.shakeA = Math.min(3, k * 3.2); }
    const water = cover === COVER.SHALLOW || cover === COVER.DEEP;
    R.parts.burst(X, Y, Math.round(4 + k * 20), { colors: chipsOf(cover), spread: 20 + k * 40, lift: 25 + k * 45, big: k * 0.4 });
    if (water) R.parts.ring(X, Y, 3, 14 + k * 18, 0.8, U.snow, R.clock);
    else if (k > 0.45) R.parts.ring(X, Y, 5, 12 + k * 14, 0.35, cover === COVER.SNOW ? U.frost : U.contourIdx, R.clock);
    if (!hit) return;
    const q = findPoi(ev.poiId) || (ev.kind && ev.kind !== 'edge' ? nearestPoi(ev.kind, p, 8) : null);
    if (q) {
      touchPoi(q, 'hit');
      const [qx, qy] = poiSheet(q);
      if (q.type === 'cairn') R.parts.burst(qx, qy, 14, { colors: [U.rock, U.ash, U.fog], spread: 55, lift: 60, big: 0.8, dur: 0.9 });
      if (q.type === 'stone') R.parts.burst(qx, qy - 4, 8, { colors: [U.ash, U.snow], spread: 30, lift: 30 });
    }
    if (ev.kind === 'crag') { tear(0.32); R.parts.burst(X, Y - 4, 10, { colors: [U.fog, U.ash, U.char], spread: 45, lift: 40, big: 0.6 }); }
  }

  function gesture(ev) {
    const p = playerNow();
    if (!p || !ev) return;
    const q = findPoi(ev.poi != null ? ev.poi : ev.poiId) || nearestPoi(null, p, 14);
    if (!q) return;
    const kind = ev.kind || (q.gesture || '');
    const [qx, qy] = poiSheet(q);
    touchPoi(q, 'ping');
    if (kind === 'strike') { touchPoi(q, 'hit'); R.parts.burst(qx, qy, 6, { colors: [U.rock, U.ash], spread: 45, lift: 50, big: 0.7 }); }
    else if (kind === 'ring') touchPoi(q, 'hit');
    else if (kind === 'ricochet') { touchPoi(q, 'hit'); tear(0.3); }
    else if (kind === 'fall') R.parts.burst(qx, qy + 4, 18, { colors: [U.snow, U.water, U.ice], spread: 40, lift: 55 });
    else if (kind === 'skim') R.parts.ring(sheetX(p), p.y * CELL_PX, 2, 20, 0.7, U.snow, R.clock);
    else if (kind === 'orbit') R.parts.burst(qx, qy - 8, 4, { colors: [U.flame, U.lamp], spread: 16, lift: 30 });
    else if (kind === 'drop') R.parts.ring(qx, qy, 6, 30, 0.9, U.flame, R.clock);
  }

  function hop() {
    const p = playerNow();
    if (!p) return;
    R.parts.burst(sheetX(p), p.y * CELL_PX + 4, 7, { colors: chipsOf(p.cover), spread: 24, lift: 16, dur: 0.35, big: 0 });
    R.parts.ring(sheetX(p), p.y * CELL_PX + 3, 4, 10, 0.25, U.contourIdx, R.clock, 0.5);
  }

  function skim(ev) {
    const p = playerNow();
    if (!p) return;
    const X = sheetX(p), Y = p.y * CELL_PX + 2, n = (ev && ev.n) || 1;
    R.parts.ring(X, Y, 2, 12 + n * 4, 0.9, U.snow, R.clock);
    R.parts.ring(X, Y, 1, 7 + n * 3, 1.2, U.waterInk, R.clock);
    R.parts.burst(X, Y, 10, { colors: [U.snow, U.water, U.ice], spread: 26, lift: 48 });
  }

  // ----------------------------------------------------------------- clock
  function tick(state, ui) {
    let now;
    if (ui && typeof ui.time === 'number') now = ui.time;
    else if (state && typeof state.t === 'number') now = state.t;
    else {
      const w = typeof performance !== 'undefined' ? performance.now() / 1000 : Date.now() / 1000;
      if (R.wall0 == null) R.wall0 = w;
      now = w - R.wall0;
    }
    if (R.lastNow != null && now < R.lastNow - 0.5) {      // clock restarted (new session / level): drop old effects
      resetPlay();
      R.lastNow = null;
    }
    let dt = R.lastNow == null ? 0 : now - R.lastNow;
    if (!(dt >= 0) || dt > 0.25) dt = dt > 0.25 ? 0.016 : 0;
    R.lastNow = now;
    R.clock = now;
    return dt;
  }

  // ---------------------------------------------------------- play pipeline
  // The view = the stone's own pixel plus a smoothed offset, both rounded separately, so the stone never
  // shivers against the sheet however the two move.
  function updateCamera(state, dt) {
    const p = state.player, mapPx = R.world.size * CELL_PX, c = R.cam;
    const sx = p.x * CELL_PX, sy = p.y * CELL_PX;
    const tx = clamp((p.vx || 0) * CELL_PX * LOOK_AHEAD, -LOOK_MAX_X, LOOK_MAX_X);
    const ty = clamp((p.vy || 0) * CELL_PX * LOOK_AHEAD, -LOOK_MAX_Y, LOOK_MAX_Y);
    if (!c.ready || Math.hypot(sx - c.px, sy - c.py) > 80) { c.lx = tx; c.ly = ty; c.ready = true; }
    else {
      const k = 1 - Math.exp(-Math.max(dt, 0) * 2.6);
      c.lx += (tx - c.lx) * k; c.ly += (ty - c.ly) * k;
    }
    c.px = sx; c.py = sy;
    c.x = clamp(Math.round(sx) - Math.round(SW / 2 - c.lx), 0, mapPx - SW);
    c.y = clamp(Math.round(sy) - Math.round(STRIP_H + (SH - STRIP_H) / 2 - c.ly), 0, mapPx - SH);
  }

  function copyMapRegion(camX, camY) {
    const MW = R.baked.W, src = R.baked.pixels;
    for (let y = 0; y < SH; y++) {
      const so = (camY + y) * MW + camX;
      fb.set(src.subarray(so, so + SW), y * SW);
    }
  }

  function applyRipples(camX, camY) {
    const rp = R.ripples;
    if (!rp.length) return;
    const MW = R.baked.W, lvl = R.baked.lvl;
    for (let i = rp.length - 1; i >= 0; i--) {
      const r = rp[i], age = R.clock - r.t0;
      if (age >= RIPPLE_DUR) { rp.splice(i, 1); continue; }
      if (age < 0) continue;
      const a = age / RIPPLE_DUR;
      const rad = RIPPLE_MAX * (1 - (1 - a) * (1 - a));
      const half = 5.5 * (1 - a * 0.6) + 1;
      const cx = r.x - camX, cy = r.y - camY;
      const x0 = Math.max(0, Math.floor(cx - rad - half)), x1 = Math.min(SW - 1, Math.ceil(cx + rad + half));
      const y0 = Math.max(0, Math.floor(cy - rad - half)), y1 = Math.min(SH - 1, Math.ceil(cy + rad + half));
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy;
        for (let x = x0; x <= x1; x++) {
          const dx = x - cx;
          const d = Math.sqrt(dx * dx + dy * dy);
          const e = Math.abs(d - rad);
          if (e > half) continue;
          const mo = (camY + y) * MW + camX + x;
          if (lvl[mo]) {
            // contour pixel inside the annulus brightens: leading edge white, trailing ring colour
            fb[y * SW + x] = (d > rad - half * 0.35 && a < 0.7) ? U.snow : r.u32;
          } else if (e < 1.2 && ((x + y) & 1) === 0 && a < 0.85) {
            fb[y * SW + x] = r.u32;
          } else if (e < half * 0.7 && a < 0.5 && ((BAYER8[((y + camY) & 7) * 8 + ((x + camX) & 7)] / 64) > 0.78)) {
            fb[y * SW + x] = r.u32;
          }
        }
      }
    }
  }

  // ------------------------------------------------------------- the stone
  const tile = new Uint32Array(TILE * TILE);
  let tileCanvas = null, tileCtx = null, tileImg = null;
  function ensureTile() {
    if (tileCanvas) return;
    tileCanvas = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(TILE, TILE);
    tileCanvas.width = TILE; tileCanvas.height = TILE;
    tileCtx = tileCanvas.getContext('2d');
    tileImg = tileCtx.createImageData(TILE, TILE);
  }

  /** rotation, spin axis and dust from the player state; missing fields are integrated from velocity */
  function updateStone(state, dt, light) {
    const p = state.player, S = R.stone;
    const air = !!p.airborne || (p.z || 0) > 0.12;
    const speed = p.speed || Math.hypot(p.vx || 0, p.vy || 0);
    if (!(p.rot && p.rot.length >= 9) && S.px != null) {
      const dx = p.x - S.px, dy = p.y - S.py, d = Math.hypot(dx, dy);
      if (d > 1e-4 && d < 5) rotateMatrix(S.rot, -dy / d, dx / d, 0, d / (p.radius || 0.55));
    }
    S.px = p.x; S.py = p.y;
    if (p.spin && Math.hypot(p.spin.x || 0, p.spin.y || 0) > 0.5) { S.ax = p.spin.x; S.ay = p.spin.y; }
    else if (speed > 0.5) { S.ax = -(p.vy || 0); S.ay = p.vx || 0; }
    if (S.wasAir && !air && R.clock - S.squashT > 0.3) S.squashT = R.clock;
    S.wasAir = air;
    const X = p.x * CELL_PX, Y = p.y * CELL_PX;
    R.groove.cut(X, Y + 3, p, R.clock, light);
    const water = p.cover === COVER.SHALLOW || p.cover === COVER.DEEP;
    if (!air && water && speed > 0.6 && R.clock - S.ringT > 0.16) { S.ringT = R.clock; R.parts.ring(X, Y + 3, 3, 10 + speed, 0.9, U.snow, R.clock, 0.55); }
    const slip = p.slip != null ? p.slip : p.sliding ? 0.7 : 0;
    if (!air && !water && speed > 3 && R.clock - S.dustT > (slip > 0.35 ? 0.03 : 0.09)) {
      S.dustT = R.clock;
      const vx = p.vx || 0, vy = p.vy || 0, m = Math.hypot(vx, vy) || 1;
      if (slip > 0.35 || speed > 7 || p.cover === COVER.SCREE || p.cover === COVER.SNOW) {
        R.parts.burst(X - (vx / m) * 5, Y + 4 - (vy / m) * 4, slip > 0.35 ? 3 : 1, { colors: chipsOf(p.cover), spread: 10, lift: 14 + speed, dur: 0.35, big: slip * 0.5, dirx: -(vx / m) * 16, diry: -(vy / m) * 10 });
      }
    }
  }

  function stoneLift(p) { return Math.min(52, Math.round((p.z || 0) * CELL_PX * 1.8)); }

  function paintShadow(fb, sx, sy, p, light, night) {
    const z = Math.max(0, p.z || 0);
    const r = BASE_R * Math.max(0.45, 1 - z * 0.11);
    const off = 2 + Math.min(z, 8) * 1.2;
    const cx = sx - light[0] * off * 1.4, cy = sy + 3 - light[1] * off * 0.9 + 1;
    const col = night > 0.45 ? U.ink : U.night;
    const rx = r + 0.8, ry = r * 0.62;
    for (let y = Math.floor(-ry); y <= ry; y++) for (let x = Math.floor(-rx); x <= rx; x++) {
      const d = (x / rx) ** 2 + (y / ry) ** 2;
      if (d > 1) continue;
      const X = Math.round(cx) + x, Y = Math.round(cy) + y;
      if (d < 0.5 && z < 1.5) put(fb, X, Y, col);
      else if (((X + Y) & 1) === 0 || (d < 0.45 && ((X & 1) === 0))) put(fb, X, Y, col);
    }
  }

  const rasterOpts = { rot: null, r: BASE_R, sx: 1, sy: 1, light: null, spinRate: 0, axis: [0, 1], time: 0, rim: 0, halo: 0, ramp: 'gabbro' };
  function drawStone(state, camX, camY, light, night) {
    const p = state.player, S = R.stone;
    ensureTile();
    const z = Math.max(0, p.z || 0);
    const sq = R.clock - S.squashT;
    const squash = sq >= 0 && sq < 0.05 ? 0.2 : sq >= 0.05 && sq < 0.1 ? 0.09 : 0;
    const o = rasterOpts;
    o.rot = p.rot && p.rot.length >= 9 ? p.rot : S.rot;
    o.r = BASE_R * (1 + Math.min(z, 4) * 0.11);
    o.sx = 1 + squash; o.sy = 1 - squash;
    o.light = light;
    o.spinRate = p.spin ? p.spin.rate || 0 : (p.speed || 0) / (p.radius || 0.55);
    o.axis[0] = S.ax; o.axis[1] = S.ay;
    o.time = R.clock;
    o.rim = night > 0.45 ? U.frost : 0;
    o.halo = night > 0.45 ? U.paleblue : U.snow;
    rasterBoulder(tile, o);
    new Uint32Array(tileImg.data.buffer).set(tile);
    tileCtx.putImageData(tileImg, 0, 0);
    const sx = Math.round(p.x * CELL_PX) - camX, sy = Math.round(p.y * CELL_PX) - camY - stoneLift(p) + Math.round(squash * 5);
    ctx.drawImage(tileCanvas, sx - TILE / 2, sy - TILE / 2);
    R.stoneScreen.x = sx; R.stoneScreen.y = sy; R.stoneScreen.r = Math.ceil(o.r) + 1;
  }
  R.stoneScreen = { x: SW / 2, y: SH / 2, r: 8 };

  // ------------------------------------------------------------------ POIs
  const poiOpts = {};
  function poiState(state, poi, p) {
    const res = state.resonance || [];
    for (let i = 0; i < res.length; i++) if (res[i].poiId === poi.id) return 'awake';
    const g = state.gesture;
    if (g && g.poiId === poi.id && (g.primed || g.progress > 0)) return 'primed';
    if (Math.hypot(poi.x - p.x, poi.y - p.y) < 9) return 'primed';
    return 'idle';
  }
  function paintPois(state, camX, camY, night, beat) {
    const p = state.player, lv = R.world.level || {};
    const look = lookOf(lv);
    const snow = lv.id === 'cairngorm' || lv.id === 'cuillin' || (look.present && (look.paper === 'snow' || look.paper === 'frost'));
    const moss = lv.id === 'corryvreckan' || lv.id === 'lyon' || lv.id === 'coe';
    const halo = night > 0.45 ? 0 : (U[look.print.base] || U.paper);
    const list = R.world.pois || [];
    const g = state.gesture;
    for (let i = 0; i < list.length; i++) {
      const poi = list[i];
      const x = Math.round(poi.x * CELL_PX + CELL_PX / 2) - camX, y = Math.round(poi.y * CELL_PX + CELL_PX / 2) - camY;
      if (x < -40 || y < -40 || x > SW + 40 || y > SH + 40) continue;
      const f = R.poiFx.get(poi.id);
      const mine = g && g.poiId === poi.id;
      poiOpts.state = poiState(state, poi, p);
      poiOpts.beat = beat; poiOpts.t = R.clock; poiOpts.night = night > 0.45;
      poiOpts.progress = mine ? g.progress || 0 : 0;
      poiOpts.gauge = !!(mine && g.progress > 0 && (g.kind === 'orbit' || g.kind === 'ring' || g.kind === 'bide' || g.kind === 'skim' || g.kind === 'drop' || poi.type === 'trig'));
      poiOpts.hitAge = f ? R.clock - f.hit : -1;
      if (poiOpts.hitAge > 10) poiOpts.hitAge = -1;
      poiOpts.accent = ACCENTS[lv.index] || 'magenta';
      poiOpts.snow = snow; poiOpts.moss = moss; poiOpts.halo = halo; poiOpts.variant = i;
      drawPoiObject(fb, poi.type, x, y, poiOpts);
    }
  }

  /** OS-sheet markers over the objects: what has been found and what is known; the gate */
  function drawMarkLayer(state, camX, camY) {
    const w = R.world;
    // what the player knows: a tick beside woken places, '?' beside heard-but-unwoken ones
    const know = state.knowledge;
    if (know) {
      for (const poi of w.pois || []) {
        const k = know[poi.id];
        if (!k || (!k.woken && !(k.heard > 0))) continue;
        const x = Math.round(poi.x * CELL_PX + CELL_PX / 2 - camX), y = Math.round(poi.y * CELL_PX + CELL_PX / 2 - camY);
        if (x < -20 || y < -20 || x > SW + 20 || y > SH + 20) continue;
        const mx = x + 11, my = y - 18;
        rect(ctx, mx - 2, my - 2, 9, 9, PAL.paper);
        frame(ctx, mx - 2, my - 2, 9, 9, k.woken ? PAL.magenta : PAL.rock);
        if (k.woken) ctx.drawImage(tickSprite(PAL.ink), mx, my);
        else drawText(ctx, '?', mx + 1, my - 1, PAL.ink, { font: 'small' });
      }
    }
    // gate: open glow
    const gp = gatePlacement(w);
    if (gp) {
      const gx = gp.x - camX, gy = gp.y - camY;
      if (gx > -30 && gy > -30 && gx < SW + 30 && gy < SH + 30) {
        if (state.gateOpen) {
          blit(ctx, gateSprite(true), gx - 1, gy - 1);
          const t = R.clock;
          for (let i = 0; i < 18; i++) {
            const ang = i / 18 * Math.PI * 2 + t * 0.9;
            const rr = 9 + Math.sin(t * 3 + i) * 2;
            px(ctx, Math.round(gx + gp.w / 2 + Math.cos(ang) * rr * 1.2), Math.round(gy + gp.h / 2 + Math.sin(ang) * rr), i % 2 ? PAL.flame : PAL.ember);
          }
          // light shaft rising into the map from the arch (dithered, drifting)
          const side = w.gate && w.gate.side;
          const vx = side === 'E' ? -1 : side === 'W' ? 1 : 0, vy = side === 'N' ? 1 : side === 'S' || !side ? -1 : 0;
          const cx0 = gx + gp.w / 2, cy0 = gy + gp.h / 2;
          for (let k = 2; k < 46; k++) {
            const dens = 1 - k / 46;
            for (let d = -5; d <= 5; d++) {
              const f = dens * (1 - Math.abs(d) / 6.5);
              if (f <= 0) continue;
              const th = (BAYER8[(((k + Math.floor(t * 18)) & 7) << 3) | ((d + 8) & 7)] + 0.5) / 64;
              if (th < f * 1.0) {
                const X = Math.round(cx0 + (vx ? vx * k : d)), Y = Math.round(cy0 + (vy ? vy * k : d));
                px(ctx, X, Y, th < f * 0.28 ? PAL.flame : PAL.ember);
              }
            }
          }
        } else if ((state.chainProgress || []).some((c) => c.resonating)) {
          const on = Math.floor(R.clock * 2) % 2 === 0;
          if (on) { px(ctx, gx - 2, gy + 2, PAL.magenta); px(ctx, gx + gp.w + 1, gy + 2, PAL.magenta); }
        }
      }
    }
    // artefact pulse blooms rising above the stone
    for (let i = R.pulses.length - 1; i >= 0; i--) {
      const pl = R.pulses[i], a = (R.clock - pl.t0) / PULSE_DUR;
      if (a >= 1) { R.pulses.splice(i, 1); continue; }
      if (a < 0) continue;
      const x = R.stoneScreen.x - 4, y = Math.round(R.stoneScreen.y - 20 - a * 12);
      if (a < 0.8 || Math.floor(a * 20) % 2 === 0) ctx.drawImage(iconSprite(pl.type, true), x, y);
    }
  }

  const scratch = new Uint32Array(SW);
  function renderWorldLayer(state, ui, dt, dim) {
    if (state.world && state.world !== R.world) setWorld(state.world);
    if (!R.baked) { rect(ctx, 0, 0, SW, SH, PAL.night); return false; }
    if (!dim) checkReveal(state);
    updateCamera(state, dt);
    const FX = R.fx, S = R.stone;
    const mapPx = R.world.size * CELL_PX;
    let camX = R.cam.x, camY = R.cam.y;
    if (!dim) {                                                  // weather and impacts shake the sheet (visual only)
      FX.update(state, R.clock, dt);
      let shx = FX.shake.x, shy = FX.shake.y;
      const sa = R.clock - S.shakeT;
      if (sa >= 0 && sa < 0.22 && !reducedMotion()) {
        const amp = S.shakeA * (1 - sa / 0.22);
        const step = Math.floor(sa * 30);
        shx += Math.round((step & 1 ? -1 : 1) * amp * 0.6); shy += Math.round((step & 2 ? -1 : 1) * amp);
      }
      camX = clamp(camX + shx, 0, mapPx - SW);
      camY = clamp(camY + shy, 0, mapPx - SH);
    }
    const pl = state.player || { x: 0, y: 0 };
    const lv = state.world && state.world.level;
    const look = lookOf(lv || R.world.level);
    const light = lightVector(look.light.az, look.light.el);
    if (!dim && state.player) updateStone(state, dt, light);
    const ppx = Math.round(pl.x * CELL_PX) - camX, ppy = Math.round(pl.y * CELL_PX) - camY;
    copyMapRegion(camX, camY);
    const tod = state.timeOfDay != null ? state.timeOfDay : 0.3;
    const season = state.season ? seasonOf(state.season) : seasonOf(lv);
    const tint = tintAt(tod, lv && lv.palette && lv.palette.tint, season);
    const beat = ui.clock && Number.isFinite(ui.clock.beat) ? ui.clock.beat : R.clock * 1.6;
    let night = 0;
    if (dim) {
      applyTint(fb, SW, SH, { night: dim, warm: 0, wash: [] }, camX, camY);
      night = 1;
    } else {
      // the stone carries its own pool of light
      const pre = FX.prepare(fb, camX, camY, tint, tod, R.clock, ppx, ppy, R.baked.lvl, R.baked.W);
      applyTint(fb, SW, SH, pre.tint, camX, camY, 0, SH, pre.lightMap);
      FX.paintGround(fb, camX, camY, R.clock, R.baked.lvl, R.baked.W);   // mist, banks, cloud shadow, lamp dither, glints, stars
      night = FX.night;
    }
    R.night = night;
    // ---- sound made visible: after the tint so it stays bright at night
    if (!dim) {
      if (state.gateOpen) {
        if (S.gateT == null) S.gateT = R.clock;
        paintCycle(fb, camX, camY, R.baked, R.clock, R.clock - S.gateT, ppx, ppy, night, reducedMotion());
      } else S.gateT = null;
      if (ui.clock) paintBeat(fb, camX, camY, R.baked, beat, ppx, ppy, night);
    }
    R.groove.paint(fb, camX, camY, night);
    if (!dim) {
      R.groove.paintHot(fb, camX, camY, R.clock);
      R.travel.paint(fb, camX, camY, R.clock, night);
    }
    applyRipples(camX, camY);
    if (state.player) paintPois(state, camX, camY, dim ? 1 : night, beat);
    if (!dim) {
      if (state.player) paintShadow(fb, ppx, ppy, state.player, light, night);
      R.parts.paint(fb, camX, camY, R.clock, dt);
      FX.paintAir(fb, camX, camY, R.clock, R.baked.lvl, R.baked.W);   // smoke, rain/snow, lightning: over the map, under the HUD
      const ta = (R.clock - S.tearT) / S.tearDur;
      if (ta >= 0 && ta < 1) paintTear(fb, ta, R.baked.W, R.clock, scratch);
    }
    ctx.putImageData(fbImg, 0, 0);
    drawMarkLayer(state, camX, camY);
    if (state.player) drawStone(state, camX, camY, light, night);
    R.cam.drawX = camX; R.cam.drawY = camY;
    return true;
  }

  // ------------------------------------------------------------------ draw
  function draw(state, ui) {
    ui = ui || {};
    const screen = ui.screen || 'play';
    const dt = tick(state, ui);
    R.ui = ui;
    if (screen !== R.screen) { R.screen = screen; R.screenSince = R.clock; }
    ctx.imageSmoothingEnabled = false;
    if (state) R.lastState = state;
    const env = { R, ctx, state, ui, dt, t: R.clock, since: R.clock - R.screenSince, SW, SH };
    switch (screen) {
      case 'title': Screens.title(env); break;
      case 'select': Screens.select(env); break;
      case 'play':
        if (state && renderWorldLayer(state, ui, dt, 0)) drawHud(ctx, state, ui, R);
        else rect(ctx, 0, 0, SW, SH, PAL.night);
        break;
      case 'pause':
        if (state && renderWorldLayer(state, ui, dt, 0.97)) { drawHud(ctx, state, { ...ui, message: null }, R); }
        else rect(ctx, 0, 0, SW, SH, PAL.night);
        Screens.pause(env);
        break;
      case 'map': Screens.map(env); break;
      case 'notes': Screens.notes(env); break;                  // field notes: a plain dark page, one note at a time
      case 'complete':
        if (state && renderWorldLayer(state, ui, dt, 0.8)) { drawHud(ctx, state, { ...ui, message: null }, R); } else rect(ctx, 0, 0, SW, SH, PAL.night);
        Screens.complete(env);
        break;
      default:
        rect(ctx, 0, 0, SW, SH, PAL.night);
        drawText(ctx, 'UNKNOWN SCREEN ' + screen, 8, 8, PAL.snow, {});
    }
  }

  // ---------------------------------------------------------------- resize
  function resize() {
    if (typeof window === 'undefined') return;
    const dpr = window.devicePixelRatio || 1;
    const devScale = Math.max(1, Math.floor(Math.min((window.innerWidth * dpr) / SW, (window.innerHeight * dpr) / SH)));
    const cssW = (SW * devScale) / dpr, cssH = (SH * devScale) / dpr;
    const st = canvas.style;
    st.width = cssW + 'px';
    st.height = cssH + 'px';
    st.imageRendering = 'pixelated';
    st.position = 'absolute';
    st.left = Math.floor((window.innerWidth - cssW) / 2) + 'px';
    st.top = Math.floor((window.innerHeight - cssH) / 2) + 'px';
    R.scale = devScale;
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', resize);
    resize();
  }

  const renderer = { setWorld, draw, flashContour, ripple, pulse, impact, gesture, hop, skim, resize, _R: R, get scale() { return R.scale; }, fx: R.fx, onLightning: (cb) => R.fx.onLightning(cb) };
  R.stone = freshStone();
  return renderer;
}
