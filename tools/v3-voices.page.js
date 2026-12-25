// Render jobs for tools/v3-voices.mjs: each builds the real engine in an OfflineAudioContext and plays one voice.
import { createEngineV3 as createEngine } from '../src/audio/v3/engine.js';
import * as V from '../src/audio/v3/voices/index.js';
import { bakeBreak } from '../src/audio/v3/voices/breaks-bake.js';
import { stylusTables } from '../src/audio/v3/voices/stylus.js';
import { MATERIAL_NAMES } from '../src/audio/v3/voices/stylus-bake.js';

const SR = 44100;
const BASS = new Set(['slapBass', 'solidBass', 'subBass', 'growl', 'turbine']);
const PADS = new Set(['warmPad', 'darkPad', 'choir', 'stringsFM', 'hollowOrgan']);
const LEADS = new Set(['chipLead', 'reed', 'brass']);

/** typical material per patch: returns seconds */
function patchPhrase(fm, name) {
  if (PADS.has(name)) {
    [[45, 57, 61, 64, 71], [43, 57, 62, 67, 71]].forEach((ch, i) => ch.forEach((m, j) => fm.note(name, m, 0.1 + i * 3, 2.9, j ? 0.8 : 0.7)));
    return 7;
  }
  if (BASS.has(name)) {
    const line = [33, 33, 45, 33, 36, 40, 33, 43, 33, 33, 45, 31, 33, 36, 38, 40];
    line.forEach((m, i) => fm.note(name, m, 0.1 + i * 0.25, name === 'turbine' ? 0.24 : i % 4 === 2 ? 0.1 : 0.2, i % 4 ? 0.75 : 0.95));
    return 4.8;
  }
  if (LEADS.has(name)) {
    [[69, 0, 0.55], [73, 0.6, 0.4], [76, 1.1, 0.8], [71, 2.1, 0.4], [74, 2.6, 1.1]].forEach(([m, t, d], i) => fm.note(name, m, 0.1 + t, d, 0.8, { glideFrom: i === 3 ? 76 : undefined }));
    return 4.6;
  }
  if (name === 'gong') { [33, 33, 28].forEach((m, i) => fm.note(name, m, 0.1 + i * 1.5, 1.4, 0.8 + i * 0.06)); return 6; }
  if (name === 'stab') { [0, 0.75, 1.5, 2].forEach((t) => [54, 57, 61, 64].forEach((m) => fm.note(name, m, 0.1 + t, 0.18, 0.8))); return 3.6; }
  const seq = [57, 61, 64, 68, 71, 64, 73, 69];
  seq.forEach((m, i) => fm.note(name, m, 0.1 + i * 0.375, 0.3, 0.8));
  seq.slice(0, 4).forEach((m) => fm.note(name, m - (name === 'bell' ? 0 : 12), 3.2, 1.2, 0.8));
  return 5.2;
}

const JOBS = {};
const job = (name, seconds, run, opts = {}) => { JOBS[name] = { seconds, run, ...opts }; };

for (const name of Object.keys(V.PATCHES)) {
  const secs = PADS.has(name) ? 7 : BASS.has(name) ? 4.8 : LEADS.has(name) ? 4.6 : name === 'gong' ? 6 : name === 'stab' ? 3.6 : 5.2;
  job(`fm_${name}`, secs, ({ engine }) => { const fm = new V.FM(engine, engine.channel('a'), { voices: 8 }); patchPhrase(fm, name); });
}
job('fm_cc', 6, ({ engine }) => {
  const fm = new V.FM(engine, engine.channel('a'));
  for (let i = 0; i < 12; i++) fm.note('brass', 57, 0.1 + i * 0.45, 0.35, 0.8);
  fm.cc({ bright: 0 }, 0); fm.cc({ bright: 1 }, 1.6); fm.cc({ bright: 0.5, crunch: 1 }, 3.2);
});
job('fm_steal', 4, ({ engine }) => {
  const fm = new V.FM(engine, engine.channel('a'), { voices: 4 });
  for (let i = 0; i < 40; i++) fm.note('glassEP', 48 + (i * 7) % 24, 0.1 + i * 0.08, 1.5, 0.8);
  fm.allOff(3.4);
  fm.note('glassEP', 60, 3.45, 1, 0.8);
});

