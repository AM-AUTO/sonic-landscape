/**
 * What a changed stone does to the music: the whole mix goes through this last, whichever music is playing.
 * One class, no Web Audio in it, so the rack uses it directly and the first score through power-worklet.js.
 *   airn     the mix an octave down under itself, driven, ringing like a struck girder
 *   gless    thinned out, its octave above fed back into itself for eight seconds
 *   howe     the bottom gone, everything heard down a pipe and swaying
 *   thunner  chopped by a gate that quickens, over static
 * set(kind) fades between them; shock(power, kind, n) is a blow that carries. Bounded: |out| < 1.
 */
const TAU = Math.PI * 2, tanh = Math.tanh, KINDS = ['airn', 'gless', 'howe', 'thunner'];
/** two crossing taps on a short delay: a cheap transposer, rough on purpose */
class Shift {
  constructor(sr, ratio, ms) { this.n = 16384; this.b = new Float32Array(this.n); this.w = 0; this.span = sr * ms / 1000; this.p = 0; this.step = (1 - ratio) / this.span; }
  run(x) {
    const { b, span } = this, M = this.n - 1; b[this.w] = x; this.p += this.step; this.p -= Math.floor(this.p); let o = 0;
    for (let k = 0; k < 2; k++) { let u = this.p + k * 0.5; if (u >= 1) u -= 1; const d = this.w - u * span - 2 + this.n, i = Math.floor(d), f = d - i; o += (b[i & M] * (1 - f) + b[(i + 1) & M] * f) * Math.sin(Math.PI * u) ** 2; }
    this.w = (this.w + 1) & M; return o;
  }
}
export class Power {
  constructor(sr, { bpm = 120, hz = 55, seed = 1 } = {}) {
    this.sr = sr; this.amt = { airn: 0, gless: 0, howe: 0, thunner: 0 }; this.kind = null; this.t = 0; this.tune(bpm, hz); this.rng = seed >>> 0 || 1;
    this.lo = [0, 1].map(() => new Shift(sr, 0.5, 72)); this.hi = [0, 1].map(() => new Shift(sr, 2, 46)); this.lp = new Float64Array(12); this.zl = Math.floor(sr * 0.43); this.zr = Math.floor(sr * 0.61); this.zb = [new Float32Array(this.zl), new Float32Array(this.zr)]; this.zi = [0, 0];
    this.pipe = [new Float32Array(4096), new Float32Array(4096)]; this.pi = 0; this.gir = [new Float32Array(8192), new Float32Array(8192)]; this.gi = 0; this.gate = 1; this.blows = []; this.duck = 0;
  }
  tune(bpm, hz) { this.six = 15 / bpm * this.sr; this.hz = hz; }
  set(kind) { if (kind === this.kind) return; this.kind = kind || null; this.since = this.t; if (kind) this.blows.push({ k: 'take', of: kind, t: 0, n: this.sr * 0.9, v: 0.5 }); }
  /** power 0..1; kind of stone or null; n things it brought down */
  shock(power, kind = null, n = 0) { if (this.blows.length > 5) return; const v = Math.min(1, Math.max(0, power || 0)); this.blows.push({ k: kind === 'gless' ? 'smash' : 'boom', t: 0, n: this.sr * (kind === 'gless' ? 2.4 : 0.8 + v), v: (kind ? 0.75 : 0.45) * (0.4 + 0.6 * v) }); this.duck = Math.max(this.duck, kind ? 0.75 * v : 0.35 * v); void n; }
  noise() { this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0; return this.rng / 2147483648 - 1; }
  get idle() { return !this.kind && !this.blows.length && KINDS.every((k) => this.amt[k] < 0.001) && this.duck < 0.001; }
  process(L, R, n) {
    if (this.idle) { for (const k of KINDS) this.amt[k] = 0; this.t += n; return; }
    const { sr, amt, lp, hz } = this, up = 1 - Math.exp(-1 / (sr * 0.12)), dn = 1 - Math.exp(-1 / (sr * 0.5)), c = (f) => 1 - Math.exp(-TAU * f / sr), c180 = c(260), c420 = c(420), c2k = c(2600), dk = Math.exp(-1 / (sr * 0.28)), pl = sr / (hz * 2), gl = sr / hz;
    for (let i = 0; i < n; i++) {
      for (const k of KINDS) amt[k] += ((k === this.kind ? 1 : 0) - amt[k]) * (k === this.kind ? up : dn);
      const age = (this.t - (this.since || 0)) / sr; let l = L[i], r = R[i]; const { airn, gless, howe, thunner } = amt;
      if (airn > 0.001) {
        const a = this.lo[0].run(l), b = this.lo[1].run(r); lp[0] += (a - lp[0]) * c420; lp[1] += (b - lp[1]) * c420;
        const M = 8191, g = this.gi, j = (g - Math.floor(gl) + 8192) & M, k = (g - Math.floor(gl * 0.749) + 8192) & M, ra = tanh(l * 0.35 + this.gir[0][j] * 0.86), rb = tanh(r * 0.35 + this.gir[1][k] * 0.86); this.gir[0][g] = ra; this.gir[1][g] = rb; this.gi = (g + 1) & M;
        l = l * (1 - airn * 0.45) + airn * (tanh(lp[0] * 4.5) * 0.5 + ra * 0.24); r = r * (1 - airn * 0.45) + airn * (tanh(lp[1] * 4.5) * 0.5 + rb * 0.24);
      }
      if (gless > 0.001) {
        const [A, B] = this.zb, [p, q] = this.zi, za = A[p], zb = B[q], ha = this.hi[0].run(l * 0.55 + zb * 0.62), hb = this.hi[1].run(r * 0.55 + za * 0.62);
        lp[2] += (l - lp[2]) * c420; lp[3] += (r - lp[3]) * c420; lp[4] += (ha - lp[4]) * c2k; lp[5] += (hb - lp[5]) * c2k; A[p] = tanh((lp[4] * 0.7 + za * 0.5) * 0.98); B[q] = tanh((lp[5] * 0.7 + zb * 0.5) * 0.98); this.zi[0] = (p + 1) % this.zl; this.zi[1] = (q + 1) % this.zr;
        l += gless * ((l - lp[2]) * 0.75 - l * 0.72 + za * 0.95 + lp[4] * 0.35); r += gless * ((r - lp[3]) * 0.75 - r * 0.72 + zb * 0.95 + lp[5] * 0.35);
      }
      if (howe > 0.001) {
        lp[6] += (l - lp[6]) * c180; lp[7] += (r - lp[7]) * c180; const g = this.pi, M = 4095, d = pl * (1 + 0.035 * Math.sin(this.t / sr * 2.1)), j = g - d + 8192, k = Math.floor(j), f = j - k, rd = (x) => x[k & M] * (1 - f) + x[(k + 1) & M] * f;
        const pa = tanh((l - lp[6]) * 0.6 - rd(this.pipe[0]) * 0.88), pb = tanh((r - lp[7]) * 0.6 - rd(this.pipe[1]) * 0.88); this.pipe[0][g] = pa; this.pipe[1][g] = pb; this.pi = (g + 1) & M;
        l += howe * ((l - lp[6]) * 0.35 + pa * 0.75 - l); r += howe * ((r - lp[7]) * 0.35 + pb * 0.75 - r);
      }
      if (thunner > 0.001) {
        const div = age < 4 ? 1 : age < 9 ? 0.5 : (Math.floor(this.t / (this.six * 4)) % 3 ? 0.5 : 0.25), ph = (this.t / (this.six * div)) % 1, open = ph < 0.55 ? 1 : 0.12; this.gate += (open - this.gate) * 0.012;
        const st = this.noise(); lp[8] += (st - lp[8]) * c2k; const crack = this.noise() > 0.9993 ? this.noise() : 0; lp[9] = lp[9] * 0.994 + crack; const g = 1 - thunner * (1 - this.gate);
        l = tanh(l * (1 + thunner * 0.8)) * g + thunner * (lp[8] * 0.05 * (1 - this.gate) + lp[9] * 0.16); r = tanh(r * (1 + thunner * 0.8)) * g + thunner * (lp[8] * -0.05 * (1 - this.gate) + lp[9] * 0.13);
      }
      if (this.duck > 0.0005) { const g = 1 - 0.75 * Math.min(1, this.duck); l *= g; r *= g; this.duck *= dk; }
      for (let q = 0; q < this.blows.length; q++) {
        const b = this.blows[q], u = b.t / b.n, s = b.t / sr; let x = 0, y = 0;
        if (b.k === 'boom') { const env = Math.exp(-s * 4.2) * Math.min(1, b.t / 60), ph = TAU * (34 * s + 88 / 9 * (1 - Math.exp(-9 * s))); x = y = tanh(Math.sin(ph) * 2.2) * env; const w = this.noise() * Math.exp(-s * 14) * 0.6; x += w; y += this.noise() * Math.exp(-s * 11) * 0.5; }
        else if (b.k === 'smash') { for (let k = 0; k < 7; k++) { const at = s - k * k * 0.018; if (at < 0) continue; const f = hz * [24, 31.8, 37.9, 42.4, 51.2, 63.6, 75.8][k] * (1 - 0.04 * at), e = Math.exp(-at * (3 + k)) * Math.sin(TAU * f * at) * 0.17; x += e * (k & 1 ? 1 : 0.35); y += e * (k & 1 ? 0.35 : 1); } const w = this.noise(); lp[10] += (w - lp[10]) * c2k; x += (w - lp[10]) * Math.exp(-s * 6) * 0.4; y += (this.noise() * 0.8 - lp[10]) * Math.exp(-s * 5) * 0.4; }
        else { const e = Math.sin(Math.PI * u) ** 2, f = { airn: [hz * 4, hz * 0.5], gless: [hz * 8, hz * 32], howe: [hz * 1.5, hz * 3], thunner: [hz * 0.5, hz * 6] }[b.of]; b.ph = (b.ph || 0) + f[0] * (f[1] / f[0]) ** u / sr; x = y = tanh(Math.sin(TAU * b.ph + 2.5 * Math.sin(TAU * b.ph * 1.41) * e) * 1.6) * e * 0.6; }
        l += x * b.v; r += y * b.v; if (++b.t >= b.n) this.blows.splice(q--, 1);
      }
      L[i] = tanh(l * 1.02) * 0.95; R[i] = tanh(r * 1.02) * 0.95; this.t++;
    }
  }
}
