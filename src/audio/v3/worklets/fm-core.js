/**
 * FM core: a YM2612-flavoured polyphonic four-operator synth, pure DSP (no AudioWorklet globals).
 *
 * Operators are numbered 1-4 as on the chip; op1 has feedback. Each op: {mul, det (cents), tl 0-127 (0.75 dB steps),
 * ar 0-31, dr 0-31, sl 0-15 (3 dB steps), sr 0-31, rr 0-15, ks 0-3}. Envelopes run in the dB domain with the chip's rate law
 * (linear decay in dB, exponential approach on attack); rates scale with key when ks > 0.
 * Extensions the real chip lacks, used for record quality: non-integer mul, per-patch 2-pole low-pass with key tracking,
 * unison, per-note micro detune and slow drift, tape wow/flutter shared by all voices, a per-voice vibrato/tremolo LFO.
 */
import { SINE, SINE_N, mtof, clamp, fin, TAU, EventQueue, runBlock, xorshift } from './util.js';

const CTRL = 64;                 // samples between envelope / pitch updates (1.5 ms)
// the operators' own sine: large enough to read without interpolation (noise floor near -72 dB)
const OP_N = 16384, OP_M = OP_N - 1, OP_SINE = new Float32Array(OP_N);
for (let i = 0; i < OP_N; i++) OP_SINE[i] = Math.sin((TAU * (i + 0.5)) / OP_N);
const SILENT = 96;               // dB: an operator this far down is off
const DB_STEP = 16;              // table entries per dB
const DB_MAX = 160;
const AMP = new Float32Array(DB_MAX * DB_STEP + 2);
for (let i = 0; i < AMP.length; i++) AMP[i] = Math.pow(10, -(i / DB_STEP) / 20);
AMP[AMP.length - 1] = AMP[AMP.length - 2] = 0;
export function dbAmp(db) { return db >= SILENT ? 0 : AMP[(db <= 0 ? 0 : db * DB_STEP) | 0]; }

/** [m21, m31, m32, m41, m42, m43, c1, c2, c3, c4] for the eight YM algorithms */
export const ALGORITHMS = [
  [1, 0, 1, 0, 0, 1, 0, 0, 0, 1],   // 0: 1>2>3>4
  [0, 1, 1, 0, 0, 1, 0, 0, 0, 1],   // 1: (1+2)>3>4
  [0, 0, 1, 1, 0, 1, 0, 0, 0, 1],   // 2: (1 + 2>3)>4
  [1, 0, 0, 0, 1, 1, 0, 0, 0, 1],   // 3: (1>2 + 3)>4
  [1, 0, 0, 0, 0, 1, 0, 1, 0, 1],   // 4: 1>2, 3>4
  [1, 1, 0, 1, 0, 0, 0, 1, 1, 1],   // 5: 1>(2,3,4)
  [1, 0, 0, 0, 0, 0, 0, 1, 1, 1],   // 6: 1>2, 3, 4
  [0, 0, 0, 0, 0, 0, 1, 1, 1, 1],   // 7: all carriers
];

const OFF = 0, ATT = 1, DEC = 2, SUS = 3, REL = 4;

/** dB per second of a linear decay at effective rate r (0..63), from the chip's envelope clock */
export function decayDbPerSec(r) {
  if (r <= 0) return 0;
  const shift = Math.max(0, 11 - (r >> 2));
  const mult = r >= 48 ? (1 + (r & 3) / 4) * Math.pow(2, (r >> 2) - 11) : (4 + (r & 3)) / 8;
  return (96 / 1023) * (17756 / Math.pow(2, shift)) * mult;
}
/** attack time constant (1/s) of the exponential approach at effective rate r */
export function attackPerSec(r) {
  if (r <= 0) return 0;
  if (r >= 62) return 1e9;
  const shift = Math.max(0, 11 - (r >> 2));
  const mult = r >= 48 ? (1 + (r & 3) / 4) * Math.pow(2, (r >> 2) - 11) : (4 + (r & 3)) / 8;
  return ((17756 / Math.pow(2, shift)) * mult) / 16;
}

