/**
 * The break, synthesised as if somebody had played it: layered drum hits with variation, sympathetic snare wires, a small
 * room, bus compression and tape, then decimated to 15.6 kHz and cut to 8 bits, the way it would sit in a cartridge.
 * Two bars, 16 slices of an eighth note each, followed by clean one-shots for .hit(). Pure: Node tests import it.
 */
import { mulberry32 } from '../../../core/rng.js';
import { TAU, svf, mode, burst, scaleTo, fadeTail, peakOf, filterInPlace, runGen } from './bake-util.js';

export const SRC_RATE = 15600;
const SR = SRC_RATE * 2;                       // synthesis rate
export const HIT_KINDS = ['kick', 'snare', 'ghost', 'hat', 'open', 'ride', 'rim', 'tom', 'crash'];
const at = (s) => Math.round(s * SR);
const buf = (sec) => new Float32Array(at(sec));

export const KITS = {
  dusty: { swing: 0.575, room: 0.3, roomT: 0.34, drive: 1.9, comp: 0.7, lp: 6400, tilt: 0.65, kick: 'sub', hats: 1 },
  electro: { swing: 0.5, room: 0.07, roomT: 0.18, drive: 1.25, comp: 0.3, lp: 7400, tilt: 0.8, kick: 'clip', hats: 1 },
  drill: { swing: 0.53, room: 0.22, roomT: 0.28, drive: 2.6, comp: 0.75, lp: 7600, tilt: 1.3, kick: 'thud', hats: 1.5, clickTrim: 0.62 },
  gabbro: { swing: 0.54, room: 0.24, roomT: 0.55, drive: 2.9, comp: 0.5, lp: 7200, tilt: 0.9, kick: 'thud', hats: 1.45 },
  // electro's drums with a snapped, bit-crushed kick and a limping pattern
  broken: { swing: 0.54, room: 0.09, roomT: 0.2, drive: 1.5, comp: 0.35, lp: 7400, tilt: 0.8, kick: 'bit', hats: 1.1 },
};
export const KICKS = ['thud', 'sub', 'clip', 'bit'];

/** metallic source: six square waves at inharmonic ratios (the drum-machine hat trick) */
function metal(sr, out, base, amp, decay, hpHz, rng) {
  const R = [1, 1.342, 1.772, 2.156, 2.711, 3.503], ph = R.map(() => rng()), f = svf(sr, hpHz, 0.8), k = Math.exp(-1 / (decay * sr));
  let e = amp;
  for (let i = 0; i < out.length; i++) {
    let x = 0;
    for (let j = 0; j < 6; j++) { ph[j] += (base * R[j]) / sr; ph[j] -= Math.floor(ph[j]); x += ph[j] < 0.5 ? 1 : -1; }
    out[i] += f(x / 6).hp * e * Math.min(1, i / 16); e *= k;
  }
}

function sat(b, d) { const n = Math.tanh(d); for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i] * d) / n; return b; }

/**
 * The four kicks. Each is a body (its own character) plus a 4 ms click around 2..5 kHz about 11 dB under it, plus the
 * body driven hard and band-passed to 150..400 Hz so that it reads on small speakers.
 *   thud  short two-operator FM knock          sub   long, low, soft-fronted
 *   clip  squared off against the rails        bit   4 kHz, 4 bits, with a broken after-hit
 */
