/**
 * PSG core (SN76489 flavour): three squares (band-limited, variable duty) and one LFSR noise channel.
 * Volume moves in 2 dB steps at a 60 Hz "frame", vibrato is stepped at the same rate: the console's limits left showing.
 */
import { mtof, clamp, fin, blep, EventQueue, runBlock, TAU, SINE, SINE_N } from './util.js';

/** named envelopes: [levels 0..15 per frame, hold index (-1 = one-shot)] */
export const PSG_ENVS = {
  sustain: [[15, 14, 13], 2],
  pluck: [[15, 14, 12, 11, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1, 0], -1],
  stab: [[15, 15, 13, 11, 9, 8], 5],
  swell: [[2, 3, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 12, 12, 13], 16],
  echo: [[15, 13, 10, 8, 6, 4, 2, 0, 0, 9, 8, 6, 4, 2, 1, 0, 0, 0, 6, 5, 4, 2, 1, 0, 0, 0, 0, 3, 3, 2, 1, 0], -1],
  tick: [[15, 8, 3, 0], -1],
};
const VOL = new Float32Array(16);
for (let i = 1; i < 16; i++) VOL[i] = Math.pow(10, (-(15 - i) * 2) / 20);

function channel() {
  return { on: false, ph: 0, inc: 0, midi: 60, amp: 0, target: 0, vel: 0, env: PSG_ENVS.sustain, frame: 0, offAt: 0, duty: 0.5,
    vib: null, age: 0, level: 0, rel: false, panL: 0.7, panR: 0.7 };
}

export function createPSG(sr) {
  const st = {
    sr, q: new EventQueue(), ch: [channel(), channel(), channel()], noise: channel(), lfsr: 0x8000, lfsr2: 0x5a3c, nAcc: 0, nRate: 6000,
    nMode: 0, nOut: 1, frameLen: Math.round(sr / 60), fc: 0, lpL: 0, lpR: 0, dcL: 0, dcR: 0, xL: 0, xR: 0,
    lpA: 1 - Math.exp((-TAU * 6500) / sr), dcA: Math.exp((-TAU * 45) / sr), smooth: 1 - Math.exp(-1 / (0.0012 * sr)),
  };
  const pans = [-0.3, 0.3, 0.02];
  st.ch.forEach((c, i) => { const th = (pans[i] + 1) * Math.PI / 4; c.panL = Math.cos(th); c.panR = Math.sin(th); });
  return st;
}

function start(st, c, m) {
  c.on = true; c.rel = false; c.frame = 0; c.age = 0;
  c.vel = clamp(fin(m.vel, 0.8), 0, 1);
  c.env = Array.isArray(m.env) ? [m.env, m.env.length - 1] : (PSG_ENVS[m.env] || PSG_ENVS.sustain);
  c.offAt = m.at + Math.max(1, m.dur | 0);
  c.level = c.env[0][0];
  c.target = VOL[c.level] * c.vel;
}

export function psgApply(st, m) {
  if (m.type === 'tone') {
    const c = st.ch[clamp(m.ch | 0, 0, 2)];
    c.midi = fin(m.midi, 60);
    c.duty = clamp(fin(m.duty, 0.5), 0.08, 0.92);
    c.vib = !m.vib ? null : typeof m.vib === 'object' ? m.vib : { depth: 22, rate: 6, delay: 0.16 };     // true / 1 = the default vibrato
    c.inc = mtof(c.midi) / st.sr;
    start(st, c, m);
  } else if (m.type === 'noise') {
    st.nMode = m.mode === 'periodic' ? 1 : 0;
    st.nRate = clamp(fin(m.rate, 7000), 40, st.sr * 0.5);
    st.lfsr = 0x8000;
    const c = st.noise;
    start(st, c, { ...m, env: m.env || 'pluck' });
  } else if (m.type === 'alloff') {
    for (const c of st.ch) c.rel = true;
    st.noise.rel = true;
  }
}

export function psgMessage(st, m) {
  if (!m || typeof m !== 'object') return;
  if (!Number.isFinite(m.at)) m.at = 0;
  if (m.type === 'alloff') st.q.a = st.q.a.filter((e) => e.at < m.at);
  st.q.push(m);
}

