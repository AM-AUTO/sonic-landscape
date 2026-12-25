// v3 voices: the DSP cores and bakes, run in Node without Web Audio.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFM, fmMessage, fmProcess, ALGORITHMS } from '../src/audio/v3/worklets/fm-core.js';
import { createPSG, psgMessage, psgProcess } from '../src/audio/v3/worklets/psg-core.js';
import { createStrings, stringsMessage, stringsProcess } from '../src/audio/v3/worklets/strings-core.js';
import { createKeys, keysMessage, keysProcess, preparation } from '../src/audio/v3/worklets/keys-core.js';
import { createAcid, acidMessage, acidProcess } from '../src/audio/v3/worklets/acid-core.js';
import { createBreak, breakMessage, breakProcess } from '../src/audio/v3/worklets/break-core.js';
import { createStylus, stylusMessage, stylusProcess, quantiseRate, grainSeconds, autoScatter } from '../src/audio/v3/worklets/grain-core.js';
import { PATCHES } from '../src/audio/v3/voices/patches.js';
import { bakeBreak, retrigPlan, kick, KICKS, KITS, HIT_KINDS } from '../src/audio/v3/voices/breaks-bake.js';
import { bakeTones, bakeMaterials, MATERIAL_IDS } from '../src/audio/v3/voices/stylus-bake.js';
import { createCloud, cloudMessage, cloudProcess, quantiseSemis } from '../src/audio/v3/worklets/cloud-core.js';
import { mulberry32 } from '../src/core/rng.js';
import { Tape, bakeTape, tapeTables } from '../src/audio/v3/voices/tape.js';
import { mtof } from '../src/audio/v3/worklets/util.js';
import { fft } from '../tools/lib/wav.mjs';

const SR = 44100, B = 128;

