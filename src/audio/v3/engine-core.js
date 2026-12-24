/**
 * DSP of the lean v3 engine's two worklets (no AudioWorklet globals: Node can import this).
 *   space:  16-line feedback delay network (the reverb) + stereo ping-pong tape delay, one processor
 *   master: mono below 120 Hz, fast limiter, soft ceiling
 */
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// ------------------------------------------------------------------ reverb
/** line lengths at 44.1 kHz: primes, 23..121 ms, sum ~1 s (modal density ~1 mode/Hz) */
const LINES = [1009, 1151, 1327, 1523, 1741, 1949, 2203, 2477, 2767, 3079, 3413, 3761, 4129, 4507, 4909, 5333];
const DIFF_L = [142, 379, 107, 277], DIFF_R = [151, 397, 113, 263];
/** rows of a 16x16 Hadamard: orthogonal sign patterns for the two outputs and the two inputs */
const sign = (row, i) => { let x = row & i, p = 0; while (x) { p ^= x & 1; x >>= 1; } return p ? -1 : 1; };
const OUT_L = LINES.map((_, i) => sign(5, i)), OUT_R = LINES.map((_, i) => sign(10, i));
const IN_L = LINES.map((_, i) => sign(3, i) * 0.25), IN_R = LINES.map((_, i) => sign(12, i) * 0.25);
const MOD_DEPTH = 9;                 // samples
/** wet level, calibrated against the old normalised convolver bank */
export const REVERB_GAIN = 0.237;

const power2 = (n) => { let s = 1; while (s < n) s <<= 1; return s; };
function allpass(len) {
  const buf = new Float32Array(power2(len + 1));
  return { buf, mask: buf.length - 1, len, w: 0 };
}

export function createReverbState(sr) {
  const k = sr / 44100;
  const lines = LINES.map((n, i) => {
    const len = Math.round(n * k), buf = new Float32Array(power2(len + 64));
    return { len, buf, mask: buf.length - 1, lp: 0, g: 0, p: 0, mod: i % 2 === 1, rate: (0.13 + 0.071 * i) / sr, ph: (i * 0.37) % 1, off: len, doff: 0 };
  });
  return {
    sr, lines, w: 0,
    diffL: DIFF_L.map((n) => allpass(Math.round(n * k))), diffR: DIFF_R.map((n) => allpass(Math.round(n * k))),
    pre: [new Float32Array(2048), new Float32Array(2048)], preLen: Math.min(2000, Math.round(0.018 * sr)),
    hp: [0, 0, 0, 0], lpIn: [0, 0], size: -1, damp: -1, freeze: -1, out: 0, inGain: 1,
    tmp: new Float64Array(16), quiet: 0, asleep: true,
  };
}

function setRoom(s, size, damp, freeze) {
  if (size === s.size && damp === s.damp && freeze === s.freeze) return;
  s.size = size; s.damp = damp; s.freeze = freeze;
  const t60 = clamp(size, 0.3, 30);
  // high-frequency decay time as a share of the mid one
  const alpha = clamp(damp / 19000, 0.14, 0.8);
  for (const l of s.lines) {
    const g = Math.pow(10, (-3 * l.len) / (s.sr * t60));
    const r = Math.pow(g, 1 / alpha - 1);                // Nyquist gain relative to DC
    l.g = freeze > 0.5 ? 1 : g;
    l.p = freeze > 0.5 ? 0 : clamp((1 - r) / (1 + r), 0, 0.85);
  }
  // as with the old normalised impulse bank, a longer room returns more energy (about +3 dB per doubling)
  s.out = REVERB_GAIN;
  s.inGain = freeze > 0.5 ? 0 : 1;
}

