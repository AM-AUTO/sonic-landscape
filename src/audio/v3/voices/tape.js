/** The record itself: hiss and crackle bed, wow, and the needle lifting off at the end. Baked loops, native nodes. */
import { TRIM, num } from './base.js';
import { mulberry32 } from '../../../core/rng.js';
import { svf, mode, burst, scaleTo, runGen, stepper } from './bake-util.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const cache = new Map();

/** {hiss, top, crackle}: [left, right] pairs; lift: mono */
export const bakeTape = (sr, seed = 71) => runGen(bakeTapeGen(sr, seed));
/** the same bake as a generator that yields every few milliseconds of work */
export function* bakeTapeGen(sr, seed = 71) {
  const r = mulberry32(seed);
  // two unrelated streams of hiss, one per side, and the same again above 7 kHz (its own control)
  const hiss = [], top = [];
  for (let c = 0; c < 2; c++) {
    const h = new Float32Array(Math.round(sr * 4.3)), u = new Float32Array(h.length);
    const hp = svf(sr, 900, 0.6), lp = svf(sr, 5200, 0.7), lp2 = svf(sr, 5600, 0.7), t1 = svf(sr, 7200, 0.7), t2 = svf(sr, 7200, 0.7), t3 = svf(sr, 14000, 0.7);
    let drift = 1;
    for (let i = 0; i < h.length; i++) {
      if ((i & 4095) === 4095) yield;
      if (i % 512 === 0) drift += (r() - 0.5) * 0.08 + (1 - drift) * 0.05;
      const w = r() * 2 - 1;
      h[i] = lp2(lp(hp(w).hp).lp).lp * drift * 0.4;
      u[i] = t3(t2(t1(Math.max(-0.8, Math.min(0.8, w * 1.8))).hp).hp).lp * drift * 0.3;
    }
    hiss.push(h); top.push(u);
  }
  const n = Math.round(sr * 7.9), crackle = [new Float32Array(n), new Float32Array(n)], one = new Float32Array(Math.round(sr * 0.05));
  for (let k = 0; k < 190; k++) {
    if (k % 8 === 0) yield;
    const i0 = (r() * (n - sr * 0.05)) | 0, a = Math.pow(r(), 3), pan = (r() * 2 - 1) * 0.8;
    one.fill(0);
    burst(one, sr, r, 0, { fc: 900 + r() * 3600, q: 1 + r() * 2, amp: 0.15 + a * 1.4, decay: 0.0004 + r() * r() * 0.003 });
    if (a > 0.6) mode(one, sr, 0, 130 + r() * 200, a * 0.25, 0.006);
    for (let i = 0; i < one.length; i++) { crackle[0][i0 + i] += one[i] * (1 - pan); crackle[1][i0 + i] += one[i] * (1 + pan); }
  }
  // a scratch that comes round once a revolution (33 1/3)
  for (let t = 0.4; t < 7.8; t += 1.8) {
    one.fill(0);
    burst(one, sr, r, 0, { fc: 1400, q: 2, amp: 0.45, decay: 0.0025 });
    const i0 = Math.round(t * sr);
    for (let i = 0; i < one.length && i0 + i < n; i++) { crackle[0][i0 + i] += one[i]; crackle[1][i0 + i] += one[i]; }
  }
  for (const c of crackle) for (let i = 0; i < n; i++) { if ((i & 16383) === 0) yield; c[i] = Math.tanh(c[i]); }

  // needle lift: the arm takes the weight, a scrape up out of the groove, the cue lever's clunk, a last soft thump
  yield;
  const lift = new Float32Array(Math.round(sr * 1.4));
  burst(lift, sr, r, 0, { fc: 2600, q: 1.2, amp: 1.6, decay: 0.004 });
  yield;
  mode(lift, sr, 0, 150, 0.9, 0.04, { sweepTo: 62, sweepT: 0.03 });
  yield;
  const f = [700, 1100, 1700, 2500, 3400];
  f.forEach((fc, i) => burst(lift, sr, r, Math.round((0.012 + i * 0.022) * sr), { fc, q: 4, amp: 1.5 - i * 0.22, decay: 0.012, attack: 0.006 }));
  yield;
  mode(lift, sr, Math.round(0.19 * sr), 96, 0.7, 0.07, { sweepTo: 58, sweepT: 0.05 });
  yield;
  burst(lift, sr, r, Math.round(0.19 * sr), { fc: 420, q: 1, amp: 0.8, decay: 0.03 });
  burst(lift, sr, r, Math.round(0.33 * sr), { fc: 1900, q: 3, amp: 0.3, decay: 0.002 });
  yield;
  scaleTo(lift, 0.8);
  return { hiss, top, crackle, lift };
}

const keyOf = (sr, seed) => `${sr}:${seed}`;
/** the baked bed for a sample rate: from the cache, or baked here and now */
export function tapeTables(sr, seed = 71) {
  let b = cache.get(keyOf(sr, seed));
  if (!b) { b = bakeTape(sr, seed); cache.set(keyOf(sr, seed), b); }
  return b;
}

