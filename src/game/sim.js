/**
 * Game simulation. Pure JS, no DOM. Fixed-step: call step(input, 1/60).
 * See docs/CONTRACTS.md section 2 and docs/CONTRACTS-V3.md for GameState / Event shapes; deviations are noted inline.
 */
import { COVER, GRID_CELLS, DAY_SECONDS, resonanceSeconds, LEVEL_BPM, CELL_METERS, dayPhase, seasonOf, startTimeOf } from '../world/codes.js';
import { stanesOf, POWERS, STANE_BACK } from './loose.js';
import { createPlayer, stepPlayer, settlePlayer, popStone, fireSling, slingPath, MAX_SPEED } from './player.js';
import { Ground } from './features.js';
import { PoiSystem, centre, gestureOf, solidsOf, ORBIT_FLING } from './pois.js';
import {
  normalizeProgress, revealNote, completeLevel, chainProgress, chainSatisfied, gateCentre, GATE_RADIUS, knowledgeFor,
} from './progression.js';
import { describeCondition } from './describe.js';
import { Structures } from './structures.js';
import { Rules } from './rules.js';
import { BANNER, fmt } from '../text.js';

// The world builder is written by another module; load it lazily so this file (and the tests that
// inject their own buildWorld) still load while terrain.js is missing or broken.
let defaultBuildWorld = null;
let defaultBuildError = null;
try {
  ({ buildWorld: defaultBuildWorld } = await import('../world/terrain.js'));
} catch (e) { defaultBuildError = e; }

export const REST_TIME_MULT = 8;
export const START_TIME = 0.05;      // default start (codes.js startTimeOf: season.startTime ?? level.startTime ?? this)
export const TRAIL_SPACING = 1.5;    // cells between trail points
export const TRAIL_CAP = 4000;
export const BOTHY_NEAR_RADIUS = 14;
export const GATE_NEAR_RADIUS = 10;
export const GATE_REARM_DIST = 20;
export const GATE_REARM_SECONDS = 30;
export const OPENING_MIN_SECONDS = 14;
export const OPENING_MAX_SECONDS = 20;
export const GATE_CUSHION = 4.5;     // cells: how far the waking gate's hum holds the stone off
const CUSHION_PUSH = 120;            // cells/s² outward at the gate itself, falling to nothing at the rim
const CUSHION_DAMP = 7;              // 1/s: how fast an inward run is soaked up
const CUSHION_BOUNCE = 3.5;          // cells/s: the most it throws a stone back at
const CUSHION_SWIRL = 7;             // cells/s²: the hum carries the stone round rather than stopping it
const GATE_DRAW = 16;                // cells/s²: once open, a stone close by is drawn through
const NEAREST_EVERY = 10;            // steps between nearest-per-chain-type recomputes
const CLIMB_FLOOR = 8;               // m gained before there is any tension in it
const CLIMB_FULL = 140;              // m more to wind it right up
const CREST_DROP = 6;                // m back down from the high point: that was the crest
const ZERO_INPUT = Object.freeze({ x: 0, y: 0, hop: false, grip: false, beat: null });

const mod = (n, m) => ((n % m) + m) % m;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * How long the gate takes to open: the smallest whole number of 4-bar phrases that lasts 14 s. Where that runs
 * past 20 s (80 and 90 bpm) the count is in 2-bar halves instead.
 */
export function openingSeconds(bpm) {
  const bar = 240 / (bpm > 0 ? bpm : 90);
  for (const bars of [4, 2, 1]) {
    const s = Math.ceil(OPENING_MIN_SECONDS / (bars * bar) - 1e-9) * bars * bar;
    if (s <= OPENING_MAX_SECONDS + 1e-9) return s;
  }
  return OPENING_MIN_SECONDS;
}

export class Game {
  /**
   * @param {{levels:object[], progress?:object, buildWorld?:Function}} opts
   */
  constructor({ levels, progress, buildWorld } = {}) {
    this.levels = levels || [];
    this.progress = normalizeProgress(progress, this.levels);
    this._build = buildWorld || defaultBuildWorld;
    this.world = null; this.level = null; this.levelIndex = -1;
    this.player = null; this.pois = null;
    this.state = null;
    this._pass = (cx, cy) => this._passable(cx, cy);
    this._env = { physics: null, solids: [], t: 0 };
    this._woken = new Set();
    this._gateCell = { x: -1, y: -1 };
    this._gateLatched = false;
    this._onFire = (poi, full, ev) => this._handleFire(poi, full, ev);
    this._afterFire = (poi, full, ev, events) => this._handleAfterFire(poi, full, ev, events);
    this._knowledge = {};
    this._chainIdx = [];
    this._bothyIdx = [];
    this._bothyNear = new Set();
    this._gateArmed = true; this._gateNearT = -1e9;
    this._stepN = 0;
  }

