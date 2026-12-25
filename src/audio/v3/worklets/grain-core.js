/**
 * The stylus: a two-layer grain engine (harmonic tone tables + ground material impacts) on one emission clock.
 *
 *   rate  grains/s from the stone's spin. Below ~17/s the grains are loose and jittered: single clicks and soft tones.
 *         Above ~28/s the clock is locked to the nearest chord tone (any octave from 25 to 420 Hz) and the jitter goes to
 *         zero: a synchronous / pulsar train, heard as one pitched buzz with the ground's timbre.
 *   pos   0..1 playhead (elevation): picks the place in the tone table, the impact in the material and the chord note.
 *   dir   -1 reads every grain backwards.
 *   slip  scrape noise coloured by the ground.   air  mutes the ground and leaves wind and long tones.
 *   Grains shorten as they quicken (250 ms at 4/s, 15 ms at 80/s) and scatter further in pitch and across the stereo
 *   field; `scatter` 0..1 overrides that (-1 = follow the rate).   top 0..1 opens the ground to the full band and adds a
 *   7..14 kHz sizzle that follows each grain.
 *   freeze holds a cloud of long grains at the frozen playhead.
 */
import { mtof, clamp, fin, smooth, EventQueue, runBlock, TAU, xorshift, SINE, SINE_N } from './util.js';

export const SYNC_LO = 17, SYNC_HI = 28;
const MAX_GRAINS = 96;
const HANN_N = 1024;
const HANN = new Float32Array(HANN_N + 2);
for (let i = 0; i <= HANN_N; i++) HANN[i] = 0.5 - 0.5 * Math.cos((TAU * i) / HANN_N);

/** slip colour per material id (cover code): [centre Hz, Q] */
const SCRAPE = [[3300, 0.8], [2300, 0.9], [520, 0.8], [1900, 1.0], [2800, 1.6], [1300, 0.6], [1100, 2.2], [850, 0.9], [4200, 3.5], [2500, 1.3], [4200, 3.5]];

/** grain length in seconds for a rate: 250 ms at 4/s falling to 15 ms at 80/s */
export function grainSeconds(rate) { return 0.25 * Math.pow(0.06, clamp(Math.log(rate / 4) / Math.log(20), 0, 1)); }
/** how far grains scatter at a rate, 0..1 */
export const autoScatter = (rate) => clamp(Math.log(rate / 4) / Math.log(20), 0, 1);

function grain() {
  return { on: false, src: null, pos: 0, inc: 1, age: 0, len: 1, gl: 0, gr: 0, layer: 0, hann: true, delay: 0, rel: 1 };
}

export function createStylus(sr, { seed = 3 } = {}) {
  const o = arguments[1] || {};
  return {
    sr, q: new EventQueue(), rand: xorshift(seed), pool: Array.from({ length: MAX_GRAINS }, grain),
    tones: o.tones || null, mats: o.mats || null, mat: 0,
    n: 4, freq: new Float64Array(8).fill(220), target: new Float64Array(8).fill(220), glide: 1,
    cands: new Float64Array(96), nCands: 0,
    rate: 0, pos: 0.5, dir: 1, slip: 0, level: 0, air: 0, freeze: 0,
    next: 0, fq: 55, fqS: 55, cloudNext: 0, cloudN: 0, frozenPos: 0.5, frame: 0, emitted: 0, lastPeriod: 0,
    outLevel: 0, outAir: 0,
    // noise states
    nz: new Float64Array(8), scAmp: 0, scT: 0, airPh: 0,
    dc: new Float64Array(8), dcA: Math.exp((-TAU * 45) / sr),
    harm: [0, 0], w: 0,
    lpG: new Float64Array(4), top: 0.35, scatter: 0, sz: new Float64Array(8), sideHp: [0, 0, 0, 0], sideA: Math.exp((-TAU * 220) / sr),
  };
}

