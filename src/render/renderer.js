/**
 * CONTOURS renderer. 384x216 framebuffer, integer-scaled, strict 29-colour palette.
 *
 * createRenderer(canvas) -> Renderer
 *   setWorld(world)            bake the OS-style sheet (+ minimap / sheet overview)
 *   prepareWorld(world)        the same work in slices: job.step(budgetMs) -> true when done, job.progress; then setWorld(world)
 *   draw(state, ui)            ui.screen: 'title'|'select'|'unfold'|'play'|'pause'|'map'|'notes'|'record'|'complete'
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
import { COVER, CELL_PX, GRID_CELLS, SCREEN_W, SCREEN_H, seasonOf } from '../world/codes.js';
import { PAL, PAL_U32 as U, tintAt, BAYER8, PAL_NAMES } from './palette.js';
import { buildSheetSteps, palettesFor, createBlitter, bankThreshold, paintCollar, paintLabels, ROLE } from './sheet.js';
import { createLasting } from './lasting.js';
import { paintLamp, lampTables, paintEarLamp } from './lamp.js';
import { albumPos } from './album.js';
import { LEVELS } from '../world/levels/index.js';
import { createRecordScreen } from './recordscreen.js';
import { thumbSheet, SIDE } from './playback.js';
import { createUnfold } from './unfold.js';
import { drain } from './slice.js';
import { LVL_OFF, bakeMapSteps, bakeOverview, gatePlacement } from './mapbake.js';
import { iconSprite, gateSprite, blit, symbolArt } from './sprites.js';
import { rasterBoulder, rotateMatrix, lightVector, TILE, BASE_R } from './boulder.js';
import { drawPoiObject } from './poiart.js';
import { createGroove } from './groove.js';
import { createTravel, createParticles, paintBeat, paintCycle, paintTear, paintOpening } from './seen.js';
import { lookOf } from './look.js';
import { put } from './pix.js';
import { createFx } from './fx.js';
import { drawText } from './font.js';
import { createStructures, nameAnchor } from './structures.js';
import { createKeep, paintFaces } from './near.js';
import { createWakes } from './wake.js';
import { createPlates, cutLut } from './plates.js';
import { dress, wear } from './skin.js';
import { createPrint, createDrift, ruleOf } from './glens.js';
import { rect, frame, px, resolveColor, clamp, ditherRect } from './draw.js';
import { drawHud, STRIP_H } from './hud.js';
import { Screens } from './screens.js';

const RIPPLE_DUR = 1.7;
const RIPPLE_MAX = 170;
const PULSE_DUR = 0.9;
const LOOK_AHEAD = 0.34;          // seconds of travel the view leads by
const LOOK_MAX_X = 68, LOOK_MAX_Y = 34;
const MARGIN = 72;                // how far past the neatline the view may look (the printed collar)
const SWEEP_S = 2.6;              // a change of light crosses the sheet like a shadow
const ACCENTS = { corryvreckan: 'lamp', cruachan: 'magenta', lyon: 'ice', rannoch: 'bolt', cairngorm: 'ice', coe: 'ember', cuillin: 'flame', nevis: 'magenta' };
const COVER_CHIPS = {
  [COVER.MOOR]: [U.woodDark, U.contourIdx, U.wood, U.heather], [COVER.PATH]: [U.contour, U.contourIdx, U.paper2],
  [COVER.BOG]: [U.woodDark, U.ink, U.bog], [COVER.SCREE]: [U.rock, U.ash, U.slate, U.ink], [COVER.CRAG]: [U.rock, U.ash, U.char],
  [COVER.SNOW]: [U.snow, U.frost, U.paleblue], [COVER.WOOD]: [U.woodDark, U.wood, U.contourIdx], [COVER.ROCK]: [U.rock, U.fog, U.slate],
  [COVER.SHALLOW]: [U.snow, U.water, U.waterDeep], [COVER.DEEP]: [U.snow, U.water, U.waterInk],
};
const chipsOf = (c) => COVER_CHIPS[c] || COVER_CHIPS[COVER.MOOR];

export function createRenderer(canvas) {
  const SW = SCREEN_W, SH = SCREEN_H;
  canvas.width = SW;
  canvas.height = SH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  dress(ctx);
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
    sheet: null, pal: null, blit: createBlitter(), lasting: createLasting(), light: { phase: null, prev: null, t0: -1e9 }, records: null,
    scale: 1,
  };

  R.stone = null;
  // ----------------------------------------------------------- world setup
  /**
   * Everything a world needs printed, without touching what is on screen. A generator: setWorld drains it,
   * prepareWorld steps it. Yields numbers (0..1) at stage boundaries.
   */
  function* sheetSteps(world) {
    yield 0.01;
    yield* R.fx.prepareWorldSteps(world);
    yield 0.08;
    const inner = bakeMapSteps(world);
    let r;
    while (!(r = inner.next()).done) yield r.value === undefined ? undefined : 0.08 + r.value * 0.76;
    const baked = r.value;
    yield 0.85;
    const sheet = yield* buildSheetSteps(baked, world);
    yield 0.94;
    const pal = palettesFor(world.level && world.level.id);
    const overviews = yield* overviewSteps(world, pal, false);
    yield 0.98;
    const thumb = thumbSheet(world, SIDE);             // for the record, so its first frame is quick
    return { world, baked, sheet, pal, thumb, ...overviews };
  }

  let pending = null;            // the latest prepareWorld job
  /**
   * Sliced bake for a level that is about to be entered. step(budgetMs) does about that much work and returns true
   * once ready; progress goes 0..1. Then setWorld(the same world object) adopts it. Only the latest job is kept.
   */
  function prepareWorld(world) {
    if (pending && pending.world === world) return pending;
    const gen = sheetSteps(world);
    let out = null, next = 0.01;
    const job = {
      world, progress: 0, done: false,
      step(budgetMs = 8) {
        const t0 = performance.now();
        while (!job.done) {
          const r = gen.next();
          if (r.done) { out = r.value; job.done = true; job.progress = 1; break; }
          if (r.value !== undefined) next = r.value;
          job.progress = Math.max(job.progress, job.progress + (next - job.progress) * (r.value !== undefined ? 1 : 0.08));
          if (performance.now() - t0 >= budgetMs) break;
        }
        return job.done;
      },
      take() { job.step(Infinity); return out; },
    };
    pending = job;
    return job;
  }

  function setWorld(world) {
    const ready = world && pending && pending.world === world ? pending.take() : null;
    pending = null;
    const made = world ? ready || drain(sheetSteps(world)) : null;
    R.world = world;
    R.baked = null; R.mini = null; R.bigMap = null;
    resetPlay();
    R.fx.setWorld(world);
    if (!world) return;
    R.baked = made.baked;
    R.bakeMs = R.baked.bakeMs;
    R.revealed = new Set();
    R.fx.setSheet(R.baked);
    R.fx.noVeil = true;
    R.sheet = made.sheet;
    R.pal = made.pal;
    R.thumb = made.thumb;
    R.mini = made.mini; R.bigMap = made.bigMap;
    lampCache.clear();
    R.lasting.clear(); R.light.phase = null;
    if (R.records) R.records.warm(world.level);
    R.groove.reset(R.baked.W);
    R.travel.reset(R.baked);
  }
  /** the world with every built place's footing turned back to open ground, borrowed from just outside it */
  function unbuilt(world) {
    const N = world.size, cover = world.cover.slice();
    for (const st of world.structures || []) {
      const rad = Math.ceil(st.r * 1.5 + 4);
      for (let y = Math.max(0, Math.floor(st.y - rad)); y <= Math.min(N - 1, st.y + rad); y++) for (let x = Math.max(0, Math.floor(st.x - rad)); x <= Math.min(N - 1, st.x + rad); x++) {
        const dx = x - st.x, dy = y - st.y, d = Math.hypot(dx, dy);
        if (d > rad) continue;
        const k = (2 * rad - d + 1) / (d || 1);
        const mx = Math.max(0, Math.min(N - 1, Math.round(st.x + (d ? dx * k : 2 * rad)))), my = Math.max(0, Math.min(N - 1, Math.round(st.y + dy * k)));
        cover[y * N + x] = world.cover[my * N + mx];
      }
    }
    return { ...world, cover };
  }

  function* overviewSteps(world, pal, revealed) {
    const contourEvery = (world.contourInterval || 10) * 5;
    const shown = world.level && world.level.rule === 'ear' ? unbuilt(world) : world;
    const mini = bakeOverview(shown, 48, { contourEvery, revealed });
    yield;
    const bigMap = bakeOverview(shown, 188, { contourEvery, grid: true, revealed });
    yield;
    reprint(mini, world, pal);
    yield;
    reprint(bigMap, world, pal);
    return { mini, bigMap };
  }
  function bakeOverviews() {
    const revealed = !!(R.baked && R.baked.reveal && R.revealed.has(R.baked.reveal.key));
    const o = drain(overviewSteps(R.world, R.pal, revealed));
    R.mini = o.mini; R.bigMap = o.bigMap;
  }
  function reprint(cv, world, pal) {
    const g = cv.getContext('2d'), img = g.getImageData(0, 0, cv.width, cv.height), u = new Uint32Array(img.data.buffer);
    const pr = lookOf(world.level).print, day = world.level && world.level.rule === 'ear' ? pal.night : pal.day;      // the moor is only ever seen by night
    const map = new Map();
    for (const [name, v] of Object.entries(U)) map.set(v, day[Object.keys(PAL).indexOf(name)]);
    map.set(U[pr.rock], day[ROLE.ROCK]); map.set(U[pr.shade], day[ROLE.SHADE]); map.set(U[pr.base], day[ROLE.BASE]);
    for (let i = 0; i < u.length; i++) { const v = map.get(u[i]); if (v !== undefined) u[i] = v; }
    g.putImageData(img, 0, 0);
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
      if (B.under) B.under.set(rv.pixels.subarray(k, k + rv.w), o);
    }
    R.sheet = drain(buildSheetSteps(B, R.world));
    R.fx.setSheet(B);                                            // the sheet changed: forget what was label ink
    bakeOverviews();
    ripple(rv.x, rv.y, 0, 'magenta');
  }

  // ------------------------------------------------------------ feedback fx
  function freshStone() {
    return { rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], px: null, py: null, squashT: -1, shakeT: -1, shakeA: 0, tearT: -1, tearDur: 0.3, gateT: null, openFrom: null, ax: 0, ay: 1, dustT: 0, ringT: 0, wasAir: false };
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
    // a woken place no longer throws a ring: it changes the sheet instead (lasting.js)
    if (color === 'magenta' && R.world && (R.world.pois || []).some((q) => Math.abs(q.x + 0.5 - x) < 1 && Math.abs(q.y + 0.5 - y) < 1)) return;
    const c = resolveColor(color, 'magenta');
    R.ripples.push({ x: x * CELL_PX, y: y * CELL_PX, t0: R.clock, u32: c.u32 });
    if (R.ripples.length > 6) R.ripples.shift();
  }
  function pulse(type) {
    R.pulses.push({ type, t0: R.clock });
    if (R.pulses.length > 4) R.pulses.shift();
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
    const sp = Math.hypot(p.vx || 0, p.vy || 0), fast = clamp((sp - 9) / 8, 0, 1);
    const la = LOOK_AHEAD + 0.14 * fast, mx = LOOK_MAX_X + 30 * fast, my = LOOK_MAX_Y + 16 * fast;
    let tx = clamp((p.vx || 0) * CELL_PX * la, -mx, mx);
    let ty = clamp((p.vy || 0) * CELL_PX * la, -my, my);
    // the open gate draws the eye: frame stone and arch together as they close
    const gp = state.gateOpen ? gatePlacement(R.world) : null;
    if (gp) {
      const dx = gp.x + gp.w / 2 - sx, dy = gp.y + gp.h / 2 - sy, d = Math.hypot(dx, dy);
      const w = clamp((230 - d) / 110, 0, 1);
      tx += (clamp(dx * 0.7, -150, 150) - tx) * w; ty += (clamp(dy * 0.7, -72, 72) - ty) * w;
    }
    if (!c.ready || Math.hypot(sx - c.px, sy - c.py) > 80) { c.lx = tx; c.ly = ty; c.ready = true; }
    else {
      const k = 1 - Math.exp(-Math.max(dt, 0) * 2.6);
      c.lx += (tx - c.lx) * k; c.ly += (ty - c.ly) * k;
    }
    c.px = sx; c.py = sy;
    c.x = clamp(Math.round(sx) - Math.round(SW / 2 - c.lx), -MARGIN, mapPx - SW + MARGIN);
    c.y = clamp(Math.round(sy) - Math.round(STRIP_H + (SH - STRIP_H) / 2 - c.ly), -MARGIN, mapPx - SH + MARGIN);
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

  // ------------------------------------------------------- what is awake
  const awakeList = [];
  function awakeOf(state) {
    if (Array.isArray(state.awake)) return state.awake;
    awakeList.length = 0;
    for (const r of state.resonance || []) awakeList.push(r);
    const know = state.knowledge;
    if (know) for (const id in know) if (know[id] && know[id].woken && !awakeList.some((a) => a.poiId === id)) awakeList.push({ poiId: id });
    return awakeList;
  }
  const isAwake = (state, id) => { const l = awakeOf(state); for (let i = 0; i < l.length; i++) if (l[i].poiId === id) return true; return false; };

  /** three chevrons running away downhill: which way the land wants to take you */
  function paintSlope(sx, sy, p) {
    const w = R.world, N = w.size, h = w.height;
    const x = clamp(Math.round(p.x), 3, N - 4), y = clamp(Math.round(p.y), 3, N - 4);
    const gx = (h[y * N + x + 3] - h[y * N + x - 3]) / 6, gy = (h[(y + 3) * N + x] - h[(y - 3) * N + x]) / 6;
    const m = Math.hypot(gx, gy);
    if (!(m > 2.2)) return;
    const dx = -gx / m, dy = -gy / m, n = m > 9 ? 3 : m > 4.5 ? 2 : 1, ph = Math.floor(R.clock * 6) % 3;
    for (let k = 0; k < n; k++) {
      const d = 13 + k * 5, cx = sx + dx * d, cy = sy + 2 + dy * d, hot = k === ph % n;
      for (let pass = 0; pass < 2; pass++) for (let s = -3; s <= 3; s++) {
        const a = Math.abs(s);
        const X = Math.round(cx - dy * s - dx * a * 0.8), Y = Math.round(cy + dx * s - dy * a * 0.8);
        if (pass === 0) { put(fb, X, Y + 1, U.ink); put(fb, X + 1, Y, U.ink); } else put(fb, X, Y, hot ? U.flame : U.snow);
      }
    }
  }

  /** which side to come from: chevrons marching from the stone's side in toward the place, clear of the contact point */
  function paintApproach(state, camX, camY) {
    const g = state.gesture, p = state.player;
    if (!g || isAwake(state, g.poiId)) return;
    const q = findPoi(g.poiId);
    if (!q) return;
    const x = q.x * CELL_PX + 2 - camX, y = q.y * CELL_PX + 2 - camY;
    let dx = p.x * CELL_PX - camX - x, dy = p.y * CELL_PX - camY - y;
    const d = Math.hypot(dx, dy);
    if (d < 38 || d > 150) return;
    dx /= d; dy /= d;
    const ph = Math.floor(R.clock * 7) % 3;
    for (let k = 0; k < 3; k++) {
      const r = 19 + k * 6, cx = x + dx * r, cy = y - 4 + dy * r;
      for (let pass = 0; pass < 2; pass++) for (let s = -2; s <= 2; s++) {
        const a = Math.abs(s);
        const X = Math.round(cx - dy * s + dx * a * 0.9), Y = Math.round(cy + dx * s + dy * a * 0.9);
        if (pass === 0) { put(fb, X, Y + 1, U.ink); put(fb, X + 1, Y, U.ink); } else put(fb, X, Y, 2 - k === ph ? U.snow : U.magenta);
      }
    }
  }

  /** at a lick the contour lines smear out behind the eye */
  function paintStreaks(camX, camY, p, lut) {
    const sp = Math.hypot(p.vx || 0, p.vy || 0);
    if (sp < 12 || reducedMotion()) return;
    const L = Math.min(9, Math.round(sp - 10)), ux = -(p.vx || 0) / sp, uy = -(p.vy || 0) / sp;
    const lvl = R.baked.lvl, kind = R.baked.lvlKind, W = R.baked.W, col = lut[ROLE.LINE];
    const scroll = Math.floor(R.clock * 9);
    for (let y = STRIP_H; y < SH; y += 2) {
      const wy = camY + y;
      if (wy < 0 || wy >= W) continue;
      for (let x = (y >> 1) & 1; x < SW; x += 2) {
        const wx = camX + x;
        if (wx < 0 || wx >= W || !lvl[wy * W + wx] || kind[wy * W + wx] !== 2) continue;
        if ((((wx >> 2) * 7 + (wy >> 2) * 13 + scroll) % 23) !== 0) continue;
        const d = Math.hypot(x - SW / 2, y - SH / 2);
        if (d < 70) continue;                      // never smear what the stone is about to meet
        for (let s = 1; s <= L; s++) put(fb, Math.round(x + ux * s), Math.round(y + uy * s), col);
      }
    }
  }

  // ------------------------------------------------------------- the stone
  const tile = new Uint32Array(TILE * TILE);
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
    const sx = Math.round(p.x * CELL_PX) - camX, sy = Math.round(p.y * CELL_PX) - camY - stoneLift(p) + Math.round(squash * 5);
    const q = Math.ceil(o.r) + 4, q0 = (o.r + 1.6) ** 2, q1 = (o.r + 3) ** 2;            // always the same hard edge: ink, then light
    for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) {
      const e = x * x + y * y, X = sx + x, Y = sy + y; if (e > q1 || X < 0 || Y < 0 || X >= SW || Y >= SH) continue;
      fb[Y * SW + X] = e > q0 ? U.snow : U.ink;
    }
    for (let y = 0, i = 0; y < TILE; y++) {                        // into the frame, so walls and roofs can cover it
      const Y = sy - TILE / 2 + y;
      for (let x = 0; x < TILE; x++, i++) { const X = sx - TILE / 2 + x; if (tile[i] >>> 24 && X >= 0 && Y >= 0 && X < SW && Y < SH) fb[Y * SW + X] = tile[i]; }
    }
    R.stoneScreen.x = sx; R.stoneScreen.y = sy; R.stoneScreen.r = Math.ceil(o.r) + 1;
  }
  R.stoneScreen = { x: SW / 2, y: SH / 2, r: 8 };

  // ------------------------------------------------------------------ POIs
  const poiOpts = {};
  function poiState(state, poi, p) {
    if (isAwake(state, poi.id)) return 'awake';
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
      if (x < -40 || y < -40 || x > SW + 40 || y > SH + 40 || structured(poi.id)) continue;
      const f = R.poiFx.get(poi.id);
      const mine = g && g.poiId === poi.id;
      poiOpts.state = poiState(state, poi, p);
      poiOpts.beat = beat; poiOpts.t = R.clock; poiOpts.night = night > 0.45;
      poiOpts.progress = mine ? g.progress || 0 : 0;
      poiOpts.gauge = !!(mine && g.progress > 0 && (g.kind === 'orbit' || g.kind === 'ring' || g.kind === 'bide' || g.kind === 'skim' || g.kind === 'drop' || poi.type === 'trig'));
      poiOpts.hitAge = f ? R.clock - f.hit : -1;
      if (poiOpts.hitAge > 10) poiOpts.hitAge = -1;
      poiOpts.accent = ACCENTS[lv.id] || 'magenta';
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
        if (!k || k.woken || !(k.heard > 0) || structured(poi.id)) continue;              // woken places speak for themselves
        const x = Math.round(poi.x * CELL_PX + CELL_PX / 2 - camX), y = Math.round(poi.y * CELL_PX + CELL_PX / 2 - camY);
        if (x < -20 || y < -20 || x > SW + 20 || y > SH + 20) continue;
        const mx = x + 11, my = y - 18;
        rect(ctx, mx - 2, my - 2, 9, 9, PAL.paper);
        frame(ctx, mx - 2, my - 2, 9, 9, PAL.rock);
        drawText(ctx, '?', mx + 1, my - 1, PAL.ink, { font: 'small' });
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
  const blitOpts = { lut: null, lutB: null, veil: null, veilB: null, sweep: -1, bankT: 256, drift: 0, pool: null, bareR: 0 };
  const pool = { x: 0, y: 0, r: 0, lut: null };

  const lamp = { world: null, camX: 0, camY: 0, x: 0, y: 0, r: 33, t: 0, tables: null };
  const lampCache = new Map();
  function lampsFor(lut, phase) {
    let l = lampCache.get(lut);
    if (!l) lampCache.set(lut, (l = { night: lampTables(lut, true), day: lampTables(lut, false) }));
    l.dark = phase === 'night';
    return l;
  }

  /** is the print's ground dark enough that the fire should burn light on it? */
  const darkGround = (lut) => { const c = lut[ROLE.BASE]; return 0.2126 * (c & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * ((c >>> 16) & 255) < 170; };
  /** the shut gate holding the stone off: a humming dotted ring at the cushion's edge, fuller the louder it hums */
  function paintCushion(camX, camY, hum, dark) {
    const cx = R.world.gate.x * CELL_PX + CELL_PX / 2 - camX, cy = R.world.gate.y * CELL_PX + CELL_PX / 2 - camY;
    const rad = 4.5 * CELL_PX, turn = reducedMotion() ? 0 : R.clock * 1.7, col = dark ? U.snow : U.magenta;
    const dots = 12 + Math.round(36 * Math.min(1, hum));
    for (let i = 0; i < dots; i++) {
      const a = turn + (i / dots) * Math.PI * 2, x = Math.round(cx + Math.cos(a) * rad), y = Math.round(cy + Math.sin(a) * rad);
      if (x < 0 || y < 0 || x >= SW - 1 || y >= SH - 1) continue;
      fb[y * SW + x] = fb[y * SW + x + 1] = fb[(y + 1) * SW + x] = fb[(y + 1) * SW + x + 1] = col;
    }
  }

  /** where the gate's fire starts: the place woken last (the stone itself if the sim names none), sheet px */
  function openingOrigin(state) {
    const from = state.gate.from;                              // the sim names it (cell coordinates, already centred)
    if (from && Number.isFinite(from.x)) return { x: from.x * CELL_PX, y: from.y * CELL_PX };
    const list = awakeOf(state);
    let last = null;
    for (const a of list || []) if (!last || (a.t || 0) >= (last.t || 0)) last = a;
    const q = last && R.world.pois.find((p) => p.id === last.poiId);
    const at = q || state.player || R.world.gate;
    return { x: at.x * CELL_PX + CELL_PX / 2, y: at.y * CELL_PX + CELL_PX / 2 };
  }

  /** day / dusk / night, and the wipe between them */
  function lightPhase(state, dim) {
    const lv = state.world && state.world.level;
    const tod = state.timeOfDay != null ? state.timeOfDay : 0.3;
    const season = state.season ? seasonOf(state.season) : seasonOf(lv);
    const tint = tintAt(tod, lv && lv.palette && lv.palette.tint, season);
    const phase = dim ? 'night' : tint.night > 0.75 ? 'night' : tint.night > 0.06 || tint.warm >= 0.25 ? 'dusk' : 'day';
    const L = R.light;
    if (dim) return { phase, prev: phase, k: 1 };
    if (L.phase == null) { L.phase = L.prev = phase; L.t0 = -1e9; }
    else if (phase !== L.phase && R.clock - L.t0 > SWEEP_S) { L.prev = L.phase; L.phase = phase; L.t0 = R.clock; }
    return { phase: L.phase, prev: L.prev, k: clamp((R.clock - L.t0) / SWEEP_S, 0, 1) };
  }

  const S0 = {};
  const structs = createStructures(), keep = createKeep(), airKeep = createKeep(34), wakes = createWakes(), print = createPrint(), drift = createDrift(), plates = createPlates(), plateO = {}, cuts = new Map(), earLamp = {};
  const sopts = {};
  let builtFor = null;
  const structured = (id) => { const l = R.world.structures; if (l) for (let i = 0; i < l.length; i++) if (l[i].poiId === id) return true; return false; };
  /** one name per landmark: beside the structure, out of the stone's way; by ear it prints only once found */
  function drawNames(state, camX, camY, rule) {
    const list = R.world.structures;
    if (!list) return;
    const know = state.knowledge || {};
    for (const S of list) {
      const poi = (R.world.pois || []).find((q) => q.id === S.poiId);
      if (!poi) continue;
      const st = state.structures && state.structures[S.poiId];
      if (rule === 'ear' && !(st && st.done) && !(know[poi.id] && know[poi.id].woken)) continue;
      if (rule === 'blank' && !print.printed(Math.round(S.x), Math.round(S.y))) continue;
      const [x, y] = nameAnchor(S, camX, camY, R.stoneScreen.x, R.stoneScreen.y);
      if (x < -40 || x > SW + 40 || y < STRIP_H + 1 || y > SH - 8) continue;
      if (Math.abs(y + 3 - R.stoneScreen.y) < 24 && Math.abs(x - R.stoneScreen.x) < 20 + String(poi.name || poi.id).length * 2.5) continue;     // never over the stone
      drawText(ctx, String(poi.name || poi.id).toUpperCase(), x, y, st && st.done ? PAL.magenta : PAL.ink, { font: 'small', align: 'center', spacing: 1, halo: PAL.paper });
    }
  }

  /** a part of a landmark struck: chips off it (it lights and stays lit from state.structures) */
  function part(ev) {
    if (!ev || !R.world || !Number.isFinite(ev.x)) return;
    R.contactT = R.clock;
    const col = U[ev.form === 'skerries' || ev.form === 'flume' ? 'snow' : 'fog'];
    R.parts.burst(ev.x * CELL_PX, ev.y * CELL_PX - 4, ev.broke ? 14 : 5, { colors: [col, U.ash, U.ink], spread: 18, lift: 26, dur: 0.5, big: ev.broke ? 0.6 : 0.1, dirx: 0, diry: 0 });
    if (ev.broke || (ev.power || 0) > 0.6) { R.stone.shakeT = R.clock; R.stone.shakeA = ev.broke ? 2.5 : 1.5; }
  }

  const survey = palettesFor('survey');
  function renderWorldLayer(state, ui, dt, dim) {
    if (state.world && state.world !== R.world) setWorld(state.world);
    if (builtFor !== R.world) { builtFor = R.world; R.contactT = null; wakes.reset(); structs.reset(); print.reset(); cuts.clear(); if (R.sheet) plates.reset(R.world, R.sheet); }
    if (!R.baked) { rect(ctx, 0, 0, SW, SH, PAL.night); return false; }
    if (!dim) checkReveal(state);
    updateCamera(state, dt);
    const FX = R.fx, S = R.stone, pal = R.pal;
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
      camX += shx; camY += shy;
    }
    const pl = state.player || { x: 0, y: 0 };
    const lv = state.world && state.world.level;
    const look = lookOf(lv || R.world.level);
    const light = lightVector(look.light.az, look.light.el);
    if (!dim && state.player) updateStone(state, dt, light);
    const ppx = Math.round(pl.x * CELL_PX) - camX, ppy = Math.round(pl.y * CELL_PX) - camY;
    const ph = lightPhase(state, dim);
    const night = ph.phase === 'night' ? 1 : ph.phase === 'dusk' ? 0.4 : 0;
    R.night = night;
    const beat = ui.clock && Number.isFinite(ui.clock.beat) ? ui.clock.beat : R.clock * 1.6;
    FX.frame(night >= 1 ? 0.7 : night, ppx, ppy);

    // ---- the sheet, through its palette
    const o = blitOpts, weather = FX.weather;
    const rule = state.player ? ruleOf(state) : 'normal';
    // the blank sheet prints as a fresh survey: black, brown and blue on white, whatever the hour
    const sweeping = ph.k < 1 && ph.prev !== ph.phase && rule !== 'blank';
    o.lut = pal[sweeping ? ph.prev : ph.phase]; o.veil = pal[(sweeping ? ph.prev : ph.phase) + 'Veil'];
    o.lutB = pal[ph.phase]; o.veilB = pal[ph.phase + 'Veil'];
    o.sweep = sweeping ? Math.round(ph.k * (SW + 200)) : -1;
    let bankT = dim ? 256 : bankThreshold(weather);
    if (!dim && bankT < 256 && FX.effects && (FX.effects.has('whiteout') || FX.effects.has('squalls'))) bankT -= Math.round(32 * Math.pow(Math.max(0, Math.sin(R.clock / 7)), 4));
    o.bankT = bankT;
    o.drift = Math.floor(R.clock * 9 * (weather && weather.wind ? weather.wind[0] : 1));
    pool.x = ppx; pool.y = ppy;
    // a clean ring of ground round the stone: unveiled, and after dark lit a stop brighter
    pool.r = dim || bankT >= 256 || ph.phase === 'night' ? 0 : 50;
    const near = rule === 'blank' ? 'day' : sweeping && ph.k < 0.5 ? ph.prev : ph.phase;          // the pool turns with the shadow
    pool.lut = pal[near];
    o.pool = pool;
    o.bareR = 0;
    fb.fill(U.night);
    if (rule === 'blank') { o.lut = o.lutB = survey.day; o.veil = o.veilB = survey.dayVeil; o.pool = null; o.bankT = 256; }
    let lut = rule === 'blank' ? survey.day : pal[ph.phase];
    // a wake cuts the sheet to its bare plate, holds, and lets it back: one change in, one out, never a flicker
    const wakeAge = R.clock - S.wakeT, blow = R.clock - S.shakeT, calmed = reducedMotion();
    const cut = !dim && !calmed && state.player && wakeAge >= 0 && wakeAge < 0.55;
    if (cut) { if (!cuts.has(lut)) cuts.set(lut, cutLut(plates.id, lut)); lut = o.lut = o.lutB = cuts.get(lut); o.veil = o.veilB = lut; o.pool = null; }
    R.blit(fb, R.sheet, camX, camY, o);

    if (state.player) {
      const chain = (R.world.gate && R.world.gate.chain && R.world.gate.chain.length) || 3;
      const wakeP = wakeAge >= 0 && wakeAge < 3 ? (wakeAge < 1.1 ? 1 : (3 - wakeAge) / 1.9) : 0, hitP = blow >= 0 && blow < 0.5 ? (1 - blow / 0.5) * clamp(S.shakeA / 9, 0, 0.28) : 0;
      Object.assign(plateO, { camX, camY, clock: R.clock, beat, lut: o.lut, lutB: o.lutB || o.lut, sweep: o.sweep, sx: ppx, sy: ppy, vx: state.player.vx || 0, vy: state.player.vy || 0,
        grip: rule === 'blank' ? clamp((state.survey || 0) * 2, 0, 1) : state.gateOpen ? 1 : clamp(awakeOf(state).length / (chain + 1), 0, 1), power: dim ? 0 : calmed ? wakeP * 0.35 : Math.max(wakeP, hitP), swell: dim ? 0 : calmed ? 0 : wakeP, still: !!dim || calmed });
      plates.paint(fb, plateO);
    }
    if (rule === 'lies' && state.lie) drift(fb, camX, camY, R.clock, state.lie, R.baked, lut);
    if (state.player) plates.over(fb, plateO);
    // ---- what the woken places have done to the map
    if (state.player) R.lasting.paint(fb, { world: R.world, sheet: R.sheet, baked: R.baked, awake: awakeOf(state), camX, camY, clock: R.clock, night, lut, still: !!dim, lamps: lampsFor(lut, near) });
    // ---- sound made visible
    if (state.player) { if (wakes.note(state, awakeOf(state), R.clock)) { S.wakeT = R.contactT = R.clock; } wakes.paint(fb, R.baked, camX, camY, R.clock, night, !!dim, lut); keep.save(fb, ppx, ppy); }
    if (!dim) {
      FX.paintSignature(fb, camX, camY, R.clock);
      const opening = state.gate && state.gate.phase === 'opening' && R.world.gate;
      if (opening) {
        if (!S.openFrom) S.openFrom = openingOrigin(state);
        paintOpening(fb, camX, camY, R.baked, R.clock, state.gate.p || 0, S.openFrom.x, S.openFrom.y,
          R.world.gate.x * CELL_PX + CELL_PX / 2, R.world.gate.y * CELL_PX + CELL_PX / 2, darkGround(lut) ? 1 : 0, reducedMotion());
        if (state.gate.hum > 0.05) paintCushion(camX, camY, state.gate.hum, darkGround(lut));
      } else S.openFrom = null;
      if (state.gateOpen && !opening) {
        if (S.gateT == null) S.gateT = R.clock;
        paintCycle(fb, camX, camY, R.baked, R.clock, R.clock - S.gateT, ppx, ppy, night, reducedMotion());
      } else S.gateT = null;
      if (ui.clock) paintBeat(fb, camX, camY, R.baked, beat, ppx, ppy, night);
      if (state.player) paintStreaks(camX, camY, state.player, lut);
    }
    // near the stone the ornament goes and the fall of the ground is shaded; then the places themselves
    if (state.player && !dim) {
      const age = R.clock - S.wakeT;
      if (!(age < 3.2)) keep.restore(fb);
      if (rule !== 'blank') paintFaces(fb, R.world, R.sheet, lut, camX, camY, ppx, ppy);
    }
    sopts.fb = fb; sopts.world = R.world; sopts.camX = camX; sopts.camY = camY; sopts.sstate = state.structures; sopts.clock = R.clock; sopts.night = night; sopts.lut = lut;
    sopts.sx = ppx; sopts.sy = ppy; sopts.still = !!dim || calmed;
    if (rule === 'blank' && state.player && !dim) { print.update(state, R.clock); print.paint(fb, R.baked, camX, camY, R.clock); plates.stranger(fb, plateO, print.printed); }
    sopts.shown = rule === 'blank' ? print.printed : null;
    if (!dim) R.travel.paint(fb, camX, camY, R.clock, night);        // light runs along the map's lines, so it passes under the built places
    if (!dim && state.player && rule === 'ear') {                                     // the beam leans to the nearest sleeper
      const L = state.lamp || { x: 0, y: 0 }, ease = Math.min(1, dt * 3);
      S0.lx = (S0.lx || 0) + (L.x - (S0.lx || 0)) * ease; S0.ly = (S0.ly || 0) + (L.y - (S0.ly || 0)) * ease;
      earLamp.baked = R.baked; earLamp.camX = camX; earLamp.camY = camY; earLamp.x = ppx; earLamp.y = ppy; earLamp.dx = S0.lx; earLamp.dy = S0.ly; earLamp.t = R.clock;
      paintEarLamp(fb, earLamp);
    } else if (!dim && near === 'night' && state.player) {                            // the stone's own lamp
      lamp.world = R.world; lamp.camX = camX; lamp.camY = camY; lamp.x = ppx; lamp.y = ppy;
      lamp.r = 33; lamp.t = R.clock; lamp.tables = lampsFor(lut, near).night;
      paintLamp(fb, lamp);
    }
    plates.hold(fb); structs.paint('ground', sopts); plates.recast(fb);
    if (rule !== 'blank') paintLabels(fb, R.sheet, camX, camY, lut, ppx, ppy, 0);                // names stay whole over rings and light; the stone is drawn above them
    R.groove.paint(fb, camX, camY, night);
    if (!dim) {
      R.groove.paintHot(fb, camX, camY, R.clock);
    }
    applyRipples(camX, camY);
    paintCollar(fb, R.sheet, camX, camY, lut, GRID_CELLS * CELL_PX);
    if (state.player) paintPois(state, camX, camY, night, beat);
    plates.hold(fb); structs.paint('back', sopts); plates.recast(fb);
    if (!dim && state.player) paintApproach(state, camX, camY);
    if (!dim) {
      if (state.player) { paintShadow(fb, ppx, ppy, state.player, light, night); paintSlope(ppx, ppy, state.player); }
      R.parts.paint(fb, camX, camY, R.clock, dt);
      if (state.player) airKeep.save(fb, ppx, ppy);
      FX.paintAir(fb, camX, camY, R.clock, R.baked.lvl, R.baked.W);   // smoke, rain/snow, lightning: over the map, under the HUD
      if (state.player) airKeep.restore(fb);                          // but not where the stone is deciding
      const ta = (R.clock - S.tearT) / S.tearDur;
      if (ta >= 0 && ta < 1) paintTear(fb, ta, R.baked.W, R.clock, scratch);
    }
    if (state.player) { drawStone(state, camX, camY, light, night); plates.hold(fb); structs.paint('front', sopts); plates.recast(fb); }
    ctx.putImageData(fbImg, 0, 0);
    drawCollarText(camX, camY);
    wear(plates.id);
    drawMarkLayer(state, camX, camY);
    if (state.player) drawNames(state, camX, camY, rule);
    wear(null);
    R.cam.drawX = camX; R.cam.drawY = camY;
    return true;
  }

  /** the sheet's own name and figures printed in the margin */
  function drawCollarText(camX, camY) {
    const W = R.sheet.W;
    if (camX >= -14 && camY >= -14 - STRIP_H && camX + SW <= W + 14 && camY + SH <= W + 14) return;
    const lv = R.world.level || {}, day = R.pal[R.light.phase || 'day'];
    const ink = '#' + [0, 8, 16].map((b) => ((day[PAL_NAMES.indexOf('ink')] >>> b) & 255).toString(16).padStart(2, '0')).join('');
    const name = String(lv.name || '').toUpperCase() + '  ·  SHEET ' + (albumPos(lv) + 1) + ' OF ' + LEVELS.length;
    if (camY + SH > W + 14) drawText(ctx, name, clamp(W / 2 - camX, 90, SW - 90), W - camY + 13, ink, { font: 'small', align: 'center', spacing: 2 });
    if (camY < -14 - STRIP_H) drawText(ctx, name, clamp(W / 2 - camX, 90, SW - 90), -camY - 17, ink, { font: 'small', align: 'center', spacing: 2 });
  }

  // ------------------------------------------------------------ THE RECORD
  const records = createRecordScreen({ R, ctx, fb, fbImg, setWorld, reprint });
  R.records = records;
  const unfold = createUnfold({ ctx, fb, fbImg });
  R.unfold = unfold;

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
        if (state && renderWorldLayer(state, ui, dt, 0)) { wear(plates.id); drawHud(ctx, state, ui, R); wear(null); }
        else rect(ctx, 0, 0, SW, SH, PAL.night);
        break;
      case 'pause':
        if (state && renderWorldLayer(state, ui, dt, 0.97)) { wear(plates.id); drawHud(ctx, state, { ...ui, message: null }, R); wear(null); }
        else rect(ctx, 0, 0, SW, SH, PAL.night);
        wear(plates.id); Screens.pause(env); wear(null);
        break;
      case 'record':
        if (state && state.world && state.world !== R.world) setWorld(state.world);
        records.draw(ui, R.clock);
        break;
      case 'unfold': unfold.draw(ui, R.clock); break;
      case 'map': wear(plates.id); Screens.map(env); wear(null); break;
      case 'notes': Screens.notes(env); break;                  // field notes: a plain dark page, one note at a time
      case 'complete':
        if (state && renderWorldLayer(state, ui, dt, 0.8)) { wear(plates.id); drawHud(ctx, state, { ...ui, message: null }, R); wear(null); } else rect(ctx, 0, 0, SW, SH, PAL.night);
        wear(plates.id); Screens.complete(env); wear(null);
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

  const renderer = { setWorld, prepareWorld, draw, part, flashContour, ripple, pulse, impact, gesture, hop, skim, resize, _R: R, get scale() { return R.scale; }, fx: R.fx, onLightning: (cb) => R.fx.onLightning(cb) };
  R.stone = freshStone();
  return renderer;
}
