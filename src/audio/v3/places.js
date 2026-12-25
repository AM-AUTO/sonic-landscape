/**
 * Round 4: the landmarks are places the stone rolls into, and their parts are notes.
 *
 *   part        sounds the instant it is struck: pitch = its note up the track's scale, force = power, material = its
 *               kind (or, at the one-off form of a glen, a sound heard nowhere else in the album)
 *   set piece   carries the line the player actually struck (yours()), with more layers the more parts were hit
 *   circle      the order the stones were hit becomes a loop that keeps playing for the rest of the track
 *   glens       Rannoch: each sleeping place calls, placed by pan (east/west), brightness (north/south) and level
 *               (distance). Cairngorm: the sheet prints itself audibly. Cuillin: out of tune while the map lies.
 *   climb       a held suspension that goes up with the height and resolves at the crest
 */
import { fold, pc } from './notation.js';
import { snap } from './sequencer.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

/** partials [ratio, level, decay s]; noise = the blow itself; bend = [from, to, seconds] as a ratio of the pitch */
const MATERIALS = {
  stone: { partials: [[1, 1, 0.5], [2.76, 0.5, 0.2], [5.4, 0.25, 0.09]], noise: { f: 3600, q: 1.1, dur: 0.03, g: 0.55 } },
  lithophone: { partials: [[1, 1, 1.6], [2.74, 0.34, 0.8], [5.1, 0.14, 0.3]], noise: { f: 2600, q: 1.5, dur: 0.018, g: 0.3 } },
  wood: { partials: [[1, 1, 0.17], [2.9, 0.4, 0.08], [6.1, 0.14, 0.045]], noise: { f: 950, q: 3, dur: 0.045, g: 0.8 } },
  water: { partials: [[1, 1, 0.4], [2.02, 0.16, 0.14]], bend: [0.68, 1, 0.08], noise: { f: 2300, q: 0.7, dur: 0.2, g: 0.14 } },
  bank: { partials: [[1, 0.9, 1.0], [2, 0.3, 0.6], [3, 0.12, 0.3]], bend: [0.5, 1, 0.3] },
  door: { partials: [[0.5, 1, 0.3], [1.38, 0.5, 0.14]], noise: { f: 380, q: 2, dur: 0.1, g: 1 } },
  lip: { partials: [[1, 0.8, 0.45], [3.01, 0.3, 0.25]], bend: [1, 2, 0.28], noise: { f: 1700, q: 0.8, dur: 0.3, g: 0.35 } },
  metal: { partials: [[1, 0.8, 1.8], [1.51, 0.45, 1.3], [2.32, 0.35, 0.9], [3.9, 0.2, 0.5]], noise: { f: 6200, q: 2, dur: 0.012, g: 0.3 } },
};
const OF_KIND = { stone: 'stone', wall: 'wood', step: 'water', islet: 'water', lip: 'lip', bank: 'bank', door: 'door' };
/** the glens' one-off forms (and the names they may also come by) */
const ONE_OFFS = { whirlpool: 'whirlpool', dam: 'dam', turbine: 'dam', spillway: 'dam', yew: 'yew', pinnacle: 'pinnacle', fin: 'pinnacle', viaduct: 'viaduct', scoop: 'scoop', windscoop: 'scoop', staircase: 'staircase', switchbacks: 'staircase', wire: 'wire' };

/** dB over the ordinary parts, so that each one-off stands clear of the music (measured against renders) */
const ONE_GAIN = { whirlpool: 1, dam: 8, yew: 8, pinnacle: 0, viaduct: 5, scoop: 2, staircase: 8, wire: 0 };

