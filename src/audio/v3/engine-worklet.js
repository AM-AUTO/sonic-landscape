/** 'v3-space' (inputs: reverb send, delay send) and 'v3-master'. DSP in engine-core.js. */
import { createReverbState, reverbProcess, createDelayState, delayProcess, createMasterState, masterProcess, setMonoLow } from './engine-core.js';

const P = (name, defaultValue, minValue, maxValue) => ({ name, defaultValue, minValue, maxValue, automationRate: 'k-rate' });

registerProcessor('v3-space', class extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [P('size', 4, 0.3, 30), P('damp', 7500, 300, 20000), P('freeze', 0, 0, 1), P('rwet', 0.8, 0, 2),
      P('time', 0.375, 0.02, 4.8), P('fb', 0.45, 0, 0.94), P('tone', 3200, 300, 18000), P('dwet', 0.55, 0, 2)];
  }
  constructor() {
    super();
    this.rv = createReverbState(sampleRate);
    this.dl = createDelayState(sampleRate);
    this.send = [new Float32Array(128), new Float32Array(128)];
    this.mix = [new Float32Array(128), new Float32Array(128)];
  }
  process(inputs, outputs, p) {
    const out = outputs[0], L = out[0], R = out[1], n = L.length;
    const rin = inputs[0], din = inputs[1], send = this.send, mix = this.mix;
    send[0].fill(0); send[1].fill(0);
    delayProcess(this.dl, din.length ? din[0] : null, din.length ? din[1] || din[0] : null, L, R, send[0], send[1], n, p.time[0], p.fb[0], p.tone[0], p.dwet[0]);
    // the delay's repeats bloom into the room
    let a = null, b = null;
    if (!this.dl.asleep || rin.length) {
      for (let i = 0; i < n; i++) { mix[0][i] = send[0][i] + (rin.length ? rin[0][i] : 0); mix[1][i] = send[1][i] + (rin.length ? (rin[1] || rin[0])[i] : 0); }
      a = mix[0]; b = mix[1];
    }
    reverbProcess(this.rv, a, b, L, R, n, p.size[0], p.damp[0], p.freeze[0], p.rwet[0]);
    return true;
  }
});

registerProcessor('v3-master', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.st = createMasterState(sampleRate);
    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.monoLow) setMonoLow(this.st, m.monoLow);
      if (m.width !== undefined) this.st.width = m.width;
      if (m.govern !== undefined) this.st.govern = m.govern;
    };
  }
  process(inputs, outputs) {
    const i = inputs[0], o = outputs[0];
    masterProcess(this.st, i.length ? i[0] : null, i.length ? i[1] || i[0] : null, o[0], o[1], o[0].length);
    return true;
  }
});
