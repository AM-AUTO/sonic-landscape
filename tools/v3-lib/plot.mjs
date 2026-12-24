// The PNG sheet of one track and the album overview.
import { Canvas, ramp } from './png.mjs';
import { fft, hann, stereoPower } from './dsp.mjs';
import { PC, BANDS } from './analysis.mjs';

const GRID = [50, 58, 78], DIM = [130, 138, 160], FG = [225, 230, 240], WAVE = [120, 200, 230], SEC = [80, 160, 255];
export const EVENT_COLOURS = { 'poi+': [255, 60, 170], 'poi-': [255, 176, 0], gesture: [170, 120, 255], land: [255, 255, 255], hit: [255, 80, 60], skim: [80, 220, 200], 'gate-open': [120, 255, 90], 'level-complete': [0, 255, 255] };
const kindOf = (e) => (e.type === 'poi' ? (e.full ? 'poi+' : 'poi-') : EVENT_COLOURS[e.type] ? e.type : null);

export function drawTrack({ L, R, sr, m, events = [], title, blind = false }) {
  const W = 1800, X0 = 70, PW = W - X0 - 12, dur = m.duration;
  const c = new Canvas(W, 1400);
  const xOf = (t) => X0 + Math.round(t / dur * (PW - 1));
  const lv = m.level;
  c.text(X0, 8, title, FG, 3);
  c.text(X0, 36, `${dur}s  ${lv.lufs} LUFS  TP ${lv.truePeakDb} dB  crest ${lv.crestDb}  LRA ${lv.lra}  low-corr ${m.stereo.below150}  clicks ${m.clicks.count}  silent ${m.silence.totalSec}s  centroid ${m.timbre.centroidHz} Hz  onsets/s ${m.rhythm.onsetsPerSec}`, DIM, 2);
  const t = m.rhythm.tempo;
  c.text(X0, 56, `tempo est ${t.estimate}${blind || !t.stated ? '' : `  stated ${t.stated} (support ${t.statedSupport}, grid8 ${t.gridCoherence8})`}  key est ${m.tonal.key.key} (r ${m.tonal.key.r})  A rank ${m.tonal.A.rank} share ${m.tonal.A.share}  repetition ${m.structure.repetition}  roughness ${m.timbre.roughness}`, DIM, 2);
  let lx = X0;
  for (const [k, col] of Object.entries(EVENT_COLOURS)) { c.rect(lx, 76, 10, 10, col); lx += 14 + c.text(lx + 14, 77, k, DIM) + 14; }
  c.rect(lx, 76, 10, 10, SEC); c.text(lx + 14, 77, 'section', DIM);

  let y = 92;
  const panel = (label, h) => { const top = y; c.rect(X0, top, PW, h, [20, 23, 34]); c.text(4, top + 3, label, DIM); y += h + 8; return top; };
  const secLines = (top, h, names) => {
    for (const [i, s] of (m.structure.sections || []).entries()) {
      if (i) c.vline(xOf(s.t), top, h, SEC, 2);
      if (names && !blind) c.text(xOf(s.t) + 3, top + h - 9 - (i % 2) * 10, String(s.name).slice(0, 18), SEC);
    }
    if (names && blind) for (const [i] of (m.structure.sections || []).entries()) c.text(xOf(m.structure.sections[i].t) + 3, top + h - 9, 'S' + (i + 1), SEC);
  };

  // waveform
  let top = panel('wave', 150);
  for (let px = 0; px < PW; px++) {
    const a = Math.floor(px / PW * L.length), b = Math.floor((px + 1) / PW * L.length);
    let hi = 0, lo = 0, s = 0;
    for (let i = a; i < b; i++) { const v = (L[i] + R[i]) / 2; if (v > hi) hi = v; if (v < lo) lo = v; s += v * v; }
    const mid = top + 75, rm = Math.sqrt(s / Math.max(1, b - a));
    c.vline(X0 + px, mid - Math.round(hi * 72), Math.round((hi - lo) * 72) + 1, [60, 110, 140]);
    c.vline(X0 + px, mid - Math.round(rm * 72), Math.round(rm * 144) + 1, WAVE);
  }
  secLines(top, 150, true);
  const order = Object.keys(EVENT_COLOURS);
  for (const e of events) {
    const k = kindOf(e); if (!k || e.t > dur) continue;
    const row = order.indexOf(k);
    c.rect(xOf(e.t) - 1, top + 2 + row * 6, 3, 5, EVENT_COLOURS[k]);
    if (k === 'poi+' || k === 'gate-open' || k === 'level-complete') c.vline(xOf(e.t), top, 150, EVENT_COLOURS[k], 3);
  }
  for (const g of m.silence.gaps) c.rect(xOf(g.t), top + 145, Math.max(2, xOf(g.t + g.dur) - xOf(g.t)), 5, [255, 0, 0]);
  for (const k of m.clicks.list) c.rect(xOf(k.t) - 2, top + 136, 5, 6, [255, 255, 0]);

  // spectrogram
  const SH = 380;
  top = panel('spec', SH);
  const N = 4096, win = hann(N), re = new Float64Array(N), im = new Float64Array(N), P = new Float64Array(N / 2);
  const fLo = 40, fHi = 16000, rows = [];
  for (let r = 0; r < SH; r++) {
    const f0 = fLo * Math.pow(fHi / fLo, (SH - 1 - r) / SH), f1 = fLo * Math.pow(fHi / fLo, (SH - r) / SH);
    const k0 = f0 / sr * N, k1 = f1 / sr * N;
    rows.push([k0, k1]);
  }
  for (let px = 0; px < PW; px++) {
    stereoPower(L, R, Math.floor((px + 0.5) / PW * L.length), N, win, P, re, im);
    for (let r = 0; r < SH; r++) {
      const [k0, k1] = rows[r];
      let v;
      if (k1 - k0 < 1) { const k = (k0 + k1) / 2, i = Math.floor(k), f = k - i; v = P[i] * (1 - f) + P[i + 1] * f; }
      else { v = 0; for (let k = Math.floor(k0); k <= Math.ceil(k1) && k < N / 2; k++) v = Math.max(v, P[k]); }
      c.set(X0 + px, top + r, ramp((10 * Math.log10(v + 1e-12) + 90) / 80));
    }
  }
  for (const f of [55, 110, 220, 440, 880, 1760, 3520, 7040]) { const yy = top + SH - 1 - Math.round(Math.log(f / fLo) / Math.log(fHi / fLo) * SH); c.hline(X0, yy, PW, [90, 90, 110], 7); c.text(34, yy - 3, f < 1000 ? String(f) : (f / 1000).toFixed(1) + 'k', DIM); }
  secLines(top, SH, false);

  const series = (top, h, arr, lo, hi, col, scalePerSec = true) => {
    let prev = null;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] === null) { prev = null; continue; }
      const px = xOf(scalePerSec ? i + 0.5 : i), py = top + h - 1 - Math.round(Math.max(0, Math.min(1, (arr[i] - lo) / (hi - lo || 1))) * (h - 2));
      if (prev) c.line(prev[0], prev[1], px, py, col);
      prev = [px, py];
    }
  };
  top = panel('LUFS', 100);
  for (const g of [-12, -18, -24, -36]) { const yy = top + 99 - Math.round((g + 48) / 42 * 98); c.hline(X0, yy, PW, GRID, 4); c.text(34, yy - 3, String(g), DIM); }
  series(top, 100, m.curves.lufs, -48, -6, WAVE);
  series(top, 100, m.curves.centroid.map((v) => (v ? Math.log2(v) : null)), Math.log2(100), Math.log2(8000), [250, 193, 39]);
  c.text(4, top + 16, 'centr', [250, 193, 39]); c.text(4, top + 27, '.1-8k', DIM);
  secLines(top, 100, false);

  top = panel('chroma', 12 * 11);
  const bars = m.chromaBars || [];
  for (let i = 0; i < bars.length; i++) {
    const [t0, ch] = bars[i], t1 = i + 1 < bars.length ? bars[i + 1][0] : dur, mx = Math.max(1, ...ch);
    for (let p = 0; p < 12; p++) c.rect(xOf(t0), top + (11 - p) * 11, Math.max(1, xOf(t1) - xOf(t0)), 10, ramp(ch[p] / mx * (ch.some((v) => v) ? 0.95 : 0)));
  }
  for (let p = 0; p < 12; p++) c.text(48, top + (11 - p) * 11 + 1, PC[p], p === 9 ? [255, 255, 90] : DIM);

  top = panel('onsets', 60);
  const mxO = Math.max(8, ...m.curves.onsets);
  m.curves.onsets.forEach((v, i) => { const h = Math.round(v / mxO * 58); c.rect(xOf(i), top + 59 - h, Math.max(1, xOf(i + 1) - xOf(i) - 1), h, [160, 190, 120]); });
  c.text(40, top + 14, String(mxO), DIM);
  secLines(top, 60, false);

  top = panel('sim', 100);
  const cur = m.curves, mxS = Math.max(8, ...cur.speed), eMin = Math.min(...cur.elev), eMax = Math.max(...cur.elev, eMin + 50);
  series(top, 100, cur.elev, eMin, eMax, [110, 130, 90]);
  series(top, 100, cur.speed, 0, mxS, FG);
  cur.air.forEach((v, i) => { if (v > 0) c.rect(xOf(i), top + 2, Math.max(1, xOf(i + 1) - xOf(i)), 3 + Math.round(v * 14), [120, 180, 255]); });
  c.text(4, top + 16, 'speed', FG); c.text(4, top + 27, `0..${Math.round(mxS)}`, DIM); c.text(4, top + 40, 'elev', [110, 130, 90]); c.text(4, top + 52, 'air', [120, 180, 255]);
  secLines(top, 100, false);
  for (let s = 0; s <= dur; s += 10) c.text(xOf(s) - 6, y - 6, String(s), DIM);
  y += 10;

  // self-similarity + bands
  const M = m.structure.matrix || [], n = M.length, S = 280;
  c.text(X0, y, 'self-similarity (bars)', DIM);
  for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) if (n) c.set(X0 + i, y + 12 + j, ramp(M[Math.floor(j / S * n)][Math.floor(i / S * n)] / 99));
  const bx = X0 + S + 40;
  c.text(bx, y, 'band balance (% of power)', DIM);
  BANDS.forEach(([name], i) => { const v = m.timbre.bandsPct[name]; c.text(bx, y + 16 + i * 22, name, FG, 2); c.rect(bx + 90, y + 16 + i * 22, Math.round(v * 3), 14, WAVE); c.text(bx + 96 + Math.round(v * 3), y + 20 + i * 22, v + '%  ' + m.timbre.bandsDb[name] + 'dB', DIM); });
  const ex = bx + 520;
  c.text(ex, y, 'event response: median [chance percentile]', DIM);
  c.text(ex, y + 14, 'event          n  next-onset    accent    dLUFS 1s    dLUFS 8s   change 1s', DIM);
  let row = 0;
  for (const [k, v] of Object.entries(m.eventResponse)) {
    if (k === 'note' || k === 'baseline') continue;
    const f = (a) => (a ? `${a[0]} [${a[1]}]` : '-').padEnd(12);
    c.text(ex, y + 28 + row++ * 12, `${k.padEnd(12)}${String(v.n).padStart(3)}  ${f(v.latency)}${f(v.accent)}${f(v.level1s)}${f(v.level8s)}${f(v.change1s)}`, FG);
  }
  const sc = m.speedCoupling;
  c.text(ex, y + 160, `speed vs onsets r=${sc.onsetDensity.r} (diff ${sc.onsetDensity.diffR})   vs centroid r=${sc.centroid.r} (diff ${sc.centroid.diffR})   vs loudness r=${sc.loudness.r}`, FG);
  return c.png();
}