/** what each sleeping place on Rannoch calls: [16th, scale degree, length in 16ths]; told apart by rhythm and shape */
export const CALLS = Object.freeze({
  trig: [[0, 0, 2], [2, 2, 2], [4, 4, 2], [6, 2, 4]],
  cairn: [[0, 0, 2], [3, 0, 2], [6, 5, 5]],
  lochan: [[0, 4, 5], [6, 7, 8]],
  waterfall: [[0, 7, 1], [1, 5, 1], [2, 3, 1], [3, 1, 6]],
  bothy: [[0, 2, 7], [8, 0, 7]],
  stone: [[0, 0, 3], [4, 4, 3], [12, 0, 4]],
  crag: [[0, 6, 1], [2, 6, 1], [3, 6, 1], [5, 6, 5]],
  summit: [[0, 0, 3], [4, 4, 3], [8, 7, 7]],
  gate: [[0, 0, 3], [3, 4, 3], [6, 7, 3], [9, 9, 7]],
});

export class Places {
  constructor(rig, { log = () => {} } = {}) {
    this.rig = rig; this.log = log; this.seq = null; this.track = null;
    this.calls = new Map();
    this.reset();
  }

  reset() {
    for (const c of this.calls.values()) this.rig.safe(() => c.input.disconnect());
    this.calls = new Map();
    if (this.ones) for (const b of this.ones.values()) this.rig.safe(() => b.disconnect());
    this.ones = new Map();
    this.notesOf = new Map();             // poiId -> Map(part id -> note), as they have sounded
    this.visit = new Map();               // poiId -> [notes in the order struck this visit]
    this.forms = new Map(); this.looked = false;
    this.loop = null; this.loopK = 0;
    this.survey = null; this.inked = 0; this.inkT = 0; this.stamped = 0;
    this.lie = 0; this.climb = 0; this.climbPeak = 0; this.climbStep = 0; this.climbT = 0; this.slow = false;
    this.state = null;
  }

  setTrack(track, seq) { this.reset(); this.track = track; this.seq = seq; }
  formOf(poiId) { return this.forms.get(poiId); }

  // ------------------------------------------------------------------ pitch

  chord() { return (this.seq && this.seq.chord) || this.track.chords.main[0]; }

  /** `n` steps up the track's scale from its tonic (near G3), bent to the chord of the moment where that is borrowed */
  midiOf(n, lift = 0) {
    const tonic = fold(pc(this.tonicPc()), 50, 61), scale = this.track.scale;
    const offs = scale.map((s) => (s - pc(tonic) + 12) % 12).sort((a, b) => a - b);
    const k = Math.max(0, Math.round(fin(n, 0)));
    return clamp(snap(tonic + 12 * Math.floor(k / offs.length) + offs[k % offs.length], this.chord()) + lift, 38, 88);
  }

  tonicPc() {
    const t = this.track.tonic;
    return typeof t === 'number' ? t : { C: 0, 'C#': 1, Db: 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 }[t] ?? this.track.scale[0];
  }

  // ------------------------------------------------------------------ the synthesis

  trace(t, midi, mat, vel, pan) { if (this.rig.trace) this.rig.trace.push({ t, role: 'part', mat, midi, dur: 0.5, vel, pan, tune: this.rig.tune }); }

