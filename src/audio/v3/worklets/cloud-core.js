/**
 * Cloud: the last few seconds of a bus, played back as grains; and an eroding loop cut from the same memory.
 * Pure DSP (Node tests import it). Seeded: the same input and the same events give the same output.
 *
 * Play parameters: pos 0..1 (0 oldest, 1 just now), spray (s), size (s, .01..0.4), density (grains/s, 2..120),
 * pitch and pitchSpray (semitones, quantised to `scale` intervals), reverse (chance), spread (0..1), level.
 */
import { clamp, fin, TAU, EventQueue, runBlock, xorshift } from './util.js';

const MAX_GRAINS = 72;
const WIN_N = 1024;
const WIN = new Float32Array(WIN_N + 2);
for (let i = 0; i <= WIN_N; i++) WIN[i] = 0.5 - 0.5 * Math.cos((TAU * i) / WIN_N);
const SEGS = 256;

export function createCloud(sr, { seconds = 8, seed = 1 } = {}) {
  const cap = Math.ceil(sr * clamp(seconds, 1, 16)), loopCap = Math.ceil(sr * 4);
  return {
    sr, cap, q: new EventQueue(), rand: xorshift(seed * 2654435761 + 77),
    L: new Float32Array(cap), R: new Float32Array(cap), w: 0, filled: 0, frozen: false,
    pool: Array.from({ length: MAX_GRAINS }, () => ({ on: false, pos: 0, inc: 1, age: 0, len: 1, gl: 0, gr: 0, delay: 0 })),
    playing: false, live: 0, next: 0, env: 0, envStep: 0,
    p: { pos: 1, spray: 0.08, size: 0.09, density: 20, pitch: 0, pitchSpray: 0, scale: [0, 7], reverse: 0, spread: 0.7, level: 0.8 },
    er: {
      on: false, L: new Float32Array(loopCap), R: new Float32Array(loopCap), len: 0, from: 0, copied: 0, pos: 0, seg: 1, nseg: 0,
      gain: new Float32Array(SEGS), alive: 0, per: 1, g: 0, level: 0.9, darken: 0.15, lp: 1, zl: 0, zr: 0, pass: 0, env: 0, envStep: 0,
    },
    sideHp: 0, sideA: Math.exp((-TAU * 160) / sr),
    frame: 0,
  };
}

/** nearest interval of the scale (any octave) to `semis` */
export function quantiseSemis(semis, scale) {
  let best = 0, bd = Infinity;
  const oct = Math.floor(semis / 12);
  for (let o = oct - 1; o <= oct + 1; o++) {
    for (let i = 0; i < scale.length; i++) {
      const v = o * 12 + scale[i], d = Math.abs(v - semis);
      if (d < bd) { bd = d; best = v; }
    }
  }
  return best;
}

function setParams(st, p) {
  if (!p) return;
  const q = st.p;
  if (Number.isFinite(p.pos)) q.pos = clamp(p.pos, 0, 1);
  if (Number.isFinite(p.spray)) q.spray = clamp(p.spray, 0, 4);
  if (Number.isFinite(p.size)) q.size = clamp(p.size, 0.01, 0.4);
  if (Number.isFinite(p.density)) q.density = clamp(p.density, 2, 120);
  if (Number.isFinite(p.pitch)) q.pitch = clamp(p.pitch, -36, 36);
  if (Number.isFinite(p.pitchSpray)) q.pitchSpray = clamp(p.pitchSpray, 0, 24);
  if (Array.isArray(p.scale) && p.scale.length) q.scale = p.scale.filter(Number.isFinite).map((x) => ((x % 12) + 12) % 12);
  if (Number.isFinite(p.reverse)) q.reverse = clamp(p.reverse, 0, 1);
  if (Number.isFinite(p.spread)) q.spread = clamp(p.spread, 0, 1);
  if (Number.isFinite(p.level)) q.level = clamp(p.level, 0, 1.5);
}

export function cloudApply(st, m) {
  const sr = st.sr;
  if (m.type === 'play') {
    setParams(st, m.p);
    if (!st.playing || st.envStep < 0) {
      if (!st.playing) st.next = 0;
      st.playing = true;
      st.envStep = 1 / (Math.max(0.005, fin(m.p && m.p.attack, 0.03)) * sr);
    }
  } else if (m.type === 'stop') {
    if (st.playing) st.envStep = -1 / (Math.max(0.005, fin(m.release, 0.6)) * sr);
  } else if (m.type === 'freeze') st.frozen = !!m.on;
  else if (m.type === 'erode') startErode(st, m);
  else if (m.type === 'erodeStop') {
    if (st.er.on) st.er.envStep = -1 / (Math.max(0.005, fin(m.release, 0.5)) * sr);
  } else if (m.type === 'alloff') {
    if (st.playing) st.envStep = -1 / (0.02 * sr);
    if (st.er.on) st.er.envStep = -1 / (0.02 * sr);
    st.frozen = false;
  }
}

