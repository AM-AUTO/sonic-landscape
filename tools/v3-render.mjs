#!/usr/bin/env node
// The team's ears, part 1: render each track as played by the autopilot and measure it.
//
//   node tools/v3-render.mjs [--level id,..] [--seconds 120] [--seed 1] [--parallel 2] [--solo ch,.. | --stems] [--twin]
//                            [--verify-replay] [--half 1|2] [--report] [--out out/v3/render]
//
// A finished level plays on through its record (14 s; the album record after the last side) and a 6 s run-out.
// Full album in two processes:  --half 1 --parallel 1  and  --half 2 --parallel 1  into the same --out, then --report.
// --half    that half of the album by level id (album-half<n>.json/png)
// --report  no rendering: album.json/png and the table from the <id>.json already in --out
//
// Writes <id>.wav (16-bit), <id>.json (performance record + .analysis), <id>.png, plus album.json / album.png.
// --stems   replays the recorded state stream once per audio channel: <id>.stem-<ch>.wav; .stem-_rest = whatever bypasses channels.
//           Master bus (limiter, leveller) is non-linear, so stems do not sum exactly to the mix.
// --twin    second performance with seed+1 (<id>.seed<n>.*) and a run-to-run difference report.
// --verify-replay  replays with all channels and reports the difference from the mix (is the replay faithful?).
// Exit 1 if a render or analysis failed, or the audio layer / page logged errors.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { startServer } from './lib/serve.mjs';
import { encodeWav, decodeWav } from './lib/wav.mjs';
import { launch } from './v3-lib/browser.mjs';
import { distanceMatrix, compareRuns } from './v3-lib/analysis.mjs';
import { drawOverview } from './v3-lib/plot.mjs';
import { loudness, db } from './v3-lib/dsp.mjs';
import { IDS, BPM, HALVES } from './v3-lib/album.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const val = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const half = val('--half') ? Number(val('--half')) : null;
if (half !== null && !HALVES[half - 1]) { console.error('--half is 1 or 2'); process.exit(2); }
const levels = val('--level') ? val('--level').split(',') : half ? HALVES[half - 1] : IDS;
const report = flag('--report'), albumName = half ? `album-half${half}` : 'album';
for (const l of levels) if (!IDS.includes(l)) { console.error('unknown level ' + l + ' (' + IDS.join(', ') + ')'); process.exit(2); }
const seconds = Number(val('--seconds', 120)), seed = Number(val('--seed', 1)), parallel = Math.max(1, Number(val('--parallel', 2)));
const outDir = path.resolve(root, val('--out', 'out/v3/render'));
fs.mkdirSync(outDir, { recursive: true });
const t0 = Date.now();

const uploads = new Map();
const { url, close } = await startServer(root, 0, { routes: { '/__upload/*': async (req, res, body, u) => { uploads.set(decodeURIComponent(path.basename(u.pathname)), Buffer.from(body)); res.writeHead(200); res.end('ok'); } } });
const browser = report ? null : await launch();
const failures = [];

/** take an uploaded interleaved float render and write it as WAV; returns the channels */
function take(name) {
  const up = uploads.get(name);
  if (!up) throw new Error('no upload for ' + name);
  uploads.delete(name);
  const f = new Float32Array(up.buffer.slice(up.byteOffset, up.byteOffset + up.byteLength));
  const n = f.length / 2, L = new Float32Array(n), R = new Float32Array(n);
  let over = 0;
  for (let i = 0; i < n; i++) { L[i] = f[2 * i]; R[i] = f[2 * i + 1]; if (Math.abs(L[i]) > 1 || Math.abs(R[i]) > 1) over++; }
  fs.writeFileSync(path.join(outDir, name + '.wav'), encodeWav([L, R], 44100, { bits: 16 }));
  return { L, R, over };
}

// ---- analysis workers
const workers = Array.from({ length: report ? 0 : Math.min(2, levels.length * (flag('--twin') ? 2 : 1)) }, () => new Worker(new URL('./v3-lib/worker.mjs', import.meta.url)));
const idle = workers.slice(), queue = [], pending = [];
function pump() {
  while (idle.length && queue.length) {
    const w = idle.pop(), { msg, resolve } = queue.shift();
    w.once('message', (r) => { idle.push(w); resolve(r); pump(); });
    w.postMessage(msg);
  }
}
const analyse = (msg) => { const p = new Promise((resolve) => { queue.push({ msg, resolve }); pump(); }); pending.push(p); return p; };

