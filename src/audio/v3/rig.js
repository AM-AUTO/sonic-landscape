/**
 * The rig: every instrument the score plays, each on its own engine channel. The sequencer and the POI instruments only
 * talk to this. Voices come from ./voices/index.js (injected, so tests can use fakes). A voice that throws is recorded
 * and skipped: music must never take the game down.
 */

export const CHANNELS = Object.freeze({
  drums:  { gain: 0.74,  reverb: 0.1,  delay: 0.03, grain: 0.0,  duck: false },
  bass:   { gain: 1.15, reverb: 0.02, delay: 0.0,  grain: 0.0,  duck: true },
  pad:    { gain: 0.8,  reverb: 0.45, delay: 0.06, grain: 0.08, duck: true },
  lead:   { gain: 1.55, reverb: 0.3,  delay: 0.26, grain: 0.04, duck: true },
  comp:   { gain: 0.95,  reverb: 0.25, delay: 0.18, grain: 0.04, duck: true },
  acid:   { gain: 0.6, reverb: 0.08, delay: 0.1,  grain: 0.0,  duck: true },
  piece:  { gain: 0.66, reverb: 0.35, delay: 0.25, grain: 0.08, duck: false },
  piece2: { gain: 0.7, reverb: 0.5,  delay: 0.4,  grain: 0.15, duck: false },
  kitp:   { gain: 0.6, reverb: 0.2,  delay: 0.1,  grain: 0.03, duck: false },
  tex:    { gain: 0.8,  reverb: 0.4,  delay: 0.05, grain: 0.05, duck: true },
  drone:  { gain: 0.8,  reverb: 0.45, delay: 0.06, grain: 0.06, duck: true },   // the common tone, so a cut can leave it
  swell:  { gain: 0.9,  reverb: 0.07, delay: 0.0,  grain: 0.0,  duck: false },  // the written noise climb: dry, so its cut is a cut
  whistle: { gain: 1.3, reverb: 0.45, delay: 0.22, grain: 0.05, duck: false },  // the second lead: breath and bowed metal, high up
  place:  { gain: 0.85, reverb: 0.3,  delay: 0.14, grain: 0.06, duck: false },  // the parts of the landmarks
  ring:   { gain: 1.45, reverb: 0.35, delay: 0.3,  grain: 0.04, duck: false },  // the stone circle's loop
  beacon: { gain: 1.8,  reverb: 0.04, delay: 0.0,  grain: 0.0,  duck: false },  // Rannoch's calls: dry, so that they can be placed
  grain:  { gain: 0.8,  reverb: 0.35, delay: 0.12, grain: 0.0,  duck: false },  // the granular cloud's return
  harm:   { gain: 0.4,  reverb: 0.22, delay: 0.1,  grain: 0.04, duck: false },
  ground: { gain: 0.38,  reverb: 0.14, delay: 0.04, grain: 0.02, duck: false },
});

/** which channel each musical role sings through */
const ROLE_CH = { pad: 'pad', pad2: 'pad', bass: 'bass', lead: 'lead', theme: 'lead', counter: 'comp', comp: 'comp', arp: 'comp', layer: 'comp', piece: 'piece', piece2: 'piece2', a: 'drone', ghost: 'lead' };

/** channels whose sustained voices are kept out of the floor and thinned in the low middle: high-pass Hz, dip dB at 310 Hz */
const CLEAR = { pad: [165, -3.5], drone: [90, -3], comp: [150, -3] };
/** the bass gets out of the kick's way: down 7.5 dB in 2 ms, back over about 120 ms */
const DUCKED = ['bass', 'acid'];
const KICK_DUCK = 0.42, KICK_HOLD = 0.035, KICK_RELEASE = 0.04;
/** what steps back while somewhere is calling (Rannoch is played by ear): everything but the calls and what the stone strikes */
const UNHUSHED = ['beacon', 'place', 'ring', 'grain', 'swell'];
const HUSH = 0.42;

export class Rig {
  constructor(engine, voices, { seed = 1 } = {}) {
    this.engine = engine; this.ctx = engine.ctx; this.V = voices; this.seed = seed;
    this.errors = [];
    this.trace = null;               // set to [] to record every note and hit (tests, harness)
    this.ch = {};
    for (const [name, o] of Object.entries(CHANNELS)) this.ch[name] = engine.channel('v3-' + name, { ...o });
    // every channel is fed through a gate (written cuts), and some through filters or the kick's side-chain
    this.inp = {};
    for (const name of Object.keys(CHANNELS)) this.inp[name] = this.safe(() => this.chain(name)) || this.ch[name];
    this.leadBright = 0;             // extra bow on a string tune, where its fundamentals would otherwise pile up
    this.tune = 0;                   // semitones added to every pitched note but the common tone
    this.inst = new Map();
    this.kits = new Map();
    this.psgSlot = new Map();
    this.gains = {}; this.cuts = {};
    this.stylus = this.safe(() => new voices.Stylus(engine, { harm: this.inp.harm, ground: this.inp.ground }));
    this.tape = this.safe(() => new voices.Tape(engine));
  }

