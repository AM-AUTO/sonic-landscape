/**
 * The eight gestures: every POI is a different physical instrument. Pure JS.
 *
 *   trig      orbit     circle the pillar, 360° in total, within 7.5 cells
 *   cairn     strike    hit it at ≥ 7 cells/s
 *   lochan    skim      hit the water fast and shallow, ≥ 2 skips   (ice levels: cross 5 cells of ice)
 *   waterfall fall      ≥ 0.45 s of air near it, coming down over the lip
 *   bothy     bide      at rest within 3 cells for 2 s
 *   stone     ring      bump it 3 times inside 12 s
 *   crag      ricochet  rebound off the rock face at ≥ 6 cells/s
 *   summit    drop      touch the top, then lose 120 m inside 14 s
 *
 * `poi.gesture` (default by type) names the gesture, `poi.need` overrides NEED. Progress is reported as
 * 'gesture' events and `active()` (state.gesture); success as a full 'poi' event; a clean attempt that
 * fails as one partial 'poi' event (with cooldown). Resonance lasts resonanceSeconds(level) of stillness and
 * drains at a quarter of that rate when rolling at 8 cells/s or more.
 */
import { resonanceSeconds, COVER } from '../world/codes.js';
import { SKIM_SPEED } from './player.js';

export const GESTURES = Object.freeze({
  trig: 'orbit', cairn: 'strike', lochan: 'skim', waterfall: 'fall',
  bothy: 'bide', stone: 'ring', crag: 'ricochet', summit: 'drop',
});

export const NEED = Object.freeze({
  orbit: Object.freeze({ deg: 360, radius: 7.5 }),
  strike: Object.freeze({ speed: 6.5 }),
  skim: Object.freeze({ skips: 2, radius: 14, iceCells: 2.5 }),
  fall: Object.freeze({ air: 0.45, radius: 7.5, dropM: 5 }),
  bide: Object.freeze({ dwell: 2, radius: 3, still: 0.5 }),
  ring: Object.freeze({ hits: 3, window: 12 }),
  ricochet: Object.freeze({ speed: 5.5, radius: 12, normal: 2 }),
  drop: Object.freeze({ dropM: 120, time: 14, radius: 2.6 }),
});

/** Standing things the stone can hit: radius (cells), restitution, minimum knock-back speed. */
export const SOLIDS = Object.freeze({
  cairn: Object.freeze({ r: 0.7, e: 0.45, kick: 0 }),
  stone: Object.freeze({ r: 0.6, e: 0.8, kick: 4 }),
  trig: Object.freeze({ r: 0.55, e: 0.5, kick: 0 }),
});

export const ORBIT_SLOW = 0.5;         // share of the sweep that counts when circling at a crawl
export const ORBIT_FLING = 5.5;        // cells/s added as the pillar lets go
export const FULL_COOLDOWN = 20;
export const PARTIAL_COOLDOWN = 6;
export const DRAIN_FAST_SPEED = 8;     // cells/s at which resonance drains at DRAIN_MIN
export const DRAIN_MIN = 0.25;

/** Cell-centre coordinates of a (possibly integer) world position. */
export function centre(p) { return { x: Math.floor(p.x) + 0.5, y: Math.floor(p.y) + 0.5 }; }

export const gestureOf = (poi) => poi.gesture || GESTURES[poi.type];
export const needOf = (poi) => ({ ...NEED[gestureOf(poi)], ...(poi.need || {}) });

