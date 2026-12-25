#!/usr/bin/env node
// Renders every v3 voice / patch through the real engine in headless Chromium.
//   node tools/v3-voices.mjs [filter ...] [--engine]     (substring match on job names; --engine = real engine for all)
// Jobs render through a dry rig with the master's gain staging; mix_levels / full / baseline / cloud use the real v3 engine. The
// DSP cores' own CPU share is measured in Node (v3-voices.cpu.mjs).
// Writes out/v3/voices/<job>.wav + <job>.png (spectrogram 40 Hz–16 kHz log, gridlines 100 / 1k / 5k; waveform below)
// and stats.json; prints peak, RMS (of the sounding part), crest, centroid, DC, NaN and render time / real time.
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { startServer } from './lib/serve.mjs';
import { encodeWav, fft } from './lib/wav.mjs';
import { measureCores } from './v3-voices.cpu.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'out', 'v3', 'voices');
fs.mkdirSync(outDir, { recursive: true });
const args = process.argv.slice(2);
const real = args.includes('--engine');
const filters = args.filter((a) => !a.startsWith('--'));

async function loadPlaywright() {
  try { return await import('playwright'); } catch (e) { /* global install */ }
  const g = execSync('npm root -g').toString().trim();
  return createRequire(path.join(g, 'playwright', 'package.json'))(path.join(g, 'playwright'));
}
function findChromium() {
  const base = '/opt/pw-browsers';
  if (!fs.existsSync(base)) return undefined;
  for (const d of fs.readdirSync(base).filter((x) => x.startsWith('chromium-'))) {
    const p = path.join(base, d, 'chrome-linux', 'chrome');
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

// ---- png
const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const RAMP = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
const ramp = (x) => { x = Math.max(0, Math.min(1, x)) * (RAMP.length - 1); const i = Math.floor(x), f = x - i, a = RAMP[i], b = RAMP[Math.min(RAMP.length - 1, i + 1)]; return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * f)); };

function spectrogram(mono, sr, file, { W = 900, N = 4096 } = {}) {
  const SH = 300, RH = 80, H = SH + RH;
  const img = Buffer.alloc(W * H * 3);
  const put = (x, y, c) => { const o = (y * W + x) * 3; img[o] = c[0]; img[o + 1] = c[1]; img[o + 2] = c[2]; };
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)));
  const fLo = 40, fHi = Math.min(16000, sr / 2), n = mono.length;
  const yOf = (f) => Math.round(SH - 1 - (Math.log(f / fLo) / Math.log(16000 / fLo)) * SH);
  for (let x = 0; x < W; x++) {
    const c = Math.floor((x + 0.5) / W * n);
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) { const j = c - N / 2 + i; re[i] = j >= 0 && j < n ? mono[j] * win[i] : 0; }
    fft(re, im);
    for (let y = 0; y < SH; y++) {
      const f0 = fLo * Math.pow(16000 / fLo, (SH - 1 - y) / SH), f1 = fLo * Math.pow(16000 / fLo, (SH - y) / SH);
      if (f0 >= fHi) continue;
      const b0 = Math.max(1, Math.floor(f0 / sr * N)), b1 = Math.max(b0, Math.ceil(f1 / sr * N) - 1);
      let m = 0;
      for (let b = b0; b <= b1 && b < N / 2; b++) m = Math.max(m, re[b] * re[b] + im[b] * im[b]);
      const db = 10 * Math.log10(m + 1e-14) - 20 * Math.log10(N / 4);
      put(x, y, ramp(Number.isFinite(db) ? (db + 95) / 80 : 1));
    }
    for (const f of [100, 1000, 5000]) if (x % 8 < 3 && f < fHi) put(x, yOf(f), [70, 190, 190]);
    // waveform (min / max of the column), full scale = ±0.7
    const i0 = Math.floor(x / W * n), i1 = Math.max(i0 + 1, Math.floor((x + 1) / W * n));
    let lo = 0, hi = 0;
    for (let i = i0; i < i1 && i < n; i++) { lo = Math.min(lo, mono[i]); hi = Math.max(hi, mono[i]); }
    const mid = SH + RH / 2, k = (RH / 2 - 2) / 0.7;
    for (let y = Math.max(SH, Math.round(mid - hi * k)); y <= Math.min(H - 1, Math.round(mid - lo * k)); y++) put(x, y, [220, 220, 220]);
    put(x, SH, [90, 90, 90]);
  }
  // second ticks
  for (let s = 0; s < n / sr; s++) { const x = Math.floor(s * sr / n * W); for (let y = SH; y < SH + 8; y++) put(x, y, [70, 190, 190]); }
  fs.writeFileSync(file, png(W, H, img));
}

