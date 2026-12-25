/** 'v3-psg' | 'v3-strings' | 'v3-keys' | 'v3-acid' | 'v3-break' | 'v3-stylus' | 'v3-cloud' processors. Messages carry `t` / `durS` in seconds. */
import { createPSG, psgMessage, psgProcess } from './psg-core.js';
import { createStrings, stringsMessage, stringsProcess } from './strings-core.js';
import { createKeys, keysMessage, keysProcess } from './keys-core.js';
import { createAcid, acidMessage, acidProcess } from './acid-core.js';
import { createBreak, breakMessage, breakProcess } from './break-core.js';
import { createStylus, stylusMessage, stylusProcess } from './grain-core.js';
import { createCloud, cloudMessage, cloudProcess } from './cloud-core.js';

function toFrames(m) {
  if (m.t !== undefined) m.at = Math.max(0, Math.round(m.t * sampleRate));
  if (m.durS !== undefined) m.dur = Math.round(m.durS * sampleRate);
  return m;
}

/**
 * Housekeeping messages: 'ping' is answered once everything posted before it has been handled; 'die' ends the processor
 * (a source that keeps returning true is never collected, even when disconnected). True when the message was one of these.
 */
function house(proc, m) {
  if (m.type === 'ping') proc.port.postMessage({ type: 'pong', id: m.id });
  else if (m.type === 'die') proc.dead = true;
  else return false;
  return true;
}

function instrument(name, create, message, process) {
  registerProcessor(name, class extends AudioWorkletProcessor {
    constructor(options) {
      super();
      this.st = create(sampleRate, (options && options.processorOptions) || {});
      this.port.onmessage = (e) => { if (!house(this, e.data)) message(this.st, toFrames(e.data)); };
    }
    process(inputs, outputs) {
      if (this.dead) return false;
      const out = outputs[0];
      if (out && out[0]) process(this.st, out[0], out[1] || out[0], currentFrame);
      return true;
    }
  });
}

instrument('v3-psg', createPSG, psgMessage, psgProcess);
instrument('v3-strings', createStrings, stringsMessage, stringsProcess);
instrument('v3-keys', createKeys, keysMessage, keysProcess);
instrument('v3-break', createBreak, breakMessage, breakProcess);

registerProcessor('v3-acid', class extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const k = 'k-rate';
    return [
      { name: 'cutoff', defaultValue: 420, minValue: 40, maxValue: 8000, automationRate: k },
      { name: 'res', defaultValue: 0.75, minValue: 0, maxValue: 1, automationRate: k },
      { name: 'env', defaultValue: 0.6, minValue: 0, maxValue: 1, automationRate: k },
      { name: 'drive', defaultValue: 0.4, minValue: 0, maxValue: 1, automationRate: k },
    ];
  }
  constructor() {
    super();
    this.st = createAcid(sampleRate);
    this.p = { cutoff: 420, res: 0.75, env: 0.6, drive: 0.4 };
    this.port.onmessage = (e) => { if (!house(this, e.data)) acidMessage(this.st, toFrames(e.data)); };
  }
  process(inputs, outputs, params) {
    if (this.dead) return false;
    const out = outputs[0];
    if (!out || !out[0]) return true;
    const p = this.p;
    p.cutoff = params.cutoff[0]; p.res = params.res[0]; p.env = params.env[0]; p.drive = params.drive[0];
    acidProcess(this.st, out[0], out[1] || out[0], currentFrame, p);
    return true;
  }
});

registerProcessor('v3-stylus', class extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    const k = 'k-rate';
    return ['rate', 'pos', 'dir', 'slip', 'level', 'air', 'freeze', 'top', 'scatter'].map((name) => ({
      name, automationRate: k,
      defaultValue: name === 'pos' ? 0.5 : name === 'dir' ? 1 : name === 'top' ? 0.35 : name === 'scatter' ? -1 : 0,
      minValue: name === 'dir' || name === 'scatter' ? -1 : 0, maxValue: name === 'rate' ? 400 : name === 'level' ? 2 : 1,
    }));
  }
  constructor(options) {
    super();
    this.st = createStylus(sampleRate, (options && options.processorOptions) || {});
    this.p = { rate: 0, pos: 0.5, dir: 1, slip: 0, level: 0, air: 0, freeze: 0, top: 0.35, scatter: -1 };
    this.out = [null, null, null, null];
    this.port.onmessage = (e) => { if (!house(this, e.data)) stylusMessage(this.st, toFrames(e.data)); };
  }
  process(inputs, outputs, params) {
    if (this.dead) return false;
    const h = outputs[0], g = outputs[1];
    if (!h || !h[0] || !g || !g[0]) return true;
    const p = this.p, o = this.out;
    p.rate = params.rate[0]; p.pos = params.pos[0]; p.dir = params.dir[0]; p.slip = params.slip[0];
    p.level = params.level[0]; p.air = params.air[0]; p.freeze = params.freeze[0]; p.top = params.top[0]; p.scatter = params.scatter[0];
    o[0] = h[0]; o[1] = h[1] || h[0]; o[2] = g[0]; o[3] = g[1] || g[0];
    stylusProcess(this.st, o, currentFrame, p);
    return true;
  }
});

registerProcessor('v3-cloud', class extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.st = createCloud(sampleRate, (options && options.processorOptions) || {});
    this.port.onmessage = (e) => { if (!house(this, e.data)) cloudMessage(this.st, toFrames(e.data)); };
  }
  process(inputs, outputs) {
    if (this.dead) return false;
    const out = outputs[0], inp = inputs[0];
    if (!out || !out[0]) return true;
    const has = inp && inp.length;
    cloudProcess(this.st, has ? inp[0] : null, has ? inp[1] || inp[0] : null, out[0], out[1] || out[0], currentFrame);
    return true;
  }
});