class Voice {
  constructor() {
    this.on = false; this.released = false; this.kill = 0; this.killStep = 0; this.born = 0; this.id = 0;
    this.patch = null; this.alg = ALGORITHMS[0];
    this.ph = new Float64Array(4); this.inc = new Float64Array(4); this.ratio = new Float64Array(4); this.ticks = 0;
    this.stage = new Uint8Array(4); this.att = new Float64Array(4);
    this.amp = new Float64Array(4); this.dAmp = new Float64Array(4);
    this.f1 = 0; this.f2 = 0;                 // op1 feedback history
    this.fade = 0;                            // 1.5 ms entry ramp: instant attacks without a tick
    this.midi = 60; this.target = 60; this.glide = 1; this.vel = 0.8; this.detune = 0;
    this.drift = 0; this.driftV = 0;
    this.lfoPh = 0; this.age = 0; this.offAt = Infinity;
    this.panL = 0.7; this.panR = 0.7;
    this.lpA = 1; this.lp1 = 0; this.lp2 = 0;
    this.fbAmt = 0; this.velCar = 0; this.velMod = 0; this.ksl = 0;
    this.rate = new Float64Array(16);         // per op: attack/s, decay dB/s, sustain dB/s, release dB/s
    this.gain = 0; this.carNorm = 1; this.carriers = 1;
    this.half = false; this.pend = false; this.next = 0; this.prev = 0;   // half-rate rendering of dark voices
    this.twin = null; this.lift = 1; this.liftT = 1;                      // unison partner, dropped on release
  }
}

export function createFM(sr, { voices = 8, patches = {}, seed = 1 } = {}) {
  const max = Math.max(2, voices);
  const pool = [];
  for (let i = 0; i < max * 3 + 8; i++) pool.push(new Voice());
  return {
    sr, max, cap: Math.max(12, Math.round(max * 2.2)), pool, patches, q: new EventQueue(), rand: xorshift(seed * 2654435761),
    bright: 0.5, crunch: 0, lfo: 1, brightT: 0.5, crunchT: 0, lfoT: 1,
    wowPh: 0, flutPh: 0, frame: 0, count: 0,
    dcL: 0, dcR: 0, xL: 0, xR: 0, dcA: Math.exp(-TAU * 24 / sr),
    active: 0,
  };
}

/** number of sounding (not fading-out) voices */
export function fmLoad(st) { let n = 0; for (const v of st.pool) if (v.on && !v.killStep) n++; return n; }

function steal(st, v, sec = 0.009) { v.killStep = 1 / (sec * st.sr); v.offAt = Infinity; v.twin = null; }

function allocate(st) {
  let n = 0, free = null, victim = null, score = -Infinity;
  for (const v of st.pool) {
    if (!v.on) { if (!free) free = v; continue; }
    if (v.killStep) continue;
    n++;
    const s = (v.released ? 1e9 : 0) - v.born;       // released first, then oldest
    if (s > score) { score = s; victim = v; }
  }
  // `voices` notes, with room for unison doubling and ringing tails; only past that is anything cut, released tails first
  if (n >= st.cap && victim) steal(st, victim);
  if (!free) {                                        // every slot busy: take the quietest dying one
    let best = st.pool[0];
    for (const v of st.pool) if (v.kill < best.kill) best = v;
    free = best;
  }
  return free;
}