export function kick(type, rng, clickTrim = 1) {
  const j = () => 1 + (rng() - 0.5) * 0.04;
  const b = buf(type === 'sub' ? 0.7 : 0.42), n = b.length, tune = j();
  let ph = 0, pm = 0, hold = 0, held = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, attack = Math.min(1, i / 24);
    let y;
    if (type === 'sub') {
      ph += (TAU * (46 + 50 * Math.exp(-t / 0.032)) * tune) / SR;
      y = (Math.sin(ph) + 0.12 * Math.sin(2 * ph) * Math.exp(-t / 0.08)) * Math.exp(-t / 0.24);
    } else if (type === 'clip') {
      ph += (TAU * (54 + 135 * Math.exp(-t / 0.02)) * tune) / SR;
      y = Math.max(-1, Math.min(1, Math.sin(ph) * (1 + 3.4 * Math.exp(-t / 0.09)))) * Math.exp(-t / 0.13);
    } else if (type === 'bit') {
      const late = t > 0.046 ? t - 0.046 : -1;                            // the broken second strike
      ph += (TAU * (52 + 125 * Math.exp(-(late >= 0 ? late : t) / 0.016)) * tune) / SR;
      if (hold <= 0) {
        const env = Math.exp(-t / 0.085) * (t > 0.038 && t < 0.046 ? 0 : 1) + (late >= 0 ? 0.55 * Math.exp(-late / 0.06) : 0);
        held = Math.round(Math.sin(ph) * env * 7) / 7; hold += SR / 4200;
      }
      hold--;
      y = held;
    } else {
      const f = (57 + 105 * Math.exp(-t / 0.011)) * tune;
      ph += (TAU * f) / SR; pm += (TAU * f * 1.41) / SR;
      y = Math.sin(ph + Math.sin(pm) * 2.6 * Math.exp(-t / 0.01)) * Math.exp(-t / 0.062);
    }
    b[i] = y * attack;
  }
  scaleTo(b, 1);
  // harmonics for the chest: drive the body, keep 150..400 Hz of what comes out
  const hi = svf(SR, 150, 0.7), lo = svf(SR, 400, 0.7), drive = type === 'sub' ? 4 : 4.5, amt = type === 'sub' ? 0.65 : 0.42;
  for (let i = 0; i < n; i++) b[i] += lo(hi(Math.tanh(b[i] * drive)).hp).lp * amt;
  scaleTo(b, 1);
  const click = buf(0.012);
  burst(click, SR, rng, 0, { fc: type === 'sub' ? 2300 : type === 'clip' ? 4200 : type === 'bit' ? 2700 : 3300, q: 1.1, decay: 0.0017, attack: 0.0002 });
  scaleTo(click, (type === 'sub' ? 0.42 : type === 'clip' ? 0.44 : type === 'bit' ? 0.24 : 0.3) * clickTrim);
  for (let i = 0; i < click.length; i++) b[i] += click[i];
  return fadeTail(scaleTo(b, 1), at(0.04));
}