export class Tape {
  /**
   * Bake the bed ahead of need, a few milliseconds at a time: returns step(budgetMs = 4) → true when done. A later
   * `new Tape` at this sample rate then costs next to nothing.
   */
  static warm(sr, { seed = 71 } = {}) {
    const key = keyOf(sr, seed);
    return cache.has(key) ? () => true : stepper(bakeTapeGen(sr, seed), (b) => cache.set(key, b));
  }
  constructor(engine, { seed = 71 } = {}) {
    this.engine = engine; this.ctx = engine.ctx;
    const ctx = this.ctx, sr = ctx.sampleRate;
    this.channel = engine.channel('v3tape', { gain: 0.8, reverb: 0.04, delay: 0, grain: 0, duck: false });
    const b = tapeTables(sr, seed);
    const buffer = (...d) => { const x = ctx.createBuffer(d.length, d[0].length, sr); d.forEach((c, i) => x.getChannelData(i).set(c)); return x; };
    this.out = new GainNode(ctx, { gain: TRIM.tape });
    this.out.connect(this.channel.input);
    this.hiss = new GainNode(ctx, { gain: 0 });
    this.crackle = new GainNode(ctx, { gain: 0 });
    this.top = new GainNode(ctx, { gain: 0 });
    this.hissSrc = new AudioBufferSourceNode(ctx, { buffer: buffer(...b.hiss), loop: true });
    this.topSrc = new AudioBufferSourceNode(ctx, { buffer: buffer(...b.top), loop: true });
    this.crackleSrc = new AudioBufferSourceNode(ctx, { buffer: buffer(...b.crackle), loop: true });
    this.liftBuf = buffer(b.lift);
    this.hissSrc.connect(this.hiss); this.hiss.connect(this.out);
    this.crackleSrc.connect(this.crackle); this.crackle.connect(this.out);
    this.topSrc.connect(this.top); this.top.connect(this.out);
    // wow: once per revolution the bed sags and swells
    this.lfo = new OscillatorNode(ctx, { frequency: 0.555 });
    this.wowRate = new GainNode(ctx, { gain: 0 });
    this.wowAmp = new GainNode(ctx, { gain: 0 });
    this.lfo.connect(this.wowRate); this.lfo.connect(this.wowAmp);
    this.wowRate.connect(this.hissSrc.playbackRate); this.wowRate.connect(this.crackleSrc.playbackRate);
    this.wowAmp.connect(this.hiss.gain);
    this.hissSrc.start(0); this.topSrc.start(0); this.crackleSrc.start(0); this.lfo.start(0);
    this.state = { hiss: 0, crackle: 0, wow: 0, top: 0.35 };
  }
  /** levels 0..1 (1 = loud bed); wow 0..1; top 0..1 = the hiss above 7 kHz (scales with hiss) */
  set({ hiss, crackle, wow, top } = {}, t) {
    const at = num(t, this.ctx.currentTime), s = this.state;
    if (Number.isFinite(hiss)) { s.hiss = clamp(hiss, 0, 1); this.hiss.gain.setTargetAtTime(s.hiss * 0.5, at, 0.08); }
    if (Number.isFinite(crackle)) { s.crackle = clamp(crackle, 0, 1); this.crackle.gain.setTargetAtTime(s.crackle * 0.6, at, 0.08); }
    if (Number.isFinite(wow)) { s.wow = clamp(wow, 0, 1); this.wowRate.gain.setTargetAtTime(s.wow * 0.03, at, 0.2); }
    this.wowAmp.gain.setTargetAtTime(s.wow * s.hiss * 0.14, at, 0.2);
    if (Number.isFinite(top)) s.top = clamp(top, 0, 1);
    this.top.gain.setTargetAtTime(s.hiss * s.top, at, 0.08);
    return this;
  }
  /** the needle comes up at t: the gesture plays and the bed goes with it */
  lift(t) {
    const at = Math.max(num(t, this.ctx.currentTime), this.ctx.currentTime);
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.liftBuf });
    const g = new GainNode(this.ctx, { gain: 0.8 });
    src.connect(g); g.connect(this.out); src.start(at);
    src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (e) { /* gone */ } };
    for (const n of [this.hiss, this.top, this.crackle]) n.gain.setTargetAtTime(0, at + 0.18, 0.09);
    this.wowAmp.gain.setTargetAtTime(0, at + 0.1, 0.05);
    this.state.hiss = this.state.crackle = 0;
    return this;
  }
  allOff(t) { return this.set({ hiss: 0, crackle: 0 }, t); }
  dispose() {
    try { this.hissSrc.stop(); this.topSrc.stop(); this.crackleSrc.stop(); this.lfo.stop(); this.out.disconnect(); } catch (e) { /* gone */ }
  }
}
