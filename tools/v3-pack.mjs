#!/usr/bin/env node
// Blind critic pack: copies chosen renders / shots under neutral names; the key stays outside the pack.
//
//   node tools/v3-pack.mjs --set <label>=<renderDir>[,<shotsDir>] [--set ...] [--level id,..] [--paired] [--no-wav] [--out out/v3]
//
// Writes <out>/pack-<n>/  (A3.wav .png .json, A3-shots/, overview.png) and <out>/pack-<n>.key.json.
// Letter = which --set (order randomised); number = track, shuffled per set (--paired: same number = same track in every set).
// Stripped: level names and ids, seeds, stated BPM and its support scores, section names, the audio log, file dates.
// NOT strippable: the sound itself, and screenshots, whose HUD shows the track name (blind to version only).
import fs from 'node:fs';
import path from 'node:path';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { decodeWav } from './lib/wav.mjs';
import { drawTrack, drawOverview } from './v3-lib/plot.mjs';
import { distanceMatrix } from './v3-lib/analysis.mjs';
import { IDS } from './v3-lib/album.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const val = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const sets = argv.flatMap((a, i) => (a === '--set' ? [argv[i + 1]] : [])).map((s) => {
  const eq = s.indexOf('=');
  const [render, shots] = s.slice(eq + 1).split(',');
  return { label: eq > 0 ? s.slice(0, eq) : render, render: path.resolve(root, render), shots: shots ? path.resolve(root, shots) : null };
});
if (!sets.length) { console.error('usage: v3-pack.mjs --set label=out/v3/render[,out/v3/shots] [--set ...] [--level ids] [--paired]'); process.exit(2); }
const levels = val('--level') ? val('--level').split(',') : IDS;
const outRoot = path.resolve(root, val('--out', 'out/v3'));
fs.mkdirSync(outRoot, { recursive: true });
let n = 1;
while (fs.existsSync(path.join(outRoot, `pack-${n}`)) || fs.existsSync(path.join(outRoot, `pack-${n}.key.json`))) n++;
const dir = path.join(outRoot, `pack-${n}`);
fs.mkdirSync(dir);

const shuffle = (a) => { const o = a.slice(); for (let i = o.length - 1; i > 0; i--) { const j = randomInt(i + 1); [o[i], o[j]] = [o[j], o[i]]; } return o; };
const order = shuffle(sets.map((_, i) => i));
const shared = shuffle(levels);
const key = { pack: n, items: {} };
const made = [];
const EPOCH = new Date(Date.UTC(2000, 0, 1));
const stamp = (f) => fs.utimesSync(f, EPOCH, EPOCH);
let browser = null;

for (const [li, si] of order.entries()) {
  const set = sets[si], letter = String.fromCharCode(65 + li);
  const tracks = argv.includes('--paired') ? shared : shuffle(levels);
  for (const [ti, id] of tracks.entries()) {
    const code = letter + (ti + 1);
    const wav = path.join(set.render, id + '.wav'), json = path.join(set.render, id + '.json');
    const haveAudio = fs.existsSync(wav) && fs.existsSync(json);
    const shotDir = set.shots && path.join(set.shots, id);
    const haveShots = shotDir && fs.existsSync(path.join(shotDir, 'shots.json'));
    if (!haveAudio && !haveShots) { console.warn(`missing: ${set.label} / ${id}`); continue; }
    key.items[code] = { set: set.label, level: id };
    if (haveAudio) {
      const rec = JSON.parse(fs.readFileSync(json, 'utf8'));
      if (!rec.analysis) { console.warn(`not analysed: ${set.label} / ${id}`); continue; }
      key.items[code].seed = rec.seed;
      const m = structuredClone(rec.analysis);
      m.rhythm.tempo = { estimate: m.rhythm.tempo.estimate, candidates: m.rhythm.tempo.candidates };
      m.structure.sections = m.structure.sections.map((s, i) => ({ ...s, name: 'S' + (i + 1) }));
      delete m.barVectors;
      const events = rec.events.filter((e) => ['poi', 'land', 'hit', 'gesture', 'gate-open', 'level-complete', 'skim'].includes(e.type)).map((e) => ({ t: e.t, type: e.type, full: e.full }));
      const { channels: [L, R], sampleRate } = decodeWav(fs.readFileSync(wav));
      fs.copyFileSync(wav, path.join(dir, code + '.wav'));
      fs.writeFileSync(path.join(dir, code + '.png'), drawTrack({ L, R, sr: sampleRate, m, events, title: code, blind: true }));
      fs.writeFileSync(path.join(dir, code + '.json'), JSON.stringify({ code, events, analysis: m }));
      if (argv.includes('--no-wav')) fs.unlinkSync(path.join(dir, code + '.wav')); else stamp(path.join(dir, code + '.wav'));
      stamp(path.join(dir, code + '.png')); stamp(path.join(dir, code + '.json'));
      made.push({ name: code, m });
    }
    if (haveShots) {
      const shots = JSON.parse(fs.readFileSync(path.join(shotDir, 'shots.json'), 'utf8')).shots;
      const sd = path.join(dir, code + '-shots');
      fs.mkdirSync(sd);
      const items = shots.map((s) => { fs.copyFileSync(path.join(shotDir, s.file), path.join(sd, s.file)); stamp(path.join(sd, s.file)); return { file: path.join(sd, s.file), label: s.moment }; });
      const { launch } = await import('./v3-lib/browser.mjs');
      const { contactSheet } = await import('./v3-lib/sheet.mjs');
      browser = browser || await launch();
      await contactSheet(browser, items, path.join(sd, 'sheet.png'), code);
      stamp(path.join(sd, 'sheet.png'));
    }
  }
}
if (browser) await browser.close();
if (made.length > 1) {
  made.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const dist = distanceMatrix(made.map((x) => x.name), made.map((x) => x.m));
  fs.writeFileSync(path.join(dir, 'overview.png'), drawOverview(made, dist, `PACK ${n}`));
  fs.writeFileSync(path.join(dir, 'distance.json'), JSON.stringify(dist));
}
fs.writeFileSync(path.join(outRoot, `pack-${n}.key.json`), JSON.stringify(key, null, 1));
console.log(`${path.relative(root, dir)}: ${Object.keys(key.items).length} items (key: ${path.relative(root, path.join(outRoot, `pack-${n}.key.json`))} — do not give this to reviewers)`);
