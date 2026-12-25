import { VoiceBase, TRIM, num } from './base.js';

/**
 * Live granular memory: captures what it is told to listen to (the last `seconds`) and plays it back as grains, or
 * loops a stretch of it and lets the loop fall to pieces.
 *
 *   const cloud = new Cloud(engine);                 // own channel 'v3cloud', never ducked
 *   cloud.listen('music');                           // engine.out: the ducked bed; add rig.ch.drums.output for drums
 *   cloud.freeze(true, t); cloud.play({ pos: 1, size: 0.12, density: 40 }, t); ... cloud.stop(t2, 0.3); cloud.freeze(false, t2);
 *
 * Never listen to a node the cloud's own output runs through (engine.bus, engine.outFront, its channel): Web Audio mutes
 * such a loop.
 */
export class Cloud extends VoiceBase {
  constructor(engine, channel, { seed = 1, seconds = 8 } = {}) {
    const ch = channel || engine.channel('v3cloud', { gain: 0.8, reverb: 0.35, delay: 0.12, grain: 0, duck: false });
    super(engine, ch, TRIM.cloud);
    this.engine = engine;
    this.channel = ch;
    this.node = this._worklet('v3-cloud', { seed, seconds }, { numberOfInputs: 1, channelCount: 2, channelCountMode: 'explicit' });
    this.node.connect(this.out);
    this._sources = [];
    this._last = '';
  }
  /** what to capture: AudioNodes, or 'music' (engine.out). Replaces the previous sources; no argument = none. */
  listen(...sources) {
    for (const s of this._sources) { try { s.disconnect(this.node); } catch (e) { /* gone */ } }
    this._sources = sources.map((s) => (s === 'music' ? this.engine.out : s)).filter((s) => {
      if (!s || !s.connect) return false;
      if (s === this.engine.bus || s === this.engine.outFront || s === this.channel.output || s === this.channel.input) {
        console.warn('[v3 cloud] that source would feed the cloud back into itself; ignored');
        return false;
      }
      return true;
    });
    for (const s of this._sources) s.connect(this.node);
    return this;
  }
  /**
   * Start, or move, the grains. p: {pos 0..1 (1 = now), spray s, size .01..0.4 s, density 2..120/s, pitch semitones,
   * pitchSpray semitones, scale [intervals], reverse 0..1, spread 0..1, level 0..1.5, attack s}. Omitted values keep
   * their last setting. Safe to call every frame.
   */
  play(p = {}, t) {
    const at = this._t(t), key = JSON.stringify(p, (k, v) => (typeof v === 'number' ? Math.round(v * 500) / 500 : v));
    if (this._playing && key === this._last) return this;
    this._last = key; this._playing = true;
    this._send({ type: 'play', p, t: at });
    return this;
  }
  stop(t, release = 0.6) { this._playing = false; this._send({ type: 'stop', release: num(release, 0.6), t: this._t(t) }); return this; }
  /** stop (true) or resume (false) capturing */
  freeze(on, t) { this._send({ type: 'freeze', on: !!on, t: this._t(t) }); return this; }
  /**
   * Loop the last `len` seconds (≤ 4); after each pass a fraction `loss` of its `seg`-long pieces falls out and the rest
   * dulls by `darken`, until nothing is left.
   */
  erode({ len = 2, loss = 0.18, seg = 0.09, level = 0.9, darken = 0.15 } = {}, t) {
    this._send({ type: 'erode', len, loss, seg, level, darken, t: this._t(t) });
    return this;
  }
  erodeStop(t, release = 0.5) { this._send({ type: 'erodeStop', release: num(release, 0.5), t: this._t(t) }); return this; }
  allOff(t) { this._playing = false; this._send({ type: 'alloff', t: this._t(t) }); return this; }
  dispose() { this.listen(); super.dispose(); }
}
