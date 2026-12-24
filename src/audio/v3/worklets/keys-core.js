/**
 * Keys core: a prepared FM piano (Drukqs, not a concert grand).
 * Every key has its own fixed preparation chosen by a hash of its number, so the same key always sounds the same wrong way:
 *   0 open    two detuned strings
 *   1 screw   strings plus strong inharmonic modes that rattle against the string
 *   2 rubber  muted: a short woody thud with a ghost of the pitch
 *   3 bolt    gamelan-like: long inharmonic partials beating with the string
 * Every note has hammer noise, key thump, and on release a damper thunk.
 */
import { mtof, clamp, fin, sinc, EventQueue, runBlock, TAU, xorshift } from './util.js';

const hash = (n, k) => { let x = Math.imul((n + 131 * k) | 0, 0x27d4eb2d) ^ 0x5bd1e995; x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d); x ^= x >>> 13; return (x >>> 0) / 4294967296; };
export function preparation(midi) {
  const m = Math.round(midi), h = hash(m, 1);
  const type = h < 0.4 ? 0 : h < 0.62 ? 1 : h < 0.78 ? 2 : 3;
  return {
    type,
    detune: (hash(m, 2) - 0.5) * 14,                 // cents, of the whole key
    pair: 3 + hash(m, 3) * 9,                        // cents between the two strings
    ratios: [2.05 + hash(m, 4) * 1.3, 3.9 + hash(m, 5) * 1.8, 6.1 + hash(m, 6) * 2.6],
  };
}

function voice() {
  return { on: false, born: 0, midi: 60, vel: 0, age: 0, offAt: 0, released: false, p1: 0, p2: 0, m1: 0, m2: 0, inc1: 0, inc2: 0,
    e: 0, ek: 0, ek0: 0, idx: 0, idxK: 0, idxS: 0, mode: new Float64Array(3), mInc: new Float64Array(3), mAmp: new Float64Array(3), mK: new Float64Array(3),
    hammer: 0, hK: 0, hLp: 0, hLp2: 0, thump: 0, tPh: 0, tInc: 0, thunk: 0, thK: 0, thLp: 0, rel: 1, atk: 0, type: 0, panL: 0.7, panR: 0.7, kill: 1, killStep: 0, pend: null };
}

export function createKeys(sr, { voices = 14, seed = 9 } = {}) {
  return { sr, q: new EventQueue(), rand: xorshift(seed), pool: Array.from({ length: voices }, voice), frame: 0, count: 0, xl: 0, xr: 0, yl: 0, yr: 0, dcA: Math.exp((-TAU * 30) / sr) };
}

function start(st, v, m) {
  const sr = st.sr;
  const midi = fin(m.midi, 60), prep = preparation(midi), vel = clamp(fin(m.vel, 0.8), 0, 1);
  v.on = true; v.released = false; v.born = ++st.count; v.midi = midi; v.vel = vel; v.age = 0; v.type = prep.type;
  v.offAt = m.at + Math.max(1, m.dur | 0); v.kill = 1; v.killStep = 0; v.pend = null;
  const f = mtof(midi + prep.detune / 100);
  v.inc1 = f / sr; v.inc2 = (f * Math.pow(2, prep.pair / 1200)) / sr;
  v.p1 = 0; v.p2 = 0.13; v.m1 = 0; v.m2 = 0;
  const reg = Math.pow(2, -(midi - 48) / 26);
  const tau = clamp(1.5 * reg, 0.18, 3.2) * (prep.type === 2 ? 0.12 : prep.type === 1 ? 0.6 : 1);
  v.e = 1; v.ek = Math.exp(-1 / (tau * sr)); v.ek0 = v.ek;
  v.idx = (0.5 + 2.3 * vel * vel) * clamp(reg, 0.4, 1.5);
  v.idxK = Math.exp(-1 / (0.09 * sr)); v.idxS = 0.22 * vel;
  const amps = prep.type === 1 ? [0.55, 0.42, 0.25] : prep.type === 3 ? [0.6, 0.35, 0.12] : prep.type === 2 ? [0.35, 0.2, 0.1] : [0.1, 0.05, 0.02];
  const decays = prep.type === 1 ? [0.45, 0.22, 0.11] : prep.type === 3 ? [1.3, 0.8, 0.3] : prep.type === 2 ? [0.06, 0.04, 0.025] : [0.2, 0.09, 0.05];
  for (let k = 0; k < 3; k++) {
    let hz = f * prep.ratios[k];
    while (hz > 4800) hz *= 0.5;
    v.mode[k] = 0; v.mInc[k] = hz / sr; v.mAmp[k] = amps[k] * (0.4 + 0.6 * vel); v.mK[k] = Math.exp(-1 / (decays[k] * clamp(reg, 0.6, 1.4) * sr));
  }
  v.hammer = 0.55 * Math.pow(vel, 1.6); v.hK = Math.exp(-1 / (0.006 * sr)); v.hLp = 0; v.hLp2 = 0;
  v.thump = 0.18 * vel; v.tPh = 0; v.tInc = 112 / sr;
  v.thunk = 0; v.thK = Math.exp(-1 / (0.018 * sr)); v.thLp = 0;
  v.rel = 1; v.atk = 0;
  const pan = clamp((midi - 60) / 40, -0.45, 0.45), th = ((pan + 1) * Math.PI) / 4;
  v.panL = Math.cos(th); v.panR = Math.sin(th);
}