const jobs = [];
if (!report) for (const id of levels) { jobs.push({ id, seed, name: id }); if (flag('--twin')) jobs.push({ id, seed: seed + 1, name: `${id}.seed${seed + 1}` }); }
const results = new Map();
/** routes of the other sides, for the album record after the last one */
const routes = () => Object.fromEntries(IDS.flatMap((id) => { try { const r = JSON.parse(fs.readFileSync(path.join(outDir, id + '.json'), 'utf8')).route; return r ? [[id, r]] : []; } catch (e) { return []; } }));
let next = 0;

async function runner() {
  const page = await browser.newPage();
  const logs = [];
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || /state is bad|BiquadFilter|non-finite/i.test(t)) logs.push(t); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + (e.stack || e.message)));
  page.on('requestfailed', (r) => logs.push('requestfailed: ' + r.url()));
  while (next < jobs.length) {
    const job = jobs[next++];
    try {
      await page.goto(url + '/tools/v3-lib/render-page.html');
      await page.waitForFunction('window.__ready === true', null, { timeout: 30000 });
      const w0 = Date.now();
      const rec = await page.evaluate(([i, o]) => window.perform(i, o), [job.id, { seconds, seed: job.seed, name: job.name, routes: routes() }]);
      const { L, R, over } = take(job.name);
      rec.statedBpm = BPM[job.id];
      rec.samplesOver0dBFS = over;
      rec.consoleErrors = logs.splice(0);
      for (const e of [...rec.errors, ...rec.consoleErrors]) failures.push(`${job.name}: ${String(e).split('\n')[0]}`);
      const json = path.join(outDir, job.name + '.json');
      fs.writeFileSync(json, JSON.stringify(rec));
      console.log(`rendered ${job.name.padEnd(20)} ${rec.seconds.toFixed(0)} s (${(rec.seconds / rec.wallSeconds).toFixed(2)}x) in ${((Date.now() - w0) / 1000).toFixed(1)} s${rec.completeT ? `  complete at ${rec.completeT.toFixed(0)} s` : ''}${rec.gateOpen ? '' : '  (gate not opened)'}`);
      analyse({ job: job.name, wav: path.join(outDir, job.name + '.wav'), json, png: path.join(outDir, job.name + '.png'), title: `${job.id}  seed ${job.seed}` }).then((r) => {
        if (r.ok) results.set(job.name, { id: job.id, name: job.name, rec, m: r.m });
        else failures.push(`${job.name}: analysis failed: ${r.error}`);
      });

      if (flag('--verify-replay') && job.seed === seed) {
        await page.evaluate(([n]) => window.replay(null, n), [job.name + '.replay']);
        const b = take(job.name + '.replay');
        let d = 0, s = 0;
        for (let i = 0; i < Math.min(L.length, b.L.length); i++) { d += (L[i] - b.L[i]) ** 2 + (R[i] - b.R[i]) ** 2; s += L[i] ** 2 + R[i] ** 2; }
        console.log(`replay check ${job.id}: residual ${(10 * Math.log10(d / (s || 1) + 1e-20)).toFixed(1)} dB re mix (length ${L.length} vs ${b.L.length})`);
        fs.unlinkSync(path.join(outDir, job.name + '.replay.wav'));
      }
      const solo = val('--solo') ? val('--solo').split(',') : null;
      if (job.seed === seed && (solo || flag('--stems'))) {
        const unknown = (solo || []).filter((c) => !rec.channels.includes(c));
        if (unknown.length) failures.push(`${job.id}: no channel ${unknown.join(',')} (channels: ${rec.channels.join(' ')})`);
        const list = flag('--stems') ? [...rec.channels.map((c) => [`stem-${c}`, [c]]), ['stem-_rest', []]] : [[`solo-${solo.join('+')}`, solo]];
        const table = [];
        for (const [suffix, chs] of list) {
          const name = `${job.id}.${suffix}`;
          await page.evaluate(([c, n]) => window.replay(c, n), [chs, name]);
          const s = take(name);
          let pk = 0; for (let i = 0; i < s.L.length; i++) pk = Math.max(pk, Math.abs(s.L[i]), Math.abs(s.R[i]));
          table.push([suffix, +loudness(s.L, s.R, 44100).integrated.toFixed(1), +db(pk).toFixed(1)]);
        }
        console.log(`${job.id} stems (LUFS, peak dB):  ` + table.map(([n, l, p]) => `${n.replace('stem-', '')} ${l}/${p}`).join('  '));
      }
    } catch (e) {
      failures.push(`${job.name}: ${String(e.message || e).split('\n').slice(0, 4).join(' | ')}`);
      logs.splice(0).forEach((l) => failures.push(`${job.name}: ${l.split('\n')[0]}`));
    }
  }
  await page.close();
}
await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, runner));
await Promise.all(pending);
if (browser) await browser.close();
await close();
await Promise.all(workers.map((w) => w.terminate()));