  chain(name) {
    const ctx = this.ctx;
    const gate = new GainNode(ctx, { gain: 1 });
    let tail = gate, side = null;
    const then = (node) => { tail.connect(node); tail = node; };
    if (CLEAR[name] && typeof BiquadFilterNode === 'function') {
      const [hp, dip] = CLEAR[name];
      then(new BiquadFilterNode(ctx, { type: 'highpass', frequency: hp, Q: -3 }));
      then(new BiquadFilterNode(ctx, { type: 'peaking', frequency: 310, Q: 0.9, gain: dip }));
    }
    if (DUCKED.includes(name)) { side = new GainNode(ctx, { gain: 1 }); then(side); }
    let hush = null;
    if (!UNHUSHED.includes(name)) { hush = new GainNode(ctx, { gain: 1 }); then(hush); }
    tail.connect(this.ch[name].input);
    return { input: gate, side, hush };
  }

  /** a written cut: shut (0) or open (1) a whole channel at time t */
  gate(name, value, t) {
    const g = this.inp[name] && this.inp[name].input && this.inp[name].input.gain;
    if (this.trace) this.trace.push({ t, gate: name, value });
    if (!g || !g.setTargetAtTime) return;
    this.safe(() => { const at = Math.max(t, this.ctx.currentTime); g.cancelScheduledValues(at); g.setTargetAtTime(value, at, 0.006); });
  }

  /** the music steps back from a note of a call, so that its side and its brightness can be heard */
  hush(t, dur) {
    for (const name of Object.keys(this.inp)) {
      const g = this.inp[name] && this.inp[name].hush && this.inp[name].hush.gain;
      if (!g || !g.setTargetAtTime) continue;
      this.safe(() => { g.setTargetAtTime(HUSH, t - 0.03 > this.ctx.currentTime ? t - 0.03 : t, 0.01); g.setTargetAtTime(1, t + dur, 0.09); });
    }
  }

  /** side-chain from a kick at time t: the bass drops, and the grains dip a little */
  kickDuck(t) {
    for (const name of DUCKED) {
      const g = this.inp[name] && this.inp[name].side && this.inp[name].side.gain;
      if (!g || !g.setTargetAtTime) continue;
      this.safe(() => { g.setTargetAtTime(this.duckTo || KICK_DUCK, t, 0.0007); g.setTargetAtTime(1, t + KICK_HOLD, KICK_RELEASE); });
    }
    const gr = this.cloudNode && this.inp.grain.input.gain;
    if (gr) this.safe(() => { gr.setTargetAtTime(0.62, t, 0.002); gr.setTargetAtTime(1, t + 0.05, 0.05); });
  }

  /** the live grain cloud (VOICES), made the first time it is wanted; null where there is none */
  cloud() {
    if (this.cloudNode !== undefined) return this.cloudNode;
    this.cloudNode = this.V.Cloud ? this.safe(() => { const c = new this.V.Cloud(this.engine, this.inp.grain, { seed: this.seed }); c.listen('music'); return c; }) : null;
    return this.cloudNode;
  }

  safe(fn) {
    try { return fn(); } catch (e) {
      if (this.errors.length < 30) this.errors.push(String((e && e.stack) || e));
      if (this.errors.length === 1 && typeof console !== 'undefined') console.error('[score v3] voice error', e);
      return null;
    }
  }

  voice(kind, chName) {
    const key = kind + '@' + chName;
    let v = this.inst.get(key);
    if (v !== undefined) return v;
    const ch = this.inp[chName];
    v = this.safe(() => {
      const V = this.V, e = this.engine;
      if (kind === 'fm') return new V.FM(e, ch, { voices: chName === 'bass' ? 3 : chName === 'pad' ? 10 : 8 });
      if (kind === 'strings') return new V.Strings(e, ch);
      if (kind === 'keys') return new V.Keys(e, ch);
      if (kind === 'psg') return new V.PSG(e, ch);
      if (kind === 'acid') return new V.Acid(e, ch);
      throw new Error('unknown voice ' + kind);
    });
    this.inst.set(key, v);
    return v;
  }