/** fold a chord into the register the tables like, and list every chord tone from 25 to 420 Hz as a buzz pitch */
function setHarmony(st, midis, glideS) {
  const n = Math.min(8, midis.length);
  if (!n) return;
  const first = st.nCands === 0;
  for (let i = 0; i < n; i++) {
    let m = fin(midis[i], 57);
    while (m > 79) m -= 12;
    while (m < 41) m += 12;
    st.target[i] = mtof(m);
    if (first || !(glideS > 0) || i >= st.n) st.freq[i] = st.target[i];
  }
  st.n = n;
  st.glide = glideS > 0 ? glideS / 3 : 0;
  let c = 0;
  for (let i = 0; i < n; i++) {
    let f = st.target[i];
    while (f >= 50) f /= 2;
    for (; f <= 420 && c < st.cands.length; f *= 2) if (f >= 25) st.cands[c++] = Math.log2(f);
  }
  st.nCands = c;
}

/** nearest chord-tone frequency to the requested rate, with a little hysteresis so it does not chatter between two */
export function quantiseRate(st, r) {
  if (!st.nCands) return r;
  const l = Math.log2(r);
  let best = 0, bd = Infinity;
  for (let i = 0; i < st.nCands; i++) { const d = Math.abs(st.cands[i] - l); if (d < bd) { bd = d; best = st.cands[i]; } }
  const cur = Math.log2(st.fq);
  let held = false;
  for (let i = 0; i < st.nCands; i++) if (Math.abs(st.cands[i] - cur) < 0.002) { held = true; break; }
  if (held && Math.abs(cur - l) < bd + 0.07) return st.fq;
  return Math.pow(2, best);
}

export function stylusApply(st, m) {
  if (m.type === 'harmony') setHarmony(st, m.midis, m.glide);
  else if (m.type === 'material') st.mat = m.id | 0;
}

export function stylusMessage(st, m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'tables') { st.tones = m.tones; st.mats = m.mats; return; }
  if (!Number.isFinite(m.at)) m.at = 0;
  st.q.push(m);
}

function alloc(st) {
  let v = null, oldest = st.pool[0];
  for (const g of st.pool) {
    if (!g.on) { v = g; break; }
    if (g.len - g.age < oldest.len - oldest.age) oldest = g;
  }
  return v || oldest;
}

/** place one grain; `frac` = how far past its ideal start this sample is (sub-sample pitch accuracy) */
function place(st, layer, src, start, inc, len, amp, pan, hann, delay, frac) {
  if (len < 8 || !(amp > 0)) return;
  const max = src.length - 2;
  const g = alloc(st);
  let p = start + inc * frac;
  if (p < 0) p = 0; else if (p > max) p = max;
  const room = inc > 0 ? (max - p) / inc : p / -inc;
  g.on = true; g.src = src; g.pos = p; g.inc = inc; g.age = 0; g.len = Math.max(8, Math.min(len | 0, room | 0));
  const pn = clamp(pan, -1, 1);                                   // linear pan: gl + gr is constant, so is the mono train
  g.gl = amp * (1 - pn); g.gr = amp * (1 + pn);
  g.layer = layer; g.hann = hann; g.delay = delay;
  g.rel = Math.max(1, hann ? 1 : Math.min(g.len * 0.3, st.sr * 0.012));
}

function noteIndex(st, w) {
  // stable while the train is synchronous; walks the chord with the height when it is loose
  const step = w > 0.5 ? 5 : 19;
  return Math.floor(st.pos * step + 1e-6) % st.n;
}

