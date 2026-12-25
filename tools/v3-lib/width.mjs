#!/usr/bin/env node
// Stereo width by band (side/mid dB) and mono fold-down loss by band, of the synthetic peak section (bench-page) or of WAV files.
//   node tools/v3-lib/width.mjs [--level id,..] [--diag name,..] [--seconds 12]     diag: full, ungoverned (the old static 1.35), width1, noreverb, nodelay, dry, stubbed, ch:<channel>
//   node tools/v3-lib/width.mjs --wav file.wav ..
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../lib/serve.mjs';
import { launch } from './browser.mjs';
import { widthReport, formatWidth } from './stereo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const val = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const wavs = argv.includes('--wav') ? argv.slice(argv.indexOf('--wav') + 1) : null;
if (wavs) {
  for (const f of wavs) {
    const b = fs.readFileSync(f);
    let p = 12, fmt = null, data = null;
    while (p + 8 <= b.length) { const id = b.toString('ascii', p, p + 4), n = b.readUInt32LE(p + 4); if (id === 'fmt ') fmt = { ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) }; if (id === 'data') data = b.subarray(p + 8, p + 8 + n); p += 8 + n + (n & 1); }
    const bytes = fmt.bits / 8, n = Math.floor(data.length / bytes / fmt.ch), L = new Float32Array(n), R = new Float32Array(n);
    const read = (o) => (fmt.bits === 16 ? data.readInt16LE(o) / 32768 : fmt.bits === 24 ? data.readIntLE(o, 3) / 8388608 : data.readFloatLE(o));
    for (let i = 0; i < n; i++) { L[i] = read(i * bytes * fmt.ch); R[i] = read(i * bytes * fmt.ch + bytes); }
    console.log(path.basename(f).padEnd(22) + formatWidth(widthReport(L, R, fmt.sr)));
  }
  process.exit(0);
}
const levels = val('--level', 'cairngorm').split(','), diags = val('--diag', 'full').split(','), seconds = Number(val('--seconds', 12));
const uploads = new Map();
const { url, close } = await startServer(root, 0, { routes: { '/__upload/*': async (req, res, body, u) => { uploads.set(path.basename(u.pathname), Buffer.from(body)); res.writeHead(200); res.end('ok'); } } });
const browser = await launch();
const STUB = ['Stylus', 'FM', 'Acid', 'Strings', 'Breaks', 'Keys', 'PSG', 'Tape', 'Cloud'];
for (const level of levels) for (const d of diags) {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(url + '/tools/v3-lib/bench-page.html');
  await page.waitForFunction('window.__ready === true');
  const diag = d === 'noreverb' ? { rwet: 0 } : d === 'nodelay' ? { dwet: 0 } : d === 'dry' ? { rwet: 0, dwet: 0 } : d === 'width1' ? { width: 1, govern: false } : d === 'ungoverned' ? { width: 1.35, govern: false } : d.startsWith('ch:') ? { only: d.slice(3).split('+').map((c) => 'v3-' + c).concat(d.includes('tape') ? ['v3tape'] : []) } : null;
  const r = await page.evaluate((o) => window.bench(o), { engine: 'new', level, seconds, upload: 'w', diag, stub: d === 'stubbed' ? STUB : [] });
  await page.close();
  const b = uploads.get('w'), f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), n = f.length / 2, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; R[i] = f[2 * i + 1]; }
  console.log(`${level.padEnd(13)}${d.padEnd(12)}` + formatWidth(widthReport(L, R, 44100)) + (r.errors.length ? '  ERR ' + r.errors[0].split('\n')[0] : ''));
}
await browser.close(); await close();
