/** The record itself: hiss and crackle bed, wow, and the needle lifting off at the end. Baked loops, native nodes. */
import { TRIM, num } from './base.js';
import { mulberry32 } from '../../../core/rng.js';
import { svf, mode, burst, scaleTo } from './bake-util.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const cache = new Map();

export function bakeTape(sr, seed = 71) {
  const r = mulberry32(seed);
  const hiss = new Float32Array(Math.round(sr * 4.3));
  const hp = svf(sr, 900, 0.6), lp = svf(sr, 5200, 0.7), lp2 = svf(sr, 5600, 0.7);
  let drift = 1;
  for (let i = 0; i < hiss.length; i++) {
    if (i % 512 === 0) drift += (r() - 0.5) * 0.08 + (1 - drift) * 0.05;
    hiss[i] = lp2(lp(hp(r() * 2 - 1).hp).lp).lp * drift * 0.4;
  }
  const n = Math.round(sr * 7.9), crackle = new Float32Array(n);
  for (let k = 0; k < 190; k++) {
    const i0 = (r() * (n - sr * 0.05)) | 0, a = Math.pow(r(), 3);
    burst(crackle, sr, r, i0, { fc: 900 + r() * 3600, q: 1 + r() * 2, amp: 0.15 + a * 1.4, decay: 0.0004 + r() * r() * 0.003 });
    if (a > 0.6) mode(crackle, sr, i0, 130 + r() * 200, a * 0.25, 0.006);
  }
  // a scratch that comes round once a revolution (33 1/3)
  for (let t = 0.4; t < 7.8; t += 1.8) burst(crackle, sr, r, Math.round(t * sr), { fc: 1400, q: 2, amp: 0.45, decay: 0.0025 });
  for (let i = 0; i < n; i++) crackle[i] = Math.tanh(crackle[i]);

  // needle lift: the arm takes the weight, a scrape up out of the groove, the cue lever's clunk, a last soft thump
  const lift = new Float32Array(Math.round(sr * 1.4));
  burst(lift, sr, r, 0, { fc: 2600, q: 1.2, amp: 1.6, decay: 0.004 });
  mode(lift, sr, 0, 150, 0.9, 0.04, { sweepTo: 62, sweepT: 0.03 });
  const f = [700, 1100, 1700, 2500, 3400];
  f.forEach((fc, i) => burst(lift, sr, r, Math.round((0.012 + i * 0.022) * sr), { fc, q: 4, amp: 1.5 - i * 0.22, decay: 0.012, attack: 0.006 }));
  mode(lift, sr, Math.round(0.19 * sr), 96, 0.7, 0.07, { sweepTo: 58, sweepT: 0.05 });
  burst(lift, sr, r, Math.round(0.19 * sr), { fc: 420, q: 1, amp: 0.8, decay: 0.03 });
  burst(lift, sr, r, Math.round(0.33 * sr), { fc: 1900, q: 3, amp: 0.3, decay: 0.002 });
  scaleTo(lift, 0.8);
  return { hiss, crackle, lift };
}

export class Tape {
  constructor(engine, { seed = 71 } = {}) {
    this.engine = engine; this.ctx = engine.ctx;
    const ctx = this.ctx, sr = ctx.sampleRate;
    this.channel = engine.channel('v3tape', { gain: 0.8, reverb: 0.04, delay: 0, grain: 0, duck: false });
    let b = cache.get(sr);
    if (!b) { b = bakeTape(sr, seed); cache.set(sr, b); }
    const buffer = (d) => { const x = ctx.createBuffer(1, d.length, sr); x.getChannelData(0).set(d); return x; };
    this.out = new GainNode(ctx, { gain: TRIM.tape });
    this.out.connect(this.channel.input);
    this.hiss = new GainNode(ctx, { gain: 0 });
    this.crackle = new GainNode(ctx, { gain: 0 });
    this.hissSrc = new AudioBufferSourceNode(ctx, { buffer: buffer(b.hiss), loop: true });
    this.crackleSrc = new AudioBufferSourceNode(ctx, { buffer: buffer(b.crackle), loop: true });
    this.liftBuf = buffer(b.lift);
    this.hissSrc.connect(this.hiss); this.hiss.connect(this.out);
    this.crackleSrc.connect(this.crackle); this.crackle.connect(this.out);
    // wow: once per revolution the bed sags and swells
    this.lfo = new OscillatorNode(ctx, { frequency: 0.555 });
    this.wowRate = new GainNode(ctx, { gain: 0 });
    this.wowAmp = new GainNode(ctx, { gain: 0 });
    this.lfo.connect(this.wowRate); this.lfo.connect(this.wowAmp);
    this.wowRate.connect(this.hissSrc.playbackRate); this.wowRate.connect(this.crackleSrc.playbackRate);
    this.wowAmp.connect(this.hiss.gain);
    this.hissSrc.start(0); this.crackleSrc.start(0); this.lfo.start(0);
    this.state = { hiss: 0, crackle: 0, wow: 0 };
  }
  /** levels 0..1 (1 = loud bed); wow 0..1 */
  set({ hiss, crackle, wow } = {}, t) {
    const at = num(t, this.ctx.currentTime), s = this.state;
    if (Number.isFinite(hiss)) { s.hiss = clamp(hiss, 0, 1); this.hiss.gain.setTargetAtTime(s.hiss * 0.5, at, 0.08); }
    if (Number.isFinite(crackle)) { s.crackle = clamp(crackle, 0, 1); this.crackle.gain.setTargetAtTime(s.crackle * 0.6, at, 0.08); }
    if (Number.isFinite(wow)) { s.wow = clamp(wow, 0, 1); this.wowRate.gain.setTargetAtTime(s.wow * 0.03, at, 0.2); }
    this.wowAmp.gain.setTargetAtTime(s.wow * s.hiss * 0.14, at, 0.2);
    return this;
  }
  /** the needle comes up at t: the gesture plays and the bed goes with it */
  lift(t) {
    const at = Math.max(num(t, this.ctx.currentTime), this.ctx.currentTime);
    const src = new AudioBufferSourceNode(this.ctx, { buffer: this.liftBuf });
    const g = new GainNode(this.ctx, { gain: 0.8 });
    src.connect(g); g.connect(this.out); src.start(at);
    src.onended = () => { try { src.disconnect(); g.disconnect(); } catch (e) { /* gone */ } };
    for (const n of [this.hiss, this.crackle]) n.gain.setTargetAtTime(0, at + 0.18, 0.09);
    this.wowAmp.gain.setTargetAtTime(0, at + 0.1, 0.05);
    this.state.hiss = this.state.crackle = 0;
    return this;
  }
  allOff(t) { return this.set({ hiss: 0, crackle: 0 }, t); }
  dispose() {
    try { this.hissSrc.stop(); this.crackleSrc.stop(); this.lfo.stop(); this.out.disconnect(); } catch (e) { /* gone */ }
  }
}
