/**
 * Acid core: one oscillator that never stops, into a zero-delay four-pole ladder with saturating input, run 2x oversampled.
 * 303 habits: slide glides without retriggering the envelope; accent shortens the filter decay, adds level, and charges a
 * capacitor that pushes successive accents higher.
 */
import { mtof, clamp, fin, blep, EventQueue, runBlock } from './util.js';

const CTRL = 16;

export function createAcid(sr) {
  return {
    sr, q: new EventQueue(), ph: 0, freq: 55, target: 55, glide: 1, gate: false, offAt: 0, amp: 0, fenv: 0, decay: 0.22, accent: 0,
    cap: 0, vel: 0.8, s1: 0, s2: 0, s3: 0, s4: 0, g: 0.02, gT: 0.02, frame: 0, square: false, prevIn: 0,
    xl: 0, yl: 0, dcA: Math.exp((-2 * Math.PI * 72) / sr), p: { cutoff: 420, res: 0.75, env: 0.6, drive: 0.4 },
    cut: 420, res: 0.75, env: 0.6, drive: 0.4, started: false,
  };
}

export function acidApply(st, m) {
  if (m.type === 'note') {
    const f = mtof(fin(m.midi, 36));
    const slide = !!m.slide && st.started;
    st.target = f;
    if (!slide) { st.freq = f; st.glide = 1; st.fenv = 1; }
    else st.glide = 1 - Math.exp(-1 / (0.028 * st.sr));
    st.vel = clamp(fin(m.vel, 0.8), 0, 1);
    st.accent = m.accent ? 1 : 0;
    if (st.accent) { st.cap = Math.min(1.6, st.cap + 0.6); if (slide) st.fenv = Math.max(st.fenv, 0.7); }
    st.decayNow = st.accent ? 0.085 : st.decay;
    st.gate = true; st.started = true;
    st.offAt = m.at + Math.max(1, m.dur | 0);
  } else if (m.type === 'wave') st.square = m.wave === 'square';
  else if (m.type === 'decay') st.decay = clamp(fin(m.decay, 0.22), 0.03, 2);
  else if (m.type === 'alloff') { st.gate = false; st.offAt = 0; }
}

export function acidMessage(st, m) {
  if (!m || typeof m !== 'object') return;
  if (!Number.isFinite(m.at)) m.at = 0;
  if (m.type === 'alloff') st.q.a = st.q.a.filter((e) => e.at < m.at);
  st.q.push(m);
}

function render(st, outL, outR, i0, i1) {
  const sr = st.sr;
  const atk = 1 - Math.exp(-1 / (0.0022 * sr)), relK = 1 - Math.exp(-1 / (0.006 * sr)), holdK = 1 - Math.exp(-1 / (1.6 * sr));
  const fdec = Math.exp(-1 / (Math.max(0.03, st.decayNow || st.decay) * sr)), capK = Math.exp(-1 / (0.28 * sr));
  const gSm = 1 - Math.exp(-1 / (0.0015 * sr));
  for (let i = i0; i < i1; i++) {
    if (st.gate && st.frame >= st.offAt) st.gate = false;
    if (st.frame % CTRL === 0) {
      st.cut += (st.p.cutoff - st.cut) * 0.08; st.res += (st.p.res - st.res) * 0.08;
      st.env += (st.p.env - st.env) * 0.08; st.drive += (st.p.drive - st.drive) * 0.08;
      const oct = st.fenv * st.env * (3.1 + st.accent * 0.9) + st.cap * 0.9 * st.res + (st.vel - 0.8);
      const fc = clamp(st.cut * Math.pow(2, oct), 40, Math.min(5200, sr * 0.4));
      const g = Math.tan((Math.PI * fc) / (2 * sr));
      st.gT = g;
    }
    st.frame++;
    st.g += (st.gT - st.g) * gSm;
    st.fenv *= fdec; st.cap *= capK;
    if (st.glide < 1) st.freq += (st.target - st.freq) * st.glide;
    if (st.gate) st.amp += (1 + st.accent * 0.55 - st.amp) * (st.amp < 0.7 ? atk : holdK);
    else st.amp -= st.amp * relK;
    if (!st.gate && st.amp < 1e-5) { st.amp = 0; }
    const dt = st.freq / sr;
    let x;
    if (st.square) {
      x = st.ph < 0.47 ? 1 : -1;
      x += blep(st.ph, dt); let t2 = st.ph - 0.47; if (t2 < 0) t2 += 1; x -= blep(t2, dt); x *= 0.7;
    } else x = 2 * st.ph - 1 - blep(st.ph, dt);
    st.ph += dt; if (st.ph >= 1) st.ph -= 1;
    const g = st.g, G = g / (1 + g), inv = 1 / (1 + g), G2 = G * G, G3 = G2 * G, G4 = G2 * G2;
    const k = st.res * 4.1, drv = 1 + st.drive * 3;
    let y = 0;
    for (let os = 0; os < 2; os++) {
      const xi = os === 0 ? 0.5 * (x + st.prevIn) : x;
      const S = (G3 * st.s1 + G2 * st.s2 + G * st.s3 + st.s4) * inv;
      let u = (xi * 0.55 * (1 + k * 0.32) - k * S) / (1 + k * G4);
      // input pair saturation: rational tanh
      u *= drv; if (u > 3) u = 3; else if (u < -3) u = -3;
      u = (u * (27 + u * u)) / (27 + 9 * u * u); u /= drv * 0.6 + 0.4;
      let v = (u - st.s1) * G; const y1 = v + st.s1; st.s1 = y1 + v;
      v = (y1 - st.s2) * G; const y2 = v + st.s2; st.s2 = y2 + v;
      v = (y2 - st.s3) * G; const y3 = v + st.s3; st.s3 = y3 + v;
      v = (y3 - st.s4) * G; const y4 = v + st.s4; st.s4 = y4 + v;
      y += y4 * 0.5;
    }
    st.prevIn = x;
    // the box after the box: asymmetric clip
    const d = 1 + st.drive * 3.5;
    let z = y * d + 0.12 * st.drive;
    z = z / (1 + Math.abs(z));
    z *= st.amp * (0.5 + 0.5 * st.vel) * (0.75 / (0.45 + 0.3 * st.drive));
    st.yl = z - st.xl + st.dcA * st.yl; st.xl = z;
    const out = st.yl * (st.amp > 0.02 ? 1 : st.amp * 50);
    outL[i] = out * 0.42; outR[i] = out * 0.42;
  }
}

export function acidProcess(st, outL, outR, frame0, params) {
  st.frame = frame0;
  if (params) st.p = params;
  runBlock(st, st.q, outL, outR, frame0, acidApply, render);
  if (Math.abs(st.s4) < 1e-18) st.s1 = st.s2 = st.s3 = st.s4 = 0;
  if (Math.abs(st.yl) < 1e-18) st.yl = 0;
}
