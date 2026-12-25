#!/usr/bin/env node
// Plays the last side in real time with sound on and logs what the album record shows against what the music is playing.
//   node tools/v3-finale-live.mjs [--out out/v3/finale]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './lib/serve.mjs';
import { launch } from './v3-lib/browser.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--out'), out = path.resolve(root, i > 0 ? process.argv[i + 1] : 'out/v3/finale');
fs.mkdirSync(out, { recursive: true });
const server = await startServer(root), browser = await launch();
const base = server.url || `http://127.0.0.1:${server.port}`;
const page = await browser.newPage({ viewport: { width: 768, height: 432 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${base.replace(/\/$/, '')}/index.html?level=7&autopilot=1&fresh=1`);
await page.mouse.click(384, 216);
const t0 = Date.now(), rows = []; let last = '', seen = false;
while (Date.now() - t0 < 330000) {
  const s = await page.evaluate(() => { const c = window.__contours; return { screen: c.ui.screen, cue: c.audio?.finaleCue?.() ?? null, shown: c.ui.record?.cue ?? null, t: c.game.state?.t }; });
  const k = `${s.screen}|${s.cue ? s.cue.part + (s.cue.levelId ?? '') : '-'}|${s.shown ? s.shown.part + (s.shown.levelId ?? '') : '-'}`;
  if (k !== last) { last = k; const at = ((Date.now() - t0) / 1000).toFixed(1); rows.push(`${at}s ${k}`); console.log(at, k); if (s.cue) await page.screenshot({ path: path.join(out, `${String(rows.length).padStart(2, '0')}.png`) }); }
  if (s.screen === 'record') seen = true;
  if (seen && s.screen === 'complete') break;
  await page.waitForTimeout(100);
}
console.log('audio errors', await page.evaluate(() => window.__contours.audio?.errors?.length ?? 'none'), 'page errors', errors.length, 'finished', last.startsWith('complete'));
await browser.close(); (server.close || server.stop)?.call(server); process.exit(0);