  patch(name) { const P = this.V.PATCHES || {}; return P[name] || P.warmPad || Object.values(P)[0] || null; }

  /**
   * one note. role picks the channel; part = {voice, patch, ...}; opts: {pan, detune, glideFrom, accent, slide, bright, attack}
   */
  note(role, part, midi, t, dur, vel, opts = {}) {
    if (!Number.isFinite(midi) || !Number.isFinite(t) || !Number.isFinite(dur) || !Number.isFinite(vel) || vel <= 0.004) return;
    vel = Math.min(1, vel); dur = Math.max(0.02, dur); t = Math.max(t, this.ctx.currentTime);
    const chName = ROLE_CH[role] || 'comp';
    const kind = part.voice || 'fm';
    const v = this.voice(kind, kind === 'acid' ? 'acid' : chName);
    const tune = role === 'a' ? 0 : this.tune;
    if (this.trace) this.trace.push({ t, role, voice: kind, patch: part.patch, midi, dur, vel, tune });
    if (!v) return;
    midi += tune;
    this.safe(() => {
      if (kind === 'fm') v.note(this.patch(part.patch), midi, t, dur, vel, opts);
      else if (kind === 'strings') v.chord([midi], t, dur, vel, { bright: Math.min(1, (opts.bright ?? 0.5) + (chName === 'lead' ? this.leadBright || 0 : 0)), attack: opts.attack ?? (dur > 1.2 ? 0.35 : 0.08) });
      else if (kind === 'keys') v.note(midi, t, dur, vel);
      else if (kind === 'psg') {
        const n = ((this.psgSlot.get(chName) || 0) + 1) % 3; this.psgSlot.set(chName, n);
        v.tone(n, midi, t, dur, vel, { env: opts.env ?? (dur > 0.5 ? 'swell' : 'pluck'), vib: opts.vib ?? (part.vib ? 1 : 0), duty: opts.duty ?? 0.5 });
      } else if (kind === 'acid') v.note(midi, t, dur, vel, { accent: !!opts.accent, slide: !!opts.slide });
    });
  }

  /** a voicing held as one gesture (ensemble voices take the whole chord) */
  chord(role, part, midis, t, dur, vel, opts = {}) {
    if (!midis.length || !Number.isFinite(t) || vel <= 0.004) return;
    vel = Math.min(1, vel); t = Math.max(t, this.ctx.currentTime);
    if ((part.voice || 'fm') === 'strings') {
      const v = this.voice('strings', ROLE_CH[role] || 'pad');
      if (this.trace) for (const m of midis) this.trace.push({ t, role, voice: 'strings', midi: m, dur, vel, tune: this.tune });
      if (v) this.safe(() => v.chord(this.tune ? midis.map((m) => m + this.tune) : midis, t, dur, vel, { bright: opts.bright ?? 0.5, attack: opts.attack ?? 0.5 }));
      return;
    }
    midis.forEach((m, i) => this.note(role, part, m, t, dur, vel * (i === 0 ? 0.9 : 1), { ...opts, pan: midis.length > 1 ? (i / (midis.length - 1) - 0.5) * 0.9 : 0 }));
  }

  fmCC(role, o, t) { const v = this.voice('fm', ROLE_CH[role] || 'comp'); if (v && v.cc) this.safe(() => v.cc(o, t)); }

  acidSet(o, t) { const v = this.voice('acid', 'acid'); if (v && v.set) this.safe(() => v.set(o, t)); }

  /** the bake identity of a kit: warming and playing must agree on it */
  bakeOpts(name, bpm) { return { seed: this.seed + name.length * 31, bpm, kit: name }; }

  kit(name, bpm, chName = 'drums') {
    const key = name + '@' + Math.round(bpm) + '@' + chName;
    let k = this.kits.get(key);
    if (k === undefined) {
      const v = this.safe(() => new this.V.Breaks(this.engine, this.inp[chName], this.bakeOpts(name, bpm)));
      k = { name, v };
      if (v && v.air && this.airLevel !== undefined) this.safe(() => v.air(this.airLevel, this.ctx.currentTime));
      this.kits.set(key, k);
    }
    return k;
  }

  /** how far the clean air above the drums is open (0 shut .. 1 wide), for every kit */
  kitAir(level, t) {
    this.airLevel = level;
    for (const k of this.kits.values()) if (k && k.v && k.v.air) this.safe(() => k.v.air(level, t));
  }

