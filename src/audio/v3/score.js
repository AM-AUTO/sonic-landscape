/**
 * The score: owns the rig, the sequencer for the current track and the POI instruments, and turns what the stone does
 * into what you hear. Everything is scheduled inside update() against ctx.currentTime (no timers).
 */
import { Rng } from '../../core/rng.js';
import { Rig, CHANNELS } from './rig.js';
import { Sequencer } from './sequencer.js';
import { Pieces, ORCHESTRA } from './pieces.js';
import { Ground } from './ground.js';
import { Outro } from './outro.js';
import { Places } from './places.js';
import { ALBUM, TRACKS } from './tracks/index.js';
import { LEVELS } from '../../world/levels/index.js';
import { melody, fold, ladder } from './notation.js';
import { snap } from './sequencer.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const db = (d) => Math.pow(10, d / 20);
const fin = (v, d) => (Number.isFinite(v) ? v : d);

/** per-track balance: channel gain multipliers (measured from renders), tape bed levels */
export const MIX = Object.freeze({
  corryvreckan: { level: 1, open: -1.5, gains: { lead: 1.4 }, duck: 0.3, tape: { hiss: 0.3, crackle: 0.32, wow: 0.55 } },
  cruachan:     { level: 0.84, open: 0.5, gains: { comp: 1.7, drums: 1, bass: 1.15, lead: 1.1 }, duck: 0.26, tape: { hiss: 0.08, crackle: 0.04, wow: 0.05 } },
  lyon:         { level: 1, tape: { hiss: 0.16, crackle: 0.12, wow: 0.2 } },
  rannoch:      { level: 1, gains: { comp: 1.4, bass: 1.05 }, tape: { hiss: 0.14, crackle: 0.22, wow: 0.18 } },
  cairngorm:    { level: 1.15, gains: { lead: 1.2, pad: 0.7 }, leadBright: 0.35, tape: { hiss: 0.2, crackle: 0, wow: 0.1 } },
  coe:          { level: 1, open: -0.5, gains: { bass: 1.3 }, bright: 0.1, tape: { hiss: 0.08, crackle: 0.16, wow: 0.08 } },
  cuillin:      { level: 0.84, open: -2, gains: { lead: 1.9, drums: 0.85, bass: 1.05, comp: 1.3 }, bright: 0.25, tape: { hiss: 0.05, crackle: 0.03, wow: 0.04 } },
  nevis:        { level: 0.89, open: -0.5, tape: { hiss: 0.24, crackle: 0.3, wow: 0.35 } },
});

/** every drum kit (and tempo) a track can reach for, so it can be baked before the needle drops */
export function kitsFor(track) {
  const seen = new Map();
  const add = (kit, bpm) => { if (kit) seen.set(kit + '@' + bpm, { kit, bpm }); };
  const tempos = new Set([track.bpm, ...Object.values(track.sections).map((S) => S.bpm).filter(Boolean)]);
  for (const bpm of tempos) {
    add(track.kit, bpm);
    if (track.drillKit) add('drill', bpm);
  }
  add((ORCHESTRA[track.id] || {}).kit, track.bpm);
  // the last side borrows a bar of every other record's drums at its doubled tempo
  if (track.final) for (const bpm of tempos) if (bpm !== track.bpm) for (const t of ALBUM) if (t !== track) add(t.kit, bpm);
  if (!track.kit) add('gabbro', track.bpm);            // the run-out groove of a record with no drums
  return [...seen.values()];
}

const trackOf = (levelDef) => TRACKS[levelDef.id] || ALBUM[((levelDef.index | 0) % ALBUM.length + ALBUM.length) % ALBUM.length];
/** the playing order is the levels' order: whoever reorders the levels reorders the record */
const LEVEL_ORDER = () => LEVELS.map((l) => l.id).filter((id) => TRACKS[id]);
const breathe = () => new Promise((r) => setTimeout(r, 0));    // only ever used to bake between frames, never to play

/** master level under the user's volume: keeps busy passages near -15 dBFS RMS and peaks well under -1 */
const HEADROOM = 0.95 * 0.89;

export class Score {
  constructor(engine, { voices, seed = 1, order = null } = {}) {
    this.engine = engine; this.ctx = engine.ctx; this.seed = seed >>> 0;
    this.order = order || LEVEL_ORDER();
    this.rig = new Rig(engine, voices, { seed: this.seed });
    this.logList = [];
    this.pieces = new Pieces(this.rig, { log: (e) => this.log(e), hush: (a, b) => this.hush(a, b) });
    this.ground = new Ground(this.rig, { log: (e) => this.log(e) });
    this.outro = new Outro(this);
    this.places = new Places(this.rig, { log: (e) => this.log(e) });
    this.pieces.places = this.places;
    this.seq = null; this.levelId = null; this.level = null; this.track = null;
    this.visits = 0; this.volume = 1; this.lastNow = 0; this.energy = 0;
    this.offline = typeof this.ctx.startRendering === 'function';
    this.jobs = new Map(); this.pending = null; this.ahead = null;
  }

