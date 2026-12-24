#!/usr/bin/env node
// Impulse-response report for the v3 reverb (engine-core.js): decay time by band, echo density, L/R correlation, ringing.
//   node tools/v3-lib/reverb-check.mjs [--sizes 0.8,2,4,7,14] [--damp 7500]
import { createReverbState, reverbProcess } from '../../src/audio/v3/engine-core.js';
import { fft, biquad } from './dsp.mjs';

const SR = 44100;
const argv = process.argv.slice(2);
const val = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const damp = Number(val('--damp', 7500));

export function impulse(size, seconds, damping = damp) {
  const s = createReverbState(SR), n = Math.ceil(seconds * SR / 128) * 128, L = new Float32Array(n), R = new Float32Array(n);
  const inp = new Float32Array(128); inp[0] = 1; const zero = new Float32Array(128);
  for (let i = 0; i < n; i += 128) reverbProcess(s, i ? zero : inp, i ? zero : inp, L.subarray(i, i + 128), R.subarray(i, i + 128), 128, size, damping, 0, 1);
  return [L, R];
}
const bandpass = (x, f) => { const w = 2 * Math.PI * f / SR, al = Math.sin(w) / (2 * 1.41), a0 = 1 + al; const c = [al / a0, 0, -al / a0, -2 * Math.cos(w) / a0, (1 - al) / a0]; return biquad(biquad(x, ...c), ...c); };
function rt60(x) {
  const e = new Float64Array(x.length); let s = 0;
  for (let i = x.length - 1; i >= 0; i--) { s += x[i] * x[i]; e[i] = s; }
  const at = (db) => { const th = e[0] * Math.pow(10, db / 10); let i = 0; while (i < e.length && e[i] > th) i++; return i / SR; };
  return (at(-35) - at(-5)) * 2;             // T30
}
/** Abel & Huang normalised echo density: 1 = as dense as Gaussian noise; returns the time it first reaches 0.9 */
function density(x) {
  const w = Math.round(0.02 * SR);
  const at = (i) => { let m = 0; for (let j = i; j < i + w; j++) m += x[j] * x[j]; const sd = Math.sqrt(m / w); let c = 0; for (let j = i; j < i + w; j++) if (Math.abs(x[j]) > sd) c++; return c / w / 0.3173; };
  let t = null;
  for (let i = 0; i + w < x.length && i < 2 * SR; i += 220) if (at(i) >= 0.9) { t = (i + w / 2) / SR; break; }
  return { reach: t, at200: at(Math.round(0.2 * SR)), at500: at(Math.round(0.5 * SR)) };
}
/** tail spectrum peakiness (dB of the strongest bin over its third-octave median); decaying white noise reads about 9-11 dB */
function ringing(x, from) {
  const N = 32768, re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N; i++) re[i] = (x[from + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  fft(re, im);
  const p = Float64Array.from({ length: N / 2 }, (_, k) => re[k] * re[k] + im[k] * im[k]);
  let worst = 0, at = 0;
  for (let k = Math.round(150 * N / SR); k < 6000 * N / SR; k++) {
    const lo = Math.round(k / 1.12), hi = Math.round(k * 1.12), nb = Array.from(p.subarray(lo, hi)).sort((a, b) => a - b);
    const r = 10 * Math.log10(p[k] / (nb[nb.length >> 1] || 1e-30));
    if (r > worst) { worst = r; at = k * SR / N; }
  }
  return { db: worst, hz: at };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('size  T60@250  @1k   @4k   @8k  | density>=0.9 at  d(0.2s) d(0.5s) | L/R corr | ring dB @Hz  | energy  peak');
  for (const size of val('--sizes', '0.8,2,4,7,14').split(',').map(Number)) {
    const [L, R] = impulse(size, size * 1.3 + 0.5);
    let lr = 0, ll = 0, rr = 0, pk = 0; for (let i = Math.round(0.08 * SR); i < L.length; i++) { lr += L[i] * R[i]; ll += L[i] * L[i]; rr += R[i] * R[i]; pk = Math.max(pk, Math.abs(L[i])); }
    const d = density(L), ring = ringing(L, Math.round(Math.min(size * 0.25, 1) * SR));
    console.log(`${String(size).padEnd(5)} ${[250, 1000, 4000, 8000].map((f) => rt60(bandpass(L, f)).toFixed(2).padStart(6)).join('')} | ${d.reach === null ? 'never' : (d.reach * 1000).toFixed(0) + ' ms'}`.padEnd(52) + `  ${d.at200.toFixed(2)}    ${d.at500.toFixed(2)}   | ${(lr / Math.sqrt(ll * rr)).toFixed(3).padStart(7)}  | ${ring.db.toFixed(1)} @${ring.hz.toFixed(0)}`.padEnd(30) + `  | ${(10 * Math.log10(ll)).toFixed(1)} dB  ${pk.toFixed(3)}`);
  }
}