function tick(st, c, frameAt) {
  if (!c.on) return;
  if (frameAt >= c.offAt) c.rel = true;
  c.age += 1 / 60;
  if (c.rel) c.level = Math.max(0, c.level - 2);
  else {
    const [steps, hold] = c.env;
    const i = hold >= 0 ? Math.min(c.frame, hold) : c.frame;
    c.level = i < steps.length ? steps[i] : 0;
  }
  c.frame++;
  c.target = VOL[clamp(c.level | 0, 0, 15)] * c.vel;
  if (c.level <= 0 && (c.rel || (c.env[1] < 0 && c.frame >= c.env[0].length))) { c.target = 0; if (c.amp < 1e-4) c.on = false; }
  if (c.vib) {
    const d = clamp((c.age - fin(c.vib.delay, 0.15)) / 0.2, 0, 1);
    const ph = (c.age * fin(c.vib.rate, 6)) % 1;
    const cents = SINE[(ph * SINE_N) | 0] * fin(c.vib.depth, 22) * d;
    c.inc = mtof(c.midi + cents / 100) / st.sr;
  }
}

function render(st, outL, outR, i0, i1) {
  const sm = st.smooth;
  for (let i = i0; i < i1; i++) {
    if (st.fc <= 0) {
      st.fc = st.frameLen;
      for (let k = 0; k < 3; k++) tick(st, st.ch[k], st.frame);
      tick(st, st.noise, st.frame);
    }
    st.fc--; st.frame++;
    let l = 0, r = 0, nl = 0, nr = 0;
    for (let k = 0; k < 3; k++) {
      const c = st.ch[k];
      if (!c.on) continue;
      c.amp += (c.target - c.amp) * sm;
      const t = c.ph, dt = c.inc;
      let y = t < c.duty ? 1 : -1;
      y += blep(t, dt);
      let t2 = t - c.duty; if (t2 < 0) t2 += 1;
      y -= blep(t2, dt);
      y -= 2 * c.duty - 1;
      c.ph = t + dt; if (c.ph >= 1) c.ph -= 1;
      y *= c.amp * 0.22;
      l += y * c.panL; r += y * c.panR;
    }
    const n = st.noise;
    if (n.on) {
      n.amp += (n.target - n.amp) * sm;
      st.nAcc += st.nRate / st.sr;
      // average of the shift register's outputs over the sample (a crude anti-alias at high rates)
      while (st.nAcc >= 1) {
        st.nAcc -= 1;
        const fb = st.nMode ? st.lfsr & 1 : (st.lfsr & 1) ^ ((st.lfsr >> 3) & 1);
        st.lfsr = (st.lfsr >> 1) | (fb << 15);
        st.nOut = st.lfsr & 1 ? 1 : -1;
        const fb2 = (st.lfsr2 & 1) ^ ((st.lfsr2 >> 3) & 1);
        st.lfsr2 = (st.lfsr2 >> 1) | (fb2 << 15);
      }
      // white noise gets a second register on one side (mostly shared: wide, not hollow) and keeps its full band; the pitched (periodic) kind stays centred
      const y = (st.nMode ? (st.nOut > 0 ? 1 : -0.066) : st.nOut) * n.amp * 0.18;
      nl = y * 0.707; nr = st.nMode ? nl : 0.78 * nl + (st.lfsr2 & 1 ? 0.079 : -0.079) * n.amp;
    }
    st.lpL += st.lpA * (l - st.lpL); st.lpR += st.lpA * (r - st.lpR);
    const sl = st.lpL + nl, sr = st.lpR + nr;
    st.dcL = sl - st.xL + st.dcA * st.dcL; st.xL = sl;
    st.dcR = sr - st.xR + st.dcA * st.dcR; st.xR = sr;
    outL[i] = st.dcL; outR[i] = st.dcR;
  }
}

export function psgProcess(st, outL, outR, frame0) {
  st.frame = frame0;
  runBlock(st, st.q, outL, outR, frame0, psgApply, render);
  if (Math.abs(st.dcL) < 1e-18) st.dcL = 0; if (Math.abs(st.dcR) < 1e-18) st.dcR = 0;
}