/** process n samples; inL/inR may be null (silence); ADDS into outL/outR */
export function reverbProcess(s, inL, inR, outL, outR, n, size, damp, freeze, wet) {
  setRoom(s, size, damp, freeze);
  let inPeak = 0;
  if (inL) for (let i = 0; i < n; i++) { const a = Math.abs(inL[i]) + Math.abs(inR[i]); if (a > inPeak) inPeak = a; }
  if (inPeak > 2e-6) { s.asleep = false; s.quiet = 0; }
  if (s.asleep) return;
  const { lines, tmp } = s;
  const hpA = 1 - Math.exp((-TAU * 120) / s.sr);
  const lpA = 1 - Math.exp((-TAU * Math.min(damp * 1.3, s.sr * 0.45)) / s.sr);
  // modulation is slow: one sine per line per block, ramped
  for (const l of lines) {
    if (!l.mod) continue;
    l.ph = (l.ph + l.rate * n) % 1;
    l.doff = (l.len + MOD_DEPTH * Math.sin(TAU * l.ph) - l.off) / n;
  }
  const g = s.out * wet, inG = s.inGain, hp = s.hp;
  let w = s.w, outPeak = 0;
  for (let i = 0; i < n; i++) {
    // input: pre-delay, two one-pole high-passes, a low-pass, four allpasses
    const pi = (w + i) & 2047, po = (w + i - s.preLen) & 2047;
    s.pre[0][pi] = inL ? inL[i] * inG : 0; s.pre[1][pi] = inR ? inR[i] * inG : 0;
    let a = s.pre[0][po], b = s.pre[1][po];
    hp[0] += hpA * (a - hp[0]); a -= hp[0]; hp[1] += hpA * (a - hp[1]); a -= hp[1];
    hp[2] += hpA * (b - hp[2]); b -= hp[2]; hp[3] += hpA * (b - hp[3]); b -= hp[3];
    a = (s.lpIn[0] += lpA * (a - s.lpIn[0]) + 1e-20); b = (s.lpIn[1] += lpA * (b - s.lpIn[1]) + 1e-20);
    for (let k = 0; k < 4; k++) {
      let d = s.diffL[k]; let z = d.buf[(d.w - d.len) & d.mask]; let v = a + 0.62 * z; d.buf[d.w] = v; d.w = (d.w + 1) & d.mask; a = z - 0.62 * v;
      d = s.diffR[k]; z = d.buf[(d.w - d.len) & d.mask]; v = b + 0.62 * z; d.buf[d.w] = v; d.w = (d.w + 1) & d.mask; b = z - 0.62 * v;
    }
    // the tank
    let l = 0, r = 0;
    for (let k = 0; k < 16; k++) {
      const q = lines[k];
      let v;
      if (q.mod) {
        q.off += q.doff;
        const rp = w + i - q.off, i0 = Math.floor(rp), f = rp - i0;
        const x0 = q.buf[i0 & q.mask];
        v = x0 + (q.buf[(i0 + 1) & q.mask] - x0) * f;
      } else v = q.buf[(w + i - q.len) & q.mask];
      v = q.lp = v + (q.lp - v) * q.p;
      l += v * OUT_L[k]; r += v * OUT_R[k];
      tmp[k] = v * q.g;
    }
    // fast Hadamard, orthonormal
    for (let h = 1; h < 16; h <<= 1) for (let j = 0; j < 16; j += h << 1) for (let k = j; k < j + h; k++) { const x = tmp[k], y = tmp[k + h]; tmp[k] = x + y; tmp[k + h] = x - y; }
    for (let k = 0; k < 16; k++) { const q = lines[k]; q.buf[(w + i) & q.mask] = tmp[k] * 0.25 + a * IN_L[k] + b * IN_R[k]; }
    const yl = l * g, yr = r * g;
    outL[i] += yl; outR[i] += yr;
    const m = Math.abs(yl) + Math.abs(yr); if (m > outPeak) outPeak = m;
  }
  s.w = (w + n) & 0x3fffffff;
  // asleep once both ends have been silent for longer than the longest line
  if (inPeak <= 2e-6 && outPeak < 3e-6) { s.quiet += n; if (s.quiet > 12000) sleepReverb(s); } else s.quiet = 0;
}
function sleepReverb(s) {
  s.asleep = true; s.quiet = 0; s.hp.fill(0); s.lpIn.fill(0); s.pre[0].fill(0); s.pre[1].fill(0);
  for (const l of s.lines) { l.buf.fill(0); l.lp = 0; }
  for (const d of [...s.diffL, ...s.diffR]) d.buf.fill(0);
}

