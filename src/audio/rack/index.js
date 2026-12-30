/** The rack in the page: loads a glen's bed and recording, and passes the stone on to the audio thread. */
import { GLENS } from './glens.js';
import { Listener } from './listen.js';

export async function createRack(ctx, { seed = 1 } = {}) {
  await ctx.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
  const node = new AudioWorkletNode(ctx, 'glen', { numberOfInputs: 0, outputChannelCount: [2] }), gain = ctx.createGain(); gain.gain.value = 0; node.connect(gain).connect(ctx.destination);
  const sounds = new Map(); let now = null, ear = null, level = null, t0 = 0, runs = 0, joined = false, failed = false; node.port.onmessage = ({ data }) => { if ('t0' in data) t0 = data.t0; if (data.now) now = data.now; }; node.onprocessorerror = () => { failed = true; console.error('[rack] the audio thread stopped'); };
  /** without its recording a glen still plays; the choir and the cries are just missing */
  const recording = (file) => { if (!sounds.has(file)) sounds.set(file, fetch(new URL('../../../assets/sounds/' + file, import.meta.url)).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).then((b) => ctx.decodeAudioData(b)).then((b) => b.getChannelData(0).slice()).catch((e) => { console.warn('[rack] no recording:', String(e)); return null; })); return sounds.get(file); };
  return {
    has: (id) => !failed && !!GLENS[id],
    async load(def, state = null) {
      const G = GLENS[def.id], run = ++runs, sample = await Promise.race([recording(G.track.owl.file), new Promise((r) => setTimeout(() => r(null), 5000))]); if (run !== runs) return; level = def; now = null; ear = new Listener(def, G.track); joined = false; const join = state ? ear.joined(state) : null;
      node.port.postMessage({ load: { id: def.id, sample, seed: (seed + 7919 * runs) >>> 0, join } }); joined = true;
    },
    update(state) { if (ear && joined && state.level && level.id === state.level.id) node.port.postMessage(ear.read(state)); },
    stop() { runs++; ear = null; node.port.postMessage({ off: true }); },
    volume(v) { gain.gain.setTargetAtTime(v, ctx.currentTime, 0.04); },
    /** { storm 0..1, odd, open, pcs }: how wild the music is this moment */
    get mood() { return level && now; },
    clock() { if (level && now && now.bpm) { const beat = Math.max(0, now.beat + Math.min(0.5, ctx.currentTime - now.at) * now.bpm / 60); return { bpm: now.bpm, beat, phase: beat % 1, bar: Math.floor(beat / 4), section: null }; } if (!level) return { bpm: 0, beat: 0, phase: 0, bar: 0, section: null }; const bpm = GLENS[level.id].track.bpm, beat = Math.max(0, ctx.currentTime - t0) * bpm / 60; return { bpm, beat, phase: beat % 1, bar: Math.floor(beat / 4), section: null }; },
    dispose() { node.disconnect(); gain.disconnect(); },
  };
}