  // ------------------------------------------------------------------ baking

  /** resumable bake jobs for a track's kits (none for voices that do not bake) */
  bakeJobs(track) {
    const B = this.rig.V.Breaks;
    if (!B || !B.warm) return [];
    return kitsFor(track).map(({ kit, bpm }) => {
      const o = this.rig.bakeOpts(kit, bpm), key = `${o.seed}:${bpm}:${kit}`;
      let job = this.jobs.get(key);
      if (!job) {
        const step = B.warm(o);
        job = (ms) => { const done = step(ms); if (done) this.jobs.delete(key); return done; };
        this.jobs.set(key, job);
      }
      return job;
    });
  }

  /** the record after / before this one in playing order, or null at the ends */
  neighbour(track, by) {
    const i = this.order.indexOf(track.id);
    return i < 0 ? null : TRACKS[this.order[i + by]] || null;
  }

  /** during a run-out, bake the next record's kits a few milliseconds per frame */
  warmAhead() {
    if (this.offline || !this.seq) return;
    if (this.seq.section !== 'runout') return;
    if (!this.ahead) {
      const next = this.neighbour(this.track, 1);
      this.ahead = next ? this.bakeJobs(next) : [];
    }
    if (this.ahead.length && this.ahead[0](3)) this.ahead.shift();
  }

