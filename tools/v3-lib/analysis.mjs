// Everything we can measure about one rendered track. analyseTrack(L, R, sr, rec) -> metrics JSON.
// rec (from the render page; every field optional): { bpm, updates:[{t,speed,elev,z,air,cbpm,bar,section,form}], events:[{t,type,...}], log:[...] }
import { fft, hann, stereoPower, lowpass4, loudness, truePeak, lufsOf, db } from './dsp.mjs';

export const PC = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const BANDS = [['sub', 20, 60], ['bass', 60, 200], ['lowmid', 200, 600], ['mid', 600, 2000], ['high', 2000, 6000], ['air', 6000, 18000]];
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); const m = s.length >> 1; return s.length & 1 ? s[m] : (s[m - 1] + s[m]) / 2; };
const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
const r = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? null : +v.toFixed(d));
const rs = (a, d = 2) => Array.from(a, (v) => r(v, d));
function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 8) return null;
  const x = a.slice(0, n), y = b.slice(0, n), sx = std(x), sy = std(y);
  if (sx < 1e-9 || sy < 1e-9) return null;
  const mx = mean(x), my = mean(y);
  return mean(x.map((v, i) => (v - mx) * (y[i] - my))) / (sx * sy);
}
function mulberry(seed) { return () => { let t = (seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ------------------------------------------------------------------ short-time features
const ON_N = 1024, ON_HOP = 256;
/** detection bias of the onset picker, measured on synthetic clicks (selftest.mjs) */
const ONSET_BIAS = 0.0075;

export function onsetEnvelope(L, R, sr) {
  const win = hann(ON_N), re = new Float64Array(ON_N), im = new Float64Array(ON_N), P = new Float64Array(ON_N / 2);
  const NB = 32, edges = [];
  for (let b = 0; b <= NB; b++) edges.push(Math.max(1 + b, Math.round(40 * Math.pow(16000 / 40, b / NB) / sr * ON_N)));
  const nF = Math.floor(L.length / ON_HOP), bands = [], env = new Float64Array(nF);
  for (let f = 0; f < nF; f++) {
    stereoPower(L, R, f * ON_HOP, ON_N, win, P, re, im);
    const v = new Float64Array(NB);
    for (let b = 0; b < NB; b++) { let s = 0; for (let k = edges[b]; k < Math.max(edges[b] + 1, edges[b + 1]) && k < ON_N / 2; k++) s += P[k]; v[b] = Math.log10(1 + s * 3e4); }
    bands.push(v);
    // max-filtered previous frame (SuperFlux): vibrato / wobble does not read as onsets
    const prev = bands[f - 2];
    let flux = 0;
    for (let b = 0; b < NB; b++) {
      const ref = prev ? Math.max(prev[b], prev[b - 1] ?? 0, prev[b + 1] ?? 0) : 0;
      if (v[b] > ref) flux += v[b] - ref;
    }
    env[f] = flux / NB;
  }
  return { env, fps: sr / ON_HOP };
}

export function pickOnsets(env, fps) {
  const n = env.length, W = Math.round(0.25 * fps), w = Math.round(0.05 * fps), back = Math.round(0.11 * fps), out = [];
  const sorted = Array.from(env).sort((a, b) => a - b);
  const floor = Math.max(0.03, 0.18 * (sorted[Math.floor(0.99 * (n - 1))] || 0));
  let last = -1e9;
  for (let i = 1; i < n - 1; i++) {
    const v = env[i];
    if (v < floor) continue;
    let isMax = true;
    for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) if (env[j] > v) { isMax = false; break; }
    if (!isMax || i - last < w) continue;
    const local = median(Array.from(env.subarray(Math.max(0, i - W), Math.min(n, i + W))));
    if (v < local * 1.6 + floor * 0.6) continue;
    // ripples inside a decaying noise burst are not new onsets
    let before = 0; for (let j = Math.max(0, i - back); j < i; j++) if (env[j] > before) before = env[j];
    if (v < before * 0.45) continue;
    out.push({ t: i / fps + ONSET_BIAS, s: v });
    last = i;
  }
  return out;
}

export function tempo(env, fps, onsets, stated) {
  const n = env.length, m = mean(Array.from(env));
  const x = Float64Array.from(env, (v) => v - m);
  let size = 1; while (size < 2 * n) size <<= 1;
  const re = new Float64Array(size), im = new Float64Array(size);
  re.set(x); fft(re, im);
  for (let i = 0; i < size; i++) { re[i] = re[i] * re[i] + im[i] * im[i]; im[i] = 0; }
  fft(re, im);
  const a0 = re[0] || 1;
  const acf = (lag) => { const i = Math.floor(lag), f = lag - i; if (i + 1 >= n / 2) return 0; return ((re[i] / (n - i)) * (1 - f) + (re[i + 1] / (n - i - 1)) * f) / (a0 / n); };
  const cand = [];
  for (let bpm = 40; bpm <= 220.01; bpm += 0.5) cand.push({ bpm, v: acf(60 / bpm * fps) });
  const peaks = cand.filter((c, i) => i > 0 && i < cand.length - 1 && c.v >= cand[i - 1].v && c.v > cand[i + 1].v);
  // gentle preference for the 70..170 range to pick the tactus among equal periodicities
  const w = (b) => Math.exp(-0.5 * (Math.log2(b / 110) / 1.1) ** 2);
  peaks.sort((p, q) => q.v * w(q.bpm) - p.v * w(p.bpm));
  const top = peaks.slice(0, 4);
  const strength = top.length ? Math.max(...peaks.map((p) => p.v)) : 0;
  const at = (bpm) => { let b = -1; for (let k = -0.02; k <= 0.0201; k += 0.0025) b = Math.max(b, acf(60 / (bpm * (1 + k)) * fps)); return b; };
  const out = { estimate: top[0] ? top[0].bpm : null, strength: r(top[0] ? top[0].v : 0, 3), candidates: top.map((c) => [c.bpm, r(c.v, 3)]), stated: stated ?? null };
  if (stated) {
    out.statedSupport = r(strength > 0 ? Math.max(0, at(stated)) / strength : 0, 2);
    out.statedAcf = r(at(stated), 3);
    // grid coherence: how tightly onsets sit on a 16th / 8th-triplet grid of the stated tempo (0 random, 1 exact), 8-beat windows
    const coh = (div) => {
      const per = 60 / stated / div, span = 60 / stated * 8, vals = [], wts = [];
      for (let s = 0; s < n / fps; s += span) {
        let cr = 0, ci = 0, sw = 0, cnt = 0;
        for (const o of onsets) if (o.t >= s && o.t < s + span) { const ph = 2 * Math.PI * o.t / per; cr += o.s * Math.cos(ph); ci += o.s * Math.sin(ph); sw += o.s; cnt++; }
        if (cnt >= 6) { vals.push(Math.hypot(cr, ci) / sw); wts.push(sw); }
      }
      return vals.length ? vals.reduce((a, v, i) => a + v * wts[i], 0) / wts.reduce((a, b) => a + b, 0) : null;
    };
    out.gridCoherence16 = r(coh(4), 2); out.gridCoherence8 = r(coh(2), 2);
  }
  return out;
}

/** spectral features every hop: centroid, flatness, 6 bands, 24 log bands, chroma (peaks only), roughness */
function spectral(L, R, sr) {
  const N = 8192, HOP = 4096, win = hann(N), re = new Float64Array(N), im = new Float64Array(N), P = new Float64Array(N / 2);
  const bin = (f) => Math.min(N / 2 - 1, Math.max(1, Math.round(f * N / sr)));
  const mel = [];
  for (let i = 0; i <= 24; i++) mel.push(bin(40 * Math.pow(16000 / 40, i / 24)));
  const frames = [];
  for (let c = HOP; c < L.length; c += HOP) {
    stereoPower(L, R, c, N, win, P, re, im);
    let num = 0, den = 0;
    for (let k = bin(30); k < N / 2; k++) { num += P[k] * k; den += P[k]; }
    let lg = 0, ar = 0, cnt = 0;
    for (let k = bin(200); k <= bin(8000); k++) { lg += Math.log(P[k] + 1e-14); ar += P[k] + 1e-14; cnt++; }
    const bands = BANDS.map(([, a, b]) => { let s = 0; for (let k = bin(a); k < bin(b); k++) s += P[k]; return s; });
    const lm = []; for (let i = 0; i < 24; i++) { let s = 0; for (let k = mel[i]; k < Math.max(mel[i] + 1, mel[i + 1]); k++) s += P[k]; lm.push(10 * Math.log10(s + 1e-12)); }
    // spectral peaks
    let mx = 0; for (let k = bin(40); k < bin(5000); k++) if (P[k] > mx) mx = P[k];
    const peaks = [];
    for (let k = bin(40); k < bin(5000); k++) {
      if (P[k] > P[k - 1] && P[k] >= P[k + 1] && P[k] > mx * 1e-4 && P[k] > 1e-10) {
        const a = Math.log(P[k - 1] + 1e-20), b = Math.log(P[k] + 1e-20), cc = Math.log(P[k + 1] + 1e-20);
        const d = 0.5 * (a - cc) / (a - 2 * b + cc || 1e-9);
        peaks.push({ f: (k + d) * sr / N, a: Math.sqrt(P[k]), p: P[k] });
      }
    }
    peaks.sort((a, b) => b.a - a.a);
    const chroma = new Array(12).fill(0);
    for (const pk of peaks.slice(0, 60)) {
      if (pk.f < 55 || pk.f > 2100) continue;
      const midi = 69 + 12 * Math.log2(pk.f / 440), dev = Math.abs(midi - Math.round(midi));
      if (dev > 0.4) continue;
      chroma[((Math.round(midi) % 12) + 12) % 12] += pk.p * (1 - dev);
    }
    const top = peaks.slice(0, 24);
    let rough = 0, sum = 0;
    for (let i = 0; i < top.length; i++) {
      sum += top[i].a * top[i].a;
      for (let j = i + 1; j < top.length; j++) {
        const f1 = Math.min(top[i].f, top[j].f), df = Math.abs(top[i].f - top[j].f), s = 0.24 / (0.021 * f1 + 19);
        rough += top[i].a * top[j].a * (Math.exp(-3.5 * s * df) - Math.exp(-5.75 * s * df));
      }
    }
    frames.push({ t: c / sr, energy: den, centroid: den > 1e-9 ? num / den * sr / N : null, flat: den > 1e-9 ? Math.exp(lg / cnt) / (ar / cnt) : null, bands, lm, chroma, rough: den > 1e-9 && sum > 0 ? rough / sum : null });
  }
  return frames;
}

function keyEstimate(chroma) {
  const maj = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const min = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const all = [];
  for (let k = 0; k < 12; k++) for (const [name, prof] of [['major', maj], ['minor', min]]) all.push({ key: PC[k] + ' ' + name, v: pearson(Array.from({ length: 12 }, (_, i) => chroma[(i + k) % 12]).concat([]), prof) ?? -1 });
  // pearson() wants >= 8 points; 12 is fine
  all.sort((a, b) => b.v - a.v);
  return { key: all[0].key, r: r(all[0].v), next: all.slice(1, 3).map((a) => [a.key, r(a.v)]) };
}
const norm = (a) => { const s = a.reduce((x, y) => x + y, 0); return s > 0 ? a.map((v) => v / s) : a.map(() => 0); };

// ------------------------------------------------------------------ waveform integrity
function silences(L, R, sr) {
  const w = Math.round(sr * 0.01), gaps = [];
  let run = 0, start = 0, quiet = 0, n = 0;
  for (let i = 0; i + w <= L.length; i += w, n++) {
    let s = 0; for (let j = i; j < i + w; j++) s += (L[j] * L[j] + R[j] * R[j]) / 2;
    const d = 10 * Math.log10(s / w + 1e-20);
    if (d < -50) quiet++;
    if (d < -60) { if (!run) start = i / sr; run++; }
    else { if (run >= 30) gaps.push({ t: r(start), dur: r(run * 0.01) }); run = 0; }
  }
  if (run >= 30) gaps.push({ t: r(start), dur: r(run * 0.01) });
  return { gaps, totalSec: r(gaps.reduce((a, g) => a + g.dur, 0)), below50Pct: r(100 * quiet / Math.max(1, n), 1) };
}

/** isolated second-difference spikes: > 3x anything else within +-46 ms (periodic edges, noise and drum bodies do not qualify) */
export function clicks(channels, sr) {
  const found = [];
  for (const x of channels) {
    const n = x.length, d = new Float32Array(n);
    for (let i = 2; i < n; i++) d[i] = Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]);
    for (let i = 2; i < n; i++) {
      const v = d[i];
      if (v < 0.08) continue;
      const lim = v / 3;
      let iso = true;
      for (let k = 33; k <= 2048; k++) if ((i - k >= 0 && d[i - k] > lim) || (i + k < n && d[i + k] > lim)) { iso = false; break; }
      if (!iso) continue;
      found.push({ i, v });
      i += 2048;
    }
  }
  found.sort((a, b) => a.i - b.i);
  const merged = [];
  for (const c of found) if (!merged.length || c.i - merged[merged.length - 1].i > sr * 0.005) merged.push(c);
  return { count: merged.length, blockAligned: merged.filter((c) => (c.i % 128) <= 2 || (c.i % 128) >= 126).length, list: merged.sort((a, b) => b.v - a.v).slice(0, 20).map((c) => ({ t: r(c.i / sr, 3), jump: r(c.v, 3) })) };
}

