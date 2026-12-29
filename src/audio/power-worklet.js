/** power.js on the audio thread, last in the first score's chain. In: { set }, { shock }, { tune }. */
import { Power } from './power.js';
registerProcessor('stone-power', class extends AudioWorkletProcessor {
  constructor() { super(); this.p = new Power(sampleRate); this.port.onmessage = ({ data: d }) => { if ('set' in d) this.p.set(d.set); if (d.shock) this.p.shock(...d.shock); if (d.tune) this.p.tune(...d.tune); }; }
  process([i], [o]) { if (!i[0]) return true; o[0].set(i[0]); o[1].set(i[1] || i[0]); this.p.process(o[0], o[1], o[0].length); return true; }
});