// ---- album report
if (report) for (const id of levels) {
  try { const rec = JSON.parse(fs.readFileSync(path.join(outDir, id + '.json'), 'utf8')); if (rec.analysis) results.set(id, { id, name: id, rec, m: rec.analysis }); else failures.push(id + ': no analysis in its json'); } catch (e) { failures.push(`${id}: ${e.message}`); }
}
const done = levels.map((id) => results.get(id)).filter(Boolean);
const f = (v, w) => String(v ?? '-').padStart(w);
console.log('\nlevel         dur   LUFS  LRA  crest    TP  clk  gap_s lowLR  cent   on/s  bpm(est/stated sup grid8)  key            A(rank share)  rep');
for (const { name, m } of done) {
  const t = m.rhythm.tempo;
  console.log(name.padEnd(12) + f(m.duration.toFixed(0), 5) + f(m.level.lufs, 7) + f(m.level.lra, 5) + f(m.level.crestDb, 6) + f(m.level.truePeakDb, 7) + f(m.clicks.count, 5) + f(m.silence.totalSec, 6) + f(m.stereo.below150, 6) + f(m.timbre.centroidHz, 6) + f(m.rhythm.onsetsPerSec, 6) + `  ${f(t.estimate, 5)}/${String(t.stated).padEnd(4)} ${f(t.statedSupport, 4)} ${f(t.gridCoherence8, 4)}    ` + m.tonal.key.key.padEnd(15) + f(m.tonal.A.rank, 3) + f(m.tonal.A.share, 7) + f(m.structure.repetition, 7));
}
const album = { seed, seconds, tracks: done.map(({ id, m, rec }) => ({ id, level: m.level, silence: m.silence, clicks: m.clicks.count, stereo: m.stereo, timbre: m.timbre, tonal: m.tonal, rhythm: m.rhythm, repetition: m.structure.repetition, speedCoupling: m.speedCoupling, eventResponse: m.eventResponse, completeT: rec.completeT, updateMs: rec.updateMs })) };
let dist = null;
if (done.length > 1) {
  dist = album.distance = distanceMatrix(done.map((d) => d.name), done.map((d) => d.m));
  console.log('\ndistance (total):      ' + dist.names.map((n) => n.slice(0, 7).padStart(8)).join(''));
  dist.total.forEach((row, i) => console.log(dist.names[i].padEnd(22) + row.map((v) => f(v.toFixed(2), 8)).join('')));
}
if (flag('--twin')) {
  album.twins = {};
  for (const { id, m } of done) {
    const b = results.get(`${id}.seed${seed + 1}`);
    if (!b) continue;
    const c = album.twins[id] = compareRuns(m, b.m);
    console.log(`two runs of ${id} (seed ${seed} vs ${seed + 1}): same-bar/unrelated-bar ${c.sameBarVsUnrelated} (0 identical, 1 unrelated), chroma diff/bar ${c.chromaDiffPerBar}, feature distance ${c.features}`);
  }
}
if (done.length) {
  fs.writeFileSync(path.join(outDir, albumName + '.json'), JSON.stringify(album, null, 1));
  fs.writeFileSync(path.join(outDir, albumName + '.png'), drawOverview(done, dist, `ALBUM OVERVIEW  seed ${seed}`));
}
console.log(`\n${done.length}/${levels.length} tracks in ${((Date.now() - t0) / 1000).toFixed(0)} s -> ${path.relative(root, outDir)}`);
if (failures.length) console.log('FAILURES\n - ' + [...new Set(failures)].slice(0, 40).join('\n - '));
process.exit(failures.length ? 1 : 0);
