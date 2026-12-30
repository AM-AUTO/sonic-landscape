/**
 * The rack: a small modular synth, computed one sample at a time so any output can go to any input, loops included.
 * Signals: control 0..1 or -1..1, gates 0 or their strength, pitch in octaves above A2 (110 Hz).
 * Runs as an AudioWorklet in the page and as a plain class in node (tools/desk/check.mjs).
 */
const K = (id, name, min, max, def, exp = false) => ({ id, name, min, max, def, exp });
export const TYPES = {
  land: { ins: [], outs: ['height', 'slope', 'speed', 'spin', 'contour', 'knock', 'air', 'ground', 'gulf'], knobs: [K('ratio', 'Spin ratio', 1, 64, 8, true), K('lag', 'Lag', 0.005, 2, 0.03, true)] },
  clock: { ins: ['rate', 'reset'], outs: ['beat', 'x4', 'by 3', 'by 5'], knobs: [K('bpm', 'Tempo', 20, 220, 80), K('limp', 'Limp', 0, 0.7, 0)] },
  turing: { ins: ['clock', 'change'], outs: ['cv', 'gate'], knobs: [K('change', 'Change', 0, 1, 0.1), K('length', 'Length', 2, 16, 8), K('gates', 'Gates', 0, 1, 0.5)] },
  quant: { ins: ['in', 'shift', 'trig'], outs: ['pitch', 'moved'], knobs: [K('range', 'Range', 0, 4, 1), K('base', 'Octave', -3, 3, 0), K('scale', 'Scale', 0, 4, 1), K('glide', 'Glide', 0.001, 0.6, 0.001, true)] },
  noise: { ins: ['trig', 'dust'], outs: ['white', 'dust', 'drift', 'step'], knobs: [K('dust', 'Dust', 0.2, 400, 8, true), K('drift', 'Drift', 0.02, 8, 0.2, true)] },
  lfo: { ins: ['rate'], outs: ['sine', 'ramp', 'square'], knobs: [K('rate', 'Rate', 0.01, 40, 0.2, true)] },
  env: { ins: ['gate', 'fall'], outs: ['out', 'end'], knobs: [K('rise', 'Rise', 0.001, 8, 0.005, true), K('fall', 'Fall', 0.005, 12, 0.4, true)] },
  burst: { ins: ['trig', 'bend'], outs: ['out'], knobs: [K('count', 'Count', 1, 24, 6), K('gap', 'Gap', 0.01, 0.4, 0.09, true), K('bend', 'Bend', 0.6, 1.4, 0.86), K('chance', 'Chance', 0, 1, 1)] },
  osc: { ins: ['pitch', 'fm', 'index', 'fold'], outs: ['out', 'mod'], knobs: [K('tune', 'Tune', -3, 3, 0), K('ratio', 'Ratio', 0.25, 8, 1.5, true), K('index', 'Index', 0, 1, 0.1), K('fold', 'Fold', 0, 1, 0.1)] },
  swarm: { ins: ['pitch', 'spread', 'shape'], outs: ['out', 'sub'], knobs: [K('tune', 'Tune', -3, 3, 0), K('spread', 'Spread', 0, 1, 0.12), K('fifth', 'Fifth', 0, 1, 0.4), K('shape', 'Shape', 0, 1, 0.6)] },
  lpg: { ins: ['in', 'ping', 'cv'], outs: ['out'], knobs: [K('open', 'Open', 0, 1, 0), K('decay', 'Decay', 0.02, 4, 0.35, true)] },
  filter: { ins: ['in', 'cutoff', 'pitch'], outs: ['low', 'band'], knobs: [K('cutoff', 'Cutoff', 30, 12000, 600, true), K('res', 'Resonance', 0, 1.1, 0.3), K('drive', 'Drive', 0.3, 12, 1, true)] },
  reson: { ins: ['in', 'pitch', 'decay'], outs: ['out'], knobs: [K('tune', 'Tune', -3, 3, 0), K('decay', 'Decay', 0.05, 12, 1.5, true), K('damp', 'Damp', 0, 1, 0.3), K('fifth', 'Fifth', 0, 1, 0.5)] },
  ring: { ins: ['a', 'b'], outs: ['out'], knobs: [K('offset', 'Offset', 0, 1, 0)] },
  kick: { ins: ['trig', 'pitch'], outs: ['out'], knobs: [K('tune', 'Tune', 28, 160, 48, true), K('sweep', 'Sweep', 0, 1, 0.5), K('decay', 'Decay', 0.03, 2, 0.25, true), K('grit', 'Grit', 0, 1, 0.3)] },
  snap: { ins: ['trig', 'tone'], outs: ['out'], knobs: [K('tone', 'Tone', 200, 9000, 2200, true), K('decay', 'Decay', 0.005, 1, 0.07, true), K('metal', 'Metal', 0, 1, 0.2)] },
  crush: { ins: ['in', 'depth'], outs: ['out'], knobs: [K('bits', 'Bits', 1, 12, 8), K('rate', 'Rate', 400, 44100, 13000, true)] },
  tape: { ins: ['in', 'time', 'hold'], outs: ['out'], knobs: [K('time', 'Time', 0.01, 2, 0.47, true), K('back', 'Feedback', 0, 1.05, 0.45), K('wear', 'Wear', 0, 1, 0.3), K('wet', 'Wet', 0, 1, 0.5)] },
  grain: { ins: ['in', 'place', 'pitch', 'hold', 'rate'], outs: ['left', 'right'], knobs: [K('size', 'Size', 0.008, 0.8, 0.12, true), K('rate', 'Rate', 1, 90, 18, true), K('back', 'Look back', 0.02, 3.5, 0.6, true), K('scatter', 'Scatter', 0, 1, 0.3)] },
  mix: { ins: ['1', '2', '3', '4', '5', '6', '7', '8'], outs: ['return'], knobs: [...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => K('l' + n, 'Level ' + n, 0, 1.5, 0.7)), K('space', 'Space', 0, 1, 0.25), K('size', 'Decay', 0.3, 14, 3, true), K('drive', 'Drive', 0.5, 8, 1, true)] },
};
export const RACK = [['land', 'land', 'The land'], ['clock', 'clock', 'Clock'], ['turA', 'turing', 'Shift register A'], ['turB', 'turing', 'Shift register B'], ['quA', 'quant', 'Quantiser A'], ['quB', 'quant', 'Quantiser B'],
  ['noise', 'noise', 'Noise and chance'], ['lfo', 'lfo', 'Slow wave'], ['envA', 'env', 'Envelope A'], ['envB', 'env', 'Envelope B'], ['burst', 'burst', 'Burst'], ['oscA', 'osc', 'Complex oscillator'], ['oscB', 'osc', 'Second oscillator'], ['swarm', 'swarm', 'Swarm'],
  ['lpgA', 'lpg', 'Low-pass gate A'], ['lpgB', 'lpg', 'Low-pass gate B'], ['filt', 'filter', 'Ladder filter A'], ['filtB', 'filter', 'Ladder filter B'], ['reson', 'reson', 'Resonator'], ['ring', 'ring', 'Ring and VCA'], ['ringB', 'ring', 'Second VCA'], ['kick', 'kick', 'Kick'], ['snap', 'snap', 'Snap'],
  ['crush', 'crush', '16-bit crush'], ['tape', 'tape', 'Worn tape'], ['grain', 'grain', 'Grains'], ['mix', 'mix', 'Mixer and space']].map(([id, type, name]) => ({ id, type, name }));