function spawnPair(st, rEff, w, delay, frac) {
  const sr = st.sr, period = sr / rEff, rand = st.rand, rev = st.dir < 0;
  st.emitted++; st.lastPeriod = period;
  const loose = 1 - w, sc = st.scatter, len = grainSeconds(rEff) * sr;
  // harmonic layer
  const t = st.tones;
  if (t) {
    // loose grains jump an octave or borrow a neighbouring chord note; a locked train keeps every pulse alike
    const stray = sc * 0.8 * loose;
    let f = st.freq[rand() < stray * 0.6 ? (rand() * st.n) | 0 : noteIndex(st, w)];
    if (rand() < stray) f *= f > 500 || (f > 120 && rand() < 0.4) ? 0.5 : 2;
    const hi = f >= 280;
    const src = hi ? t.hi : t.lo, ref = hi ? t.refHi : t.refLo;
    const inc = (f / ref) * (t.rate || 1);
    let dur = len;
    if (st.air > 0.05) dur += st.air * 0.28 * sr;
    const sync = Math.min(dur, period * 0.96);
    dur += (sync - dur) * w;
    const span = dur * inc;
    let start = st.pos * Math.max(0, src.length - span - 4);
    const rp = (sr * (t.rate || 1)) / ref;                      // align to the table's cycle so pulses stay in phase
    start = Math.floor(start / rp) * rp;
    const overlap = (rEff * dur) / sr;
    const amp = (0.5 * loose + 0.78 * w) / Math.sqrt(Math.max(1, overlap));
    place(st, 0, src, rev ? start + span : start, rev ? -inc : inc, dur, amp, (rand() * 2 - 1) * (0.3 + 0.5 * sc), true, delay, frac);
  }
  // ground layer
  const mats = st.mats;
  if (mats && st.air < 0.98) {
    const mt = mats[st.mat] || mats[0];
    const base = w > 0.5 ? Math.floor(st.pos * 7) : Math.floor(st.pos * 61) + ((rand() * 3) | 0);
    const slot = ((base % mt.slots) + mt.slots) % mt.slots;
    const inc = (0.86 + 0.3 * st.pos) * Math.pow(2, (rand() - 0.5) * sc * 1.15 * loose) * (1 + (rand() - 0.5) * 0.14 * loose) * (mt.rate || 1);
    let dur = Math.min((mt.slotLen - 2) / inc, Math.max(0.015 * sr, len));
    const sync = Math.min(dur, period * 0.96);
    dur += (sync - dur) * w;
    const start = slot * mt.slotLen, span = dur * inc;
    const norm = Math.sqrt(clamp(36 / rEff, 0.2, 1));
    const amp = (0.72 * loose + 0.6 * w * norm) * (0.8 + 0.4 * rand() * loose + 0.2 * w);
    place(st, 1, mt.data, rev ? start + span : start, rev ? -inc : inc, dur, amp, (rand() * 2 - 1) * (0.35 + 0.5 * sc), false, delay, frac);
  }
}

/** off-train grains around a fast roll: octaves and chord notes thrown wide, which is where the scatter goes once locked */
function spawnSpray(st, delay) {
  const t = st.tones;
  if (!t) return;
  const sr = st.sr, rand = st.rand, sc = st.scatter;
  let f = st.freq[(rand() * st.n) | 0] * (rand() < sc * 0.55 ? 4 : 2);
  while (f > 1900) f /= 2;
  const hi = f >= 280;
  const src = hi ? t.hi : t.lo, inc = (f / (hi ? t.refHi : t.refLo)) * (t.rate || 1);
  const dur = (0.018 + 0.05 * rand()) * sr, span = dur * inc;
  const start = rand() * 0.15 * sr + st.pos * Math.max(0, src.length - span - 0.15 * sr - 4);
  const rev = st.dir < 0;
  place(st, 0, src, rev ? start + span : start, rev ? -inc : inc, dur, 0.2 + 0.14 * sc, (rand() * 2 - 1) * (0.5 + 0.45 * sc), true, delay, 0);
}

