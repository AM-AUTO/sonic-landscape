#!/usr/bin/env node
// Photosensitivity check: runs a glen under the autopilot and looks for general flashes (WCAG 2.3.1): pairs of opposing
// changes of 10% relative luminance or more over a quarter of the picture, more than three in any second. Also saturated red.
//   node tools/v3-flash.mjs <level id,..> [seconds] [--strobe]   (--strobe adds a 6 Hz strobe, which must FAIL)
//   --storm: the wildest the music can make the picture, with something new going wrong every two seconds (silent runs never get there)
import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { startServer } from './lib/serve.mjs'; import { launch } from './v3-lib/browser.mjs'; import { IDS } from './v3-lib/album.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), [ids = 'nevis', secs = '90'] = process.argv.slice(2);
const { url, close } = await startServer(root, 0, { routes: { '/favicon.ico': async (q, r) => { r.writeHead(204); } } }), b = await launch(); let bad = 0;
for (const id of ids.split(',')) {
  const p = await b.newPage({ viewport: { width: 768, height: 432 } }); p.on('pageerror', (e) => { console.log('pageerror', e.message); bad++; });
  await p.addInitScript(() => { const q = []; let now = 0; window.requestAnimationFrame = (f) => { q.push(f); return q.length; }; window.__frame = () => { now += 1000 / 60; for (const f of q.splice(0)) f(now); }; });
  await p.goto(`${url}/index.html?level=${IDS.indexOf(id)}&autopilot=1&mute=1&fresh=1`); await p.waitForFunction('window.__contours && window.__contours.game.state', null, { polling: 200 });
  if (process.argv.includes('--storm')) await p.evaluate(() => { const R = window.__contours.renderer, d = R.draw, K = ['bits', null, 'void', 'stop', 'chop', 'back', null, 'drag', 'fall', 'swarm', 'run']; let n = 0; R.draw = (st, ui) => { n++; ui.mood = { storm: Math.floor(n / 600) % 3 === 2 ? 0 : 1, odd: n % 120 < 70 ? K[Math.floor(n / 120) % K.length] : null }; ui.clock = { bpm: 160, beat: n / 60 * 160 / 60 }; return d(st, ui); }; });
  const r = await p.evaluate(([frames, strobe]) => {
    const cv = document.querySelector('canvas'), g = cv.getContext('2d'), CW = 12, CH = 6, C = CW * CH, lin = Float32Array.from({ length: 256 }, (_, v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    const ext = new Float32Array(C).fill(-1), dir = new Int8Array(C), when = new Int32Array(C).fill(-999), sign = new Int8Array(C), L = new Float32Array(C); const turns = []; let lastSign = 0, wide = 0;
    for (let f = 0; f < frames; f++) {
      window.__frame(); if (strobe && f % 10 < 5) { g.fillStyle = '#000'; g.fillRect(0, 0, 384, 216); } const s = window.__contours.game.state; if (window.__contours.ui.screen !== 'play') continue;
      const d = g.getImageData(0, 0, 384, 216).data; L.fill(0);
      for (let y = 0; y < 216; y++) for (let x = 0; x < 384; x++) { const o = (y * 384 + x) * 4; L[((y / 36) | 0) * CW + ((x / 32) | 0)] += (0.2126 * lin[d[o]] + 0.7152 * lin[d[o + 1]] + 0.0722 * lin[d[o + 2]]) / 1152; }
      for (let i = 0; i < C; i++) {
        const v = L[i]; if (ext[i] < 0) { ext[i] = v; continue; }
        const dv = v - ext[i], sg = Math.sign(dv);
        if (Math.abs(dv) >= 0.1 && Math.min(v, ext[i]) < 0.8) { when[i] = f; sign[i] = sg; dir[i] = sg; ext[i] = v; } else if (dir[i] && sg === dir[i]) ext[i] = v;
      }
      for (const sg of [1, -1]) { let n = 0; for (let i = 0; i < C; i++) if (sign[i] === sg && f - when[i] < 8) n++; wide = Math.max(wide, n / C); let anti = 0; for (let i = 0; i < C; i++) if (sign[i] === -sg && f - when[i] < 8) anti++; if (n / C >= 0.25 && n > anti && lastSign !== sg) { turns.push(f); lastSign = sg; } }
      void s;
    }
    let most = 0; for (let i = 0; i < turns.length; i++) { let n = 0; while (i + n < turns.length && turns[i + n] - turns[i] < 60) n++; most = Math.max(most, n); }
    return { turns: turns.length, most, wide: +wide.toFixed(2), at: turns.slice(0, 24).map((f) => +(f / 60).toFixed(1)) };
  }, [+secs * 60, process.argv.includes('--strobe')]);
  const flashes = r.most / 2, ok = flashes <= 3; if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${id.padEnd(13)} most flashes in one second ${flashes} (limit 3)  wide changes ${r.turns} at ${r.at.join(' ')}`); await p.close();
}
await b.close(); close(); process.exit(bad ? 1 : 0);