  /** Rock and the shut gate are walls to the stone; deep water is not (it skims or sinks). */
  _passable(cx, cy) {
    if (cx === this._gateCell.x && cy === this._gateCell.y) return this._gateLatched;
    return this.world.coverAt(cx, cy) !== COVER.CRAG;
  }

  _handleFire(poi, full, ev) {
    if (poi.type === 'bothy') ev.note = revealNote(this.progress, this.level);
    if (!full && poi.hint) ev.hint = poi.hint;
  }

  _chainTypes() { return (this.world && this.world.gate && this.world.gate.chain) || []; }

  _keysSounding() {
    const chain = this._chainTypes();
    let n = 0;
    for (let i = 0; i < chain.length; i++) if (this.pois.isResonating(chain[i])) n++;
    return n;
  }

  /**
   * The gate: shut until the chain is whole, then 'opening' for a few phrases, then open. While it opens, a stone
   * that gets there early is held off on a humming cushion that carries it round, and drawn through once it opens.
   */
  _stepGate(cp, dt, events) {
    const s = this.state, gate = s.gate, p = this.player, world = this.world;
    if (!world.gate) return;
    if (gate.phase === 'shut') {
      if (!chainSatisfied(cp)) return;
      if (!cp.length) { this._openGate(events); return; }
      const last = s.awake.filter((a) => this._chainTypes().includes(a.type)).pop();
      const poi = last && this.pois.pois.find((q) => q.id === last.poiId);
      gate.phase = 'opening';
      gate.opensAt = s.t + gate.seconds;
      gate.from = poi ? { x: poi.x + 0.5, y: poi.y + 0.5 } : { x: p.x, y: p.y };
      events.push({ type: 'gate-opening', seconds: gate.seconds, opensAt: gate.opensAt, from: gate.from, to: gate.to });
    }
    const gc = gate.to, dx = p.x - gc.x, dy = p.y - gc.y, d = Math.hypot(dx, dy);
    if (gate.phase === 'opening') {
      gate.p = Math.max(gate.p, Math.min(1, 1 - (gate.opensAt - s.t) / gate.seconds));
      if (s.t >= gate.opensAt - 1e-9) { this._openGate(events); return; }
      const held = d < GATE_CUSHION && !p.airborne;
      const depth = held ? 1 - d / GATE_CUSHION : 0;
      // the hum builds in the stone the nearer it is and the nearer the gate is to open
      const hum = d < 2 * GATE_CUSHION ? (1 - d / (2 * GATE_CUSHION)) * (0.4 + 0.6 * gate.p) : 0;
      gate.hum += (hum - gate.hum) * Math.min(1, 6 * dt);
      if (held && !this._held) {
        gate.early++;
        events.push({ type: 'gate-early', speed: p.speed, remaining: gate.opensAt - s.t });
      }
      this._held = held || (this._held && d < GATE_CUSHION * 1.6);
      if (held) this._cushion(p, dx, dy, d, depth, dt);
      return;
    }
    gate.hum += (0 - gate.hum) * Math.min(1, 3 * dt);
    if (!s.levelComplete && d < GATE_CUSHION && d > 1e-6) this._nudge(p, (-dx / d) * GATE_DRAW * dt, (-dy / d) * GATE_DRAW * dt);
  }

  _openGate(events) {
    const s = this.state;
    s.gate.phase = 'open'; s.gate.p = 1; s.gate.opensAt = s.gate.opensAt ?? s.t;
    this._gateLatched = true;
    s.gateOpen = true;
    events.push({ type: 'gate-open' });
  }

