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
  harm:   { gain: 0.4,  reverb: 0.22, delay: 0.1,  grain: 0.04, duck: false },
  ground: { gain: 0.38,  reverb: 0.14, delay: 0.04, grain: 0.02, duck: false },
});

/** which channel each musical role sings through */
const ROLE_CH = { pad: 'pad', pad2: 'pad', bass: 'bass', lead: 'lead', theme: 'lead', counter: 'comp', comp: 'comp', arp: 'comp', layer: 'comp', piece: 'piece', piece2: 'piece2', a: 'pad', ghost: 'lead' };

export class Rig {
  constructor(engine, voices, { seed = 1 } = {}) {
    this.engine = engine; this.ctx = engine.ctx; this.V = voices; this.seed = seed;
    this.errors = [];
    this.trace = null;               // set to [] to record every note and hit (tests, harness)
    this.ch = {};
    for (const [name, o] of Object.entries(CHANNELS)) this.ch[name] = engine.channel('v3-' + name, { ...o });
    this.inst = new Map();
    this.kits = new Map();
    this.psgSlot = new Map();
    this.gains = {}; this.cuts = {};
    this.stylus = this.safe(() => new voices.Stylus(engine, { harm: this.ch.harm, ground: this.ch.ground }));
    this.tape = this.safe(() => new voices.Tape(engine));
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
    const ch = this.ch[chName];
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
    if (this.trace) this.trace.push({ t, role, voice: kind, patch: part.patch, midi, dur, vel });
    if (!v) return;
    this.safe(() => {
      if (kind === 'fm') v.note(this.patch(part.patch), midi, t, dur, vel, opts);
      else if (kind === 'strings') v.chord([midi], t, dur, vel, { bright: opts.bright ?? 0.5, attack: opts.attack ?? (dur > 1.2 ? 0.35 : 0.08) });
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
      if (this.trace) for (const m of midis) this.trace.push({ t, role, voice: 'strings', midi: m, dur, vel });
      if (v) this.safe(() => v.chord(midis, t, dur, vel, { bright: opts.bright ?? 0.5, attack: opts.attack ?? 0.5 }));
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
      const v = this.safe(() => new this.V.Breaks(this.engine, this.ch[chName], this.bakeOpts(name, bpm)));
      k = { name, v };
      this.kits.set(key, k);
    }
    return k;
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
    if (kit && kit.v) this.safe(() => kit.v.hit(name, t, Math.min(1, vel), opts));
  }

  slice(kit, i, t, vel, opts) {
    if (!Number.isFinite(t) || !(vel > 0.004)) return;
    t = Math.max(t, this.ctx.currentTime);
    if (this.trace) this.trace.push({ t, slice: i, vel, opts, kit: kit && kit.name });
    if (kit && kit.v) this.safe(() => kit.v.slice(i, t, Math.min(1, vel), opts));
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
      src.connect(bp); bp.connect(g); g.connect(this.ch[ch].input);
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

  /** a sine thump: pitch drops from 2.5x onto the note */
  sub(t, midi, dur, vel, { ch = 'piece', drop = 2.5 } = {}) {
    if (!Number.isFinite(t) || !Number.isFinite(midi) || !(vel > 0.004)) return;
    t = Math.max(t, this.ctx.currentTime);
    if (this.trace) this.trace.push({ t, role: 'sub', midi, dur, vel });
    this.safe(() => {
      const ctx = this.ctx, f = 440 * Math.pow(2, (midi - 69) / 12);
      const o = new OscillatorNode(ctx, { type: 'sine', frequency: f * drop });
      const g = new GainNode(ctx, { gain: 0 });
      o.connect(g); g.connect(this.ch[ch].input);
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
        out.connect(this.ch.tex.input);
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
  }

  dispose() {
    this.allOff(this.ctx.currentTime);
    if (this.windNodes) for (const b of this.windNodes.bands) this.safe(() => { b.src.stop(); b.lfo.stop(); });
    for (const v of this.inst.values()) if (v && v.dispose) this.safe(() => v.dispose());
    for (const k of this.kits.values()) if (k.v && k.v.dispose) this.safe(() => k.v.dispose());
    for (const v of [this.stylus, this.tape]) if (v && v.dispose) this.safe(() => v.dispose());
  }
}
