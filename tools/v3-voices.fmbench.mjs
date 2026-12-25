#!/usr/bin/env node
// FM cost bench: the Score drives recording stand-ins to capture every message it sends to each FM node over a busy
// stretch of a level, then the messages are replayed into an fm-core and timed. Same events for any core, so two builds
// can be compared for cost and band levels.
//   node tools/v3-voices.fmbench.mjs [--core dir/with/fm-core.js] [--patches file] [--level cruachan,nevis,cairngorm] [--seconds 20]
//        [--reps 3] [--events capture.json] [--save ref.json] [--ref ref.json]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Score } from '../src/audio/v3/score.js';
import { PATCHES } from '../src/audio/v3/voices/patches.js';
import { LEVELS } from '../src/world/levels/index.js';
import { fft } from './lib/wav.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const val = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const levels = val('--level', 'cruachan,nevis,cairngorm').split(','), seconds = Number(val('--seconds', 20)), reps = Number(val('--reps', 3));
const coreDir = path.resolve(val('--core', path.join(root, 'src/audio/v3/worklets')));
const patchFile = path.resolve(val('--patches', path.join(root, 'src/audio/v3/voices/patches.js')));
const core = await import(pathToFileURL(path.join(coreDir, 'fm-core.js')));
const usedPatches = (await import(pathToFileURL(patchFile))).PATCHES;
const SR = 44100, TICK = 0.05;

class Node_ { constructor() { const p = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} }); this.gain = p(); this.frequency = p(); this.Q = p(); } connect() {} disconnect() {} start() {} stop() {} }
for (const n of ['GainNode', 'AudioBufferSourceNode', 'BiquadFilterNode', 'OscillatorNode']) globalThis[n] = Node_;

function capture(levelId) {
  const nodes = [];
  let tick = 0;
  const nameOf = new Map(Object.entries(PATCHES).map(([k, v]) => [v, k]));
  class Silent { note() {} chord() {} tone() {} noise() {} slice() {} hit() {} set() {} setHarmony() {} setMaterial() {} drive() {} freeze() {} lift() {} allOff() {} play() {} stop() {} listen() {} erode() {} erodeStop() {} }
  class FM extends Silent {
    constructor(engine, ch, { voices = 8, seed = 1 } = {}) { super(); this.rec = { ch: ch.name, voices, seed, msgs: [] }; nodes.push(this.rec); }
    push(m) { this.rec.msgs.push({ tick, m }); }
    note(patch, midi, t, dur, vel, o = {}) { this.push({ type: 'on', patch: typeof patch === 'string' ? patch : nameOf.get(patch) || patch, midi, at: Math.round(t * SR), dur: Math.round(dur * SR), vel, glideFrom: o.glideFrom, detune: o.detune, pan: o.pan }); }
    cc(o, t) { this.push({ type: 'cc', at: Math.round(t * SR), ...o }); }
    allOff(t) { this.push({ type: 'alloff', at: Math.round(t * SR) }); }
  }
  const V = { FM, PSG: Silent, Breaks: Silent, Acid: Silent, Stylus: Silent, Strings: Silent, Keys: Silent, Tape: Silent, Cloud: Silent, PATCHES };
  const ctx = { currentTime: 0, sampleRate: SR };
  const rec = new Proxy({}, { get: () => () => {} });
  const engine = { ctx, channel: (name) => ({ name: name.replace('v3-', ''), input: {}, output: {}, set() {} }), out: {}, fx: { master: rec, reverb: rec, delay: rec }, noiseBuffer: () => ({}) };
  const lv = LEVELS.find((l) => l.id === levelId);
  const score = new Score(engine, { voices: V, seed: 1 });
  score.setLevel(lv);
  const chain = (lv.gate && lv.gate.chain) || [], el = lv.elevation || { min: 0, max: 800 };
  const n = Math.round(seconds / TICK);
  for (tick = 0; tick < n; tick++) {                 // the same synthetic "full tilt, gate open" stream as tools/v3-lib/bench
    const t = tick * TICK, events = [];
    ctx.currentTime = t;
    if (tick % 40 === 20) events.push({ type: 'contour', dir: 1, index: 3, major: tick % 160 === 20, elevation: 200, speed: 7 });
    if (tick % 130 === 90) events.push({ type: 'land', impact: 0.6, airTime: 0.4, cover: 1, onBeat: true });
    score.update({ t, level: lv, events, form: chain.length, gateOpen: true, levelComplete: false, chainProgress: chain.map((type) => ({ type, resonating: true })), proximity: [],
      player: { x: 100 + t * 6, y: 100, vx: 7, vy: 0, speed: 7, heading: 0, elevation: el.min + (el.max - el.min) * (0.5 + 0.4 * Math.sin(t / 3)), vz: 20 * Math.cos(t / 3), cover: 1, moving: true, still: 0, airborne: false, slip: tick % 100 < 20 ? 0.6 : 0, spin: { rate: 13 } } });
  }
  if (score.rig.errors.length) console.log('score errors:', score.rig.errors[0]);
  return nodes.filter((x) => x.msgs.length);
}