function startVoice(st, m, patch, uniIdx, uniN) {
  const v = allocate(st);
  const sr = st.sr;
  v.on = true; v.released = false; v.kill = 1; v.killStep = 0; v.fade = 0; v.born = ++st.count; v.id = m.id || 0;
  v.patch = patch; v.alg = ALGORITHMS[patch.alg | 0] || ALGORITHMS[0];
  v.vel = clamp(fin(m.vel, 0.8), 0, 1);
  const midi = fin(m.midi, 60);
  v.target = midi;
  if (Number.isFinite(m.glideFrom)) { v.midi = m.glideFrom; v.glide = 1 - Math.exp(-CTRL / (sr * Math.max(0.005, fin(patch.glide, 0.06) / 3))); }
  else { v.midi = midi; v.glide = 1; }
  const uni = patch.uni;
  let spreadPos = 0;
  if (uniN > 1) spreadPos = (uniIdx / (uniN - 1)) * 2 - 1;
  const micro = fin(patch.detune, 3);
  v.detune = fin(m.detune, 0) + (uniN > 1 ? spreadPos * fin(uni.cents, 8) : 0) + (st.rand() * 2 - 1) * micro;
  v.drift = (st.rand() * 2 - 1) * fin(patch.drift, 2); v.driftV = 0;
  const lfo = patch.lfo;
  v.lfoPh = lfo ? (uniN > 1 ? uniIdx / uniN : st.rand()) : 0;
  v.age = 0;
  v.offAt = m.at + Math.max(1, m.dur | 0);
  const pan = clamp(fin(m.pan, 0) + fin(patch.pan, 0) + (uniN > 1 ? spreadPos * fin(uni.spread, 0.6) : 0), -1, 1);
  const th = (pan + 1) * Math.PI / 4;
  v.panL = Math.cos(th); v.panR = Math.sin(th);
  v.f1 = 0; v.f2 = 0; v.lp1 = 0; v.lp2 = 0;
  const fb = patch.fb | 0;
  v.fbAmt = fb > 0 ? Math.pow(2, fb - 7) * 2 * 0.5 : 0;
  const kc = clamp(Math.round((midi - 12) / 3), 0, 31);
  let carriers = 0;
  for (let k = 0; k < 4; k++) carriers += v.alg[6 + k];
  v.carriers = carriers || 1;
  v.carNorm = 1 / Math.pow(v.carriers, 0.6);
  v.gain = fin(patch.gain, 1) * v.carNorm * (uniN > 1 ? 0.72 : 1);
  for (let k = 0; k < 4; k++) {
    const op = patch.ops[k];
    const ks = kc >> (3 - (op.ks | 0));
    const R = (x) => (x > 0 ? Math.min(63, 2 * x + ks) : 0);
    v.rate[k * 4] = attackPerSec(R(fin(op.ar, 31)));
    v.rate[k * 4 + 1] = decayDbPerSec(R(fin(op.dr, 0)));
    v.rate[k * 4 + 2] = decayDbPerSec(R(fin(op.sr, 0)));
    v.rate[k * 4 + 3] = decayDbPerSec(Math.min(63, 4 * fin(op.rr, 7) + 2 + ks));
    v.stage[k] = ATT;
    v.att[k] = v.rate[k * 4] >= 1e8 ? 0 : SILENT;
    v.ph[k] = 0; v.amp[k] = 0; v.dAmp[k] = 0;
    v.ratio[k] = fin(op.mul, 1) * Math.pow(2, fin(op.det, 0) / 1200);
  }
  v.ticks = 0;
  // voices whose low-pass sits well under 11 kHz are computed at half the sample rate (unnoticeable, half the cost)
  v.half = patch.lp > 0 && patch.lp <= 3200 && !(patch.lpEnv > 0.5) && midi <= 79;
  v.pend = false; v.next = 0; v.prev = 0; v.twin = null; v.lift = 1; v.liftT = 1;
  return v;
}

/** apply one event now: {type:'on'|'off'|'cc'|'alloff'} */
export function fmApply(st, m) {
  if (m.type === 'on') {
    const patch = typeof m.patch === 'string' ? st.patches[m.patch] : m.patch;
    if (!patch || !patch.ops) return;
    if (patch.mono) for (const v of st.pool) if (v.on && !v.killStep && v.patch === patch) steal(st, v);
    const n = patch.uni ? Math.max(1, patch.uni.n | 0) : 1;
    let first = null;
    for (let i = 0; i < n; i++) {
      const v = startVoice(st, m, patch, i, n);
      if (i === 0) first = v; else if (i === 1 && n === 2) { first.twin = v; }
    }
  } else if (m.type === 'cc') {
    if (Number.isFinite(m.bright)) st.brightT = clamp(m.bright, 0, 1);
    if (Number.isFinite(m.crunch)) st.crunchT = clamp(m.crunch, 0, 1);
    if (Number.isFinite(m.lfo)) st.lfoT = clamp(m.lfo, 0, 4);
  } else if (m.type === 'alloff') {
    for (const v of st.pool) if (v.on) release(v);
  }
}

