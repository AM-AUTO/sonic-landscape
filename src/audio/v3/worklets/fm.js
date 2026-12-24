/** 'v3-fm' processor. processorOptions {voices, patches, seed}; messages: fm-core events with `t` in seconds. */
import { createFM, fmMessage, fmProcess } from './fm-core.js';

class V3FM extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.st = createFM(sampleRate, o);
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ping') { this.port.postMessage({ type: 'pong', id: m.id }); return; }
      if (m.type === 'die') { this.dead = true; return; }
      if (m.t !== undefined) m.at = Math.max(0, Math.round(m.t * sampleRate));
      if (m.durS !== undefined) m.dur = Math.round(m.durS * sampleRate);
      fmMessage(this.st, m);
    };
  }
  process(inputs, outputs) {
    if (this.dead) return false;
    const out = outputs[0];
    if (!out || !out[0]) return true;
    fmProcess(this.st, out[0], out[1] || out[0], currentFrame);
    return true;
  }
}
registerProcessor('v3-fm', V3FM);