function stats(chs, sr) {
  const n = chs[0].length;
  let peak = 0, nan = 0, dc = [0, 0];
  for (let c = 0; c < chs.length; c++) for (let i = 0; i < n; i++) {
    const x = chs[c][i];
    if (!Number.isFinite(x)) { nan++; continue; }
    if (Math.abs(x) > peak) peak = Math.abs(x);
    dc[c] += x;
  }
  // RMS of the sounding part: 100 ms windows within 30 dB of the loudest
  const w = Math.floor(sr * 0.1), e = [];
  for (let i = 0; i + w <= n; i += w) { let s = 0; for (const ch of chs) for (let j = i; j < i + w; j++) s += ch[j] * ch[j]; e.push(s / (w * chs.length)); }
  const max = Math.max(...e, 1e-20), act = e.filter((v) => v > max / 1000);
  const rms = Math.sqrt(act.reduce((a, b) => a + b, 0) / Math.max(1, act.length));
  // centroid (power weighted) of the mono sum
  const N = 2048, re = new Float64Array(N), im = new Float64Array(N);
  let num = 0, den = 0, loE = 0, hiE = 0;
  for (let s = 0; s + N <= n; s += N) {
    for (let i = 0; i < N; i++) { re[i] = 0.5 * (chs[0][s + i] + (chs[1] || chs[0])[s + i]) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))); im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) { const p = re[k] * re[k] + im[k] * im[k], f = k * sr / N; num += f * p; den += p; if (f < 80) loE += p; if (f > 5000) hiE += p; }
  }
  const db = (x) => 20 * Math.log10(Math.max(1e-10, x));
  return {
    peak: db(peak), rms: db(rms), crest: db(peak) - db(rms), centroid: den ? num / den : 0, nan,
    dc: Math.max(...dc.map((v) => Math.abs(v / n))), sub80: den ? loE / den : 0, over5k: den ? hiE / den : 0,
  };
}