job('psg', 5, ({ engine }) => {
  const p = new V.PSG(engine, engine.channel('a'));
  [69, 73, 76, 71, 74, 69].forEach((m, i) => p.tone(0, m, 0.1 + i * 0.3, 0.25, 0.8, { env: 'echo' }));
  p.tone(1, 57, 2, 1.4, 0.8, { vib: true, env: 'swell', duty: 0.5 });
  p.tone(2, 45, 2, 1.4, 0.8, { env: 'sustain', duty: 0.25 });
  for (let i = 0; i < 8; i++) p.noise(3.5 + i * 0.15, 0.08, i % 2 ? 0.5 : 0.8, { rate: 9000 });
  p.noise(4.7, 0.2, 0.8, { mode: 'periodic', rate: 1800, env: 'sustain' });
});

const KIT_BPM = { dusty: 80, electro: 90, drill: 160, gabbro: 120, broken: 90 };
for (const [kit, bpm] of Object.entries(KIT_BPM)) {
  const loop = (8 * 60) / bpm;
  job(`breaks_${kit}`, loop + 0.6, ({ engine }) => {
    const br = new V.Breaks(engine, engine.channel('a'), { seed: 3, bpm, kit });
    for (let i = 0; i < 16; i++) br.slice(i, 0.05 + (i * loop) / 16, 0.8);
  }, { kit: [kit, bpm] });
}
job('breaks_edits', 7, ({ engine }) => {
  const br = new V.Breaks(engine, engine.channel('a'), { seed: 3, bpm: 160, kit: 'drill' });
  const beat = 60 / 160;
  br.slice(0, 0.1, 0.8); br.slice(2, 0.1 + beat / 2, 0.8);
  br.slice(2, 0.1 + beat, 0.8, { retrig: { n: 64, div: 4, curve: 0.93, pitch: 12 } });
  br.slice(4, 2.4, 0.8, { retrig: { n: 40, div: 16, curve: 1, pitch: 0 } });
  br.slice(6, 3.2, 0.8, { reverse: true }); br.slice(6, 3.4, 0.8, { rate: 1.5 }); br.slice(8, 3.6, 0.8, { rate: 0.5, dur: 0.3 });
  ['kick', 'snare', 'ghost', 'hat', 'open', 'ride', 'rim', 'tom', 'crash'].forEach((k, i) => br.hit(k, 4.2 + i * 0.28, 0.8));
});

job('acid', 8, ({ engine }) => {
  const a = new V.Acid(engine, engine.channel('a'));
  const line = [31, 31, 43, 31, 34, 31, 38, 43, 31, 46, 31, 43, 36, 38, 31, 34];
  const acc = [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0], sl = [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0];
  const s16 = 60 / 160 / 4;
  a.set({ cutoff: 300, res: 0.85, env: 0.6, drive: 0.45 }, 0);
  for (let i = 0; i < 80; i++) {
    const k = i % 16;
    a.note(line[k], 0.1 + i * s16, sl[(k + 1) % 16] ? s16 * 1.1 : s16 * 0.6, 0.8, { accent: !!acc[k], slide: !!sl[k] });
  }
  for (let i = 0; i < 70; i++) a.set({ cutoff: 250 + 1600 * Math.pow(i / 70, 2) }, 1.5 + i * 0.09);
});

const AMAJ9 = [45, 57, 61, 64, 71], GM9 = [43, 55, 58, 62, 69];
function stylus(engine) {
  const harm = engine.channel('harm'), ground = engine.channel('ground');
  return new V.Stylus(engine, { harm, ground });
}
function drive(st, t0, t1, f, step = 0.016) { for (let t = t0; t < t1; t += step) st.drive(f((t - t0) / (t1 - t0), t), t); }