export function drawOverview(tracks, dist, title = 'ALBUM OVERVIEW') {
  const RH = 150, W = 1800, n = tracks.length;
  const c = new Canvas(W, 60 + n * RH + 40 + 4 * 0 + Math.max(360, n * 30 + 90));
  c.text(20, 12, title, FG, 3);
  c.text(20, 40, 'loudness per second (common scale -48..-6 LUFS), centroid (amber), onsets (green), section lines (blue)   |  bands %  |  chroma (A yellow)', DIM);
  const maxDur = Math.max(...tracks.map((t) => t.m.duration));
  tracks.forEach(({ name, m }, i) => {
    const y = 60 + i * RH;
    c.text(20, y + 8, name, FG, 2);
    const lines = [`${m.level.lufs} LUFS LRA ${m.level.lra}`, `crest ${m.level.crestDb} TP ${m.level.truePeakDb}`, `tempo ${m.rhythm.tempo.estimate}${m.rhythm.tempo.stated ? '/' + m.rhythm.tempo.stated : ''} on ${m.rhythm.onsetsPerSec}/s`, `key ${m.tonal.key.key}`, `A rank ${m.tonal.A.rank}  rep ${m.structure.repetition}`, `clicks ${m.clicks.count} silent ${m.silence.totalSec}s`];
    lines.forEach((l, k) => c.text(20, y + 30 + k * 14, l, DIM));
    const X = 250, PW = 900, xOf = (t) => X + Math.round(t / maxDur * PW), h = RH - 12;
    c.rect(X, y + 4, PW, h, [20, 23, 34]);
    m.curves.onsets.forEach((v, s) => { const hh = Math.round(Math.min(1, v / 16) * 40); c.rect(xOf(s), y + 4 + h - hh, Math.max(1, xOf(s + 1) - xOf(s) - 1), hh, [90, 120, 80]); });
    const series = (arr, lo, hi, col) => { let p = null; arr.forEach((v, s) => { if (v === null) return; const q = [xOf(s + 0.5), y + 4 + h - Math.round(Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * h)]; if (p) c.line(p[0], p[1], q[0], q[1], col); p = q; }); };
    series(m.curves.lufs, -48, -6, WAVE);
    series(m.curves.centroid.map((v) => (v ? Math.log2(v) : null)), Math.log2(100), Math.log2(8000), [250, 193, 39]);
    for (const s of (m.structure.sections || []).slice(1)) c.vline(xOf(s.t), y + 4, h, SEC, 3);
    BANDS.forEach(([b], k) => { const v = m.timbre.bandsPct[b]; c.rect(1180 + k * 40, y + 4 + h - Math.round(v / 100 * h) - 12, 30, Math.round(v / 100 * h) + 1, WAVE); c.text(1180 + k * 40, y + h - 4, b.slice(0, 5), DIM); });
    const ch = m.tonal.chroma, mx = Math.max(...ch, 0.001);
    ch.forEach((v, p) => { const hh = Math.round(v / mx * (h - 14)); c.rect(1440 + p * 28, y + 4 + h - hh - 12, 22, hh + 1, p === 9 ? [255, 235, 90] : [190, 110, 200]); c.text(1442 + p * 28, y + h - 4, PC[p], DIM); });
  });
  if (dist) {
    let y = 60 + n * RH + 20;
    ['total', 'timbre', 'harmony', 'rhythm'].forEach((g, gi) => {
      const ox = 20 + gi * 440, cell = Math.min(46, Math.floor(340 / n));
      c.text(ox, y, g + ' distance (0 = same)', FG, 2);
      dist[g].forEach((row, i) => {
        c.text(ox, y + 40 + i * cell + cell / 2 - 4, String(dist.names[i]).slice(0, 8), DIM);
        row.forEach((v, j) => { const x = ox + 56 + j * cell, yy = y + 40 + i * cell; c.rect(x, yy, cell - 1, cell - 1, ramp(v / 2.5)); c.text(x + 3, yy + cell / 2 - 4, v.toFixed(1), v > 1.6 ? [0, 0, 0] : FG); });
      });
      dist.names.forEach((nm, j) => c.text(ox + 56 + j * cell + 2, y + 28, String(nm).slice(0, Math.max(2, Math.floor(cell / 6) - 1)), DIM));
    });
  }
  return c.png();
}
