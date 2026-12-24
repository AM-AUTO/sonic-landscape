/**
 * Strings core: a lo-fi, slightly seasick string ensemble (Mellotron by way of a sample-RAM console).
 * Each note is three players (band-limited saws) with their own vibrato and drift; every note starts a shade flat as the
 * tape head engages, with a little bow noise. The section shares wooden-body resonances, wow and flutter, a ~18 kHz
 * sample-and-hold and a soft ceiling.
 */
import { mtof, clamp, fin, blep, EventQueue, runBlock, TAU, SINE, SINE_N, xorshift } from './util.js';

const CTRL = 32;
const PLAYERS = 3;

function voice() {
  return { on: false, midi: 60, vel: 0, env: 0, amp: 0, dAmp: 0, atk: 1, rel: 1, offAt: 0, released: false, age: 0, born: 0,
    ph: new Float64Array(PLAYERS), inc: new Float64Array(PLAYERS), det: new Float64Array(PLAYERS), vPh: new Float64Array(PLAYERS),
    vRate: new Float64Array(PLAYERS), drift: new Float64Array(PLAYERS), lp1: 0, lp2: 0, lr1: 0, lr2: 0, lpA: 0.3, bright: 0.5 };
}

/** RBJ peaking filter coefficients */
function peak(sr, f, q, db) {
  const A = Math.pow(10, db / 40), w = (TAU * f) / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al / A;
  return [(1 + al * A) / a0, (-2 * Math.cos(w)) / a0, (1 - al * A) / a0, (-2 * Math.cos(w)) / a0, (1 - al / A) / a0];
}

export function createStrings(sr, { voices = 10, seed = 5 } = {}) {
  return {
    sr, q: new EventQueue(), rand: xorshift(seed), pool: Array.from({ length: voices }, voice), frame: 0, count: 0,
    wowPh: 0, flPh: 0,
    eq: [peak(sr, 290, 1.4, 4), peak(sr, 1150, 1.8, 3.5), peak(sr, 2700, 2.2, -3)],
    z: [new Float64Array(6), new Float64Array(6)],
    hp: new Float64Array(4), lp: new Float64Array(4), lpA: 1 - Math.exp((-TAU * 6000) / sr), hold: 0, holdN: 0, hL: 0, hR: 0, sL: 0, sR: 0,
    holdStep: Math.min(1, 18000 / sr), hpA: Math.exp((-TAU * 95) / sr),
  };
}

export function stringsApply(st, m) {
  if (m.type === 'note') {
    let v = null, victim = st.pool[0], score = -Infinity;
    for (const x of st.pool) {
      if (!x.on) { v = x; break; }
      const s = (x.released ? 1e9 : 0) - x.born;
      if (s > score) { score = s; victim = x; }
    }
    const stolen = !v;
    if (!v) v = victim;
    v.on = true; v.released = false; v.born = ++st.count; v.age = 0;
    v.midi = fin(m.midi, 60); v.vel = clamp(fin(m.vel, 0.8), 0, 1);
    if (!stolen) { v.env = 0; v.amp = 0; v.lp1 = v.lp2 = v.lr1 = v.lr2 = 0; }   // a stolen player glides from its level
    v.atk = Math.max(0.01, fin(m.attack, 0.28)); v.rel = Math.max(0.03, fin(m.release, 0.55));
    v.bright = clamp(fin(m.bright, 0.5), 0, 1);
    v.offAt = m.at + Math.max(1, m.dur | 0);
    for (let k = 0; k < PLAYERS; k++) {
      v.det[k] = [-8, 1, 9][k] + (st.rand() - 0.5) * 5;
      v.ph[k] = st.rand(); v.vPh[k] = st.rand(); v.vRate[k] = 4.4 + st.rand() * 1.6; v.drift[k] = (st.rand() - 0.5) * 6;
    }
  } else if (m.type === 'alloff') {
    for (const v of st.pool) if (v.on) { v.released = true; v.offAt = 0; }
  }
}

export function stringsMessage(st, m) {
  if (!m || typeof m !== 'object') return;
  if (!Number.isFinite(m.at)) m.at = 0;
  if (m.type === 'alloff') st.q.a = st.q.a.filter((e) => e.at < m.at);
  st.q.push(m);
}

