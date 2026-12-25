/**
 * Round 4: three glens break the errand. Pure JS, deterministic. `level.rule` picks one; state.rule says which.
 *
 *   'lies'  (Cuillin)   the rock is magnetic: arrows, grid refs and printed contours drift from the truth.
 *                       state.lie = {angle, dx, dy, strength, settled, sources, woken:[{x,y}]} at the stone;
 *                       lieAt(state.lie, x, y) gives {angle, dx, dy, strength} anywhere (for the printed map).
 *                       The ground and the stone stay honest; a waking chain POI settles it round about.
 *   'ear'   (Rannoch)   by ear: state.ear = [{poiId, type, motif, dist, bearing, pan, gain}] for the sleeping
 *                       landmarks, nearest first; state.lamp = {x, y} unit vector to the nearest sleeping key;
 *                       state.roughCircle = {x, y, r} | null, for the map screen after 60 s without a waking.
 *   'blank' (Cairngorm) the sheet prints where the stone rolls. state.survey 0..1 is the share printed;
 *                       state.reveal = {cell, w, h, data: Uint8Array, version}. The three keys are 15, 30 and 45 %.
 */
import { COVER } from '../world/codes.js';

export const SURVEY_KEYS = Object.freeze([0.15, 0.3, 0.45]);
export const REVEAL_CELL = 4;          // cells a side of one printed tile
export const REVEAL_RADIUS = 34;       // cells the stone prints round itself: the screen is 96 x 54, so blank shows at its edges
export const REVEAL_PLACE = 84;        // a place played through prints this far round
export const LIE_ANGLE = 0.7;          // radians (40 degrees)
export const LIE_SHIFT = 4;            // cells
export const LIE_SETTLE = 70;          // cells round a woken key where the sheet comes true
export const EAR_REACH = 170;          // cells a sleeping landmark carries
export const EAR_PATIENCE = 60;        // s without a waking before the map gives a hint
export const EAR_CIRCLE = 34;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };

/** How far the sheet lies at (x,y). `lie` is state.lie. */
export function lieAt(lie, x, y) {
  let s = 0.6;                                             // the whole island is well off
  for (const m of lie.sources) s += smooth(1 - Math.hypot(x - m.x, y - m.y) / m.r);
  s = clamp01(s) * (1 - lie.settled);
  for (const w of lie.woken) s *= smooth(Math.hypot(x - w.x, y - w.y) / LIE_SETTLE);
  // which way it leans changes slowly across the island; over most of it the lean is the full amount
  const lean = Math.max(-1, Math.min(1, 3 * Math.sin(x * 0.021 - y * 0.027 + 1.3)));
  return {
    strength: s,
    angle: LIE_ANGLE * s * lean,
    dx: LIE_SHIFT * s * Math.sin(x * 0.047 + y * 0.031),
    dy: LIE_SHIFT * s * Math.cos(x * 0.029 - y * 0.043 + 0.7),
  };
}

export class Rules {
  constructor(level, world) {
    this.kind = level.rule || 'normal';
    this.world = world;
    this.level = level;
    this.t0 = 0;
    this.count = 0;
  }

  /** Put this glen's extra fields on the state. */
  init(state) {
    state.rule = this.kind;
    if (this.kind === 'lies') {
      state.lie = { angle: 0, dx: 0, dy: 0, strength: 0, settled: 0, sources: (this.level.lies || []).map((m) => ({ ...m })), woken: [] };
    }
    if (this.kind === 'ear') { state.ear = []; state.lamp = { x: 0, y: 0 }; state.roughCircle = null; }
    if (this.kind === 'blank') {
      const n = Math.ceil(this.world.size / REVEAL_CELL);
      state.reveal = { cell: REVEAL_CELL, w: n, h: n, data: new Uint8Array(n * n), version: 0 };
      state.survey = 0;
      this.count = 0;
      this.print(state, state.player.x, state.player.y, REVEAL_RADIUS + 6);
    }
  }

  /** Print the blank sheet round (x,y). */
  print(state, x, y, r) {
    const R = state.reveal, c = R.cell;
    let fresh = 0;
    for (let j = Math.max(0, Math.floor((y - r) / c)); j <= Math.min(R.h - 1, Math.floor((y + r) / c)); j++) {
      for (let i = Math.max(0, Math.floor((x - r) / c)); i <= Math.min(R.w - 1, Math.floor((x + r) / c)); i++) {
        const k = j * R.w + i;
        if (R.data[k] || Math.hypot((i + 0.5) * c - x, (j + 0.5) * c - y) > r) continue;
        R.data[k] = 1; fresh++;
      }
    }
    if (fresh) { this.count += fresh; R.version++; state.survey = this.count / (R.w * R.h); }
  }

  /** The keys of the blank sheet: how many survey marks are passed (latched; the survey only grows). */
  surveyed(state) { let n = 0; for (const k of SURVEY_KEYS) if (state.survey >= k) n++; return n; }

