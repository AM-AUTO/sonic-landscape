/** Worklet loading and the small amount every voice shares. */
const loading = new WeakMap();

/** load the v3 processors into ctx (idempotent) */
export function loadV3Worklets(ctx) {
  let p = loading.get(ctx);
  if (!p) {
    if (!ctx.audioWorklet) return Promise.reject(new Error('AudioWorklet unavailable'));
    p = Promise.all([
      ctx.audioWorklet.addModule(new URL('../worklets/fm.js', import.meta.url)),
      ctx.audioWorklet.addModule(new URL('../worklets/instruments.js', import.meta.url)),
    ]).then(() => true);
    loading.set(ctx, p);
    p.catch(() => loading.delete(ctx));
  }
  return p;
}

/**
 * Level-match trims, one per voice (measured with tools/v3-voices.mjs: vel 0.8 into a default channel lands near -18 dBFS
 * RMS at the destination on typical material).
 */
export const TRIM = { fm: 1, psg: 1.5, breaks: 1.9, acid: 2.2, stylusHarm: 1.05, stylusGround: 1.05, cloud: 1.5, strings: 0.95, keys: 1.2, tape: 1 };

const num = (v, d) => (Number.isFinite(v) ? v : d);

const live = new WeakMap();                                    // ctx -> Set of voices with a worklet node

/**
 * OfflineAudioContext only: resolves once every v3 voice of ctx has received everything posted to it so far. Messages race
 * the start of an offline render otherwise (nothing sounds). Call before startRendering() / resume(). Live playback does
 * not need it.
 */
export async function syncV3(ctx) {
  const set = live.get(ctx);
  if (set) await Promise.all([...set].map((v) => v.sync()));
}

export class VoiceBase {
  constructor(engine, channel, trim) {
    this.engine = engine;
    this.ctx = engine.ctx;
    this.out = new GainNode(this.ctx, { gain: trim });
    this.out.connect((channel && channel.input) || channel);
    this.node = null;
  }
  _worklet(name, processorOptions, extra = {}) {
    const node = new AudioWorkletNode(this.ctx, name, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2], processorOptions, ...extra });
    this._pings = new Map(); this._seq = 0;
    node.port.onmessage = (e) => {
      const m = e.data, done = m && m.type === 'pong' && this._pings.get(m.id);
      if (done) { this._pings.delete(m.id); done(); }
    };
    if (!live.has(this.ctx)) live.set(this.ctx, new Set());
    live.get(this.ctx).add(this);
    return node;
  }
  /** resolves when the processor has handled everything sent so far */
  sync() {
    return new Promise((resolve) => { const id = ++this._seq; this._pings.set(id, resolve); this.node.port.postMessage({ type: 'ping', id }); });
  }
  _t(t) { return num(t, this.ctx.currentTime); }
  _send(msg) { this.node.port.postMessage(msg); }
  /** release everything sounding at t and forget anything scheduled after it */
  allOff(t) { this._send({ type: 'alloff', t: this._t(t) }); }
  dispose() {
    live.get(this.ctx)?.delete(this);
    try { this._send({ type: 'die' }); this.node.disconnect(); this.out.disconnect(); } catch (e) { /* already gone */ }
  }
}
export { num };
