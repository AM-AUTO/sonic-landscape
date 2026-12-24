import { VoiceBase, TRIM, num } from './base.js';

/** lo-fi, seasick ensemble */
export class Strings extends VoiceBase {
  constructor(engine, channel, { voices = 10, seed = 5 } = {}) {
    super(engine, channel, TRIM.strings);
    this.node = this._worklet('v3-strings', { voices, seed });
    this.node.connect(this.out);
  }
  chord(midis, t, dur, vel = 0.8, { bright = 0.5, attack = 0.28, release = 0.55 } = {}) {
    const at = this._t(t);
    for (const midi of midis) {
      if (!Number.isFinite(midi)) continue;
      this._send({ type: 'note', midi, t: at, durS: num(dur, 1), vel: num(vel, 0.8), bright, attack, release });
    }
    return this;
  }
}
