// CPU cost of the DSP cores alone, measured in Node by process CPU time (robust on a loaded machine).
// Plays the densest plausible arrangement: four FM parts, PSG, strings, keys, acid, a drill break with rolls, the stylus.
import { createFM, fmMessage, fmProcess } from '../src/audio/v3/worklets/fm-core.js';
import { createPSG, psgMessage, psgProcess } from '../src/audio/v3/worklets/psg-core.js';
import { createStrings, stringsMessage, stringsProcess } from '../src/audio/v3/worklets/strings-core.js';
import { createKeys, keysMessage, keysProcess } from '../src/audio/v3/worklets/keys-core.js';
import { createAcid, acidMessage, acidProcess } from '../src/audio/v3/worklets/acid-core.js';
import { createBreak, breakMessage, breakProcess } from '../src/audio/v3/worklets/break-core.js';
import { createStylus, stylusMessage, stylusProcess } from '../src/audio/v3/worklets/grain-core.js';
import { PATCHES } from '../src/audio/v3/voices/patches.js';
import { bakeBreak } from '../src/audio/v3/voices/breaks-bake.js';
import { bakeTones, bakeMaterials } from '../src/audio/v3/voices/stylus-bake.js';

export function measureCores(seconds = 10, sr = 44100) {
  const at = (t) => Math.round(t * sr);
  const parts = [];
  const add = (name, st, process) => parts.push({ name, st, process, us: 0 });
  const fm = (name, voices, notes) => {
    const st = createFM(sr, { voices, patches: PATCHES });
    for (const [patch, midi, t, dur] of notes) fmMessage(st, { type: 'on', patch, midi, at: at(t), dur: at(dur), vel: 0.8 });
    add(name, st, fmProcess);
  };
  const seq = (n, step, f) => Array.from({ length: Math.floor(seconds / step) }, (_, i) => f(i, i * step)).slice(0, n);
  fm('fm pad (4 notes, unison)', 8, seq(99, 3, (i, t) => [55, 58, 62, 69].map((m) => ['warmPad', m, t, 2.9])).flat());
  fm('fm bass', 2, seq(999, 0.375, (i, t) => ['solidBass', 31, t, 0.3]));
  fm('fm lead', 4, seq(999, 0.75, (i, t) => ['reed', 74 - (i % 8), t, 0.7]));
  fm('fm pluck', 6, seq(999, 0.1875, (i, t) => ['metalPluck', 67 + (i % 7), t, 0.2]));
  const psg = createPSG(sr);
  seq(999, 0.375, (i, t) => { psgMessage(psg, { type: 'noise', at: at(t), dur: at(0.05), vel: 0.6 }); psgMessage(psg, { type: 'tone', ch: i % 3, midi: 79, at: at(t), dur: at(0.3), env: 'echo' }); });
  add('psg', psg, psgProcess);
  const str = createStrings(sr);
  seq(99, 3, (i, t) => [55, 62, 65, 70].forEach((midi) => stringsMessage(str, { type: 'note', midi, at: at(t), dur: at(2.9), vel: 0.7 })));
  add('strings', str, stringsProcess);
  const keys = createKeys(sr);
  seq(999, 0.75, (i, t) => keysMessage(keys, { type: 'note', midi: 62 + (i % 24), at: at(t), dur: at(0.5), vel: 0.7 }));
  add('keys', keys, keysProcess);
  const acid = createAcid(sr);
  seq(999, 0.094, (i, t) => acidMessage(acid, { type: 'note', midi: 31 + (i % 12), at: at(t), dur: at(0.06), vel: 0.8, accent: i % 8 === 0, slide: i % 8 === 6 }));
  add('acid', acid, (st, L, R, f) => acidProcess(st, L, R, f));
  const bk = bakeBreak({ seed: 3, bpm: 160, kit: 'drill' });
  const br = createBreak(sr, { data: bk.data, srcRate: bk.srcRate });
  seq(9999, 0.1875, (i, t) => breakMessage(br, { type: 'play', at: at(t), off: (i % 16) * (bk.loopLen / 16), srcLen: bk.loopLen / 16, gain: 0.7, group: 1 }));
  add('break player', br, breakProcess);
  const sty = createStylus(sr, { tones: bakeTones(sr), mats: bakeMaterials(sr) });
  stylusMessage(sty, { type: 'harmony', midis: [43, 55, 58, 62, 69], at: 0 });
  stylusMessage(sty, { type: 'material', id: 4, at: 0 });
  const sp = { rate: 0, pos: 0.4, dir: 1, slip: 0.3, level: 0.8, air: 0, freeze: 0 };
  const out4 = [new Float32Array(128), new Float32Array(128), new Float32Array(128), new Float32Array(128)];
  add('stylus', sty, (st, L, R, f) => { sp.rate = 4 + 150 * (f / (seconds * sr)); sp.pos = f / (seconds * sr); sp.freeze = f > seconds * sr * 0.7 ? 1 : 0; stylusProcess(st, out4, f, sp); });

  const L = new Float32Array(128), R = new Float32Array(128), blocks = Math.floor((seconds * sr) / 128);
  for (const p of parts) {
    const c0 = process.cpuUsage();
    for (let b = 0; b < blocks; b++) p.process(p.st, L, R, b * 128);
    const c = process.cpuUsage(c0);
    p.share = (c.user + c.system) / 1e6 / seconds;
  }
  return { parts: parts.map(({ name, share }) => ({ name, share })), total: parts.reduce((a, p) => a + p.share, 0) };
}