/** one drum of one kit */
export function drum(kit, kind, rng, kickType) {
  const j = () => 1 + (rng() - 0.5) * 0.05;
  if (kind === 'kick') return kick(kickType || (KITS[kit] || KITS.dusty).kick, rng, (KITS[kit] || KITS.dusty).clickTrim);
  if (kit === 'broken') kit = 'electro';
  if (kind === 'snare' || kind === 'ghost') {
    const g = kind === 'ghost';
    const b = buf(g ? 0.16 : 0.36);
    if (kit === 'gabbro') {
      // cracked slate
      mode(b, SR, 0, 412 * j(), g ? 0.35 : 0.9, 0.035); mode(b, SR, 0, 1117 * j(), g ? 0.3 : 0.6, 0.026);
      mode(b, SR, 0, 2214 * j(), 0.34, 0.017); mode(b, SR, 0, 196, g ? 0.2 : 0.55, 0.05);
      burst(b, SR, rng, 0, { fc: 3300, q: 0.8, amp: g ? 1.6 : 3.6, decay: g ? 0.018 : 0.055 });
      burst(b, SR, rng, at(0.011), { fc: 1800, q: 2, amp: g ? 0.1 : 0.7, decay: 0.012 });
    } else if (kit === 'electro') {
      mode(b, SR, 0, 205, g ? 0.25 : 0.6, 0.05, { sweepTo: 180, sweepT: 0.02 });
      const taps = g ? [0] : [0, 0.011, 0.022, 0.031];
      taps.forEach((t, i) => burst(b, SR, rng, at(t), { fc: 1500 * j(), q: 1.3, amp: g ? 1.4 : 3.2, decay: i === taps.length - 1 ? 0.075 : 0.006 }));
      burst(b, SR, rng, 0, { fc: 5200, q: 0.8, amp: g ? 0.5 : 1.6, decay: 0.05 });
    } else {
      const [lo, hi, bandFc, dec] = kit === 'drill' ? [232, 402, 4300, 0.062] : [187, 329, 2900, 0.085];
      mode(b, SR, 0, lo * j(), g ? 0.3 : 0.85, g ? 0.025 : 0.055, { sweepTo: lo * 0.9, sweepT: 0.03 });
      mode(b, SR, 0, hi * j(), g ? 0.2 : 0.5, g ? 0.02 : 0.04);
      burst(b, SR, rng, 0, { fc: bandFc * j(), q: 0.6, amp: g ? 1.8 : 3.8, decay: g ? 0.03 : dec });
      burst(b, SR, rng, at(0.002), { fc: 1500, q: 1, amp: g ? 0.7 : 1.7, decay: g ? 0.03 : dec * 1.3 });
      burst(b, SR, rng, 0, { fc: 6600, q: 0.9, amp: g ? 0.6 : 2, decay: 0.008 });
    }
    scaleTo(b, 1);
    return fadeTail(sat(b, g ? 1.2 : 1.9), at(0.02));
  }
  if (kind === 'hat' || kind === 'open') {
    const open = kind === 'open';
    const b = buf(open ? 0.45 : 0.11);
    if (kit === 'gabbro') {
      // stone ticks: a handful of short partials, tuned afresh for every stone, under grit (no one pitch to stick out)
      const spread = () => 0.72 + 0.6 * rng();
      for (const [hz, amp] of [[1890, 0.3], [2700, 0.3], [3500, 0.3], [4720, 0.3], [5900, 0.25]]) mode(b, SR, 0, hz * spread(), amp, open ? 0.028 + 0.03 * rng() : 0.008 + 0.01 * rng());
      burst(b, SR, rng, 0, { fc: 3800 * spread(), q: 0.7, amp: 3.2, decay: open ? 0.11 : 0.022 });
      burst(b, SR, rng, 0, { fc: 6400, q: 0.8, amp: 2, decay: open ? 0.08 : 0.016 });
    } else {
      const d = open ? (kit === 'electro' ? 0.11 : 0.16) : kit === 'electro' ? 0.022 : 0.038;
      metal(SR, b, 410 * j(), 1.3, d, 5200, rng);
      burst(b, SR, rng, 0, { fc: kit === 'dusty' ? 5600 : 6600, q: 0.9, amp: 0.9, decay: d * 0.9 });
    }
    return fadeTail(scaleTo(b, 1), at(0.02));
  }
  if (kind === 'ride') {
    const b = buf(0.7);
    const base = kit === 'gabbro' ? 640 : 438;
    [[1, 0.35, 0.3], [1.483, 0.5, 0.24], [2.147, 0.4, 0.2], [2.935, 0.55, 0.16], [4.21, 0.3, 0.14], [6.34, 0.3, 0.1]]
      .forEach(([r, a, d]) => mode(b, SR, 0, base * r * j(), a * 0.55, d, { phase: rng() * TAU }));
    metal(SR, b, 520, 0.8, 0.16, 4200, rng);
    burst(b, SR, rng, 0, { fc: 4800, q: 0.7, amp: 0.9, decay: 0.13 });          // the wash under the ping
    burst(b, SR, rng, 0, { fc: 5200, q: 1.4, amp: 0.8, decay: 0.008 });
    return fadeTail(scaleTo(b, 1), at(0.15));
  }
  if (kind === 'rim') {
    const b = buf(0.09);
    mode(b, SR, 0, 1710 * j(), 1, 0.008); mode(b, SR, 0, 496 * j(), 0.7, 0.014);
    burst(b, SR, rng, 0, { fc: 2500, q: 2, amp: 0.8, decay: 0.004 });
    return fadeTail(scaleTo(b, 1), at(0.01));
  }
  if (kind === 'tom') {
    const b = buf(0.4);
    mode(b, SR, 0, 168 * j(), 1, 0.11, { sweepTo: 104, sweepT: 0.06 });
    if (kit === 'gabbro') { mode(b, SR, 0, 391, 0.45, 0.04); mode(b, SR, 0, 902, 0.2, 0.02); }
    burst(b, SR, rng, 0, { fc: 1300, q: 0.9, amp: 0.45, decay: 0.012 });
    return fadeTail(sat(scaleTo(b, 1), 1.6), at(0.04));
  }
  // crash
  const b = buf(1.4);
  metal(SR, b, 317, 1.2, 0.45, 3400, rng);
  burst(b, SR, rng, 0, { fc: 4600, q: 0.6, amp: 1.2, decay: 0.38, attack: 0.002, len: 1.4 });
  return fadeTail(scaleTo(b, 1), at(0.4));
}