function replay(nodes) {
  const n = Math.round(seconds * SR), sumL = new Float32Array(n), sumR = new Float32Array(n), per = [];
  const L = new Float32Array(128), R = new Float32Array(128);
  let cpu = 0, loadSum = 0, loadPeak = 0, blocks = 0;
  for (const node of nodes) {
    const st = core.createFM(SR, { voices: node.voices, seed: node.seed, patches: usedPatches });
    let q = 0, used = 0, ls = 0, lp = 0, lb = 0;
    const msgs = node.msgs.map((x) => ({ tick: x.tick, m: { ...x.m } }));
    for (let f = 0; f + 128 <= n; f += 128) {
      while (q < msgs.length && msgs[q].tick * TICK * SR <= f) core.fmMessage(st, msgs[q++].m);
      const c = process.cpuUsage();
      core.fmProcess(st, L, R, f);
      const u = process.cpuUsage(c);
      used += u.user + u.system;
      for (let i = 0; i < 128; i++) { sumL[f + i] += L[i]; sumR[f + i] += R[i]; }
      const load = core.fmLoad(st);
      ls += load; lb++; if (load > lp) lp = load;
    }
    cpu += used; loadSum += ls / lb; loadPeak = Math.max(loadPeak, lp); blocks++;
    per.push(`${node.ch}(${node.voices}) ${(used / 1e4 / seconds).toFixed(1)}% avg ${(ls / lb).toFixed(1)} peak ${lp}`);
  }
  return { cpu: cpu / 1e4 / seconds, per, sumL, sumR };
}

const BANDS = [['sub', 20, 80], ['low', 80, 200], ['lowmid', 200, 500], ['mid', 500, 1200], ['himid', 1200, 2500], ['pres', 2500, 5000], ['air', 5000, 12000]];
function bands(L, R) {
  const N = 8192, re = new Float64Array(N), im = new Float64Array(N), e = BANDS.map(() => 0);
  let total = 0, side = 0, mid = 0;
  for (let s = 0; s + N <= L.length; s += N) {
    for (let i = 0; i < N; i++) { re[i] = (L[s + i] + R[s + i]) * 0.5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) { const f = (k * SR) / N, p = re[k] * re[k] + im[k] * im[k]; for (let b = 0; b < BANDS.length; b++) if (f >= BANDS[b][1] && f < BANDS[b][2]) e[b] += p; }
  }
  for (let i = 0; i < L.length; i++) { total += L[i] * L[i] + R[i] * R[i]; mid += (L[i] + R[i]) ** 2; side += (L[i] - R[i]) ** 2; }
  return { db: e.map((x) => 10 * Math.log10(x + 1e-9)), rms: 10 * Math.log10(total / (2 * L.length) + 1e-12), sm: 10 * Math.log10(side / (mid || 1) + 1e-12) };
}

const out = {};
// --events file: capture once, then replay the same messages (the score may change between two runs)
const events = val('--events', '');
const stored = events && fs.existsSync(events) ? JSON.parse(fs.readFileSync(events, 'utf8')) : {};
for (const level of levels) {
  const nodes = stored[level] || (stored[level] = capture(level));
  let best = null;
  for (let r = 0; r < reps; r++) { const x = replay(nodes); if (!best || x.cpu < best.cpu) best = x; }
  const b = bands(best.sumL, best.sumR);
  out[level] = { cpu: best.cpu, rms: b.rms, sm: b.sm, bands: b.db };
  console.log(`${level.padEnd(11)} fm ${best.cpu.toFixed(1)}% of one core | rms ${b.rms.toFixed(2)} dB  side/mid ${b.sm.toFixed(1)}  bands ${b.db.map((x, i) => BANDS[i][0] + ' ' + x.toFixed(1)).join('  ')}`);
  console.log('            ' + best.per.join(' | '));
}
if (events && !fs.existsSync(events)) fs.writeFileSync(events, JSON.stringify(stored));
const save = val('--save', ''), ref = val('--ref', '');
if (save) fs.writeFileSync(save, JSON.stringify(out));
if (ref) {
  const r = JSON.parse(fs.readFileSync(ref, 'utf8'));
  for (const level of levels) if (r[level]) console.log(`vs ref ${level.padEnd(11)} cost x${(r[level].cpu / out[level].cpu).toFixed(2)} cheaper | rms ${(out[level].rms - r[level].rms).toFixed(2)} dB  bands ${out[level].bands.map((x, i) => BANDS[i][0] + ' ' + (x - r[level].bands[i]).toFixed(1)).join('  ')}`);
}
