// Records a stretch of rolling in each of Corryvreckan's five places as control signals for the patch desk. node tools/desk/ride.mjs
import { writeFileSync } from 'node:fs';
import { LEVELS } from '../../src/world/levels/index.js';
import { buildWorld } from '../../src/world/terrain.js';
import { Game } from '../../src/game/sim.js';
import { Autopilot } from '../../src/game/autopilot.js';
const ids = LEVELS.map((l) => l.id), SEC = 28, w = buildWorld(LEVELS[0]), level = LEVELS[0], frames = [], events = [], cuts = [];
let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const DRY = (x, y) => ![4, 7, 8].includes(w.coverAt(x, y));
function stretch(z, tries) {
  let best = null;
  for (let q = 0; q < tries; q++) {
    const pick = (r) => { for (let i = 0; i < 80; i++) { const a = rnd() * 6.28, d = r * Math.sqrt(rnd()), x = z.x + Math.cos(a) * d, y = z.y + Math.sin(a) * d; if (DRY(x, y)) return { x, y }; } return null; };
    const pts = [pick(z.r), pick(z.r), pick(z.r), pick(z.r)]; if (pts.some((p) => !p)) continue;
    pts.sort((a, b) => w.heightAt(b.x, b.y) - w.heightAt(a.x, a.y)); const [from, ...to] = [pts[0], pts[3], pts[1], pts[2]];
    const game = new Game({ levels: LEVELS, buildWorld: () => w, progress: { unlocked: ids, completed: [], fragments: [], notes: [] } }); game.loadLevel(0);
    game.player.x = from.x; game.player.y = from.y; let pilot; try { pilot = new Autopilot(w, to); } catch { continue; }
    const F = [], E = []; let inside = 0, fast = 0;
    for (let n = 0; n < SEC * 60; n++) {
      const t = n / 60, input = pilot.done ? {} : pilot.input(game.state); input.beat = (t * 80 / 60) % 1; game.step(input, 1 / 60); const p = game.player;
      if (n % 2 === 0) { F.push([Math.round(p.x * 10), Math.round(p.y * 10), Math.round(p.elevation), Math.round(Math.atan(Math.abs(p.slope)) * 57.3), Math.round(p.speed * 10), p.cover, p.airborne ? 1 : 0]); if (Math.hypot(p.x - z.x, p.y - z.y) < z.r * 1.25) inside++; if (p.speed > 6) fast++; }
      for (const e of game.state.events) { if (e.type === 'contour') E.push([t, 'contour', e.major ? 1 : 0.6]); else if (e.type === 'hit' || e.type === 'land') E.push([t, 'knock', +(0.3 + 0.7 * (e.impact || 0)).toFixed(2)]); }
    }
    const score = inside / F.length * 2 + fast / F.length + Math.min(1, E.length / 60); if (!best || score > best.score) best = { score, F, E };
  }
  return best;
}
for (const z of level.zones) {
  const b = stretch(z, 14), t0 = frames.length / 30; cuts.push([+t0.toFixed(2), z.id]); frames.push(...b.F); events.push(...b.E.map(([t, k, v]) => [+(t0 + t).toFixed(2), k, v]));
  const med = (i) => b.F.map((f) => f[i]).sort((a, c) => a - c)[b.F.length >> 1], mx = (i) => Math.max(...b.F.map((f) => f[i]));
  console.log(z.id.padEnd(10), 'speed med/max', med(4) / 10, mx(4) / 10, 'slope', med(3), mx(3), 'height', med(2), mx(2), 'contours', b.E.filter((e) => e[1] === 'contour').length, 'knocks', b.E.filter((e) => e[1] === 'knock').length, 'air', b.F.filter((f) => f[6]).length);
}
const N = 128, S = 3, h = [], c = [];
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { h.push(Math.round(w.heightAt(x * S + 1.5, y * S + 1.5))); c.push(w.coverAt(x * S + 1.5, y * S + 1.5)); }
const out = { hz: 30, n: N, cell: S, height: h, cover: c.join(''), interval: w.contourInterval, whirl: level.physics.whirl, places: level.zones.map(({ id, name, x, y, r }) => ({ id, name, x, y, r })), marks: level.pois.map(({ name, type, x, y }) => ({ name, type, x, y })), cuts, frames, events };
writeFileSync(new URL('../../desk/ride.json', import.meta.url), JSON.stringify(out)); console.log(frames.length / 30, 's', JSON.stringify(out).length, 'bytes');