function control(st, v) {
  const dt = CTRL / st.sr;
  v.age += dt;
  if (st.frame >= v.offAt) v.released = true;
  const target = v.released ? 0 : 1;
  const tau = v.released ? v.rel / 3 : v.atk / 2.5;
  v.env += (target - v.env) * (1 - Math.exp(-dt / tau));
  if (v.released && v.env < 2e-4) v.on = false;
  // bow pressure: a slow swell on top of the envelope
  v.dAmp = (v.env * v.vel * (0.9 + 0.1 * Math.min(1, v.age / 1.5)) - v.amp) / CTRL;
  const engage = -38 * Math.exp(-v.age / 0.045);              // head engaging
  const wow = 6 * SINE[(st.wowPh * SINE_N) | 0] + 2.2 * SINE[(st.flPh * SINE_N) | 0];
  const vibIn = clamp((v.age - 0.3) / 0.7, 0, 1);
  for (let k = 0; k < PLAYERS; k++) {
    v.vPh[k] += v.vRate[k] * dt; v.vPh[k] -= Math.floor(v.vPh[k]);
    const cents = v.det[k] + wow + engage + v.drift[k] * SINE[(((v.age * 0.23 + k * 0.33) % 1) * SINE_N) | 0]
      + SINE[(v.vPh[k] * SINE_N) | 0] * 9 * vibIn;
    v.inc[k] = mtof(v.midi + cents / 100) / st.sr;
  }
  const f = (700 + 3600 * v.bright * (0.55 + 0.45 * v.vel)) * Math.pow(2, (v.midi - 60) / 30);
  v.lpA = 1 - Math.exp((-TAU * clamp(f, 200, st.sr * 0.4)) / st.sr);
}

function biquad(c, z, i, x) {
  const y = c[0] * x + z[i];
  z[i] = c[1] * x - c[3] * y + z[i + 1];
  z[i + 1] = c[2] * x - c[4] * y;
  return y;
}

function render(st, outL, outR, i0, i1) {
  for (let i = i0; i < i1; i++) {
    if (st.frame % CTRL === 0) {
      st.wowPh += (0.62 * CTRL) / st.sr; st.wowPh -= Math.floor(st.wowPh);
      st.flPh += (7.1 * CTRL) / st.sr; st.flPh -= Math.floor(st.flPh);
    }
    let l = 0, r = 0;
    for (let n = 0; n < st.pool.length; n++) {
      const v = st.pool[n];
      if (!v.on) continue;
      if (st.frame % CTRL === 0 || v.age === 0) { control(st, v); if (!v.on) continue; }
      v.amp += v.dAmp;
      let a = 0, b = 0, c = 0;
      for (let k = 0; k < PLAYERS; k++) {
        const t = v.ph[k], dt = v.inc[k];
        const y = 2 * t - 1 - blep(t, dt);
        v.ph[k] = t + dt >= 1 ? t + dt - 1 : t + dt;
        if (k === 0) a = y; else if (k === 1) b = y; else c = y;
      }
      const noise = v.age < 0.12 ? (st.rand() - 0.5) * 0.5 * (1 - v.age / 0.12) : 0;
      let xl = a * 0.85 + b * 0.6 + c * 0.2 + noise, xr = a * 0.2 + b * 0.6 + c * 0.85 + noise;
      v.lp1 += v.lpA * (xl - v.lp1); v.lp2 += v.lpA * (v.lp1 - v.lp2);
      v.lr1 += v.lpA * (xr - v.lr1); v.lr2 += v.lpA * (v.lr1 - v.lr2);
      const g = v.amp * 0.13;
      l += v.lp2 * g; r += v.lr2 * g;
    }
    st.frame++;
    // body, high-pass, sample-and-hold, soft ceiling
    for (let k = 0; k < 3; k++) { l = biquad(st.eq[k], st.z[0], k * 2, l); r = biquad(st.eq[k], st.z[1], k * 2, r); }
    const h = st.hp, ha = st.hpA;
    const yl = ha * (h[0] + l - h[1]); h[0] = yl; h[1] = l;
    const yr = ha * (h[2] + r - h[3]); h[2] = yr; h[3] = r;
    st.holdN += st.holdStep;
    if (st.holdN >= 1) { st.holdN -= 1; st.hL = yl / (1 + Math.abs(yl) * 0.35); st.hR = yr / (1 + Math.abs(yr) * 0.35); }
    st.sL += 0.75 * (st.hL - st.sL); st.sR += 0.75 * (st.hR - st.sR);
    // smooth off the hold's images above the band
    const q = st.lp, qa = st.lpA;
    q[0] += qa * (st.sL - q[0]); q[1] += qa * (q[0] - q[1]); q[2] += qa * (st.sR - q[2]); q[3] += qa * (q[2] - q[3]);
    outL[i] = q[1]; outR[i] = q[3];
  }
}

export function stringsProcess(st, outL, outR, frame0) {
  st.frame = frame0;
  runBlock(st, st.q, outL, outR, frame0, stringsApply, render);
  for (const z of st.z) for (let k = 0; k < 6; k++) if (Math.abs(z[k]) < 1e-20) z[k] = 0;
  for (let k = 0; k < 4; k++) if (Math.abs(st.lp[k]) < 1e-18) st.lp[k] = 0;
  if (Math.abs(st.sL) < 1e-18) st.sL = 0; if (Math.abs(st.sR) < 1e-18) st.sR = 0;
}