  update(state, events, game) {
    const p = state.player;
    if (this.kind === 'blank') {
      const before = this.surveyed(state);
      this.print(state, p.x, p.y, REVEAL_RADIUS);
      for (const e of events) {
        // any landmark met prints its country, played through or not: the places are the quick way to survey
        if (e.type === 'poi' && e.full) this.print(state, e.poi.x + 0.5, e.poi.y + 0.5, REVEAL_PLACE);
        else if (e.type === 'structure' && e.phase === 'enter') this.print(state, p.x, p.y, REVEAL_PLACE * 0.7);
      }
      const now = this.surveyed(state);
      if (now > before) events.push({ type: 'survey', key: now, of: SURVEY_KEYS.length, survey: state.survey });
      return;
    }
    const chain = (this.world.gate && this.world.gate.chain) || [];
    const woke = events.some((e) => e.type === 'poi' && e.full && chain.includes(e.poi.type));
    if (this.kind === 'lies') {
      const lie = state.lie;
      for (const e of events) if (e.type === 'poi' && e.full && chain.includes(e.poi.type)) lie.woken.push({ x: e.poi.x + 0.5, y: e.poi.y + 0.5 });
      if (woke) lie.settled = clamp01(state.form / Math.max(1, chain.length));
      Object.assign(lie, lieAt(lie, p.x, p.y));
      return;
    }
    if (this.kind === 'ear') {
      if (woke) { this.t0 = state.t; state.roughCircle = null; }
      if (game._stepN % 6 && !woke) return;
      const out = [];
      const pois = this.world.pois;
      let key = null, keyD = Infinity;
      for (const poi of pois) {
        if (state.awake.some((a) => a.poiId === poi.id)) continue;
        const dx = poi.x + 0.5 - p.x, dy = poi.y + 0.5 - p.y, d = Math.hypot(dx, dy);
        const ci = chain.indexOf(poi.type);
        const sleeping = ci >= 0 && !game.pois.isResonating(poi.type);
        if (sleeping && d < keyD) { keyD = d; key = poi; }
        if (d > EAR_REACH && !sleeping) continue;
        out.push({
          poiId: poi.id, type: poi.type, motif: ci >= 0 ? ci : chain.length + (pois.indexOf(poi) % 5), key: sleeping, dist: d,
          bearing: Math.atan2(dy, dx), pan: d > 1 ? dx / d : 0, gain: Math.max(sleeping ? 0.08 : 0, smooth(1 - d / EAR_REACH)),
        });
      }
      out.sort((a, b) => a.dist - b.dist);
      // the nearest few, and every sleeping key's nearest
      const keys = chain.map((t) => out.find((e) => e.type === t && e.key)).filter(Boolean);
      state.ear = [...new Set([...keys, ...out.slice(0, 4)])].sort((a, b) => a.dist - b.dist);
      if (key) {
        const dx = key.x + 0.5 - p.x, dy = key.y + 0.5 - p.y, d = Math.hypot(dx, dy) || 1;
        state.lamp.x = dx / d; state.lamp.y = dy / d;
        if (state.t - this.t0 >= EAR_PATIENCE && (!state.roughCircle || state.roughCircle.poiId !== key.id)) {
          // rough: the circle holds the place, never centred on it
          const a = (key.x * 7 + key.y * 13) % 628 / 100;
          state.roughCircle = { poiId: key.id, x: key.x + Math.cos(a) * EAR_CIRCLE * 0.5, y: key.y + Math.sin(a) * EAR_CIRCLE * 0.5, r: EAR_CIRCLE };
          events.push({ type: 'ear-hint', poiId: key.id });
        }
      } else { state.lamp.x = 0; state.lamp.y = 0; state.roughCircle = null; }
    }
  }
}

/** A tour for the blank sheet: passable points spread over the whole of it, boustrophedon from the spawn side. */
export function surveyTour(world) {
  const S = world.size, spots = [0.17, 0.5, 0.83].map((f) => f * S);
  const rows = world.spawn.y < S / 2 ? spots : spots.slice().reverse();
  const out = [];
  rows.forEach((y, j) => {
    const xs = (world.spawn.x < S / 2) === (j % 2 === 0) ? spots : spots.slice().reverse();
    for (const x of xs) {
      for (let r = 0, found = false; r < 30 && !found; r += 2) {
        for (let k = 0; k < 12 && !found; k++) {
          const px = Math.floor(x + Math.cos(k * 0.5236) * r), py = Math.floor(y + Math.sin(k * 0.5236) * r);
          const c = world.coverAt(px, py);
          if (c !== COVER.CRAG && c !== COVER.DEEP && c !== COVER.SHALLOW) { out.push({ x: px + 0.5, y: py + 0.5, radius: 9, survey: true }); found = true; }
        }
      }
    }
  });
  return out;
}
