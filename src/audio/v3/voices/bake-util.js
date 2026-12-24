/** Small offline-synthesis helpers shared by the bakes (pure: Node tests import them). */
export const TAU = Math.PI * 2;

/** state-variable band/low/high-pass as a per-sample closure (Chamberlin, fine below sr/6) */
export function svf(sr, fc, q) {
  // topology-preserving form: stable at any cutoff
  const g = Math.tan(Math.PI * Math.min(fc, sr * 0.47) / sr), k = 1 / q;
  const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
  let s1 = 0, s2 = 0;
  const f = { lp: 0, bp: 0, hp: 0 };
  return (x) => {
    const v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    f.lp = v2; f.bp = v1; f.hp = x - k * v1 - v2;
    return f;
  };
}
/** add a damped sine mode into buf from sample i0 */
export function mode(buf, sr, i0, hz, amp, decay, { phase = 0, sweepTo = 0, sweepT = 0.02 } = {}) {
  const n = Math.min(buf.length - i0, Math.ceil(decay * 6 * sr));
  const k = Math.exp(-1 / (decay * sr));
  let e = amp, ph = phase;
  if (!sweepTo) {
    const w = (TAU * hz) / sr, c = Math.cos(w), s = Math.sin(w);
    let x = Math.sin(phase), y = Math.cos(phase);
    for (let i = 0; i < n; i++) { if (i0 + i >= 0) buf[i0 + i] += x * e; const nx = x * c + y * s; y = y * c - x * s; x = nx; e *= k; }
  } else {
    for (let i = 0; i < n; i++) {
      const f = sweepTo + (hz - sweepTo) * Math.exp(-i / (sweepT * sr));
      ph += (TAU * f) / sr;
      if (i0 + i >= 0) buf[i0 + i] += Math.sin(ph) * e; e *= k;
    }
  }
}
/** add an enveloped band-limited noise burst (filter inlined: the bakes call this thousands of times) */
export function burst(buf, sr, rng, i0, { fc, q = 1, amp = 1, decay = 0.02, attack = 0.0005, type = 'bp', len = 0 }) {
  const n = Math.min(buf.length - i0, Math.ceil((len || decay * 6 + attack) * sr));
  const g = Math.tan(Math.PI * Math.min(fc, sr * 0.47) / sr), R = 1 / q;
  const a1 = 1 / (1 + g * (g + R)), a2 = g * a1, a3 = g * a2;
  const k = Math.exp(-1 / (decay * sr)), na = Math.max(1, Math.round(attack * sr)), bp = type === 'bp', lp = type === 'lp';
  const gain = bp ? 1 / Math.max(0.6, q) : 1;
  let e = amp, s1 = 0, s2 = 0;
  for (let i = 0; i < n; i++) {
    const x = rng() * 2 - 1, v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    const y = bp ? v1 : lp ? v2 : x - R * v1 - v2;
    const env = i < na ? i / na : 1;
    if (i0 + i >= 0) buf[i0 + i] += y * e * env * gain;
    if (i >= na) e *= k;
  }
}
/** filter a whole buffer in place with one topology-preserving 2-pole section ('lp' | 'hp') */
export function filterInPlace(b, sr, fc, q, type = 'lp', i0 = 0, state = null) {
  const g = Math.tan(Math.PI * Math.min(fc, sr * 0.47) / sr), R = 1 / q;
  const a1 = 1 / (1 + g * (g + R)), a2 = g * a1, a3 = g * a2, lp = type === 'lp';
  let s1 = state ? state[0] : 0, s2 = state ? state[1] : 0;
  for (let i = i0; i < b.length; i++) {
    const x = b[i], v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    b[i] = lp ? v2 : x - R * v1 - v2;
  }
  if (state) { state[0] = s1; state[1] = s2; }
  return b;
}
/** run a bake generator to completion */
export function runGen(it) { let r = it.next(); while (!r.done) r = it.next(); return r.value; }
/** a resumable job: step(budgetMs) works for about that long and returns true once onDone(value) has been called */
export function stepper(it, onDone) {
  let done = false;
  return (budgetMs = 4) => {
    const t0 = performance.now();
    while (!done) {
      const r = it.next();
      if (r.done) { done = true; onDone(r.value); } else if (performance.now() - t0 >= budgetMs) break;
    }
    return done;
  };
}
export function peakOf(b) { let m = 1e-9; for (let i = 0; i < b.length; i++) { const a = Math.abs(b[i]); if (a > m) m = a; } return m; }
export function scaleTo(b, peak) { const k = peak / peakOf(b); for (let i = 0; i < b.length; i++) b[i] *= k; return b; }
/** fade the last n samples to zero */
export function fadeTail(b, n) { n = Math.min(n, b.length); for (let j = 0; j < n; j++) b[b.length - 1 - j] *= j / n; return b; }
