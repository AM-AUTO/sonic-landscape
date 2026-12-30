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
import { COVER, CELL_PX, SCREEN_W, SCREEN_H, seasonOf } from '../world/codes.js';
import { PAL, PAL_U32 as U, tintAt } from './palette.js';
import { buildSheetSteps, palettesFor, createBlitter, bankThreshold, ROLE } from './sheet.js';
import { createLasting } from './lasting.js';
import { createRecordScreen } from './recordscreen.js';
import { thumbSheet, SIDE } from './playback.js';
import { BANNER } from '../text.js';
import { createUnfold } from './unfold.js';
import { drain } from './slice.js';
import { LVL_OFF, bakeMapSteps, bakeOverview, gatePlacement } from './mapbake.js';
import { blit } from './sprites.js';
import { rasterBoulder, rotateMatrix, lightVector, TILE, BASE_R } from './boulder.js';
import { createGroove } from './groove.js';
import { createTravel, createParticles } from './seen.js';
import { lookOf } from './look.js';
import { createFx } from './fx.js';
import { drawText } from './font.js';
import { createWakes } from './wake.js';
import { fieldLut, finish } from './field.js';
import { createLand } from './land.js';
import { LIGHTS, u32 } from './lights.js';
import { dress, wear } from './skin.js';
import { createPrint, ruleOf } from './glens.js';
import { rect, frame, px, resolveColor, clamp } from './draw.js';
import { drawHud, STRIP_H, MINI } from './hud.js';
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
    const own = LIGHTS[world.level && world.level.id], light = new Map(own ? ['ink', 'char', 'slate', 'ash', 'rock', 'fog', 'snow'].map((k, i) => [U[k], u32(own[i])]) : []);
    for (let i = 0; i < u.length; i++) { const v = map.has(u[i]) ? map.get(u[i]) : u[i]; u[i] = light.has(v) ? light.get(v) : v; }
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
    land.impact(p.x, p.y, hit ? k * 0.7 : k, R.clock);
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
    touchPoi(q, 'ping'); land.ring(q.x + 0.5, q.y + 0.5, R.clock, 7, 0.6); if (kind === 'strike' || kind === 'ricochet') land.burst(q.x, q.y, 10, 0.9);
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
    land.burst(p.x, p.y, 6, 0.6); land.ring(p.x, p.y, R.clock, 3, 0.3);
    R.parts.burst(sheetX(p), p.y * CELL_PX + 4, 7, { colors: chipsOf(p.cover), spread: 24, lift: 16, dur: 0.35, big: 0 });
    R.parts.ring(sheetX(p), p.y * CELL_PX + 3, 4, 10, 0.25, U.contourIdx, R.clock, 0.5);
  }

  function skim(ev) {
    const p = playerNow();
    if (!p) return;
    const X = sheetX(p), Y = p.y * CELL_PX + 2, n = (ev && ev.n) || 1;
    land.ring(p.x, p.y, R.clock, 4 + n * 2, 0.8); land.burst(p.x, p.y, 8, 0.8);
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


  const rasterOpts = { rot: null, r: BASE_R, sx: 1, sy: 1, light: null, spinRate: 0, axis: [0, 1], time: 0, rim: 0, halo: 0, ramp: 'gabbro' };
  const view = new Float64Array(9), axisView = [0, 1];
  /** the boulder as the camera sees it: its own rotation turned from the map's frame into the view's */
  function drawStone(f, state, e) {
    const p = state.player, S = R.stone, c = land.cam, z = Math.max(0, p.z || 0), sq = R.clock - S.squashT, squash = sq >= 0 && sq < 0.05 ? 0.2 : sq >= 0.05 && sq < 0.1 ? 0.09 : 0;
    const m = p.rot && p.rot.length >= 9 ? p.rot : S.rot, sa = 0.48, ca = 0.877, T = [c.rx, c.ry, 0, -c.fx * sa, -c.fy * sa, -ca, -c.fx * ca, -c.fy * ca, sa];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) view[i * 3 + j] = T[i * 3] * m[j] + T[i * 3 + 1] * m[3 + j] + T[i * 3 + 2] * m[6 + j];
    const o = rasterOpts; o.rot = view; o.r = BASE_R * 0.92; o.sx = 1 + squash; o.sy = 1 - squash; o.light = VIEW_LIGHT; o.spinRate = p.spin ? p.spin.rate || 0 : (p.speed || 0) / (p.radius || 0.55);
    axisView[0] = T[0] * S.ax + T[1] * S.ay; axisView[1] = T[3] * S.ax + T[4] * S.ay; o.axis = axisView; o.time = R.clock; o.rim = 0; o.halo = U.snow;
    rasterBoulder(tile, o);
    for (let i = 0; i < tile.length; i++) { const v = tile[i]; if (v >>> 24) tile[i] = STONE[Math.min(5, ((v & 255) * 0.3 + ((v >> 8) & 255) * 0.59 + ((v >> 16) & 255) * 0.11) / 36 | 0)]; }
    const lift = Math.min(112, Math.round((p.z || 0) * land.cam.V.up * e.s)), sx = Math.round(e.x), foot = Math.round(e.y), sy = foot - Math.round(o.r * 0.8) - lift + Math.round(squash * 5), r0 = o.r + 1.4, r1 = o.r + 2.8, q = Math.ceil(r1), out = land.white ? U.ink : U.snow, inn = land.white ? U.snow : U.ink;
    if (lift > 2) { for (let x = -7; x <= 7; x++) for (let y = -2; y <= 2; y++) if (x * x / 49 + y * y / 5 <= 1) dotTo(f, sx + x, foot + y, out); for (let y = sy; y < foot; y += 2) dotTo(f, sx, y, U.ember); }      // its place on the ground, and how far off it
    for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) { const d = x * x + y * y; if (d <= r1 * r1) dotTo(f, sx + x, sy + y, d > r0 * r0 ? out : inn); }
    for (let y = 0, i = 0; y < TILE; y++) for (let x = 0; x < TILE; x++, i++) if (tile[i] >>> 24) dotTo(f, sx - TILE / 2 + x, sy - TILE / 2 + y, tile[i]);
    const P = state.power; if (P) {                                 // changed: its body, and round it how long it lasts
      const w = land.white, a = w ? U.ink : U.snow, b = w ? U.snow : U.ink, R2 = r1 + 4, tick = Math.floor(R.clock * 12);
      for (let y = -q; y <= q; y++) for (let x = -q; x <= q; x++) { const d = x * x + y * y; if (d > r0 * r0) continue; const n = d / (r0 * r0), X = sx + x, Y = sy + y;
        if (P.kind === 'airn') { if (n < 0.86) dotTo(f, X, Y, n < 0.12 ? a : (x + y + 40) % 6 === 0 ? U.ash : b); } else if (P.kind === 'gless') dotTo(f, X, Y, n > 0.7 || (x - y + 60 + tick) % 7 === 0 ? a : U.slate); else if (P.kind === 'howe') { if (n < 0.45) dotTo(f, X, Y, b); else dotTo(f, X, Y, n < 0.6 ? a : U.rock); } else if (hash(x + tick * 7, y - tick * 3) < 0.3) dotTo(f, X, Y, a); }
      const left = P.left / P.secs, n = 56; for (let i = 0; i < n * left; i++) { if (left < 0.25 && tick % 4 < 2) break; const an = i / n * 6.2832 - 1.5708; for (const o of P.kind === 'thunner' ? [(hash(i, tick) - 0.5) * 5, 0] : [0, 1]) dotTo(f, Math.round(sx + Math.cos(an) * (R2 + o)), Math.round(sy + Math.sin(an) * (R2 + o)), a); }
    }
    R.stoneScreen.x = sx; R.stoneScreen.y = sy; R.stoneScreen.r = Math.ceil(r1);
  }
  const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
  const STONE = [U.ink, U.slate, U.ash, U.rock, U.fog, U.snow];
  const VIEW_LIGHT = [-0.5, -0.68, 0.54], dotTo = (f, x, y, c) => { if (x >= 0 && y >= 0 && x < SW && y < SH) f[y * SW + x] = c; };
  R.stoneScreen = { x: SW / 2, y: SH / 2, r: 8 };

  // ------------------------------------------------------------------ POIs
  const poiOpts = {};


  const blitOpts = { lut: null, lutB: null, veil: null, veilB: null, sweep: -1, bankT: 256, drift: 0, pool: null, bareR: 0 };
  const pool = { x: 0, y: 0, r: 0, lut: null };

  const lamp = { world: null, camX: 0, camY: 0, x: 0, y: 0, r: 33, t: 0, tables: null };
  const lampCache = new Map();

  /** is the print's ground dark enough that the fire should burn light on it? */
  const darkGround = (lut) => { const c = lut[ROLE.BASE]; return 0.2126 * (c & 255) + 0.7152 * ((c >>> 8) & 255) + 0.0722 * ((c >>> 16) & 255) < 170; };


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
  const wakes = createWakes(), print = createPrint(), land = createLand(), landO = {}, plainLut = fieldLut(palettesFor('survey').day);
  R.land = land;
  let builtFor = null;
  const structured = (id) => { const l = R.world.structures; if (l) for (let i = 0; i < l.length; i++) if (l[i].poiId === id) return true; return false; };
  /** one name per landmark, on a stalk with its height; by ear it shows only once found, on the blank sheet once surveyed */
  function drawNames(state, rule, sign) {
    const know = state.knowledge || {}, e = {}, taken = sign ? [sign] : [];
    const want = new Set((state.chainProgress || []).filter((c) => !c.resonating && c.nearest).map((c) => c.nearest.id || c.nearest.poiId)), at = (q) => want.has(q.id) || (state.chainProgress || []).some((c) => !c.resonating && c.nearest && Math.hypot(c.nearest.x - q.x, c.nearest.y - q.y) < 1.5);
    const near = (R.world.pois || []).map((q) => ({ q, d: Math.hypot(q.x - state.player.x, q.y - state.player.y) })).filter((o) => o.d < 105 || at(o.q)).sort((m, n) => at(n.q) - at(m.q) || m.d - n.d);
    for (const { q, d } of near) {
      const k = know[q.id] || {}, awake = isAwake(state, q.id) || k.woken;
      if (rule === 'ear' && !awake && !k.heard) continue;
      if (rule === 'blank' && !print.printed(Math.round(q.x), Math.round(q.y))) continue;
      if (d < 6 || !land.project(q.x + 0.5, q.y + 0.5, 0, e)) continue;
      const name = rule === 'ear' && !awake ? '?' : String(q.name || q.id).toUpperCase(), x = Math.round(e.x), foot = Math.round(e.y), y = Math.max(STRIP_H + 12, foot - 26 - Math.round(3.4 * e.s)), half = name.length * 2.5 + 3;
      if (x < 8 || x > SW - 8 || foot < STRIP_H + 24 || foot > SH) continue;
      if (Math.abs(x - R.stoneScreen.x) < half + 12 && Math.abs(y - R.stoneScreen.y) < 22) continue;
      if (rule !== 'blank' && x + half > SW - MINI - 8 && y < STRIP_H + MINI + 8) continue;
      if ((state.t || 0) < 5.5 && y < 78 && Math.abs(x - SW / 2) < 130 + half) continue;                 // the title card is there
      if (taken.some((t) => Math.abs(t.x - x) < t.half + half && Math.abs(t.y - y) < 18)) continue;
      taken.push({ x, y, half });
      const goal = rule === 'normal' && at(q), ink = goal ? PAL.ember : land.white ? PAL.ink : PAL.fog, bg = land.white ? PAL.snow : PAL.ink, tx = clamp(x, half + 2, SW - half - 2);
      for (let yy = y + 7; yy < foot - 3.2 * e.s; yy++) { px(ctx, x, yy, ink); if (goal) px(ctx, x + 1, yy, ink); }
      drawText(ctx, name, tx, y, ink, { font: 'small', align: 'center', spacing: 1, halo: bg });
      if (d > 14) drawText(ctx, String(Math.round(land.at(q.x + 0.5, q.y + 0.5))), x + 3, y + 8, ink, { font: 'small', halo: bg });
    }
  }

  /** a part of a landmark struck: chips off it (it lights and stays lit from state.structures) */
  function part(ev) {
    if (!ev || !R.world || !Number.isFinite(ev.x)) return;
    const wee = ev.structure === 'dyke'; if (wee) { land.struck(ev.poiId + ev.part, R.clock); land.burst(ev.x, ev.y, 12, 1.2); land.mark(ev.x, ev.y, 5, 255); if (ev.by !== 'dyke') { R.stone.shakeT = R.clock; R.stone.shakeA = 1.5; } return; }
    land.struck(ev.poiId + ev.part, R.clock); if (ev.broke) land.mark(ev.x, ev.y, 7, 255); land.burst(ev.x, ev.y, ev.broke ? 26 : 9, ev.broke ? 1.3 : 0.8); if (ev.broke) land.ring(ev.x, ev.y, R.clock, 8, 0.6);
    R.contactT = R.clock;
    const col = U[ev.form === 'skerries' || ev.form === 'flume' ? 'snow' : 'fog'];
    R.parts.burst(ev.x * CELL_PX, ev.y * CELL_PX - 4, ev.broke ? 14 : 5, { colors: [col, U.ash, U.ink], spread: 18, lift: 26, dur: 0.5, big: ev.broke ? 0.6 : 0.1, dirx: 0, diry: 0 });
    if (ev.broke || (ev.power || 0) > 0.6) { R.stone.shakeT = R.clock; R.stone.shakeA = ev.broke ? 2.5 : 1.5; }
  }

  /** a blow that carries through the ground, and a stone that changes or changes back */
  function shock(ev) { land.ring(ev.x, ev.y, R.clock, ev.r * 1.25, 0.9); if (ev.kind) { land.ring(ev.x, ev.y, R.clock - 0.08, ev.r * 0.8, 0.8); land.mark(ev.x, ev.y, 3 + ev.power * 9, 255); } land.burst(ev.x, ev.y, ev.kind === 'gless' ? 70 : 24, 1 + ev.power); R.stone.shakeT = R.clock; R.stone.shakeA = 1.5 + 2.5 * ev.power; }
  function power(ev) { const p = playerNow(); if (p && ev.kind) { land.ring(p.x, p.y, R.clock, 10, 0.6); land.burst(p.x, p.y, 18, 1); } }

  const survey = palettesFor('survey');
  function renderWorldLayer(state, ui, dt, dim) {
    if (state.world && state.world !== R.world) setWorld(state.world);
    if (builtFor !== R.world) { builtFor = R.world; R.contactT = null; wakes.reset(); print.reset(); const g = R.world.gate, a = R.world.spawn; land.reset(R.world, g && a ? Math.atan2(g.x - a.x, a.y - g.y) : 0); }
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
    const calmed = reducedMotion();
    if (!state.player) { R.blit(fb, R.sheet, camX, camY, Object.assign(o, { lut: plainLut, lutB: plainLut, veil: plainLut, veilB: plainLut, pool: null, bankT: 256 })); finish(fb); ctx.putImageData(fbImg, 0, 0); return true; }
    if (wakes.note(state, awakeOf(state), R.clock)) { S.wakeT = R.contactT = R.clock; const q = (R.world.pois || []).reduce((a, b) => (!a || Math.hypot(b.x - pl.x, b.y - pl.y) < Math.hypot(a.x - pl.x, a.y - pl.y) ? b : a), null); land.wake(q ? q.x : pl.x, q ? q.y : pl.y, R.clock, q && q.type); }
    if (rule === 'blank' && !dim) print.update(state, R.clock);
    const L = rule === 'ear' && state.lamp ? state.lamp : ZERO, ease = Math.min(1, dt * 3);
    S0.lx = (S0.lx || 0) + (L.x - (S0.lx || 0)) * ease; S0.ly = (S0.ly || 0) + (L.y - (S0.ly || 0)) * ease; lampNow.x = S0.lx; lampNow.y = S0.ly;
    const gate = state.gate || {}, chain = (R.world.gate && R.world.gate.chain && R.world.gate.chain.length) || 3;
    // how wild it is: the music first, then the stone's own pace and blows; it comes on fast and settles slowly
    const M = ui.mood, sp01 = clamp((pl.speed || 0) / 20, 0, 1), jolt = clamp(1 - (R.clock - S.shakeT) / 1.4, 0, 1) * clamp((S.shakeA || 0) / 3, 0, 1), want = clamp((M ? 0.8 * M.storm + 0.25 * sp01 * (0.3 + M.storm) : 0.75 * sp01) + 0.35 * jolt + (state.power ? 0.12 : 0), 0, 1);
    R.storm = (R.storm || 0) + (want - (R.storm || 0)) * (1 - Math.exp(-dt * (want > (R.storm || 0) ? 3.5 : 0.9)));
    Object.assign(landO, {
      storm: R.storm, odd: M ? M.odd : null, power: state.power ? state.power.kind : null, gesture: state.gesture || null,
      x: pl.x, y: pl.y, z: pl.z || 0, vx: pl.vx || 0, vy: pl.vy || 0, clock: R.clock, beat, dt, still: !!dim, calm: calmed, structures: state.structures, awake: (id) => isAwake(state, id), lamp: lampNow,
      wind: weather && weather.wind, lie: rule === 'lies' ? state.lie : null, printed: rule === 'blank' ? print.printed : null, open: state.gateOpen ? 1 : gate.phase === 'opening' ? clamp(gate.p || 0, 0, 1) * 0.98 + 0.02 : 0,
      stanes: state.stanes, time: state.t, grip: rule === 'blank' ? clamp((state.survey || 0) * 2, 0, 1) : clamp(awakeOf(state).length / (chain + 1), 0, 1), focus: !!pl.grip, lift: stoneLift(pl),
      aim: dim ? null : R.ui && R.ui.aim, hidden: rule === 'blank' ? (q) => !print.printed(Math.round(q.x), Math.round(q.y)) : null, stone: (f, e) => drawStone(f, state, e),
    });
    land.paint(fb, landO);
    R.parts.clear(); R.ripples.length = 0; R.yaw = land.yaw;
    ctx.putImageData(fbImg, 0, 0);
    if (!dim && ui.aim && state.sling) drawAim(state, ui.aim);
    drawNames(state, rule, dim ? null : drawPowers(state));
    if (!dim) {
      const x = R.stoneScreen.x + 16, y = R.stoneScreen.y - 20;
      drawText(ctx, String(Math.round(land.at(pl.x, pl.y))), x, y, PAL.ember, { font: 'small', halo: land.white ? PAL.snow : PAL.ink });
    }
    R.cam.drawX = camX; R.cam.drawY = camY;
    return true;
  }
  /** what a stone that changes ours is, said over it from a way off; and while it lasts, what ours can do now and for how long */
  const ui0 = () => R.ui || {};
  function drawPowers(state) {
    const p = state.player, hi = land.white ? PAL.ink : PAL.snow, lo = land.white ? PAL.snow : PAL.ink, e = {}; let best = null, box = null;
    for (const q of (ui0().message && R.ui.messageT > 0 ? [] : state.stanes) || []) { const d = Math.hypot(q.x - p.x, q.y - p.y); if ((state.t || 0) >= q.back && d < 60 && (!best || d < best.d)) best = { q, d }; }
    if (best && land.project(best.q.x, best.q.y, 0, e) && e.x > 0 && e.x < SW) { const T = BANNER.power[best.q.kind], r = clamp(1.5 * e.s, 3, 15), y = Math.max(STRIP_H + 4, Math.round(e.y - r * 4 - 17)), h = T.does.length * 2.6 + 4, x = clamp(Math.round(e.x), h, SW - h); if (y < SH - 60) { drawText(ctx, T.name, x, y, hi, { align: 'center', halo: lo }); if (best.d < 38) drawText(ctx, T.does, x, y + 10, hi, { font: 'small', align: 'center', halo: lo }); box = { x, y: y + 5, half: best.d < 38 ? h : 24 }; } }
    const P = state.power; if (!P) return box; const T = BANNER.power[P.kind], w = 176, x = (SW - w) >> 1, y = SH - 55; if (P.left < 4 && Math.floor(R.clock * 6) % 2) return box;
    ctx.fillStyle = hi; ctx.fillRect(x - 1, y - 1, w + 2, 24); ctx.fillStyle = lo; ctx.fillRect(x, y, w, 22); drawText(ctx, T.name, x + 5, y + 3, hi, {}); drawText(ctx, String(Math.ceil(P.left)), x + w - 5, y + 3, hi, { align: 'right' }); drawText(ctx, T.does, x + 5, y + 13, hi, { font: 'small' }); ctx.fillStyle = hi; ctx.fillRect(x, y + 20, Math.round(w * P.left / P.secs), 2); return box;
  }
  /** the way the push would go: a line over the ground that thins as it slows, lifted where the land throws the stone up */
  function drawAim(state, a) {
    const path = a.path || [], e = {}, up = land.cam.V.up, n = path.length, run = Math.floor(R.clock * 14) % 3, hi = land.white ? PAL.ink : PAL.snow;
    for (let i = 0; i < n; i++) {
      const q = path[i]; if (!land.project(q.x, q.y, q.z * up, e)) continue; const air = q.z > 0.4; if (!air && i % 3 !== run && i > 2) continue;
      ctx.fillStyle = air ? PAL.ember : hi; const r = (e.z < 110 ? 2 : 1) + (air ? 1 : 0); ctx.fillRect(Math.round(e.x), Math.round(e.y), r, r);
      if (air && land.project(q.x, q.y, 0, e)) ctx.fillRect(Math.round(e.x), Math.round(e.y), 1, 1);
    }
    // the strain on it, behind the stone
    const sx = R.stoneScreen.x, sy = R.stoneScreen.y + 10, len = Math.round(6 + 62 * a.power); ctx.fillStyle = PAL.ember; for (let i = 0; i < len; i++) if (a.power >= 1 || i % 6 < 4) ctx.fillRect(sx, sy + i, 1, 1); ctx.fillRect(sx - 4, sy + len, 9, 1);
    const end = path[n - 1]; if (!end || !land.project(end.x, end.y, 0, e)) return; ctx.fillStyle = hi; for (let i = 3; i < 7; i++) { ctx.fillRect(Math.round(e.x) - i, Math.round(e.y), 1, 1); ctx.fillRect(Math.round(e.x) + i, Math.round(e.y), 1, 1); }
  }
  const ZERO = { x: 0, y: 0 }, lampNow = { x: 0, y: 0 };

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
      case 'select': wear('select'); Screens.select(env); wear(null); break;
      case 'play':
        if (state && renderWorldLayer(state, ui, dt, 0)) { wear(R.world && R.world.level && R.world.level.id); drawHud(ctx, state, ui, R); wear(null); }
        else rect(ctx, 0, 0, SW, SH, PAL.night);
        break;
      case 'pause':
        if (state && renderWorldLayer(state, ui, dt, 0.97)) { wear(R.world && R.world.level && R.world.level.id); drawHud(ctx, state, { ...ui, message: null }, R); wear(null); }
        else rect(ctx, 0, 0, SW, SH, PAL.night);
        wear(R.world && R.world.level && R.world.level.id); Screens.pause(env); wear(null);
        break;
      case 'record':
        if (state && state.world && state.world !== R.world) setWorld(state.world);
        wear('record'); records.draw(ui, R.clock); wear(null);
        break;
      case 'unfold': unfold.draw(ui, R.clock); break;
      case 'map': wear(R.world && R.world.level && R.world.level.id); Screens.map(env); wear(null); break;
      case 'notes': Screens.notes(env); break;                  // field notes: a plain dark page, one note at a time
      case 'complete':
        if (state && renderWorldLayer(state, ui, dt, 0.8)) { wear(R.world && R.world.level && R.world.level.id); drawHud(ctx, state, { ...ui, message: null }, R); wear(null); } else rect(ctx, 0, 0, SW, SH, PAL.night);
        wear(R.world && R.world.level && R.world.level.id); Screens.complete(env); wear(null);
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

  const renderer = { land, get yaw() { return land.yaw; }, lean: (x, y) => land.lean(x, y), setWorld, prepareWorld, draw, part, shock, power, flashContour, ripple, pulse, impact, gesture, hop, skim, resize, _R: R, get scale() { return R.scale; }, fx: R.fx, onLightning: (cb) => R.fx.onLightning(cb) };
  R.stone = freshStone();
  return renderer;
}