/** written two-bar patterns: [step (0..31, sixteenths), drum, velocity] */
export const PATTERNS = {
  dusty: [
    [0, 'kick', 1], [3, 'kick', 0.45], [10, 'kick', 0.85], [4, 'snare', 0.95], [12, 'snare', 0.9], [7, 'ghost', 0.34], [9, 'ghost', 0.26], [15, 'ghost', 0.4],
    [16, 'kick', 0.95], [18, 'kick', 0.6], [26, 'kick', 0.85], [27, 'kick', 0.55], [20, 'snare', 0.95], [28, 'snare', 0.9], [23, 'ghost', 0.3], [25, 'ghost', 0.36], [30, 'ghost', 0.3], [31, 'ghost', 0.55],
    [0, 'hat', 0.6], [2, 'hat', 0.34], [4, 'hat', 0.55], [6, 'hat', 0.3], [8, 'hat', 0.55], [10, 'hat', 0.36], [11, 'hat', 0.2], [12, 'hat', 0.5], [14, 'open', 0.42],
    [16, 'hat', 0.6], [18, 'hat', 0.34], [20, 'hat', 0.55], [22, 'hat', 0.3], [23, 'hat', 0.18], [24, 'hat', 0.55], [26, 'hat', 0.36], [28, 'hat', 0.5], [30, 'open', 0.36],
  ],
  electro: [
    [0, 'kick', 1], [6, 'kick', 0.62], [10, 'kick', 0.82], [16, 'kick', 1], [19, 'kick', 0.55], [22, 'kick', 0.8],
    [4, 'snare', 0.9], [12, 'snare', 0.85], [20, 'snare', 0.9], [28, 'snare', 0.85], [9, 'rim', 0.5], [25, 'rim', 0.55], [27, 'rim', 0.3],
    [2, 'hat', 0.6], [6, 'hat', 0.5], [8, 'hat', 0.2], [10, 'hat', 0.55], [14, 'open', 0.45], [18, 'hat', 0.6], [21, 'hat', 0.25], [22, 'hat', 0.5], [26, 'hat', 0.55], [30, 'open', 0.5], [31, 'hat', 0.3],
  ],
  drill: [
    [0, 'kick', 1], [2, 'kick', 0.7], [10, 'kick', 0.95], [11, 'kick', 0.75], [4, 'snare', 1], [7, 'ghost', 0.55], [9, 'ghost', 0.45], [12, 'snare', 0.95], [15, 'ghost', 0.55],
    [16, 'kick', 0.95], [18, 'kick', 0.8], [26, 'kick', 1], [20, 'snare', 1], [23, 'ghost', 0.55], [25, 'ghost', 0.4], [29, 'ghost', 0.5], [30, 'snare', 0.9], [28, 'ghost', 0.3], [26, 'crash', 0.45],
    [0, 'ride', 0.55], [2, 'ride', 0.42], [4, 'ride', 0.5], [6, 'ride', 0.4], [8, 'ride', 0.55], [10, 'ride', 0.4], [12, 'ride', 0.5], [14, 'ride', 0.45],
    [16, 'ride', 0.55], [18, 'ride', 0.42], [20, 'ride', 0.5], [22, 'ride', 0.4], [24, 'ride', 0.55], [28, 'ride', 0.45], [30, 'ride', 0.5], [5, 'hat', 0.3], [13, 'hat', 0.28], [21, 'hat', 0.34], [1, 'hat', 0.2], [3, 'hat', 0.36], [6, 'hat', 0.3], [8, 'hat', 0.26], [14, 'hat', 0.3],
    [17, 'hat', 0.2], [19, 'hat', 0.36], [22, 'hat', 0.3], [24, 'hat', 0.26], [27, 'hat', 0.4], [31, 'open', 0.4],
    // drags and chatter between the written hits
    [3.5, 'ghost', 0.3], [6, 'ghost', 0.4], [6.5, 'ghost', 0.48], [11.5, 'ghost', 0.34], [13, 'ghost', 0.42], [14, 'ghost', 0.3], [14.5, 'ghost', 0.44],
    [17, 'ghost', 0.32], [19, 'ghost', 0.46], [21.5, 'ghost', 0.36], [22.5, 'ghost', 0.3], [27, 'ghost', 0.42], [31, 'ghost', 0.5], [31.5, 'ghost', 0.62],
    [7, 'hat', 0.42], [7.5, 'hat', 0.3], [11, 'hat', 0.3], [15, 'hat', 0.44], [15.5, 'hat', 0.34], [23, 'hat', 0.4], [23.5, 'hat', 0.3], [29, 'hat', 0.42],
  ],
  gabbro: [
    [0, 'kick', 1], [3, 'kick', 0.72], [10, 'kick', 0.9], [16, 'kick', 1], [19, 'kick', 0.7], [24, 'kick', 0.6], [27, 'kick', 0.8],
    [4, 'snare', 1], [12, 'snare', 0.92], [20, 'snare', 1], [28, 'snare', 0.92], [7, 'ghost', 0.4], [14, 'ghost', 0.32], [15, 'ghost', 0.45], [23, 'ghost', 0.42],
    [0, 'hat', 0.55], [2, 'hat', 0.35], [5, 'hat', 0.25], [6, 'hat', 0.45], [8, 'hat', 0.5], [11, 'hat', 0.3], [12, 'hat', 0.35], [14, 'open', 0.3],
    [16, 'hat', 0.55], [18, 'hat', 0.35], [21, 'hat', 0.28], [22, 'hat', 0.45], [24, 'hat', 0.5], [26, 'hat', 0.35], [29, 'tom', 0.6], [30, 'tom', 0.7], [31, 'tom', 0.85],
    [1, 'ghost', 0.3], [2.5, 'ghost', 0.26], [6, 'ghost', 0.34], [9, 'ghost', 0.4], [11, 'ghost', 0.3], [13.5, 'ghost', 0.28],
    [17, 'ghost', 0.34], [18, 'ghost', 0.26], [22, 'ghost', 0.3], [25, 'ghost', 0.42], [26, 'ghost', 0.3], [30.5, 'ghost', 0.4],
    [1, 'hat', 0.26], [3, 'hat', 0.4], [4, 'hat', 0.3], [7, 'hat', 0.36], [9, 'hat', 0.3], [10, 'hat', 0.42], [13, 'hat', 0.28], [15, 'hat', 0.4],
    [17, 'hat', 0.28], [19, 'hat', 0.4], [20, 'hat', 0.3], [23, 'hat', 0.36], [25, 'hat', 0.3], [27, 'hat', 0.42], [28, 'hat', 0.3], [31.5, 'hat', 0.4],
  ],
};
PATTERNS.broken = [
  [0, 'kick', 1], [7, 'kick', 0.6], [10, 'kick', 0.85], [16, 'kick', 0.95], [17.5, 'kick', 0.45], [23, 'kick', 0.7], [26, 'kick', 0.8],
  [4, 'snare', 0.9], [12, 'snare', 0.85], [20, 'snare', 0.9], [29, 'snare', 0.85], [9, 'rim', 0.5], [15, 'rim', 0.3], [25, 'rim', 0.55], [27, 'rim', 0.3],
  [2, 'hat', 0.6], [3.5, 'hat', 0.25], [6, 'hat', 0.5], [8, 'hat', 0.2], [10, 'hat', 0.55], [11, 'ghost', 0.3], [14, 'open', 0.45], [18, 'hat', 0.6], [21, 'hat', 0.25], [22, 'hat', 0.5], [26, 'hat', 0.55], [30, 'open', 0.5], [31, 'hat', 0.3], [31.5, 'hat', 0.2],
];