function lowCorrelation(L, R, sr) {
  const l = lowpass4(L, sr, 150), rr = lowpass4(R, sr, 150);
  let lr = 0, ll = 0, r2 = 0, min = null;
  for (let s = 0; s + sr <= l.length; s += sr) {
    let a = 0, b = 0, c = 0;
    for (let i = s; i < s + sr; i++) { a += l[i] * rr[i]; b += l[i] * l[i]; c += rr[i] * rr[i]; }
    lr += a; ll += b; r2 += c;
    if (10 * Math.log10((b + c) / (2 * sr) + 1e-20) > -45) { const v = a / Math.sqrt(b * c + 1e-30); if (min === null || v < min) min = v; }
  }
  let flr = 0, fll = 0, frr = 0, side = 0, mid = 0;
  for (let i = 0; i < L.length; i++) { flr += L[i] * R[i]; fll += L[i] * L[i]; frr += R[i] * R[i]; side += (L[i] - R[i]) ** 2; mid += (L[i] + R[i]) ** 2; }
  return { below150: r(lr / Math.sqrt(ll * r2 + 1e-30), 3), below150Min1s: r(min, 3), full: r(flr / Math.sqrt(fll * frr + 1e-30), 3), sideToMidDb: r(10 * Math.log10((side + 1e-20) / (mid + 1e-20)), 1) };
}

