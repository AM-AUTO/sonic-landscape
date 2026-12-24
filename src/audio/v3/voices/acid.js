import { VoiceBase, TRIM, num } from './base.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/** one oscillator into a four-pole ladder: slides, accents, squelch */
export class Acid extends VoiceBase {
  constructor(engine, channel) {
    super(engine, channel, TRIM.acid);
    this.node = this._worklet('v3-acid', {});
    this.node.connect(this.out);
  }
  note(midi, t, dur, vel = 0.8, { accent = false, slide = false } = {}) {
    if (!Number.isFinite(midi)) return this;
    this._send({ type: 'note', midi, t: this._t(t), durS: num(dur, 0.12), vel: num(vel, 0.8), accent, slide });
    return this;
  }
  /** cutoff Hz, res 0..1, env 0..1 (filter envelope depth), drive 0..1; additive: decay s, wave 'saw'|'square' */
  set({ cutoff, res, env, drive, decay, wave } = {}, t) {
    const at = this._t(t), P = this.node.parameters;
    const put = (name, v, lo, hi) => { if (Number.isFinite(v)) P.get(name).setTargetAtTime(clamp(v, lo, hi), at, 0.015); };
    put('cutoff', cutoff, 40, 8000); put('res', res, 0, 1); put('env', env, 0, 1); put('drive', drive, 0, 1);
    if (Number.isFinite(decay)) this._send({ type: 'decay', decay, t: at });
    if (wave) this._send({ type: 'wave', wave, t: at });
    return this;
  }
}
