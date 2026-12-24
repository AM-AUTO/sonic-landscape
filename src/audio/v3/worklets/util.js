/** Shared pure DSP helpers for the v3 cores (no AudioWorklet globals: Node tests import these). */
export const TAU = Math.PI * 2;
export const SINE_N = 4096;
export const SINE = new Float32Array(SINE_N + 1);
for (let i = 0; i <= SINE_N; i++) SINE[i] = Math.sin((TAU * i) / SINE_N);
/** sine of a phase given in cycles (any sign), table with linear interpolation */
export function sinc(ph) {
  const p = (ph - Math.floor(ph)) * SINE_N;
  const i = p | 0;
  return SINE[i] + (SINE[i + 1] - SINE[i]) * (p - i);
}
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const fin = (v, d = 0) => (Number.isFinite(v) ? v : d);
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** xorshift32 generator: () => [0,1) */
export function xorshift(seed = 1) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** PolyBLEP residual for a unit step at phase 0 (t = phase 0..1, dt = increment) */
export function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}

/**
 * A time-ordered event queue. push() runs in the message handler (may allocate); peek()/shift() run in process().
 * Events carry `at` (absolute sample frame).
 */
export class EventQueue {
  constructor() { this.a = []; }
  push(e) {
    const a = this.a;
    let i = a.length;
    while (i > 0 && a[i - 1].at > e.at) i--;
    if (i === a.length) a.push(e); else a.splice(i, 0, e);
  }
  /** the next event due before frame `before`, or null */
  peek(before) { const e = this.a[0]; return e !== undefined && e.at < before ? e : null; }
  shift() { return this.a.shift(); }
  clear() { this.a.length = 0; }
  get length() { return this.a.length; }
}

/**
 * Render a block with sample-accurate events: apply(st, ev) on the exact frame, render(st, L, R, i0, i1) between them.
 * frame0 = absolute frame of outL[0].
 */
export function runBlock(st, q, outL, outR, frame0, apply, render) {
  const n = outL.length;
  let i = 0;
  while (i < n) {
    let end = n;
    const e = q.peek(frame0 + n);
    if (e) {
      const due = e.at - frame0;
      if (due <= i) { apply(st, q.shift()); continue; }
      end = due;
    }
    render(st, outL, outR, i, end);
    i = end;
  }
}
