/**
 * Rannoch is played by ear: the only guide is the sound and a lamp pointing straight at the place. So every key
 * place there has to be reachable by steering straight at it, from any side, without grip.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/world/levels/index.js';
import { buildWorld } from '../src/world/terrain.js';
import { Game } from '../src/game/sim.js';
import { settlePlayer } from '../src/game/player.js';

const li = LEVELS.findIndex((l) => l.id === 'rannoch');
const world = buildWorld(LEVELS[li]);
const game = new Game({ levels: LEVELS, buildWorld: () => world });
const keys = world.pois.filter((p) => world.gate.chain.includes(p.type));

/** Roll in from `bearing` at `speed`, leaning at the place all the way. Returns the closest it got, or 0 if it arrived. */
function approach(poi, bearing, speed) {
  const s = world.structures.find((q) => q.poiId === poi.id);
  const tx = poi.x + 0.5, ty = poi.y + 0.5, cx = Math.cos(bearing), cy = Math.sin(bearing);
  let from = 34;
  while (from > 20 && !(world.passable((tx + cx * from) | 0, (ty + cy * from) | 0) && world.coverAt(tx + cx * from, ty + cy * from) !== 8)) from -= 2;
  game.progress.structures = {};
  game.progress.knowledge = {};
  game.loadLevel(li);
  const p = game.player;
  p.x = tx + cx * from; p.y = ty + cy * from;
  p.vx = p._sx = -cx * speed; p.vy = p._sy = -cy * speed; p._asleep = false;
  settlePlayer(p, world);
  let best = from;
  for (let t = 0; t < 30; t += 1 / 60) {
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1e-6;
    best = Math.min(best, d);
    game.step({ x: dx / d, y: dy / d, ix: dx / d, iy: dy / d, hop: false, grip: false }, 1 / 60);
    if (d < Math.max(3, s.r * 0.6) || game.state.events.some((e) => e.type === 'part' && e.poiId === poi.id)) return 0;
  }
  return +best.toFixed(1);
}

test('rannoch: a stone steered straight at any key place arrives, from sixteen sides', () => {
  assert.ok(keys.some((p) => p.id === 'carn-gualainn'));
  const short = [];
  for (const poi of keys) {
    for (let k = 0; k < 16; k++) {
      for (const speed of [6, 8]) {
        const d = approach(poi, (k * Math.PI) / 8, speed);
        if (d) short.push(`${poi.id} from ${k * 22.5}° at ${speed}: stopped ${d} short`);
      }
    }
  }
  assert.deepEqual(short, []);
});