/** run a stereo core for `sec` seconds; returns [L, R] */
function run(proc, st, sec, from = 0) {
  const n = Math.floor((sec * SR) / B) * B, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i += B) proc(st, L.subarray(i, i + B), R.subarray(i, i + B), from + i);
  return [L, R];
}
const at = (t) => Math.round(t * SR);
const peak = (x, a = 0, b = x.length) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(x[i])); return m; };
const rms = (x, a = 0, b = x.length) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return Math.sqrt(e / Math.max(1, b - a)); };
const finite = (x) => x.every((v) => Number.isFinite(v));
const maxStep = (x, a = 0, b = x.length) => { let m = 0; for (let i = a + 1; i < b; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
/** normalised autocorrelation at a lag */
function corr(x, a, b, lag) {
  let c = 0, e1 = 0, e2 = 0;
  for (let i = a; i + lag < b; i++) { c += x[i] * x[i + lag]; e1 += x[i] * x[i]; e2 += x[i + lag] * x[i + lag]; }
  return c / Math.sqrt(e1 * e2 || 1);
}
function centroid(x, sr = SR) {
  const N = 4096, re = new Float64Array(N), im = new Float64Array(N);
  let num = 0, den = 0;
  for (let s = 0; s + N <= x.length; s += N) {
    for (let i = 0; i < N; i++) { re[i] = x[s + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) { const p = re[k] * re[k] + im[k] * im[k]; num += p * ((k * sr) / N); den += p; }
  }
  return num / (den || 1);
}

test('patches: at least 16, all well formed', () => {
  const names = Object.keys(PATCHES);
  assert.ok(names.length >= 16);
  for (const n of ['warmPad', 'glassEP', 'hollowOrgan', 'slapBass', 'solidBass', 'metalPluck', 'brass', 'bell', 'growl', 'choir', 'stringsFM', 'turbine']) assert.ok(PATCHES[n], n);
  for (const n of names) {
    const p = PATCHES[n];
    assert.ok(p.alg >= 0 && p.alg <= 7 && p.ops.length === 4, n);
    for (const o of p.ops) {
      assert.ok(o.tl >= 0 && o.tl <= 127 && o.ar >= 0 && o.ar <= 31 && o.dr >= 0 && o.dr <= 31 && o.sr >= 0 && o.sr <= 31 && o.sl >= 0 && o.sl <= 15 && o.rr >= 0 && o.rr <= 15, n);
    }
  }
});

test('fm: every algorithm and every patch sounds, stays finite, and releases to silence', () => {
  assert.equal(ALGORITHMS.length, 8);
  const cases = [...ALGORITHMS.map((_, alg) => ({ ...PATCHES.glassEP, alg })), ...Object.values(PATCHES)];
  for (const patch of cases) {
    const st = createFM(SR, { patches: PATCHES });
    fmMessage(st, { type: 'on', patch, midi: 57, at: 0, dur: at(1.2), vel: 0.8 });
    const [L, R] = run(fmProcess, st, 8);
    assert.ok(finite(L) && finite(R));
    assert.ok(rms(L, 0, at(1.2)) > 0.002, `silent, alg ${patch.alg}`);
    assert.ok(peak(L) < 1.2);
    assert.ok(rms(L, at(7), at(7.4)) < 0.002, `still ringing, alg ${patch.alg}`);
  }
});

test('fm: notes start on the exact sample; stealing and all-off leave no clicks', () => {
  const st = createFM(SR, { patches: PATCHES });
  fmMessage(st, { type: 'on', patch: 'hollowOrgan', midi: 60, at: 1000, dur: at(0.2), vel: 0.8 });
  const [L] = run(fmProcess, st, 0.2);
  assert.equal(peak(L, 0, 1000), 0);
  assert.ok(peak(L, 1000, 1400) > 0.001);

  const steady = createFM(SR, { patches: PATCHES, voices: 2 });
  fmMessage(steady, { type: 'on', patch: 'hollowOrgan', midi: 72, at: 0, dur: at(1), vel: 0.8 });
  const ref = maxStep(run(fmProcess, steady, 0.6)[0], at(0.2));
  const s = createFM(SR, { patches: PATCHES, voices: 2 });
  for (let i = 0; i < 30; i++) fmMessage(s, { type: 'on', patch: 'hollowOrgan', midi: 60 + (i % 12), at: at(0.03 * i), dur: at(2), vel: 0.8 });
  fmMessage(s, { type: 'on', patch: 'hollowOrgan', midi: 60, at: at(1.5), dur: at(1), vel: 0.8 });
  fmMessage(s, { type: 'alloff', at: at(1.1) });
  const [y] = run(fmProcess, s, 2);
  assert.ok(maxStep(y) < ref * 8, `click: step ${maxStep(y)} vs steady ${ref}`);
  assert.ok(rms(y, at(1.7), at(1.95)) < 0.002, 'all-off drops the note queued after it');
});

test('psg: in tune, and the noise channel works', () => {
  const st = createPSG(SR);
  psgMessage(st, { type: 'tone', ch: 0, midi: 69, at: 0, dur: SR, vel: 0.8, env: 'sustain' });
  const [L] = run(psgProcess, st, 1);
  assert.ok(corr(L, at(0.2), at(0.8), Math.round(SR / 440)) > 0.9);
  psgMessage(st, { type: 'noise', at: at(1.2), dur: at(0.1), vel: 0.8, rate: 9000 });
  const [N] = run(psgProcess, st, 0.3, at(1.2));
  assert.ok(finite(N) && rms(N, 0, at(0.05)) > 0.005);
});

test('strings and keys: finite, audible, and they stop', () => {
  const s = createStrings(SR);
  [55, 62, 67].forEach((midi) => stringsMessage(s, { type: 'note', midi, at: 0, dur: at(0.8), vel: 0.8 }));
  const [L] = run(stringsProcess, s, 3);
  assert.ok(finite(L) && rms(L, at(0.4), at(0.8)) > 0.01 && rms(L, at(2.5)) < 0.001);
  for (const midi of [48, 55, 60, 62, 64, 67, 71, 76]) {
    const k = createKeys(SR);
    keysMessage(k, { type: 'note', midi, at: 0, dur: at(0.4), vel: 0.8 });
    const [K] = run(keysProcess, k, 1.2);
    assert.ok(finite(K) && rms(K, 0, at(0.1)) > 0.01 && rms(K, at(1)) < 0.003, `key ${midi}`);
    assert.deepEqual(preparation(midi), preparation(midi));       // the same key is always prepared the same way
  }
  assert.ok(new Set(Array.from({ length: 24 }, (_, i) => preparation(48 + i).type)).size >= 3);
});

test('acid: a slide glides without restarting the envelope; accent is louder', () => {
  const play = (accent) => {
    const a = createAcid(SR);
    acidMessage(a, { type: 'note', midi: 36, at: 0, dur: at(0.22), vel: 0.8, accent });
    acidMessage(a, { type: 'note', midi: 48, at: at(0.2), dur: at(0.2), vel: 0.8, slide: true });
    const [L] = run(acidProcess, a, 0.6);
    return { L, a };
  };
  const { L, a } = play(false);
  assert.ok(finite(L) && peak(L) < 1);
  assert.ok(Math.abs(a.freq - mtof(48)) < 1);
  assert.ok(a.fenv < 0.3, 'envelope was retriggered by the slide');
  assert.ok(rms(play(true).L, 0, at(0.1)) > rms(L, 0, at(0.1)));
  assert.ok(rms(L, at(0.5)) < 0.005);
});

test('breaks: every kit bakes to 8-bit, 16 slices, quickly, and each drum is there', () => {
  for (const kit of Object.keys(KITS)) {
    const t0 = performance.now();
    const b = bakeBreak({ seed: 5, bpm: 120, kit });
    assert.ok(performance.now() - t0 < 900, 'bake too slow');
    assert.ok(b.data.every((v) => Number.isFinite(v) && Math.abs(v) <= 1));
    assert.equal(b.loopLen % 16, 0);
    assert.ok(Math.abs(b.loopLen / b.srcRate - 4) < 0.01, 'two bars at 120');
    const q = b.data.subarray(0, 500);
    assert.ok(q.every((v) => Math.abs(v * 127 - Math.round(v * 127)) < 1e-4), 'not 8-bit');
    for (const k of HIT_KINDS) assert.ok(peak(b.data, b.hits[k][0], b.hits[k][0] + b.hits[k][1]) > 0.2, `${kit} ${k}`);
    assert.ok(rms(b.data, 0, b.loopLen / 16) > 0.05, 'first slice has the downbeat');
    const c = centroid(b.data.subarray(0, b.loopLen), b.srcRate);
    assert.ok(c > 500 && c < 3000, `${kit} balance: centroid ${c}`);
  }
  assert.deepEqual(bakeBreak({ seed: 5, kit: 'drill' }).data.slice(0, 64), bakeBreak({ seed: 5, kit: 'drill' }).data.slice(0, 64));
});

test('breaks: rolls accelerate and climb; fast rolls fuse to tone; a new slice kills the queued strikes', () => {
  const p = retrigPlan(0.5, { n: 24, div: 4, curve: 0.85, pitch: 12 });
  assert.equal(p.length, 24);
  assert.ok(p[1].gap < p[0].gap && p[23].gap < p[10].gap && p[23].semis === 12);
  const b = bakeBreak({ seed: 1, bpm: 160, kit: 'drill' });
  const st = createBreak(SR, { data: b.data, srcRate: b.srcRate });
  const gap = 300;                                          // 147 Hz
  for (let i = 0; i < 60; i++) breakMessage(st, { type: 'play', at: i * gap, dur: gap, off: 0, srcLen: b.loopLen / 16, gain: 0.8, group: 1, born: 0 });
  const [L] = run(breakProcess, st, 60 * gap / SR);
  assert.ok(corr(L, gap * 10, gap * 50, gap) > 0.97, 'the roll is not periodic');
  const s2 = createBreak(SR, { data: b.data, srcRate: b.srcRate });
  for (let i = 0; i < 40; i++) breakMessage(s2, { type: 'play', at: i * 2000, dur: 2000, off: 0, srcLen: 3000, gain: 0.8, group: 1, born: 0 });
  breakMessage(s2, { type: 'play', at: 10000, dur: 500, off: 0, srcLen: 500, gain: 0.8, group: 1, born: 10000 });
  const [y] = run(breakProcess, s2, 1.5);
  assert.ok(rms(y, at(0.4), at(1)) < 1e-4, 'old roll kept firing');
});

const tones = bakeTones(SR), mats = bakeMaterials(SR);
const CHORD = [45, 57, 61, 64, 71];
/** run the stylus; returns { harm, ground } mono */
function stylus(params, sec, { mat = 1, setup } = {}) {
  const st = createStylus(SR, { tones, mats });
  stylusMessage(st, { type: 'harmony', midis: CHORD, at: 0 });
  stylusMessage(st, { type: 'material', id: mat, at: 0 });
  if (setup) setup(st);
  const n = Math.floor((sec * SR) / B) * B, out = [0, 1, 2, 3].map(() => new Float32Array(n));
  const p = { rate: 0, pos: 0.4, dir: 1, slip: 0, level: 0.8, air: 0, freeze: 0, ...params };
  for (let i = 0; i < n; i += B) stylusProcess(st, out.map((c) => c.subarray(i, i + B)), i, p);
  const harm = out[0].map((v, i) => v + out[1][i]), ground = out[2].map((v, i) => v + out[3][i]);
  return { harm, ground, st, mix: harm.map((v, i) => v + ground[i]) };
}

test('stylus: slow rolling is separate grains, fast rolling is one note on a chord tone', () => {
  const slow = stylus({ rate: 3 }, 3);
  let quiet = 0, win = 0;
  for (let i = at(0.5); i + 512 < slow.ground.length; i += 512, win++) if (peak(slow.ground, i, i + 512) < 0.01) quiet++;
  assert.ok(quiet / win > 0.5, `not sparse: ${quiet}/${win}`);
  assert.ok(peak(slow.ground) > 0.1, 'no click');
  for (const rate of [47, 56, 90, 130]) {
    const r = stylus({ rate }, 2);
    const f = r.st.fq;
    const semis = 12 * Math.log2(f / 440) + 69;
    assert.ok(CHORD.some((m) => Math.abs((((semis - m) % 12) + 12) % 12) < 0.1 || Math.abs((((semis - m) % 12) + 12) % 12 - 12) < 0.1), `rate ${rate} -> ${f} Hz is not a chord tone`);
    assert.ok(Math.abs(12 * Math.log2(f / rate)) <= 3.5, `rate ${rate} quantised far away: ${f}`);
    const lag = Math.round(SR / f);
    const c = Math.max(corr(r.mix, at(1), at(1.8), lag - 1), corr(r.mix, at(1), at(1.8), lag), corr(r.mix, at(1), at(1.8), lag + 1));
    assert.ok(c > 0.85, `rate ${rate}: not fused, autocorrelation ${c.toFixed(2)} at ${f.toFixed(1)} Hz`);
  }
  assert.ok(finite(slow.mix));
});

test('stylus: the quantiser holds its note against a wobbling rate', () => {
  const { st } = stylus({ rate: 56 }, 0.5);
  const held = st.fq;
  for (const r of [54, 58, 55.5, 57]) assert.equal(quantiseRate(st, r), held);
  assert.ok(quantiseRate(st, 110) > held * 1.8);
});

test('stylus: air mutes the ground and leaves a tail; reverse and freeze work; level 0 is silent', () => {
  const base = stylus({ rate: 14 }, 1.5), air = stylus({ rate: 14, air: 1 }, 1.5);
  assert.ok(rms(air.ground, at(0.5)) < rms(base.ground, at(0.5)) * 0.03);
  assert.ok(rms(air.harm, at(0.5)) > 0.004);
  assert.ok(finite(stylus({ rate: 40, dir: -1, slip: 1 }, 0.5).mix));
  const frz = stylus({ rate: 0, freeze: 1 }, 2);
  assert.ok(rms(frz.harm, at(1)) > 0.01);
  assert.ok(peak(stylus({ rate: 40, level: 0 }, 0.5).mix) < 1e-5);
  assert.ok(peak(stylus({ rate: 0 }, 0.5).mix) < 1e-5);
});

test('stylus materials: every cover code has one and they differ', () => {
  assert.equal(mats.length, 11);
  for (const [name, id] of Object.entries(MATERIAL_IDS)) assert.ok(mats[id], name);
  const c = [...new Set(mats)].map((m) => ({ name: m.name, c: centroid(m.data) }));
  const by = Object.fromEntries(c.map((x) => [x.name, x.c]));
  assert.ok(by.peat < by.wood && by.wood < by.gravel && by.water < by.ice && by.snow < by.heather, JSON.stringify(by));
  for (const m of mats) assert.ok(finite(m.data) && peak(m.data) <= 1);
});

// ------------------------------------------------------------------ cloud
/** feed a cloud `sec` seconds of input (inp(i) or silence) with events already queued; returns [L, R] */
function runCloud(st, sec, inp, from = 0) {
  const n = Math.floor((sec * SR) / B) * B, L = new Float32Array(n), R = new Float32Array(n), a = new Float32Array(B);
  for (let i = 0; i < n; i += B) {
    if (inp) for (let k = 0; k < B; k++) a[k] = inp(from + i + k);
    cloudProcess(st, inp ? a : null, inp ? a : null, L.subarray(i, i + B), R.subarray(i, i + B), from + i);
  }
  return [L, R];
}
const tone = (i) => 0.3 * Math.sin((2 * Math.PI * 220 * i) / SR) + 0.1 * Math.sin((2 * Math.PI * 337 * i) / SR);

test('cloud: silent until played, grains replay the memory, seeded, bounded and released to silence', () => {
  const go = (seed) => {
    const st = createCloud(SR, { seed });
    const [q] = runCloud(st, 2, tone);
    assert.equal(peak(q), 0);
    cloudMessage(st, { type: 'freeze', on: true, at: 0 });
    cloudMessage(st, { type: 'play', p: { pos: 1, size: 0.1, density: 40, spread: 1 }, at: at(2) });
    const [L, R] = runCloud(st, 2, null, at(2));
    cloudMessage(st, { type: 'stop', release: 0.2, at: at(4) });
    const [T] = runCloud(st, 1, null, at(4));
    return { L, R, T };
  };
  const a = go(3), b = go(3), c = go(4);
  assert.ok(finite(a.L) && finite(a.R) && rms(a.L, at(0.5)) > 0.03 && peak(a.L) < 1.2);
  assert.ok(a.L.some((v, i) => Math.abs(v - a.R[i]) > 0.02), 'stereo');
  assert.deepEqual(a.L, b.L);
  assert.ok(a.L.some((v, i) => v !== c.L[i]), 'another seed differs');
  assert.equal(peak(a.T, at(0.5)), 0);
});

test('cloud: pitch is quantised to the scale; an eroding loop loses pieces and ends', () => {
  assert.equal(quantiseSemis(5.9, [0, 7]), 7);
  assert.equal(quantiseSemis(-4, [0, 7]), -5);
  assert.equal(quantiseSemis(13, [0, 7]), 12);
  const st = createCloud(SR, { seed: 2 });
  runCloud(st, 2, tone);
  cloudMessage(st, { type: 'erode', len: 1, loss: 0.25, at: at(2) });
  const [L] = runCloud(st, 7, null, at(2));
  const pass = [0, 1, 2, 3, 5].map((k) => rms(L, at(k + 0.02), at(k + 0.98)));
  assert.ok(pass[0] > 0.1 && pass[1] < pass[0] && pass[2] < pass[1] && pass[3] < pass[2], String(pass));
  assert.equal(pass[4], 0);
});

// ------------------------------------------------------------------ kicks, the top layer, grain length
test('kicks: four different ones, each with a click in front of its body', () => {
  const len = new Set(), cen = [];
  for (const type of KICKS) {
    const k = kick(type, mulberry32(5));
    assert.ok(finite(k) && peak(k) > 0.9 && peak(k) <= 1.0001, type);
    len.add(k.length); cen.push(Math.round(centroid(k.subarray(0, 8192), 31200)));
    // the first 5 ms hold far more 2..5 kHz than any later 5 ms
    const click = (from) => {
      let e = 0;
      for (let f = 2200; f <= 4600; f += 200) {
        let re = 0, im = 0;
        for (let i = 0; i < 156; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 155), v = k[from + i] * w; re += v * Math.cos((2 * Math.PI * f * i) / 31200); im += v * Math.sin((2 * Math.PI * f * i) / 31200); }
        e += re * re + im * im;
      }
      return e;
    };
    assert.ok(click(0) > 3 * click(1560), `${type}: no front (${click(0)} vs ${click(1560)})`);
  }
  assert.equal(new Set(cen).size, KICKS.length, String(cen));
});

test('breaks: the loop carries a stereo top layer above 7 kHz; kick and snare stay centred', () => {
  const b = bakeBreak({ seed: 3, bpm: 120, kit: 'electro' });
  assert.equal(b.topL.length, b.data.length * 2);
  assert.ok(rms(b.topL, 0, b.loopLen * 2) > 0.005 && b.topL.some((v, i) => Math.abs(v - b.topR[i]) > 0.02));
  const [off, n] = b.hits.snare;
  assert.ok(rms(b.side, off, off + n) === 0, 'snare has no side signal');
});

test('stylus: grains shorten and scatter as they quicken; top opens the band above 7 kHz', () => {
  assert.ok(Math.abs(grainSeconds(4) - 0.25) < 1e-6 && Math.abs(grainSeconds(80) - 0.015) < 1e-6);
  assert.ok(grainSeconds(20) < grainSeconds(10) && autoScatter(4) === 0 && autoScatter(80) === 1);
  const tones = bakeTones(SR), mats = bakeMaterials(SR);
  const high = (top) => {
    const st = createStylus(SR, { tones, mats });
    stylusMessage(st, { type: 'harmony', midis: [45, 57, 61, 64, 71], at: 0 });
    stylusMessage(st, { type: 'material', id: 1, at: 0 });
    const o = [0, 1, 2, 3].map(() => new Float32Array(at(3) & ~127));
    const p = { rate: 20, pos: 0.4, dir: 1, slip: 0, level: 0.8, air: 0, freeze: 0, top, scatter: -1 };
    for (let i = 0; i < o[0].length; i += B) stylusProcess(st, o.map((x) => x.subarray(i, i + B)), i, p);
    const g = o[2];
    // energy of the second difference weights the top octave
    let e = 0, t = 0;
    for (let i = 2; i < g.length; i++) { const d = g[i] - 2 * g[i - 1] + g[i - 2]; e += d * d; t += g[i] * g[i]; }
    assert.ok(o.every(finite) && o[2].some((v, i) => Math.abs(v - o[3][i]) > 0.01), 'stereo ground');
    return e / t;
  };
  assert.ok(high(1) > 3 * high(0));
});

// ------------------------------------------------------------------ tape
test('tape: the sliced warm yields often and gives bit for bit what the synchronous bake gives', () => {
  const step = Tape.warm(SR);
  let steps = 1;
  while (!step(0)) steps++;                                     // budget 0: one yield per call
  assert.ok(steps > 100, `only ${steps} steps`);
  assert.equal(Tape.warm(SR)(), true);
  const a = tapeTables(SR), b = bakeTape(SR);
  assert.notEqual(a, b);
  const flat = (t) => [...t.hiss, ...t.top, ...t.crackle, t.lift].map((x) => Buffer.from(x.buffer));
  flat(a).forEach((x, i) => assert.ok(x.equals(flat(b)[i]), `buffer ${i} differs`));
});