  hit(kit, name, t, vel, opts) {
    if (!Number.isFinite(t) || !(vel > 0.004)) return;
    t = Math.max(t, this.ctx.currentTime);
    // the one-shots have no roll of their own: strike them one by one, gaps closing and pitch climbing
    if (opts && opts.retrig) {
      const { n = 3, div = 8, curve = 1, pitch = 0 } = opts.retrig;
      const count = Math.max(1, Math.min(48, n | 0));
      let gap = 60 / ((kit && kit.v && kit.v.bpm) || 120) / Math.max(0.25, div), at = t;
      for (let k = 0; k < count; k++) {
        this.hit(kit, name, at, vel * (0.75 + 0.25 * (k / count)), { rate: Math.pow(2, (pitch * k) / Math.max(1, count - 1) / 12), dur: gap, pan: opts.pan });
        at += Math.max(0.006, gap); gap *= curve;
      }
      return;
    }
    if (this.trace) this.trace.push({ t, drum: name, vel, kit: kit && kit.name });
    if (name === 'kick' && vel > 0.4 && kit) this.kickDuck(t);
    if (kit && kit.v) this.safe(() => kit.v.hit(name, t, Math.min(1, vel), opts));
  }

  slice(kit, i, t, vel, opts) {
    if (!Number.isFinite(t) || !(vel > 0.004)) return;
    t = Math.max(t, this.ctx.currentTime);
    if (this.trace) this.trace.push({ t, slice: i, vel, opts, kit: kit && kit.name });
    if (kit && kit.v) this.safe(() => {
      // a slice that carries a kick ducks the bass on it
      const k = kit.v;
      if (k.events && k.loopLen && !(opts && opts.reverse)) {
        const len = k.loopLen / k.srcRate / 16, from = i * len, rate = (opts && opts.rate) || 1;
        for (const e of k.events) if (e.kind === 'kick' && e.v > 0.5 && e.t >= from - 0.005 && e.t < from + len) this.kickDuck(t + Math.max(0, e.t - from) / rate);
      }
      k.slice(i, t, Math.min(1, vel), opts);
    });
  }

  duck(amount, t) { this.safe(() => this.engine.fx.master.duck(amount, 0.006, 0.02, 0.22, Math.max(t, this.ctx.currentTime))); }

  /** channel level / filter, smoothed, only sent when it actually changes */
  level(name, gain, t, tc = 0.15) {
    if (!Number.isFinite(gain) || !Number.isFinite(t)) return;
    const prev = this.gains[name];
    if (prev !== undefined && Math.abs(prev - gain) < 0.012) return;
    this.gains[name] = gain;
    this.safe(() => this.ch[name].set({ gain }, t, tc));
  }
  cutoff(name, hz, t, tc = 0.2) {
    if (!Number.isFinite(hz) || !Number.isFinite(t)) return;
    const prev = this.cuts[name];
    if (prev !== undefined && Math.abs(prev - hz) < prev * 0.06) return;
    this.cuts[name] = hz;
    this.safe(() => this.ch[name].set({ cutoff: hz }, t, tc));
  }
  sends(name, o, t, tc = 0.2) { this.safe(() => this.ch[name].set(o, t, tc)); }

  // ------------------------------------------------------------------ raw instruments (noise, sub)

  noise(kind = 'white') { return this.engine.noiseBuffer(kind, 4); }

