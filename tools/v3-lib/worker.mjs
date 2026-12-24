// Analysis + plot of one rendered track, off the main thread.
import fs from 'node:fs';
import { parentPort } from 'node:worker_threads';
import { decodeWav } from '../lib/wav.mjs';
import { analyseTrack } from './analysis.mjs';
import { drawTrack } from './plot.mjs';

parentPort.on('message', ({ job, wav, json, png, title }) => {
  try {
    const t0 = Date.now();
    const { channels: [L, R], sampleRate } = decodeWav(fs.readFileSync(wav));
    const rec = JSON.parse(fs.readFileSync(json, 'utf8'));
    const m = analyseTrack(L, R, sampleRate, { bpm: rec.statedBpm, updates: rec.updates, events: rec.events, log: rec.log || [] });
    rec.analysis = m;
    fs.writeFileSync(json, JSON.stringify(rec));
    fs.writeFileSync(png, drawTrack({ L, R, sr: sampleRate, m, events: rec.events, title }));
    parentPort.postMessage({ job, ok: true, m, seconds: (Date.now() - t0) / 1000 });
  } catch (e) { parentPort.postMessage({ job, ok: false, error: String(e.stack || e) }); }
});