job('stylus_sweep', 14, ({ engine }) => {
  const s = stylus(engine);
  s.setHarmony(AMAJ9, 0, 0); s.setMaterial(1, 0);
  drive(s, 0, 14, (u) => ({ rate: 2 * Math.pow(80, u), pos: 0.3 + 0.4 * u, dir: 1, slip: 0, level: 0.8, air: 0 }));
});
job('stylus_fused', 6, ({ engine }) => {
  const s = stylus(engine);
  s.setHarmony(AMAJ9, 0, 0); s.setMaterial(4, 0);
  drive(s, 0, 3, () => ({ rate: 56, pos: 0.4, dir: 1, level: 0.8 }));
  drive(s, 3, 6, () => ({ rate: 111, pos: 0.4, dir: 1, level: 0.8 }));
});
job('stylus_typical', 12, ({ engine }) => {
  // a roll: slow, gathering, fused, over a chord change, down again, up hill (reversed)
  const s = stylus(engine);
  s.setHarmony(AMAJ9, 0, 0); s.setMaterial(0, 0); s.setHarmony(GM9, 6, 0.2); s.setMaterial(1, 4);
  drive(s, 0, 4, (u) => ({ rate: 3 + 14 * u, pos: 0.2 + 0.2 * u, dir: 1, level: 0.8 }));
  drive(s, 4, 8, (u) => ({ rate: 18 + 70 * u, pos: 0.4 + 0.3 * u, dir: 1, level: 0.8 }));
  drive(s, 8, 12, (u) => ({ rate: 80 - 70 * u, pos: 0.7 - 0.3 * u, dir: -1, level: 0.8 }));
});
job('stylus_states', 12, ({ engine }) => {
  const s = stylus(engine);
  s.setHarmony(AMAJ9, 0, 0); s.setMaterial(9, 0);
  drive(s, 0, 3, (u) => ({ rate: 14, pos: 0.5, level: 0.8, slip: u, air: 0 }));
  drive(s, 3, 6, () => ({ rate: 14, pos: 0.5, level: 0.8, slip: 0, air: 1 }));
  drive(s, 6, 7, () => ({ rate: 10, pos: 0.6, level: 0.8, slip: 0, air: 0 }));
  s.freeze(true, 7);
  drive(s, 7, 10, () => ({ rate: 0, pos: 0.6, level: 0.8, air: 0 }));
  s.freeze(false, 10);
  drive(s, 10, 12, () => ({ rate: 0, level: 0.8 }));
});
const MATS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
job('stylus_materials', MATS.length * 1.5 + 0.3, ({ engine }) => {
  const s = stylus(engine);
  s.setHarmony(AMAJ9, 0, 0);
  s.node.disconnect(s.out);                                   // ground alone
  MATS.forEach((m, i) => {
    s.setMaterial(m, i * 1.5);
    drive(s, i * 1.5, i * 1.5 + 0.8, () => ({ rate: 6, pos: 0.45, level: 0.8 }));
    drive(s, i * 1.5 + 0.8, i * 1.5 + 1.5, () => ({ rate: 55, pos: 0.45, level: 0.8 }));
  });
});

// density and grain length swept together, the top closed then opened
job('stylus_perform', 14, ({ engine }) => {
  const s = stylus(engine);
  s.setHarmony(AMAJ9, 0, 0); s.setMaterial(1, 0);
  drive(s, 0, 9, (u) => ({ rate: V.Stylus.rateFor(u), pos: 0.3 + 0.3 * u, level: 0.8, top: 0 }));
  drive(s, 9, 12, () => ({ rate: 22, pos: 0.5, level: 0.8, top: 1 }));
  drive(s, 12, 14, (u) => ({ rate: V.Stylus.rateFor(1 - u), pos: 0.5, level: 0.8, top: 0.35 }));
});

// capture pad and drums; freeze and smear; scrub; let a loop fall apart
job('cloud', 18, ({ engine }) => {
  const a = engine.channel('a', { gain: 0.6 }), d = engine.channel('d', { gain: 0.6, duck: false });
  const fm = new V.FM(engine, a), br = new V.Breaks(engine, d, { seed: 3, bpm: 120, kit: 'electro' });
  [[45, 57, 61, 64], [43, 55, 59, 62]].forEach((ch, i) => ch.forEach((m) => fm.note('warmPad', m, 0.05 + i * 2, 1.9, 0.7)));
  for (let i = 0; i < 16; i++) br.slice(i, 0.05 + i * 0.25, 0.8);
  const c = new V.Cloud(engine, null, { seed: 5 });
  c.listen('music', d.output);
  c.freeze(true, 4);
  c.play({ pos: 1, spray: 0.3, size: 0.18, density: 30, spread: 0.9, level: 0.8 }, 4.05);
  for (let t = 6; t < 8; t += 0.05) c.play({ pos: 1 - (t - 6) / 2, size: 0.06, density: 60, spray: 0.02 }, t);      // scrub
  c.play({ pos: 0.7, size: 0.25, density: 14, pitch: 12, pitchSpray: 7, scale: [0, 7], reverse: 0.4, spray: 0.8 }, 8);
  c.stop(9.5, 0.4);
  c.erode({ len: 2, loss: 0.2, seg: 0.12 }, 10);
});