// ------------------------------------------------------------------ tape delay
export function createDelayState(sr) {
  const size = power2(Math.ceil(sr * 5.1));
  return { sr, mask: size - 1, L: new Float32Array(size), R: new Float32Array(size), w: 0, time: 0, ph: [0, 0.3, 0], lpL: [0, 0], lpR: [0, 0], hpL: 0, hpR: 0, quiet: 0, asleep: true };
}
const sat = (x) => { const y = x > 1.5 ? 1.5 : x < -1.5 ? -1.5 : x; return y - (y * y * y) / 6.75; };   // unity slope, soft knee at 1

/** ping-pong: input (summed) enters left, each repeat crosses; ADDS the wet signal into outL/outR and into send (mono pair) */
export function delayProcess(s, inL, inR, outL, outR, sendL, sendR, n, time, fb, tone, wet) {
  let inPeak = 0;
  if (inL) for (let i = 0; i < n; i++) { const a = Math.abs(inL[i]) + Math.abs(inR[i]); if (a > inPeak) inPeak = a; }
  const target = clamp(time, 0.02, 4.8) * s.sr;
  if (!s.time) s.time = target;
  if (inPeak > 2e-6) { s.asleep = false; s.quiet = 0; }
  if (s.asleep) { s.time = target; return; }
  const a = 1 - Math.exp((-TAU * clamp(tone, 300, 18000)) / s.sr), hpA = 1 - Math.exp((-TAU * 140) / s.sr);
  const glide = 1 - Math.exp(-1 / (0.12 * s.sr));
  // wow and flutter: block-rate, interpolated by the glide itself
  s.ph[0] = (s.ph[0] + (0.27 * n) / s.sr) % 1; s.ph[1] = (s.ph[1] + (0.33 * n) / s.sr) % 1; s.ph[2] = (s.ph[2] + (4.7 * n) / s.sr) % 1;
  const wowL = s.sr * (0.0009 * Math.sin(TAU * s.ph[0]) + 0.00003 * Math.sin(TAU * s.ph[2]));
  const wowR = s.sr * (0.0009 * Math.sin(TAU * s.ph[1]) + 0.00003 * Math.sin(TAU * s.ph[2]));
  const wl0 = s.wl ?? wowL, wr0 = s.wr ?? wowR;
  s.wl = wowL; s.wr = wowR;
  let peak = 0, w = s.w;
  for (let i = 0; i < n; i++) {
    s.time += (target - s.time) * glide;
    const f = i / n;
    const dl = s.time + wl0 + (wowL - wl0) * f, dr = s.time + wr0 + (wowR - wr0) * f;
    let rp = w - dl, i0 = Math.floor(rp), x = rp - i0;
    const yl = s.L[i0 & s.mask] + (s.L[(i0 + 1) & s.mask] - s.L[i0 & s.mask]) * x;
    rp = w - dr; i0 = Math.floor(rp); x = rp - i0;
    const yr = s.R[i0 & s.mask] + (s.R[(i0 + 1) & s.mask] - s.R[i0 & s.mask]) * x;
    // feedback path: two-pole tone, high-pass, saturation
    s.lpL[0] += a * (yl - s.lpL[0]); s.lpL[1] += a * (s.lpL[0] - s.lpL[1]);
    s.lpR[0] += a * (yr - s.lpR[0]); s.lpR[1] += a * (s.lpR[0] - s.lpR[1]);
    let tl = s.lpL[1], tr = s.lpR[1];
    s.hpL += hpA * (tl - s.hpL); tl -= s.hpL; s.hpR += hpA * (tr - s.hpR); tr -= s.hpR;
    const mono = inL ? (inL[i] + inR[i]) * 0.7 : 0;
    s.L[w & s.mask] = mono + sat(tr) * fb + 1e-20;
    s.R[w & s.mask] = sat(tl) * fb + 1e-20;
    w++;
    outL[i] += yl * wet; outR[i] += yr * wet;
    sendL[i] = yl * wet * 0.3; sendR[i] = yr * wet * 0.3;
    const m = Math.abs(yl) + Math.abs(yr); if (m > peak) peak = m;
  }
  s.w = w & 0x3fffffff;
  if (inPeak <= 2e-6 && peak < 3e-6) {
    s.quiet += n;
    if (s.quiet > s.time + s.sr * 0.1) { s.asleep = true; s.L.fill(0); s.R.fill(0); s.lpL.fill(0); s.lpR.fill(0); s.hpL = s.hpR = 0; }
  } else s.quiet = 0;
}

