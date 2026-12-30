/** The performer on the audio thread. In: { load }, { land, events }, { off }. Out: { t0 } whenever beat one moves. */
import { Performer } from './performer.js';
import { GLENS } from './glens.js';
registerProcessor('glen', class extends AudioWorkletProcessor {
  constructor() {
    super(); this.p = null; this.idle = 1e9; this.g = 0;
    this.port.onmessage = ({ data: d }) => {
      if (d.off) { this.p = null; return; }
      if (d.load) { const G = GLENS[d.load.id]; this.p = new Performer(sampleRate, { ...G, sample: d.load.sample, seed: d.load.seed }); if (d.load.join) this.p.join(d.load.join); this.begun = false; this.idle = 1e9; this.g = 0; return; }
      if (!this.p) return; this.idle = 0; if (!this.begun) { this.begun = true; this.port.postMessage({ t0: currentTime }); }
      this.p.feed(d.land); for (const [name, v] of d.events) this.p.event(name, v);
    };
  }
  /** nothing heard from the game for a third of a second (a menu, the end): fade, then stand still */
  process(_, [o]) {
    const P = this.p; if (!P || !this.begun) return true; const n = o[0].length, r = o[1] || o[0]; this.idle += n / sampleRate; const to = this.idle > 0.35 ? 0 : 1; if (!to && this.g < 0.001) return true;
    P.process(o[0], r, n); for (let i = 0; i < n; i++) { this.g += (to - this.g) * 0.0002; o[0][i] *= this.g; if (r !== o[0]) r[i] *= this.g; }
    const M = P.mood, key = P.n + (M.odd || '') + M.storm; if (key !== this.key) { this.key = key; this.port.postMessage({ now: { ...M, beat: Math.max(0, P.n) / 4, bpm: P.bpmNow, at: currentTime, pcs: P.chord.pad.concat(P.chord.bass).map((m) => m % 12) } }); }
    if (P.rephased) { P.rephased = false; this.port.postMessage({ t0: currentTime }); }
    return true;
  }
});