job('strings', 7, ({ engine }) => {
  const s = new V.Strings(engine, engine.channel('a'));
  s.chord([55, 58, 62, 69], 0.1, 2.9, 0.8, { bright: 0.45 });
  s.chord([51, 58, 62, 67, 69], 3.1, 2.9, 0.8, { bright: 0.65 });
});
job('keys', 7, ({ engine }) => {
  const k = new V.Keys(engine, engine.channel('a'));
  [[62, 0], [66, 0.4], [69, 0.8], [64, 1.6], [67, 2.0], [62, 2.0], [50, 2.6], [57, 2.6], [74, 3.2], [73, 3.5]].forEach(([m, t]) => k.note(m, 0.1 + t, 0.5, 0.8));
  [50, 57, 62, 66, 69].forEach((m, i) => k.note(m, 4.2 + i * 0.02, 1.4, 0.8));
});
job('tape', 6, ({ engine }) => { const t = new V.Tape(engine); t.set({ hiss: 0.7, crackle: 0.7, wow: 0.7 }, 0); t.lift(4.2); });

/** everything at once: the CPU test */
function full({ engine }) {
  const ch = (n, o) => engine.channel(n, o);
  const beat = 0.375, bars = 16;
  const fmPad = new V.FM(engine, ch('pad', { gain: 0.5 })), fmBass = new V.FM(engine, ch('bass', { gain: 0.6, reverb: 0.05 }), { voices: 2 });
  const fmLead = new V.FM(engine, ch('lead', { gain: 0.4 }), { voices: 4 }), fmPl = new V.FM(engine, ch('pl', { gain: 0.4 }), { voices: 6 });
  const psg = new V.PSG(engine, ch('psg', { gain: 0.3 })), br = new V.Breaks(engine, ch('brk', { gain: 0.7 }), { bpm: 160, kit: 'drill' });
  const ac = new V.Acid(engine, ch('acid', { gain: 0.4 })), str = new V.Strings(engine, ch('str', { gain: 0.5 })), keys = new V.Keys(engine, ch('keys', { gain: 0.4 }));
  const tape = new V.Tape(engine), s = stylus(engine);
  tape.set({ hiss: 0.3, crackle: 0.3, wow: 0.4 }, 0);
  ac.set({ cutoff: 500, res: 0.8, env: 0.5, drive: 0.4 }, 0);
  for (let t = 0; t < 12; t += 3) {
    for (const m of [55, 58, 62, 69]) fmPad.note('warmPad', m, t, 2.9, 0.7);
    str.chord([55, 62, 65, 70], t, 2.9, 0.7);
  }
  for (let i = 0; i < 12 / (beat / 4); i++) {
    const t = i * beat / 4;
    if (i % 2 === 0) br.slice((i / 2) % 16, t, 0.8);
    ac.note(31 + [0, 0, 12, 0, 3, 7, 0, 10][i % 8], t, 0.06, 0.8, { accent: i % 8 === 0, slide: i % 8 === 6 });
    if (i % 4 === 0) { fmBass.note('solidBass', 31, t, 0.3, 0.8); fmPl.note('metalPluck', 67 + (i % 7), t, 0.2, 0.7); psg.noise(t, 0.05, 0.6); }
    if (i % 8 === 0) { fmLead.note('reed', 74 - (i % 16) / 2, t, 0.7, 0.8); psg.tone(0, 79, t, 0.2, 0.6, { env: 'echo' }); keys.note(62 + (i % 24), t, 0.5, 0.7); }
  }
  s.setHarmony(GM9, 0, 0); s.setMaterial(4, 0);
  drive(s, 0, 12, (u) => ({ rate: 4 + 100 * u, pos: u, level: 0.8, slip: 0.3 }));
  void bars;
}
job('full', 8, full);
job('dryfull', 8, full);          // the same voices with no engine around them: the worklets' own cost in the browser
job('baseline', 4, ({ engine }) => { engine.channel('a'); });