/** message entry: events are queued by their `at` frame */
export function fmMessage(st, m) {
  if (!m || typeof m !== 'object') return;
  if (m.type === 'clear') { st.q.clear(); for (const v of st.pool) if (v.on) release(v); return; }
  if (!Number.isFinite(m.at)) m.at = 0;
  // all-off at t also forgets every note scheduled from t on
  if (m.type === 'alloff') st.q.a = st.q.a.filter((e) => e.at < m.at);
  st.q.push(m);
}

function release(v) {
  if (v.released) return;
  v.released = true; v.offAt = Infinity;
  for (let k = 0; k < 4; k++) if (v.stage[k] !== OFF) v.stage[k] = REL;
}

/** note-off: a unison pair rings its tail on one voice, raised to match, while the partner fades over a quarter second */
function noteOff(st, v) {
  release(v);
  const t = v.twin;
  if (t && t.on && !t.killStep && t.born === v.born + 1) { release(t); steal(st, t, 0.25); v.liftT = 1.38; }
  v.twin = null;
}

/** envelope, pitch and filter update; amplitudes ramp over the next CTRL samples */
function control(st, v) {
  const sr = st.sr, dt = CTRL / sr, p = v.patch, rate = v.half ? sr / 2 : sr;
  if (v.glide < 1) v.midi += (v.target - v.midi) * v.glide;
  v.age += dt;
  // drift: a slow bounded random walk
  const dr = fin(p.drift, 2);
  v.driftV += (st.rand() - 0.5) * dr * 0.113 - v.driftV * 0.04;
  v.drift += v.driftV * dt * 12 - v.drift * dt * 0.15;
  let cents = v.detune + v.drift;
  let am = 0;
  const lfo = p.lfo;
  if (lfo) {
    v.lfoPh += fin(lfo.rate, 5) * dt; v.lfoPh -= Math.floor(v.lfoPh);
    const s = SINE[(v.lfoPh * SINE_N) | 0];
    const delay = fin(lfo.delay, 0);
    const depth = st.lfo * (delay > 0 ? clamp((v.age - delay * 0.5) / delay, 0, 1) : 1);
    cents += s * fin(lfo.pm, 0) * depth;
    am = (0.5 - 0.5 * s) * fin(lfo.am, 0) * depth;
  }
  if (p.wow) cents += p.wow * (SINE[(st.wowPh * SINE_N) | 0] + 0.25 * SINE[(st.flutPh * SINE_N) | 0]);
  if (p.pitchEnv) cents += fin(p.pitchEnv.cents, 0) * Math.exp(-v.age / Math.max(0.002, fin(p.pitchEnv.time, 0.03)));
  const f = mtof(v.midi + cents / 100);
  const bright = (st.bright - 0.5) * 24;
  let alive = false, loud = SILENT;
  for (let k = 0; k < 4; k++) {
    const op = p.ops[k], stg = v.stage[k];
    let att = v.att[k];
    if (stg === ATT) {
      const a = v.rate[k * 4];
      if (a >= 1e8) att = 0; else att -= (att + 3) * (1 - Math.exp(-a * dt));
      if (att <= 0) { att = 0; v.stage[k] = DEC; }
    } else if (stg === DEC) {
      const sl = (op.sl | 0) >= 15 ? 93 : (op.sl | 0) * 3;
      att += v.rate[k * 4 + 1] * dt;
      if (att >= sl) { att = sl; v.stage[k] = SUS; }
    } else if (stg === SUS) att += v.rate[k * 4 + 2] * dt;
    else if (stg === REL) att += v.rate[k * 4 + 3] * dt;
    if (att >= SILENT) { att = SILENT; if (v.stage[k] !== ATT) v.stage[k] = OFF; }
    v.att[k] = att;
    const car = v.alg[6 + k];
    let db = att + fin(op.tl, 0) * 0.75;
    if (car) db += (1 - v.vel) * fin(p.velCar, 18);
    else db += (1 - v.vel) * fin(p.velMod, 14) - bright + am;
    if (car) db += am * fin(p.amCar, 0);
    // modulator level falls a little with pitch (keeps the top octaves from turning to glass)
    if (!car) db += Math.max(0, v.midi - 60) * fin(p.klsMod, 0.18);
    if (v.stage[k] === OFF) db = SILENT;
    const target = dbAmp(db);
    v.dAmp[k] = (target - v.amp[k]) / CTRL;                // per output sample
    if (car && (v.stage[k] !== OFF || v.amp[k] > 1e-4)) alive = true;
    if (car && db < loud) loud = db;
    let hz = f * v.ratio[k] + fin(op.fix, 0);
    if (hz > sr * 0.45) hz = sr * 0.45;
    v.inc[k] = hz / sr;
  }
  // a released voice 56 dB down is gone (the ramp below takes it to zero)
  if (v.released && loud > 56) alive = false;
  if (v.lift !== v.liftT) v.lift += (v.liftT - v.lift) * 0.02;
  // 2-pole low-pass (every fourth tick is plenty)
  const lp = fin(p.lp, 0);
  if ((v.ticks++ & 1) !== 0) { /* keep the coefficient */ } else if (lp > 0) {
    let fc = lp * Math.pow(2, ((v.midi - 60) / 12) * fin(p.lpKey, 0.5) + (st.bright - 0.5) * 3 + (p.lpVel ? (v.vel - 0.8) * p.lpVel : 0));
    if (p.lpEnv) fc *= Math.pow(2, p.lpEnv * Math.exp(-v.age / Math.max(0.01, fin(p.lpTime, 0.2))));
    v.lpA = 1 - Math.exp(-TAU * clamp(fc, 40, rate * 0.45) / rate);
  } else v.lpA = 1;
  if (!alive) v.on = false;
}