export function cloudMessage(st, m) {
  if (!m || typeof m !== 'object') return;
  if (!Number.isFinite(m.at)) m.at = 0;
  if (m.type === 'alloff') st.q.a = st.q.a.filter((e) => e.at < m.at);
  st.q.push(m);
}

function startErode(st, m) {
  const e = st.er, sr = st.sr;
  const len = Math.min(Math.round(clamp(fin(m.len, 2), 0.2, 4) * sr), st.filled, e.L.length);
  if (len < sr * 0.1) return;
  e.on = true; e.len = len; e.from = (st.w - len + st.cap) % st.cap; e.copied = 0; e.pos = 0; e.pass = 0;
  e.seg = Math.max(Math.round(clamp(fin(m.seg, 0.09), 0.02, 0.5) * sr), Math.ceil(len / SEGS));
  e.nseg = Math.min(SEGS, Math.ceil(len / e.seg));
  e.gain.fill(1); e.alive = e.nseg; e.g = 1;
  e.per = Math.max(1, Math.round(clamp(fin(m.loss, 0.18), 0.01, 1) * e.nseg));
  e.level = clamp(fin(m.level, 0.9), 0, 1.5);
  e.darken = clamp(fin(m.darken, 0.15), 0, 0.6);
  e.lp = 1; e.zl = 0; e.zr = 0; e.env = 0; e.envStep = 1 / (0.012 * sr);
}

/** a pass is over: more pieces fall out, and what is left is a little duller */
function wear(st) {
  const e = st.er;
  e.pass++;
  for (let k = 0; k < e.per && e.alive > 0; k++) {
    let n = (st.rand() * e.alive) | 0;
    for (let i = 0; i < e.nseg; i++) if (e.gain[i] > 0 && n-- === 0) { e.gain[i] = 0; e.alive--; break; }
  }
  e.lp *= 1 - e.darken;
}

function spawn(st, delay) {
  const p = st.p, sr = st.sr, rand = st.rand;
  let g = null;
  for (let i = 0; i < MAX_GRAINS; i++) if (!st.pool[i].on) { g = st.pool[i]; break; }
  if (!g) return;
  const semis = quantiseSemis(p.pitch + (rand() * 2 - 1) * p.pitchSpray, p.scale);
  const rate = Math.pow(2, semis / 12), rev = rand() < p.reverse;
  let len = Math.round(p.size * (0.85 + 0.3 * rand()) * sr);
  // where the grain may start, as a distance behind the write head, so it never crosses it nor leaves the memory
  const head = st.frozen ? 0 : 1, have = Math.min(st.filled, st.cap) - 4;
  const run = rev ? -rate : rate;
  let lo = 8 + Math.max(0, (run - head) * len), hi = have - Math.max(0, (head - run) * len);
  if (hi < lo) {                                     // memory still short: shorten the grain
    len = Math.floor((have - 16) / (rate + 1));
    if (len < 64) return;
    lo = 8 + Math.max(0, (run - head) * len); hi = have - Math.max(0, (head - run) * len);
  }
  let off = hi - p.pos * (hi - lo) + (rand() * 2 - 1) * p.spray * sr;
  off = off < lo ? lo : off > hi ? hi : off;
  let start = st.w - off + delay * head;
  while (start < 0) start += st.cap;
  while (start >= st.cap) start -= st.cap;
  const overlap = p.density * p.size;
  const amp = p.level / Math.sqrt(Math.max(1, overlap * 0.375));
  const th = (((rand() * 2 - 1) * p.spread + 1) * Math.PI) / 4;
  g.on = true; g.pos = start; g.inc = rev ? -rate : rate; g.age = 0; g.len = len; g.delay = delay;
  g.gl = amp * Math.cos(th) * 1.414; g.gr = amp * Math.sin(th) * 1.414;
  st.live++;
}

function renderGrains(st, outL, outR, i0, i1) {
  const bufL = st.L, bufR = st.R, cap = st.cap;
  for (let n = 0; n < MAX_GRAINS; n++) {
    const g = st.pool[n];
    if (!g.on) continue;
    let i = i0;
    if (g.delay > 0) {
      if (g.delay >= i1) continue;
      if (g.delay > i) i = g.delay;
      g.delay = 0;
    }
    const len = g.len, inc = g.inc, gl = g.gl, gr = g.gr, k = WIN_N / len;
    let pos = g.pos, age = g.age;
    for (; i < i1 && age < len; i++, age++) {
      const p = pos | 0, f = pos - p, q = p + 1 === cap ? 0 : p + 1;
      const h = age * k, j = h | 0, w = WIN[j] + (WIN[j + 1] - WIN[j]) * (h - j);
      outL[i] += (bufL[p] + (bufL[q] - bufL[p]) * f) * w * gl;
      outR[i] += (bufR[p] + (bufR[q] - bufR[p]) * f) * w * gr;
      pos += inc;
      if (pos >= cap) pos -= cap; else if (pos < 0) pos += cap;
    }
    g.pos = pos; g.age = age;
    if (age >= len) { g.on = false; st.live--; }
  }
}