// ------------------------------------------------------------------ bars, self-similarity
function barTimes(rec, dur) {
  const u = rec.updates || [];
  const t = [];
  if (u.some((x) => Number.isFinite(x.bar))) {
    let last = null;
    for (const x of u) if (Number.isFinite(x.bar)) { const b = Math.floor(x.bar); if (b !== last) { t.push(x.t); last = b; } }
  } else if (rec.bpm) for (let s = 0; s < dur; s += 240 / rec.bpm) t.push(s);
  else for (let s = 0; s < dur; s += 2) t.push(s);
  if (t.length < 2) for (let s = (t[0] ?? 0) + 2; s < dur; s += 2) t.push(s);
  t.push(dur);
  return t;
}
function barFeatures(bars, frames, env, fps, mom) {
  const out = [];
  for (let b = 0; b + 1 < bars.length; b++) {
    const a = bars[b], z = bars[b + 1];
    if (z - a < 0.4) continue;
    const fr = frames.filter((f) => f.t >= a && f.t < z);
    const chroma = new Array(12).fill(0), bands = new Array(6).fill(0);
    for (const f of fr) { for (let i = 0; i < 12; i++) chroma[i] += f.chroma[i]; for (let i = 0; i < 6; i++) bands[i] += f.bands[i] / fr.length; }
    const rhythm = new Array(16).fill(0);
    for (let i = 0; i < 16; i++) { let s = 0; for (let j = Math.floor((a + (z - a) * i / 16) * fps); j < (a + (z - a) * (i + 1) / 16) * fps && j < env.length; j++) s = Math.max(s, env[j]); rhythm[i] = s; }
    const flat = mean(fr.map((f) => f.flat).filter((v) => v !== null));
    const lv = mean(mom.slice(Math.floor(a * 10), Math.max(Math.floor(a * 10) + 1, Math.floor(z * 10))));
    out.push({ t: a, chroma: norm(chroma), vec: [...norm(chroma), ...bands.map((v) => 10 * Math.log10(v + 1e-9)), ...rhythm, flat, lv] });
  }
  return out;
}
const FLOORS = [...Array(12).fill(0.04), ...Array(6).fill(4), ...Array(16).fill(0.08), 0.03, 3];
const GROUP_W = [...Array(12).fill(1 / 12), ...Array(6).fill(1 / 6), ...Array(16).fill(1 / 16), 0.5, 0.5];
export function barScale(sets) {
  const all = sets.flat();
  return FLOORS.map((fl, d) => Math.max(fl, std(all.map((b) => b.vec[d]))));
}
export function barDist(a, b, sc) {
  let s = 0, w = 0;
  for (let d = 0; d < sc.length; d++) { s += GROUP_W[d] * ((a.vec[d] - b.vec[d]) / sc[d]) ** 2; w += GROUP_W[d]; }
  return Math.sqrt(s / w);
}
function selfSimilarity(bars) {
  const n = bars.length;
  if (n < 4) return { bars: n, matrix: [], repetition: null, boundaries: [] };
  const sc = barScale([bars]);
  const M = bars.map((a) => bars.map((b) => Math.exp(-barDist(a, b, sc))));
  const rep = mean(M.map((row, i) => Math.max(0, ...row.filter((_, j) => Math.abs(i - j) >= 2))));
  const adj = mean(M.slice(1).map((row, i) => row[i]));
  const far = mean(M.map((row, i) => { const v = row.filter((_, j) => Math.abs(i - j) >= 8); return v.length ? mean(v) : adj; }));
  const K = 4, nov = new Array(n).fill(0);
  for (let c = K; c <= n - K; c++) {
    let s = 0;
    for (let i = -K; i < K; i++) for (let j = -K; j < K; j++) s += ((i < 0) === (j < 0) ? 1 : -1) * M[c + i][c + j];
    nov[c] = s / (2 * K * K);
  }
  const th = mean(nov.filter((v) => v > 0)) * 1.3 + 0.03;
  const boundaries = [];
  for (let c = K; c <= n - K; c++) if (nov[c] > th && nov[c] >= Math.max(...nov.slice(Math.max(0, c - 3), c + 4))) boundaries.push({ bar: c, t: r(bars[c].t), strength: r(nov[c]) });
  return { bars: n, repetition: r(rep), adjacentSim: r(adj), distantSim: r(far), boundaries, matrix: M.map((row) => row.map((v) => Math.round(v * 99))) };
}