/** half-band decimation of a drum from the synthesis rate to the cartridge rate */
function decimate(x) {
  const m = x.length >> 1, out = new Float32Array(m), n = x.length;
  for (let i = 0; i < m; i++) {
    const c = i * 2;
    out[i] = (16 * x[c] + 9 * ((c > 0 ? x[c - 1] : 0) + (c + 1 < n ? x[c + 1] : 0)) - ((c > 2 ? x[c - 3] : 0) + (c + 3 < n ? x[c + 3] : 0))) / 32;
  }
  return out;
}

/** small room at SRC_RATE: four damped combs and two all-passes; wrap = the input is a loop (tails fold round) */
function room(x, T, wrap) {
  const n = x.length, wet = new Float32Array(n), sr = SRC_RATE;
  const pre = wrap ? Math.min(n, Math.round(T * sr)) : 0;
  for (const s of [0.0113, 0.0167, 0.0213, 0.0279]) {
    const d = Math.round(s * sr), line = new Float32Array(d), g = Math.pow(10, (-3 * d) / (sr * T));
    let p = 0, lp = 0;
    for (let i = -pre; i < n; i++) {
      const y = line[p]; lp += 0.6 * (y - lp); line[p] = x[i < 0 ? i + n : i] + lp * g; if (++p === d) p = 0;
      if (i >= 0) wet[i] += y * 0.25;
    }
  }
  for (const s of [0.0051, 0.0017]) {
    const d = Math.round(s * sr), line = new Float32Array(d);
    let p = 0;
    for (let i = 0; i < n; i++) { const y = line[p], v = wet[i] + y * 0.6; line[p] = v; wet[i] = y - v * 0.6; if (++p === d) p = 0; }
  }
  return wet;
}