function renderSpan(st, outL, outR, i0, i1) {
  if (st.playing) {
    const sr = st.sr;
    while (st.next < i1) {
      const delay = Math.max(i0, Math.ceil(st.next));
      if (delay >= i1) break;
      spawn(st, delay);
      st.next += (sr / st.p.density) * (0.55 + 0.9 * st.rand());
    }
  }
  if (st.live > 0) renderGrains(st, outL, outR, i0, i1);
}

/** inL/inR may be null (nothing connected). Grains read what was captured up to the start of this block. */
export function cloudProcess(st, inL, inR, outL, outR, frame0) {
  const n = outL.length, sr = st.sr;
  outL.fill(0); outR.fill(0);
  st.frame = frame0;
  runBlock(st, st.q, outL, outR, frame0, cloudApply, renderSpan);
  for (let i = 0; i < MAX_GRAINS; i++) { const g = st.pool[i]; if (g.delay >= n) g.delay -= n; }
  if (st.playing) {
    st.next -= n;
    let env = st.env;
    for (let i = 0; i < n; i++) {
      env += st.envStep;
      if (env > 1) env = 1; else if (env < 0) env = 0;
      outL[i] *= env; outR[i] *= env;
    }
    st.env = env;
    if (env === 0 && st.envStep < 0) {
      st.playing = false; st.envStep = 0;
      for (let i = 0; i < MAX_GRAINS; i++) st.pool[i].on = false;
      st.live = 0;
    }
  }
  const e = st.er;
  if (e.on) {
    if (e.copied < e.len) {                                  // lift the loop out of the memory, far faster than it plays
      const m = Math.min(4096, e.len - e.copied);
      for (let i = 0; i < m; i++) { const s = (e.from + e.copied + i) % st.cap; e.L[e.copied + i] = st.L[s]; e.R[e.copied + i] = st.R[s]; }
      e.copied += m;
    }
    const xf = Math.min(Math.round(sr * 0.008), e.len >> 2);
    // the dulling: a one-pole that closes a little with every pass
    const a = e.lp >= 0.999 ? 1 : clamp(e.lp, 0.06, 1);
    for (let i = 0; i < n; i++) {
      const seg = (e.pos / e.seg) | 0;
      e.g += (e.gain[seg < e.nseg ? seg : e.nseg - 1] - e.g) * 0.008;
      let g = e.g;
      if (e.pos < xf) g *= e.pos / xf; else if (e.len - e.pos < xf) g *= (e.len - e.pos) / xf;
      e.env += e.envStep;
      if (e.env > 1) e.env = 1; else if (e.env < 0) e.env = 0;
      e.zl += a * (e.L[e.pos] - e.zl); e.zr += a * (e.R[e.pos] - e.zr);
      outL[i] += e.zl * g * e.env * e.level; outR[i] += e.zr * g * e.env * e.level;
      if (++e.pos >= e.len) { e.pos = 0; wear(st); }
    }
    if ((e.env === 0 && e.envStep < 0) || (e.alive === 0 && e.g < 1e-3)) e.on = false;
  }
  // bass stays in the middle: high-pass the side signal
  if (st.playing || e.on) {
    let hp = st.sideHp;
    const a = st.sideA;
    for (let i = 0; i < n; i++) {
      const m = 0.5 * (outL[i] + outR[i]), s = 0.5 * (outL[i] - outR[i]);
      hp = a * hp + (1 - a) * s;
      outL[i] = m + (s - hp); outR[i] = m - (s - hp);
    }
    st.sideHp = Math.abs(hp) < 1e-18 ? 0 : hp;
  }
  // capture last, so a grain never reads a sample that is being written
  if (!st.frozen) {
    const L = st.L, R = st.R, cap = st.cap;
    let w = st.w;
    for (let i = 0; i < n; i++) {
      L[w] = inL ? inL[i] : 0; R[w] = inR ? inR[i] : 0;
      if (++w === cap) w = 0;
    }
    st.w = w;
    if (st.filled < cap) st.filled = Math.min(cap, st.filled + n);
  }
  st.frame += n;
}