/** The colliders of the landmarks that stand alone (those with a structure get theirs from its parts). */
export function solidsOf(world) {
  const out = [];
  const built = new Set((world.structures || []).map((s) => s.poiId));
  for (const p of world.pois || []) {
    if (built.has(p.id)) continue;
    const s = SOLIDS[p.type];
    if (!s) continue;
    const c = centre(p);
    out.push({ x: c.x, y: c.y, r: s.r, e: s.e, kick: s.kick, kind: p.type, poiId: p.id });
  }
  return out;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const wrap = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
const isWater = (c) => c === COVER.DEEP || c === COVER.SHALLOW;

// ------------------------------------------------------------------ detectors
// Each: (s, ctx) -> null | {done: power} | {miss: progress}. They keep their scratch in s.d and
// report s.progress (0..1), s.n (steps reached) and s.primed.

const DETECT = {
  orbit(s, c) {
    const { p, d, need } = c, k = s.d;
    if (d <= need.radius && d > 0.8 && (p.speed > 1 || p.airborne)) {
      const a = Math.atan2(p.y - c.y, p.x - c.x);
      if (k.a !== undefined) {
        const da = wrap(a - k.a);
        const pace = Math.min(1, Math.max(ORBIT_SLOW, (p.speed - 1.5) / 4.5));   // a slow circle counts for less
        if (Math.abs(da) < 1.3) k.acc = (k.acc || 0) + da * pace;
      }
      k.a = a; k.away = 0;
      k.v = (k.v || 0) * 0.98 + p.speed * 0.02;
    } else {
      k.a = undefined;
      k.away = (k.away || 0) + c.dt;
    }
    const turned = Math.abs(k.acc || 0) / (2 * Math.PI * need.deg / 360);
    s.progress = clamp01(turned);
    const n = Math.floor((turned * need.deg) / 45 + 0.05);
    if (turned >= 0.97) return { done: clamp01(0.4 + (k.v || 0) / 14) };
    s.n = n;
    if (((k.away || 0) > 1.2 && (d > need.radius || p.still > 3)) || (p.still > 4)) {
      const best = k.best || 0;
      s.reset();
      if (best >= 0.25) return { miss: best };
      return null;
    }
    k.best = Math.max(k.best || 0, turned);
    return null;
  },

  strike(s, c) {
    for (const e of c.events) {
      if (e.type !== 'hit' || e.poiId !== c.poi.id) continue;
      if (e.speed >= c.need.speed) return { done: clamp01(0.45 + (e.speed - c.need.speed) / 10) };
      if (e.speed > 1.5) return { miss: clamp01(e.speed / c.need.speed) };
    }
    return null;
  },

  skim(s, c) {
    const { p, d, need } = c, k = s.d;
    // the first track's water forgives: a wider reach, and skips from pool to pool add up
    const near = d <= need.radius * (c.easy ? 1.35 : 1);
    if (c.iced) {
      if (near && !p.airborne && isWater(p.cover) && p.speed >= 3) {
        k.dist = (k.dist || 0) + p.speed * c.dt; k.off = 0;
        const n = Math.floor(k.dist / need.iceCells);
        s.n = Math.min(n, need.skips); s.progress = clamp01(k.dist / (need.iceCells * need.skips));
        if (n >= need.skips) { s.reset(); return { done: clamp01(0.3 + p.speed / 16) }; }
      } else if (k.dist > 0 && (k.off = (k.off || 0) + c.dt) > 0.8) {
        const best = clamp01(k.dist / (need.iceCells * need.skips));
        s.reset();
        if (best > 0.15) return { miss: best };
      }
      return null;
    }
    for (const e of c.events) {
      if (e.type === 'skim' && near) {
        k.count = (k.count || 0) + 1; k.off = 0; k.speed = e.speed;
        s.n = Math.min(k.count, need.skips); s.progress = clamp01(k.count / need.skips);
        if (k.count >= need.skips) { s.reset(); return { done: clamp01(0.3 + e.speed / 16) }; }
      } else if ((e.type === 'sink' || (e.type === 'splash' && !p.airborne && !p._skims)) && near) {
        const best = (k.count || 0) / need.skips;
        s.reset();
        return { miss: clamp01(best) };
      }
    }
    if (k.count && !p.airborne && !isWater(p.cover) && (k.off = (k.off || 0) + c.dt) > (c.easy ? 1.8 : 0.5)) {
      const best = k.count / need.skips;
      s.reset();
      return { miss: clamp01(best) };
    }
    return null;
  },

  fall(s, c) {
    const { p, d, need } = c, k = s.d;
    if (p.airborne) {
      if (!k.flying) { k.flying = true; k.from = k.ground ?? p.elevation; k.near = false; k.air = 0; }
      k.air += c.dt;
      if (d <= need.radius) k.near = true;
      if (k.near) {
        s.progress = clamp01(k.air / need.air);
        s.n = Math.min(4, Math.floor(s.progress * 4));
        const drop = k.from - p.elevation;
        if (k.air >= need.air && drop >= need.dropM) { s.reset(); return { done: clamp01(0.3 + drop / 60 + (k.air - need.air)) }; }
      }
    } else {
      const flew = k.flying && k.near ? k.air : 0;
      k.flying = false; k.ground = p.elevation;
      if (flew > 0.15) { const best = clamp01(flew / need.air) * 0.9; s.progress = 0; s.n = 0; k.passed = false; return { miss: best }; }
      s.progress = 0; s.n = 0;
      if (d <= 3.5) k.passed = true;
      else if (k.passed && d > need.radius) { k.passed = false; return { miss: 0 }; }
    }
    return null;
  },

  bide(s, c) {
    const { p, d, need } = c, k = s.d;
    if (d <= need.radius) {
      k.inside = true;
      if (p.speed < need.still && !p.airborne) {
        k.t = (k.t || 0) + c.dt;
      } else k.t = 0;
    } else if (d > need.radius + 0.6) k.t = 0;
    s.progress = clamp01((k.t || 0) / need.dwell);
    s.n = Math.min(4, Math.floor(s.progress * 4));
    if ((k.t || 0) >= need.dwell && !k.done) { k.done = true; return { done: 1 }; }
    if (k.inside && d > need.radius + 2) {
      const done = k.done;
      s.reset();
      if (!done) return { miss: 0 };
    }
    return null;
  },

  ring(s, c) {
    const k = s.d, need = c.need;
    const hits = k.hits || (k.hits = []);
    for (const e of c.events) if (e.type === 'hit' && e.poiId === c.poi.id && (!hits.length || c.t - hits[hits.length - 1] > 0.2)) { hits.push(c.t); k.v = e.speed; }
    let expired = 0;
    while (hits.length && c.t - hits[0] > need.window) { hits.shift(); expired = hits.length + 1; }
    s.n = hits.length; s.progress = clamp01(hits.length / need.hits);
    if (hits.length >= need.hits) { const v = k.v || 2; s.reset(); return { done: clamp01(0.4 + v / 14) }; }
    if (expired && !hits.length) return { miss: clamp01(expired / need.hits) };
    return null;
  },

  ricochet(s, c) {
    const { d, need } = c;
    if (d > need.radius) return null;
    for (const e of c.events) {
      if (e.type !== 'hit' || e.kind !== 'crag') continue;
      if (e.speed >= need.speed && e.vn >= need.normal) return { done: clamp01(0.35 + (e.speed - need.speed) / 12 + e.vn / 40) };
      if (e.speed > 2.5 && e.vn > 1.5) return { miss: clamp01(e.speed / need.speed) * 0.9 };
    }
    return null;
  },

  drop(s, c) {
    const { p, d, need } = c, k = s.d;
    if (d <= need.radius && !p.airborne) {
      if (!s.primed) { s.primed = true; k.fresh = true; k.top = Math.max(p.elevation, c.poi.elevation || 0); k.best = 0; }
      k.t0 = c.t; k.top = Math.max(k.top, p.elevation);
    }
    if (!s.primed) return null;
    const dropped = k.top - p.elevation;
    k.best = Math.max(k.best, dropped);
    s.progress = clamp01(dropped / need.dropM);
    s.n = Math.floor(s.progress * 4);
    const el = c.t - k.t0;
    if (dropped >= need.dropM && el <= need.time) { const power = clamp01(0.3 + (dropped / Math.max(2, el)) / 60); s.reset(); return { done: power }; }
    if (el > need.time) {
      const best = clamp01(k.best / need.dropM);
      s.reset();
      return { miss: best };
    }
    return null;
  },
};

class PoiState {
  constructor() { this.fullUntil = -1e9; this.partialUntil = -1e9; this.said = 0; this.misses = 0; this.reset(); }
  reset() { this.d = {}; this.progress = 0; this.n = 0; this.primed = false; this.said = 0; }
}

export class PoiSystem {
  /**
   * @param world  World (uses world.pois, world.gate, world.level.physics)
   * @param hooks  { onFire(poi, full, event), afterFire(poi, full, event, events) } optional.
   *               onFire runs before the resonance is added (annotate hint/note); afterFire runs after it.
   * @param opts   { physics } overrides world.level.physics
   */
  constructor(world, hooks = {}, opts = {}) {
    this.world = world;
    this.hooks = hooks;
    this.physics = opts.physics || (world.level && world.level.physics) || null;
    this.pois = world.pois || [];
    this.centres = this.pois.map(centre);
    this.resonance = [];          // [{poiId,type,t0,strength,left}]
    this.discovered = [];         // poi ids
    this.ps = this.pois.map(() => new PoiState());
    this._active = { poiId: '', type: '', kind: '', progress: 0, primed: false, need: 0, have: 0, unit: '' };
    this._speed = 0;
  }

  isResonating(type) {
    for (const r of this.resonance) if (r.type === type) return true;
    return false;
  }
  resonatingTypes() {
    const out = [];
    for (const r of this.resonance) if (!out.includes(r.type)) out.push(r.type);
    return out;
  }

  /** How long a woken place lasts on this sheet, at rest. */
  get seconds() { return resonanceSeconds(this.world.level); }

  /** The one key type still awake, when only one is: it is never put back to sleep. */
  lastKey() {
    const chain = this.chainTypes();
    let only = null;
    for (const r of this.resonance) {
      if (!chain.includes(r.type) || r.type === only) continue;
      if (only !== null) return null;
      only = r.type;
    }
    return only;
  }

  /**
   * Let the resonance run down by `dt` seconds. A place that is no key simply fades. The keys run down together
   * (the held thread), and when their time is out only the one woken longest ago goes back to sleep: the rest
   * start afresh, and the last one awake stays awake.
   */
  _drain(dt, events) {
    const chain = this.chainTypes(), kept = this.lastKey(), full = this.seconds;
    const end = (k) => {
      const [r] = this.resonance.splice(k, 1);
      // contract's {type:'resonance-end', poiId, type} has a duplicate key; the POI type is `poiType`
      events.push({ type: 'resonance-end', poiId: r.poiId, poiType: r.type });
    };
    let lapsed = false;
    for (let k = this.resonance.length - 1; k >= 0; k--) {
      const r = this.resonance[k], key = chain.includes(r.type);
      if (key && r.type === kept) continue;
      r.left -= dt;
      if (r.left > 0) r.strength = r.left / full;
      else if (key) { r.left = 0; lapsed = true; }
      else end(k);
    }
    if (!lapsed) return;
    // a type is as old as its newest wake: the oldest type goes, whole
    const age = new Map();
    for (const r of this.resonance) if (chain.includes(r.type)) age.set(r.type, Math.max(age.get(r.type) ?? -Infinity, r.born));
    const oldest = [...age].sort((a, b) => a[1] - b[1])[0][0];
    for (let k = this.resonance.length - 1; k >= 0; k--) {
      const r = this.resonance[k];
      if (r.type === oldest) end(k);
      else if (chain.includes(r.type)) { r.left = full; r.strength = 1; }
    }
  }

  /** Gate-chain types of this world (the held thread). */
  chainTypes() { return (this.world.gate && this.world.gate.chain) || []; }

  /**
   * Add (or refresh) a resonance. The held thread: when the artefact is of a gate-chain type, every other
   * chain-type resonance still sounding is renewed too, so only each leg of the chain has to fit inside
   * the resonance. Non-chain artefacts renew only themselves. Returns the poiIds renewed by the thread.
   */
  _addResonance(poi, t, events) {
    const before = this.resonatingTypes();
    let e = this.resonance.find((r) => r.poiId === poi.id);
    const full = this.seconds;
    if (!e) { e = { poiId: poi.id, type: poi.type, t0: t, born: t, strength: 1, left: full }; this.resonance.push(e); }
    e.t0 = t; e.born = t; e.strength = 1; e.left = full;
    const renewed = [];
    const chain = this.chainTypes();
    if (chain.includes(poi.type)) {
      for (const r of this.resonance) {
        if (r === e || !chain.includes(r.type)) continue;
        r.t0 = t; r.strength = 1; r.left = full; renewed.push(r.poiId);
      }
    }
    const after = this.resonatingTypes();
    if (after.length >= 2 && after.length > before.length) events.push({ type: 'chain', types: after });
    return renewed;
  }

  _fire(i, full, quality, power, t, events) {
    const poi = this.pois[i];
    const st = this.ps[i];
    const gesture = gestureOf(poi);
    const ev = { type: 'poi', poi, full, quality, gesture, power, missing: full ? [] : ['gesture'] };
    if (full) {
      st.fullUntil = t + FULL_COOLDOWN; st.misses = 0;
      if (!this.discovered.includes(poi.id)) this.discovered.push(poi.id);
    } else st.partialUntil = t + PARTIAL_COOLDOWN;
    if (this.hooks.onFire) this.hooks.onFire(poi, full, ev);
    events.push(ev);
    if (full) ev.renewed = this._addResonance(poi, t, events);
    if (this.hooks.afterFire) this.hooks.afterFire(poi, full, ev, events);
  }

  /**
   * Per-step update. Call after the player has moved.
   * @param t  sim time (s) @param dt step
   * @param player the player @param events this step's events so far (physics events in, poi events out)
   */
  update(t, dt, player, events) {
    this._speed = player.speed;
    // resonance decay: motion sustains sound
    const rate = 1 - (1 - DRAIN_MIN) * Math.min(1, player.speed / DRAIN_FAST_SPEED);
    this._drain(dt * rate, events);

    const physical = events.slice();
    const iced = !!(this.physics && this.physics.ice) || player.power === 'howe';
    const easy = !!(this.world.level && this.world.level.index === 0);
    for (let i = 0; i < this.pois.length; i++) {
      const st = this.ps[i];
      const c = this.centres[i];
      const poi = this.pois[i];
      const d = Math.hypot(player.x - c.x, player.y - c.y);
      const kind = gestureOf(poi);
      // far and nothing under way: nothing to look at
      if (d > 20 && !st.primed && !st.progress && !(st.d && (st.d.inside || st.d.passed || (st.d.hits && st.d.hits.length) || st.d.dist || st.d.count))) {
        if (st.d && st.d.a !== undefined) st.reset();
        continue;
      }
      if (t < st.fullUntil) { if (st.progress || st.primed) st.reset(); continue; }
      const need = poi.need ? needOf(poi) : NEED[kind];
      const before = st.n, wasPrimed = st.primed;
      const out = DETECT[kind](st, { poi, p: player, x: c.x, y: c.y, d, t, dt, need, events: physical, iced, easy });
      if (out && out.done !== undefined) {
        const steps = kind === 'orbit' ? 8 : kind === 'ring' ? need.hits : kind === 'skim' ? need.skips : 4;
        events.push({ type: 'gesture', poi, kind, progress: 1, n: steps });
        this._fire(i, true, 1, out.done, t, events);
        continue;
      }
      if (out && out.miss !== undefined) {
        st.n = 0; st.progress = 0;
        st.misses++;
        if (t >= st.partialUntil) this._fire(i, false, out.miss, out.miss, t, events);
        continue;
      }
      if (st.primed && !wasPrimed) events.push({ type: 'gesture', poi, kind, progress: 0, n: 0 });
      else if (st.n > before && st.n > st.said) { st.said = st.n; events.push({ type: 'gesture', poi, kind, progress: st.progress, n: st.n }); }
    }
  }

  /** state.gesture: the POI whose gesture is under way, else the one close enough to be heard coming. */
  active(player, t) {
    const own = this._oneOffs || (this._oneOffs = new Set((this.world.structures || []).filter((s) => s.oneOff).map((s) => s.poiId)));
    let best = -1, bs = Infinity, live = false;
    for (let i = 0; i < this.pois.length; i++) {
      const st = this.ps[i];
      const c = this.centres[i];
      const d = Math.hypot(player.x - c.x, player.y - c.y);
      const on = st.primed || st.progress > 0.02;
      if (own.has(this.pois[i].id) || (!on && (d > 9 || t < st.fullUntil))) continue;   // a one-off asks for nothing but itself
      if (live && !on) continue;
      if (on && !live) { live = true; bs = Infinity; }
      if (d < bs) { bs = d; best = i; }
    }
    if (best < 0) return null;
    const a = this._active, poi = this.pois[best], st = this.ps[best];
    a.poiId = poi.id; a.type = poi.type; a.kind = gestureOf(poi); a.progress = st.progress; a.primed = st.primed;
    this._needHave(a, poi, st, player);
    return a;
  }

  /** What the move asks for and what the stone has, for the HUD: {need, have, unit}. */
  _needHave(a, poi, st, p) {
    const need = poi.need ? needOf(poi) : NEED[a.kind], k = st.d || {};
    let n = 1, h = st.progress, unit = '';
    switch (a.kind) {
      case 'orbit': n = need.deg; h = Math.round(st.progress * need.deg); unit = 'deg'; break;
      case 'strike': n = need.speed; h = p.speed; unit = 'speed'; break;
      case 'ricochet': n = need.speed; h = p.speed; unit = 'speed'; break;
      case 'skim':
        if (k.count) { n = need.skips; h = k.count; unit = 'skips'; } else { n = this.skimSpeed(poi); h = p.speed; unit = 'speed'; }
        break;
      case 'fall': n = need.air; h = k.flying && k.near ? k.air : 0; unit = 'air'; break;
      case 'bide': n = need.dwell; h = k.t || 0; unit = 'seconds'; break;
      case 'ring': n = need.hits; h = k.hits ? k.hits.length : 0; unit = 'hits'; break;
      case 'drop': n = need.dropM; h = st.primed ? Math.max(0, (k.top || p.elevation) - p.elevation) : 0; unit = 'm'; break;
      default: break;
    }
    a.need = n; a.have = Math.round(h * 100) / 100; a.unit = unit;
  }

  /** Speed that will skip a stone at this lochan, with any help on offer. */
  skimSpeed(poi) {
    const h = this.skimHelp().find((q) => q.poiId === poi.id);
    return h ? h.speed : SKIM_SPEED;
  }

  /**
   * Water that forgives: the first track's lochans are generous from the start and, anywhere, two misses in a
   * row open the hand further. On track I the third try cannot fail: the water throws a slow stone across.
   */
  skimHelp() {
    const out = this._help || (this._help = []);
    out.length = 0;
    const first = !!(this.world.level && this.world.level.index === 0);
    for (let i = 0; i < this.pois.length; i++) {
      const poi = this.pois[i];
      if (poi.type !== 'lochan') continue;
      const misses = this.ps[i].misses;
      if (!first && misses < 2) continue;
      const c = this.centres[i];
      out.push({
        poiId: poi.id, x: c.x, y: c.y, r: 16,
        speed: Math.max(2.5, (first ? 4.2 : 4.6) - 0.6 * misses), loss: first ? 0.07 : 0.12,
        lift: first ? 7.5 : 0,            // the first water anyone meets throws even a tired stone across
      });
    }
    return out;
  }

  /** A structure played through wakes its landmark, whatever the gesture. */
  wake(poiId, power, t, events) {
    const i = this.pois.findIndex((p) => p.id === poiId);
    if (i < 0 || t < this.ps[i].fullUntil) return;
    this.ps[i].reset();
    this._fire(i, true, 1, power, t, events);
  }

  /** Pillars that will bank and wind a fast stone (not while they are still sounding from the last turn). */
  tethers(t) {
    const out = this._tethers || (this._tethers = []);
    out.length = 0;
    for (let i = 0; i < this.pois.length; i++) {
      if (this.pois[i].type !== 'trig' || t < this.ps[i].fullUntil) continue;
      const c = this.centres[i];
      // in a bowl the pillar swings the stone out on to the banking
      const bowl = (this.world.structures || []).some((s) => s.poiId === this.pois[i].id);
      out.push({ x: c.x, y: c.y, r: bowl ? 11 : (this.pois[i].need && this.pois[i].need.radius) || NEED.orbit.radius, c: bowl ? 7 : 3.4 });
    }
    return out;
  }
}