  _cushion(p, dx, dy, d, depth, dt) {
    const nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
    const out = p.vx * nx + p.vy * ny;                     // + leaving the gate
    let soak = 0;
    if (out < 0) soak = -out * Math.min(1, CUSHION_DAMP * depth * dt);
    else if (out > CUSHION_BOUNCE) soak = -(out - CUSHION_BOUNCE) * Math.min(1, CUSHION_DAMP * dt);   // soft: it gives back little
    const push = soak + CUSHION_PUSH * depth * depth * dt;
    // round the way it was already going (a head-on stone is turned to one side)
    const side = p.vx * -ny + p.vy * nx >= 0 ? 1 : -1;
    const swirl = CUSHION_SWIRL * Math.min(1, depth * 2) * side * dt;
    this._nudge(p, nx * push - ny * swirl, ny * push + nx * swirl);
  }

  _nudge(p, ax, ay) {
    p.vx += ax; p.vy += ay; p._sx += ax; p._sy += ay;
    p.speed = Math.hypot(p.vx, p.vy);
    p._asleep = false;
  }

  /** Knowledge bookkeeping, graduated reveal and bothy guidance. Runs once the resonance is final. */
  _handleAfterFire(poi, full, ev, events) {
    const k = this._knowledge;
    const e = k[poi.id] || (k[poi.id] = { heard: 0, woken: false, learned: [] });
    const chain = this._chainTypes();
    const blank = this.state.rule === 'blank';             // no errand there: the keys are the survey marks
    ev.inChain = !blank && chain.includes(poi.type);
    ev.keysTotal = chain.length;
    ev.keysSounding = this._keysSounding();
    ev.plain = [];
    ev.learnedNow = [];
    if (full) {
      e.woken = true;
      if (ev.inChain) { this._woken.add(poi.type); if (!blank) this.state.form = this._woken.size; }
    } else {
      e.heard++;
      const reveal = this.level.index === 0 || e.heard >= 2;
      const key = gestureOf(poi);
      if (reveal && !e.learned.includes(key)) { e.learned.push(key); ev.learnedNow.push(key); }
      if (e.learned.includes(key)) ev.plain.push(describeCondition(key, poi, this.level));
    }
    if (poi.type === 'bothy') this._bothyGuide(poi, events);
  }

  /** A bothy note tells the gesture of the nearest un-woken, unexplained POI of the first silent key. */
  _bothyGuide(bothy, events) {
    const chain = this._chainTypes();
    const pl = this.player, pois = this.pois.pois, pc = this.pois.centres, k = this._knowledge;
    for (let ci = 0; ci < chain.length; ci++) {
      const type = chain[ci];
      if (this.pois.isResonating(type)) continue;
      let best = -1, bestD = Infinity;
      for (let i = 0; i < pois.length; i++) {
        const p = pois[i];
        if (p.type !== type || p === bothy || p.high) continue;
        const e = k[p.id];
        if (e && (e.woken || e.learned.includes(gestureOf(p)))) continue;
        const d = Math.hypot(pl.x - pc[i].x, pl.y - pc[i].y);
        if (d < bestD) { bestD = d; best = i; }
      }
      if (best < 0) continue;
      const target = pois[best];
      const key = gestureOf(target);
      const e = k[target.id] || (k[target.id] = { heard: 0, woken: false, learned: [] });
      e.learned.push(key);
      const plain = describeCondition(key, target, this.level);
      const text = fmt(BANNER.bothyGuide, { place: target.name || target.id, plain: plain.charAt(0).toLowerCase() + plain.slice(1) });
      events.push({ type: 'bothy-guide', poi: bothy, target, key, text });
      return;
    }
  }