/** a few all-passes: same spectrum, scrambled phase (the side signal of the cymbals) */
function scatter(x, wrap) {
  const n = x.length, y = Float32Array.from(x);
  for (const s of [0.0019, 0.0047, 0.0089]) {
    const d = Math.round(s * SRC_RATE), line = new Float32Array(d);
    let p = 0;
    for (let i = wrap ? -Math.min(n, 800) : 0; i < n; i++) {
      const j = i < 0 ? i + n : i, z = line[p], v = (i < 0 ? x[j] : y[j]) + z * 0.55;
      line[p] = v; if (++p === d) p = 0;
      if (i >= 0) y[j] = z - v * 0.55;
    }
  }
  filterInPlace(y, SRC_RATE, 2300, 0.7, 'hp');
  return y;
}

const SIDE = 1.2;                                // cymbals' side signal against their share of the loop
const SIDE_HIT = 0.36;                           // a one-shot cymbal is all cymbal: far less, or it turns inside out
/** how much clean 7..14 kHz sizzle each drum throws: [level, decay s, stereo] */
const TOP = { kick: [0.1, 0.004, 0], snare: [0.55, 0.06, 0], ghost: [0.22, 0.03, 0], hat: [0.6, 0.03, 1], open: [0.6, 0.14, 1], ride: [0.34, 0.2, 1], rim: [0.3, 0.012, 1], tom: [0.12, 0.02, 0], crash: [0.6, 0.45, 1] };

/**
 * The top layer is kept apart from the cartridge: noise at twice the rate, driven and high-passed, one stream per side.
 * `l` and `r` are at SR (two samples for every cartridge sample); i0 is in SR samples; wrap = the buffers are a loop.
 */
function sizzle(l, r, i0, kind, level, rng, wrap) {
  const T = TOP[kind];
  if (!T) return;
  const [amp, decay, wide] = T, n = l.length, len = Math.min(n, Math.ceil(decay * 4 * SR)), k = Math.exp(-1 / (decay * SR));
  let e = amp * level * 1.45, x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < len; i++) {
    let j = i0 + i;
    if (wrap) { while (j >= n) j -= n; while (j < 0) j += n; } else if (j >= n) break;
    // driven noise through two first-order high-passes (about 7 kHz)
    // the two sides share most of their noise: wide, not hollow
    const a = Math.max(-1, Math.min(1, (rng() * 2 - 1) * 2.2)), b = wide ? 0.78 * a + 0.62 * Math.max(-1, Math.min(1, (rng() * 2 - 1) * 2.2)) : a;
    const env = e * (i < 8 ? i / 8 : 1);
    y1 = 0.42 * (y1 + a - x1); x1 = a; y2 = 0.42 * (y2 + b - x2); x2 = b;
    l[j] += y1 * env; r[j] += y2 * env;
    e *= k;
  }
}