const results = {};
const data = {};
const { url, close } = await startServer(root, 0, {
  routes: {
    '/__upload/*': async (req, res, body, u) => {
      const name = path.basename(u.pathname), nch = Number(u.searchParams.get('ch') || 2), sr = Number(u.searchParams.get('sr') || 44100);
      const f = new Float32Array(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
      const chs = Array.from({ length: nch }, () => new Float32Array(f.length / nch));
      for (let i = 0; i < f.length / nch; i++) for (let c = 0; c < nch; c++) chs[c][i] = f[i * nch + c];
      data[name] = { chs, sr };
    },
  },
});
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ executablePath: findChromium(), args: ['--autoplay-policy=no-user-gesture-required'] });
const errors = []; let curJob = '';
let page = null, used = 0;
/** a fresh page every few jobs: finished offline contexts are not reclaimed quickly enough otherwise */
async function freshPage() {
  if (page && used++ < 8) return page;
  if (page) await page.close();
  used = 0;
  page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(curJob + ': ' + m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${url}/tools/v3-voices.html`);
  await page.waitForFunction(() => window.v3, null, { timeout: 15000 });
  return page;
}
const started = Date.now();
try {
  await freshPage();
  const all = await page.evaluate(() => window.v3.jobs);
  const jobs = filters.length ? all.filter((j) => filters.some((f) => j.includes(f))) : all;
  if (!filters.length || filters.includes('raw')) {
    const r = await page.evaluate(() => window.v3.raw());
    console.log('bake ms:', Object.entries(r).filter(([k]) => k !== 'materialOrder').map(([k, v]) => `${k} ${v.toFixed(0)}`).join('  '), '| material order:', r.materialOrder.join(' '));
  }
  console.log('job'.padEnd(20), 'peak   rms    crest  centroid  DC       NaN  <80%  >5k%  render×RT setup ms');
  for (const name of [...jobs, ...Object.keys(data)]) {
    let timing = null; curJob = name;
    if (!data[name]) timing = await (await freshPage()).evaluate(([n, r]) => window.v3.render(n, r), [name, real]);
    const d = data[name];
    if (!d) continue;
    const s = stats(d.chs, d.sr);
    if (timing) { s.cpu = timing.renderMs / 1000 / timing.seconds; s.setupMs = timing.setupMs; }
    results[name] = s;
    fs.writeFileSync(path.join(outDir, name + '.wav'), encodeWav(d.chs, d.sr));
    const mono = d.chs.length > 1 ? d.chs[0].map((x, i) => (x + d.chs[1][i]) / 2) : d.chs[0];
    spectrogram(mono, d.sr, path.join(outDir, name + '.png'), { N: d.sr < 30000 ? 1024 : 2048 });
    console.log(name.padEnd(20), s.peak.toFixed(1).padStart(5), s.rms.toFixed(1).padStart(6), s.crest.toFixed(1).padStart(6), s.centroid.toFixed(0).padStart(8),
      s.dc.toExponential(1).padStart(9), String(s.nan).padStart(4), (100 * s.sub80).toFixed(0).padStart(5), (100 * s.over5k).toFixed(0).padStart(5),
      timing ? s.cpu.toFixed(3).padStart(8) : ''.padStart(8), timing ? s.setupMs.toFixed(0).padStart(6) : '');
    for (const [label, t0, t1] of (timing && timing.marks) || []) {
      const part = stats(d.chs.map((c) => c.subarray(Math.floor(t0 * d.sr), Math.floor(t1 * d.sr))), d.sr);
      console.log(`   ${label.padEnd(17)}`, part.peak.toFixed(1).padStart(5), part.rms.toFixed(1).padStart(6), part.crest.toFixed(1).padStart(6), part.centroid.toFixed(0).padStart(8));
    }
  }
  const f = path.join(outDir, 'stats.json');
  const prev = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {};
  fs.writeFileSync(f, JSON.stringify({ ...prev, ...results }, null, 1));
  if (!filters.length || filters.includes('cpu')) {
    const c = measureCores(8);
    console.log('\nDSP cores, share of one CPU in real time:', c.parts.map((p) => `${p.name} ${(p.share * 100).toFixed(1)}%`).join(', '), `| total ${(c.total * 100).toFixed(1)}%`);
  }
  if (results.dryfull) console.log(`all voices at once, dry, in the browser: ${(results.dryfull.cpu * 100).toFixed(1)}% of real time (native graph + worklets, on a shared machine)`);
  if (results.full && results.baseline) console.log(`\nfull set ${(results.full.cpu * 100).toFixed(1)}% of real time; engine alone ${(results.baseline.cpu * 100).toFixed(1)}%; voices ${((results.full.cpu - results.baseline.cpu) * 100).toFixed(1)}%`);
} finally {
  if (errors.length) console.log('\nconsole:', [...new Set(errors)].slice(0, 12).join('\n  '));
  console.log(`${((Date.now() - started) / 1000).toFixed(0)} s`);
  await browser.close();
  await close();
}