  /** one oscillator partial or noise burst with its own envelope, into `out` */
  tone(out, t, { type = 'sine', f, level, attack = 0.003, decay, hold = 0, pan = 0, sweep = null, filter = null }) {
    const ctx = this.rig.ctx, end = t + attack + hold + decay * 1.8;
    const src = type === 'noise'
      ? new AudioBufferSourceNode(ctx, { buffer: this.rig.noise('white'), loop: true })
      : new OscillatorNode(ctx, { type, frequency: f });
    if (type !== 'noise') {
      src.frequency.setValueAtTime(sweep ? f * sweep[0] : f, t);
      if (sweep) src.frequency.exponentialRampToValueAtTime(f * sweep[1], t + sweep[2]);
    }
    const made = [src];
    let tail = src;
    const then = (node) => { tail.connect(node); tail = node; made.push(node); return node; };
    if (filter) {
      const b = then(new BiquadFilterNode(ctx, { type: filter.type || 'bandpass', frequency: filter.f, Q: filter.q ?? 1 }));
      if (filter.to) { b.frequency.setValueAtTime(filter.f, t); b.frequency.exponentialRampToValueAtTime(filter.to, t + attack + hold); }
    }
    const g = then(new GainNode(ctx, { gain: 0 }));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + attack);
    if (hold) g.gain.linearRampToValueAtTime(level * 0.8, t + attack + hold);
    g.gain.setTargetAtTime(0, t + attack + hold, Math.max(0.005, decay / 4));
    if (pan && typeof StereoPannerNode === 'function') then(new StereoPannerNode(ctx, { pan: clamp(pan, -1, 1) }));
    tail.connect(out);
    src.start(t); src.stop(end);
    src.onended = () => { try { for (const n of made) n.disconnect(); } catch (e) { /* gone */ } };
  }

  /** a struck thing */
  strike(mat, midi, t, vel, { pan = 0, ch = 'place', out = null, long = 1 } = {}) {
    const M = MATERIALS[mat] || MATERIALS.stone;
    if (!(vel > 0.004) || !Number.isFinite(midi) || !Number.isFinite(t)) return;
    t = Math.max(t, this.rig.ctx.currentTime);
    midi += this.rig.tune;
    this.trace(t, midi, mat, vel, pan);
    this.rig.safe(() => {
      const to = out || this.rig.inp[ch].input, f = hz(midi);
      M.partials.forEach(([ratio, level, decay], i) => {
        if (f * ratio > 12000) return;
        this.tone(to, t, { f: f * ratio, level: vel * level * (i ? 0.4 + 0.8 * vel : 1) * 0.34, decay: decay * long, pan, sweep: M.bend });
      });
      const n = M.noise;
      if (n) this.tone(to, t, { type: 'noise', level: vel * vel * n.g * 0.5, decay: n.dur * 2.2, pan, filter: { f: n.f, q: n.q } });
    });
  }

  /** the sounds found at one place in the whole album */
  oneOff(form, midi, t, vel, ev) {
    const to = () => this.oneBus(form), n = fin(ev.n, 1), side = ((ev.note || 0) % 2 ? 1 : -1);
    const strike = (mat, m, at, v, o = {}) => this.strike(mat, m, at, v, { ...o, out: this.oneBus(form) });
    this.trace(t, midi, form, vel, 0);
    this.rig.safe(() => {
      const f = hz(midi + this.rig.tune);
      if (form === 'whirlpool') {
        // drawn in: drops that come closer together and circle the head
        let at = t;
        for (let i = 0; i < 5; i++) { strike('water', midi + [0, 2, 4, 7, 9][i], at, vel * (1 - i * 0.11), { pan: Math.sin(i * 1.9 + (ev.note || 0)) * 0.9 }); at += 0.13 * Math.pow(0.75, i); }
        this.tone(to(), t, { type: 'noise', level: vel * 0.3, attack: 0.4, decay: 0.5, filter: { f: f * 2, q: 12, to: f * 6 } });
      } else if (form === 'dam') {
        // the turbine takes the water: a rotor chopping the air, faster with each step
        const rate = 7 + 2.5 * n;
        for (let i = 0; i < 14; i++) this.tone(to(), t + i / rate, { type: 'sawtooth', f: f / 2, level: vel * 0.2 * (1 - i / 18), decay: 0.6 / rate, filter: { f: f * 3, q: 5 }, pan: Math.sin(i * 0.9) * 0.6 });
        strike('metal', midi - 12, t, vel * 0.6);
      } else if (form === 'yew') {
        // inside the old tree: hollow wood, bowed, with a creak
        for (const [ratio, q, g] of [[1, 9, 0.5], [2.01, 14, 0.3], [3.02, 18, 0.18]]) this.tone(to(), t, { type: 'sawtooth', f: (f / 2) * ratio, level: vel * g, attack: 0.3, hold: 0.5, decay: 1.4, filter: { f: 420 * ratio, q } });
        this.tone(to(), t, { type: 'square', f: 23 + (ev.note || 0), level: vel * 0.14, attack: 0.05, decay: 0.3, filter: { f: 700, q: 6 } });
        strike('door', midi, t, vel * 0.7);
      } else if (form === 'pinnacle') {
        // the edge of the fin, ridden: bowed metal that beats against itself
        for (const [ratio, g] of [[1, 0.26], [1.007, 0.2], [2.01, 0.12], [5.43, 0.05]]) this.tone(to(), t, { f: f * ratio, level: vel * g, attack: 0.35, hold: 0.3, decay: 1.4, pan: side * 0.5 });
      } else if (form === 'viaduct') {
        // the arch rings and the next arches answer
        for (let i = 0; i < 6; i++) strike('metal', midi, t + i * 0.115, vel * Math.pow(0.66, i), { pan: (i % 2 ? 1 : -1) * 0.8, long: 0.35 });
      } else if (form === 'scoop') {
        // the wind in the snow bowl takes the stone up
        this.tone(to(), t, { type: 'noise', level: vel * 0.9, attack: 0.7, decay: 0.8, filter: { f: f, q: 22, to: f * 4 } });
        this.tone(to(), t, { type: 'triangle', f, level: vel * 0.16, attack: 0.5, decay: 0.9, sweep: [0.5, 2, 1.1] });
      } else if (form === 'staircase') {
        // three steps down at every bend
        for (let i = 0; i < 3; i++) strike('stone', this.midiOf(fin(ev.note, 0) + 2 - i * 2), t + i * 0.075, vel * (1 - i * 0.18), { pan: side * (0.6 - i * 0.3), long: 0.5 });
      } else if (form === 'wire') {
        // the wire sags under the weight and springs back
        for (const [type, ratio, g] of [['triangle', 1, 0.4], ['sawtooth', 1.002, 0.1], ['sine', 3, 0.07]]) this.tone(to(), t, { type, f: f * ratio, level: vel * g, attack: 0.004, decay: 1.6, sweep: [1.34, 1, 0.55] });
      }
    });
  }

  oneBus(form) {
    let b = this.ones.get(form);
    if (!b) {
      b = new GainNode(this.rig.ctx, { gain: Math.pow(10, (ONE_GAIN[form] || 0) / 20) });
      b.connect(this.rig.inp.place.input);
      this.ones.set(form, b);
    }
    return b;
  }

  // ------------------------------------------------------------------ events

  part(ev, t) {
    if (!this.seq) return;
    const power = clamp(fin(ev.power, 0.5), 0, 1), vel = 0.3 + 0.65 * power;
    let m = this.notesOf.get(ev.poiId);
    if (!m) this.notesOf.set(ev.poiId, (m = new Map()));
    m.set(ev.part, ev.note);
    this.forms.set(ev.poiId, ev.form);
    let v = this.visit.get(ev.poiId);
    if (!v || ev.n <= 1) this.visit.set(ev.poiId, (v = []));
    v.push(fin(ev.note, 0));
    const midi = this.midiOf(ev.note), pan = clamp((fin(ev.note, 4) - 4.5) / 9, -0.6, 0.6);
    const one = ONE_OFFS[ev.form];
    if (one) this.oneOff(one, midi, t, vel, ev);
    else {
      let mat = OF_KIND[ev.kind] || 'stone';
      if (ev.form === 'circle') mat = 'lithophone';
      else if (ev.form === 'ramp' && ev.kind === 'step') mat = 'stone';
      this.strike(mat, ev.kind === 'wall' || ev.kind === 'door' ? midi - 12 : midi, t, vel, { pan });
      // a skip rings the ring as well as the water
      if (ev.form === 'skerries') this.strike('metal', midi + 12, t + 0.05, vel * 0.3, { pan: -pan, long: 0.6 });
      // a cairn that falls: rubble under its note, and it stays down
      if (ev.broke) {
        const kit = this.track.kit ? this.rig.kit(this.track.kit, this.seq.bpm, 'kitp') : null;
        for (let i = 0; i < 3; i++) {
          if (kit) this.rig.slice(kit, [2, 6, 10][i], t + 0.03 + i * 0.05, vel * (0.8 - i * 0.2), { rate: 0.7, dur: 0.08 });
          else this.strike('wood', midi - 12 + i * 2, t + 0.03 + i * 0.05, vel * 0.5);
        }
      }
    }
    if (power > 0.75) this.rig.sub(t, fold(this.chord().bass, 31, 43), 0.3, 0.25 + 0.3 * power, { ch: 'place' });
    this.log({ t, kind: 'part', form: ev.form, part: ev.kind, note: ev.note, midi, power });
  }

  structure(ev, t, state) {
    if (!this.seq) return;
    if (ev.phase === 'enter' && (ev.form === 'room' || ev.form === 'yew')) this.strike('door', this.midiOf(0), t, 0.6);
    // thrown out of the eye of the whirlpool: the drops run upward and apart
    if (ev.phase === 'fling') for (let i = 0; i < 6; i++) this.strike('water', this.midiOf(i * 2), t + i * 0.045, 0.75 - i * 0.06, { pan: (i % 2 ? 1 : -1) * (0.2 + i * 0.13) });
    // the wind scoop takes the stone into the air
    if (ev.phase === 'lift') this.oneOff('scoop', this.midiOf(7), t, 0.85, { n: 1, note: 1 });
    if (ev.phase === 'done' && ev.form === 'circle') {
      const notes = this.circleNotes(ev.poiId, state);
      if (notes.length >= 2) {
        this.loop = { poiId: ev.poiId, notes }; this.loopK = 0;
        this.log({ t, kind: 'stone-loop', notes });
      }
    }
    this.log({ t, kind: 'structure', form: ev.form, phase: ev.phase, n: ev.n });
  }

  /** the notes of a circle in the order its stones were struck */
  circleNotes(poiId, state) {
    const st = state && state.structures && state.structures[poiId];
    const world = state && state.world && state.world.structures;
    const def = world && world.find((s) => s.poiId === poiId);
    const heard = this.notesOf.get(poiId);
    const ids = st && ((st.visit && st.visit.length && st.visit) || st.hits);
    if (ids && ids.length) {
      const notes = ids.map((id) => (def && def.parts[id] ? def.parts[id].note : heard && heard.get(id))).filter(Number.isFinite);
      if (notes.length) return notes.slice(0, 12);
    }
    return (this.visit.get(poiId) || []).slice(0, 12);
  }

  /**
   * The set piece grows from how the place was played: the struck line runs through it, an answer an octave down once
   * five parts were hit, and a run over each bar end from seven.
   */
  yours(i, info, a) {
    const line = a.notes;
    if (!line || line.length < 2) return;
    const n = a.n || line.length, mat = a.form === 'circle' ? 'lithophone' : a.form === 'skittles' || a.form === 'ramp' ? 'stone' : a.form === 'room' ? 'wood' : 'water';
    for (let k = 0; k < 8; k++) {
      const note = line[(i * 8 + k) % line.length];
      info.add(k * 2, (t) => this.strike(mat, this.midiOf(note), t, (k % 4 ? 0.3 : 0.48) * (0.8 + 0.3 * a.power), { pan: k % 2 ? 0.45 : -0.45 }));
      if (n >= 5 && k % 2 === 0) info.add(k * 2 + 1, (t) => this.strike('bank', this.midiOf(line[(i * 4 + k / 2 + line.length - 1) % line.length]) - 12, t, 0.26));
    }
    if (n >= 7) for (let k = 0; k < 4; k++) info.add(12 + k, (t) => this.strike(mat, this.midiOf(line[k % line.length], 12), t, 0.2 + k * 0.05, { pan: k * 0.3 - 0.45 }));
  }

  // ------------------------------------------------------------------ every bar

  onBar(info) {
    if (!this.seq) return;
    if (this.loop && !(this.seq.final && info.section === 'runout')) {
      const solo = this.seq.bothy, still = this.seq.stripped;
      for (let k = 0; k < 8; k++) {
        const note = this.loop.notes[this.loopK++ % this.loop.notes.length];
        const v = (k % 4 === 0 ? 0.62 : 0.42) * (solo ? 0.35 : still ? 0.6 : 1);
        info.add(k * 2, (t) => this.strike('lithophone', this.midiOf(note), t, v, { pan: k % 2 ? 0.55 : -0.55, ch: 'ring', long: 0.45 }));
      }
    }
    if (this.state && this.state.rule === 'ear' && info.section !== 'runout') this.callBar(info);
  }

  // ------------------------------------------------------------------ Rannoch: by ear

  /** places not yet woken, with their offsets from the stone */
  sleeping(state) {
    const p = state.player, level = state.level;
    // the sim says who is calling (state.ear); without it, work it out from the places
    if (state.ear && state.ear.length) {
      return state.ear.map((e) => ({ id: e.poiId, type: e.type, chain: !!e.key, d: e.dist, dx: Math.cos(e.bearing) * e.dist, dy: Math.sin(e.bearing) * e.dist }));
    }
    if (!p || !level || !level.pois) return [];
    const awake = new Set((state.awake || []).map((a) => a.poiId));
    const chain = (level.gate && level.gate.chain) || [];
    const woken = new Set((state.chainProgress || []).filter((c) => c.resonating).map((c) => c.type));
    const at = (q) => ({ id: q.id, type: q.type, dx: q.x - p.x, dy: q.y - p.y, chain: chain.includes(q.type) && !woken.has(q.type) });
    const list = level.pois.filter((q) => !awake.has(q.id) && !((state.knowledge || {})[q.id] || {}).woken).map(at);
    if (level.gate && chain.length && !list.some((q) => q.chain)) {
      const g = level.gate;
      list.push({ id: 'gate', type: 'gate', dx: fin(g.x, p.x) - p.x, dy: fin(g.y, p.y) - p.y, chain: true });
    }
    for (const q of list) q.d = Math.hypot(q.dx, q.dy);
    return list;
  }

  /** where a call comes from: pan is east/west, brightness north/south, level the distance */
  static bearing(q) {
    const d = Math.max(1e-6, q.d), near = clamp(1 - d / 420, 0, 1), close = clamp(1 - d / 75, 0, 1);
    return {
      pan: clamp((q.dx / d) * clamp(d / 12, 0, 1), -1, 1) * 0.95,
      cutoff: 450 * Math.pow(2, 4.2 * (0.5 - 0.5 * clamp(q.dy / d, -1, 1))),
      // far away it thins slowly; inside the last seventy cells it swells fast, so that arriving can be heard
      level: 0.14 + 0.46 * Math.pow(near, 2) + 0.75 * close,
    };
  }

  /** the little path from one call to the ear: gain, tone and position, steered every frame */
  line(id) {
    let c = this.calls.get(id);
    if (!c) {
      const ctx = this.rig.ctx;
      const input = new GainNode(ctx, { gain: 0 });
      const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 3000, Q: 0.7 });
      input.connect(lp);
      let pan = null;
      if (typeof StereoPannerNode === 'function') { pan = new StereoPannerNode(ctx, { pan: 0 }); lp.connect(pan); pan.connect(this.rig.inp.beacon.input); }
      else lp.connect(this.rig.inp.beacon.input);
      c = { input, lp, pan, at: null };
      this.calls.set(id, c);
    }
    return c;
  }

  steer(list, t) {
    for (const q of list) {
      const c = this.calls.get(q.id);
      if (!c) continue;
      const b = Places.bearing(q);
      c.input.gain.setTargetAtTime(b.level, t, 0.08);
      c.lp.frequency.setTargetAtTime(b.cutoff, t, 0.08);
      if (c.pan) c.pan.pan.setTargetAtTime(b.pan, t, 0.08);
    }
    const live = new Set(list.map((q) => q.id));
    for (const [id, c] of this.calls) if (!live.has(id)) c.input.gain.setTargetAtTime(0, t, 0.2);
  }

  callBar(info) {
    const list = this.sleeping(this.state);
    if (!list.length) return;
    const keys = list.filter((q) => q.chain).sort((a, b) => (a.id < b.id ? -1 : 1));
    const nearest = list.reduce((m, q) => (!m || q.d < m.d ? q : m), null);
    // the keys take turns bar by bar; whatever is nearest answers in the second half
    const first = keys.length ? keys[info.bar % keys.length] : nearest;
    const sing = (q, half) => {
      const call = CALLS[q.type] || CALLS.stone, sd = this.seq.sd;
      this.rig.safe(() => {
        const c = this.line(q.id), b = Places.bearing(q);
        if (c.at === null) { c.input.gain.setValueAtTime(b.level, info.t); c.lp.frequency.setValueAtTime(b.cutoff, info.t); if (c.pan) c.pan.pan.setValueAtTime(b.pan, info.t); c.at = info.t; }
      });
      for (const [step, degree, len] of call) info.add(half + Math.round(step / 2), (t) => {
        const midi = this.midiOf(degree, 12);
        this.trace(t, midi, 'call:' + q.type, 0.6, Places.bearing(q).pan);
        this.rig.safe(() => {
          const out = this.line(q.id).input, f = hz(midi);
          this.rig.hush(t, Math.max(0.13, len * sd * 0.55));
          this.tone(out, t, { type: 'square', f, level: 0.16, attack: 0.008, hold: len * sd * 0.3, decay: 0.25 });
          this.tone(out, t, { type: 'triangle', f: f * 2.003, level: 0.14, attack: 0.008, decay: len * sd * 0.6 });
          this.tone(out, t, { type: 'noise', level: 0.12, decay: 0.05, filter: { f: 6000, q: 0.8 } });
        });
      });
      this.log({ t: info.t + half * sd, kind: 'call', id: q.id, type: q.type, ...Places.bearing(q) });
    };
    sing(first, 0);
    if (nearest && nearest !== first) sing(nearest, 8);
  }

  // ------------------------------------------------------------------ every frame

  update(state, now) {
    if (!this.seq) return;
    this.state = state;
    const t = now + 0.012;
    if (state.rule === 'ear') this.rig.safe(() => this.steer(this.sleeping(state), t));
    // a room: the stone's time runs slow and so does the air
    const slow = fin(state.timeScale, 1) < 0.95;
    if (slow !== this.slow) {
      this.slow = slow;
      if (slow) { this.rig.sub(t, fold(this.chord().bass, 31, 43), 1.6, 0.4, { ch: 'place', drop: 2 }); this.log({ t, kind: 'slow' }); }
    }
    // the sheet prints itself where the stone rolls
    if (state.rule === 'blank' && Number.isFinite(state.survey)) this.print(state, now);
    this.climbing(state, now);
    // a circle played on an earlier visit is still turning
    if (!this.loop && state.structures && this.seq.bars > 0 && !this.looked) {
      this.looked = true;
      const world = state.world && state.world.structures;
      for (const s of world || []) {
        if (s.form !== 'circle' || !(state.structures[s.poiId] || {}).done) continue;
        const notes = this.circleNotes(s.poiId, state);
        if (notes.length >= 2) { this.loop = { poiId: s.poiId, notes }; this.log({ t, kind: 'stone-loop', notes }); }
      }
    }
  }

  print(state, now) {
    const s = clamp(state.survey, 0, 1);
    if (this.survey === null) { this.survey = s; return; }
    const d = Math.max(0, s - this.survey);
    this.survey = s;
    this.inked = Math.min(0.05, this.inked + d);
    const level = state.level && state.level.elevation, p = state.player || {};
    const high = level ? clamp((fin(p.elevation, 0) - level.min) / Math.max(1, level.max - level.min), 0, 1) : 0.5;
    const tick = (at, k, v) => {
      this.trace(at, 60 + Math.round(high * 24), 'print', v, 0);
      this.rig.safe(() => {
        const out = this.rig.inp.place.input, f = 1400 * Math.pow(2, high * 1.6) * (1 + (k % 3) * 0.09);
        this.tone(out, at, { type: 'noise', level: v * 0.9, attack: 0.001, decay: 0.018, pan: (k % 2 ? 1 : -1) * 0.7, filter: { f, q: 7 } });
        this.tone(out, at, { type: 'square', f: f / 8, level: v * 0.07, attack: 0.001, decay: 0.012, pan: (k % 2 ? -1 : 1) * 0.4 });
      });
    };
    // a whole area at once: the head runs across it
    if (d >= 0.01) {
      for (let k = 0; k < 24; k++) tick(now + 0.012 + k * 0.022, k, 0.5);
      this.log({ t: now, kind: 'print', area: d });
      this.inked = 0; this.inkT = now + 0.55;
    } else if (this.inked >= 0.0012 && now >= this.inkT) {
      const n = Math.min(4, Math.floor(this.inked / 0.0012));
      for (let k = 0; k < n; k++) tick(now + 0.012 + k * 0.031, this.stamped + k, 0.36);
      this.stamped += n; this.inked -= n * 0.0012; this.inkT = now + this.seq.sd / 2;
      this.log({ t: now, kind: 'print', area: d });
    }
    // 15, 30 and 45% surveyed: the sheet is stamped
    for (const mark of [0.15, 0.3, 0.45]) if (s >= mark && s - d < mark) {
      const c = this.chord();
      this.strike('metal', fold(c.bass, 45, 57), now + 0.02, 0.8);
      c.stab.forEach((m, i) => this.strike('lithophone', m, now + 0.05 + i * 0.09, 0.4, { pan: i * 0.5 - 0.5 }));
      this.log({ t: now, kind: 'stamp', at: mark });
    }
  }

  /** a suspension that climbs: each index contour takes it a step up, and the crest lets it fall home */
  climbing(state, now) {
    const c = clamp(Number.isFinite(state.climb) ? state.climb : fin(state.player && state.player.climb, 0) / 4, 0, 1);
    const c0 = this.climb;
    this.climb = c;
    this.climbPeak = Math.max(this.climbPeak, c);
    // only a real climb is resolved (two steps of strain or more): the hummocks pass without comment
    if (this.climbPeak > 0.3 && c < this.climbPeak - 0.25 && c < c0 + 1e-6) {
      if (this.climbStep < 2) { this.climbPeak = c; if (c < 0.1) this.climbStep = 0; return; }
      const chord = this.chord(), t = this.seq.nextGrid(now + 0.01, 1);
      this.bow(fold(chord.bass, 52, 63), t, this.seq.barDur, 0.25 + 0.4 * this.climbPeak);
      this.rig.sub(t, fold(chord.bass, 31, 43), 1.4, 0.3 + 0.4 * this.climbPeak, { ch: 'place' });
      this.log({ t, kind: 'climb-release', from: this.climbPeak });
      this.climbPeak = c; this.climbStep = 0;
    }
  }

  climbEvent(ev, now) {
    if (!this.seq || ev.dir < 0) return;
    const t = this.seq.nextGrid(now + 0.01, 2);
    if (t - this.climbT < this.seq.barDur * 0.9) return;          // one step of strain a bar at most
    this.climbT = t;
    const chord = this.chord(), sc = chord.scale || this.track.scale;
    // the fourth and the second over the root, walking up the scale with the height
    const root = fold(chord.bass, 50, 61), ladder = [];
    for (let m = root; ladder.length < 16; m++) if (sc.includes(pc(m))) ladder.push(m);
    const k = 3 + Math.min(10, this.climbStep++);
    const v = 0.22 + 0.45 * clamp(fin(this.climb, 0.3), 0, 1);
    this.bow(ladder[k], t, this.seq.barDur * 1.2, v);
    this.bow(ladder[k - 2], t, this.seq.barDur * 1.2, v * 0.6);
    this.log({ t, kind: 'climb', band: ev.band, midi: ladder[k] });
  }

  /** the strain itself: two strings a hair apart, opening as they are held */
  bow(midi, t, dur, vel) {
    this.trace(t, midi, 'strain', vel, 0);
    this.rig.safe(() => {
      const out = this.rig.inp.place.input, f = hz(midi + this.rig.tune);
      for (const [ratio, pan] of [[1, -0.4], [1.006, 0.4]]) this.tone(out, t, { type: 'sawtooth', f: f * ratio, level: vel * 0.13, attack: dur * 0.6, hold: dur * 0.2, decay: 0.7, pan, filter: { type: 'lowpass', f: 500, to: 600 + 3400 * vel, q: 3 } });
    });
  }
}