/** render [i0,i1): voices are added into outL/outR (which were cleared) */
function renderSpan(st, outL, outR, i0, i1) {
  const sr = st.sr;
  let i = i0;
  while (i < i1) {
    // global control tick
    if (st.frame % CTRL === 0) {
      st.bright += (st.brightT - st.bright) * 0.08;
      st.crunch += (st.crunchT - st.crunch) * 0.08;
      st.lfo += (st.lfoT - st.lfo) * 0.08;
      st.wowPh += 0.55 * CTRL / sr; st.wowPh -= Math.floor(st.wowPh);
      st.flutPh += 6.3 * CTRL / sr; st.flutPh -= Math.floor(st.flutPh);
    }
    const n = Math.min(i1 - i, CTRL - (st.frame % CTRL));
    const pool = st.pool;
    for (let vi = 0; vi < pool.length; vi++) {
      const v = pool[vi];
      if (!v.on) continue;
      if (st.frame % CTRL === 0 || v.age === 0) {
        control(st, v);
        if (!v.on) continue;
      }
      renderVoice(st, v, outL, outR, i, n);
      if (st.frame + n >= v.offAt) noteOff(st, v);
    }
    i += n; st.frame += n;
  }
}

function renderVoice(st, v, outL, outR, i0, n) {
  const alg = v.alg;
  const D = 4 * OP_N;                                          // a full-level modulator swings the phase 4 cycles
  const m21 = alg[0] * D, m31 = alg[1] * D, m32 = alg[2] * D, m41 = alg[3] * D, m42 = alg[4] * D, m43 = alg[5] * D;
  const c1 = alg[6], c2 = alg[7], c3 = alg[8], c4 = alg[9];
  const h = v.half ? 2 : 1;                                    // output samples per computed sample
  let p1 = v.ph[0] * OP_N, p2 = v.ph[1] * OP_N, p3 = v.ph[2] * OP_N, p4 = v.ph[3] * OP_N;
  const i1 = v.inc[0] * h * OP_N, i2 = v.inc[1] * h * OP_N, i3 = v.inc[2] * h * OP_N, i4 = v.inc[3] * h * OP_N;
  let a1 = v.amp[0], a2 = v.amp[1], a3 = v.amp[2], a4 = v.amp[3];
  const d1 = v.dAmp[0] * h, d2 = v.dAmp[1] * h, d3 = v.dAmp[2] * h, d4 = v.dAmp[3] * h;
  let f1 = v.f1, f2 = v.f2, kill = v.kill, l1 = v.lp1, l2 = v.lp2, fade = v.fade, prev = v.prev;
  const fadeStep = h / (0.0015 * st.sr);
  const ks = v.killStep * h, fb = v.fbAmt * OP_N, lpA = v.lpA, crunch = st.crunch > 0.02 ? st.crunch : 0;
  const g = v.gain * v.lift * 0.5, gl = v.panL * g, gr = v.panR * g;
  const S = OP_SINE, M = OP_M;
  // phases are kept positive: modulation is offset by 16 cycles so the integer part can be masked
  const OFFS = 16 * OP_N;
  let j = i0;
  const end = i0 + n;
  if (v.pend) { outL[j] += v.next * gl; outR[j] += v.next * gr; j++; v.pend = false; }
  while (j < end) {
    a1 += d1; a2 += d2; a3 += d3; a4 += d4;
    const o1 = S[(p1 + (f1 + f2) * fb + OFFS) & M] * a1;
    f2 = f1; f1 = o1;
    const o2 = S[(p2 + o1 * m21 + OFFS) & M] * a2;
    const o3 = S[(p3 + o1 * m31 + o2 * m32 + OFFS) & M] * a3;
    const o4 = S[(p4 + o1 * m41 + o2 * m42 + o3 * m43 + OFFS) & M] * a4;
    p1 += i1; if (p1 >= OP_N) p1 -= OP_N;
    p2 += i2; if (p2 >= OP_N) p2 -= OP_N;
    p3 += i3; if (p3 >= OP_N) p3 -= OP_N;
    p4 += i4; if (p4 >= OP_N) p4 -= OP_N;
    let y = o1 * c1 + o2 * c2 + o3 * c3 + o4 * c4;
    if (crunch !== 0) {
      // the 9-bit DAC and its ladder step at the zero crossing
      const q = Math.round(y * 96) / 96 + (y < 0 ? -0.012 : y > 0 ? 0.004 : 0);
      y += (q - y) * crunch;
    }
    if (lpA < 0.999) { l1 += lpA * (y - l1); l2 += lpA * (l1 - l2); y = l2; }
    if (ks !== 0) { kill -= ks; if (kill <= 0) { kill = 0; v.on = false; break; } y *= kill; } else y *= kill;
    if (fade < 1) { fade += fadeStep; if (fade > 1) fade = 1; y *= fade; }
    if (h === 1) { outL[j] += y * gl; outR[j] += y * gr; j++; continue; }
    // half rate: the in-between sample first, then this one (held over if the span ends here)
    const mid = 0.5 * (prev + y);
    prev = y;
    outL[j] += mid * gl; outR[j] += mid * gr; j++;
    if (j < end) { outL[j] += y * gl; outR[j] += y * gr; j++; } else { v.next = y; v.pend = true; }
  }
  const inv = 1 / OP_N;
  v.ph[0] = p1 * inv; v.ph[1] = p2 * inv; v.ph[2] = p3 * inv; v.ph[3] = p4 * inv;
  v.amp[0] = a1; v.amp[1] = a2; v.amp[2] = a3; v.amp[3] = a4;
  v.f1 = f1; v.f2 = f2; v.kill = kill; v.lp1 = l1; v.lp2 = l2; v.fade = fade; v.prev = prev;
}

/** render one block; frame0 = absolute frame of outL[0] */
export function fmProcess(st, outL, outR, frame0) {
  outL.fill(0); if (outR !== outL) outR.fill(0);
  if (st.frame !== frame0) st.frame = frame0;
  runBlock(st, st.q, outL, outR, frame0, fmApply, renderSpan);
  // DC blocker
  const a = st.dcA;
  let xl = st.xL, xr = st.xR, yl = st.dcL, yr = st.dcR;
  for (let i = 0; i < outL.length; i++) {
    const il = outL[i], ir = outR[i];
    yl = il - xl + a * yl; xl = il; yr = ir - xr + a * yr; xr = ir;
    outL[i] = yl; outR[i] = yr;
  }
  if (Math.abs(yl) < 1e-18) yl = 0; if (Math.abs(yr) < 1e-18) yr = 0;
  st.xL = xl; st.xR = xr; st.dcL = yl; st.dcR = yr;
}