// level check through the real engine, default channels, one voice after another
const SECTIONS = ['fm', 'breaks', 'stylus', 'acid', 'strings', 'keys', 'psg', 'cloud'];
job('mix_levels', SECTIONS.length * 3, ({ engine }) => {
  const ch = (n) => engine.channel(n);
  const at = (i) => i * 3 + 0.05;
  const fm = new V.FM(engine, ch('fm'));
  [45, 57, 61, 64, 71].forEach((m) => fm.note('warmPad', m, at(0), 2.3, 0.8));
  const br = new V.Breaks(engine, ch('brk'), { seed: 3, bpm: 160, kit: 'drill' });
  for (let i = 0; i < 14; i++) br.slice(i, at(1) + i * 0.1875, 0.8);
  const s = stylus(engine);
  s.setHarmony(AMAJ9, 0, 0); s.setMaterial(1, 0);
  drive(s, at(2), at(2) + 2.5, (u) => ({ rate: 4 + 80 * u, pos: 0.4, level: 0.8 }));
  s.drive({ rate: 0, level: 0 }, at(2) + 2.5);
  const ac = new V.Acid(engine, ch('acid'));
  for (let i = 0; i < 24; i++) ac.note(31 + [0, 0, 12, 0, 3, 7, 0, 10][i % 8], at(3) + i * 0.094, 0.06, 0.8, { accent: i % 8 === 0 });
  new V.Strings(engine, ch('str')).chord([55, 58, 62, 69], at(4), 2.3, 0.8);
  const k = new V.Keys(engine, ch('keys'));
  [62, 66, 69, 64, 67, 50, 74, 73].forEach((m, i) => k.note(m, at(5) + i * 0.3, 0.5, 0.8));
  const p = new V.PSG(engine, ch('psg'));
  [69, 73, 76, 71, 74, 69, 73, 76].forEach((m, i) => p.tone(i % 2, m, at(6) + i * 0.3, 0.28, 0.8, { env: 'sustain' }));
  // the cloud replays the strings it heard
  const c = new V.Cloud(engine, null, { seed: 5 });
  c.listen(ch('str').output);
  c.freeze(true, at(5) - 0.2);
  c.play({ pos: 0.8, spray: 0.2, size: 0.15, density: 30, level: 0.8 }, at(7));
  c.stop(at(7) + 2.3, 0.2);
}, { marks: SECTIONS.map((n, i) => [n, i * 3, i * 3 + 2.6]) });

/**
 * A dry stand-in for the engine: the same gain staging to the master (channel gain, bus 0.75, glue compressor, make-up,
 * final 0.95) with no sends, so a job renders several times faster. 'mix_' / 'full' / 'baseline' / 'cloud' jobs use the real engine.
 */
function rig(ctx) {
  const bus = new GainNode(ctx, { gain: 0.75 });
  const glue = new DynamicsCompressorNode(ctx, { threshold: -16, knee: 14, ratio: 2.4, attack: 0.025, release: 0.28 });
  const out = new GainNode(ctx, { gain: 1.15 * 0.95 });
  bus.connect(glue); glue.connect(out); out.connect(ctx.destination);
  const channels = new Map();
  return {
    ctx, record() {},
    channel(name, o = {}) {
      let c = channels.get(name);
      if (!c) { const input = new GainNode(ctx, { gain: o.gain ?? 0.8 }); input.connect(bus); c = { input, set() {} }; channels.set(name, c); }
      return c;
    },
  };
}

async function render(name, real = false) {
  const j = JOBS[name];
  const ctx = new OfflineAudioContext(2, Math.ceil(j.seconds * SR), SR);
  const engine = real || /^(mix_|full|baseline|cloud)/.test(name) ? await createEngine(ctx, { seed: 7 }) : rig(ctx);
  await V.loadV3Worklets(ctx);
  const t0 = performance.now();
  j.run({ engine, ctx });
  const setupMs = performance.now() - t0;
  await V.syncV3(ctx);
  const t1 = performance.now();
  const out = await ctx.startRendering();
  const renderMs = performance.now() - t1;
  const L = out.getChannelData(0), R = out.getChannelData(1);
  const inter = new Float32Array(L.length * 2);
  for (let i = 0; i < L.length; i++) { inter[i * 2] = L[i]; inter[i * 2 + 1] = R[i]; }
  await fetch(`/__upload/${name}`, { method: 'POST', body: inter.buffer });
  return { setupMs, renderMs, seconds: j.seconds, marks: j.marks };
}

/** the raw baked material, outside the engine */
async function raw() {
  const out = {};
  const send = (name, data, sr) => fetch(`/__upload/raw_${name}?sr=${sr}&ch=1`, { method: 'POST', body: data.slice().buffer });
  for (const [kit, bpm] of Object.entries(KIT_BPM)) {
    const t0 = performance.now();
    const b = bakeBreak({ seed: 3, bpm, kit });
    out[kit] = performance.now() - t0;
    await send(`break_${kit}`, b.data.subarray(0, b.loopLen), b.srcRate);
  }
  const t0 = performance.now();
  const t = stylusTables(SR);
  out.stylusTables = performance.now() - t0;
  await send('tone_lo', t.tones.lo, SR);
  const seen = [...new Set(t.mats)];
  const all = new Float32Array(seen.reduce((a, m) => a + m.data.length, 0));
  let o = 0;
  for (const m of seen) { all.set(m.data, o); o += m.data.length; }
  await send('materials', all, SR);
  out.materialOrder = seen.map((m) => m.name);
  void MATERIAL_NAMES;
  return out;
}

window.v3 = { jobs: Object.keys(JOBS), render, raw };