function spawnCloud(st, delay) {
  const t = st.tones;
  if (!t) return;
  const sr = st.sr, rand = st.rand;
  const f = st.freq[st.cloudN++ % st.n];
  const hi = f >= 280;
  const src = hi ? t.hi : t.lo, inc = (f / (hi ? t.refHi : t.refLo)) * (t.rate || 1);
  const dur = (0.34 + rand() * 0.22) * sr, span = dur * inc;
  const room = Math.max(0, src.length - span - 4);
  const start = clamp(st.frozenPos * room + (rand() - 0.5) * 0.05 * sr, 0, room);
  const rev = rand() < 0.35;
  place(st, 0, src, rev ? start + span : start, rev ? -inc : inc, dur, 0.24, (rand() - 0.5) * 1.3, true, delay, 0);
}

function renderGrains(st, harmL, harmR, gndL, gndR, i0, i1) {
  for (let n = 0; n < MAX_GRAINS; n++) {
    const g = st.pool[n];
    if (!g.on) continue;
    let i = i0;
    if (g.delay > 0) {
      if (g.delay >= i1) continue;
      i = Math.max(i0, g.delay);
      g.delay = 0;
    }
    const src = g.src, L = g.layer ? gndL : harmL, R = g.layer ? gndR : harmR;
    const inc = g.inc, len = g.len, gl = g.gl, gr = g.gr, k = HANN_N / len;
    let pos = g.pos, age = g.age;
    for (; i < i1 && age < len; i++, age++) {
      const p = pos | 0;
      const x = src[p] + (src[p + 1] - src[p]) * (pos - p);
      let w;
      if (g.hann) { const h = age * k; const j = h | 0; w = HANN[j] + (HANN[j + 1] - HANN[j]) * (h - j); }
      else { w = age < 24 ? age / 24 : 1; const tail = len - age; if (tail < g.rel) w *= tail / g.rel; }
      L[i] += x * w * gl; R[i] += x * w * gr;
      pos += inc;
      if (pos < 0) pos = 0;
    }
    g.pos = pos; g.age = age;
    if (age >= len) g.on = false;
  }
}

