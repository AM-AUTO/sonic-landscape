// Sixty seconds of random leaning, hopping and gripping on every real sheet: finite, outside rock,
// never stuck, and the same every time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVER } from '../src/world/codes.js';
import { Rng } from '../src/core/rng.js';
import { Game } from '../src/game/sim.js';
import { MAX_SPEED } from '../src/game/player.js';
import { LEVELS } from '../src/world/levels/index.js';
import { buildWorld } from '../src/world/terrain.js';

const DT = 1 / 60;

function fuzz(game, seed, seconds) {
  const rng = new Rng(seed), p = game.player, w = game.world;
  let inp = { x: 0, y: 0, hop: false, grip: false }, mark = { x: p.x, y: p.y }, stuck = 0, worst = 0;
  for (let i = 0; i < seconds * 60; i++) {
    if (i % 75 === 0) inp = { x: rng.range(-1.2, 1.2), y: rng.range(-1.2, 1.2), hop: rng.chance(0.2), grip: rng.chance(0.1) };
    game.step(inp, DT);
    for (const k of ['x', 'y', 'vx', 'vy', 'speed', 'elevation', 'vz', 'slope', 'z', 'slip', 'airTime']) assert.ok(Number.isFinite(p[k]), `${k} @${i}`);
    assert.ok(p.speed <= MAX_SPEED + 1e-6 && p.x > 0 && p.x < w.size && p.y > 0 && p.y < w.size, `bounds @${i}`);
    assert.notEqual(w.coverAt(p.x, p.y), COVER.CRAG, `inside rock @${i} (${p.x}, ${p.y})`);
    if (i % 300 === 299) {
      stuck = Math.hypot(p.x - mark.x, p.y - mark.y) < 0.5 ? stuck + 1 : 0;
      worst = Math.max(worst, stuck);
      mark = { x: p.x, y: p.y };
    }
  }
  assert.ok(worst < 3, `stuck for ${worst * 5} s near ${p.x.toFixed(1)}, ${p.y.toFixed(1)}`);
  return JSON.stringify([p.x, p.y, p.vx, p.vy, p.z, p.rot, game.state.t]);
}

for (let i = 0; i < LEVELS.length; i++) {
  test(`never stuck, never broken: ${LEVELS[i].id}`, () => {
    const world = buildWorld(LEVELS[i]);
    const game = new Game({ levels: LEVELS, buildWorld: () => world });
    game.loadLevel(i);
    const a = fuzz(game, 1000 + i, 60);
    if (i % 4 === 0) {                                  // determinism on real ground
      const again = new Game({ levels: LEVELS, buildWorld: () => world });   // a new one: what was broken in the first stays broken there
      again.loadLevel(i);
      assert.equal(fuzz(again, 1000 + i, 60), a);
    }
    // and from the foot of every crag and lochan, where a stone could wedge
    for (const q of world.pois.filter((c) => c.type === 'crag' || c.type === 'lochan')) {
      game.loadLevel(i);
      game.player.x = q.x + 0.5; game.player.y = q.y + 0.5; game.player._za = null;
      fuzz(game, 7 + q.x, 12);
    }
  });
}