export const SCALES = [['A and E', [1, 3 / 2]], ['Cold', [1, 9 / 8, 4 / 3, 3 / 2, 7 / 4]], ['Warm', [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3]], ['Pipe, all notes', [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 7 / 4]], ['Free', null]].map(([name, r]) => ({ name, r: r && r.map(Math.log2) }));
export const PANS = [0, -0.35, 0.35, -0.75, 0.75, 0, -0.55, 0.55];
export const defaults = () => Object.fromEntries(RACK.flatMap((m) => TYPES[m.type].knobs.map((k) => [`${m.id}.${k.id}`, k.def])));

const TAU = Math.PI * 2, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const tanh = (x) => (x < -3 ? -1 : x > 3 ? 1 : x * (27 + x * x) / (27 + 9 * x * x));
const wrap = (p) => p - Math.floor(p);
const blep = (p, d) => (p < d ? ((p /= d), p + p - p * p - 1) : p > 1 - d ? ((p = (p - 1) / d), p * p + p + p + 1) : 0);
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const rise = () => { let was = 0; return (v) => { const r = v > 0.02 && was <= 0.02; was = v; return r; }; };

/** Each maker returns tick(i, k, o, c): inputs, knobs, outputs, which inputs are patched. */
const MAKE = {
  land(sr, R) {
    const s = new Float64Array(5); let ph = 0;
    return (i, k, o) => {
      const L = R.land, a = 1 - Math.exp(-1 / (sr * k[1]));
      s[0] += a * (L.height - s[0]); s[1] += a * (L.slope - s[1]); s[2] += a * (L.speed - s[2]); s[3] += a * (L.ground - s[3]); s[4] += a * (L.gulf - s[4]);
      ph = wrap(ph + s[2] * 8.7 * k[0] / sr);
      o[0] = s[0]; o[1] = s[1]; o[2] = s[2]; o[3] = Math.sin(TAU * ph) * Math.min(1, s[2] * 12);
      o[4] = R.gates.contour > 0 ? (R.gates.contour--, R.vel.contour) : 0; o[5] = R.gates.knock > 0 ? (R.gates.knock--, R.vel.knock) : 0;
      o[6] = L.air; o[7] = s[3]; o[8] = s[4];
    };
  },
  clock(sr, R) {
    let ph = 0, n = 0, g = 0; const rs = rise();
    return (i, k, o) => {
      if (rs(i[1])) { ph = 0; n = 0; g = 0; } if (R.sync) { R.sync = false; ph = 0.99999; n = 959; }
      const f = k[0] / 60 * 4 * Math.pow(2, i[0] * 2), len = n % 2 ? 1 - k[1] : 1 + k[1];
      ph += f / sr / len; if (ph >= 1) { ph -= 1; n = (n + 1) % 960; g = Math.floor(sr * 0.012); }
      const on = g > 0 ? (g--, 1) : 0;
      o[0] = on && n % 4 === 0 ? 1 : 0; o[1] = on ? (n % 4 === 0 ? 1 : 0.7) : 0; o[2] = on && n % 3 === 0 ? 1 : 0; o[3] = on && n % 5 === 0 ? 1 : 0;
    };
  },
  turing(sr) {
    const reg = Array.from({ length: 16 }, rnd); let p = 0, g = 0, v = 0; const ck = rise();
    return (i, k, o) => {
      if (ck(i[0])) { const L = Math.round(k[1]); p = (p + 1) % L; if (rnd() < k[0] + i[1]) reg[p] = rnd(); v = reg[p]; g = wrap(v * 7.13) < k[2] ? Math.floor(sr * 0.02) : 0; }
      o[0] = v; o[1] = g > 0 ? (g--, 0.5 + v * 0.5) : 0;
    };
  },
  quant(sr) {
    let held = 0, out = 0, last = 9, g = 0, n = 0; const tr = rise();
    return (i, k, o, c) => {
      const hit = c[2] ? tr(i[2]) : (n++ & 63) === 0;
      if (hit) {
        const raw = i[0] * k[0], S = SCALES[Math.round(k[2])].r; let q = raw;
        if (S) { const oct = Math.floor(raw), f = raw - oct; let b = 9, bv = 0; for (const r of [...S, 1]) if (Math.abs(r - f) < b) { b = Math.abs(r - f); bv = r; } q = oct + bv; }
        held = q; if (held !== last) { last = held; g = Math.floor(sr * 0.015); }
      }
      out += (held + Math.round(k[1]) + i[1] - out) * (1 - Math.exp(-1 / (sr * k[3])));
      o[0] = out; o[1] = g > 0 ? (g--, 1) : 0;
    };
  },
  noise(sr) {
    let d = 0, a = 0, b = 0, t = 0, st = 0; const tr = rise();
    return (i, k, o) => {
      const w = rnd() * 2 - 1; d *= 0.72; if (rnd() < k[0] * Math.pow(2, i[1] * 6) / sr) d = (rnd() * 2 - 1) * (0.3 + 0.7 * rnd());
      t += k[1] / sr; if (t >= 1) { t -= 1; a = b; b = rnd() * 2 - 1; }
      if (tr(i[0])) st = rnd(); const s = t * t * (3 - 2 * t);
      o[0] = w * 0.5; o[1] = d; o[2] = a + (b - a) * s; o[3] = st;
    };
  },
  lfo(sr) { let p = 0; return (i, k, o) => { p = wrap(p + k[0] * Math.pow(2, i[0] * 4) / sr); o[0] = Math.sin(TAU * p); o[1] = p; o[2] = p < 0.5 ? 1 : 0; }; },
  env(sr) {
    let v = 0, up = false, pk = 1, e = 0; const tr = rise();
    return (i, k, o) => {
      if (tr(i[0])) { up = true; pk = clamp(i[0], 0.1, 1); }
      if (up) { v += 1 / (sr * k[0]); if (v >= pk) { v = pk; up = false; } } else if (v > 0) { v -= v * (1 / (sr * k[1] * Math.pow(2, i[1] * 3) * 0.3)); if (v < 0.001) { v = 0; e = Math.floor(sr * 0.01); } }
      o[0] = v; o[1] = e > 0 ? (e--, 1) : 0;
    };
  },
  burst(sr) {
    let n = 0, w = 0, gap = 0, g = 0, vel = 1; const tr = rise();
    return (i, k, o) => {
      if (tr(i[0])) { const roll = rnd() < k[3]; n = roll ? Math.round(k[0]) : 1; gap = k[1]; w = 0; vel = Math.max(0.4, i[0]); }
      if (n > 0) { w -= 1 / sr; if (w <= 0) { n--; g = Math.floor(sr * Math.min(0.006, gap * 0.4)); vel *= 0.97; gap = Math.max(0.0025, gap * clamp(k[2] + i[1] * 0.3, 0.5, 1.5)); w = gap; } }
      o[0] = g > 0 ? (g--, vel) : 0;
    };
  },
  osc(sr) {
    let p = 0, m = 0, last = 0;
    return (i, k, o) => {
      const f = 110 * Math.pow(2, clamp(k[0] + i[0], -5, 6)); m = wrap(m + Math.min(0.45, f * k[1] / sr)); const mo = Math.sin(TAU * m);
      p = wrap(p + clamp(f * (1 + i[1] * 2) / sr, -0.45, 0.45)); const x = Math.sin(TAU * p + mo * clamp(k[2] + i[2], 0, 2) * 7);
      const fo = clamp(k[3] + i[3], 0, 1.5) * 5, y = Math.sin((x * (1 + fo) + fo * 0.12) * 1.35); last += (y - last) * 0.6; o[0] = last * 0.7; o[1] = mo;
    };
  },
  swarm(sr) {
    const p = Float64Array.from({ length: 6 }, rnd), det = [-1, -0.42, 0.13, 0.51, 1, 0.27]; let s = 0, a = 0, b = 0.3;
    return (i, k, o) => {
      const f = 110 * Math.pow(2, clamp(k[0] + i[0], -4, 5)), sp = clamp(k[1] + i[1], 0, 1.5) * 0.045, sh = clamp(k[3] + i[2], 0, 1); let x = 0;
      for (let j = 0; j < 6; j++) { const d = Math.min(0.4, f * (1 + det[j] * sp) / sr); p[j] = wrap(p[j] + d); x += (2 * p[j] - 1 - blep(p[j], d)) * sh + Math.sin(TAU * p[j]) * (1 - sh); }
      if (k[2] > 0) { const d = Math.min(0.4, f * 1.5 / sr), e = d * (1 + sp * 0.6), g = d * (1 - sp * 0.7); a = wrap(a + e); b = wrap(b + g); x += k[2] * ((2 * a - 1 - blep(a, e) + 2 * b - 1 - blep(b, g)) * sh + (Math.sin(TAU * a) + Math.sin(TAU * b)) * (1 - sh)); }
      s = wrap(s + f / sr); o[0] = tanh(x * 0.24); o[1] = Math.sin(TAU * s);
    };
  },
  lpg(sr) {
    let v = 0, a = 0, b = 0; const tr = rise();
    return (i, k, o) => {
      if (tr(i[1])) v = Math.max(v, clamp(i[1], 0.2, 1)); const floor = clamp(k[0] + i[2], 0, 1);
      if (v > floor) v += (floor - v) / (sr * k[1] * (0.25 + 0.9 * (1 - v))); else v += (floor - v) * (1 - Math.exp(-1 / (sr * 0.004)));
      const g = 1 - Math.exp(-TAU * (30 + 11000 * v * v) / sr); a += g * (i[0] - a); b += g * (a - b); o[0] = b * v * 1.3;
    };
  },
  filter(sr) {
    let a = 0, b = 0, c = 0, d = 0;
    return (i, k, o) => {
      const f = clamp(k[0] * Math.pow(2, i[1] * 5 + i[2]), 20, sr * 0.4), g = 1 - Math.exp(-TAU * f / sr), r = clamp(k[1], 0, 1.1) * 4;
      const x = tanh(i[0] * k[2] - r * (d - 0.4 * i[0] * k[2])); a += g * (x - a); b += g * (tanh(a) - b); c += g * (b - c); d += g * (tanh(c) - d);
      const mk = 1 / Math.pow(Math.max(1, k[2]), 0.45); o[0] = d * (1 + r * 0.25) * mk; o[1] = (b - d) * 1.6 * mk;
    };
  },
  reson(sr) {
    const N = 8192, L = [0, 1, 2].map(() => new Float64Array(N)), l = [0, 0, 0], RT = [1, 1.5, 2.006]; let w = 0;
    return (i, k, o) => {
      const f = 110 * Math.pow(2, clamp(k[0] + i[1], -2.5, 5)); let y = 0;
      for (let j = 0; j < 3; j++) {
        const D = sr / (f * RT[j]) - 0.5, r = w - D + N * 4, n = Math.floor(r), fr = r - n, B = L[j], v = B[n & (N - 1)] * (1 - fr) + B[(n + 1) & (N - 1)] * fr;
        l[j] += (1 - k[2] * 0.75) * (v - l[j]); B[w] = tanh(i[0] * 0.35 + l[j] * Math.min(0.9995, Math.exp(-6.9 / (f * RT[j] * k[1] * Math.pow(2, i[2] * 3))))); y += v * (j === 1 ? k[3] : j ? 0.5 * k[3] : 1);
      }
      w = (w + 1) & (N - 1); o[0] = y * 0.7;
    };
  },
  ring() { return (i, k, o) => { o[0] = i[0] * clamp(i[1] + k[0], -1.5, 1.5); }; },
  kick(sr) {
    let p = 0, e = 0, s = 0, v = 0; const tr = rise();
    return (i, k, o) => { if (tr(i[0])) { p = 0.02; e = 1; s = 1; v = clamp(i[0], 0.2, 1); }
      e *= 1 - 1 / (sr * k[2] * 0.4); s *= 1 - 1 / (sr * 0.022); p = wrap(p + k[0] * Math.pow(2, i[1]) * (1 + s * k[1] * 7) / sr); const x = Math.sin(TAU * p) * e * v, g = 1 + k[3] * 9; o[0] = tanh(x * g) / tanh(g * 0.8) * 0.9; };
  },
  snap(sr) {
    let e = 0, v = 0, l = 0, b = 0; const p = [0, 0, 0, 0], F = [1, 1.483, 1.932, 2.546], tr = rise();
    return (i, k, o) => { if (tr(i[0])) { e = 1; v = clamp(i[0], 0.15, 1); } if (e < 1e-4) { o[0] = 0; return; } e *= 1 - 1 / (sr * k[1] * 0.35);
      const f = clamp(k[0] * Math.pow(2, i[1] * 3), 80, 12000); let m = 0; for (let j = 0; j < 4; j++) { p[j] = wrap(p[j] + f * 0.31 * F[j] / sr); m += p[j] < 0.5 ? 0.25 : -0.25; }
      const x = (rnd() * 2 - 1) * (1 - k[2]) + m * k[2] * 1.6, g = 2 * Math.sin(Math.PI * Math.min(0.24, f / sr)); l += g * b; const h = x - l - 0.7 * b; b += g * h; o[0] = tanh((b * 1.1 + h * 0.25) * e * v * 1.8); };
  },
  crush(sr) { let h = 0, t = 1; return (i, k, o) => { const d = clamp(i[1], 0, 1); t += k[1] * Math.pow(2, -5 * d) / sr; if (t >= 1) { t -= Math.floor(t); const q = Math.pow(2, clamp(k[0] - d * 5, 1, 12) - 1); h = Math.round(clamp(i[0], -1, 1) * q) / q; } o[0] = h; }; },
  tape(sr) {
    const N = 1 << 17, B = new Float64Array(N); let w = 0, D = 0.3 * sr, a = 0, ph = 0, dr = 1, dt = 1, hp = 0;
    return (i, k, o) => {
      const hold = i[2] > 0.5, wear = k[2]; ph = wrap(ph + 0.7 / sr); D += (clamp(k[0] * Math.pow(2, i[1] * 2) * sr, 64, N - 4000) - D) * (6 / sr);
      const r = w - D - (1 + Math.sin(TAU * ph) + 0.3 * Math.sin(TAU * ph * 9)) * wear * sr * 0.0016 + N * 4, n = Math.floor(r), fr = r - n, v = B[n & (N - 1)] * (1 - fr) + B[(n + 1) & (N - 1)] * fr;
      a += (1 - Math.exp(-TAU * (9000 * Math.pow(1 - wear, 2) + 700) / sr)) * (v - a); if (rnd() < wear * 5 / sr) dt = rnd() * 0.6; if (rnd() < 14 / sr) dt = 1; dr += (dt - dr) * (90 / sr);
      const y = a * dr; hp += (y - hp) * (150 / sr); B[w] = tanh((hold ? 0 : i[0]) + (y - hp) * (hold ? 1 : k[1]) * (1 + wear * 0.15)) + (rnd() - 0.5) * 0.002 * wear; w = (w + 1) & (N - 1); o[0] = i[0] * (1 - k[3]) + y * k[3] * 1.2;
    };
  },
  grain(sr, R) {
    const N = 1 << 18, B = new Float64Array(N), V = Array.from({ length: 24 }, () => ({ on: 0, p: 0, r: 1, t: 0, n: 1, l: 0, q: 0 })); let w = 0, c = 0;
    return (i, k, o) => {
      const hold = i[3] > 0.5; if (!hold) { B[w] = i[0] + (R.sample ? R.sample[R.sp = (R.sp + 1) % R.sample.length] * 0.7 : 0); w = (w + 1) & (N - 1); }
      const rate = k[1] * Math.pow(2, i[4] * 4); c += Math.min(400, rate) / sr;
      if (c >= 1) { c -= 1 - (rnd() - 0.5) * k[3] * 0.8; const g = V.find((x) => !x.on); if (g) { const n = k[0] * (1 + (rnd() - 0.5) * k[3]) * sr, r = Math.pow(2, i[2]) * (rnd() < k[3] * 0.25 ? -1 : 1), pan = (rnd() - 0.5) * (0.4 + k[3]); g.on = 1; g.t = 0; g.n = n; g.r = r; g.p = w - clamp((k[2] * (1 + (rnd() - 0.5) * k[3]) + i[1]) * sr, n * Math.max(1, Math.abs(r)) + 32, N - 64 - n * 2) + (r < 0 ? n : 0) + N * 4; g.l = Math.cos((pan + 0.5) * 1.57); g.q = Math.sin((pan + 0.5) * 1.57); } }
      let l = 0, q = 0; for (const g of V) if (g.on) { const x = g.t / g.n, u = 1 - (2 * x - 1) * (2 * x - 1), n = Math.floor(g.p), f = g.p - n, y = (B[n & (N - 1)] * (1 - f) + B[(n + 1) & (N - 1)] * f) * u * u; l += y * g.l; q += y * g.q; g.p += g.r; if (++g.t >= g.n) g.on = 0; }
      const m = 1.3 / Math.sqrt(Math.max(1, rate * k[0] * 0.6)); o[0] = l * m; o[1] = q * m;
    };
  },
  mix(sr, R) {
    const len = [1557, 1867, 2203, 2641, 3049, 3491].map((n) => Math.floor(n * sr / 44100)), D = len.map((n) => new Float64Array(n)), p = len.map(() => 0), lo = len.map(() => 0), v = new Float64Array(6); let hl = 0, hr = 0, hs = 0, G = 1;
    return (i, k, o) => {
      let l = 0, r = 0, m = 0; for (let j = 0; j < 8; j++) { const x = i[j] * k[j] * 0.62, a = PANS[j]; l += x * (1 - Math.max(0, a)); r += x * (1 + Math.min(0, a)); }
      m = (l + r) * 0.5; hs += (m - hs) * (TAU * 170 / sr); let sum = 0; for (let j = 0; j < 6; j++) { v[j] = D[j][p[j]]; lo[j] += 0.42 * (v[j] - lo[j]); sum += lo[j]; }
      for (let j = 0; j < 6; j++) { D[j][p[j]] = (m - hs) * 0.5 * (j % 2 ? -1 : 1) + (lo[j] - sum / 3) * Math.pow(0.001, len[j] / sr / k[9]); if (++p[j] >= len[j]) p[j] = 0; }
      const el = (v[0] - v[2] + v[4]) * k[8], er = (v[1] - v[3] + v[5]) * k[8]; l = l * (1 - 0.35 * k[8]) + el; r = r * (1 - 0.35 * k[8]) + er; o[0] = (el + er) * 0.5;
      hl += (l - hl) * (TAU * 22 / sr); hr += (r - hr) * (TAU * 22 / sr); l -= hl; r -= hr;
      const pk = Math.max(Math.abs(l), Math.abs(r)) * k[10]; const want = pk > 0.9 ? 0.9 / pk : 1; G += (want - G) * (want < G ? 0.02 : 2 / sr);
      R.L = tanh(l * k[10] * G * 1.15) * 0.86; R.Rr = tanh(r * k[10] * G * 1.15) * 0.86;
    };
  },
};