// ------------------------------------------------------------------ master
export const CEILING = 0.87;          // sample peak; keeps inter-sample peaks under -1 dBFS
/** side gain above the mono crossover: the width the old engine's stereo grain cloud used to add */
const WIDTH = 1.35;
const KNEE = 0.55, THRESH = Math.pow(10, -3 / 20);

export function createMasterState(sr, monoHz = 120) {
  const s = { sr, gain: 1, rel: 1 - Math.exp(-1 / (0.06 * sr)), z: [0, 0, 0, 0] };
  setMonoLow(s, monoHz);
  return s;
}
/** two biquads: 4th-order Butterworth high-pass for the side signal */
export function setMonoLow(s, hz) {
  s.hz = hz;
  const w = (TAU * hz) / s.sr, c = Math.cos(w);
  s.co = [0.5412, 1.3066].map((q) => { const al = Math.sin(w) / (2 * q), a0 = 1 + al; return [(1 + c) / 2 / a0, -(1 + c) / a0, (-2 * c) / a0, (1 - al) / a0]; });
}
const clip = (x) => {
  const a = x < 0 ? -x : x;
  if (a <= KNEE) return x;
  const y = KNEE + (CEILING - KNEE) * Math.tanh((a - KNEE) / (CEILING - KNEE));
  return x < 0 ? -y : y;
};
export function masterProcess(s, inL, inR, outL, outR, n) {
  const [[b0, b1, a1, a2], [c0, c1, d1, d2]] = s.co, z = s.z, rel = s.rel;
  let g = s.gain;
  for (let i = 0; i < n; i++) {
    const l = inL ? inL[i] : 0, r = inR ? inR[i] : 0;
    const mid = (l + r) * 0.5, side = (l - r) * 0.5;
    // transposed direct form II, b2 = b0
    const y1 = b0 * side + z[0]; z[0] = b1 * side - a1 * y1 + z[1]; z[1] = b0 * side - a2 * y1;
    const y2 = c0 * y1 + z[2]; z[2] = c1 * y1 - d1 * y2 + z[3]; z[3] = c0 * y1 - d2 * y2;
    let L = mid + y2 * WIDTH, R = mid - y2 * WIDTH;
    // limiter: instant attack, 60 ms release, linked; no look-ahead
    const pk = Math.max(Math.abs(L), Math.abs(R));
    const want = pk > THRESH ? Math.pow(THRESH / pk, 0.9) : 1;
    g = want < g ? g + (want - g) * 0.2 : g + (want - g) * rel;
    outL[i] = clip(L * g); outR[i] = clip(R * g);
  }
  s.gain = g;
  for (let k = 0; k < 4; k++) if (Math.abs(z[k]) < 1e-20) z[k] = 0;
}