/** params: {rate, pos, dir, slip, level, air, freeze} (k-rate targets); out: [harmL, harmR, gndL, gndR] */
export function stylusProcess(st, out, frame0, p) {
  const [harmL, harmR, gndL, gndR] = out;
  const N = harmL.length, sr = st.sr, rand = st.rand;
  harmL.fill(0); harmR.fill(0); gndL.fill(0); gndR.fill(0);
  st.frame = frame0;
  // events land on block boundaries (chords and ground changes need no finer grid)
  for (let e = st.q.peek(frame0 + N); e; e = st.q.peek(frame0 + N)) stylusApply(st, st.q.shift());

  const k = (tau) => 1 - Math.exp(-N / (tau * sr));
  const rateT = clamp(fin(p.rate, 0), 0, 400);
  st.rate += (rateT - st.rate) * k(0.035);
  st.pos += (clamp(fin(p.pos, 0.5), 0, 1) - st.pos) * k(0.06);
  st.dir = fin(p.dir, 1) < 0 ? -1 : 1;
  st.slip += (clamp(fin(p.slip, 0), 0, 1) - st.slip) * k(0.03);
  st.level += (clamp(fin(p.level, 0), 0, 2) - st.level) * k(0.025);
  st.air += (clamp(fin(p.air, 0), 0, 1) - st.air) * k(0.03);
  st.top += (clamp(fin(p.top, 0.35), 0, 1) - st.top) * k(0.08);
  const frz = clamp(fin(p.freeze, 0), 0, 1);
  if (frz > 0.5 && st.freeze < 0.02) st.frozenPos = st.pos;
  st.freeze += (frz - st.freeze) * k(0.12);
  // chord glide
  const gk = st.glide > 0 ? 1 - Math.exp(-N / (st.glide * sr)) : 1;
  for (let i = 0; i < st.n; i++) st.freq[i] += (st.target[i] - st.freq[i]) * gk;

  // the emission clock
  let r = st.rate;
  if (st.air > 0.3 && r < 9) r = 9;
  if (r > 0.35 && st.level > 1e-4) {
    const w = smooth(SYNC_LO, SYNC_HI, r);
    let rEff = r;
    if (w > 0) {
      st.fq = quantiseRate(st, r);
      st.fqS += (st.fq - st.fqS) * k(0.018);
      rEff = Math.exp(Math.log(r) + (Math.log(st.fqS) - Math.log(r)) * w);
    } else { st.fqS = st.fq = r; }
    st.w = w;
    st.scatter = fin(p.scatter, -1) >= 0 ? clamp(p.scatter, 0, 1) : autoScatter(rEff);
    const period = sr / rEff;
    if (st.next > period * 1.6) st.next = period * rand();        // the stone sped up: do not wait out a long gap
    const jit = 1.1 * (1 - w) + st.slip * 0.35;
    let guard = 0;
    while (st.next < N && guard++ < 64) {
      const delay = Math.max(0, Math.ceil(st.next));
      spawnPair(st, rEff, w, Math.min(N - 1, delay), delay - st.next);
      st.next += period * Math.max(0.15, 1 + (rand() - 0.5) * jit);
    }
    st.next -= N;
    const spray = 26 * st.scatter * st.scatter * w;                // grains per second
    if (spray > 0.5 && rand() < (spray * N) / sr) spawnSpray(st, (rand() * (N - 1)) | 0);
  } else { st.next = 0; st.w = 0; }
  if (st.freeze > 0.01 && st.level > 1e-4) {
    while (st.cloudNext < N) { spawnCloud(st, Math.max(0, Math.min(N - 1, st.cloudNext | 0))); st.cloudNext += (0.05 + 0.02 * rand()) * sr; }
    st.cloudNext -= N;
  } else st.cloudNext = 0;

  renderGrains(st, harmL, harmR, gndL, gndR, 0, N);
  for (let i = 0; i < MAX_GRAINS; i++) { const g = st.pool[i]; if (g.delay >= N) g.delay -= N; }

  // noise layers: ground scrape (slip) and wind (air)
  const sc = SCRAPE[st.mat] || SCRAPE[0];
  const slipG = Math.pow(st.slip, 1.3) * (1 - st.air);
  const airG = st.air;
  const z = st.nz;
  if (slipG > 1e-4 || airG > 1e-4) {
    st.airPh += (N / sr) * 0.37; st.airPh -= Math.floor(st.airPh);
    const f1 = 2 * Math.sin((Math.PI * Math.min(sc[0], sr * 0.2)) / sr), q1 = 1 / sc[1];
    const f2 = 2 * Math.sin((Math.PI * (1500 + 700 * SINE[(st.airPh * SINE_N) | 0])) / sr);
    for (let i = 0; i < N; i++) {
      if (--st.scT <= 0) { st.scT = (0.002 + 0.012 * rand()) * sr; const a = rand(); st.scTarget = a * a * 1.6; }
      st.scAmp += ((st.scTarget || 0) - st.scAmp) * 0.02;
      const w = rand() * 2 - 1;
      z[0] += f1 * z[1]; const hp = w - z[0] - q1 * z[1]; z[1] += f1 * hp;
      z[6] += f1 * 1.06 * z[7]; const hpR = (rand() * 2 - 1) - z[6] - q1 * z[7]; z[7] += f1 * 1.06 * hpR;
      const s = st.scAmp * slipG * 0.3;
      gndL[i] += z[1] * s; gndR[i] += z[7] * s;
      const w2 = rand() * 2 - 1;
      z[2] += f2 * z[3]; const hp2 = w2 - z[2] - 0.75 * z[3]; z[3] += f2 * hp2;
      z[4] += f2 * 1.07 * z[5]; const hp3 = (rand() * 2 - 1) - z[4] - 0.75 * z[5]; z[5] += f2 * 1.07 * hp3;
      harmL[i] += z[3] * airG * 0.075; harmR[i] += z[5] * airG * 0.075;
    }
  }
  for (let j = 0; j < 8; j++) if (Math.abs(z[j]) < 1e-18) z[j] = 0;

  // the ground is soft-topped by default and opens with `top`, which also lays a sizzle along every grain
  const top = st.top, lz = st.lpG, la = 1 - Math.exp((-TAU * (5200 + 9800 * top)) / sr), sz = st.sz;
  const follow = 1 - Math.exp(-1 / (0.0004 * sr)), decay = Math.exp(-1 / (0.012 * sr));
  for (let c = 0; c < 2; c++) {
    const buf = c ? gndR : gndL;
    let y1 = lz[c * 2], y2 = lz[c * 2 + 1], env = sz[c * 4], x1 = sz[c * 4 + 1], h1 = sz[c * 4 + 2], h2 = sz[c * 4 + 3];
    for (let i = 0; i < N; i++) {
      const x = buf[i], mag = x < 0 ? -x : x;
      env = mag > env ? env + (mag - env) * follow : env * decay;
      y1 += la * (x - y1); y2 += la * (y1 - y2);
      let y = y2;
      if (top > 0.01 && env > 1e-6) {
        // two first-order high-passes near 7 kHz over fresh noise, one stream per side
        const n = rand() * 2 - 1, a1 = 0.42 * (h1 + n - x1);
        h2 = 0.42 * (h2 + a1 - h1); h1 = a1; x1 = n;
        y += h2 * env * top * 2.1;
      }
      buf[i] = y;
    }
    lz[c * 2] = Math.abs(y1) < 1e-18 ? 0 : y1; lz[c * 2 + 1] = Math.abs(y2) < 1e-18 ? 0 : y2;
    sz[c * 4] = env < 1e-12 ? 0 : env; sz[c * 4 + 1] = x1; sz[c * 4 + 2] = Math.abs(h1) < 1e-18 ? 0 : h1; sz[c * 4 + 3] = Math.abs(h2) < 1e-18 ? 0 : h2;
  }
  // bass stays in the middle: high-pass each layer's side signal
  for (let c = 0; c < 2; c++) {
    const L = c ? gndL : harmL, R = c ? gndR : harmR, a0 = st.sideA;
    let h1 = st.sideHp[c * 2], h2 = st.sideHp[c * 2 + 1];
    for (let i = 0; i < N; i++) {
      const m = 0.5 * (L[i] + R[i]);
      let s = 0.5 * (L[i] - R[i]);
      h1 = a0 * h1 + (1 - a0) * s; s -= h1;
      h2 = a0 * h2 + (1 - a0) * s; s -= h2;
      L[i] = m + s; R[i] = m - s;
    }
    st.sideHp[c * 2] = Math.abs(h1) < 1e-18 ? 0 : h1; st.sideHp[c * 2 + 1] = Math.abs(h2) < 1e-18 ? 0 : h2;
  }

  // levels (ramped across the block: no zipper) and DC blockers
  const l0 = st.outLevel, l1 = st.level, a0 = st.outAir, a1 = st.air;
  const d = st.dc, da = st.dcA;
  for (let c = 0; c < 4; c++) {
    const buf = out[c];
    let x1 = d[c * 2], y1 = d[c * 2 + 1];
    for (let i = 0; i < N; i++) {
      const t = (i + 1) / N;
      let g = l0 + (l1 - l0) * t;
      if (c >= 2) g *= 1 - (a0 + (a1 - a0) * t);
      const x = buf[i];
      y1 = x - x1 + da * y1; x1 = x;
      buf[i] = y1 * g;
    }
    if (Math.abs(y1) < 1e-18) y1 = 0;
    d[c * 2] = x1; d[c * 2 + 1] = y1;
  }
  st.outLevel = l1; st.outAir = a1;
  st.frame += N;
}