// ------------------------------------------------------------------ events
const RESPONSE_KINDS = [['poiFull', (e) => e.type === 'poi' && e.full], ['poiPartial', (e) => e.type === 'poi' && !e.full], ['land', (e) => e.type === 'land'],
  ['hit', (e) => e.type === 'hit'], ['gesture', (e) => e.type === 'gesture'], ['skim', (e) => e.type === 'skim'], ['hop', (e) => e.type === 'hop'], ['gateOpen', (e) => e.type === 'gate-open']];
function responses(events, frames, onsets, env, fps, mom, dur, seed = 7) {
  const winMean = (arr, a, b) => arr.slice(Math.max(0, a), Math.max(0, b));
  const lv = (a, b) => { const v = winMean(mom, Math.floor(a * 10), Math.floor(b * 10)); return v.length ? lufsOf(mean(v)) : null; };
  const hop = 4096 / 44100;
  const spec = (a, b) => {
    const fr = frames.slice(Math.max(0, Math.ceil(a / hop) - 1), Math.max(0, Math.floor(b / hop) - 1)).filter((f) => f.energy > 1e-9);
    if (!fr.length) return null;
    return { c: mean(fr.map((f) => Math.log2(f.centroid))), lm: Array.from({ length: 24 }, (_, i) => mean(fr.map((f) => Math.max(-80, f.lm[i])))) };
  };
  const measure = (t) => {
    const next = onsets.find((o) => o.t >= t - 0.02);
    let fx = 0; for (let i = Math.max(0, Math.floor(t * fps) - 2); i < Math.min(env.length, (t + 0.3) * fps); i++) fx = Math.max(fx, env[i]);
    const o = { latency: next ? Math.max(0, next.t - t) : null, accent: fx };
    for (const [k, w, minW] of [['1s', 1, 0.8], ['8s', 8, 4]]) {
      const pre = Math.min(w, t), post = Math.min(w, dur - t);
      if (pre < minW * 0.5 || post < minW) continue;
      const a = lv(t - pre, t), b = lv(t, t + post);
      if (a !== null && b !== null) o['level' + k] = b - a;
      const A = spec(t - pre, t), B = spec(t, t + post);
      if (A && B) { o['centroid' + k] = B.c - A.c; o['change' + k] = Math.sqrt(mean(A.lm.map((v, i) => (v - B.lm[i]) ** 2))); }
    }
    return o;
  };
  const rnd = mulberry(seed), base = [];
  for (let i = 0; i < 160; i++) base.push(measure(1 + rnd() * Math.max(1, dur - 3)));
  const KEYS = ['latency', 'accent', 'level1s', 'centroid1s', 'change1s', 'level8s', 'centroid8s', 'change8s'];
  const bm = {}; for (const k of KEYS) bm[k] = base.map((b) => b[k]).filter((v) => v !== undefined && v !== null).sort((a, b) => a - b);
  const out = { baseline: Object.fromEntries(KEYS.map((k) => [k, r(median(bm[k]), 3)])), note: 'median over events; pctl = share of 160 random moments whose value is below that median (50 = no different from chance)' };
  for (const [name, pred] of RESPONSE_KINDS) {
    let ev = events.filter((e) => pred(e) && e.t < dur - 0.8);
    if (ev.length > 60) ev = ev.filter((_, i) => i % Math.ceil(ev.length / 60) === 0);
    if (!ev.length) continue;
    const ms = ev.map((e) => measure(e.t));
    const row = { n: ev.length };
    for (const k of KEYS) {
      const v = median(ms.map((m) => m[k]).filter((x) => x !== undefined && x !== null));
      if (v === null) continue;
      const below = bm[k].filter((b) => b < v).length, eq = bm[k].filter((b) => b === v).length;
      row[k] = [r(v, 3), Math.round(100 * (below + eq / 2) / Math.max(1, bm[k].length))];
    }
    out[name] = row;
  }
  return out;
}