export class Rack {
  constructor(sr) {
    this.sr = sr; this.land = { height: 0, slope: 0, speed: 0, ground: 0, gulf: 0, air: 0 }; this.gates = { contour: 0, knock: 0 }; this.vel = { contour: 0, knock: 0 }; this.sample = null; this.sp = 0; this.L = 0; this.Rr = 0; this.duck = 1; this.next = null;
    this.mods = RACK.map((m) => { const T = TYPES[m.type]; return { id: m.id, T, i: new Float64Array(T.ins.length), c: new Uint8Array(T.ins.length), o: new Float64Array(T.outs.length), k: Float64Array.from(T.knobs, (k) => k.def), kt: Float64Array.from(T.knobs, (k) => k.def), wires: T.ins.map(() => []), tick: MAKE[m.type](sr, this), live: true, peak: new Float64Array(T.outs.length) }; });
    this.by = Object.fromEntries(this.mods.map((m) => [m.id, m]));
  }
  knob(path, v) { const [m, k] = path.split('.'), M = this.by[m]; if (!M) return; const j = M.T.knobs.findIndex((x) => x.id === k); if (j >= 0 && Number.isFinite(v)) M.kt[j] = clamp(v, M.T.knobs[j].min, M.T.knobs[j].max); }
  /** cables: [['land.contour', 'lpgA.ping', 1], ...] */
  cables(list) {
    for (const m of this.mods) { m.wires = m.T.ins.map(() => []); m.c.fill(0); m.live = false; }
    for (const [a, b, amt] of list) { const [am, ao] = a.split('.'), [bm, bi] = b.split('.'), A = this.by[am], B = this.by[bm]; if (!A || !B) continue; const x = A.T.outs.indexOf(ao), y = B.T.ins.indexOf(bi); if (x < 0 || y < 0) continue; B.wires[y].push([A, x, amt]); B.c[y] = 1; }
    const see = (m) => { if (m.live) return; m.live = true; for (const w of m.wires) for (const [A] of w) see(A); }; see(this.by.mix);     // only what reaches the mixer costs anything
    for (const m of this.mods) if (!m.live) m.o.fill(0);
  }
  patch(p, now) { if (now) this._set(p); else this.next = p; }
  _set(p) { const d = defaults(); for (const k in d) this.knob(k, p.knobs[k] ?? d[k]); for (const m of this.mods) m.k.set(m.kt); this.cables(p.cables); }
  gate(name, v) { if (name in this.gates) { this.gates[name] = Math.floor(this.sr * 0.012); this.vel[name] = v; } }
  process(L, R, n) {
    const M = this.mods.filter((m) => m.live);
    for (let s = 0; s < n; s++) {
      if (this.next) { this.duck -= 60 / this.sr; if (this.duck <= 0) { this._set(this.next); this.next = null; this.duck = 0; return this.process(L.subarray(s), R.subarray(s), n - s); } } else if (this.duck < 1) this.duck = Math.min(1, this.duck + 200 / this.sr);
      for (let q = 0; q < M.length; q++) {
        const m = M[q], w = m.wires;
        if ((s & 31) === 0) for (let j = 0; j < m.k.length; j++) m.k[j] += (m.kt[j] - m.k[j]) * 0.12;
        for (let j = 0; j < w.length; j++) { let v = 0; const e = w[j]; for (let x = 0; x < e.length; x++) v += e[x][0].o[e[x][1]] * e[x][2]; m.i[j] = v; }
        m.tick(m.i, m.k, m.o, m.c);
        for (let j = 0; j < m.o.length; j++) { const v = m.o[j]; if (!(v < 1e6 && v > -1e6)) { m.o[j] = 0; m.tick = MAKE[m.T === TYPES.land ? 'land' : RACK.find((r) => r.id === m.id).type](this.sr, this); this.fault = m.id; } if (v > m.peak[j]) m.peak[j] = v; else if (-v > m.peak[j]) m.peak[j] = -v; }
      }
      L[s] = this.L * this.duck; R[s] = this.Rr * this.duck;
    }
  }
}