  /** a filtered noise swell from f0 to f1 over dur, then a fast cut. Returns {stop(t)} for a riser that fizzles. */
  riser(t, dur, { f0 = 250, f1 = 7000, gain = 0.3, q = 2.2, ch = 'piece', fall = 0.05 } = {}) {
    if (!Number.isFinite(t) || !Number.isFinite(dur)) return null;
    t = Math.max(t, this.ctx.currentTime);
    if (this.trace) this.trace.push({ t, fx: 'riser', dur, gain });
    return this.safe(() => {
      const ctx = this.ctx;
      const src = new AudioBufferSourceNode(ctx, { buffer: this.noise('white'), loop: true });
      const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: f0, Q: q });
      const g = new GainNode(ctx, { gain: 0 });
      src.connect(bp); bp.connect(g); g.connect(this.inp[ch].input);
      bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain), t + dur);
      g.gain.setTargetAtTime(0, t + dur, fall);
      src.start(t); src.stop(t + dur + fall * 8 + 0.05);
      src.onended = () => { try { g.disconnect(); } catch (e) { /* gone */ } };
      return {
        stop: (at) => this.safe(() => {
          const s = Math.max(at, ctx.currentTime);
          g.gain.cancelScheduledValues(s); g.gain.setTargetAtTime(0, s, 0.3); src.stop(s + 2);
        }),
      };
    });
  }

  /**
   * The written noise gesture that winds up to an arrival. Each track has its own (`noiseKind`), so no two builds are
   * alike: climb (a band going up 16 dB and cut dead), surge (waves that grow, break and drain), gate (chopped in
   * 16ths, the gate widening), fall (coming down instead of up), crush (held samples stepping up like a chip), grains
   * (single grains thickening to a swarm), howl (two ringing bands that lean in and back off), rumble (band-limited,
   * from the floor). Returns {stop(t)}.
   */
  swell(t, dur, { peak = 0.3, f0 = 600, f1 = 9000, kind = this.noiseKind || 'climb', step = 0.125 } = {}) {
    if (!Number.isFinite(t) || !Number.isFinite(dur) || dur <= 0.1) return null;
    t = Math.max(t, this.ctx.currentTime);
    if (this.trace) this.trace.push({ t, fx: 'swell', kind, dur, gain: peak });
    return this.safe(() => this.gesture(t, dur, { peak, f0, f1, kind, step, falls: false }));
  }

  /** what is left in the air after it has landed: the same material going out, about 10 dB under the peak of the build */
  tail(t, seconds, { peak = 0.34, kind = this.noiseKind || 'climb', step = 0.125 } = {}) {
    if (!Number.isFinite(t) || !Number.isFinite(seconds)) return;
    t = Math.max(t, this.ctx.currentTime);
    if (this.trace) this.trace.push({ t, fx: 'tail', kind, dur: seconds, gain: peak });
    this.safe(() => this.gesture(t, seconds, { peak: peak * ({ fall: 0.34, howl: 0.45 }[kind] || 0.6), f0: 600, f1: 9000, kind, step, falls: true }));
  }

  gesture(t, dur, { peak, f0, f1, kind, step, falls }) {
    const ctx = this.ctx, end = t + dur;
    const made = [], sources = [];
    const bus = new GainNode(ctx, { gain: 1 });
    bus.connect(this.inp.swell.input);
    made.push(bus);
    let seed = (Math.round(t * 1000) ^ 0x9e3779b9) >>> 0;
    const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const panned = (pan) => {
      if (typeof StereoPannerNode !== 'function') return bus;
      const p = new StereoPannerNode(ctx, { pan }); p.connect(bus); made.push(p); return p;
    };
    /** noise (or a buffer) → filter → gain → side; the caller writes the envelopes */
    const voice = (pan, type, f, q, { buffer = this.noise('white'), off = 0 } = {}) => {
      const src = new AudioBufferSourceNode(ctx, { buffer, loop: true });
      const bp = new BiquadFilterNode(ctx, { type, frequency: f, Q: q });
      const g = new GainNode(ctx, { gain: 0 });
      src.connect(bp); bp.connect(g); g.connect(panned(pan));
      src.start(t, off); src.stop(end + 0.1);
      sources.push(src); made.push(g);
      return { src, f: bp.frequency, g: g.gain };
    };
    /** the plain shape: up to `top` at the end (or down from it), then gone */
    const rise = (g, top, from = 0.12) => {
      g.setValueAtTime(0, t);
      if (falls) { g.linearRampToValueAtTime(top, t + 0.01); g.exponentialRampToValueAtTime(top * 0.02, end); }
      else { g.linearRampToValueAtTime(top * from, t + 0.08); g.exponentialRampToValueAtTime(top, end - 0.01); }
      g.linearRampToValueAtTime(0, end + 0.03);
    };
    const sweep = (p, a, b) => { p.setValueAtTime(falls ? b : a, t); p.exponentialRampToValueAtTime(falls ? a : b, end); };

    if (kind === 'surge') {
      const n = Math.max(2, Math.round(dur / 2.4));
      for (const [pan, lag, off] of [[-0.7, 0, 0], [0.7, 0.45, 2.3]]) {
        const v = voice(pan, 'lowpass', 300, 2.5, { off });
        v.g.setValueAtTime(0, t); v.f.setValueAtTime(300, t);
        const w = dur / n;
        for (let k = 0; k < n; k++) {
          const size = falls ? 1 - k / n : (k + 1) / n;
          const at = t + k * w, crest = at + w * (0.55 + lag * 0.3);
          v.f.exponentialRampToValueAtTime(700 + 6500 * size, crest); v.g.linearRampToValueAtTime(peak * 2.6 * size, crest);
          v.f.exponentialRampToValueAtTime(260, at + w); v.g.linearRampToValueAtTime(peak * 0.35 * size, at + w);
        }
        v.g.linearRampToValueAtTime(0, end + 0.08);
      }
    } else if (kind === 'gate') {
      const n = Math.floor(dur / step);
      for (const [pan, off, odd] of [[-0.85, 0, 0], [0.85, 1.3, 1]]) {
        const v = voice(pan, 'bandpass', 2300, 0.9, { off });
        v.g.setValueAtTime(0, t);
        for (let k = odd; k < n; k += 1) {
          const u = falls ? 1 - k / n : k / n, at = t + k * step, open = step * (0.18 + 0.7 * u);
          const top = peak * (0.5 + 3 * u * u) * ((k + odd) % 2 ? 1 : 0.55);
          v.g.setValueAtTime(0, at); v.g.linearRampToValueAtTime(top, at + 0.004);
          v.g.setValueAtTime(top, at + Math.max(0.005, open)); v.g.linearRampToValueAtTime(0, at + Math.max(0.005, open) + 0.006);
        }
        sweep(v.f, 1500, 3600);
      }
    } else if (kind === 'fall') {
      for (const [pan, off, d] of [[-0.6, 0, 1], [0.6, 2.7, 1.12]]) {
        const v = voice(pan, 'bandpass', 8000, 1.1, { off });
        v.f.setValueAtTime(9500 * d, t); v.f.exponentialRampToValueAtTime(170 * d, end);
        rise(v.g, peak * 7, 0.2);
      }
    } else if (kind === 'crush') {
      if (!this.crushBuf && ctx.createBuffer) {
        const len = Math.round(ctx.sampleRate * 2), b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
        let v = 0;
        for (let i = 0; i < len; i++) { if (i % 14 === 0) v = Math.round((rand() * 2 - 1) * 3) / 3; d[i] = v; }
        this.crushBuf = b;
      }
      const n = Math.max(1, Math.floor(dur / (step * 2)));
      for (const [pan, off, d] of [[-0.75, 0, 1], [0.75, 0.9, 1.5]]) {
        const v = voice(pan, 'highpass', 500, 0.7, { buffer: this.crushBuf || this.noise('white'), off: off % 2 });
        for (let k = 0; k < n && v.src.playbackRate; k++) v.src.playbackRate.setValueAtTime(d * 0.22 * Math.pow(2, ((falls ? n - 1 - k : k) % 24) / 6), t + k * step * 2);
        rise(v.g, peak * 1.3, 0.3);
      }
    } else if (kind === 'grains') {
      const buses = [-0.9, -0.5, -0.15, 0.2, 0.55, 0.9].map((pan, i) => {
        const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 1100 * Math.pow(1.42, (i * 5) % 6), Q: 3 });
        bp.connect(panned(pan)); made.push(bp); return bp;
      });
      const noise = this.noise('white');
      let at = t, k = 0;
      while (at < end && k < 700) {
        const u = falls ? 1 - (at - t) / dur : (at - t) / dur;
        const src = new AudioBufferSourceNode(ctx, { buffer: noise });
        const g = new GainNode(ctx, { gain: 0 });
        const len = 0.007 + 0.022 * (1 - u);
        src.connect(g); g.connect(buses[(rand() * 6) | 0]);
        g.gain.setValueAtTime(peak * (4 + 5 * u), at); g.gain.linearRampToValueAtTime(0, at + len);
        src.start(at, rand() * 3, len + 0.002);
        src.onended = () => { try { g.disconnect(); } catch (e) { /* gone */ } };
        sources.push(src);
        at += (1 / (4 + 76 * u * u)) * (0.5 + rand()); k++;
      }
    } else if (kind === 'howl') {
      for (const [pan, f, lfo, depth, off] of [[-0.5, 587, 0.23, 130, 0], [0.5, 880, 0.31, 190, 1.7]]) {
        const v = voice(pan, 'bandpass', f, 13, { off });
        const o = new OscillatorNode(ctx, { frequency: lfo }), d = new GainNode(ctx, { gain: depth });
        o.connect(d); d.connect(v.f); o.start(t); o.stop(end + 0.1); sources.push(o); made.push(d);
        v.g.setValueAtTime(0, t);
        v.g.linearRampToValueAtTime(peak * 24, t + dur * (falls ? 0.04 : 0.7));
        v.g.linearRampToValueAtTime(peak * (falls ? 0 : 4), end);
        v.g.linearRampToValueAtTime(0, end + 0.08);
      }
    } else if (kind === 'rumble') {
      for (const [pan, off] of [[-0.25, 0], [0.25, 1.1]]) {
        const v = voice(pan, 'lowpass', 70, 7, { off });
        sweep(v.f, 70, 620);
        rise(v.g, peak * 3.4, 0.25);
      }
    } else {
      for (const [pan, off, d] of [[-0.8, 0, 1], [0.8, 1.9, 1.07]]) {
        const v = voice(pan, 'bandpass', f0, 1.1, { off });
        sweep(v.f, f0 * d, f1 * d);
        rise(v.g, peak * 3.2);      // by its last second it is the loudest thing above 3 kHz
      }
    }
    const last = sources[sources.length - 1];
    if (last && last.addEventListener) last.addEventListener('ended', () => { try { for (const n of made) n.disconnect(); } catch (e) { /* gone */ } });
    return {
      stop: (when) => this.safe(() => {
        const s = Math.max(when, ctx.currentTime);
        bus.gain.setValueAtTime(1, s); bus.gain.linearRampToValueAtTime(0, s + 0.3);
      }),
    };
  }

  /**
   * The second lead: noise bowed through three narrow bands (two a quarter of a semitone apart, beating, and one out of
   * tune with the harmonic series) over a faint sine, sliding from the last note. `bend` in semitones leans it off pitch.
   */
  whistle(midi, t, dur, vel, { from = null, bend = 0 } = {}) {
    if (!Number.isFinite(midi) || !Number.isFinite(t) || !(dur > 0) || !(vel > 0.004)) return;
    t = Math.max(t, this.ctx.currentTime);
    if (this.trace) this.trace.push({ t, role: 'whistle', midi, dur, vel, tune: this.tune });
    this.safe(() => {
      const ctx = this.ctx, hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
      const f = hz(midi + this.tune + bend), f0 = from === null ? f : hz(from + this.tune);
      const att = Math.min(1.1, dur * 0.3), glide = Math.min(0.7, dur * 0.35), end = t + dur;
      const out = this.inp.whistle.input;
      const env = (g, peak) => { g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + att); g.gain.linearRampToValueAtTime(peak * 0.75, end); g.gain.linearRampToValueAtTime(0, end + 0.5); };
      const slide = (param, mult) => { param.setValueAtTime(f0 * mult, t); param.exponentialRampToValueAtTime(f * mult, t + glide); };
      const lfo = new OscillatorNode(ctx, { type: 'sine', frequency: 3.6 + (midi % 5) * 0.31 });
      const depth = new GainNode(ctx, { gain: f * 0.011 });
      lfo.connect(depth);
      const made = [lfo];
      for (const [pan, mult, q, gain, off] of [[-0.55, 1, 34, 1, 0], [0.55, 1.0146, 34, 0.75, 1.7], [0.15, 2.76, 60, 0.3, 2.9]]) {
        if (f * mult > 11000) continue;
        const src = new AudioBufferSourceNode(ctx, { buffer: this.noise('white'), loop: true });
        const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: f * mult, Q: q });
        const g = new GainNode(ctx, { gain: 0 });
        slide(bp.frequency, mult); depth.connect(bp.frequency);
        src.connect(bp); bp.connect(g); env(g, vel * gain * 6);
        let tail = g;
        if (typeof StereoPannerNode === 'function') { tail = new StereoPannerNode(ctx, { pan }); g.connect(tail); }
        tail.connect(out);
        src.start(t, off); src.stop(end + 0.6);
        made.push(src);
      }
      const o = new OscillatorNode(ctx, { type: 'sine', frequency: f });
      const og = new GainNode(ctx, { gain: 0 });
      slide(o.frequency, 1); depth.connect(o.frequency); o.connect(og); og.connect(out); env(og, vel * 0.05);
      for (const x of [o, lfo]) { x.start(t); x.stop(end + 0.6); }
      o.onended = () => { try { for (const x of [...made, o, og, depth]) x.disconnect(); } catch (e) { /* gone */ } };
    });
  }

  /** the shut gate's own voice: a low A and its fifth, swelling as the stone nears it (0..1) */
  hum(level, t) {
    if (!Number.isFinite(level) || !Number.isFinite(t)) return;
    level = Math.max(0, Math.min(1, level));
    if (!this.humNode && level < 0.01) return;
    this.safe(() => {
      const ctx = this.ctx;
      if (!this.humNode) {
        const g = new GainNode(ctx, { gain: 0 }), lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 240, Q: 2 });
        const oscs = [[110, 'sawtooth'], [110.7, 'sawtooth'], [164.8, 'triangle']].map(([hz, type]) => { const o = new OscillatorNode(ctx, { type, frequency: hz }); o.connect(lp); o.start(); return o; });
        lp.connect(g); g.connect(this.inp.drone.input);
        this.humNode = { g, lp, oscs };
      }
      this.humNode.g.gain.setTargetAtTime(level * 0.16, t, 0.25);
      this.humNode.lp.frequency.setTargetAtTime(180 + 900 * level * level, t, 0.4);
    });
  }

  /** a sine thump: pitch drops from 2.5x onto the note */
  sub(t, midi, dur, vel, { ch = 'piece', drop = 2.5 } = {}) {
    if (!Number.isFinite(t) || !Number.isFinite(midi) || !(vel > 0.004)) return;
    t = Math.max(t, this.ctx.currentTime);
    if (this.trace) this.trace.push({ t, role: 'sub', midi, dur, vel });
    this.safe(() => {
      // nothing under 45 Hz: it is only headroom spent. An octave harmonic carries the note to small speakers
      const ctx = this.ctx, f = 440 * Math.pow(2, ((midi < 30 ? midi + 12 : midi) - 69) / 12);
      const o = new OscillatorNode(ctx, { type: 'sine', frequency: f * drop });
      const g = new GainNode(ctx, { gain: 0 });
      o.connect(g); g.connect(this.inp[ch].input);
      const up = new OscillatorNode(ctx, { type: 'sine', frequency: f * 2 }), upG = new GainNode(ctx, { gain: 0.16 });
      up.connect(upG); upG.connect(g); up.start(t); up.stop(t + dur + 0.3);
      o.frequency.setValueAtTime(f * drop, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.06);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.55, t + 0.004);
      g.gain.setTargetAtTime(0, t + 0.06, dur / 3.5);
      o.start(t); o.stop(t + dur + 0.3);
      o.onended = () => { try { g.disconnect(); } catch (e) { /* gone */ } };
    });
  }

  /** the wind: two bands of noise that swell and fall on their own slow cycles */
  wind(level, speedNorm, t) {
    if (!Number.isFinite(level) || !Number.isFinite(t)) return;
    if (!this.windNodes) {
      if (level <= 0.001) return;
      this.windNodes = this.safe(() => {
        const ctx = this.ctx;
        const out = new GainNode(ctx, { gain: 0 });
        out.connect(this.inp.tex.input);
        const bands = [[420, 1.4, 0.113, 0.6], [1500, 2.6, 0.071, 0.25]].map(([f, q, rate, amp], i) => {
          const src = new AudioBufferSourceNode(ctx, { buffer: this.noise('pink'), loop: true });
          const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: f, Q: q });
          const g = new GainNode(ctx, { gain: amp });
          const lfo = new OscillatorNode(ctx, { frequency: rate });
          const df = new GainNode(ctx, { gain: f * 0.45 });
          const da = new GainNode(ctx, { gain: amp * 0.75 });
          lfo.connect(df); df.connect(bp.frequency); lfo.connect(da); da.connect(g.gain);
          src.connect(bp); bp.connect(g); g.connect(out);
          src.start(0, i * 1.7); lfo.start(0);
          return { src, lfo, bp };
        });
        return { out, bands };
      });
    }
    const w = this.windNodes;
    if (!w) return;
    const g = level * (0.55 + 0.45 * speedNorm);
    if (this.windLast !== undefined && Math.abs(this.windLast - g) < 0.01) return;
    this.windLast = g;
    this.safe(() => w.out.gain.setTargetAtTime(g, Math.max(t, this.ctx.currentTime), 0.8));
  }

  allOff(t) {
    for (const [key, v] of this.inst) if (v && v.allOff) this.safe(() => v.allOff(t));
    if (this.cloudNode) this.safe(() => this.cloudNode.allOff(t));
    this.hum(0, t);
  }

  dispose() {
    this.allOff(this.ctx.currentTime);
    if (this.windNodes) for (const b of this.windNodes.bands) this.safe(() => { b.src.stop(); b.lfo.stop(); });
    for (const v of this.inst.values()) if (v && v.dispose) this.safe(() => v.dispose());
    for (const k of this.kits.values()) if (k.v && k.v.dispose) this.safe(() => k.v.dispose());
    if (this.humNode) this.safe(() => { for (const o of this.humNode.oscs) o.stop(); });
    for (const v of [this.stylus, this.tape, this.cloudNode]) if (v && v.dispose) this.safe(() => v.dispose());
  }
}
