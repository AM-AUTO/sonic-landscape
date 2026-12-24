// Small DSP kit for the v3 harness: FFT, STFT power frames, biquads, BS.1770 loudness, true peak.

const PLANS = new Map();
function plan(n) {
  let p = PLANS.get(n);
  if (p) return p;
  const rev = new Uint32Array(n), cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; rev[i] = j; }
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(-2 * Math.PI * i / n); sin[i] = Math.sin(-2 * Math.PI * i / n); }
  PLANS.set(n, (p = { rev, cos, sin }));
  return p;
}
/** in-place radix-2 complex FFT */
export function fft(re, im) {
  const n = re.length, { rev, cos, sin } = plan(n);
  for (let i = 1; i < n; i++) { const j = rev[i]; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step], wi = sin[k * step], a = i + k, b = a + half;
        const vr = re[b] * wr - im[b] * wi, vi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - vr; im[b] = im[a] - vi; re[a] += vr; im[a] += vi;
      }
    }
  }
}
export const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n));

/**
 * Stereo power spectrum of the frame centred on sample c: (|L|^2 + |R|^2) / 2, so anti-phase content is not cancelled.
 * Normalised so a full-scale sine reads ~1 at its peak bin. Returns Float64Array(N/2).
 */
export function stereoPower(L, R, c, N, win, out = new Float64Array(N / 2), re = new Float64Array(N), im = new Float64Array(N)) {
  const s = c - (N >> 1);
  for (let i = 0; i < N; i++) {
    const j = s + i;
    if (j >= 0 && j < L.length) { re[i] = L[j] * win[i]; im[i] = R[j] * win[i]; } else { re[i] = 0; im[i] = 0; }
  }
  fft(re, im);
  const g = (4 / N) ** 2;
  for (let k = 0; k < N / 2; k++) {
    const m = (N - k) % N;
    const lr = (re[k] + re[m]) / 2, li = (im[k] - im[m]) / 2, rr = (im[k] + im[m]) / 2, ri = (re[m] - re[k]) / 2;
    out[k] = g * (lr * lr + li * li + rr * rr + ri * ri) / 2;
  }
  return out;
}

export function biquad(x, b0, b1, b2, a1, a2, out = new Float32Array(x.length)) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i], y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0; x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
}
export function lowpass4(x, sr, f) {
  let y = x;
  for (const q of [0.5412, 1.3066]) {
    const w = 2 * Math.PI * f / sr, al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
    y = biquad(y, (1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - al) / a0);
  }
  return y;
}

/** BS.1770 K-weighting at any sample rate (analog-prototype derivation used by libebur128) */
export function kWeight(x, sr) {
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan(Math.PI * f0 / sr);
  const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const y = biquad(x, (Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0);
  f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan(Math.PI * f0 / sr);
  a0 = 1 + K / Q + K * K;
  return biquad(y, 1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0);
}

export const lufsOf = (ms) => -0.691 + 10 * Math.log10(ms + 1e-20);

/** integrated loudness, momentary (400 ms / 100 ms hop), short-term (3 s), LRA (EBU 3342) */
export function loudness(L, R, sr) {
  const kl = kWeight(L, sr), kr = kWeight(R, sr);
  const hop = Math.round(sr / 10), n100 = Math.floor(L.length / hop);
  const e = new Float64Array(n100);
  for (let b = 0; b < n100; b++) { let s = 0; for (let i = b * hop; i < (b + 1) * hop; i++) s += kl[i] * kl[i] + kr[i] * kr[i]; e[b] = s / hop; }
  const windows = (len) => { const o = []; for (let i = 0; i + len <= n100; i++) { let s = 0; for (let j = 0; j < len; j++) s += e[i + j]; o.push(s / len); } return o; };
  const mom = windows(4), st = windows(30);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const gated = (a, rel) => {
    const abs = a.filter((v) => lufsOf(v) > -70);
    if (!abs.length) return [];
    const th = lufsOf(mean(abs)) + rel;
    return abs.filter((v) => lufsOf(v) > th);
  };
  const g = gated(mom, -10);
  const lraSet = gated(st, -20).map(lufsOf).sort((a, b) => a - b);
  const pct = (p) => lraSet[Math.min(lraSet.length - 1, Math.round(p * (lraSet.length - 1)))];
  const perSecond = [];
  for (let s = 0; s + 10 <= n100; s += 10) { let v = 0; for (let j = 0; j < 10; j++) v += e[s + j]; perSecond.push(lufsOf(v / 10)); }
  return {
    integrated: g.length ? lufsOf(mean(g)) : -120,
    momentaryMax: mom.length ? lufsOf(Math.max(...mom)) : -120,
    shortTermMax: st.length ? lufsOf(Math.max(...st)) : -120,
    lra: lraSet.length ? pct(0.95) - pct(0.10) : 0,
    perSecond,
    blocks: Array.from(e),
  };
}

/** 4x oversampled peak (dBTP) with a 48-tap-per-phase windowed sinc, evaluated only near large samples */
export function truePeak(ch, sr) {
  let sp = 0;
  for (let i = 0; i < ch.length; i++) { const a = Math.abs(ch[i]); if (a > sp) sp = a; }
  if (!sp) return 0;
  const T = 24, phases = [0.25, 0.5, 0.75].map((f) => {
    const h = new Float64Array(2 * T);
    for (let k = 0; k < 2 * T; k++) { const x = k - T + 1 - f; h[k] = (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.54 + 0.46 * Math.cos(Math.PI * x / T)); }
    return h;
  });
  let peak = sp;
  const th = sp * 0.6;
  for (let i = 0; i + 1 < ch.length; i++) {
    if (Math.abs(ch[i]) < th && Math.abs(ch[i + 1]) < th) continue;
    for (const h of phases) {
      let s = 0;
      for (let k = 0; k < 2 * T; k++) { const j = i + k - T + 1; if (j >= 0 && j < ch.length) s += h[k] * ch[j]; }
      if (Math.abs(s) > peak) peak = Math.abs(s);
    }
  }
  return peak;
}
export const db = (x) => 20 * Math.log10(Math.max(1e-10, x));