  /** @param {object} [built] a World already made for this level (the page builds them off the main thread) */
  loadLevel(index, built = null) {
    if (!built && !this._build) {
      throw new Error('buildWorld unavailable' + (defaultBuildError ? ': ' + defaultBuildError.message : ''));
    }
    const level = this.levels[index];
    if (!level) throw new Error('no such level ' + index);
    const world = built || this._build(level);
    this.levelIndex = index; this.level = level; this.world = world;
    this._gateLatched = false;
    const g = world.gate;
    this._gateCell = g ? { x: Math.floor(g.x), y: Math.floor(g.y) } : { x: -1, y: -1 };

    const sp = centre(world.spawn);
    const p = createPlayer(sp.x, sp.y);
    settlePlayer(p, world);
    p.contourIndex = Math.floor(p.elevation / world.contourInterval);
    this.player = p;

    this._knowledge = knowledgeFor(this.progress, level.id);
    const physics = level.physics || null;
    this.pois = new PoiSystem(world, { onFire: this._onFire, afterFire: this._afterFire }, { physics });
    const places = this.progress.structures || (this.progress.structures = {});
    this.structures = new Structures(world, places[level.id] || (places[level.id] = {}));
    this._env = { physics, solids: solidsOf(world).concat(this.structures.solids), t: 0 };
    this._woken = new Set();
    this._chainIdx = this._chainTypes().map((type) => {
      const idx = [];
      this.pois.pois.forEach((q, i) => { if (q.type === type) idx.push(i); });
      return idx;
    });
    this._bothyIdx = [];
    this.pois.pois.forEach((q, i) => { if (q.type === 'bothy') this._bothyIdx.push(i); });
    this._bothyNear = new Set();
    this._gateArmed = true; this._gateNearT = -1e9;
    this._held = false;
    this._stepN = 0;
    this.ground = new Ground(world, p);
    this._shockT = -9; this._late = null;
    this._gx = Math.floor(p.x / GRID_CELLS);
    this._gy = Math.floor(p.y / GRID_CELLS);
    const tod = startTimeOf(level);
    const season = seasonOf(level);   // normalised { dawn, day, dusk, night } shares (quarters without a season)

    this.state = {
      t: 0, dt: 0,
      levelIndex: index, level, world,
      player: p,
      timeOfDay: tod, phase: dayPhase(tod, season),
      season,                               // read-only: the renderer / score may use it (phaseBounds(season) etc.)
      day: 1,                               // +1 each time timeOfDay wraps past 1 (a full day cycle walked)
      events: [],
      proximity: [],
      resonance: this.pois.resonance,
      resonanceSeconds: this.pois.seconds,                 // the full length of a wake on this sheet
      gesture: null,                        // nearest gesture under way (or near): {poiId,type,kind,progress,primed}
      form: 0,                              // chain types woken so far this level (monotonic)
      awake: [],                            // [{poiId,type,t}] every POI woken this level: the map keeps its mark
      beat: null,                           // beat phase handed in with the input, if any
      power: null,                          // {kind, left, secs} while the stone is changed (loose.js)
      stanes: stanesOf(world).map((s) => ({ ...s, back: 0 })),   // back = when a taken one returns (state.t)
      sling: null,                          // {hx,hy,power} while the stone is drawn back
      gateOpen: false,
      // {phase:'shut'|'opening'|'open', p 0..1, opensAt (state.t seconds), seconds, from, to, hum 0..1, early}
      gate: {
        phase: 'shut', p: 0, opensAt: null, hum: 0, early: 0, from: null,
        seconds: openingSeconds(level.bpm || LEVEL_BPM[level.id]),
        to: g ? gateCentre(g) : null,
      },
      chainProgress: chainProgress(g, (type) => this.pois.isResonating(type)),
      knowledge: this._knowledge,
      structures: this.structures.state,    // per poiId: {hits, broken, visit, done, inside}
      timeScale: 1,                         // < 1 while the stone's time runs slow (inside a room)
      trail: [{ x: p.x, y: p.y }],
      fragments: this.progress.fragments,
      discovered: this.pois.discovered,
      levelComplete: false,
    };
    this.state.climb = 0;
    this._rise = { base: p.elevation, peak: p.elevation };
    this.rules = new Rules(level, world);
    this.rules.init(this.state);
    this._updateChainExtras(true);
    this._refreshProximity();
    return this.state;
  }

  /** remaining/count every call (cheap); nearest only every NEAREST_EVERY steps (or when forced). */
  /** state.climb: the tension of height gained since the last low point, let go when the stone tops out. */
  _height(p, events, dt) {
    const r = this._rise, z = p.elevation;
    if (z < r.base) r.base = r.peak = z;
    if (z > r.peak) r.peak = z;
    else if (r.peak - z > CREST_DROP) {
      if (this.state.climb > 0.25) events.push({ type: 'crest', gain: r.peak - r.base, elevation: r.peak });
      r.base = r.peak = z;
    }
    const want = clamp((r.peak - r.base - CLIMB_FLOOR) / CLIMB_FULL, 0, 1);
    this.state.climb += (want - this.state.climb) * (1 - Math.exp(-dt / (want > this.state.climb ? 0.3 : 0.45)));
  }