// ------------------------------------------------------------------ main
export function analyseTrack(L, R, sr, rec = {}) {
  const dur = L.length / sr;
  let peak = 0, sq = 0, nan = 0, clipped = 0, dcL = 0, dcR = 0;
  for (const [ch, x] of [[0, L], [1, R]]) for (let i = 0; i < x.length; i++) {
    let v = x[i];
    if (!Number.isFinite(v)) { nan++; x[i] = v = 0; }
    const a = Math.abs(v); if (a > peak) peak = a; if (a >= 0.999) clipped++;
    sq += v * v; if (ch) dcR += v; else dcL += v;
  }
  const rms = Math.sqrt(sq / (2 * L.length));
  const lo = loudness(L, R, sr);
  const mom = lo.blocks;   // K-weighted mean square per 100 ms, for windowed queries
  const { env, fps } = onsetEnvelope(L, R, sr);
  const onsets = pickOnsets(env, fps);
  const frames = spectral(L, R, sr);
  const secs = Math.floor(dur);
  const perSec = (fn) => Array.from({ length: secs }, (_, s) => { const v = frames.filter((f) => f.t >= s && f.t < s + 1).map(fn).filter((x) => x !== null); return v.length ? mean(v) : null; });
  const centroidCurve = perSec((f) => f.centroid), flatCurve = perSec((f) => f.flat), roughCurve = perSec((f) => f.rough);
  const onsetCurve = Array.from({ length: secs }, (_, s) => onsets.filter((o) => o.t >= s && o.t < s + 1).length);
  const bandTot = new Array(6).fill(0), chromaTot = new Array(12).fill(0), lmAll = [];
  for (const f of frames) { for (let i = 0; i < 6; i++) bandTot[i] += f.bands[i]; for (let i = 0; i < 12; i++) chromaTot[i] += f.chroma[i]; if (f.energy > 1e-9) lmAll.push(f.lm); }
  const bandSum = bandTot.reduce((a, b) => a + b, 0) || 1;
  const chroma = norm(chromaTot);
  const bars = barTimes(rec, dur);
  const bf = barFeatures(bars, frames, env, fps, mom);
  const ss = selfSimilarity(bf);
  const tm = tempo(env, fps, onsets, rec.bpm);
  const tonalBars = bf.filter((b) => b.chroma.some((v) => v > 0));
  const A = 9;
  const aRank = 1 + chroma.filter((v) => v > chroma[A]).length;

  const u = rec.updates || [];
  const sim = Array.from({ length: secs }, (_, s) => {
    const x = u.filter((q) => q.t >= s && q.t < s + 1);
    return x.length ? { speed: mean(x.map((q) => q.speed || 0)), elev: mean(x.map((q) => q.elev || 0)), z: Math.max(...x.map((q) => q.z || 0)), air: mean(x.map((q) => (q.air ? 1 : 0))) } : { speed: 0, elev: 0, z: 0, air: 0 };
  });
  const speed = sim.map((s) => s.speed);
  const corr = (ys) => {
    const y = ys.map((v) => v ?? 0);
    const sp = speed.slice(2), yy = y.slice(2);
    let best = null;
    for (let lag = 0; lag <= 4; lag++) { const c = pearson(sp.slice(0, sp.length - lag), yy.slice(lag)); if (c !== null && (best === null || Math.abs(c) > Math.abs(best.r))) best = { lag, r: c }; }
    const diff = (a) => a.slice(1).map((v, i) => v - a[i]);
    return { r: r(pearson(sp, yy)), bestLag: best ? best.lag : null, bestR: best ? r(best.r) : null, diffR: r(pearson(diff(sp), diff(yy))) };
  };

  // sections
  const marks = [];
  let lastSec;
  for (const q of u) if (q.section !== undefined && q.section !== null) { const k = JSON.stringify(q.section); if (k !== lastSec) { marks.push({ t: q.t, name: typeof q.section === 'object' ? (q.section.name ?? k) : String(q.section) }); lastSec = k; } }
  if (marks.length < 2) for (const e of rec.log || []) if (/^(section|form)/i.test(e.kind || '')) marks.push({ t: e.t, name: String(e.name ?? e.section ?? e.to ?? e.kind) });
  marks.sort((a, b) => a.t - b.t);
  if (!marks.length || marks[0].t > 0.5) marks.unshift({ t: 0, name: 'start' });
  const sections = marks.map((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].t : dur;
    const fr = frames.filter((f) => f.t >= m.t && f.t < end);
    const cr = new Array(12).fill(0); for (const f of fr) for (let k = 0; k < 12; k++) cr[k] += f.chroma[k];
    const blocks = mom.slice(Math.floor(m.t * 10), Math.floor(end * 10));
    const c = fr.map((f) => f.centroid).filter((v) => v !== null);
    return { t: r(m.t), end: r(end), name: m.name, lufs: blocks.length ? r(lufsOf(mean(blocks)), 1) : null, centroid: r(mean(c), 0), onsetsPerSec: r(onsets.filter((o) => o.t >= m.t && o.t < end).length / Math.max(0.1, end - m.t)), chromaTop: PC[cr.indexOf(Math.max(...cr))] };
  }).filter((s) => s.end - s.t > 0.2);

  const st = []; for (let i = 0; i + 30 <= mom.length; i += 10) st.push(lufsOf(mean(mom.slice(i, i + 30))));
  const sts = st.slice().sort((a, b) => a - b), pct = (p) => (sts.length ? sts[Math.round(p * (sts.length - 1))] : null);
  const tp = Math.max(truePeak(L, sr), truePeak(R, sr));
  const cAll = frames.map((f) => f.centroid).filter((v) => v !== null), fAll = frames.map((f) => f.flat).filter((v) => v !== null), rAll = frames.map((f) => f.rough).filter((v) => v !== null);

  return {
    duration: r(dur),
    level: { lufs: r(lo.integrated, 1), momentaryMax: r(lo.momentaryMax, 1), shortTermMax: r(lo.shortTermMax, 1), lra: r(lo.lra, 1), shortTermP95P10: r(pct(0.95) - pct(0.10), 1), truePeakDb: r(db(tp), 2), peakDb: r(db(peak), 2), rmsDb: r(db(rms), 1), crestDb: r(db(peak) - db(rms), 1), dcOffset: r(Math.max(Math.abs(dcL), Math.abs(dcR)) / L.length, 4), nanSamples: nan, clippedSamples: clipped },
    silence: silences(L, R, sr),
    clicks: clicks([L, R], sr),
    stereo: lowCorrelation(L, R, sr),
    timbre: { centroidHz: r(median(cAll), 0), centroidP10: r(cAll.sort((a, b) => a - b)[Math.floor(cAll.length * 0.1)], 0), centroidP90: r(cAll[Math.floor(cAll.length * 0.9)], 0), flatness: r(median(fAll), 4), roughness: r(mean(rAll), 4), bandsPct: Object.fromEntries(BANDS.map(([n], i) => [n, r(100 * bandTot[i] / bandSum, 1)])), bandsDb: Object.fromEntries(BANDS.map(([n], i) => [n, r(10 * Math.log10(bandTot[i] / Math.max(1, frames.length) + 1e-12), 1)])) },
    tonal: { chroma: rs(chroma, 3), top: PC.map((p, i) => [p, r(chroma[i], 3)]).sort((a, b) => b[1] - a[1]).slice(0, 4), key: keyEstimate(chroma), A: { share: r(chroma[A], 3), rank: aRank, barsTop3Pct: r(100 * tonalBars.filter((b) => b.chroma.filter((v) => v > b.chroma[A]).length < 3).length / Math.max(1, tonalBars.length), 0), barsPresentPct: r(100 * tonalBars.filter((b) => b.chroma[A] >= 1 / 12).length / Math.max(1, tonalBars.length), 0) } },
    rhythm: { onsets: onsets.length, onsetsPerSec: r(onsets.length / dur), tempo: tm },
    structure: { ...ss, sections },
    speedCoupling: { speedStd: r(std(speed)), onsetDensity: corr(onsetCurve), centroid: corr(centroidCurve.map((v) => (v ? Math.log2(v) : null))), loudness: corr(lo.perSecond) },
    eventResponse: responses((rec.events || []), frames, onsets, env, fps, mom, dur),
    curves: { lufs: rs(lo.perSecond, 1), centroid: rs(centroidCurve, 0), flatness: rs(flatCurve, 4), roughness: rs(roughCurve, 4), onsets: onsetCurve, speed: rs(speed, 2), elev: rs(sim.map((s) => s.elev), 1), z: rs(sim.map((s) => s.z), 2), air: rs(sim.map((s) => s.air), 2) },
    chromaBars: bf.map((b) => [r(b.t), b.chroma.map((v) => Math.round(v * 99))]),
    features: {
      lufs: r(lo.integrated, 1), lra: r(lo.lra, 1), crest: r(db(peak) - db(rms), 1), centroidOct: r(Math.log2((median(cAll) || 100) / 100), 3), flatness: r(median(fAll), 4), roughness: r(mean(rAll), 4),
      onsetRate: r(onsets.length / dur), tempoOct: r(Math.log2((tm.estimate || 100) / 100), 3), repetition: ss.repetition,
      bands: BANDS.map((_, i) => r(10 * Math.log10(bandTot[i] / bandSum + 1e-6), 1)),
      melMean: Array.from({ length: 24 }, (_, i) => r(mean(lmAll.map((l) => Math.max(-80, l[i]))), 1)),
      melStd: Array.from({ length: 24 }, (_, i) => r(std(lmAll.map((l) => Math.max(-80, l[i]))), 1)),
      chroma: rs(chroma, 3),
    },
    barVectors: bf.map((b) => b.vec.map((v) => +v.toFixed(3))),
  };
}