/** tape and DAC at SRC_RATE: compression, saturation, band limit, 8 bits */
function toCartridge(x, k, { loop, gain = 1 }) {
  const n = x.length, sr = SRC_RATE;
  // bus compressor (peak follower, gain updated every 8 samples), run round the loop once first so it starts settled
  if (k.comp > 0) {
    const atk = 1 - Math.exp(-1 / (0.004 * sr)), rel = 1 - Math.exp(-1 / (0.09 * sr)), ex = -k.comp * 0.55;
    let env = 0, g = 1, dg = 0;
    for (let i = loop ? -Math.min(n, sr >> 1) : 0; i < n; i++) {
      const j = i < 0 ? i + n : i, a = Math.abs(x[j]);
      env += (a - env) * (a > env ? atk : rel);
      if ((i & 7) === 0) dg = (Math.pow(Math.max(0.07, env) / 0.07, ex) - g) / 8;
      g += dg;
      if (i >= 0) x[j] *= g;
    }
  }
  // presence: lift what sits above a kilohertz before the tape, so the wires and cymbals are not buried by the kick
  if (k.tilt) {
    const a = 1 - Math.exp(-2 * Math.PI * 1100 / sr);
    let lp = 0;
    if (loop) for (let i = n - 400; i < n; i++) lp += a * (x[i] - lp);
    for (let i = 0; i < n; i++) { lp += a * (x[i] - lp); x[i] += (x[i] - lp) * k.tilt; }
  }
  scaleTo(x, 1);
  const bias = 0.08, d = k.drive, z = Math.tanh(d * bias), norm = Math.tanh(d);
  const N = 1024, curve = new Float32Array(N + 2);
  for (let i = 0; i <= N + 1; i++) curve[i] = (Math.tanh(d * ((i / N) * 2 - 1 + bias)) - z) / norm;
  for (let i = 0; i < n; i++) {
    const u = (Math.max(-1, Math.min(1, x[i])) + 1) * (N / 2), j = u | 0;
    x[i] = curve[j] + (curve[j + 1] - curve[j]) * (u - j);
  }
  // a loop's filters are primed on its own tail so that the seam does not tick
  const tail = loop ? x.slice(n - 800) : null;
  for (const [fc, q, type] of [[48, 0.7, 'hp'], [Math.min(k.lp, sr * 0.47), 0.8, 'lp']]) {
    const state = [0, 0];
    if (loop) filterInPlace(tail, sr, fc, q, type, 0, state);
    filterInPlace(x, sr, fc, q, type, 0, state);
  }
  const pk = 0.96 / Math.max(0.3, peakOf(x));
  for (let i = 0; i < n; i++) x[i] = Math.round(Math.max(-1, Math.min(1, x[i] * pk)) * 127) / 127 * gain;
  return x;
}

/**
 * Bake a kit at a tempo. Returns {data, srcRate, loopLen, barSec, slices: 16, hits: {kind: [off, len]}, events}.
 */
