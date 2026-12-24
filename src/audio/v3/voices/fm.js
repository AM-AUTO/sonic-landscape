import { VoiceBase, TRIM, num } from './base.js';
import { PATCHES } from './patches.js';

/** YM2612-style four-operator polysynth (one worklet node per instance, `voices` notes). */
export class FM extends VoiceBase {
  constructor(engine, channel, { voices = 8, seed = 1 } = {}) {
    super(engine, channel, TRIM.fm);
    this.node = this._worklet('v3-fm', { voices, seed, patches: PATCHES });
    this.node.connect(this.out);
    this._warned = new Set();
  }
  /** patch: a PATCHES name or a patch object of the same shape */
  note(patch, midi, t, dur, vel = 0.8, { glideFrom, detune, pan } = {}) {
    if (typeof patch === 'string' && !PATCHES[patch]) {
      if (!this._warned.has(patch)) { this._warned.add(patch); console.warn('[v3 fm] unknown patch', patch); }
      patch = 'warmPad';
    }
    if (!Number.isFinite(midi)) return this;
    this._send({ type: 'on', patch, midi, t: this._t(t), durS: num(dur, 0.25), vel: num(vel, 0.8), glideFrom, detune, pan });
    return this;
  }
  /** bright 0..1 (0.5 neutral: modulator index and filter), crunch 0..1 (9-bit ladder DAC), lfo 0..4 (depth scale) */
  cc({ bright, crunch, lfo } = {}, t) { this._send({ type: 'cc', t: this._t(t), bright, crunch, lfo }); return this; }
}