export function keysApply(st, m) {
  if (m.type === 'note') {
    // the same key struck again damps the old strike
    for (const x of st.pool) if (x.on && x.midi === m.midi && !x.killStep) x.killStep = 1 / (0.006 * st.sr);
    let v = null;
    for (const x of st.pool) if (!x.on) { v = x; break; }
    if (!v) {
      v = st.pool[0];
      for (const x of st.pool) if (x.born < v.born) v = x;
    }
    start(st, v, m);
  } else if (m.type === 'alloff') {
    for (const v of st.pool) if (v.on) v.offAt = 0;
  }
}

export function keysMessage(st, m) {
  if (!m || typeof m !== 'object') return;
  if (!Number.isFinite(m.at)) m.at = 0;
  if (m.type === 'alloff') st.q.a = st.q.a.filter((e) => e.at < m.at);
  st.q.push(m);
}

function render(st, outL, outR, i0, i1) {
  const sr = st.sr, rand = st.rand, atkStep = 1 / (0.0016 * sr), relK = Math.exp(-1 / (0.055 * sr));
  const hA = 1 - Math.exp((-TAU * 2600) / sr), hB = 1 - Math.exp((-TAU * 600) / sr), thA = 1 - Math.exp((-TAU * 420) / sr);
  for (let n = 0; n < st.pool.length; n++) {
    const v = st.pool[n];
    if (!v.on) continue;
    let frame = st.frame;
    for (let i = i0; i < i1; i++, frame++) {
      if (!v.released && frame >= v.offAt) {
        v.released = true;
        v.thunk = 0.16 * (0.4 + 0.6 * v.vel) * (v.e > 0.02 ? 1 : 0.4);
      }
      if (v.released) v.rel *= relK;
      if (v.atk < 1) v.atk = Math.min(1, v.atk + atkStep);
      const I = v.idxS + v.idx;
      v.idx *= v.idxK;
      const mod = sinc(v.m1) * I;
      const s1 = sinc(v.p1 + mod * 0.159);
      const s2 = sinc(v.p2 + sinc(v.m2) * I * 0.11);
      v.p1 += v.inc1; if (v.p1 >= 1) v.p1 -= 1;
      v.p2 += v.inc2; if (v.p2 >= 1) v.p2 -= 1;
      v.m1 += v.inc1; if (v.m1 >= 1) v.m1 -= 1;
      v.m2 += v.inc2 * 3.002; if (v.m2 >= 1) v.m2 -= 1;
      v.e *= v.ek;
      let y = (s1 * 0.6 + s2 * 0.45) * v.e * (0.3 + 0.7 * v.vel);
      let md = 0;
      for (let k = 0; k < 3; k++) {
        md += sinc(v.mode[k]) * v.mAmp[k];
        v.mode[k] += v.mInc[k]; if (v.mode[k] >= 1) v.mode[k] -= 1;
        v.mAmp[k] *= v.mK[k];
      }
      // a screw buzzes against the string: the modes clip where the string swings far enough to reach it
      if (v.type === 1) md = s1 > 0.35 ? md * 1.8 : md * 0.6;
      y += md * 0.55;
      y *= v.rel;
      // hammer and key
      if (v.hammer > 1e-4) {
        const w = rand() * 2 - 1;
        v.hLp += hA * (w - v.hLp); v.hLp2 += hB * (w - v.hLp2);
        y += (v.hLp - v.hLp2) * v.hammer;
        v.hammer *= v.hK;
      }
      if (v.thump > 1e-4) {
        y += sinc(v.tPh) * v.thump;
        v.tPh += v.tInc; if (v.tPh >= 1) v.tPh -= 1;
        v.thump *= 0.9985;
      }
      if (v.thunk > 1e-4) {
        v.thLp += thA * ((rand() * 2 - 1) - v.thLp);
        y += (v.thLp * 1.6 + sinc(v.tPh * 1.4) * 0.3) * v.thunk;
        v.tPh += v.tInc; if (v.tPh >= 1) v.tPh -= 1;
        v.thunk *= v.thK;
      }
      y *= v.atk * 0.36;
      if (v.killStep) { v.kill -= v.killStep; if (v.kill <= 0) { v.on = false; break; } y *= v.kill; }
      outL[i] += y * v.panL; outR[i] += y * v.panR;
      v.age++;
      if (v.released && v.rel < 3e-4 && v.thunk <= 1e-4) { v.on = false; break; }
      if (!v.released && v.e < 3e-4 && v.mAmp[0] < 3e-4) { v.on = false; break; }
    }
  }
  st.frame += i1 - i0;
}

export function keysProcess(st, outL, outR, frame0) {
  outL.fill(0); outR.fill(0);
  st.frame = frame0;
  runBlock(st, st.q, outL, outR, frame0, keysApply, render);
  const a = st.dcA;
  for (let i = 0; i < outL.length; i++) {
    st.yl = outL[i] - st.xl + a * st.yl; st.xl = outL[i]; outL[i] = st.yl;
    st.yr = outR[i] - st.xr + a * st.yr; st.xr = outR[i]; outR[i] = st.yr;
  }
  if (Math.abs(st.yl) < 1e-18) st.yl = 0; if (Math.abs(st.yr) < 1e-18) st.yr = 0;
}