export const bakeBreak = (opts) => runGen(bakeBreakGen(opts));
/** the same bake as a generator that yields between drums, for warming up over several frames */
export function* bakeBreakGen({ seed = 1, bpm = 90, kit = 'dusty', kick: kickOpt } = {}) {
  const k = KITS[kit] || KITS.dusty, name = KITS[kit] ? kit : 'dusty';
  const kickType = KICKS.includes(kickOpt) ? kickOpt : k.kick;
  const rng = mulberry32((seed * 2654435761 + name.length * 977) >>> 0);
  bpm = Math.max(40, Math.min(240, bpm || 90));
  const step = 60 / bpm / 4, sr = SRC_RATE;
  const n = Math.round(32 * step * sr / 16) * 16;                 // divisible into 16 slices
  const mix = new Float32Array(n), roomIn = new Float32Array(n), cym = new Float32Array(n);
  const topL = new Float32Array(n * 2), topR = new Float32Array(n * 2), topRng = mulberry32((seed * 40503 + 9) >>> 0);
  const WIDE = { hat: 1, open: 1, ride: 1, crash: 1, rim: 0.5 };

  const variants = {};
  const voice = (kind) => {
    const list = variants[kind] || (variants[kind] = []);
    const want = kind === 'hat' ? 4 : kind === 'snare' || kind === 'ghost' || kind === 'kick' ? 2 : 1;
    if (list.length < want) { list.push(decimate(drum(name, kind, rng, kickType))); return list[list.length - 1]; }
    return list[(rng() * list.length) | 0];
  };
  const add = (src, i0, g, send, rate, wide = 0) => {
    for (let i = 0; i * rate < src.length - 1; i++) {
      const p = i * rate, q = p | 0, x = (src[q] + (src[q + 1] - src[q]) * (p - q)) * g;
      let j = i0 + i; while (j >= n) j -= n; while (j < 0) j += n;
      mix[j] += x; roomIn[j] += x * send;
      if (wide) cym[j] += x * wide;
    }
  };
  const LEVEL = { kick: 0.64, snare: 1, ghost: 0.76, hat: 0.85, open: 0.72, ride: 0.55, rim: 0.65, tom: 0.66, crash: 0.55 };
  const SEND = { kick: 0.25, snare: 1, ghost: 0.9, hat: 0.3, open: 0.4, ride: 0.3, rim: 0.7, tom: 0.8, crash: 0.5 };
  const events = [];
  for (const [s, kind, vel] of PATTERNS[name]) {
    // a player: a shade early or late, but never ahead of a slice boundary on the even steps
    const odd = s & 1;
    const swing = odd ? (k.swing - 0.5) * 2 * step : 0;
    const late = kind === 'snare' ? 0.003 : 0;
    const jitter = s === 0 ? 0 : odd ? (rng() - 0.5) * 0.009 : rng() * 0.0035;
    const t = s * step + swing + jitter + late;
    const v = Math.min(1, vel * (0.9 + rng() * 0.2));
    events.push({ t, kind, v });
    yield;
    const g = LEVEL[kind] * Math.pow(v, 1.35) * (kind === 'hat' || kind === 'ghost' ? k.hats : 1);
    const hit = voice(kind);
    yield;
    add(hit, Math.round(t * sr), g, SEND[kind], 1 + (rng() - 0.5) * 0.02 - (1 - v) * 0.02, WIDE[kind] || 0);
    sizzle(topL, topR, Math.round(t * SR), kind, g, topRng, true);
    // the snare wires answer the kick
    if (kind === 'kick' && name !== 'electro') burst(mix, sr, rng, Math.round((t + 0.004) * sr), { fc: 3600, q: 0.8, amp: 0.05 * v, decay: 0.035 });
  }
  yield;
  const wet = room(roomIn, k.roomT, true);
  for (let i = 0; i < n; i++) mix[i] += wet[i] * k.room * 2.2;
  yield;
  // the cymbals' share of the loop's peak, before the cartridge rescales it
  const before = peakOf(mix);
  const loop = toCartridge(mix, k, { loop: true });
  yield;
  const loopSide = scatter(cym, true);
  for (let i = 0; i < n; i++) loopSide[i] *= (SIDE * 0.96) / before;

  // clean one-shots for .hit()
  const shots = [], sides = [], tops = [];
  for (const kind of HIT_KINDS) {
    yield;
    const d = variants[kind] ? variants[kind][0] : decimate(drum(name, kind, rng, kickType));
    const b = new Float32Array(d.length + Math.round(0.12 * sr));
    b.set(d);
    const w = room(b, k.roomT, false);
    for (let i = 0; i < b.length; i++) b[i] += w[i] * k.room * 1.4 * (SEND[kind] || 0.5);
    fadeTail(b, Math.round(0.05 * sr));
    yield;
    const level = 0.55 + 0.45 * Math.min(1, LEVEL[kind] / 0.8);
    const side = WIDE[kind] ? scatter(b, false) : new Float32Array(b.length);
    if (WIDE[kind]) { const s = (SIDE_HIT * WIDE[kind] * level * 0.96) / peakOf(b); for (let i = 0; i < side.length; i++) side[i] *= s; }
    sides.push(side);
    shots.push(toCartridge(b, { ...k, comp: k.comp * 0.4 }, { loop: false, gain: level }));
    const tl = new Float32Array(b.length * 2), tr = new Float32Array(b.length * 2);
    sizzle(tl, tr, 0, kind, level, topRng, false);
    tops.push([tl, tr]);
  }
  yield;
  const total = loop.length + shots.reduce((a, s) => a + s.length, 0) + 2;
  const data = new Float32Array(total);
  const side = new Float32Array(total), top = [new Float32Array(total * 2), new Float32Array(total * 2)];
  data.set(loop, 0); side.set(loopSide, 0); top[0].set(topL, 0); top[1].set(topR, 0);
  const hits = {};
  let off = loop.length;
  HIT_KINDS.forEach((kind, i) => {
    data.set(shots[i], off); side.set(sides[i], off); top[0].set(tops[i][0], off * 2); top[1].set(tops[i][1], off * 2);
    hits[kind] = [off, shots[i].length]; off += shots[i].length;
  });
  return { data, side, topL: top[0], topR: top[1], srcRate: SRC_RATE, loopLen: loop.length, barSec: (loop.length / SRC_RATE) / 2, slices: 16, hits, events, kit: name, kick: kickType, bpm };
}

/**
 * Times of a retrig roll: n strikes, the first gap = beat / div, each gap `curve` times the one before (< 1 accelerates),
 * pitch rising by `pitch` semitones over the whole roll. Returns [{t (offset s), gap, semis}].
 */
export function retrigPlan(beat, { n = 8, div = 4, curve = 1, pitch = 0 } = {}) {
  n = Math.max(1, Math.min(160, n | 0));
  let gap = beat / Math.max(0.25, div), t = 0;
  const c = Math.max(0.5, Math.min(1.5, curve || 1)), out = [];
  for (let i = 0; i < n; i++) {
    const g = Math.max(0.0025, gap);
    out.push({ t, gap: g, semis: n > 1 ? (pitch * i) / (n - 1) : 0 });
    t += g; gap *= c;
  }
  return out;
}