  _updateChainExtras(force) {
    const cp = this.state.chainProgress, res = this.pois.resonance, p = this.player, pc = this.pois.centres, pois = this.pois.pois;
    const blank = this.state.rule === 'blank';
    const doNearest = !blank && (force || this._stepN % NEAREST_EVERY === 0);   // a blank sheet points nowhere
    for (let i = 0; i < cp.length; i++) {
      const c = cp[i];
      let rem = 0;
      for (let r = 0; r < res.length; r++) {
        if (res[r].type === c.type) { const v = res[r].strength * this.pois.seconds; if (v > rem) rem = v; }
      }
      c.remaining = rem;
      c.held = rem > 0 && this.pois.lastKey() === c.type;          // the last key awake: it is not counting down
      const idx = this._chainIdx[i];
      c.count = idx.length;
      if (!doNearest) continue;
      let best = -1, bestD = Infinity, bestHigh = true;
      for (let j = 0; j < idx.length; j++) {
        // a `high` place counts for its key, but the arrows send nobody up to it while there is an easier one
        const high = !!pois[idx[j]].high;
        if (high && !bestHigh) continue;
        const q = pc[idx[j]];
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bestD || (bestHigh && !high)) { bestD = d; best = idx[j]; bestHigh = high; }
      }
      if (best < 0) { c.nearest = null; continue; }
      const q = pc[best];
      let n = c.nearest;
      if (!n) n = c.nearest = { poiId: '', name: '', x: 0, y: 0, dist: 0, bearing: 0 };
      n.poiId = pois[best].id; n.name = pois[best].name || pois[best].id;
      n.x = q.x; n.y = q.y; n.dist = bestD; n.bearing = Math.atan2(q.y - p.y, q.x - p.x);
    }
  }

  _refreshProximity() {
    const p = this.player, pc = this.pois.centres, pois = this.pois.pois;
    // keep the 3 nearest, sorted
    let a = null, b = null, c = null;
    for (let i = 0; i < pois.length; i++) {
      const d = Math.hypot(p.x - pc[i].x, p.y - pc[i].y);
      if (!a || d < a.dist) { c = b; b = a; a = { poi: pois[i], dist: d }; }
      else if (!b || d < b.dist) { c = b; b = { poi: pois[i], dist: d }; }
      else if (!c || d < c.dist) { c = { poi: pois[i], dist: d }; }
    }
    const out = [];
    if (a) out.push(a); if (b) out.push(b); if (c) out.push(c);
    this.state.proximity = out;
  }

  /** The pillar lets go: a shove along the way the stone is going. */
  _fling(p, boost) {
    const sp = Math.hypot(p.vx, p.vy), k = Math.min(MAX_SPEED, sp + boost) / sp;
    p.vx *= k; p.vy *= k; p._sx *= k; p._sy *= k; p.speed = sp * k;
  }

  /** The stones that change ours: taken by rolling through them. And the blows that carry through the ground. */
  _powers(s, p, dt, events) {
    if (s.power && (s.power.left -= dt) <= 0) { events.push({ type: 'power', kind: null, was: s.power.kind }); s.power = null; }
    if (!p.sunk && p.z < 4) for (const q of s.stanes) if (s.t >= q.back && Math.abs(q.x - p.x) < 2.8 && Math.abs(q.y - p.y) < 2.8) { q.back = s.t + STANE_BACK; const secs = POWERS[q.kind].secs; s.power = { kind: q.kind, left: secs, secs }; events.push({ type: 'power', kind: q.kind, x: q.x, y: q.y }); this._show(q.kind, s, p, events); }
    const kind = s.power && s.power.kind; let force = 0, r = 0;
    for (const e of events) {
      const f = e.type === 'land' ? e.impact : e.type === 'hit' ? Math.min(1, e.vn / 14) : e.type === 'sling' ? e.power * 0.8 : 0; if (!f || f <= force) continue;
      if (kind === 'thunner' && f > 0.12) { force = f; r = e.type === 'sling' ? 14 : 6 + 9 * f; } else if (kind === 'airn' && e.type === 'land' && f > 0.25) { force = f; r = 3 + 4 * f; } else if (kind === 'gless' && e.type !== 'sling' && f > 0.72) { force = 1; r = 12; } else if (e.type === 'land' && f > 0.7) { force = f; r = 3.5; }
    }
    if (!force || s.t - this._shockT < 0.4) return; this._shockT = s.t;
    const n = this.structures.blast(p.x, p.y, r, force, s.t, events); if (kind || n) events.push({ type: 'shock', kind: kind || null, x: p.x, y: p.y, r, power: force, n });
    if (kind === 'gless') { events.push({ type: 'power', kind: null, was: 'gless', burst: true }); s.power = null; }
  }

  /** a stone just changed does what it can do now, once, unasked */
  _show(kind, s, p, events) {
    if (kind === 'howe') popStone(p, 9, events);
    else if (kind === 'gless') { const v = Math.hypot(p.vx, p.vy), k = v > 0.5 ? Math.min(2, Math.max(v + 6, 14) / v) : 1; p.vx *= k; p.vy *= k; }
    else { const r = kind === 'thunner' ? 15 : 8, n = this.structures.blast(p.x, p.y, r, 1, s.t, events); events.push({ type: 'shock', kind, x: p.x, y: p.y, r, power: 1, n }); this._shockT = s.t; }
  }

  /** the way a push would go from where the stone is now */
  foresee(hx, hy, power, seconds, dt) { return slingPath(this.state.player, this.world, hx, hy, power, { pass: this._pass, env: this._env, seconds, dt }); }

  step(input, dt = 1 / 60) {
    const s = this.state;
    if (!s) throw new Error('loadLevel() first');
    input = input || ZERO_INPUT;
    const world = this.world, p = this.player;
    const events = [];
    s.events = events;
    s.dt = dt; s.t += dt;

    // --- the stone
    const prevCover = p.cover;
    this._env.t = s.t;
    this._env.tethers = this.pois.tethers(s.t);
    this._env.skimHelp = this.pois.skimHelp();
    const laid = this.structures.rails();
    const rails = laid.length ? this.ground.f.rails.concat(laid) : this.ground.f.rails;
    this._env.rails = rails.length ? rails : null;
    if (this.structures.skims().length) this._env.skimHelp = this.structures.skims().concat(this._env.skimHelp);
    s.beat = typeof input.beat === 'number' ? input.beat : null;
    const x0 = p.x, y0 = p.y;
    // the slingshot: held, the stone digs in; let go, it is pushed off. Let go in the air, it goes as it lands
    s.sling = input.draw && !p.sunk ? input.draw : null;
    if (s.sling) input = { ...input, grip: true };
    if (input.draw) this._late = null; if (input.fire) this._late = { ...input.fire, until: s.t + 1.5 };
    if (this._late && !p.airborne && !p.sunk) { const f = this._late; this._late = null; if (s.t < f.until) fireSling(p, world, f.hx, f.hy, f.power, events); }
    this._env.power = p.power = s.power ? s.power.kind : null;
    s.timeScale = this.structures.timeScale(p);
    stepPlayer(p, world, input, dt * s.timeScale, this._pass, events, this._env);
    this._powers(s, p, dt, events);
    // the ground's own instruments
    const pop = this.ground.update(s.t, p, events);
    if (pop) popStone(p, pop, events);
    p.resting = p.grip && !p.moving && !p.airborne && Math.hypot(+input.x || 0, +input.y || 0) < 0.05;
    if (p.cover !== prevCover) events.push({ type: 'cover', from: prevCover, to: p.cover });

    // --- time of day
    const prevTod = s.timeOfDay;
    s.timeOfDay = mod(s.timeOfDay + (dt / DAY_SECONDS) * (p.resting ? REST_TIME_MULT : 1), 1);
    if (s.timeOfDay < prevTod) s.day++;
    s.phase = dayPhase(s.timeOfDay, s.season);

    // --- contour crossings. index = line number (height = index * interval).
    // up i -> i+1 crosses line i+1; down i -> i-1 crosses line i. major when line % 5 === 0.
    const ci = Math.floor(p.elevation / world.contourInterval);
    if (ci !== p.contourIndex) {
      if (ci > p.contourIndex) {
        for (let i = p.contourIndex; i < ci; i++) {
          const line = i + 1, major = mod(line, 5) === 0;
          if (major) p.climb++;
          events.push({ type: 'contour', dir: 1, index: line, major, elevation: p.elevation, speed: p.speed });
          if (major) events.push({ type: 'climb', band: line / 5, dir: 1, grade: p.slope / CELL_METERS });
        }
      } else {
        for (let i = p.contourIndex; i > ci; i--) {
          const line = i, major = mod(line, 5) === 0;
          if (major) p.climb = 0;
          events.push({ type: 'contour', dir: -1, index: line, major, elevation: p.elevation, speed: p.speed });
          if (major) events.push({ type: 'climb', band: line / 5, dir: -1, grade: p.slope / CELL_METERS });
        }
      }
      p.contourIndex = ci;
    }

    this._height(p, events, dt);

    // --- 1 km grid crossings (lines every GRID_CELLS cells)
    const gx = Math.floor(p.x / GRID_CELLS), gy = Math.floor(p.y / GRID_CELLS);
    if (gx !== this._gx) {
      const dir = gx > this._gx ? 1 : -1;
      for (let i = this._gx; i !== gx; i += dir) {
        const line = dir > 0 ? i + 1 : i;
        events.push({ type: 'grid', axis: 'x', line, gx, gy, major: mod(line, 5) === 0 });
      }
      this._gx = gx;
    }
    if (gy !== this._gy) {
      const dir = gy > this._gy ? 1 : -1;
      for (let i = this._gy; i !== gy; i += dir) {
        const line = dir > 0 ? i + 1 : i;
        events.push({ type: 'grid', axis: 'y', line, gx, gy, major: mod(line, 5) === 0 });
      }
      this._gy = gy;
    }

    // --- artefacts: the places first, then the gestures (a place played through wakes its landmark)
    const wakes = this.structures.update(s.t, dt, p, x0, y0, events, input);
    for (const w of wakes) this.pois.wake(w.poiId, w.power, s.t, events);
    this.pois.update(s.t, dt, p, events);
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type !== 'poi' || !e.full) continue;
      if (!s.awake.some((a) => a.poiId === e.poi.id)) s.awake.push({ poiId: e.poi.id, type: e.poi.type, t: s.t });
      if (e.gesture === 'orbit' && p.speed > 1) this._fling(p, ORBIT_FLING);
    }
    s.gesture = this.pois.active(p, s.t);

    // --- gate chain
    const cp = s.chainProgress;
    this._stepN++;
    this.rules.update(s, events, this);
    const marks = s.rule === 'blank' ? this.rules.surveyed(s) : -1;
    for (let i = 0; i < cp.length; i++) cp[i].resonating = marks >= 0 ? marks > i : this.pois.isResonating(cp[i].type);
    this._updateChainExtras(false);
    if (marks >= 0) { s.form = marks; for (let i = 0; i < cp.length; i++) cp[i].remaining = cp[i].resonating ? resonanceSeconds(this.level) : 0; }
    this._stepGate(cp, dt, events);
    if (s.gateOpen && !s.levelComplete && world.gate) {
      const gc = gateCentre(world.gate);
      if (Math.hypot(p.x - gc.x, p.y - gc.y) <= GATE_RADIUS) {
        s.levelComplete = true;
        completeLevel(this.progress, this.levels, this.levelIndex);
        events.push({ type: 'level-complete', levelId: this.level.id });
      }
    }

    // --- walked route
    const tr = s.trail, last = tr[tr.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= TRAIL_SPACING) {
      if (tr.length >= TRAIL_CAP) tr.splice(0, 100);
      tr.push({ x: p.x, y: p.y });
    }

    // --- proximity hints: bothies and the gate
    for (let b = 0; b < this._bothyIdx.length; b++) {
      const i = this._bothyIdx[b], bp = this.pois.pois[i];
      if (this._bothyNear.has(bp.id)) continue;
      const kn = this._knowledge[bp.id];
      if (kn && (kn.woken || kn.heard > 0)) { this._bothyNear.add(bp.id); continue; }
      const c = this.pois.centres[i];
      if (Math.hypot(p.x - c.x, p.y - c.y) <= BOTHY_NEAR_RADIUS) {
        this._bothyNear.add(bp.id);
        events.push({ type: 'bothy-near', poi: bp });
      }
    }
    if (world.gate && this._chainTypes().length) {
      const gc = gateCentre(world.gate), gd = Math.hypot(p.x - gc.x, p.y - gc.y);
      if (this._gateArmed) {
        if (gd <= GATE_NEAR_RADIUS) {
          this._gateArmed = false; this._gateNearT = s.t;
          events.push({ type: 'gate-near', chain: this._chainTypes().slice(), open: s.gateOpen, opening: s.gate.phase === 'opening' });
        }
      } else if (gd > GATE_REARM_DIST && s.t - this._gateNearT >= GATE_REARM_SECONDS) this._gateArmed = true;
    }

    this._refreshProximity();
    return s;
  }
}