  log(e) {
    this.logList.push(e);
    if (this.logList.length > 3000) this.logList.splice(0, 500);
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1.5, Number.isFinite(v) ? v : 1));
    if (!this.lifted) this.engine.fx.master.setGain(this.volume * HEADROOM);
  }

  // ------------------------------------------------------------------ levels

  /**
   * Bring a level's record to the deck. Resolves when it is playing: at once offline or when everything is already
   * baked, otherwise after the kits have been baked a few milliseconds at a time (the previous record plays on).
   */
  setLevel(levelDef) {
    if (!levelDef) return Promise.resolve();
    const id = levelDef.id;
    if (this.pending && this.pending.id === id) return this.pending.promise;
    if (this.seq && id === this.levelId) { this.level = levelDef; this.pending = null; return Promise.resolve(); }
    const track = trackOf(levelDef);
    const jobs = this.bakeJobs(track);
    if (this.offline || !jobs.length) {
      for (const job of jobs) job(1e9);
      this.pending = null;
      this.start(levelDef, track);
      return Promise.resolve();
    }
    const pending = { id, promise: null };
    this.pending = pending;
    pending.promise = (async () => {
      for (const job of jobs) while (this.pending === pending && !job(6)) await breathe();
      if (this.pending !== pending) return;            // another level was asked for in the meantime
      this.pending = null;
      this.start(levelDef, track);
    })().catch((e) => {
      if (this.pending === pending) this.pending = null;
      this.rig.errors.push(String((e && e.stack) || e));
    });
    return pending.promise;
  }

  start(levelDef, track) {
    const id = levelDef.id;
    const i = this.order.indexOf(track.id);
    const now = this.ctx.currentTime;
    let t0 = now + 0.12;
    const old = this.seq;
    if (old && old.pulse) {
      // the new record starts on the beat the last one's run-out groove was already tapping
      const p = old.pulse;
      while (p.t < t0) p.t += p.period;
      if (p.t - now < 2) t0 = p.t;
    }
    if (old) this.rig.allOff(t0);
    this.levelId = id; this.level = levelDef; this.track = track; this.visits++;
    const rng = new Rng((this.seed ^ Math.imul(i + 1, 2654435761) ^ Math.imul(this.visits, 40503)) >>> 0);
    this.rig.leadBright = (MIX[track.id] || {}).leadBright || 0;
    this.rig.duckTo = (MIX[track.id] || {}).duck || null;
    this.rig.noiseKind = (track.noise || {}).kind || 'climb';
    const next = this.neighbour(track, 1), before = this.neighbour(track, -1);
    this.seq = new Sequencer(this.rig, track, {
      rng, album: TRACKS, order: this.order, nextBpm: next ? next.bpm : null, final: i >= 0 ? i === this.order.length - 1 : !!track.final,
      ghost: before && before.id, log: (e) => this.log(e),
      hooks: {
        onRestore: (t) => this.restore(t),
        onSection: (name, prev, t, S) => this.scene(name, prev, t, S),
        onChord: (chord, t, dur) => this.onChord(chord, t, dur),
        onBar: (info) => { this.pieces.onBar(info); this.places.onBar(info); },
        onLift: (t) => this.lift(t),
      },
    });
    this.seq.start(t0);
    this.pieces.setTrack(track, this.seq);
    this.ground.reset(track, this.seq);
    this.outro.reset();
    this.places.setTrack(track, this.seq);
    this.lie = 0; this.settled = null;
    // the kits are baked: build their players now, not in the middle of a bar
    for (const k of kitsFor(track)) this.rig.kit(k.kit, k.bpm);
    this.ahead = null;
    this.notes = { call: melody(track.theme.call), answer: melody(track.theme.answer) };
    this.cursor = { call: 0, answer: 0 };
    this.leadT = 0; this.tickT = 0; this.woken = new Set(); this.compN = 0;
    this.gateOpen = false; this.complete = false; this.lifted = false;
    this.cover = null; this.dir = 1; this.airSince = null; this.graining = false;
    this.rig.gains = {}; this.rig.cuts = {};
    this.engine.fx.master.setGain(this.volume * HEADROOM, now);
    this.log({ t: t0, kind: 'track', id: track.id, bpm: track.bpm });
  }

  scene(name, prev, t, S) {
    const fx = this.engine.fx, bpm = this.seq.bpm;
    const fx0 = S.fx || {};
    const [a, b] = String(fx0.delay || '3/16').split('/').map(Number);
    this.rig.safe(() => {
      fx.reverb.setSize(fx0.size || 4, name === 'peak' ? 0.5 : 1.5, t);
      fx.reverb.setDamp(fx0.damp || (this.track.id === 'cairngorm' || this.track.id === 'lyon' ? 4800 : 7500), t);
      fx.delay.setTime((a / b) * 4 * (60 / bpm), t, 0.05);
      fx.delay.setFeedback(fx0.fb ?? 0.45, t);
      fx.delay.setTone(fx0.tone || (this.track.id === 'cuillin' ? 5200 : this.track.id === 'cairngorm' ? 2000 : 3200), t);
    });
    this.restore(t, S);
    // the air above 7 kHz follows the arc: nearly shut while wandering, open at the climax
    const brittle = this.track.id === 'rannoch' ? 0.15 : 0;
    this.air = { wander: 0.1, runout: 0.15, peak: 0.75 }[name] ?? Math.min(0.6, 0.12 + 0.4 * (S.bright || 0.4));
    this.air = Math.min(1, this.air + brittle + (S.violent ? 0.2 : 0));
    this.rig.kitAir(this.air, t);
    const crunch = fx0.crunch || 0;
    const lift = (MIX[this.track.id] || {}).bright || 0;
    this.rig.fmCC('comp', { crunch: crunch, bright: Math.min(1, 0.35 + lift + 0.35 * (S.bright || 0.4)) }, t);
    this.rig.fmCC('lead', { crunch: crunch * 0.6, bright: Math.min(1, 0.35 + lift + 0.35 * (S.bright || 0.4)) }, t);
    this.rig.fmCC('bass', { crunch: crunch * 0.7 }, t);
    if (name === 'peak') {
      this.seq.arrive(t, this.seq.track.chords.main[0], true);
    }
  }

  /** put the channels' sends and dirt back to what the section asks for (after a cut, a dry passage or a stuck bar) */
  restore(t, S = (this.seq && this.seq.S) || {}) {
    const crunch = (S.fx && S.fx.crunch) || 0, hot = S.violent ? 1 : 0;
    const base = (name) => ({ reverb: CHANNELS[name].reverb, delay: CHANNELS[name].delay });
    this.rig.sends('drums', { ...base('drums'), crush: crunch * 0.55, drive: crunch * 0.3 + hot * 0.3 }, t);
    this.rig.sends('bass', { ...base('bass'), crush: 0, drive: crunch * 0.4 + hot * 0.15 }, t);
    this.rig.sends('lead', { ...base('lead'), crush: 0, drive: 0 }, t);
    this.rig.sends('comp', { ...base('comp'), crush: 0, drive: hot * 0.2 }, t);
    this.wasAir = this.wasWater = this.wasWood = undefined;
  }

  onChord(chord, t) {
    const s = this.rig.stylus;
    if (!s || this.lifted) return;
    const midis = [fold(chord.bass, 40, 52), ...chord.pad.slice(1).map((m) => fold(m, 64, 83))];   // the stone's resonances keep above the low middle
    this.rig.safe(() => s.setHarmony(midis, t, 0.09));
  }

  // ------------------------------------------------------------------ the frame

  update(state) {
    if (!state) return;
    if (state.level && state.level.id !== this.levelId) this.setLevel(state.level);
    if (this.pending) {                                   // still baking: let the old record's groove run on
      if (this.seq) this.seq.schedule(this.ctx.currentTime);
      return;
    }
    if (!this.seq) return;
    const now = this.ctx.currentTime;
    const dt = clamp(now - this.lastNow, 0, 0.25); this.lastNow = now;
    const seq = this.seq, p = state.player || {};
    const speed = fin(p.speed, 0);
    const target = clamp((speed - 1) / 8, 0, 1);
    this.energy += (target - this.energy) * (1 - Math.exp(-dt / (target > this.energy ? 0.5 : 2)));
    seq.energy = this.energy;
    const playback = state.playback && state.playback.sample ? state.playback : null;
    seq.stillT = fin(p.still, speed < 0.3 ? 1 : 0);
    seq.air = !!p.airborne;

    // the form: what has been woken, the gate, the end
    const chain = (state.level && state.level.gate && state.level.gate.chain) || (state.chainProgress || []).map((c) => c.type);
    const form = fin(state.form, this.woken.size);
    for (let i = 0; i < chain.length && this.woken.size < form; i++) this.woken.add(chain[i]);
    for (const ev of state.events || []) this.event(ev, state, now, chain);
    seq.chainLen = chain.length;
    if (state.gate && state.gate.phase === 'opening' && !this.gateOpen && !this.complete) this.opening(state, now);
    if (state.gateOpen && !this.gateOpen) this.openGate(now);
    if (state.levelComplete && !this.complete) this.finish(now);
    seq.woken = this.woken;
    seq.form = Math.max(form, this.woken.size);
    seq.gateOpen = this.gateOpen; seq.complete = this.complete;
    seq.bend = this.magnet(state);
    this.lies(state, now);

    this.pieces.near = playback ? null : this.nearest(state);
    // the record: it plays over the peak, and its end is where the run-out may begin
    if (playback) seq.recording = true;
    else if (seq.recording) { seq.recording = false; seq.recordDone = true; }
    if (playback) {
      const s = playback.sample;
      this.energy = clamp((fin(s.speed, 0) - 1) / 8, 0, 1);
      seq.energy = this.energy; seq.stillT = 0; seq.air = false;
      this.outro.frame(playback, now);
    } else this.outro.end();
    seq.schedule(now);
    this.pieces.update(state, now);
    this.places.update(state, now);
    if (!this.lifted) this.continuous(playback ? this.replayed(state, playback.sample) : state, now);
    this.warmAhead();
  }

  event(ev, state, now, chain) {
    const t = now + 0.012;
    switch (ev.type) {
      case 'contour':
        this.contour(ev, state, now);
        // a sim without its own climb events: the index contours going up are the steps
        if (ev.major && ev.dir > 0 && !Number.isFinite(state.climb)) this.places.climbEvent({ dir: 1, band: ev.index }, now);
        break;
      case 'land': this.land(ev, now); break;
      case 'hop': this.rig.hit(this.kit(), 'hat', t, 0.35); break;
      // a structure's own parts speak for themselves
      case 'hit': if (ev.part === undefined) { this.clank(ev, t); this.pieces.hit(ev, t); } break;
      case 'part': this.places.part(ev, t); break;
      case 'structure': this.places.structure(ev, t, state); break;
      case 'climb': this.places.climbEvent(ev, now); break;
      case 'gesture': this.pieces.gesture(ev, t); break;
      case 'skim': this.pieces.skim(ev, t); break;
      case 'cross': if (!this.complete) this.ground.cross(ev, now); break;
      case 'zone': if (!this.complete) this.ground.zone(ev, now); break;
      case 'sink': this.rig.riser(t, 0.9, { f0: 2600, f1: 90, gain: 0.3, q: 3 }); this.rig.sub(t + 0.9, this.pieces.root(), 0.8, 0.5); break;
      case 'float': this.rig.riser(t, 0.7, { f0: 120, f1: 1400, gain: 0.14, q: 3 }); break;
      case 'poi': {
        const type = ev.poi && ev.poi.type;
        this.pieces.fire(ev, t);
        if (ev.full && type && (chain.includes(type) || ev.inChain)) {
          if (!this.woken.has(type)) this.log({ t, kind: 'joins', type });
          this.woken.add(type);
        }
        break;
      }
      case 'chain': {
        const c = this.seq.chord || this.track.chords.main[0];
        this.rig.chord('layer', { voice: 'strings' }, c.stab, this.seq.nextGrid(t, 4), this.seq.barDur, 0.35, { attack: 0.3, bright: 0.7 });
        break;
      }
      case 'gate-open': if (!this.gateOpen) this.openGate(now); break;
      case 'gate-early': {
        // a stone thrown back off the shut gate: the floor answers on the common tone
        const hard = clamp(fin(ev.speed, 3) / 8, 0.2, 1);
        this.rig.sub(t, 33, 0.7, 0.35 + 0.4 * hard);
        this.rig.note('layer', { voice: 'fm', patch: 'clank' }, 57, t, 0.3, 0.3 + 0.4 * hard);
        break;
      }
      case 'level-complete': if (!this.complete) this.finish(now); break;
      case 'bothy-near': case 'bothy-guide': {
        const n = this.notes.call;
        const g = this.seq.nextGrid(t, 4);
        for (let i = 0; i < Math.min(3, n.length); i++) this.rig.note('piece', this.track.parts.theme.voice === 'acid' ? { voice: 'keys' } : { voice: 'keys' }, n[i].midi, g + i * this.seq.sd * 3, this.seq.sd * 6, 0.24);
        break;
      }
      default: break;
    }
  }

  /** during the record the stylus reads the recorded journey instead of the stone (which has stopped) */
  replayed(state, s) {
    const spin = typeof s.spin === 'number' ? s.spin : s.spin && s.spin.rate;
    return {
      ...state,
      player: {
        x: s.x, y: s.y, elevation: s.elev ?? s.elevation, speed: fin(s.speed, 3), still: 0, vz: s.vz, cover: s.cover, slip: s.slip, airborne: false,
        spin: { rate: 1.8 * fin(spin, fin(s.speed, 3) / 0.55) }, racing: true,
      },
    };
  }

  kit() { return this.track.kit ? this.rig.kit(this.track.kit, this.seq.bpm) : null; }

  /** crossing contours plays the written tune: the call going up, the answer coming down */
  contour(ev, state, now) {
    const seq = this.seq;
    if (this.complete || this.lifted) return;
    const sd = seq.sd;
    const c = seq.chord || this.track.chords.main[0];
    if (!ev.major || seq.stating || seq.cut) {
      // a quiet comping tick on a chord tone (also while the record is stating its tune, or has cut to something bare)
      if (now - this.tickT < sd * 2) return;
      this.tickT = now;
      const P = this.track.parts.comp;
      const m = c.stab[this.compN++ % c.stab.length];
      this.rig.note('comp', P, m, seq.nextGrid(now + 0.008, 1), sd * 0.8, (P.vel || 0.3) * (0.34 + 0.35 * this.energy), { env: 'tick' });
      return;
    }
    const which = ev.dir < 0 ? 'answer' : 'call';
    const list = this.notes[which];
    const at = Math.max(seq.nextGrid(now + 0.008, 1), this.leadT + sd * 0.9);
    if (at > now + sd * 4 + 0.1) return;                    // never let a queue of notes trail behind the stone
    const at16 = seq.nextGrid(at - 0.004, 1);
    this.leadT = at16;
    const n = list[this.cursor[which]++ % list.length];
    seq.playerLeadBar = seq.bar;
    const P = seq.leadPart(), oct = (seq.S && seq.S.leadOct) || 0, midi = snap(n.midi, seq.chord) + oct;
    const dur = Math.max(2, Math.min(12, n.dur)) * sd;
    const vel = Math.min(1, P.vel * (1 + 0.25 * this.energy));
    const opts = { bright: 0.5 + 0.4 * this.energy, detune: seq.bend || 0, attack: 0.03 };
    this.rig.note('theme', P, midi, at16, dur, vel, opts);
    if (P.pair) this.rig.note('comp', P, midi, at16 + 0.014, dur, vel * 0.3);
    if (this.woken.has('bothy')) this.rig.note('layer', { voice: 'fm', patch: 'glassEP' }, midi - 12, at16, dur, vel * 0.4);
    this.log({ t: at16, kind: 'theme', phrase: which, by: 'player', midi });
  }

  clank(ev, t) {
    const c = this.seq.chord || this.track.chords.main[0];
    const impact = clamp(fin(ev.impact, 0.5), 0.1, 1);
    const m = fold(c.stab[(this.compN++) % c.stab.length], 52, 72);
    this.rig.note('piece', { voice: 'fm', patch: 'clank' }, m, t, 0.3 + impact * 0.4, 0.25 + 0.6 * impact);
    this.rig.hit(this.kit(), 'rim', t, 0.3 + 0.55 * impact);
  }

  land(ev, now) {
    const seq = this.seq;
    const impact = clamp(fin(ev.impact, 0.4), 0, 1);
    // quantise only if the grid is very close ahead
    const g = seq.nearestGrid(now);
    const t = g >= now && g - now <= 0.04 ? g : now + 0.006;
    const c = seq.chord || this.track.chords.main[0];
    const root = fold(c.bass, 31, 43);
    const kit = this.kit();
    if (kit) this.rig.hit(kit, 'kick', t, 0.35 + 0.65 * impact);
    this.rig.sub(t, root, 0.25 + 0.7 * impact, 0.2 + 0.65 * impact);
    if (!kit) this.rig.note('layer', { voice: 'fm', patch: 'gong' }, root + 12, t, 1.5, 0.15 + 0.3 * impact);
    if (ev.onBeat) {
      if (impact > 0.45 && kit) this.rig.hit(kit, 'crash', t, 0.4 + 0.45 * impact);
      else if (kit) { this.rig.hit(kit, 'snare', t, 0.45); this.rig.hit(kit, 'snare', t + 0.028, 0.7); }
      else this.rig.note('piece2', { voice: 'fm', patch: 'bell' }, fold(c.stab[0], 55, 70), t, 2, 0.4);
    }
    if (impact > 0.6) this.rig.duck(0.35 * impact, t);
    this.log({ t, kind: 'land', impact, onBeat: !!ev.onBeat });
  }

  /** the gate has started to open: lay the bar lines so that its opening falls on a downbeat */
  opening(state, now) {
    const g = state.gate, seq = this.seq;
    let left = g.opensAt - state.t;
    if (!(left >= 0 && left < 45)) left = (1 - clamp(fin(g.p, 0), 0, 1)) * fin(g.seconds, 16);
    const openT = now + left;
    if (seq.openT === null) {
      seq.openT = openT; seq.align(openT);
      this.log({ t: now, kind: 'opening', seconds: left });
    } else if (Math.abs(openT - seq.openT) > 0.12) {     // the game was held up: follow it
      seq.openT = openT;
      if (openT - seq.tNext > seq.barDur * 0.5) seq.align(openT);
    }
  }

  openGate(now) {
    const seq = this.seq;
    this.gateOpen = true;
    // the peak starts on a downbeat: the one already laid for this moment, or one made now
    if (seq.section !== 'peak' && (seq.openT === null || seq.openT - now > 0.2)) { seq.openT = now + 0.05; seq.align(seq.openT); }
    this.log({ t: now, kind: 'gate-open' });
  }

  /**
   * How long the record should play, asked as it starts: at least 14 s, long enough that eight bars of peak have been
   * heard in all, at most 28 s, in whole bars.
   */
  recordSeconds() {
    const seq = this.seq;
    if (!seq || seq.final) return 14;
    const bar = 240 / seq.bpm;
    const bars = Math.min(Math.floor(28 / bar + 1e-6), Math.max(Math.ceil(14 / bar - 1e-6), 8 - seq.peakBars));
    return bars * bar;
  }

  finish(now) {
    this.complete = true;
    this.seq.completeT = now;
    // across the line: a blow and the common tone, over a peak that carries on
    const t = this.seq.nextGrid(now + 0.01, 4);
    if (!this.seq.final) {
      const first = this.track.chords.main[0];
      this.rig.sub(t, fold(first.bass, 31, 43), 1.5, 0.55);
      this.rig.note('piece', { voice: 'fm', patch: 'brass' }, 69, t, this.seq.barDur, 0.45);
      this.rig.hit(this.kit(), 'crash', t, 0.6);
    }
    this.log({ t, kind: 'level-complete' });
  }

  lift(t) {
    this.lifted = true;
    if (this.rig.tape) this.rig.safe(() => this.rig.tape.lift(t));
    if (this.rig.stylus) this.rig.safe(() => { this.rig.stylus.drive({ rate: 0, pos: 0.5, dir: 1, slip: 0, level: 0, air: 0 }, t); this.rig.stylus.freeze(false, t); });
    this.rig.wind(0, 0, t);
    // and then nothing
    this.rig.safe(() => this.engine.fx.master.setGain(0, t + 1.6));
  }

  /** a composed silence: the whole record stops between a and b */
  hush(a, b) {
    const m = this.engine.fx.master;
    this.rig.safe(() => { m.setGain(0, Math.max(a, this.ctx.currentTime)); m.setGain(this.volume * HEADROOM, Math.max(b - 0.012, this.ctx.currentTime + 0.01)); });
  }

  // ------------------------------------------------------------------ continuous controls

  continuous(state, now) {
    const seq = this.seq, p = state.player || {}, track = this.track, rig = this.rig;
    const S = seq.S || track.sections.wander;
    const mix = MIX[track.id];
    const speed = fin(p.speed, 0);
    const s = clamp(speed / 10, 0, 1);
    const e = this.energy;
    const air = !!p.airborne;
    const still = seq.stillT;
    const strip = still > 2 && seq.section !== 'runout';
    const solo = seq.bothy;
    // a written breakdown drops well under the music around it
    const inBrk = !!(seq.grain && now >= seq.grain.from && now < seq.grain.to);
    // the last record replays the album at full strength, whatever the run-out around it is doing
    const onSheets = seq.final && seq.holding;
    const trim = db(fin(onSheets ? track.sections.peak.trim : S.trim, 0) - (strip ? 3 : 0) - (inBrk ? 4 : 0)) * mix.level;
    const t = now + 0.01;
    // the run at the gate is held well under what it opens onto (every channel, the stone too), rising as it goes;
    // on the downbeat everything comes back at once
    const opening = seq.section === 'opening';
    const all = opening ? db(-3 + 1.5 * clamp(seq.rise || 0, 0, 1) + (mix.open || 0)) : 1;
    if (this.wasOpening && !opening) this.fastUntil = now + 0.6;
    this.wasOpening = opening;
    const fast = now < (this.fastUntil || 0);
    const lv = (name, mul, tc) => rig.level(name, CHANNELS[name].gain * mul * all * ((mix.gains && mix.gains[name]) || 1), t, fast ? 0.025 : tc);

    // on the record the band makes room: the journey's marks and the stylus come through in front of it
    const rec = seq.recording && !seq.final ? 1 : 0;
    const carve = (k) => (rec ? k : 1);
    lv('whistle', trim * carve(0.75) * (solo ? 0.2 : strip ? 0.7 : 1), 0.3);
    rig.hum(state.gate && state.gate.phase !== 'open' ? fin(state.gate.hum, 0) : 0, t);
    lv('drums', trim * (air ? 0.3 : 1) * (solo ? 0 : strip ? 0.22 : 1), air || solo ? 0.05 : strip ? 0.3 : 0.12);
    lv('bass', trim * (air ? 0.6 : 1) * (solo || strip ? 0 : 1), strip ? 0.8 : solo ? 0.15 : 0.1);
    lv('pad', trim * carve(0.65) * (1 - 0.2 * s) * (strip ? 0.6 : 1) * (solo ? 0.35 : 1), 0.4);
    lv('tex', trim, 0.3);
    lv('lead', trim * carve(0.85) * (solo ? 1.15 : strip ? 0.7 : 1), 0.2);
    lv('comp', trim * carve(0.6) * (solo || strip ? 0 : 1), strip ? 0.6 : 0.15);
    lv('acid', trim * (solo || strip ? 0 : 1) * (air ? 0.6 : 1), strip ? 0.6 : 0.1);
    lv('kitp', strip ? 0 : Math.max(0.75, trim), 0.2);   // the small events stay up front, even while wandering
    lv('piece', mix.level * (rec ? 1.4 : 1), 0.3);
    lv('piece2', mix.level, 0.3);
    lv('place', mix.level, 0.2);       // what the stone strikes is always as loud as it was struck
    lv('ring', trim * (solo ? 0.4 : 1), 0.3);
    lv('beacon', mix.level * (solo ? 0.6 : 1), 0.2);
    // the stylus sits under the music and comes to the front as the stone gets going
    // the stone is not part of the arrangement: it follows the section level only gently
    // on the record the journey itself is the lead voice
    const grain = seq.grain && now >= seq.grain.from && now < seq.grain.to ? (now - seq.grain.from) / (seq.grain.to - seq.grain.from) : -1;
    const front = p.racing ? 1.5 : (0.38 + 0.4 * s * s + 0.18 * s) * (solo ? 0.15 : 1) * (strip ? 0.45 : 1) * Math.pow(trim, 0.65) * (grain >= 0 ? 1.9 : 1);
    lv('harm', front, 0.15);
    lv('ground', front, 0.15);
    lv('drone', trim * carve(0.7) * (strip ? 0.6 : 1) * (solo ? 0.35 : 1), 0.4);
    lv('grain', Math.max(0.6, Math.pow(trim, 0.5)) * mix.level, 0.3);
    this.grains(grain, t);

    rig.cutoff('drums', air ? 750 : 5000 + 13000 * clamp(0.3 + e + 0.4 * S.bright, 0, 1), t, air ? 0.04 : 0.15);
    const snow = p.cover === 5, water = p.cover === 7 || p.cover === 8, wood = p.cover === 6;
    rig.cutoff('pad', strip ? 1700 : clamp(1400 + 14000 * clamp(S.bright * 0.75 + e * 0.45, 0, 1), 900, snow ? 4200 : 18000), t, 0.5);
    rig.cutoff('comp', clamp(2500 + 15000 * clamp(S.bright * 0.6 + e * 0.5, 0, 1), 900, snow ? 5200 : 18000), t, 0.3);
    if (air !== this.wasAir || water !== this.wasWater || wood !== this.wasWood) {
      // off the ground the delay throws open; water and wood colour it lightly
      rig.sends('lead', { delay: air ? 0.75 : 0.26 + (water ? 0.16 : 0), reverb: 0.3 + (wood ? 0.14 : 0) }, t, 0.04);
      rig.sends('comp', { delay: air ? 0.65 : 0.18 + (water ? 0.14 : 0) }, t, 0.04);
      rig.sends('pad', { delay: air ? 0.3 : 0.06, reverb: 0.45 + (wood ? 0.1 : 0) }, t, 0.06);
      this.wasAir = air; this.wasWater = water; this.wasWood = wood;
    }

    // the stylus: the stone reads the land
    const st = rig.stylus;
    if (st) rig.safe(() => {
      const ice = !!(this.level && this.level.physics && this.level.physics.ice);
      if (p.cover !== this.cover) { this.cover = p.cover; st.setMaterial(p.cover | 0, t, { ice }); }
      const elev = (state.level && state.level.elevation) || { min: 0, max: 1300 };
      const spin = fin(p.spin && p.spin.rate, speed / 0.55);
      const vz = fin(p.vz, 0);
      if (vz > 0.6) this.dir = -1; else if (vz < -0.6) this.dir = 1;
      const moving = speed > 0.25;
      // the grain rate runs the whole written range: 4/s barely moving to 80/s flat out
      const R = rig.V.Stylus && rig.V.Stylus.rateFor;
      st.drive({
        rate: !moving ? 0 : R ? R(clamp((spin - 1) / 17, 0, 1)) : spin * 3.6,
        top: clamp(0.6 * (this.air ?? 0.3) + 0.35 * e, 0, 1),
        scatter: -1,
        pos: clamp((fin(p.elevation, 0) - elev.min) / Math.max(1, elev.max - elev.min), 0, 1),
        dir: this.dir,
        slip: clamp(fin(p.slip, p.sliding ? 1 : 0), 0, 1),
        level: moving ? clamp(0.45 + speed / 10, 0, 1.4) : Math.max(0, 0.3 * (1 - still / 4)),
        air: air ? 1 : 0,
      }, t);
      st.freeze((!moving && still > 0.2 && still < 5) || this.pieces.freezeUntil > now, t);
    });

    const bed = mix.tape;
    if (rig.tape) {
      const k = (strip ? 1.45 : 1) * (seq.section === 'peak' ? 0.6 : 1) * (solo ? 0.7 : 1);
      const top = this.air ?? 0.3;
      const key = track.id + ':' + k + ':' + top;
      if (key !== this.tapeKey) { this.tapeKey = key; rig.safe(() => rig.tape.set({ hiss: Math.min(1, bed.hiss * k), crackle: Math.min(1, bed.crackle * k), wow: bed.wow, top }, t)); }
    }
    const phys = this.level && this.level.physics;
    const wind = track.wind ? (S.wind ?? 0.5) * 0.5 : phys && phys.wind ? 0.14 : 0;
    rig.wind(wind * trim, s, t);
  }

  /**
   * The grain solo of a written breakdown: the last moments of the band, held and played as grains, sparse and long at
   * first (4/s, 250 ms) thickening to a swarm (80/s, 15 ms) with the pitch scatter opening.
   */
  grains(u, t) {
    if (u < 0) {
      if (this.graining) { this.graining = false; const c = this.rig.cloud(); if (c) this.rig.safe(() => { c.stop(t, 0.25); c.freeze(false, t + 0.25); }); }
      return;
    }
    const c = this.rig.cloud();
    if (!c) return;
    this.rig.safe(() => {
      if (!this.graining) { c.freeze(true, t); this.graining = true; this.log({ t, kind: 'grains' }); }
      c.play({
        pos: 0.95 - 0.5 * u, spray: 0.05 + 0.3 * u, size: 0.25 * Math.pow(0.06, u), density: 4 * Math.pow(20, u),
        pitch: 0, pitchSpray: 12 * u, scale: [0, 7], reverse: 0.2 + 0.3 * u, spread: 0.5 + 0.5 * u, level: 0.45 + 0.3 * u, attack: 0.01,
      }, t);
    });
  }

  /** Cuillin, while the map lies: the record drifts out of tune with it, and comes true where it settles */
  lies(state, now) {
    let lie = 0, settled = null;
    if (state.rule === 'lies') {
      const L = state.lie;
      lie = clamp(Number.isFinite(L) ? L : L && Number.isFinite(L.strength) ? L.strength : this.magnet(state) / 70, 0, 1);
      settled = L && Number.isFinite(L.settled) ? L.settled : 0;
    }
    const was = this.lie || 0;
    this.lie = lie;
    const seq = this.seq;
    if (lie > 0.02) { seq.bend = Math.max(seq.bend || 0, lie * 60); this.rig.tune = -0.38 * lie; }   // everything goes flat together but the A
    else if (was > 0.02) this.rig.tune = 0;
    // a key has been woken and the sheet has come a step truer: say so, in tune
    if (settled !== null && this.settled !== null && settled > this.settled + 0.01) {
      const t = seq.nextGrid(now + 0.02, 2), tune = this.rig.tune;
      this.rig.tune = 0;
      for (const [m, at] of [[57, 0], [64, 0.09], [69, 0.18]]) this.places.strike('lithophone', m, t + at, 0.6);
      this.rig.tune = tune;
      this.log({ t, kind: 'true', settled });
    }
    this.settled = settled;
  }

  /** read-only: where the finale is at audio time t, or null */
  finaleCue(t) {
    const seq = this.seq;
    return seq && seq.final && seq.cueAt ? seq.cueAt(t) : null;
  }

  magnet(state) {
    const m = this.level && this.level.physics && this.level.physics.magnet;
    const p = state.player;
    if (!m || !p) return 0;
    let k = 0;
    for (const z of m) {
      const d = Math.hypot(p.x - z.x, p.y - z.y);
      if (d < z.r) k += (1 - d / z.r) * Math.min(2, Math.abs(fin(z.strength, 1)));
    }
    return Math.min(70, k * 45);
  }

  /** the nearest place not yet played, for the pre-echo */
  nearest(state) {
    const list = state.proximity || [];
    for (const x of list) {
      if (!x.poi || x.dist > 25) continue;
      const known = state.knowledge && state.knowledge[x.poi.id];
      if (known && known.woken) continue;
      if (x.dist < 3.5) continue;
      return { type: x.poi.type, dist: x.dist };
    }
    return null;
  }

  clock() {
    if (!this.seq) return { bpm: 0, beat: 0, phase: 0, bar: 0, section: null };
    return this.seq.clock(this.ctx.currentTime);
  }

  dispose() {
    this.rig.dispose();
  }
}
