import { VoiceBase, TRIM, num } from './base.js';

/** three squares and a noise channel */
export class PSG extends VoiceBase {
  constructor(engine, channel) {
    super(engine, channel, TRIM.psg);
    this.node = this._worklet('v3-psg', {});
    this.node.connect(this.out);
  }
  /** env: 'sustain'|'pluck'|'stab'|'swell'|'echo'|'tick' or levels 0..15 per 1/60 s; vib: true or {depth cents, rate Hz, delay s} */
  tone(ch, midi, t, dur, vel = 0.8, { env, vib, duty } = {}) {
    if (!Number.isFinite(midi)) return this;
    this._send({ type: 'tone', ch: ch | 0, midi, t: this._t(t), durS: num(dur, 0.2), vel: num(vel, 0.8), env, vib, duty });
    return this;
  }
  /** mode 'white' | 'periodic'; rate = shift-register clock in Hz (periodic pitch = rate / 16) */
  noise(t, dur, vel = 0.8, { mode = 'white', rate = 7000, env } = {}) {
    this._send({ type: 'noise', t: this._t(t), durS: num(dur, 0.1), vel: num(vel, 0.8), mode, rate, env });
    return this;
  }
}