/** The land's signals at one frame of a run: [x*10, y*10, metres, degrees, speed*10, cover, airborne]. */
const GROUND = [0.35, 0.1, 0.55, 0.9, 1, 0.75, 0.45, 0.65, 0.7, 0.2];
export function signals(f, whirl) {
  const x = f[0] / 10, y = f[1] / 10;
  return { height: clamp(f[2] / 700, 0, 1), slope: clamp(f[3] / 28, 0, 1), speed: clamp(f[4] / 150, 0, 1), ground: GROUND[f[5]] ?? 0.3, gulf: clamp(1 - Math.hypot(x - whirl.x, y - whirl.y) / 110, 0, 1), air: f[6] ? 1 : 0 };
}

if (typeof registerProcessor === 'function') {
  registerProcessor('rack', class extends AudioWorkletProcessor {
    constructor() {
      super(); this.r = new Rack(sampleRate); this.n = 0; this.on = false;
      this.port.onmessage = ({ data: d }) => { const r = this.r; if (d.patch) r.patch(d.patch, d.now); if (d.cables) r.cables(d.cables); if (d.knob) r.knob(d.knob, d.v); if (d.land) r.land = d.land; if (d.gate) r.gate(d.gate, d.v); if ('sample' in d) { r.sample = d.sample; r.sp = 0; } if ('on' in d) this.on = d.on; };
    }
    process(_, [o]) {
      if (!this.on) return true;
      this.r.process(o[0], o[1] || o[0], o[0].length);
      if (++this.n % 12 === 0) { const p = {}; for (const m of this.r.mods) { p[m.id] = m.live ? Array.from(m.peak) : 0; m.peak.fill(0); } this.port.postMessage({ p, fault: this.r.fault }); this.r.fault = null; }
      return true;
    }
  });
}