// ------------------------------------------------------------------ cross-track
const FEATURE_FLOORS = { lufs: 2, lra: 2, crest: 2, centroidOct: 0.3, flatness: 0.02, roughness: 0.01, onsetRate: 0.7, tempoOct: 0.25, bands: 3, melMean: 4, melStd: 2, chroma: 0.03 };
const GROUPS = { level: ['lufs', 'lra', 'crest'], timbre: ['centroidOct', 'flatness', 'roughness', 'bands', 'melMean', 'melStd'], rhythm: ['onsetRate', 'tempoOct'], harmony: ['chroma'] };
/** z-scored (with floors) distance matrices between tracks: {names, total, level, timbre, rhythm, harmony} */
export function distanceMatrix(names, list) {
  const scale = {};
  for (const [k, fl] of Object.entries(FEATURE_FLOORS)) {
    const vals = list.map((a) => [].concat(a.features[k]));
    scale[k] = vals[0].map((_, d) => Math.max(fl, std(vals.map((v) => v[d] ?? 0))));
  }
  const dist = (a, b, keys) => mean(keys.map((k) => { const x = [].concat(a.features[k]), y = [].concat(b.features[k]); return Math.sqrt(mean(x.map((v, d) => (((v ?? 0) - (y[d] ?? 0)) / scale[k][d]) ** 2))); }));
  const out = { names };
  for (const [g, keys] of Object.entries(GROUPS)) out[g] = list.map((a) => list.map((b) => r(dist(a, b, keys))));
  out.total = out.level.map((row, i) => row.map((_, j) => r(mean(Object.keys(GROUPS).map((g) => out[g][i][j])))));
  return out;
}
/**
 * Two performances of one track. sameBar: mean feature distance between bar i of A and bar i of B, divided by the distance
 * between unrelated bars (0 = identical runs, ~1 = the runs share nothing bar for bar).
 */
export function compareRuns(a, b) {
  const A = a.barVectors.map((vec) => ({ vec })), B = b.barVectors.map((vec) => ({ vec }));
  const sc = barScale([A, B]), n = Math.min(A.length, B.length), rnd = mulberry(3);
  const same = mean(Array.from({ length: n }, (_, i) => barDist(A[i], B[i], sc)));
  const unrel = mean(Array.from({ length: 400 }, () => barDist(A[Math.floor(rnd() * A.length)], B[Math.floor(rnd() * B.length)], sc)));
  const chromaBar = mean(Array.from({ length: n }, (_, i) => 0.5 * A[i].vec.slice(0, 12).reduce((s, v, k) => s + Math.abs(v - B[i].vec[k]), 0)));
  return { barsCompared: n, sameBarVsUnrelated: r(same / (unrel || 1)), sameBarDistance: r(same), chromaDiffPerBar: r(chromaBar, 3), features: distanceMatrix(['a', 'b'], [a, b]).total[0][1], lufsDiff: r(a.level.lufs - b.level.lufs, 1) };
}
