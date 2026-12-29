/**
 * The voices and rooms that play over a glen's bed. Plain classes working in blocks, no Web Audio, so the same code runs
 * in the worklet and offline. Every voice adds into buses: { l, r } dry, { hl, hr } to the hall, { tl, tr } to the tape.
 */
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const tanh = (x) => (x < -3 ? -1 : x > 3 ? 1 : x * (27 + x * x) / (27 + 9 * x * x));
export const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const SINE = Float64Array.from({ length: 4097 }, (_, i) => Math.sin(i / 4096 * TAU));
/** sine of a turn, off a table: the plucks need three a sample */
const sn = (p) => { p -= Math.floor(p); const x = p * 4096, k = x | 0; return SINE[k] + (SINE[k + 1] - SINE[k]) * (x - k); };
const blep = (p, d) => (p < d ? ((p /= d), p + p - p * p - 1) : p > 1 - d ? ((p = (p - 1) / d), p * p + p + p + 1) : 0);
/** per-run randomness: two rolls of the same hill are never the same record */
export function dice(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

/** Plucked complex oscillators through low-pass gates: FM, a wavefolder, and a vactrol that closes dark. */
export class Plucks {
  constructor(sr, n = 14) { this.sr = sr; this.v = Array.from({ length: n }, () => ({ on: false })); }
  play({ f, amp = 0.5, dec = 0.5, index = 0.1, ratio = 1.41, fold = 0.1, pan = 0, hall = 0.3, tape = 0, hold = 0, at = 0, to = 0 }) {
    let v = this.v.find((x) => !x.on); if (!v) v = this.v.reduce((a, b) => (b.e < a.e ? b : a));
    Object.assign(v, { on: true, f, to: to || f, amp, dec, index, ratio, fold, pl: Math.cos((pan + 1) * 0.785), pr: Math.sin((pan + 1) * 0.785), hall, tape, hold: hold * this.sr, d: Math.floor(at), e: 0, up: true, p: 0, m: 0, a: 0, b: 0 });
  }
  render(B, n) {
    const sr = this.sr, atk = 1 - Math.exp(-1 / (sr * 0.0025));
    for (const v of this.v) {
      if (!v.on) continue; let i = 0; if (v.d >= n) { v.d -= n; continue; } i = v.d; v.d = 0;
      const fo = v.fold * 5; let g = 1 - Math.exp(-TAU * (40 + 10000 * v.e * v.e) / sr);
      for (; i < n; i++) {
        if (v.up) { v.e += (1.04 - v.e) * atk; if (v.e >= 1) { v.e = 1; v.up = false; } } else if (v.hold > 0) v.hold--; else v.e -= v.e / (sr * v.dec * (0.25 + 0.9 * (1 - v.e)));
        if ((i & 15) === 0) { g = 1 - Math.exp(-TAU * (40 + 10000 * v.e * v.e) / sr); v.f += (v.to - v.f) * 0.004; }
        v.m += v.f * v.ratio / sr; if (v.m > 1) v.m -= 1; v.p += v.f / sr; if (v.p > 1) v.p -= 1;
        const x = sn(v.p + sn(v.m) * v.index * 1.114 * v.e), y = sn((x * (1 + fo * v.e) + fo * 0.1) * 0.2149);
        v.a += g * (y - v.a); v.b += g * (v.a - v.b); const o = v.b * v.e * v.amp, l = o * v.pl, r = o * v.pr;
        B.l[i] += l; B.r[i] += r; B.hl[i] += l * v.hall; B.hr[i] += r * v.hall; B.tl[i] += l * v.tape; B.tr[i] += r * v.tape;
      }
      if (!v.up && v.e < 0.008) v.on = false;
    }
  }
}

/** The kit: an overdriven sweep, a burst of filtered noise and struck metal, a tick. No samples of drums. */
export class Kit {
  constructor(sr, rnd) { this.sr = sr; this.rnd = rnd; this.v = Array.from({ length: 24 }, () => ({ on: false })); this.duck = 0; }
  hit(kind, { amp = 1, at = 0, tone = 1, dec = 1, pan = 0, hall = 0.1, tape = 0 } = {}) {
    let v = this.v.find((x) => !x.on); if (!v) v = this.v.reduce((a, b) => (b.e < a.e ? b : a));
    Object.assign(v, { on: true, kind, amp, d: Math.floor(at), tone, dec, pl: Math.cos((pan + 1) * 0.785) * 1.2, pr: Math.sin((pan + 1) * 0.785) * 1.2, hall, tape, e: 1, s: 1, p: 0, q: [0, 0.3, 0.6, 0.1], l: 0, b: 0, h: 0 });
  }
  render(B, n) {
    const sr = this.sr, F = [1, 1.483, 1.932, 2.546];
    for (const v of this.v) {
      if (!v.on) continue; if (v.d >= n) { v.d -= n; continue; } let i = v.d; v.d = 0;
      const k = v.kind === 'kick', s = v.kind === 'snare', D = (k ? 0.13 : s ? 0.055 : v.kind === 'metal' ? 0.16 : 0.016) * v.dec, ed = 1 - 1 / (sr * D), f = k ? 49 * v.tone : (s ? 1750 : v.kind === 'metal' ? 1300 : 7200) * v.tone, g = 2 * Math.sin(Math.PI * Math.min(0.23, f / sr)), sweep = 1 - 1 / (sr * 0.017);
      if (k) this.duck = Math.max(this.duck, v.amp);
      for (; i < n; i++) {
        v.e *= ed; let o;
        if (k) { v.s *= sweep; v.p += f * (1 + v.s * 5.5) / sr; if (v.p > 1) v.p -= 1; o = tanh(Math.sin(TAU * v.p) * v.e * 4.2) * 0.8 + (this.rnd() - 0.5) * v.s * v.s * 0.5; } else {
          let m = 0; for (let j = 0; j < 4; j++) { v.q[j] += f * 0.31 * F[j] / sr; if (v.q[j] > 1) v.q[j] -= 1; m += v.q[j] < 0.5 ? 0.25 : -0.25; }
          const w = this.rnd() * 2 - 1, x = s ? w * 0.8 + m * 0.5 : v.kind === 'metal' ? m * 1.4 + w * 0.12 : w * 0.7 + m * 0.6; v.l += g * v.b; const h = x - v.l - 0.6 * v.b; v.b += g * h;
          o = tanh((v.b + h * (s ? 0.3 : 0.7)) * v.e * 1.9); if (s) { v.p += 187 * v.tone * (1 + v.e) / sr; if (v.p > 1) v.p -= 1; o += Math.sin(TAU * v.p) * v.e * v.e * 0.55; }
        }
        o *= v.amp; const l = o * v.pl, r = o * v.pr; B.l[i] += l; B.r[i] += r; B.hl[i] += l * v.hall; B.hr[i] += r * v.hall; B.tl[i] += l * v.tape; B.tr[i] += r * v.tape;
      }
      if (v.e < 0.0008) v.on = false;
    }
  }
}

/** A choir made out of a recording: long grains of its steadiest moments, transposed on to the chord. */
export class Choir {
  constructor(sr, rnd, sample, src) { this.sr = sr; this.rnd = rnd; this.x = sample; this.src = src; this.f = [0, 0, 0, 0]; this.next = [0, 0.1, 0.2, 0.3].map((t) => t * sr); this.g = Array.from({ length: 28 }, () => ({ on: false })); }
  chord(freqs) { this.f = freqs; }
  render(B, n, amp, grit) {
    const { sr, rnd, x, src } = this; if (!x) return;
    for (let j = 0; j < 4; j++) {
      this.next[j] -= n; if (this.next[j] > 0 || !this.f[j]) continue;
      const g = this.g.find((q) => !q.on), len = (0.34 - 0.27 * grit) * (0.85 + 0.3 * rnd()) * sr; this.next[j] = len * (0.27 + 0.05 * rnd()); if (!g || amp < 0.002) continue;
      const [a, b] = src.steady[Math.floor(rnd() * src.steady.length)], r = this.f[j] / src.hz * Math.pow(2, (rnd() - 0.5) * (0.012 + grit * 0.09)), room = Math.max(0, (b - a) * sr - len * r), pan = (rnd() - 0.5) * 1.7;
      Object.assign(g, { on: true, p: a * sr + rnd() * room, r, t: 0, n: Math.min(len, ((b - a) * sr) / r), l: Math.cos((pan + 1) * 0.785), q: Math.sin((pan + 1) * 0.785), a: j === 0 ? 0.8 : 0.62 });
    }
    for (const g of this.g) {
      if (!g.on) continue; const A = g.a * amp;
      for (let i = 0; i < n; i++) {
        const u = g.t / g.n; if (u >= 1) { g.on = false; break; } const k = Math.floor(g.p), fr = g.p - k, w = 4 * u * (1 - u), o = ((x[k] || 0) * (1 - fr) + (x[k + 1] || 0) * fr) * w * w * A; g.p += g.r; g.t++;
        const l = o * g.l, r = o * g.q; B.l[i] += l * 0.55; B.r[i] += r * 0.55; B.hl[i] += l * 0.8; B.hr[i] += r * 0.8; B.tl[i] += l * 0.12; B.tr[i] += r * 0.12;
      }
    }
  }
}

/** One cry straight off the recording, at any pitch. */
export class Cry {
  constructor(sr, sample) { this.sr = sr; this.x = sample; this.v = []; }
  play([a, b], { rate = 1, amp = 0.4, pan = 0, hall = 0.9, tape = 0.4, at = 0 } = {}) { if (this.x && this.v.length < 5) this.v.push({ p: a * this.sr, a: a * this.sr, b: b * this.sr, rate, amp, l: Math.cos((pan + 1) * 0.785), q: Math.sin((pan + 1) * 0.785), hall, tape, d: Math.floor(at) }); }
  render(B, n) {
    const edge = 0.02 * this.sr;
    this.v = this.v.filter((v) => { if (v.d >= n) { v.d -= n; return true; } let i = v.d; v.d = 0;
      for (; i < n && v.p < v.b; i++) { const k = Math.floor(v.p), fr = v.p - k, w = Math.min(1, (v.p - v.a) / edge, (v.b - v.p) / edge), o = ((this.x[k] || 0) * (1 - fr) + (this.x[k + 1] || 0) * fr) * w * v.amp, l = o * v.l, r = o * v.q; v.p += v.rate; B.l[i] += l * 0.5; B.r[i] += r * 0.5; B.hl[i] += l * v.hall; B.hr[i] += r * v.hall; B.tl[i] += l * v.tape; B.tr[i] += r * v.tape; }
      return v.p < v.b; });
  }
}

/** Four drifting notes, two saws each, one to each ear, under a dark filter. */
export class Strings {
  constructor(sr, rnd) { this.sr = sr; this.p = Float64Array.from({ length: 8 }, rnd); this.f = new Float64Array(4).fill(110); this.to = new Float64Array(4).fill(110); this.s = new Float64Array(8); this.t = 0; }
  chord(freqs) { for (let j = 0; j < 4; j++) this.to[j] = freqs[j]; }
  render(B, n, amp, cut) {
    if (amp < 0.002) return; const { sr, p, s, f } = this; this.t += n / sr; for (let j = 0; j < 4; j++) f[j] += (this.to[j] - f[j]) * (1 - Math.exp(-n / (sr * 0.35)));
    const g = 1 - Math.exp(-TAU * clamp(cut * (1 + 0.25 * Math.sin(this.t * 0.7)), 80, 9000) / sr), d = [0, 1, 2, 3, 4, 5, 6, 7].map((q) => f[q >> 1] * (1 + (q & 1 ? 1 : -1) * (0.0035 + 0.0025 * Math.sin(this.t * (0.31 + q * 0.07) + q))) / sr);
    for (let i = 0; i < n; i++) {
      let l = 0, r = 0; for (let q = 0; q < 8; q++) { p[q] += d[q]; if (p[q] > 1) p[q] -= 1; const o = 2 * p[q] - 1 - blep(p[q], d[q]); if (q & 1) r += o; else l += o; }
      s[0] += g * (l - s[0]); s[1] += g * (s[0] - s[1]); s[2] += g * (s[1] - s[2]); s[3] += g * (r - s[3]); s[4] += g * (s[3] - s[4]); s[5] += g * (s[4] - s[5]);
      l = tanh(s[2] * 0.6) * amp; r = tanh(s[5] * 0.6) * amp; B.l[i] += l; B.r[i] += r; B.hl[i] += l * 0.45; B.hr[i] += r * 0.45;
    }
  }
}

/** One line with a slide: a saw or a folded sine through a resonant ladder. The bass and the rope are both this. */
export class Line {
  constructor(sr, { folded = false, hall = 0.05, tape = 0 } = {}) { Object.assign(this, { sr, folded, hall, tape, p: 0, f: 55, to: 55, slide: 0, e: 0, len: 0.2, amp: 0, d: -1, next: null, a: 0, b: 0, c: 0, z: 0, u: 0 }); }
  play(o) { this.next = { at: 0, slide: false, len: 0.2, acc: 0.6, ...o }; }
  render(B, n, amp, cut, res, drive) {
    if (amp < 0.002 && this.e < 0.001) { this.next = null; return; } const sr = this.sr; let g = 0;
    for (let i = 0; i < n; i++) {
      const q = this.next; if (q && q.at-- <= 0) { this.to = q.f; if (!q.slide) { this.f = q.f; } this.len = q.len; this.amp = q.acc; this.e = Math.max(this.e, 0.02); this.u = 1; this.next = null; }
      if (this.u) { this.e += (1.05 - this.e) * 0.006; if (this.e >= 1) this.u = 0; } else this.e -= this.e / (sr * this.len);
      if ((i & 15) === 0) { this.f += (this.to - this.f) * 0.012; g = 1 - Math.exp(-TAU * clamp(cut * Math.pow(2, this.e * this.amp * 3.2 - 1), 30, 9000) / sr); }
      const d = this.f / sr; this.p += d; if (this.p > 1) this.p -= 1; let x;
      if (this.folded) { const s = Math.sin(TAU * this.p), k = 1 + drive * 3 * this.e; x = Math.sin(s * k * 1.4) * 0.8 + s * 0.45; } else x = 2 * this.p - 1 - blep(this.p, d);
      const y = tanh(x * drive - res * 4 * (this.z - 0.3 * x)); this.a += g * (y - this.a); this.b += g * (tanh(this.a) - this.b); this.c += g * (this.b - this.c); this.z += g * (this.c - this.z);
      const o = this.z * (1 + res) * this.e * (0.45 + 0.55 * this.amp) * amp; B.l[i] += o; B.r[i] += o; B.hl[i] += o * this.hall; B.hr[i] += o * this.hall; B.tl[i] += o * this.tape; B.tr[i] += o * this.tape;
    }
  }
}

/** A long dark hall: eight lines feeding each other, two of them wandering. */
export class Hall {
  constructor(sr) { this.len = [1423, 1777, 2137, 2521, 2971, 3463, 3989, 4513].map((v) => Math.floor(v * sr / 44100 * 1.35)); this.sr = sr; this.d = this.len.map((v) => new Float64Array(v + 64)); this.w = this.len.map(() => 0); this.lo = new Float64Array(8); this.v = new Float64Array(8); this.hp = [0, 0]; this.t = 0; }
  render(il, ir, ol, or, n, secs, dark) {
    const { sr, d, w, len, lo, v, hp } = this, fb = len.map((L) => Math.pow(0.001, L / sr / secs)), k = 1 - Math.exp(-TAU * dark / sr), h = TAU * 140 / sr;
    for (let i = 0; i < n; i++) {
      hp[0] += (il[i] - hp[0]) * h; hp[1] += (ir[i] - hp[1]) * h; const a = il[i] - hp[0], b = ir[i] - hp[1]; let sum = 0; this.t += 1 / sr;
      for (let j = 0; j < 8; j++) { const N = d[j].length; let y; if (j > 5) { const off = 14 + 12 * Math.sin(this.t * (0.6 + 0.23 * j)), r = w[j] - len[j] + off - 12 + N * 2, q = Math.floor(r), fr = r - q; y = d[j][q % N] * (1 - fr) + d[j][(q + 1) % N] * fr; } else y = d[j][(w[j] - len[j] + N) % N]; lo[j] += k * (y * fb[j] - lo[j]); v[j] = lo[j]; sum += lo[j]; }
      sum *= 0.25; for (let j = 0; j < 8; j++) { d[j][w[j]] = (j & 1 ? b : a) * 0.45 + v[j] - sum; if (++w[j] >= d[j].length) w[j] = 0; }
      ol[i] += v[0] - v[2] + v[4] + v[6] * 0.8; or[i] += v[1] - v[3] + v[5] - v[7] * 0.8;
    }
  }
}

/** Two worn tape heads throwing the sound from ear to ear; held, they go round for ever. */
export class Tape {
  constructor(sr) { this.sr = sr; this.N = 1 << 17; this.a = new Float64Array(this.N); this.b = new Float64Array(this.N); this.w = 0; this.T = 0.5 * sr; this.t = 0; this.la = 0; this.lb = 0; this.ha = 0; this.hb = 0; }
  render(il, ir, ol, or, hl, hr, n, secs, back, wear, hold) {
    const { sr, N, a, b } = this, M = N - 1, k = 1 - Math.exp(-TAU * (5200 - 3600 * wear) / sr), h = TAU * 170 / sr;
    for (let i = 0; i < n; i++) {
      this.t += 1 / sr; this.T += (clamp(secs * sr, 400, N - 5000) - this.T) * (4 / sr); const wow = (Math.sin(this.t * 4.1) + 0.35 * Math.sin(this.t * 37)) * wear * sr * 0.0011, r = this.w - this.T - wow - sr * 0.002 + N * 2, q = Math.floor(r), fr = r - q;
      const x = a[q & M] * (1 - fr) + a[(q + 1) & M] * fr, y = b[q & M] * (1 - fr) + b[(q + 1) & M] * fr; this.la += k * (x - this.la); this.lb += k * (y - this.lb); this.ha += h * (this.la - this.ha); this.hb += h * (this.lb - this.hb);
      const p = this.la - this.ha, s = this.lb - this.hb, f = hold ? 0.985 : back; a[this.w & M] = tanh((hold ? 0 : il[i] + ir[i] * 0.3) + s * f); b[this.w & M] = tanh((hold ? 0 : ir[i] * 0.7) + p * f); this.w = (this.w + 1) & M;
      ol[i] += p; or[i] += s; hl[i] += p * 0.25; hr[i] += s * 0.25;
    }
  }
}

/** Something large under the hill: two low tones a semitone apart shaking each other, torn, through a mouth that opens and shuts. */
export class Beast {
  constructor(sr, rnd) { Object.assign(this, { sr, rnd, f: 55, to: 55, p: 0, q: 0, r: 0, e: 0, a: 0, up: 0, len: 1, m: 0.3, mt: 0.6, s: new Float64Array(6) }); }
  roar(f, amp, len, from = f) { this.f = from; this.to = f; this.a = Math.max(this.a * this.e, amp); this.up = 1; this.len = len; this.mt = 0.5 + 0.5 * this.rnd(); }
  render(B, n, amp, mouth) {
    if (this.e < 0.0006 && !this.up) return; const { sr, s, rnd } = this; if (rnd() < 0.02) this.mt = rnd();
    for (let i = 0; i < n; i++) {
      if (this.up) { this.e += (1.05 - this.e) * 14 / sr; if (this.e >= 1) this.up = 0; } else this.e -= this.e / (sr * this.len); this.f += (this.to - this.f) * 2.2 / sr; this.m += (this.mt - this.m) * 5 / sr;
      this.p += this.f / sr; if (this.p > 1) this.p -= 1; this.q += this.f * 1.0595 / sr; if (this.q > 1) this.q -= 1; this.r += this.f * 0.2503 / sr; if (this.r > 1) this.r -= 1;
      const shake = 0.55 + 0.45 * sn(this.r), x = tanh(sn(this.p + 0.34 * sn(this.q) * this.e) * 5 * this.e * shake + (rnd() - 0.5) * 1.6 * this.e * Math.max(0, sn(this.q))), a = TAU * (170 + 620 * this.m + 500 * mouth) / sr, b = TAU * (720 + 1500 * (1 - this.m) + 900 * mouth) / sr;
      s[0] += a * s[1]; s[1] += a * (x - s[0] - 0.28 * s[1]); s[2] += b * s[3]; s[3] += b * (x - s[2] - 0.22 * s[3]); s[4] += 0.013 * (x - s[4]);
      const o = (s[4] * 0.9 + s[1] * 0.42 + s[3] * 0.24) * this.e * this.a * amp; B.l[i] += o * (0.8 + 0.2 * this.m); B.r[i] += o * (1 - 0.2 * this.m); B.hl[i] += s[3] * this.e * this.a * amp * 0.3; B.hr[i] += s[1] * this.e * this.a * amp * 0.2;
    }
  }
}
