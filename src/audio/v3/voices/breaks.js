import { VoiceBase, TRIM, num } from './base.js';
import { bakeBreakGen, retrigPlan } from './breaks-bake.js';
import { runGen, stepper } from './bake-util.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const baked = new Map();                                       // the last few bakes, by seed / tempo / kit
const keyOf = ({ seed = 1, bpm = 90, kit = 'dusty', kick = '' } = {}) => `${seed}:${bpm}:${kit}:${kick}`;
function keep(key, b) {
  baked.set(key, b);
  if (baked.size > 8) baked.delete(baked.keys().next().value);
}

/**
 * A synthesised two-bar break, sliced; kits 'dusty' | 'electro' | 'drill' | 'gabbro' | 'broken'. Each kit has its own kick
 * (sub, clip, thud, thud, bit); `kick` overrides it.
 */
export class Breaks extends VoiceBase {
  /**
   * Bake a kit ahead of need, a few milliseconds at a time: returns step(budgetMs = 4) → true when done. A later
   * `new Breaks` with the same {seed, bpm, kit} then costs next to nothing.
   */
  static warm(opts = {}) {
    const key = keyOf(opts);
    return baked.has(key) ? () => true : stepper(bakeBreakGen(opts), (b) => keep(key, b));
  }
  constructor(engine, channel, { seed = 1, bpm = 90, kit = 'dusty', kick, air = 0.35 } = {}) {
    super(engine, channel, TRIM.breaks);
    const key = keyOf({ seed, bpm, kit, kick });
    let b = baked.get(key);
    if (!b) { b = runGen(bakeBreakGen({ seed, bpm, kit, kick })); keep(key, b); }
    this.bpm = b.bpm; this.kit = b.kit; this.kick = b.kick; this.loopLen = b.loopLen; this.srcRate = b.srcRate; this.hits = b.hits;
    /** seconds: the whole two-bar loop, and one of its 16 slices (an eighth note) */
    this.loopSec = b.loopLen / b.srcRate;
    this.sliceSec = this.loopSec / 16;
    this.events = b.events;
    this.node = this._worklet('v3-break', { srcRate: b.srcRate, data: b.data, side: b.side, topL: b.topL, topR: b.topR, air });
    this.node.connect(this.out);
  }
  /** the clean 7..14 kHz layer over the 8-bit drums: 0 closed, 0.35 default, 1 wide open */
  air(level, t) { this._send({ type: 'air', level, t: this._t(t) }); return this; }
  _play(off, srcLen, t, gain, { rate = 1, reverse = false, dur = 0, pan = 0, group = 0, born }) {
    this._send({ type: 'play', off, srcLen, t, gain, rate, rev: reverse, durS: dur > 0 ? dur : 0, pan, group, born });
  }
  /**
   * Slice i (0..15) at t. rate = repitch; reverse; dur gates it (s); retrig {n, div, curve, pitch}: n strikes of the slice's
   * head, first gap beat/div, each following gap × curve (< 1 accelerates), pitch climbing `pitch` semitones across the
   * roll; dur then caps the whole roll. A new slice chokes the previous one. Returns the sounding length in seconds.
   */
  slice(i, t, vel = 0.8, { rate = 1, reverse = false, dur, retrig, pan = 0 } = {}) {
    i = ((i | 0) % 16 + 16) % 16;
    const off = Math.round((i * this.loopLen) / 16), srcLen = Math.round(((i + 1) * this.loopLen) / 16) - off;
    const at = this._t(t), g = Math.pow(clamp(num(vel, 0.8), 0, 1), 1.4);
    rate = clamp(num(rate, 1), 0.1, 6);
    if (!retrig) {
      const full = srcLen / this.srcRate / rate, d = dur > 0 ? Math.min(dur, full) : full;
      this._play(off, srcLen, at, g, { rate, reverse, dur: d, pan, group: 1, born: at });
      return d;
    }
    const plan = retrigPlan(60 / this.bpm, retrig);
    let total = 0;
    for (let k = 0; k < plan.length; k++) {
      const p = plan[k];
      if (dur > 0 && p.t >= dur) break;
      const r = rate * Math.pow(2, p.semis / 12);
      const gap = dur > 0 ? Math.min(p.gap, dur - p.t) : p.gap;
      // once the strikes fuse into a note, the repeated head must be identical each time (and its sum must not climb)
      const ramp = 0.85 + 0.15 * (k / plan.length);
      const tone = p.gap < 0.03 ? 0.85 : 1;
      this._play(off, srcLen, at + p.t, g * ramp * tone, { rate: r, reverse, dur: gap, pan, group: 1, born: at });
      total = p.t + gap;
    }
    return total;
  }
  allOff(t) { this._send({ type: 'alloff', t: this._t(t) }); }
  /** one clean drum: 'kick'|'snare'|'ghost'|'hat'|'open'|'ride'|'rim'|'tom'|'crash' */
  hit(kind, t, vel = 0.8, { rate = 1, reverse = false, dur, pan = 0 } = {}) {
    const h = this.hits[kind];
    if (!h) return 0;
    rate = clamp(num(rate, 1), 0.1, 6);
    const full = h[1] / this.srcRate / rate, d = dur > 0 ? Math.min(dur, full) : full;
    this._play(h[0], h[1], this._t(t), Math.pow(clamp(num(vel, 0.8), 0, 1), 1.4), { rate, reverse, dur: d, pan, group: kind === 'hat' || kind === 'open' ? 3 : 0 });
    return d;
  }
}
