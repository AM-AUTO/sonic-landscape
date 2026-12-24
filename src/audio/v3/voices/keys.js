import { VoiceBase, TRIM, num } from './base.js';

/** prepared FM piano: each key has its own fixed preparation */
export class Keys extends VoiceBase {
  constructor(engine, channel, { voices = 14, seed = 9 } = {}) {
    super(engine, channel, TRIM.keys);
    this.node = this._worklet('v3-keys', { voices, seed });
    this.node.connect(this.out);
  }
  note(midi, t, dur, vel = 0.8) {
    if (!Number.isFinite(midi)) return this;
    this._send({ type: 'note', midi: Math.round(midi), t: this._t(t), durS: num(dur, 0.5), vel: num(vel, 0.8) });
    return this;
  }
}
