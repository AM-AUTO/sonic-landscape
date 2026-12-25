#!/usr/bin/env node
// Plays whole glens in real time with sound on (so the beat reaches the physics) and says whether each one finishes.
//   node tools/v3-live-full.mjs [id,id]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './lib/serve.mjs';
import { launch } from './v3-lib/browser.mjs';
import { IDS } from './v3-lib/album.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const want = process.argv[2] ? process.argv[2].split(',') : IDS;
const server = await startServer(root), browser = await launch(); let bad = 0;
for (const id of want) {
  const page = await browser.newPage({ viewport: { width: 768, height: 432 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.url}/index.html?level=${IDS.indexOf(id)}&autopilot=1&fresh=1`);
  await page.mouse.click(384, 216);
  await page.waitForFunction("window.__contours.ui.screen === 'play' && window.__contours.audio", null, { timeout: 60000, polling: 200 });
  const a = await page.evaluate(() => [performance.now(), window.__contours.audio.ctx.currentTime]);
  const done = await page.waitForFunction("window.__contours.ui.screen === 'complete'", null, { timeout: 330000, polling: 250 }).then(() => true, () => false);
  const b = await page.evaluate(() => ({ w: performance.now(), a: window.__contours.audio.ctx.currentTime, beat: window.__contours.game.state.beat, t: window.__contours.game.state.t, err: window.__contours.audio.errors?.length ?? 0 }));
  if (!done || errors.length || b.err) bad++;
  console.log(id.padEnd(13), done ? 'finished' : 'STUCK', `sim ${b.t.toFixed(0)}s`, `audio clock ${((b.a - a[1]) / ((b.w - a[0]) / 1000)).toFixed(3)}`, `beat ${typeof b.beat === 'number' ? 'on' : b.beat}`, `errors ${b.err + errors.length}`);
  await page.close();
}
await browser.close(); process.exit(bad ? 1 : 0);
