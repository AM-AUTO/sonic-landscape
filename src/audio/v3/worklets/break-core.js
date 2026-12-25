/**
 * Break player core: a small sampler over one baked buffer (the 8-bit break and its one-shots), with sample-accurate
 * starts, micro fades, choke groups and a console-DAC read (half linear, half zero-order hold).
 */
import { clamp, fin, EventQueue, runBlock, TAU } from './util.js';

function voice() {
  return { on: false, pos: 0, inc: 1, lo: 0, hi: 0, left: 0, age: 0, gl: 0, gr: 0, group: 0, fadeIn: 44, fadeOut: 132, kill: 1, killStep: 0 };
}

export function createBreak(sr, { srcRate = 15600, voices = 32, data, side, topL, topR, air = 0.35 } = {}) {
  return { sr, srcRate, q: new EventQueue(), data: data || new Float32Array(2), pool: Array.from({ length: voices }, voice), frame: 0,
    side: side || null, topL: topL || null, topR: topR || null, air, airT: air, hiL: new Float32Array(128), hiR: new Float32Array(128),
    latest: -1, z: new Float64Array(4), lpA: 1 - Math.exp((-TAU * 8600) / sr), grit: 0.55 };
}

export function breakApply(st, m) {
  if (m.type === 'play') {
    // a slice cuts off the slice before it, including the strikes a roll still has queued
    if (m.group === 1 && m.born !== undefined) {
      if (m.born < st.latest) return;
      st.latest = m.born;
    }
    if (m.group) for (const v of st.pool) if (v.on && v.group === m.group && !v.killStep) v.killStep = 1 / (0.0025 * st.sr);
    let v = null;
    for (const x of st.pool) if (!x.on) { v = x; break; }
    if (!v) { v = st.pool[0]; for (const x of st.pool) if (x.left < v.left) v = x; }
    const n = st.data.length;
    const off = clamp(m.off | 0, 0, n - 2), len = clamp(m.srcLen | 0, 2, n - off);
    const rate = clamp(fin(m.rate, 1), 0.05, 8);
    const inc = (rate * st.srcRate) / st.sr;
    v.on = true; v.lo = off; v.hi = off + len - 1;
    v.pos = m.rev ? v.hi - 1 : off; v.inc = m.rev ? -inc : inc;
    const full = Math.floor((len - 1) / inc);
    v.left = Math.max(1, m.dur > 0 ? Math.min(m.dur | 0, full) : full);
    v.age = 0; v.kill = 1; v.killStep = 0; v.group = m.group | 0;
    v.fadeIn = Math.max(1, Math.min(v.left >> 2, Math.round(st.sr * (m.rev ? 0.003 : 0.0004))));
    v.fadeOut = Math.max(1, Math.min(v.left >> 2, Math.round(st.sr * 0.003)));
    const g = fin(m.gain, 1), th = ((clamp(fin(m.pan, 0), -1, 1) + 1) * Math.PI) / 4;
    v.gl = g * Math.cos(th); v.gr = g * Math.sin(th);
  } else if (m.type === 'air') st.airT = clamp(fin(m.level, 0.35), 0, 1);
  else if (m.type === 'alloff') {
    for (const v of st.pool) if (v.on && !v.killStep) v.killStep = 1 / (0.004 * st.sr);
  }
}

export function breakMessage(st, m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'data') { st.data = m.data; st.srcRate = m.srcRate; return; }
  if (!Number.isFinite(m.at)) m.at = 0;
  if (m.type === 'alloff') st.q.a = st.q.a.filter((e) => e.at < m.at);
  st.q.push(m);
}

function render(st, outL, outR, i0, i1) {
  const d = st.data, grit = st.grit, side = st.side, tl = st.topL, tr = st.topR, air = st.air, hiL = st.hiL, hiR = st.hiR;
  for (let n = 0; n < st.pool.length; n++) {
    const v = st.pool[n];
    if (!v.on) continue;
    for (let i = i0; i < i1; i++) {
      const k = v.pos | 0, fr = v.pos - k;
      const x = d[k] + (d[k + 1] - d[k]) * fr * (1 - grit);
      let g = 1;
      if (v.age < v.fadeIn) g = v.age / v.fadeIn;
      if (v.left < v.fadeOut) g *= v.left / v.fadeOut;
      if (v.killStep) { v.kill -= v.killStep; if (v.kill <= 0) { v.on = false; break; } g *= v.kill; }
      const s = side !== null ? side[k] + (side[k + 1] - side[k]) * fr : 0;
      outL[i] += (x + s) * g * v.gl; outR[i] += (x - s) * g * v.gr;
      if (tl !== null && air > 0) {                  // the clean top runs at twice the rate and skips the cartridge filter
        const h = v.pos * 2, a = h | 0, f = h - a, ga = g * air;
        hiL[i] += (tl[a] + (tl[a + 1] - tl[a]) * f) * ga * v.gl; hiR[i] += (tr[a] + (tr[a + 1] - tr[a]) * f) * ga * v.gr;
      }
      v.age++; v.left--;
      v.pos += v.inc;
      if (v.left <= 0 || v.pos < v.lo || v.pos >= v.hi) { v.on = false; break; }
    }
  }
}

export function breakProcess(st, outL, outR, frame0) {
  outL.fill(0); outR.fill(0); st.hiL.fill(0); st.hiR.fill(0);
  st.frame = frame0;
  st.air += (st.airT - st.air) * 0.06;
  runBlock(st, st.q, outL, outR, frame0, breakApply, render);
  const a = st.lpA, z = st.z;
  for (let i = 0; i < outL.length; i++) {
    z[0] += a * (outL[i] - z[0]); z[1] += a * (z[0] - z[1]); outL[i] = z[1] + st.hiL[i];
    z[2] += a * (outR[i] - z[2]); z[3] += a * (z[2] - z[3]); outR[i] = z[3] + st.hiR[i];
  }
  for (let k = 0; k < 4; k++) if (Math.abs(z[k]) < 1e-18) z[k] = 0;
}
