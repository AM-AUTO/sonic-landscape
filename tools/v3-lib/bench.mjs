#!/usr/bin/env node
// Audio engine benchmark: render speed (x real time, best of N) and loudness / spectrum of the same music.
//   node tools/v3-lib/bench.mjs [--engine old,new] [--level id,..] [--mode peak,idle] [--reps 3] [--seconds 20]
//                               [--stub 'Stylus;FM;Strings']  (price a voice by removing it)  [--no-sync]
// Writes out/v3/bench/<engine>-<level>.wav for listening.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../lib/serve.mjs';
import { encodeWav } from '../lib/wav.mjs';
import { launch } from './browser.mjs';
import { analyseTrack, BANDS } from './analysis.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const val = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const engines = val('--engine', 'old,new').split(','), levels = val('--level', 'cruachan').split(','), modes = val('--mode', 'peak,idle').split(',');
const reps = Number(val('--reps', 3)), seconds = Number(val('--seconds', 20));
const stubs = val('--stub', '') ? val('--stub', '').split(';').map((x) => x.split('+').filter(Boolean)) : [[]];   // 'Stylus;FM;FM+Acid' = three variants
const sync = !argv.includes('--no-sync');
const outDir = path.join(root, 'out/v3/bench');
fs.mkdirSync(outDir, { recursive: true });
const uploads = new Map();
const { url, close } = await startServer(root, 0, { routes: { '/__upload/*': async (req, res, body, u) => { uploads.set(path.basename(u.pathname), Buffer.from(body)); res.writeHead(200); res.end('ok'); } } });
const browser = await launch();
for (const mode of modes) for (const level of mode === 'idle' ? [levels[0]] : levels) for (const engine of engines) for (const stub of stubs) {
  const runs = [];
  for (let i = 0; i < reps; i++) {
    const page = await browser.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
    page.on('pageerror', (e) => console.log('[pageerror]', e.message));
    await page.goto(url + '/tools/v3-lib/bench-page.html');
    await page.waitForFunction('window.__ready === true');
    runs.push(await page.evaluate((o) => window.bench(o), { engine, mode, level, seconds, stub, sync, upload: mode === 'peak' && i === 0 && !stub.length ? `${engine}-${level}` : null }));
    await page.close();
  }
  const best = Math.max(...runs.map((r) => r.ratio));
  let line = `${stub.length ? 'without ' + stub.join('+') + ': ' : ''}${mode.padEnd(5)} ${level.padEnd(13)} ${engine.padEnd(4)} ${String(best).padStart(6)}x  (runs ${runs.map((r) => r.ratio).join(' ')}; load ${os.loadavg()[0].toFixed(1)})`;
  if (runs[0].errors.length) line += '  ERRORS ' + runs[0].errors[0].split('\n')[0];
  const up = uploads.get(`${engine}-${level}`);
  if (up) {
    uploads.delete(`${engine}-${level}`);
    const f = new Float32Array(up.buffer.slice(up.byteOffset, up.byteOffset + up.byteLength)), n = f.length / 2, L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) { L[i] = f[2 * i]; R[i] = f[2 * i + 1]; }
    fs.writeFileSync(path.join(outDir, `${engine}-${level}.wav`), encodeWav([L, R], 44100, { bits: 16 }));
    const m = analyseTrack(L, R, 44100, {});
    line += `\n      LUFS ${m.level.lufs}  TP ${m.level.truePeakDb}  crest ${m.level.crestDb}  LRA ${m.level.lra}  centroid ${m.timbre.centroidHz}  S/M dB ${m.stereo.sideToMidDb}  low-corr ${m.stereo.below150}  clicks ${m.clicks.count}\n      bands dB  ${BANDS.map(([b]) => b + ' ' + m.timbre.bandsDb[b]).join(', ')}`;
  }
  console.log(line);
}
await browser.close(); await close();
